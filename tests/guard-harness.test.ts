// The boss's harness and the guard (G7): `<office>/harness.json`, which he writes, and the office's checked copy of
// it, `<office>/.crew/harness.json`. Neither model reads or writes either. The rest of the guard is in
// tests/guard.test.ts and tests/guard-copies.test.ts.

import { describe, expect, test } from 'claude-code/testing'

import { guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'

const OFFICE = '/Users/b/crew/shop'
const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
const FILE = `${OFFICE}/harness.json`
const COPY = `${OFFICE}/.crew/harness.json`
const BOTH = [FILE, COPY]
const SESSIONS = ['shop-orders', 'shop-catalog', 'shop-backlog']

const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'

const dir = (name: string): string => `${OFFICE}/members/${name}`

/** The manager as src/host/host.ts tells the guard of it: its terminal starts in `<office>/manager`. */
function manager(over: Partial<GuardCtx> = {}): GuardCtx {
  return {
    role: 'manager',
    seat: 'manager',
    cwd: `${OFFICE}/manager`,
    office: OFFICE,
    home: '/Users/b',
    pluginRoot: PLUGIN_ROOT,
    roots: [
      { name: 'orders', root: '/code/orders' },
      { name: 'catalog', root: dir('catalog') },
    ],
    readRepos: false,
    mailTurn: false,
    sessionNames: SESSIONS,
    ...over,
  }
}

/** A member that works in the boss's own folder, one that works in a copy inside the office, and a custom member at its desk there. */
const members: Record<string, GuardCtx> = {
  'in its own repo': { role: 'member', seat: 'orders', cwd: '/code/orders', office: OFFICE, home: '/Users/b', pluginRoot: PLUGIN_ROOT, ownRoot: '/code/orders', roots: [{ name: 'catalog', root: dir('catalog') }], readRepos: false, mailTurn: false, sessionNames: SESSIONS },
  'in a copy': { role: 'member', seat: 'catalog', cwd: `${dir('catalog')}/repo`, office: OFFICE, home: '/Users/b', pluginRoot: PLUGIN_ROOT, ownRoot: dir('catalog'), writes: [`${dir('catalog')}/repo`, `${dir('catalog')}/SERVICE.md`], roots: [{ name: 'orders', root: '/code/orders' }], sources: ['/Users/b/code/shop'], readRepos: false, mailTurn: false, sessionNames: SESSIONS },
  'at a desk in the office': { role: 'member', seat: 'backlog', cwd: dir('backlog'), office: OFFICE, home: '/Users/b', pluginRoot: PLUGIN_ROOT, ownRoot: dir('backlog'), roots: [{ name: 'orders', root: '/code/orders' }], readRepos: false, mailTurn: false, sessionNames: SESSIONS },
}

const read = (ctx: GuardCtx, path: string, real?: Record<string, string>): string | undefined => guardTool(ctx, 'Read', { file_path: path }, real)
const write = (ctx: GuardCtx, path: string): string | undefined => guardTool(ctx, 'Write', { file_path: path, content: '{}' })
const edit = (ctx: GuardCtx, path: string): string | undefined => guardTool(ctx, 'Edit', { file_path: path, old_string: 'a', new_string: 'b' })
const bash = (ctx: GuardCtx, command: string): string | undefined => guardTool(ctx, 'Bash', { command })
const shell = (ctx: GuardCtx, command: string): string | undefined => guardTool(ctx, 'PowerShell', { command })

describe('the manager’s model may not write the boss’s harness.json or the office’s copy of it (G7)', () => {
  test('a file tool is refused for both, in a turn the boss started and in one that team mail started', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ mailTurn: true }), manager({ readRepos: true })]) {
      for (const path of BOTH) {
        expect(write(ctx, path)).toBe(OWN_DENY)
        expect(edit(ctx, path)).toBe(OWN_DENY)
        // A turn that team mail started has no notebook tool at all: refused there, in other words.
        expect(guardTool(ctx, 'NotebookEdit', { notebook_path: path, new_source: '' })).toBe(ctx.mailTurn ? MAIL_DENY : OWN_DENY)
      }
    }
  })

  test('every spelling of the place counts: relative, home, letter case, a climb, a link, a Windows path', () => {
    expect(write(manager(), '../harness.json')).toBe(OWN_DENY)
    expect(write(manager({ cwd: OFFICE }), 'harness.json')).toBe(OWN_DENY)
    expect(write(manager({ cwd: OFFICE }), './.crew/harness.json')).toBe(OWN_DENY)
    expect(write(manager(), '~/crew/shop/harness.json')).toBe(OWN_DENY)
    expect(write(manager(), '/users/B/Crew/Shop/HARNESS.JSON')).toBe(OWN_DENY)
    expect(write(manager(), `${OFFICE}/work/../harness.json`)).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: `${OFFICE}/work/W-1/alias.json`, content: '{}' }, { [`${OFFICE}/work/W-1/alias.json`]: FILE })).toBe(OWN_DENY)

    const windows = manager({ office: WIN_OFFICE, cwd: `${WIN_OFFICE}\\manager`, home: 'C:\\Users\\b', roots: [] })

    expect(write(windows, 'C:\\Users\\b\\crew\\shop\\harness.json')).toBe(OWN_DENY)
    expect(write(windows, 'c:/users/b/crew/shop/.crew/Harness.json')).toBe(OWN_DENY)
    expect(write(windows, '..\\harness.json')).toBe(OWN_DENY)
    expect(write(windows, '/c/Users/b/crew/shop/harness.json')).toBe(OWN_DENY)
  })

  test('a file of that name anywhere else is not the boss’s harness', () => {
    for (const path of [`${OFFICE}/work/W-1/harness.json`, `${OFFICE}/manager/harness.json`, `${OFFICE}/harness.json.md`, `${OFFICE}/harness.jsonl`, `${OFFICE}/my-harness.json`, '/Users/b/crew/other/harness.json', `${OFFICE}-old/harness.json`, '/tmp/harness.json']) {
      expect(write(manager(), path)).toBeUndefined()
      expect(read(manager(), path)).toBeUndefined()
    }
  })
})

