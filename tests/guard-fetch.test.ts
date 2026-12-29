// The guard's rule for git's settings (src/core/guard.ts, `writesSettings`). A member's copy shares its repository's
// config with the owner's own folder, where the owner's git reads it and the office fetches unattended. So a `git
// config` command that names a setting a fetch runs by, and a `git remote` command that changes a remote, is refused
// for every member, whatever its `push` setting says; and every other setting is refused where the owner's own git
// would read it. Both sides are held here: what is refused, and what a member still does.

import { describe, expect, test } from 'claude-code/testing'

import { guardCommand as commandDeny, guardTool } from '../src/core/guard'
import { startRights } from '../src/core/permissions'
import type { GuardCtx } from '../src/core/guard'
import { lackIn, NOT_GIVEN } from './helpers/rights'

/** The guard's answer, with the refusal for any permission of the catalog in one word. */
const guardCommand = (...call: Parameters<typeof commandDeny>): string | undefined => lackIn(commandDeny(...call))

const OFFICE = '/Users/b/crew/shop'
const ROOTS = [
  { name: 'orders', root: '/code/orders' },
  { name: 'payments', root: '/code/payments' },
]

function member(over: Partial<GuardCtx> = {}): GuardCtx {
  return { role: 'member', seat: 'orders', cwd: '/code/orders', office: OFFICE, pluginRoot: '/Users/b/tools/crew', ownRoot: '/code/orders', roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: ['shop-manager', 'shop-orders', 'shop-payments'], ...over }
}

/** A member the owner lets push: the push block does not apply to it. */
const OPEN = { ...startRights('service'), may: { ...startRights('service').may, push: true, 'push-any': true } }
const PUSHER = member({ rights: OPEN })
/** A member that may not push (the default). Like the one above it was hired without a copy: it works in the owner's folder itself. */
const LOCAL = member()
/** A member that works in a copy of the owner's repository. */
const COPY = member({ cwd: `${OFFICE}/members/orders/repo`, ownRoot: `${OFFICE}/members/orders`, writes: [`${OFFICE}/members/orders/repo`, `${OFFICE}/members/orders/ORDERS.md`], sources: ['/code/orders'] })
/** A member at a desk of its own in the office. */
const DESK = member({ seat: 'design', cwd: `${OFFICE}/members/design`, ownRoot: `${OFFICE}/members/design`, roots: [...ROOTS, { name: 'design', root: `${OFFICE}/members/design` }] })
const WIN = member({ rights: OPEN, cwd: 'C:\\code\\orders', ownRoot: 'C:\\code\\orders', office: 'C:\\Users\\b\\crew\\shop', pluginRoot: 'C:\\Users\\b\\tools\\crew', roots: [{ name: 'orders', root: 'C:\\code\\orders' }] })

const FETCH_DENY = "These git settings are the boss's: remotes, and what a fetch runs by."
const CONFIG_DENY = "Git's settings are the boss's: their own folder reads these too. For one command: git -c <key>=<value> <command>."
const PUSH_DENY = NOT_GIVEN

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
  // Any setting for one command alone, and one in a file of the project that git reads.
  'git -c user.name="Orders Bot" -c user.email=orders@example.com commit -m x',
  'git -c core.fsmonitor=false status',
  'git config --file .gitmodules submodule.lib.branch main',
  'git config --file=.gitmodules --unset submodule.lib.branch',
  'git config -f ./.lfsconfig lfs.concurrenttransfers 4',
  'git config -f.gitmodules submodule.lib.branch main',
  'git config --fil=.gitmodules submodule.lib.branch main',
  'git config --no-file -f .gitmodules submodule.lib.branch main',
  'git config --file .gitmodules --no-type --no-global submodule.lib.branch main',
  // Reading, with switches behind it that change nothing.
  'git config --show-origin --get user.name',
  'git config --type bool --get core.fsmonitor',
  'git config --default x user.name',
  'git config -z -l',
  'git config -zl',
  'git config --lis',
  'git config get --all --show-names --regexp "^user"',
  'git config list --global',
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
  'echo GIT_CONFIG=x',
  'grep -rn GIT_CONFIG docs',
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

