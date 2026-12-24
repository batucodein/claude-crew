import { describe, expect, test } from 'claude-code/testing'

import { guardCommand, guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'

// The guard around the member that changes Crew itself, and around the folder Crew is delivered from: what that member
// may do in its clone that no other member may, and what stays closed to it as to everybody.

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const DESK = `${OFFICE}/members/crew-dev`
const CLONE = `${DESK}/code`
const LIVE = `${OFFICE}/.crew/live`
const SOURCE = '/Users/b/tools/crew'
const ROOTS = [
  { name: 'orders', root: `${OFFICE}/members/orders/repo` },
  { name: 'crew-dev', root: DESK },
]

const SESSION_DENY = "Starting a session is the office's job."
const CHECK_DENY = 'release runs these checks and names what fails. By hand each is a command of its own, nothing beside it: claude plugin validate --strict . or claude plugin test .'
const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."

/** A session that runs from the live folder. */
const base = { office: OFFICE, home: HOME, pluginRoot: LIVE, delivered: SOURCE, roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: ['shop-manager', 'shop-orders', 'shop-crew-dev'] }
const DEV: GuardCtx = { ...base, role: 'member', seat: 'crew-dev', cwd: DESK, ownRoot: DESK, clone: CLONE }
const ORDERS: GuardCtx = { ...base, role: 'member', seat: 'orders', cwd: `${OFFICE}/members/orders/repo`, ownRoot: `${OFFICE}/members/orders/repo` }
const MANAGER: GuardCtx = { ...base, role: 'manager', seat: 'manager', cwd: `${OFFICE}/manager` }

const CHECKS = ['claude plugin validate --strict .', 'claude plugin validate .', 'claude plugin test .']

/** Every command with its answer, for a table of one answer. */
const said = (ctx: GuardCtx, commands: string[], tool = 'Bash'): [string, string | undefined][] => commands.map(command => [command, guardTool(ctx, tool, { command })])
const all = (commands: string[], answer: string | undefined): [string, string | undefined][] => commands.map(command => [command, answer])

describe('the three checks of a version', () => {
  test('pass in the clone: alone, and after one `cd` into it, in both shells', () => {
    const passing = CHECKS.flatMap(check => [check, `cd code && ${check}`, `cd ${CLONE} && ${check}`, `cd "${CLONE}" && ${check}`, `cd ./code && ${check}`, `cd code/ && ${check}`, ` ${check}\n`])

    expect(said(DEV, passing)).toEqual(all(passing, undefined))
    expect(said(DEV, passing, 'PowerShell')).toEqual(all(passing, undefined))
    // The shell stands in the clone already.
    expect(said({ ...DEV, cwd: CLONE }, CHECKS)).toEqual(all(CHECKS, undefined))
  })

  test('on Windows, with a space in the path', () => {
    const office = 'C:\\Users\\b b\\crew\\shop'
    const desk = `${office}\\members\\crew-dev`
    const win: GuardCtx = { ...DEV, home: 'C:\\Users\\b b', office, cwd: desk, ownRoot: desk, clone: `${desk}\\code`, pluginRoot: `${office}\\.crew\\live`, delivered: 'C:\\tools\\crew', roots: [{ name: 'crew-dev', root: desk }] }
    const passing = CHECKS.map(check => `cd "${desk}\\code" && ${check}`)

    expect(said(win, passing, 'PowerShell')).toEqual(all(passing, undefined))
    expect(guardTool(win, 'PowerShell', { command: `cd "C:\\tools\\crew" && ${CHECKS[0]}` })).toBeDefined()
  })

  test('no other form and no other place: another start of Claude is a session, and a check with something beside it is told how it runs', () => {
    const starts = ['claude', 'claude -p hi', 'claude --version', 'claude plugin list', 'claude plugin install crew .', 'claude plugin', 'npx claude plugin test .', 'claude -p "claude plugin test ."']
    const refused = [
      // What a real model typed: the output of all tests is long, so it wants the end of it, a file, or a few lines.
      'claude plugin validate --strict . ; claude plugin test . 2>&1 | tail -120',
      "claude plugin test . > /tmp/crew_test.log 2>&1; grep -n '^(fail)' /tmp/crew_test.log; tail -5 /tmp/crew_test.log",
      "claude plugin validate --strict . | grep -nE 'error|warnings|Validation'",
      'claude plugin test',
      'claude plugin test ..',
      'claude plugin test . --watch',
      'claude plugin test ./tests',
      'claude plugin validate --profile directory .',
      'claude  plugin test .',
      './claude plugin test .',
      '/usr/local/bin/claude plugin test .',
      'claude plugin test . && claude -p hi',
      'claude plugin test .; claude -p hi',
      'claude plugin test . | claude -p hi',
      'claude plugin test .\nclaude -p hi',
      'claude plugin test . &',
      'env A=1 claude plugin test .',
      "bash -c 'claude plugin test .'",
      'cd code && cd src && claude plugin test .',
      'cd code; claude plugin test .',
      'cd code && claude plugin test . && claude -p hi',
      'cd -P code && claude plugin test .',
      'cd "$(echo code)" && claude plugin test .',
      'cd code && claude plugin test . > x',
      // The desk is its own, and no clone.
      `cd ${DESK} && claude plugin test .`,
      'cd code/.. && claude plugin test .',
    ]

    expect(said(DEV, starts)).toEqual(all(starts, SESSION_DENY))
    expect(said(DEV, refused)).toEqual(all(refused, CHECK_DENY))
    expect(said(DEV, refused, 'PowerShell').filter(([, answer]) => answer === undefined)).toEqual([])
    expect(guardTool(DEV, 'Bash', { command: `cd ${SOURCE} && claude plugin test .` })).toBe(OFFICE_DENY)
  })

  test('no other member and not the manager have a clone: for them the checks are commands like any other', () => {
    expect(said(ORDERS, [...CHECKS, 'claude plugin test . | tail -5'])).toEqual(all([...CHECKS, 'claude plugin test . | tail -5'], undefined))
    expect(said({ ...DEV, clone: undefined }, CHECKS)).toEqual(all(CHECKS, undefined))
    expect(said(ORDERS, ['claude plugin install crew .', 'claude plugin test . && claude -p hi', 'npx claude plugin test .'])).toEqual(all(['claude plugin install crew .', 'claude plugin test . && claude -p hi', 'npx claude plugin test .'], SESSION_DENY))
  })
})

describe('what is open and closed to the member that changes Crew', () => {
  test('git in its clone works, and so do the files there', () => {
    const git = ['git status', 'git log --oneline -3', 'git diff origin/live', 'git add -A', 'git commit -m "a star"', 'git merge --no-ff origin/upstream', 'git merge left/shop-w-1-1', 'git cherry-pick refs/undone/1']
    const commands = git.flatMap(command => [`cd code && ${command}`, command.replace('git ', 'git -C code ')])

    expect(commands.map(command => [command, guardCommand(DEV, command)])).toEqual(all(commands, undefined))
    expect(guardTool(DEV, 'Edit', { file_path: `${CLONE}/src/core/guard.ts` })).toBeUndefined()
    expect(guardTool(DEV, 'Read', { file_path: `${CLONE}/docs/MODULES.md` })).toBeUndefined()
    expect(guardTool(DEV, 'Write', { file_path: `${DESK}/notes.md` })).toBeUndefined()
  })

  test('the store, the live folder, the office’s files, a colleague’s repo and the delivered folder are closed, reading and writing', () => {
    for (const path of [`${HOME}/.crew/code.git/refs/heads/live`, `${HOME}/.crew/registry/x.json`, `${LIVE}/hooks/hooks.json`, `${OFFICE}/crew.json`, `${OFFICE}/members/orders/repo/a.ts`, `${SOURCE}/src/a.ts`]) {
      for (const tool of ['Read', 'Edit', 'Write']) expect([path, tool, guardTool(DEV, tool, { file_path: path }) === undefined]).toEqual([path, tool, false])

      expect(guardTool(DEV, 'Bash', { command: `cat ${path}` })).toBeDefined()
    }

    expect(guardTool(DEV, 'Bash', { command: `git --git-dir=${HOME}/.crew/code.git update-ref refs/heads/live HEAD` })).toBe(OFFICE_DENY)
    expect(guardTool(DEV, 'Bash', { command: 'cd code && git push origin work:live' })).toBeDefined()
  })
})

describe('the folder Crew is delivered from, in a session that runs from the live folder', () => {
  test('closed to a member; the manager’s model reads there and changes nothing', () => {
    const path = `${SOURCE}/src/core/guard.ts`

    expect(guardTool(ORDERS, 'Read', { file_path: path })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Bash', { command: `echo x > ${path}` })).toBe(OFFICE_DENY)
    expect(guardTool(MANAGER, 'Read', { file_path: path })).toBeUndefined()
    expect(guardTool(MANAGER, 'Edit', { file_path: path })).toBeDefined()
    expect(guardTool(MANAGER, 'Bash', { command: `rm ${path}` })).toBeDefined()
  })

  test('the manager’s model reads the store and changes nothing in it', () => {
    expect(guardTool(MANAGER, 'Read', { file_path: `${HOME}/.crew/source.json` })).toBeUndefined()
    expect(guardTool(MANAGER, 'Write', { file_path: `${HOME}/.crew/source.json` })).toBeDefined()
  })
})
