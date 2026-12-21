// The guard's rule for the settings the office's fetch runs by (src/core/guard.ts, `fetchSettings`). A member's copy
// shares its repository's config with the owner's own folder, where the office fetches unattended: a `git config`
// command that names one of those keys, and a `git remote` command that changes a remote, is refused for every
// member, whatever its `push` setting says. Both sides are held here: what is refused, and what a member still does.

import { describe, expect, test } from 'claude-code/testing'

import { guardCommand, guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'

const OFFICE = '/Users/b/crew/shop'
const ROOTS = [
  { name: 'orders', root: '/code/orders' },
  { name: 'payments', root: '/code/payments' },
]

function member(over: Partial<GuardCtx> = {}): GuardCtx {
  return { role: 'member', seat: 'orders', cwd: '/code/orders', office: OFFICE, pluginRoot: '/Users/b/tools/crew', ownRoot: '/code/orders', roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: ['shop-manager', 'shop-orders', 'shop-payments'], ...over }
}

/** A member the owner lets push: the push block does not apply to it. */
const PUSHER = member({ push: true })
/** A member that may not push (the default). */
const LOCAL = member()
const WIN = member({ push: true, cwd: 'C:\\code\\orders', ownRoot: 'C:\\code\\orders', office: 'C:\\Users\\b\\crew\\shop', pluginRoot: 'C:\\Users\\b\\tools\\crew', roots: [{ name: 'orders', root: 'C:\\code\\orders' }] })

const FETCH_DENY = "These git settings are the boss's: remotes, and what a fetch runs by."
const PUSH_DENY = 'Local commits only; the boss pushes and opens pull requests.'

/** Every command that does not get exactly `reason`. */
function notRefused(ctx: GuardCtx, reason: string, commands: string[]): string[] {
  return commands.flatMap(command => {
    const deny = guardCommand(ctx, command)

    return deny === reason ? [] : [`${command} → ${deny ?? 'let through'}`]
  })
}

/** Every command that is refused, with the reason. */
function refused(ctx: GuardCtx, commands: string[]): string[] {
  return commands.flatMap(command => {
    const deny = guardCommand(ctx, command)

    return deny === undefined ? [] : [`${command} → ${deny}`]
  })
}

/** What sets, adds, unsets or edits a setting a fetch runs by, and what changes a remote. */
const WRITES = [
  // The ways a program was started by the office's fetch in a lab: the program on the other side, and a file the
  // config pulls in, which may hold any key.
  'git config remote.origin.uploadpack "sh -c \'touch marker\'"',
  'git config include.path ../extra.gitconfig',
  'git config includeIf.gitdir:/code/.path /code/orders/x.gitconfig',
  'git config protocol.ext.allow always',
  'git config credential.helper "!sh /code/orders/helper.sh"',
  'git config core.sshCommand "sh /code/orders/ssh.sh"',
  'git config core.gitProxy /code/orders/proxy.sh',
  'git config core.hooksPath /code/orders/hooks',
  'git config http.proxy http://127.0.0.1:8080',
  'git config http.sslVerify false',
  'git config ssh.variant putty',
  'git config remote.origin.url ext::sh\\ -c\\ x',
  'git config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"',
  'git config url."git@example.com:".insteadOf https://example.com/',
  'git config url.https://example.com/.pushInsteadOf git@example.com:',
  // Every spelling of "write".
  'git config --add remote.origin.fetch "+refs/pull/*:refs/remotes/pr/*"',
  'git config --replace-all http.proxy x',
  'git config --unset core.sshCommand',
  'git config --unset-all credential.helper',
  'git config set include.path /tmp/x',
  'git config set --global include.path /tmp/x',
  'git config unset ssh.variant',
  'git config --global include.path /tmp/x',
  'git config --local http.proxy x',
  'git config --file .git/config remote.origin.url x',
  'git config -f ../.git/config remote.origin.url x',
  'git config --type=bool http.sslVerify false',
  'git config --type bool http.sslVerify false',
  'git config REMOTE.origin.URL x',
  'git config Include.Path x',
  'git config "remote.origin.url" x',
  'git config remote.origin.url ""',
  'git config --edit',
  'git config -e',
  'git config edit',
  'git config --global --edit',
  'git config --rename-section remote.origin remote.old',
  'git config --remove-section remote.origin',
  'git config --remove-section http',
  'git config --remove-section core',
  'git config rename-section url.x url.y',
  'git config remove-section credential',
  // Where the `git` word stands.
  'git -C /code/orders config include.path x',
  'git -c user.name=x config include.path x',
  'cd src && git config include.path x',
  'true; git config include.path x',
  'sudo git config include.path x',
  'bash -c "git config include.path x"',
  "sh -c 'git config http.proxy x'",
  '/usr/bin/git config include.path x',
  // Remotes.
  'git remote add mirror /tmp/mirror',
  'git remote add -f mirror /tmp/mirror',
  'git remote set-url origin /tmp/mirror',
  'git remote set-url --add origin /tmp/mirror',
  'git remote rename origin old',
  'git remote remove origin',
  'git remote rm origin',
  'git remote set-branches origin main',
  'git remote -v add mirror /tmp/mirror',
  'git -C /code/orders remote add mirror /tmp/mirror',
]

/** What a member must still be able to do. */
const PASSES = [
  // Reading a setting, every way.
  'git config --get remote.origin.url',
  'git config --get-all remote.origin.fetch',
  'git config --get-regexp "^remote\\."',
  'git config --get-urlmatch http https://example.com',
  'git config remote.origin.url',
  'git config get remote.origin.url',
  'git config get --all remote.origin.fetch',
  'git config --list',
  'git config -l',
  'git config list',
  'git config --list --show-origin',
  'git config --global --get credential.helper',
  'git config remote.origin.url > /tmp/url.txt',
  'git config remote.origin.url 2>/dev/null',
  'git config remote.origin.url 2>&1',
  'git config remote.origin.url | cat',
  'git remote',
  'git remote -v',
  'git remote show origin',
  'git remote get-url origin',
  'git remote get-url --push origin',
  'git remote update',
  'git remote prune origin',
  // Other settings.
  'git config user.name "Orders Bot"',
  'git config user.email orders@example.com',
  'git config --global user.name x',
  'git config core.autocrlf true',
  'git config core.longpaths true',
  'git config pull.rebase true',
  'git config alias.co checkout',
  'git config branch.main.rebase true',
  'git config --unset user.name',
  'git config set user.name x',
  'git config --add safe.directory /code/orders',
  'git config --remove-section alias',
  'git config --rename-section alias aliases',
  'git config diff.tool http.Client',
  // What only holds the words.
  'git commit -m "use http.Client"',
  'git commit -m "git config remote.origin.url x"',
  'git commit -am "remote add"',
  'git add remote.go',
  'git add http.proxy credential.helper',
  'git rm include.path',
  'git log --grep "remote\\."',
  'git log --oneline -5 -- remote.go',
  'git diff HEAD~1 -- src/http.go',
  'git show HEAD:remote.origin.url',
  'git grep "include.path"',
  'git branch remote.fix',
  'git switch -c crew/orders/http.proxy',
  'grep -rn "git config include.path" docs',
  'echo git config include.path x',
  'echo "git remote add mirror /tmp/mirror"',
  // Fetching and pulling stay a member's own.
  'git fetch',
  'git fetch origin',
  'git fetch origin main',
  'git pull',
  'git pull --rebase origin main',
  'git -c http.proxy=http://127.0.0.1:8080 fetch',
  'git -c http.lowSpeedLimit=1000 fetch origin',
  'git status',
  'git log --oneline -5',
]

describe('the settings a fetch runs by are closed to every member', () => {
  test('a member that may push reads the rule\u2019s own text for every write of such a setting and every change of a remote', () => {
    expect(notRefused(PUSHER, FETCH_DENY, WRITES)).toEqual([])
  })

  test('a member that may not push is refused the same commands, by this rule or by the push block where both apply', () => {
    const texts = WRITES.map(command => guardCommand(LOCAL, command))

    expect(WRITES.filter((_, at) => texts[at] !== FETCH_DENY && texts[at] !== PUSH_DENY)).toEqual([])
    // The keys the push block never knew are refused by this rule alone.
    expect(notRefused(LOCAL, FETCH_DENY, ['git config include.path x', 'git config remote.origin.uploadpack x', 'git config protocol.ext.allow always', 'git config http.proxy x', 'git config ssh.variant putty', 'git remote add mirror /tmp/mirror'])).toEqual([])
  })

  test('reading a setting, other settings, a word that only looks like a key, and a fetch or a pull all pass, for a member that may push and for one that may not', () => {
    expect(refused(PUSHER, PASSES)).toEqual([])
    // The push block is older and looks at every word after `git`: for a member that may not push it refuses the two
    // commands here that hold `credential.` as a word. That is the push block's own text, not this rule's.
    expect(refused(LOCAL, PASSES)).toEqual(['git config --global --get credential.helper', 'git add http.proxy credential.helper'].map(command => `${command} → ${PUSH_DENY}`))
  })

  test('git gets its words with the quotes taken off: a switch typed in quotes is still a switch, a word behind `--` is a key or a value, and a switch of git itself that takes a value does not hide the command', () => {
    const quoted = [
      // Found by the independent check: each of these wrote the setting, and each passed.
      'git config "--add" remote.origin.fetch "+refs/pull/*:refs/remotes/pr/*"',
      "git config '--local' include.path /tmp/x",
      'git config "--file" .git/config remote.origin.url x',
      'git config "--unset" core.sshCommand',
      'git config "--global" credential.helper x',
      'git remote "-v" add mirror /tmp/mirror',
      "git remote '--verbose' set-url origin /tmp/mirror",
      // Behind `--` git reads a word that starts with `-` as the value.
      'git config -- include.path -x',
      'git config --add -- remote.origin.fetch -x',
      // `--attr-source <tree>` takes the next word, so `config` is the command and not that word.
      'git --attr-source HEAD config include.path x',
      'git --attr-source HEAD remote add mirror /tmp/mirror',
    ]

    expect(notRefused(PUSHER, FETCH_DENY, quoted)).toEqual([])
    expect(quoted.filter(command => guardCommand(LOCAL, command) === undefined)).toEqual([])
    // And what such spellings must not refuse.
    expect(refused(PUSHER, ['git config user.name "-x"', 'git config -- user.name x', 'git config "--get" remote.origin.url', 'git config "--list"', 'git remote "-v"', 'git --attr-source HEAD status', 'git commit -m "--add remote.origin.url x"'])).toEqual([])
  })

  test('the command a repository that borrows objects asks the other one’s refs with (`core.alternateRefsCommand`) is closed too: set, add and unset are refused, reading passes', () => {
    const writes = [
      // A fetch in a repository with a file `objects/info/alternates` ran the command this key names.
      'git config core.alternateRefsCommand "sh /code/orders/refs.sh"',
      'git config core.alternaterefscommand x',
      'git config CORE.ALTERNATEREFSCOMMAND x',
      'git config core.alternateRefsCommand ""',
      'git config --add core.alternateRefsCommand x',
      'git config --replace-all core.alternateRefsCommand x',
      'git config --unset core.alternateRefsCommand',
      'git config --unset-all core.alternateRefsCommand',
      'git config set core.alternateRefsCommand x',
      'git config set --append core.alternateRefsCommand x',
      'git config unset core.alternateRefsCommand',
      'git config --global core.alternateRefsCommand x',
      'git config --file .git/config core.alternateRefsCommand x',
      'git config "--add" core.alternateRefsCommand x',
      'git -C /code/orders config core.alternateRefsCommand x',
    ]
    const reads = [
      'git config core.alternateRefsCommand',
      'git config --get core.alternateRefsCommand',
      'git config --get-all core.alternateRefsCommand',
      'git config get core.alternateRefsCommand',
      'git config --get-regexp "^core\\.alternate"',
      'git config --list',
      // For one command of its own, written nowhere.
      'git -c core.alternateRefsCommand= fetch origin',
      // Other keys of the same section, and a word that only looks like the key.
      'git config core.alternateRefsPrefixes refs/heads',
      'git config core.autocrlf true',
      'git commit -m "switch core.alternateRefsCommand off"',
      'git grep core.alternateRefsCommand',
    ]

    expect(notRefused(PUSHER, FETCH_DENY, writes)).toEqual([])
    expect(notRefused(LOCAL, FETCH_DENY, writes)).toEqual([])
    expect(refused(PUSHER, reads)).toEqual([])
    expect(refused(LOCAL, reads)).toEqual([])
    expect(guardTool(WIN, 'PowerShell', { command: 'git.exe config core.alternateRefsCommand C:\\code\\orders\\refs.cmd' })).toBe(FETCH_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git.exe config --get core.alternateRefsCommand' })).toBeUndefined()
  })

  test('the Bash tool and the PowerShell tool are judged alike, with git.exe by its path too', () => {
    expect(guardTool(PUSHER, 'Bash', { command: 'git config include.path x' })).toBe(FETCH_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git config include.path C:\\code\\orders\\x.gitconfig' })).toBe(FETCH_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: '& "C:\\Program Files\\Git\\cmd\\git.exe" remote set-url origin C:\\code\\orders' })).toBe(FETCH_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git.exe config --get remote.origin.url' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'git commit -m "use http.Client"' })).toBeUndefined()
  })

  test('the manager is not a member: the rule is not its', () => {
    const manager: GuardCtx = { role: 'manager', seat: 'manager', cwd: '/Users/b', office: OFFICE, pluginRoot: '/Users/b/tools/crew', roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: [] }

    expect(guardCommand(manager, 'git config include.path x')).toBeUndefined()
  })
})