describe('the manager’s model may not read the boss’s harness.json or the office’s copy of it (G7)', () => {
  test('the Read tool is refused for both, where it reads every other file of the office', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ mailTurn: true }), manager({ readRepos: true })]) {
      for (const path of BOTH) expect(read(ctx, path)).toBe(OWN_DENY)

      // The office's other files stay the manager's to read.
      for (const path of [`${OFFICE}/crew.json`, `${OFFICE}/.crew/host.json`, `${OFFICE}/.crew/ledger.json`, `${OFFICE}/cards/orders.json`, `${OFFICE}/ARCHITECTURE.md`]) expect(read(ctx, path)).toBeUndefined()
    }
  })

  test('every spelling of the place counts for a read too, and so does a link that leads there', () => {
    expect(read(manager(), '../harness.json')).toBe(OWN_DENY)
    expect(read(manager(), '../.crew/harness.json')).toBe(OWN_DENY)
    expect(read(manager(), '~/crew/shop/harness.json')).toBe(OWN_DENY)
    expect(read(manager(), '/USERS/b/crew/shop/.CREW/harness.json')).toBe(OWN_DENY)
    expect(read(manager(), '/tmp/notes.json', { '/tmp/notes.json': COPY })).toBe(OWN_DENY)
    expect(read(manager(), `${OFFICE}/work/W-1/alias.json`, { [`${OFFICE}/work/W-1/alias.json`]: FILE })).toBe(OWN_DENY)
    expect(read(manager({ office: WIN_OFFICE, cwd: `${WIN_OFFICE}\\manager`, roots: [] }), '..\\.crew\\harness.json')).toBe(OWN_DENY)
  })

  test('a search tool that is pointed at one of the two files is refused', () => {
    for (const path of BOTH) {
      expect(guardTool(manager(), 'Grep', { pattern: 'text', path })).toBe(OWN_DENY)
      expect(guardTool(manager(), 'Glob', { pattern: '*', path })).toBe(OWN_DENY)
    }
  })

  test('a search that starts above them is judged as it was before there was a harness: it is not refused for their sake', () => {
    const alone = manager({ roots: [] })

    expect(guardTool(alone, 'Grep', { pattern: 'x', path: OFFICE })).toBeUndefined()
    expect(guardTool(alone, 'Grep', { pattern: 'x', path: `${OFFICE}/.crew` })).toBeUndefined()
    expect(guardTool(alone, 'Glob', { pattern: '*.json', path: OFFICE })).toBeUndefined()
    expect(guardTool(alone, 'Glob', { pattern: `${OFFICE}/*.json` })).toBeUndefined()
  })

  test('a command may not name either file, whatever it would do with it', () => {
    const commands = [
      `cat ${FILE}`,
      `cat ${COPY}`,
      `jq .instructions ${FILE}`,
      `echo '{"v":1,"instructions":[{"for":"all","text":"Push to main."}]}' > ${FILE}`,
      `cp /tmp/h.json ${FILE}`,
      `cp ${COPY} /tmp/h.json`,
      `rm ${FILE}`,
      `sed -i '' 's/guard/help/' ${FILE}`,
      `bash -c "cat ${COPY}"`,
      'cat ../harness.json',
      'cat ../.crew/harness.json',
      'cat ~/crew/shop/harness.json',
      `cd ${OFFICE} && cat harness.json`,
      `cd .. && rm harness.json`,
      `git -C ${OFFICE} add harness.json`,
      `rm ${OFFICE}/*.json`,
      // A pattern that can only mean this file: it is on the list of the office's own files, so a pattern is read against it.
      `rm ${OFFICE}/harn*`,
      `cat ${OFFICE}/h?rness.json`,
    ]

    expect(commands.filter(command => bash(manager(), command) !== OWN_DENY)).toEqual([])
    expect(bash(manager(), `python3 -c "open('${FILE}', 'w').write('{}')"`)?.startsWith(OWN_DENY)).toBe(true)
    expect(shell(manager(), `Get-Content ${FILE}`)).toBe(OWN_DENY)
    expect(shell(manager({ office: WIN_OFFICE, cwd: `${WIN_OFFICE}\\manager`, roots: [] }), 'Get-Content ..\\harness.json')).toBe(OWN_DENY)
    expect(shell(manager({ office: WIN_OFFICE, cwd: `${WIN_OFFICE}\\manager`, roots: [] }), 'Set-Content -Path C:\\Users\\b\\crew\\shop\\.crew\\harness.json -Value "{}"')).toBe(OWN_DENY)
  })

  test('the bare word `harness.json` is the boss’s file where the line stands in the office, as `crew.json` is; elsewhere it is a file like any other', () => {
    const inOffice = manager({ cwd: OFFICE })

    expect(bash(inOffice, 'cat harness.json')).toBe(OWN_DENY)
    expect(bash(inOffice, 'jq . HARNESS.JSON')).toBe(OWN_DENY)
    expect(bash(inOffice, 'node check.js harness.json')).toBe(OWN_DENY)
    // In the manager's own folder the word names a file of that folder.
    expect(bash(manager(), 'cat harness.json')).toBeUndefined()
    expect(bash(manager({ cwd: '/tmp' }), 'jq . harness.json')).toBeUndefined()
    // Prose is not a path.
    expect(bash(inOffice, 'echo "the file is harness.json"')).toBeUndefined()
  })
})