/** What writes any other setting into the repository's own config. */
const OTHERS = [
  // The two that a real git started a program by, at the next `git status` in the owner's own folder.
  'git config core.fsmonitor /code/orders/watch.sh',
  'git config filter.x.clean "sh /code/orders/clean.sh"',
  // Others that name a program.
  'git config diff.external /code/orders/diff.sh',
  'git config core.pager /code/orders/pager.sh',
  'git config core.editor /code/orders/edit.sh',
  'git config alias.co "!sh /code/orders/x.sh"',
  'git config merge.x.driver "sh /code/orders/merge.sh %A"',
  'git config gpg.program /code/orders/sign.sh',
  // One that opens the others to a copy alone.
  'git config extensions.worktreeConfig true',
  // Those that name none: the owner's commits would carry the name, his files the line ends.
  'git config user.name "Orders Bot"',
  'git config user.email orders@example.com',
  'git config core.autocrlf true',
  'git config core.longpaths true',
  'git config pull.rebase true',
  'git config alias.co checkout',
  'git config branch.main.rebase true',
  'git config diff.tool http.Client',
  // Every spelling of "write".
  'git config --local core.fsmonitor x',
  'git config --worktree core.fsmonitor x',
  'git config --unset user.name',
  'git config --unset-all user.name',
  'git config --replace-all user.name x',
  'git config --add safe.directory /code/orders',
  'git config --remove-section alias',
  'git config --rename-section alias aliases',
  'git config set user.name x',
  'git config set --append user.name x',
  'git config unset user.name',
  'git config remove-section alias',
  'git config rename-section alias aliases',
  'git config --type=bool core.fsmonitor true',
  'git config --type bool core.fsmonitor true',
  'git config USER.Name x',
  'git config user.name ""',
  'git config -- user.name -x',
  // The file the settings lie in, however it is named, and any file that is not one of the project's.
  'git config --file .git/config user.name x',
  'git config --file=.git/config user.name x',
  'git config --file .git//config user.name x',
  'git config --file .git/./config user.name x',
  'git config -f .git/config.worktree core.fsmonitor x',
  'cd .git && git config -f config core.fsmonitor x',
  'git config --file "$(git rev-parse --git-common-dir)/config" core.fsmonitor x',
  'git config --file "$X" core.fsmonitor x',
  'git config -f settings.ini a.b c',
  // As a real git read them: behind the first plain word nothing is a switch, a long switch may be cut short, and
  // short ones may stand in one word. Each of these wrote the setting.
  'git config core.fsmonitor x --get',
  'git config core.fsmonitor --get',
  'git config core.fsmonitor --list',
  'git config core.fsmonitor x -l',
  'git config set core.fsmonitor --get',
  'git config set --loc core.fsmonitor x',
  'git config --loc core.fsmonitor x',
  'git config --ad core.fsmonitor x',
  'git config --repl core.fsmonitor x',
  'git config --no-global core.fsmonitor x',
  'git config --typ bool core.fsmonitor true',
  'git config --comment hello core.fsmonitor x',
  'git config --com hello core.fsmonitor x',
  'git config --includes core.fsmonitor x',
  'git config -- core.fsmonitor --get',
  'git config -fsettings.ini core.fsmonitor x',
  'git config -zf .git/config core.fsmonitor x',
  'git config --fil=.git/config core.fsmonitor x',
  'git config --fil .git/config core.fsmonitor x',
  'git config --file .gitmodules --no-file core.fsmonitor x',
  'git config -f .gitmodules --no-fil core.fsmonitor x',
  'git config -f.gitmodules --no-file core.fsmonitor x',
  'git config --file .gitmodules -z --no-file --type bool core.fsmonitor x',
  'git config set --file .gitmodules --no-file core.fsmonitor x',
  // Where the `git` word stands.
  'git -C /code/orders config core.fsmonitor x',
  'git -c user.name=x config core.fsmonitor x',
  'cd src && git config core.fsmonitor x',
  'bash -c "git config core.fsmonitor x"',
  '/usr/bin/git config core.fsmonitor x',
]
/** The same into the owner's own settings, or this computer's: his git reads them in every repository. */
const EVERYWHERE = [
  'git config --global user.name x',
  'git config --global core.fsmonitor true',
  'git config "--global" user.name x',
  'git config set --global user.name x',
  'git config --global --unset user.name',
  'git config --global --remove-section alias',
  'git config --system core.fsmonitor x',
  'git config --glob user.name x',
  'git config --sys user.name x',
  'git config --glob --uns user.name',
  'git config --file ~/.gitconfig user.name x',
  'git config --file ~/.config/git/config user.name x',
  'git config -f "$XDG_CONFIG_HOME/git/config" user.name x',
  'git config -f /etc/gitconfig user.name x',
  'git config --file ../.git/config user.name x',
  // The old variable that names the file as `--file` does, wherever a shell hands it on to the git behind it.
  'GIT_CONFIG=~/.gitconfig git config user.name x',
  'GIT_CONFIG=settings.ini git config --add user.name x',
  'env GIT_CONFIG=~/.gitconfig git config user.name x',
  'LANG=C GIT_CONFIG="$HOME/.gitconfig" git config user.name x',
  'export GIT_CONFIG=~/.gitconfig; git config user.name x',
  'export LANG=C GIT_CONFIG=~/.gitconfig && git config user.name x',
  'GIT_CONFIG=~/.gitconfig; export GIT_CONFIG; git config user.name x',
  'bash -c "GIT_CONFIG=~/.gitconfig git config user.name x"',
]
/** Those of them that name no path: a path that leads out of its folder may be refused by the older rule for paths first, with that rule’s own text. */
const PLAINLY = EVERYWHERE.filter(command => !/--file|-f /.test(command))

