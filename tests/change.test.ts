// src/core/change.ts: what a commit of the store says, which files are a delivered Crew, the settings and variables git
// runs with, and the texts a refusal has.

import { describe, expect, test } from 'claude-code/testing'

import {
  FIXED_PATHS,
  LOG_FORMAT,
  SAFETY_CALLS,
  SAFETY_FILES,
  attrPaths,
  changeMessage,
  changeOf,
  cloneConfig,
  configPath,
  conflictText,
  conflictsNamed,
  deliveredBy,
  deliveredWords,
  exported,
  fixedText,
  gitEnv,
  initConfig,
  isCommit,
  isCommitStart,
  isDelivered,
  isDeliveredTop,
  isLower,
  isOwnConfig,
  joinedFiles,
  leftLabel,
  leftParts,
  leftText,
  marksIn,
  noteError,
  noteText,
  ownConfig,
  parseLog,
  parsePlugins,
  parseTree,
  readSource,
  sourceText,
  storeConfig,
  undoneText,
  updateNote,
  versionOf,
  wishLine,
} from '../src/core/change'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)

/** One commit as `git log` prints it in `LOG_FORMAT`. */
function printed(commit: string, parents: string[], message: string, seconds = 1_770_000_000): string {
  return `\x1e${commit}\x1f${parents.join(' ')}\x1f${seconds}\x1f${message}\n`
}

describe('what a commit says', () => {
  test('a change comes back from its own message, whatever it holds', () => {
    const all = [
      { note: 'the pane shows today\u2019s cost', removed: 0, safety: false },
      { note: 'Crew-safety: yes', removed: 2, safety: false },
      { note: 'takes in Crew 0.1.4', removed: 1, safety: true, update: '0.1.4', work: B, wish: 'my shop/W-7' },
      { note: '\u{1f600}'.repeat(100), removed: 0, safety: false },
    ]

    for (const one of all) {
      const [row] = parseLog(printed(A, [B], changeMessage(one)))

      expect(row).toEqual({ ...one, commit: A, at: 1_770_000_000_000, parents: [B] })
    }

    expect(LOG_FORMAT).toBe('--format=%x1e%H%x1f%P%x1f%ct%x1f%B')
  })

  test('the message is the note and a trailer for each thing that is not nothing', () => {
    expect(changeMessage({ note: 'a', removed: 0, safety: false })).toBe('a\n')
    expect(changeMessage({ note: 'a', removed: 2, safety: true, update: '0.1.4', work: C })).toBe(`a\n\nCrew-update: 0.1.4\nCrew-removed-tests: 2\nCrew-safety: yes\nCrew-work: ${C}\n`)
  })

  test('the name of a wish is kept as one visible line, cut when it is long', () => {
    expect(changeMessage({ note: 'a', removed: 0, safety: false, wish: ' x\nCrew-safety: yes ' })).toBe('a\n\nCrew-wish: x Crew-safety: yes\n')
    expect(wishLine('y'.repeat(300)).length).toBe(200)
    expect(changeMessage({ note: 'a', removed: 0, safety: false, wish: ' ' })).toBe('a\n')
  })

  test('a delivered version of a repository names its commit', () => {
    expect([updateNote('0.1.4'), updateNote('0.1.4', 'abc1234' + 'a'.repeat(33))]).toEqual(['Crew 0.1.4', 'Crew 0.1.4 · abc1234'])
  })

  test('a note that reads like a trailer is no trailer', () => {
    // The first line is the note; a trailer stands on a line of its own behind it.
    expect(parseLog(printed(A, [], 'Crew-removed-tests: 5\n'))[0]?.note).toBe('Crew-removed-tests: 5')
    expect(parseLog(printed(A, [], 'Crew-removed-tests: 5\n'))[0]?.removed).toBe(0)
    expect(parseLog(printed(A, [], 'Crew-safety: yes\n'))[0]?.safety).toBe(false)
  })

  test('a commit made by hand is one too: its first line, one visible line of at most 100 characters', () => {
    const rows = parseLog(printed(A, [B, C], `by\u202e hand\r\nmore\r\n`) + printed(B, [], 'x'.repeat(300)) + '\x1enonsense\x1f\x1f')

    expect(rows.map(row => row.commit)).toEqual([A, B])
    expect(rows[0]).toMatchObject({ note: 'by hand', parents: [B, C], removed: 0, safety: false })
    expect(rows[1]?.note.length).toBe(100)
    expect(parseLog('')).toEqual([])
  })

  test('a number of tests that is none counts as nothing', () => {
    expect(parseLog(printed(A, [], 'a\n\nCrew-removed-tests: many\nCrew-work: x\n'))[0]).toEqual({ commit: A, at: 1_770_000_000_000, note: 'a', removed: 0, safety: false, parents: [] })
  })

  test('which delivered commit it brought in: itself, or its second parent', () => {
    const row = (parents: string[], message: string) => parseLog(printed(A, parents, message))[0] ?? { commit: '', at: 0, note: '', removed: 0, safety: false, parents: [] }

    expect(deliveredBy(row([B], 'Crew 0.1.4\n\nCrew-update: 0.1.4\n'))).toBe(A)
    expect(deliveredBy(row([B, C], 'Crew 0.1.4\n\nCrew-update: 0.1.4\n'))).toBe(C)
    expect(deliveredBy(row([B], 'mine\n'))).toBe(undefined)
    expect(changeOf(row([B], 'mine\n'))).toEqual({ commit: A, at: 1_770_000_000_000, note: 'mine', removed: 0, safety: false })
  })

  test('what he reads', () => {
    expect(noteText({ note: 'the pane shows today\u2019s cost', removed: 2, safety: true })).toBe('the pane shows today\u2019s cost · 2 tests removed · safety rule changed')
    expect(noteText({ note: 'a', removed: 1, safety: false })).toBe('a · 1 test removed')
    expect(noteText({ note: 'Crew 0.1.4', removed: 0, safety: false })).toBe('Crew 0.1.4')

    const update = (note: string, version = '0.1.4'): string => noteText({ note, removed: 0, safety: false, update: version })

    for (const note of ['Crew 0.1.4', 'Crew 0.1.4 · 1a2b3c4', 'takes in Crew 0.1.4', 'Crew 0.1.4. And more', 'not Crew 0.1.40, Crew 0.1.4']) expect(update(note)).toBe(note)
    expect(noteText({ note: 'today\u2019s cost', removed: 1, safety: true, update: '0.1.4' })).toBe('today\u2019s cost · with Crew 0.1.4 · 1 test removed · safety rule changed')
    for (const note of ['takes in 0.1.4', 'Crew 0.1.40', 'Crew 0.1.4.1', 'Crew 0.1.4-rc']) expect(update(note)).toBe(`${note} · with Crew 0.1.4`)
  })

  test('a note is one visible line of 1 to 100 characters', () => {
    for (const good of ['a', ' a ', 'x'.repeat(100), '\u{1f600}'.repeat(100), 'bugün · ş']) expect(noteError(good)).toBe(undefined)
    for (const bad of ['', '   ', 'a\nb', 'a\tb', 'a\u202eb', 'x'.repeat(101)]) expect(typeof noteError(bad)).toBe('string')
  })
})

