// What a seat may touch once members work in copies of the boss's repos inside the office (design E25). The rules for
// members that work in place, and everything about reading a command line, are in tests/guard.test.ts.

import { describe, expect, test } from 'claude-code/testing'

import { guardPath, guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import { EVERYTHING } from './helpers/rights'

const OFFICE = '/Users/b/crew/shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
/** The boss's own repos: one big repo that `catalog` and `payments` each own a path of, and one that `web` owns whole. */
const SHOP = '/Users/b/code/shop'
const SITE = '/Users/b/code/site'
/** A member of before copies: it works in the boss's folder itself. */
const ORDERS = '/Users/b/old/orders'

const dir = (name: string): string => `${OFFICE}/members/${name}`
const tree = (name: string): string => `${dir(name)}/repo`

const SESSIONS = ['shop-catalog', 'shop-payments', 'shop-web', 'shop-backlog', 'shop-orders']

const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const BESIDE_DENY = "In your folder of the office you change repo/ and SERVICE.md, nothing else. A scratch file belongs in the system's temp folder."
const SETTINGS_DENY = "Ask the boss to change this repo's Claude settings."
const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'
const SOURCE_DENY = "That folder is the owner's own copy."
const SOURCE_MEMBER = "That folder is the owner's own copy. Work in your worktree."
const STASH_DENY = 'Commit to your branch instead.'

const belongs = (path: string, owner: string): string => `${path} belongs to ${owner}. Ask ${owner} with the crew send tool (kind=ask).`
const owns = (owner: string, path: string): string => `${owner} owns ${path}. Ask or order ${owner} instead.`

/** The context src/member/member.ts builds for `catalog`: its runs start in its path of its copy. */
function catalog(over: Partial<GuardCtx> = {}): GuardCtx {
  return {
    role: 'member',
    seat: 'catalog',
    cwd: `${tree('catalog')}/services/catalog`,
    office: OFFICE,
    home: '/Users/b',
    pluginRoot: PLUGIN_ROOT,
    ownRoot: dir('catalog'),
    writes: [tree('catalog'), `${dir('catalog')}/SERVICE.md`],
    roots: [
      { name: 'payments', root: dir('payments') },
      // One repo: the colleague's path inside this member's own copy is the colleague's too.
      { name: 'payments', root: `${tree('catalog')}/services/payments` },
      { name: 'web', root: dir('web') },
      { name: 'backlog', root: dir('backlog') },
      { name: 'orders', root: ORDERS },
    ],
    sources: [SHOP, SITE],
    readRepos: false,
    mailTurn: false,
    sessionNames: SESSIONS,
    ...over,
  }
}

/** The context src/host/host.ts builds for the manager, whose terminal starts in `<office>/manager`. */
function manager(over: Partial<GuardCtx> = {}): GuardCtx {
  return {
    role: 'manager',
    seat: 'manager',
    cwd: `${OFFICE}/manager`,
    office: OFFICE,
    home: '/Users/b',
    pluginRoot: PLUGIN_ROOT,
    roots: [
      { name: 'catalog', root: dir('catalog') },
      { name: 'payments', root: dir('payments') },
      { name: 'web', root: dir('web') },
      { name: 'orders', root: ORDERS },
    ],
    sources: [SHOP, SITE],
    sealed: [
      `${OFFICE}/open-shop.cmd`,
      `${OFFICE}/open-shop.command`,
      `${OFFICE}/open-shop.sh`,
      ...['cmd', 'command', 'sh'].map(ext => `${OFFICE}/crew-back.${ext}`),
      `${OFFICE}/manager/.mcp.json`,
      ...[OFFICE, `${OFFICE}/manager`, `${OFFICE}/members`].flatMap(folder => [`${folder}/CLAUDE.md`, `${folder}/CLAUDE.local.md`, `${folder}/.claude`]),
    ],
    readRepos: false,
    mailTurn: false,
    sessionNames: SESSIONS,
    ...over,
  }
}

const read = (ctx: GuardCtx, path: string): string | undefined => guardTool(ctx, 'Read', { file_path: path })
const write = (ctx: GuardCtx, path: string): string | undefined => guardTool(ctx, 'Write', { file_path: path, content: 'x' })
const grep = (ctx: GuardCtx, path?: string): string | undefined => guardTool(ctx, 'Grep', { pattern: 'x', ...(path === undefined ? {} : { path }) })
const glob = (ctx: GuardCtx, pattern: string, path?: string): string | undefined => guardTool(ctx, 'Glob', { pattern, ...(path === undefined ? {} : { path }) })
const bash = (ctx: GuardCtx, command: string): string | undefined => guardTool(ctx, 'Bash', { command })

describe('a member in a copy: its own folder (design E25)', () => {
  const ME = catalog()

  test('it reads all of its folder in the office: the copy, the document beside it', () => {
    expect(read(ME, `${dir('catalog')}/SERVICE.md`)).toBeUndefined()
    expect(read(ME, `${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(read(ME, 'main.go')).toBeUndefined()
    expect(read(ME, '../../go.mod')).toBeUndefined()
    expect(read(ME, '../../../SERVICE.md')).toBeUndefined()
    expect(grep(ME)).toBeUndefined()
    // All of it in one search, too, for a member that shares its repo with nobody.
    expect(grep(catalog({ roots: catalog().roots.filter(root => !root.root.startsWith(tree('catalog'))) }), dir('catalog'))).toBeUndefined()
    expect(bash(ME, 'go test ./... && git status && git add -A && git commit -m "catalog: search"')).toBeUndefined()
    expect(bash(ME, 'cat ../../../SERVICE.md')).toBeUndefined()
  })

  test('it changes its worktree and its service document, and nothing else of its folder', () => {
    expect(write(ME, 'main.go')).toBeUndefined()
    expect(write(ME, `${tree('catalog')}/services/catalog/api/handler.go`)).toBeUndefined()
    // All of its worktree, the paths nobody owns included: the guard holds it to the copy, its own text to its part.
    expect(write(ME, `${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(guardTool(ME, 'Edit', { file_path: '../../go.mod', old_string: 'a', new_string: 'b' })).toBeUndefined()
    expect(write(ME, `${dir('catalog')}/SERVICE.md`)).toBeUndefined()
    expect(guardTool(ME, 'Edit', { file_path: '../../../SERVICE.md', old_string: 'a', new_string: 'b' })).toBeUndefined()
    expect(bash(ME, 'echo "port 4001" >> ../../../SERVICE.md')).toBeUndefined()
    // Beside the copy: a file there would be read by its next session as its own (CLAUDE.md), or by nobody.
    expect(write(ME, `${dir('catalog')}/NOTES.md`)).toBe(BESIDE_DENY)
    expect(write(ME, `${dir('catalog')}/CLAUDE.md`)).toBe(BESIDE_DENY)
    expect(write(ME, `${dir('catalog')}/SERVICE.md.bak`)).toBe(BESIDE_DENY)
    expect(write(ME, `${dir('catalog')}/repo2/x`)).toBe(BESIDE_DENY)
    expect(bash(ME, 'mkdir ../../../scratch')).toBe(BESIDE_DENY)
    expect(bash(ME, 'cd ../../.. && rm -rf repo-old')).toBe(BESIDE_DENY)
    expect(guardPath(ME, `${dir('catalog')}/*.md`, { write: true, search: false })).toBe(BESIDE_DENY)
  })

  test('PROTOCOL 9: Claude’s settings stay the boss’s, in the copy and beside it', () => {
    expect(write(ME, `${tree('catalog')}/.claude/settings.json`)).toBe(SETTINGS_DENY)
    expect(write(ME, '.claude/settings.local.json')).toBe(SETTINGS_DENY)
    expect(write(ME, `${dir('catalog')}/.claude/settings.json`)).toBe(SETTINGS_DENY)
    expect(read(ME, `${tree('catalog')}/.claude/settings.json`)).toBeUndefined()
  })

  test('the office around its folder is still the office, and so is the folder all members lie in', () => {
    expect(read(ME, `${OFFICE}/crew.json`)).toBe(OFFICE_DENY)
    expect(read(ME, `${OFFICE}/members`)).toBe(OFFICE_DENY)
    expect(read(ME, `${OFFICE}/manager/notes.md`)).toBe(OFFICE_DENY)
    expect(read(ME, `${OFFICE}/.crew/open/catalog.cmd`)).toBe(OFFICE_DENY)
    expect(bash(ME, 'ls ../../../..')).toBe(OFFICE_DENY)
  })

  test('a member that works in place is not held to a list: all of its root is its own, as before', () => {
    const old: GuardCtx = { ...catalog(), seat: 'orders', cwd: ORDERS, ownRoot: ORDERS, writes: undefined, roots: catalog().roots.filter(root => root.name !== 'orders') }

    expect(write(old, `${ORDERS}/anything/at/all.txt`)).toBeUndefined()
    expect(write(old, 'NOTES.md')).toBeUndefined()
  })
})

describe('a member in a copy: colleagues (design E25)', () => {
  const ME = catalog()

  test('each colleague’s folder in the office is that colleague’s: its copy, its document, its desk', () => {
    expect(read(ME, `${dir('payments')}/SERVICE.md`)).toBe(belongs(`${dir('payments')}/SERVICE.md`, 'payments'))
    expect(read(ME, `${tree('payments')}/services/payments/ledger.go`)).toBe(belongs(`${tree('payments')}/services/payments/ledger.go`, 'payments'))
    expect(write(ME, `${tree('web')}/index.html`)).toBe(belongs(`${tree('web')}/index.html`, 'web'))
    expect(read(ME, `${dir('backlog')}/JOB.md`)).toBe(belongs(`${dir('backlog')}/JOB.md`, 'backlog'))
    expect(bash(ME, `cat ${dir('payments')}/SERVICE.md`)).toBe(belongs(`${dir('payments')}/SERVICE.md`, 'payments'))
    expect(read(ME, `${ORDERS}/go.mod`)).toBe(belongs(`${ORDERS}/go.mod`, 'orders'))
  })

  test('inside one repo: the colleague’s path in the member’s own copy is the colleague’s, for every file tool (R11)', () => {
    const theirs = `${tree('catalog')}/services/payments`

    expect(read(ME, `${theirs}/ledger.go`)).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(read(ME, '../payments/ledger.go')).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(write(ME, `${theirs}/ledger.go`)).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(guardTool(ME, 'Edit', { file_path: `${theirs}/ledger.go`, old_string: 'a', new_string: 'b' })).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(grep(ME, theirs)).toBe(belongs(theirs, 'payments'))
    expect(grep(ME, '../payments')).toBe(belongs(theirs, 'payments'))
    expect(glob(ME, '**/*.go', theirs)).toBe(belongs(theirs, 'payments'))
    expect(glob(ME, `${theirs}/**/*.go`)).toBe(belongs(theirs, 'payments'))
    expect(glob(ME, '../payments/*.go')).toBe(belongs(theirs, 'payments'))
  })

  test('commands that name the colleague’s path are refused too (best effort, as everywhere)', () => {
    const theirs = `${tree('catalog')}/services/payments`

    expect(bash(ME, 'cat ../payments/ledger.go')).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(bash(ME, 'sed -i s/a/b/ ../payments/ledger.go')).toBe(belongs(`${theirs}/ledger.go`, 'payments'))
    expect(bash(ME, 'cd ../payments && go test ./...')).toBe(belongs(theirs, 'payments'))
    expect(bash(ME, 'git diff -- ../payments')).toBe(belongs(theirs, 'payments'))
  })

  test('paths nobody owns stay readable, and builds and searches from its own folder pass', () => {
    expect(read(ME, `${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(read(ME, `${tree('catalog')}/docs/architecture.md`)).toBeUndefined()
    expect(read(ME, `${tree('catalog')}/services/shared/log.go`)).toBeUndefined()
    expect(grep(ME, `${tree('catalog')}/libs`)).toBeUndefined()
    expect(glob(ME, '**/*.go')).toBeUndefined()
    expect(bash(ME, 'go build ./... && rg TODO .')).toBeUndefined()
    expect(bash(ME, 'cat ../../go.mod')).toBeUndefined()
  })

  test('a file tool’s search that starts above the colleague’s path, in the member’s own copy, is refused too: it would read the colleague’s files', () => {
    const reaches = (from: string): string => `Stay inside your own repo: ${from} reaches into payments's.`

    expect(grep(ME, tree('catalog'))).toBe(reaches(tree('catalog')))
    expect(grep(ME, '../..')).toBe(reaches(tree('catalog')))
    expect(grep(ME, dir('catalog'))).toBe(reaches(dir('catalog')))
    expect(grep(ME, '..')).toBe(reaches(`${tree('catalog')}/services`))
    // A Glob is judged by the folder its pattern starts in.
    expect(glob(ME, 'services/*/go.mod', tree('catalog'))).toBe(reaches(`${tree('catalog')}/services`))
    expect(glob(ME, '../*/ledger.go')).toBe(reaches(`${tree('catalog')}/services`))
    expect(glob(ME, '**/.env', tree('catalog'))).toBe(reaches(tree('catalog')))
    // A tool nobody knows, given the top of the copy: taken as a search, as everywhere for a member.
    expect(guardTool({ ...ME, rights: EVERYTHING }, 'mcp__files__index', { root: tree('catalog') })).toBe(reaches(tree('catalog')))
  })

  // Known and written into the design: commands stay best effort. Every path word of a member's command counts as a
  // search, and the tooling of a big repo is run from its top.
  test('a command that starts above the colleague’s path, at the top of the member’s own copy, passes', () => {
    expect(bash(ME, 'cd ../.. && make catalog')).toBeUndefined()
    expect(bash(ME, 'git -C ../.. log --oneline -5')).toBeUndefined()
    expect(bash(ME, 'rg TODO ../..')).toBeUndefined()
    expect(bash(ME, `ls ${tree('catalog')}/services`)).toBeUndefined()
  })

  test('a colleague whose path would cover the member’s own copy is no zone in it (a hand-edited file)', () => {
    const odd = catalog({ roots: [...catalog().roots, { name: 'payments', root: dir('catalog') }] })

    expect(read(odd, 'main.go')).toBeUndefined()
  })
})

describe('the boss’s own repos are closed to every seat (design E25)', () => {
  const ME = catalog()

  test('a member: "That folder is the owner’s own copy. Work in your worktree."; its own source too', () => {
    expect(read(ME, `${SHOP}/services/catalog/main.go`)).toBe(SOURCE_MEMBER)
    expect(write(ME, `${SHOP}/services/catalog/main.go`)).toBe(SOURCE_MEMBER)
    expect(read(ME, SHOP)).toBe(SOURCE_MEMBER)
    expect(read(ME, `${SITE}/index.html`)).toBe(SOURCE_MEMBER)
    expect(grep(ME, SHOP)).toBe(SOURCE_MEMBER)
    expect(glob(ME, `${SHOP}/**/.env`)).toBe(SOURCE_MEMBER)
    expect(bash(ME, `cp ${SHOP}/.env .env`)).toBe(SOURCE_MEMBER)
    expect(read(ME, '~/code/shop/.env')).toBe(SOURCE_MEMBER)
  })

  test('a member at a desk or in a repo of its own has no worktree to be sent to: the first sentence alone', () => {
    const old: GuardCtx = { ...catalog(), seat: 'orders', cwd: ORDERS, ownRoot: ORDERS, writes: undefined, roots: catalog().roots.filter(root => root.name !== 'orders') }
    const desk: GuardCtx = { ...catalog(), seat: 'backlog', cwd: dir('backlog'), ownRoot: dir('backlog'), writes: undefined, roots: catalog().roots.filter(root => root.name !== 'backlog' && !root.root.startsWith(tree('catalog'))) }

    for (const ctx of [old, desk]) {
      expect(read(ctx, `${SHOP}/go.mod`)).toBe(SOURCE_DENY)
      expect(write(ctx, `${SITE}/index.html`)).toBe(SOURCE_DENY)
      expect(grep(ctx, '/Users/b/code')).toBe(SOURCE_DENY)
      expect(bash(ctx, `cat ${SHOP}/.env`)).toBe(SOURCE_DENY)
    }
  })

  test('known: a command that names the source or a folder above it is refused though it may be harmless', () => {
    expect(bash(ME, `git -C ${SHOP} log`)).toBe(SOURCE_MEMBER)
    expect(bash(ME, `cat ${SHOP}/.git/config`)).toBe(SOURCE_MEMBER)
    expect(bash(ME, 'ls /Users/b/code')).toBe(SOURCE_MEMBER)
    expect(grep(ME, '/Users/b/code')).toBe(SOURCE_MEMBER)
    // What names neither passes: every git command in the copy writes into the source's .git all the same.
    expect(bash(ME, 'git log --oneline && git switch -c crew/catalog/W-3 main')).toBeUndefined()
  })

  test('the manager’s model: "That folder is the owner’s own copy.", whatever readRepos says', () => {
    for (const ctx of [manager(), manager({ readRepos: true }), manager({ cwd: '/Users/b' })]) {
      expect(read(ctx, `${SHOP}/go.mod`)).toBe(SOURCE_DENY)
      expect(write(ctx, `${SITE}/index.html`)).toBe(SOURCE_DENY)
      expect(grep(ctx, SHOP)).toBe(SOURCE_DENY)
      expect(grep(ctx, '/Users/b/code')).toBe(SOURCE_DENY)
      expect(bash(ctx, `cat ${SHOP}/go.mod`)).toBe(SOURCE_DENY)
      expect(bash(ctx, `rg TODO ${SHOP}`)).toBe(SOURCE_DENY)
    }

    // A folder beside them is nobody's.
    expect(read(manager(), '/Users/b/code/notes.md')).toBeUndefined()
    expect(guardTool(manager({ mailTurn: true }), 'Read', { file_path: `${SHOP}/go.mod` })).toBe(SOURCE_DENY)
  })
})

describe('git stash in a copy (design E25)', () => {
  const ME = catalog()

  test('refused for a member: the stash is one stack shared with the boss’s repo and every colleague’s copy', () => {
    for (const command of ['git stash', 'git stash push', 'git stash push -m "wip"', 'git stash -u', 'git stash pop', 'git stash apply', 'git stash drop', 'git stash clear', 'git stash branch x', 'git -C . stash', 'go test ./... || git stash', 'bash -c "git stash pop"']) {
      expect(`${command} → ${bash(ME, command) ?? 'let through'}`).toBe(`${command} → ${STASH_DENY}`)
    }
  })

  test('wherever in the command the word git stands: behind a variable, a wrapper, another program', () => {
    for (const command of ['GIT_TRACE=1 git stash', 'env GIT_TRACE=1 git stash pop', 'command git stash', 'time git stash', 'nice git stash drop', 'sudo git stash', '/usr/bin/git stash', 'git.exe stash push']) {
      expect(`${command} → ${bash(ME, command) ?? 'let through'}`).toBe(`${command} → ${STASH_DENY}`)
    }
  })

  test('unless its next word is list or show; and what only mentions it passes', () => {
    for (const command of ['git stash list', 'git stash show', 'git stash show -p stash@{0}', 'git log --grep stash', 'git commit -m "git stash is not for us"', 'echo git stash', 'grep -rn "git stash" docs', 'git status']) {
      expect(`${command} → ${bash(ME, command) ?? 'let through'}`).toBe(`${command} → let through`)
    }
  })

  test('a member that works in the boss’s folder itself keeps today’s rule, and the manager’s terminal is the boss’s own', () => {
    const old: GuardCtx = { ...catalog(), seat: 'orders', cwd: ORDERS, ownRoot: ORDERS, writes: undefined, roots: catalog().roots.filter(root => root.name !== 'orders') }

    expect(bash(old, 'git stash push')).toBeUndefined()
    expect(bash(manager({ cwd: '/Users/b/notes' }), 'git stash')).toBeUndefined()
  })
})

describe('the manager and the members’ folders (design E25)', () => {
  test('every member’s folder in the office is its owner’s: the copy and the document beside it, to read and to change', () => {
    const boss = manager()

    expect(read(boss, `${dir('catalog')}/SERVICE.md`)).toBe(owns('catalog', `${dir('catalog')}/SERVICE.md`))
    expect(read(boss, `${tree('catalog')}/go.mod`)).toBe(owns('catalog', `${tree('catalog')}/go.mod`))
    expect(write(boss, `${tree('web')}/index.html`)).toBe(owns('web', `${tree('web')}/index.html`))
    expect(write(boss, `${tree('web')}/.claude/settings.json`)).not.toBeUndefined()
    expect(read(boss, '../members/payments/repo/services/payments/ledger.go')).toBe(owns('payments', `${tree('payments')}/services/payments/ledger.go`))
    expect(bash(boss, 'cat ../members/catalog/SERVICE.md')).toBe(owns('catalog', `${dir('catalog')}/SERVICE.md`))
    expect(bash(boss, `git -C ${tree('catalog')} log`)).toBe(owns('catalog', tree('catalog')))
    // The rest of the office is its own, as before.
    expect(read(boss, `${OFFICE}/ARCHITECTURE.md`)).toBeUndefined()
    expect(write(boss, `${OFFICE}/work/W-1/PLAN.md`)).toBeUndefined()
    expect(read(boss, `${OFFICE}/cards/catalog.md`)).toBeUndefined()
    expect(read(boss, `${OFFICE}/members`)).toBeUndefined()
  })

  test('a custom member’s desk stays the manager’s to read; its .claude and .mcp.json stay closed (PROTOCOL 9)', () => {
    const boss = manager()

    expect(read(boss, `${dir('backlog')}/JOB.md`)).toBeUndefined()
    expect(write(boss, `${dir('backlog')}/JOB.md`)).toBeUndefined()
    expect(grep(boss, dir('backlog'))).toBeUndefined()
    expect(write(boss, `${dir('backlog')}/.claude/settings.json`)).toBe(SETTINGS_DENY)
    expect(write(boss, `${dir('backlog')}/.mcp.json`)).toBe(SETTINGS_DENY)
    expect(write(boss, `${dir('backlog')}/notes/.claude/hooks/x.sh`)).toBe(SETTINGS_DENY)
    expect(read(boss, `${dir('backlog')}/.mcp.json`)).toBeUndefined()
    // A desk of an office made before members had folders: the same.
    expect(write(boss, `${OFFICE}/desks/qa/.mcp.json`)).toBe(SETTINGS_DENY)
    expect(write(boss, `${OFFICE}/desks/qa/plan.md`)).toBeUndefined()
  })

  test('in its own zone a search or a wildcard path that reaches down into a member’s folder is refused', () => {
    const boss = manager()
    const first = owns('catalog', dir('catalog'))

    expect(grep(boss, OFFICE)).toBe(first)
    expect(grep(boss, `${OFFICE}/members`)).toBe(first)
    expect(grep(boss, '..')).toBe(first)
    expect(glob(boss, `${OFFICE}/**/.env`)).toBe(first)
    expect(glob(boss, '**/SERVICE.md', OFFICE)).toBe(first)
    expect(glob(boss, `${OFFICE}/members/*/repo/.env`)).toBe(first)
    expect(glob(boss, `${OFFICE}/members/web/**`)).toBe(owns('web', dir('web')))
    expect(bash(boss, 'rg W-3 ..')).toBe(first)
    expect(bash(boss, `find ${OFFICE} -name .env`)).toBe(first)
    expect(bash(manager({ cwd: OFFICE }), 'grep -rn discount .')).toBe(first)
    // A command that only reads, with a wildcard that can name a member's folder. (With the boss's own files listed
    // the same line is refused for those first: `members/*` can be `members/.claude`.)
    expect(bash(manager({ sealed: undefined }), `cat ${OFFICE}/members/*/repo/.env`)).toBe(first)
    expect(bash(boss, `cat ${OFFICE}/members/*/repo/.env`)).toBe(OWN_DENY)
  })

  // The default place of every office is one folder (`~/crew`): a search of that folder is a search of all of them.
  test('a search or a wildcard path that starts above the office meets the members’ folders the same way', () => {
    const boss = manager()
    const first = owns('catalog', dir('catalog'))

    expect(grep(boss, '/Users/b/crew')).toBe(first)
    expect(grep(boss, '../..')).toBe(first)
    expect(grep(boss, '~/crew')).toBe(first)
    expect(glob(boss, '/Users/b/crew/**/.env')).toBe(first)
    expect(glob(boss, '**/SERVICE.md', '/Users/b/crew')).toBe(first)
    expect(bash(boss, 'rg SECRET /Users/b/crew')).toBe(first)
    expect(bash(boss, 'find ~/crew -name .env')).toBe(first)
    expect(bash(manager({ cwd: '/Users/b/crew' }), 'grep -rn discount .')).toBe(first)
    expect(bash(manager({ sealed: undefined }), 'cat /Users/b/crew/*/members/*/repo/.env')).toBe(first)
    // What does not walk down passes, as in the manager's terminal everywhere; and a folder beside the office is nobody's.
    expect(bash(boss, 'ls /Users/b/crew')).toBeUndefined()
    expect(read(boss, '/Users/b/crew/notes.md')).toBeUndefined()
    expect(grep(boss, '/Users/b/crew/other-office')).toBeUndefined()
    // With readRepos the copies are his to read from there too; mail never leaves the office.
    expect(grep(manager({ readRepos: true }), '/Users/b/crew')).toBeUndefined()
    expect(grep(manager({ mailTurn: true }), '/Users/b/crew')).toBe(first)
  })

  test('work/ and cards/ are the places to search; a plain path and a listing of the office pass', () => {
    const boss = manager()

    expect(grep(boss, `${OFFICE}/work`)).toBeUndefined()
    expect(grep(boss, `${OFFICE}/cards`)).toBeUndefined()
    expect(grep(boss)).toBeUndefined()
    expect(glob(boss, '**/*.md', `${OFFICE}/work`)).toBeUndefined()
    expect(glob(boss, `${OFFICE}/work/*/reports/*.md`)).toBeUndefined()
    expect(glob(boss, '*.md', `${OFFICE}/cards`)).toBeUndefined()
    expect(bash(boss, 'rg W-3 ../work')).toBeUndefined()
    expect(bash(boss, 'ls ..')).toBeUndefined()
    expect(bash(boss, `ls ${OFFICE}/members`)).toBeUndefined()
    expect(read(boss, `${OFFICE}/ARCHITECTURE.md`)).toBeUndefined()
    // Known: a Glob is judged by the folder its pattern starts in, so one that starts in the office itself is a
    // search of the office, however shallow its pattern is.
    expect(glob(boss, `${OFFICE}/*.md`)).toBe(owns('catalog', dir('catalog')))
  })

  test('an office with no member folders is searched as before', () => {
    const before = manager({ roots: [{ name: 'orders', root: ORDERS }], sources: [] })

    expect(grep(before, OFFICE)).toBeUndefined()
    expect(glob(before, `${OFFICE}/**/.env`)).toBeUndefined()
  })

  test('readRepos opens the copies for reading, in a turn the boss started; never for a change', () => {
    const open = manager({ readRepos: true })

    expect(read(open, `${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(read(open, `${dir('catalog')}/SERVICE.md`)).toBeUndefined()
    expect(grep(open, tree('web'))).toBeUndefined()
    expect(grep(open, OFFICE)).toBeUndefined()
    expect(glob(open, `${OFFICE}/members/*/repo/go.mod`)).toBeUndefined()
    expect(bash(open, `cat ${tree('catalog')}/go.mod`)).toBeUndefined()
    expect(bash(open, 'rg TODO ../members')).toBeUndefined()
    expect(write(open, `${tree('catalog')}/go.mod`)).toBe(owns('catalog', `${tree('catalog')}/go.mod`))
    expect(guardTool(open, 'Edit', { file_path: `${dir('catalog')}/SERVICE.md`, old_string: 'a', new_string: 'b' })).toBe(owns('catalog', `${dir('catalog')}/SERVICE.md`))
    expect(bash(open, `rm ${tree('catalog')}/go.mod`)).toBe(owns('catalog', `${tree('catalog')}/go.mod`))
    // A wildcard that can name a member's folder: read, it passes; changed, it is refused for that folder itself.
    expect(bash(manager({ readRepos: true, sealed: undefined }), `cat ${OFFICE}/members/*/repo/go.mod`)).toBeUndefined()
    expect(bash(manager({ readRepos: true, sealed: undefined }), `rm ${OFFICE}/members/*/repo/go.mod`)).toBe(owns('catalog', dir('catalog')))
    // A repo of before copies, outside the office, is opened whole, as it always was.
    expect(write(open, `${ORDERS}/go.mod`)).toBeUndefined()
    expect(read(manager(), `${ORDERS}/go.mod`)).toBe(owns('orders', `${ORDERS}/go.mod`))
  })

  test('a turn that mail started: the members’ folders are closed, with readRepos too, and so is a search that reaches them', () => {
    for (const mail of [manager({ mailTurn: true }), manager({ mailTurn: true, readRepos: true })]) {
      expect(read(mail, `${tree('catalog')}/go.mod`)).toBe(owns('catalog', `${tree('catalog')}/go.mod`))
      expect(read(mail, `${dir('catalog')}/SERVICE.md`)).toBe(owns('catalog', `${dir('catalog')}/SERVICE.md`))
      expect(grep(mail, OFFICE)).toBe(owns('catalog', dir('catalog')))
      expect(glob(mail, '**/.env', OFFICE)).toBe(owns('catalog', dir('catalog')))
      expect(grep(mail, `${OFFICE}/work`)).toBeUndefined()
      expect(grep(mail, `${OFFICE}/cards`)).toBeUndefined()
      expect(read(mail, `${OFFICE}/ARCHITECTURE.md`)).toBeUndefined()
      expect(write(mail, `${OFFICE}/work/W-1/PLAN.md`)).toBeUndefined()
      // A custom member's desk is part of the office: mail reads it and writes nothing there.
      expect(read(mail, `${dir('backlog')}/JOB.md`)).toBeUndefined()
      expect(write(mail, `${dir('backlog')}/JOB.md`)).toBe(MAIL_DENY)
    }
  })
})

describe('what only the boss may change in the office (design E25)', () => {
  const SEALED = [
    '/open-shop.cmd',
    '/open-shop.command',
    '/open-shop.sh',
    '/crew-back.cmd',
    '/crew-back.command',
    '/manager/.claude/settings.json',
    '/manager/.claude/hooks/guard.sh',
    '/manager/.mcp.json',
    '/manager/CLAUDE.md',
    '/manager/CLAUDE.local.md',
    '/CLAUDE.md',
    '/CLAUDE.local.md',
    '/.claude/settings.json',
    '/members/CLAUDE.md',
    '/members/CLAUDE.local.md',
    '/members/.claude/settings.local.json',
  ]

  test('a file tool may not change them, in any turn; it may read them', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ readRepos: true }), manager({ mailTurn: true })]) {
      expect(SEALED.filter(rel => write(ctx, OFFICE + rel) !== OWN_DENY)).toEqual([])
      expect(SEALED.filter(rel => guardTool(ctx, 'Edit', { file_path: OFFICE + rel, old_string: 'a', new_string: 'b' }) !== OWN_DENY)).toEqual([])
      expect(SEALED.filter(rel => read(ctx, OFFICE + rel) !== undefined)).toEqual([])
    }

    expect(write(manager(), 'CLAUDE.md')).toBe(OWN_DENY)
    expect(write(manager(), '.claude/settings.json')).toBe(OWN_DENY)
    expect(write(manager(), '../open-shop.cmd')).toBe(OWN_DENY)
  })

  test('a command may not name them', () => {
    const boss = manager()

    expect(bash(boss, `cat ${OFFICE}/open-shop.sh`)).toBe(OWN_DENY)
    expect(bash(boss, 'echo "x" >> CLAUDE.md')).toBe(OWN_DENY)
    expect(bash(boss, 'rm -rf .claude')).toBe(OWN_DENY)
    expect(bash(boss, 'cp /tmp/x ../members/CLAUDE.md')).toBe(OWN_DENY)
    expect(bash(boss, `sed -i s/a/b/ ${OFFICE}/open-shop.cmd`)).toBe(OWN_DENY)
  })

  test('the launcher’s bare name counts where the line stands in the office (open-*.cmd|command|sh)', () => {
    const inOffice = manager({ cwd: OFFICE })

    expect(bash(inOffice, 'sed -i s/a/b/ open-shop.cmd')).toBe(OWN_DENY)
    expect(bash(inOffice, 'python3 patch.py open-shop.command')).toBe(OWN_DENY)
    expect(bash(inOffice, 'perl -pi -e s/a/b/ OPEN-SHOP.SH')).toBe(OWN_DENY)
    expect(bash(manager(), 'cd .. && sed -i s/a/b/ open-shop.cmd')).toBe(OWN_DENY)
    // Standing in its own folder the name is another file's, and another name is nothing of the office's.
    expect(bash(manager(), 'sed -i s/a/b/ open-shop.cmd')).toBeUndefined()
    expect(bash(inOffice, 'sed -i s/a/b/ open-notes.txt')).toBeUndefined()
    expect(bash(inOffice, 'sed -i s/a/b/ reopen-shop.cmd')).toBeUndefined()
  })

  test('the bare name of the instructions a session there would load counts the same way (CLAUDE.md, CLAUDE.local.md)', () => {
    const inOffice = manager({ cwd: OFFICE })

    expect(bash(inOffice, 'sed -i s/a/b/ CLAUDE.md')).toBe(OWN_DENY)
    expect(bash(inOffice, 'python3 patch.py claude.local.md')).toBe(OWN_DENY)
    expect(bash(manager(), 'perl -pi -e s/a/b/ CLAUDE.md')).toBe(OWN_DENY)
    expect(bash(manager(), 'cd ../members && sed -i s/a/b/ CLAUDE.local.md')).toBe(OWN_DENY)
    // Where no session of the office starts the name is a file like any other, and so is another name.
    expect(bash(manager({ cwd: `${OFFICE}/work/W-1` }), 'sed -i s/a/b/ CLAUDE.md')).toBeUndefined()
    expect(bash(manager({ cwd: '/Users/b/notes' }), 'sed -i s/a/b/ CLAUDE.md')).toBeUndefined()
    expect(bash(inOffice, 'sed -i s/a/b/ CLAUDE.md.bak')).toBeUndefined()
    expect(bash(manager({ cwd: OFFICE, sealed: undefined }), 'sed -i s/a/b/ CLAUDE.md')).toBeUndefined()
  })

  test('everything else in the office stays the manager’s to write, and an office that names no such list has none', () => {
    expect(write(manager(), `${OFFICE}/ARCHITECTURE.md`)).toBeUndefined()
    expect(write(manager(), `${OFFICE}/manager/notes.md`)).toBeUndefined()
    expect(write(manager(), `${OFFICE}/work/CLAUDE.md`)).toBeUndefined()
    expect(write(manager({ sealed: undefined }), `${OFFICE}/CLAUDE.md`)).toBeUndefined()
  })
})

describe('the new deny texts, word for word (design E25: the model acts on them)', () => {
  test('a member in a copy', () => {
    expect(guardTool(catalog(), 'Read', { file_path: `${SHOP}/go.mod` })).toBe("That folder is the owner's own copy. Work in your worktree.")
    expect(guardTool(catalog(), 'Bash', { command: 'git stash' })).toBe('Commit to your branch instead.')
    expect(guardTool(catalog(), 'Read', { file_path: `${tree('catalog')}/services/payments/ledger.go` })).toBe(`${tree('catalog')}/services/payments/ledger.go belongs to payments. Ask payments with the crew send tool (kind=ask).`)
    expect(guardTool(catalog(), 'Write', { file_path: `${dir('catalog')}/NOTES.md`, content: '' })).toBe(BESIDE_DENY)
  })

  test('the manager', () => {
    expect(guardTool(manager(), 'Read', { file_path: `${SHOP}/go.mod` })).toBe("That folder is the owner's own copy.")
    expect(guardTool(manager(), 'Grep', { pattern: 'x', path: OFFICE })).toBe(`catalog owns ${dir('catalog')}. Ask or order catalog instead.`)
    expect(guardTool(manager(), 'Write', { file_path: `${OFFICE}/open-shop.cmd`, content: '' })).toBe("That file is the office's own; the boss changes the team with /crew.")
  })
})