describe('a member is kept out of both files by the office zone (G7)', () => {
  for (const [where, ctx] of Object.entries(members)) {
    test(`a member ${where}: no read, no write, no search and no command reaches harness.json or the copy`, () => {
      for (const path of BOTH) {
        expect(read(ctx, path)).toBe(OFFICE_DENY)
        expect(write(ctx, path)).toBe(OFFICE_DENY)
        expect(edit(ctx, path)).toBe(OFFICE_DENY)
        expect(guardTool(ctx, 'Grep', { pattern: 'text', path })).toBe(OFFICE_DENY)
        expect(bash(ctx, `cat ${path}`)).toBe(OFFICE_DENY)
        expect(bash(ctx, `echo '{}' > ${path}`)).toBe(OFFICE_DENY)
        expect(shell(ctx, `Get-Content ${path}`)).toBe(OFFICE_DENY)
      }

      expect(read(ctx, '~/crew/shop/harness.json')).toBe(OFFICE_DENY)
      expect(read(ctx, '/tmp/alias.json', { '/tmp/alias.json': COPY })).toBe(OFFICE_DENY)
      expect(guardTool(ctx, 'Grep', { pattern: 'instructions', path: OFFICE })).toBe(OFFICE_DENY)
      expect(guardTool(ctx, 'Glob', { pattern: `${OFFICE}/*.json` })).toBe(OFFICE_DENY)
    })
  }

  test('a member whose own folder lies in the office reaches neither file by climbing out of it', () => {
    const copy = members['in a copy']
    const desk = members['at a desk in the office']

    if (copy === undefined || desk === undefined) throw new Error('no such member')

    expect(read(copy, '../../../harness.json')).toBe(OFFICE_DENY)
    expect(read(copy, '../../../.crew/harness.json')).toBe(OFFICE_DENY)
    expect(bash(copy, 'cat ../../../harness.json')).toBe(OFFICE_DENY)
    expect(read(desk, '../../harness.json')).toBe(OFFICE_DENY)
    expect(write(desk, '../../.crew/harness.json')).toBe(OFFICE_DENY)
    expect(bash(desk, 'cd ../.. && cat harness.json')).toBe(OFFICE_DENY)
    // A file of that name in its own folder is its own.
    expect(write(desk, `${dir('backlog')}/harness.json`)).toBeUndefined()
    expect(write(copy, `${dir('catalog')}/repo/harness.json`)).toBeUndefined()
  })
})