describe('where the delivered Crew comes from', () => {
  test('source.json there and back; anything else is none', () => {
    for (const one of [{ kind: 'installed', id: 'crew@claude-crew', version: '0.1.2', stamp: 's', taken: A } as const, { kind: 'installed', id: 'crew@claude-crew', path: '/code/crew' } as const, { kind: 'folder', path: 'C:\\code\\crew' } as const]) expect(readSource(sourceText(one))).toEqual(one)

    for (const text of [undefined, '', '{', '[]', '{"v":2,"kind":"folder","path":"/x"}', '{"v":1,"kind":"folder"}', '{"v":1,"kind":"installed","id":""}']) expect(readSource(text)).toBe(undefined)
  })

  test('the list of plugins: which folder is read, and whose it is', () => {
    const text = `a warning\n${JSON.stringify([
      { id: 'crew@claude-crew', version: '0.1.2', enabled: true, installPath: '/c/crew/0.1.2', readFromFolder: '/code/crew' },
      { id: 'crew@other', enabled: false, installPath: '/c/other' },
      { id: 'agents@builtin', enabled: true },
      { version: '1' },
      null,
    ])}\n`

    expect(parsePlugins(text)).toEqual([
      { id: 'crew@claude-crew', enabled: true, read: true, folder: '/code/crew' },
      { id: 'crew@other', enabled: false, read: false, folder: '/c/other' },
      { id: 'agents@builtin', enabled: true, read: false },
    ])
    expect(parsePlugins('')).toBe(undefined)
    expect(parsePlugins('{"a":1}')).toBe(undefined)
  })

  test('the version of a manifest, only of Crew\u2019s own', () => {
    expect(versionOf('{"name":"crew","version":"0.1.2"}')).toBe('0.1.2')
    for (const text of [undefined, '{', '{"name":"other","version":"1"}', '{"name":"crew"}', '{"name":"crew","version":"1\\n2"}']) expect(versionOf(text)).toBe(undefined)
  })

  test('which version is lower', () => {
    expect([isLower('0.1.2', '0.1.10'), isLower('0.1.10', '0.1.2'), isLower('0.1', '0.1.0'), isLower('0.9', '1'), isLower('1.0.0-beta', '1.0.0')]).toEqual([true, false, false, true, false])
  })

  test('what belongs to a delivered folder', () => {
    expect(['.claude-plugin', '.gitignore', 'src', 'README.md', 'node_modules', '.git', '.in_use', '.env', '.complete'].filter(isDeliveredTop)).toEqual(['.claude-plugin', '.gitignore', 'src', 'README.md'])
    expect(['.claude-plugin/plugin.json', '.claude-plugin/types/claude-code/index.d.ts', 'docs/node_modules/a.js', 'tests/.keep', '.claude/CLAUDE.md'].filter(isDelivered)).toEqual(['.claude-plugin/plugin.json', 'tests/.keep'])
    expect(deliveredWords(['src', '.git', 'a[b].md']).slice(0, 3)).toEqual([':(top,literal)src', ':(top,literal)a[b].md', ':(top,exclude,glob).claude-plugin/types/**'])
  })

  test('a commit\u2019s name, and the beginning of one', () => {
    expect([A, 'a'.repeat(39), 'a'.repeat(64), 'HEAD', '../../x', A.toUpperCase(), undefined].map(isCommit)).toEqual([true, false, false, false, false, false, false])
    expect([A, A.slice(0, 12), A.slice(0, 7), A.slice(0, 6), 'live', ''].map(isCommitStart)).toEqual([true, true, true, false, false, false])
  })

  test('the files of a commit: links to other repositories are left out, git\u2019s quotes stay', () => {
    const rows = parseTree(`100644 blob ${A}\tsrc/a b.ts\n160000 commit ${B}\tvendor\n100755 blob ${C}\t"a\\tb"\n`)

    expect(rows.map(row => [row.object, row.path])).toEqual([
      [A, 'src/a b.ts'],
      [C, '"a\\tb"'],
    ])
    expect(rows[0]?.line).toBe(`100644 blob ${A}\tsrc/a b.ts`)
  })

  test('a folder that is marked keeps its files out', () => {
    const files = ['README.md', 'docs/a.md', 'docs/private/b.md', 'docs/private/deep/c.md', 'SECRET.md']
    const asked = attrPaths(files)

    expect(asked).toContain('docs/private/')
    expect(asked).toContain('docs/private/deep/')
    expect(exported(files, asked.map(path => `${path}: export-ignore: ${path === 'docs/private/' || path === 'SECRET.md' ? 'set' : 'unspecified'}`).join('\n'))).toEqual(['README.md', 'docs/a.md'])
  })
})