describe('every other setting is closed where the owner’s own git would read it', () => {
  test('a member in a copy, whose repository shares its settings with the owner’s folder, writes none of them', () => {
    expect(notRefused(COPY, CONFIG_DENY, OTHERS)).toEqual([])
    expect(notRefused({ ...COPY, rights: OPEN }, CONFIG_DENY, OTHERS)).toEqual([])
    expect(EVERYWHERE.filter(command => guardCommand(COPY, command) === undefined)).toEqual([])
    expect(notRefused(COPY, CONFIG_DENY, PLAINLY)).toEqual([])
  })

  test('a member that works in the owner’s folder itself writes none of them either, whether it may push or not', () => {
    expect(notRefused(LOCAL, CONFIG_DENY, OTHERS)).toEqual([])
    expect(notRefused(PUSHER, CONFIG_DENY, OTHERS)).toEqual([])
    expect(EVERYWHERE.filter(command => guardCommand(LOCAL, command) === undefined)).toEqual([])
    expect(notRefused(LOCAL, CONFIG_DENY, PLAINLY)).toEqual([])
  })

  test('a member at a desk of its own in the office sets what it likes in a repository it made there, and nothing in the owner’s own settings', () => {
    // A path of a colleague’s in a value stays closed by the rule for paths; and a file is named by a plain `git config` there.
    const own = OTHERS.filter(command => !command.includes('/code/orders') && !/--fil| -z?f/.test(command))

    expect(own.length).toBeGreaterThan(40)
    expect(refused(DESK, own)).toEqual([])
    expect(EVERYWHERE.filter(command => guardCommand(DESK, command) === undefined)).toEqual([])
    expect(notRefused(DESK, CONFIG_DENY, PLAINLY)).toEqual([])
    // What a fetch runs by stays closed there too: that rule is for every member.
    expect(guardCommand(DESK, 'git config http.proxy x')).toBe(FETCH_DENY)
  })

  test('PowerShell is judged alike, and the manager is not judged by this rule', () => {
    const manager: GuardCtx = { role: 'manager', seat: 'manager', cwd: '/Users/b', office: OFFICE, pluginRoot: '/Users/b/tools/crew', roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: [] }

    expect(guardTool(WIN, 'PowerShell', { command: 'git.exe config core.fsmonitor true' })).toBe(CONFIG_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git config --file .git\\config core.longpaths true' })).toBe(CONFIG_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git config --file .gitmodules --no-file core.longpaths true' })).toBe(CONFIG_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: '$env:GIT_CONFIG = "$HOME\\.gitconfig"; git config core.longpaths true' })).toBe(CONFIG_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: "$env:git_config='x.ini'; git config core.longpaths true" })).toBe(CONFIG_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'git config core.fsmonitor' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'git -c core.longpaths=true status' })).toBeUndefined()
    expect(guardCommand(manager, 'git config user.name x')).toBeUndefined()
  })
})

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

  test('reading a setting, a setting for one command, a word that only looks like a key, and a fetch or a pull all pass, for a member that may push and for one that may not', () => {
    expect(refused(PUSHER, PASSES)).toEqual([])
    // The push block is older and looks at every word after `git` but `git config` that only reads: for a member that may
    // not push it refuses the command here that holds `credential.` as a word. That is the push block's own text, not this rule's.
    expect(refused(LOCAL, PASSES)).toEqual(['git add http.proxy credential.helper'].map(command => `${command} → ${PUSH_DENY}`))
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
      // Behind the first plain word nothing is a switch, and a long switch may be cut short: a real git wrote each.
      'git config include.path /tmp/x --get',
      'git config include.path --get',
      'git config include.path /tmp/x --list',
      'git config --loc include.path /tmp/x',
      'git config --glob include.path /tmp/x',
      'git config --ad remote.origin.fetch x',
      'git config --uns core.sshCommand',
      'git config --rem remote.origin',
      'git config --ed',
      'git config --fil=.gitmodules include.path x',
      'git config -zf .gitmodules include.path x',
      'git config set include.path --get',
    ]

    expect(notRefused(PUSHER, FETCH_DENY, quoted)).toEqual([])
    expect(quoted.filter(command => guardCommand(LOCAL, command) === undefined)).toEqual([])
    // And what such spellings must not refuse.
    expect(refused(PUSHER, ['git config "--get" remote.origin.url', 'git config "--list"', 'git remote "-v"', 'git --attr-source HEAD status', 'git commit -m "--add remote.origin.url x"'])).toEqual([])
  })

  test('a value that another command answers, words in braces and a switch of git’s that takes a file do not hide what a command writes: a real git wrote each', () => {
    // Through the tool, which cuts the line by the rules of its own shell alone.
    const other = (reason: string, tool: string, commands: string[], ctx = COPY): string[] => commands.filter(command => guardTool(ctx, tool, { command }) !== reason)

    expect(
      other(CONFIG_DENY, 'Bash', [
        'git config core.fsmonitor `pwd`/watch.sh',
        'git config user.name `whoami`',
        'git config user.name $(whoami)',
        'git config user.name "`whoami`"',
        'git config --global user.name `whoami`',
        'git config a.c $((1+2))',
        'git config core.fsmonitor <(echo a)',
        'git config {core.fsmonitor,x}',
        'git {config,core.fsmonitor,x}',
        '{git,config,core.fsmonitor,x}',
        'git --shallow-file /dev/null config core.fsmonitor x',
      ]),
    ).toEqual([])
    expect(other(FETCH_DENY, 'Bash', ['git config remote.origin.uploadpack `cat url`', 'git config remote.{origin.uploadpack,x} x', 'git --shallow-file /dev/null remote add mirror /tmp/m'])).toEqual([])
    expect(other(CONFIG_DENY, 'PowerShell', ['git config user.name (whoami)', 'git config user.name $(whoami)', 'git config core.fsmonitor (Join-Path $PWD x)'])).toEqual([])
    // At a desk of its own only the owner's settings are closed.
    expect(other(CONFIG_DENY, 'Bash', ['git config --global user.name `whoami`'], DESK)).toEqual([])
    expect(guardTool(DESK, 'Bash', { command: 'git config user.name `whoami`' })).toBeUndefined()
    // Reading one, for the shell or for another command, writes nothing.
    for (const [tool, commands] of [
      ['Bash', ['NAME=`git config user.name`', 'echo "by `git config user.name`"', 'git log --author=`git config user.email`', 'git log --author "$(git config user.email)"', 'git --shallow-file x log', 'cp src/{a,b}.ts /tmp', 'diff <(git config user.name) a.txt']],
      ['PowerShell', ['$n = (git config user.name)', 'if (git config user.name) { git status }', 'git log --author (git config user.email)', 'Write-Host (git config user.name)']],
    ] as const) expect([tool, commands.filter(command => guardTool(COPY, tool, { command }) !== undefined)]).toEqual([tool, []])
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
      // Another key of the same section, and a word that only looks like the key.
      'git config core.alternateRefsPrefixes',
      'git commit -m "switch core.alternateRefsCommand off"',
      'git grep core.alternateRefsCommand',
    ]

    expect(notRefused(PUSHER, FETCH_DENY, writes)).toEqual([])
    expect(notRefused(LOCAL, FETCH_DENY, writes)).toEqual([])
    expect(refused(PUSHER, reads)).toEqual([])
    expect(refused(LOCAL, reads)).toEqual([])
    // Another key of that section is no key of a fetch’s: it is refused as any other setting.
    expect(notRefused(PUSHER, CONFIG_DENY, ['git config core.alternateRefsPrefixes refs/heads'])).toEqual([])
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