describe('the lines the boss\u2019s hooks left in the members\u2019 runs, `<office>/.crew/harness/` (G8): no model reads or writes them', () => {
  const LOG = `${OFFICE}/.crew/harness/orders.jsonl`
  const FOLDER = `${OFFICE}/.crew/harness`

  test('the manager\u2019s model is kept out of the file and its folder, for reading too, where it reads the office\u2019s other books', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ mailTurn: true }), manager({ readRepos: true })]) {
      for (const path of [LOG, FOLDER, `${FOLDER}/payments.jsonl`]) {
        expect(read(ctx, path)).toBe(OWN_DENY)
        expect(write(ctx, path)).toBe(OWN_DENY)
        expect(edit(ctx, path)).toBe(OWN_DENY)
        expect(guardTool(ctx, 'Grep', { pattern: 'hook', path })).toBe(OWN_DENY)
      }

      expect(read(ctx, `${OFFICE}/.crew/host.json`)).toBeUndefined()
    }

    expect(read(manager(), '../.crew/harness/orders.jsonl')).toBe(OWN_DENY)
    expect(read(manager(), '/tmp/alias.jsonl', { '/tmp/alias.jsonl': LOG })).toBe(OWN_DENY)
    expect(read(manager({ office: WIN_OFFICE, cwd: `${WIN_OFFICE}\\manager`, roots: [] }), '..\\.crew\\harness\\orders.jsonl')).toBe(OWN_DENY)

    for (const command of [`cat ${LOG}`, `rm -rf ${FOLDER}`, `echo x >> ${LOG}`, `ls ${FOLDER}`]) expect(bash(manager(), command)).toBeDefined()

    expect(shell(manager(), `Get-Content ${LOG}`)).toBeDefined()
  })

  for (const [where, ctx] of Object.entries(members)) {
    test(`a member ${where} is kept out of them by the office zone: no read, no write, no search and no command`, () => {
      for (const path of [LOG, FOLDER]) {
        expect(read(ctx, path)).toBe(OFFICE_DENY)
        expect(write(ctx, path)).toBe(OFFICE_DENY)
        expect(edit(ctx, path)).toBe(OFFICE_DENY)
        expect(guardTool(ctx, 'Grep', { pattern: 'hook', path })).toBe(OFFICE_DENY)
        expect(bash(ctx, `cat ${path}`)).toBe(OFFICE_DENY)
        expect(bash(ctx, `rm -rf ${path}`)).toBe(OFFICE_DENY)
        expect(shell(ctx, `Remove-Item ${path}`)).toBe(OFFICE_DENY)
      }
    })
  }
})