describe('what git runs with', () => {
  test('nothing of the owner\u2019s, nothing a member\u2019s run carries, and a fixed name', () => {
    const env = gitEnv('/h/.crew/git-config', '/x/index', 1_770_000_000_999)

    expect(env).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/h/.crew/git-config', GIT_CONFIG_COUNT: '0', GIT_CONFIG_PARAMETERS: '', GIT_INDEX_FILE: '/x/index', GIT_TERMINAL_PROMPT: '0', GIT_DEFAULT_REF_FORMAT: 'files', LC_ALL: 'C' })
    expect([env.GIT_AUTHOR_NAME, env.GIT_AUTHOR_EMAIL, env.GIT_COMMITTER_NAME, env.GIT_COMMITTER_EMAIL]).toEqual(['Crew', 'crew@localhost', 'Crew', 'crew@localhost'])
    expect([env.GIT_AUTHOR_DATE, env.GIT_COMMITTER_DATE]).toEqual(['@1770000000 +0000', '@1770000000 +0000'])
    // Two that have no value for "not set" name what they would be by themselves.
    expect(gitEnv('/g', '/i', 0, '/x/.git')).toMatchObject({ GIT_COMMON_DIR: '/x/.git', GIT_OBJECT_DIRECTORY: '/x/.git/objects' })
    expect(Object.keys(env)).not.toContain('GIT_COMMON_DIR')
    // An empty one is no repository to git and stops it: these two are named in the command instead.
    expect(Object.keys(env).filter(name => name === 'GIT_DIR' || name === 'GIT_WORK_TREE')).toEqual([])
  })

  test('a path in a settings file', () => {
    expect(configPath('C:\\Users\\b\\.crew')).toBe('"C:/Users/b/.crew"')
    expect(configPath('\\\\nas\\b')).toBe('"//nas/b"')
    expect(configPath('/h/a "b" \\c')).toBe('"/h/a \\"b\\" \\\\c"')
  })

  test('the store takes no push; a clone sends its pushes nowhere', () => {
    expect(storeConfig('/h/code.git')).toContain('[receive]\n\thideRefs = refs/\n')

    const text = cloneConfig('C:\\o\\code\\.git', 'C:\\h\\code.git')

    expect(text).toContain('[remote "origin"]\n\turl = "C:/h/code.git"\n')
    expect(text).toContain('[url "crew-no-push://blocked/"]\n\tpushInsteadOf = "C:/h/code.git"\n')
    for (const line of ['autocrlf = input', 'longpaths = true', 'excludesFile = ""', 'gpgsign = false', 'hooksPath = "C:/h/code.git/HEAD/none"']) expect(text).toContain(`\t${line}\n`)
  })

  test('the settings `init` wrote are kept, and Crew\u2019s are pulled in behind them', () => {
    const init = '[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = /h/code.git\n\tsymlinks = false\n'
    const store = ownConfig(init, true) ?? ''

    expect(store).toBe('[core]\n\trepositoryformatversion = 0\n\tsymlinks = false\n\tbare = true\n[include]\n\tpath = crew.config\n')
    expect(ownConfig(store, true)).toBe(undefined)
    // A second `init` over it writes its two lines again.
    expect(ownConfig(store.replace('bare = true', 'bare = false\n\tworktree = /h'), true)).toBe(store)
    expect(ownConfig(init, false)).toBe(store.replace('bare = true', 'bare = false'))
    expect(ownConfig(ownConfig(init, false) ?? '', false)).toBe(undefined)
    expect([undefined, '', init, store].map(isOwnConfig)).toEqual([false, false, false, true])
  })

  test('nothing else of a clone\u2019s settings is kept: many of them name a program', () => {
    const own = ownConfig('[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tignorecase = true\n', false) ?? ''
    const foreign = [
      '[filter "x"]\n\tclean = run\n\tprocess = run\n',
      '[core]\n\tfsmonitor = run\n\thooksPath = /x\n\tworktree = /x\n\tsshCommand = run\n',
      '[core]\n\tfilemode = true ; \\\n\tfsmonitor = run\n',
      '[CORE] fsmonitor = run\n',
      '[include]\n\tpath = /x/evil.config\n',
      '[includeIf "gitdir:/"]\n\tpath = evil\n',
      '[extensions]\n\tworktreeConfig = true\n',
      '[diff]\n\texternal = run\n[merge "x"]\n\tdriver = run\n',
      '[core]\n\trepositoryformatversion = 1\n\tbare = true\n',
    ]

    for (const text of foreign) {
      expect(ownConfig(own + text, false)).toBe(own)
      expect(ownConfig(text + own, false)).toBe(own)
      expect(ownConfig((own + text).replace(/\n/g, '\r\n'), false)).toBe(own)
    }

    expect(ownConfig(foreign.join(''), false)).toBe('[core]\n\tbare = false\n[include]\n\tpath = crew.config\n')
    expect(initConfig('')).toBe(undefined)
    expect(initConfig('\0\0')).toBe(undefined)
    expect(initConfig(`${foreign.join('')}[x]\n  IgnoreCase=TRUE  \n`)).toBe('[core]\n\tIgnoreCase=TRUE\n')
  })
})

describe('what a change must not do in silence', () => {
  test('the calls that count are lines that call them, not the lines that import them', () => {
    const calls = new RegExp(SAFETY_CALLS)

    expect(calls.test('        deny = guardTool(ctx, tool, input)')).toBe(true)
    expect(calls.test("import { changesFiles, guardTool } from '../src/core/guard'")).toBe(false)
    // Who may start a change, what brings one into an open crew, and what says whose the running turn is.
    for (const line of ['  const proof = hisTurn(st, e.agentId, by)', '    const verdict = kit === undefined ? undefined : judgePlugin(kit, e, $.plugin.root)', '      : createChanger(deps.change, {', '  await noteTurn($, was => withTurn(was, undefined))']) expect(calls.test(line)).toBe(true)
    // Whether a command of the manager's is put to the owner first: the test for it, what runs without it, and the setting.
    for (const line of ['    if (!asksFirst(read.group, office.input().crew.manager.ask)) return NO', '    return await ranForBoss($, st, office, read, false)', '      const changed = setAsk(team, ask)', '    const own = leaving?.ask ?? (await deleteAsk(office, read.sub, name))', '    manager: { sessionId, ...askOf(manager.ask) },']) expect(calls.test(line)).toBe(true)
    for (const file of ['src/core/guard.ts', 'src/core/permissions.ts', 'src/core/remote.ts', 'src/core/shapes.ts', 'src/core/kit.ts', 'src/io/kit.ts', 'src/member/kit.ts', 'src/core/window.ts', 'src/io/window.ts', 'src/core/golive.ts', 'src/host/change.ts']) expect(SAFETY_FILES).toContain(file)
    expect(FIXED_PATHS).toEqual(['.claude-plugin', 'hooks/hooks.json'])
  })

  test('the marks of a conflict: both ends of it, at the start of a line', () => {
    expect(marksIn('a\n<<<<<<< HEAD\r\nb\n=======\nc\n>>>>>>> origin/live\n')).toBe(1)
    for (const text of ['', 'a\n=======\n', '  <<<<<<< HEAD\n  >>>>>>> x\n', '<<<<<<< HEAD\n', '<<<<<<<<<\n>>>>>>>>>\n']) expect(marksIn(text)).toBe(0)
    expect(conflictsNamed('Merge\n\n# Conflicts:\n#\tsrc/a b.ts\n#\tsrc/c.ts\n#\n')).toEqual(['src/a b.ts', 'src/c.ts'])
    expect(conflictsNamed(undefined)).toEqual([])
  })

  test('the files a conflict stood in, by the clone\u2019s own commits', () => {
    const merge = `\x1e${A}\x1f${B} ${C}\x1f${leftText(['src/a b.ts'])}\x1f\n\nsrc/a b.ts\nsrc/c.ts\n`
    const plain = `\x1e${B}\x1f${C}\x1fa note\x1f\n\nsrc/d.ts\n`
    const picked = `\x1e${B}\x1f${C}\x1f${leftText(['src/e.ts'])}\x1f\n\nsrc/e.ts\nsrc/f.ts\n`

    expect(joinedFiles(merge + plain + picked)).toEqual([
      { name: 'src/a b.ts', sides: [B, C] },
      { name: 'src/c.ts', sides: [B, C] },
      { name: 'src/e.ts', sides: [C] },
    ])
    expect(joinedFiles('')).toEqual([])
  })

  test('the branch of a wish: its end tells one from the next', () => {
    expect(leftLabel('shop/W-7')).toBe('shop-w-7')
    expect(leftLabel(`${'long '.repeat(30)}/W-7`)).toMatch(/^[a-z0-9].{0,47}-w-7$/)
    for (const wish of ['', '-', '\u5e97']) expect(leftLabel(wish)).toBe('work')
    expect(leftParts('refs/heads/left/shop-w-7-12')).toEqual({ label: 'shop-w-7', n: 12 })
    expect(leftParts('left/w-1-1')).toEqual({ label: 'w-1', n: 1 })
  })

  test('every refusal ends with what to do', () => {
    expect(conflictText(['a.ts', 'b.ts'])).toBe('the version that is live now does not go together with your work. Conflicts are marked in: a.ts, b.ts. Solve them, then call release again.')

    const row = { commit: B, at: 0, note: 'today\u2019s cost', removed: 0, safety: false, parents: [C] }
    const again = 'Then call release again. Only when the boss asked for that change again, bring it back after the rebase with:'

    expect(undoneText(A, row)).toBe(`your work contains a change the boss took back (today\u2019s cost). Take it out in the clone with:\n  git rebase --onto origin/live ${A}\n${again}\n  git cherry-pick ${B}`)
    expect(undoneText(A, { ...row, update: '0.1.1', parents: [C, A] })).toContain(`\n  git merge --no-ff ${A}`)
    expect(fixedText(['hooks/hooks.json'], 'origin/live')).toContain('\n  git checkout --no-overlay origin/live -- .claude-plugin hooks/hooks.json\n')
  })
})