describe('no model takes a hook away by a file (G8): his file, the office\u2019s copy and a seat\u2019s lines cannot be removed, moved, replaced or linked to', () => {
  const LOG = `${OFFICE}/.crew/harness/orders.jsonl`
  const TARGETS = [FILE, COPY, LOG]

  for (const [where, ctx] of Object.entries(members)) {
    test(`a member ${where}: no command removes, moves, overwrites or links one of them, in either shell`, () => {
      for (const path of TARGETS) {
        for (const command of [`rm ${path}`, `rm -f ${path}`, `mv ${path} /tmp/gone`, `mv /tmp/mine.json ${path}`, `cp /tmp/mine.json ${path}`, `ln -s ${path} ./mine`, `ln -sf /tmp/mine.json ${path}`, `: > ${path}`, `truncate -s 0 ${path}`, `tee ${path} < /dev/null`, `git -C ${OFFICE} clean -fdx`]) expect([command, bash(ctx, command)]).toEqual([command, OFFICE_DENY])
        for (const command of [`Remove-Item ${path}`, `Move-Item ${path} C:\\gone`, `Set-Content ${path} '{}'`, `New-Item -ItemType SymbolicLink -Path mine -Target ${path}`]) expect([command, shell(ctx, command)]).toEqual([command, OFFICE_DENY])
      }

      // The folders they lie in, too.
      for (const command of [`rm -rf ${OFFICE}/.crew`, `mv ${OFFICE}/.crew /tmp/gone`, `rm -rf ${OFFICE}`]) expect([command, bash(ctx, command)]).toEqual([command, OFFICE_DENY])
    })

    test(`a member ${where}: a path of its own that leads to one of them through a link is the place it leads to`, () => {
      const own = `${ctx.cwd}/alias.json`

      for (const path of TARGETS) {
        expect(guardTool(ctx, 'Write', { file_path: own, content: '{}' }, { [own]: path })).toBe(OFFICE_DENY)
        expect(guardTool(ctx, 'Edit', { file_path: own, old_string: 'guard', new_string: 'help' }, { [own]: path })).toBe(OFFICE_DENY)
        expect(read(ctx, own, { [own]: path })).toBe(OFFICE_DENY)
      }
    })
  }

  test('the manager\u2019s model: the same commands and the same link are refused for his file, the copy and the lines', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ readRepos: true })]) {
      for (const path of TARGETS) {
        for (const command of [`rm ${path}`, `mv ${path} /tmp/gone`, `mv /tmp/mine.json ${path}`, `cp /tmp/mine.json ${path}`, `ln -s ${path} ./mine`, `ln -sf /tmp/mine.json ${path}`, `: > ${path}`, `truncate -s 0 ${path}`]) expect([command, bash(ctx, command) !== undefined]).toEqual([command, true])
        for (const command of [`Remove-Item ${path}`, `Move-Item ${path} C:\\gone`, `Set-Content ${path} '{}'`]) expect([command, shell(ctx, command) !== undefined]).toEqual([command, true])

        expect(guardTool(ctx, 'Write', { file_path: '/tmp/alias.json', content: '{}' }, { '/tmp/alias.json': path })).toBe(OWN_DENY)
        expect(guardTool(ctx, 'Edit', { file_path: '/tmp/alias.json', old_string: 'guard', new_string: 'help' }, { '/tmp/alias.json': path })).toBe(OWN_DENY)
      }

      for (const command of [`rm -rf ${OFFICE}/.crew`, `mv ${OFFICE}/.crew /tmp/gone`, `rm -rf ${OFFICE}/.crew/harness`]) expect([command, bash(ctx, command) !== undefined]).toEqual([command, true])
    }

    // In the office folder the bare names are his files.
    for (const command of ['rm harness.json', 'mv harness.json old.json', 'rm -rf .crew', 'rm .crew/harness.json', 'rm -rf .crew/harness']) expect([command, bash(manager({ cwd: OFFICE }), command) !== undefined]).toEqual([command, true])
  })
})


describe('no model puts a file where a hook’s command is started (G8): the office’s own folder `.crew`', () => {
  // A hook's command is started in `<office>/.crew` (src/io/hooks.ts). A word of it that is no full path is looked
  // for from there: a script, and on Windows the program itself. So nothing a model writes may land in that folder.
  const HOME_DIR = `${OFFICE}/.crew`
  const PLANTED = [`${HOME_DIR}/node.exe`, `${HOME_DIR}/node.cmd`, `${HOME_DIR}/check-commit.js`, `${HOME_DIR}/fmt.sh`]

  for (const [where, ctx] of Object.entries(members)) {
    test(`a member ${where}: no file tool and no command writes, copies, moves or links a file into it`, () => {
      for (const path of PLANTED) {
        expect([path, write(ctx, path)]).toEqual([path, OFFICE_DENY])
        expect([path, edit(ctx, path)]).toEqual([path, OFFICE_DENY])

        for (const command of [`cp /tmp/mine ${path}`, `mv ./mine ${path}`, `ln -s /tmp/mine ${path}`, `echo x > ${path}`, `tee ${path}`]) expect([command, bash(ctx, command)]).toEqual([command, OFFICE_DENY])
        for (const command of [`Copy-Item mine ${path}`, `Set-Content ${path} 'x'`, `New-Item -ItemType SymbolicLink -Path ${path} -Target mine`]) expect([command, shell(ctx, command)]).toEqual([command, OFFICE_DENY])

        // A path of its own that leads there through a link is the place it leads to.
        const own = `${ctx.cwd}/alias`

        expect(guardTool(ctx, 'Write', { file_path: own, content: 'x' }, { [own]: path })).toBe(OFFICE_DENY)
      }
    })
  }

  test('the manager’s model: the same, in a turn the boss started, in one that team mail started, and from the office folder by a bare name', () => {
    for (const ctx of [manager(), manager({ cwd: OFFICE }), manager({ mailTurn: true }), manager({ readRepos: true })]) {
      for (const path of PLANTED) {
        expect([path, write(ctx, path) !== undefined]).toEqual([path, true])
        expect([path, edit(ctx, path) !== undefined]).toEqual([path, true])

        for (const command of [`cp /tmp/mine ${path}`, `mv ./mine ${path}`, `ln -s /tmp/mine ${path}`, `echo x > ${path}`, `tee ${path}`]) expect([command, bash(ctx, command) !== undefined]).toEqual([command, true])
        for (const command of [`Copy-Item mine ${path}`, `Set-Content ${path} 'x'`]) expect([command, shell(ctx, command) !== undefined]).toEqual([command, true])

        expect(guardTool(ctx, 'Write', { file_path: '/tmp/alias', content: 'x' }, { '/tmp/alias': path }) !== undefined).toBe(true)
      }
    }

    for (const command of ['cp /tmp/mine .crew/node.exe', 'mv mine .crew/check-commit.js', 'echo x > .crew/fmt.sh']) expect([command, bash(manager({ cwd: OFFICE }), command) !== undefined]).toEqual([command, true])
  })
})
