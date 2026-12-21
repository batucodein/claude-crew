import { describe, expect, test } from 'claude-code/testing'

import { branchPrefix, changedCount, copied, copyArgv, directBranch, gitError, homeBranch, lacksText, parseBranches, parseLocate, parseStatus, parseTrees, parseUntracked, sortUntracked, sourceOf, standing, workBranch } from '../src/core/copies'

/** The folders of a `git worktree list --porcelain` text that count as copies. */
const parseWorktrees = (stdout: string): string[] => standing(parseTrees(stdout))

// The git texts below were recorded from git 2.50.1 (macOS, 2026-11-11) in a scratch repo; `L` stands for the folder
// it lay in. Do not invent lines here: record them.
const L = '/Users/b/lab'

describe('the branches of a copy (design E26)', () => {
  test('parked on crew/<name>/_home, work on crew/<name>/<work>, direct work on crew/<name>/direct', () => {
    expect(homeBranch('orders')).toBe('crew/orders/_home')
    expect(workBranch('orders')).toBe('crew/orders/<work>')
    expect(directBranch('orders')).toBe('crew/orders/direct')
    // Two members of one repo never name the same branch.
    expect(homeBranch('catalog')).not.toBe(homeBranch('orders'))
    // Every one of them starts with the member's own prefix.
    expect(branchPrefix('orders')).toBe('crew/orders/')
    expect([homeBranch('orders'), workBranch('orders'), directBranch('orders')].every(branch => branch.startsWith(branchPrefix('orders')))).toBe(true)
  })

  // Recorded: `git for-each-ref refs/heads/crew/x/`.
  test('parseBranches: the names of `git for-each-ref refs/heads/…`, a line each', () => {
    expect(parseBranches('2d2e7a86828e2855324941d6819a664b206fea82 commit\trefs/heads/crew/x/W-1\n2d2e7a86828e2855324941d6819a664b206fea82 commit\trefs/heads/crew/x/_home\n')).toEqual(['crew/x/W-1', 'crew/x/_home'])
    expect(parseBranches('2d2e7a8 commit\trefs/heads/crew/x/W-1\r\n')).toEqual(['crew/x/W-1'])
    expect(parseBranches('')).toEqual([])
    expect(parseBranches('fatal: not a git repository\n')).toEqual([])
  })
})

describe('gitError: git\u2019s own first error line', () => {
  test('the fatal line, whatever git printed before it', () => {
    expect(gitError({ code: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' })).toBe('fatal: not a git repository (or any of the parent directories): .git')
    // Recorded: `worktree add` onto a folder that is there prints its progress line first.
    expect(gitError({ code: 128, stdout: '', stderr: `Preparing worktree (new branch 'crew/pay/_home')\nfatal: '${L}/office3/members/pay/repo' already exists\n` })).toBe(`fatal: '${L}/office3/members/pay/repo' already exists`)
    expect(gitError({ code: 128, stdout: '', stderr: `fatal: 'crew/catalog/_home' is already used by worktree at '${L}/office/members/catalog/repo'\n` })).toBe(`fatal: 'crew/catalog/_home' is already used by worktree at '${L}/office/members/catalog/repo'`)
    expect(gitError({ code: 1, stdout: '', stderr: "error: branch 'crew/catalog/_home' not found\n" })).toBe("error: branch 'crew/catalog/_home' not found")
  })

  test('no fatal line: the first line there is; nothing at all: the exit code', () => {
    expect(gitError({ code: -1, stdout: '', stderr: 'timed out after 600000 ms\n' })).toBe('timed out after 600000 ms')
    expect(gitError({ code: 2, stdout: 'something on stdout\n', stderr: '' })).toBe('something on stdout')
    expect(gitError({ code: 3, stdout: '', stderr: ' \r\n' })).toBe('git failed (3)')
  })
})

describe('parseLocate and sourceOf: which repo a hired folder lies in (design E24 step 1)', () => {
  test('the top of a repo: no prefix, the repository is its .git', () => {
    const at = parseLocate(`${L}/shop\n\n${L}/shop/.git\n`)

    expect(at).toEqual({ top: `${L}/shop`, owns: '', common: `${L}/shop/.git` })
    expect(sourceOf(`${L}/shop`, `${L}/shop/.git`)).toBe(`${L}/shop`)
  })

  test('a folder inside a repo: the prefix without its last slash', () => {
    expect(parseLocate(`${L}/shop\nservices/catalog/\n${L}/shop/.git\n`)).toEqual({ top: `${L}/shop`, owns: 'services/catalog', common: `${L}/shop/.git` })
  })

  test('hired from one of the boss\u2019s own linked worktrees: the source is the main working tree, which outlives it', () => {
    const at = parseLocate(`${L}/shop-feature\nservices/payments/\n${L}/shop/.git\n`)

    expect(at).toEqual({ top: `${L}/shop-feature`, owns: 'services/payments', common: `${L}/shop/.git` })
    expect(sourceOf(`${L}/shop-feature`, `${L}/shop/.git`)).toBe(`${L}/shop`)
  })

  test('a repository that is not a folder named .git: the working tree itself is the source', () => {
    expect(sourceOf('/code/shop', '/srv/git/shop.git')).toBe('/code/shop')
  })

  test('Windows: git writes its paths with forward slashes, and CRLF does not matter', () => {
    expect(parseLocate('C:/code/shop\r\nservices/catalog/\r\nC:/code/shop/.git\r\n')).toEqual({ top: 'C:/code/shop', owns: 'services/catalog', common: 'C:/code/shop/.git' })
    expect(sourceOf('C:/code/shop', 'C:/code/shop/.git')).toBe('C:/code/shop')
  })

  test('anything else is no answer', () => {
    expect(parseLocate('')).toBeUndefined()
    expect(parseLocate('fatal: not a git repository\n')).toBeUndefined()
    expect(parseLocate(`${L}/shop\n\n`)).toBeUndefined()
    expect(parseLocate('shop\n\n.git\n')).toBeUndefined()
  })
})

describe('what a copy lacks (design E24 step 7)', () => {
  // Recorded: `git -C L/shop ls-files -z --others --directory`.
  const OTHERS = '.env\0.env.local\0config/\0debug.log\0node_modules/\0services/catalog/local.properties\0services/catalog/secrets/\0services/new/\0'
  // Recorded: `git -C L/shop status --porcelain -z` (one rename, one change, one added file, five untracked).
  const STATUS = 'R  docs/GUIDE.md\0docs/README.md\0 M services/catalog/main.go\0A  services/payments/added.go\0?? .env\0?? config/\0?? services/catalog/local.properties\0?? services/catalog/secrets/\0?? services/new/\0'

  test('parseUntracked: the names between the NULs, a folder with its slash', () => {
    expect(parseUntracked(OTHERS)).toEqual(['.env', '.env.local', 'config/', 'debug.log', 'node_modules/', 'services/catalog/local.properties', 'services/catalog/secrets/', 'services/new/'])
    expect(parseUntracked('')).toEqual([])
    expect(parseUntracked('ayarlar/çevre/.env\0')).toEqual(['ayarlar/çevre/.env'])
  })

  test('changedCount: tracked files that are changed and not committed; a rename is one, what git does not track is none', () => {
    expect(changedCount(STATUS)).toBe(3)
    expect(changedCount('')).toBe(0)
    expect(changedCount('?? .env\0?? notes/\0')).toBe(0)
    expect(changedCount(' M a.go\0 D b.go\0MM c.go\0')).toBe(3)
    // The old name of a rename is not read as an entry, whatever it looks like.
    expect(changedCount('R  new.go\0 M old.go\0')).toBe(1)
    expect(changedCount('RM new.go\0old.go\0C  copy.go\0from.go\0 M last.go\0')).toBe(3)
  })

  test('sortUntracked: files before folders, config-like names (.env*, *.local*, *.properties, *.json) first', () => {
    expect(sortUntracked(parseUntracked(OTHERS))).toEqual(['.env', '.env.local', 'services/catalog/local.properties', 'debug.log', 'config/', 'node_modules/', 'services/catalog/secrets/', 'services/new/'])
    expect(sortUntracked(['notes.txt', 'zz.json', 'a/', 'App.Local.yaml', 'KEY.PROPERTIES', '.ENV.test'])).toEqual(['zz.json', 'App.Local.yaml', 'KEY.PROPERTIES', '.ENV.test', 'notes.txt', 'a/'])
    // A folder is never taken for a config file by its name.
    expect(sortUntracked(['.env/', 'b.txt'])).toEqual(['b.txt', '.env/'])
  })

  test('lacksText: the design\u2019s line, word for word', () => {
    expect(lacksText('catalog', { untracked: ['.env', '.env.test'], changed: 0, submodules: false })).toBe(' · not in its copy: .env, .env.test')
    expect(lacksText('catalog', { untracked: ['.env', '.env.test', 'a', 'b', 'c', 'd', 'e/', 'f/', 'g/'], changed: 2, submodules: false })).toBe(' · not in its copy: .env, .env.test, a, b, c, d (+3: /crew bring catalog) · 2 changed files')
    expect(lacksText('catalog', { untracked: [], changed: 1, submodules: true })).toBe(' · 1 changed file · submodules are not checked out')
    expect(lacksText('catalog', { untracked: [], changed: 0, submodules: true })).toBe(' · submodules are not checked out')
    // Six names are all shown; nothing more to point at.
    expect(lacksText('orders', { untracked: ['1', '2', '3', '4', '5', '6'], changed: 0, submodules: false })).toBe(' · not in its copy: 1, 2, 3, 4, 5, 6')
    expect(lacksText('orders', { untracked: [], changed: 0, submodules: false })).toBe('')
  })

  test('lacksText: branches his repo already holds under the member’s name are named last, six at most', () => {
    expect(lacksText('orders', { untracked: [], changed: 0, submodules: false, branches: [] })).toBe('')
    expect(lacksText('orders', { untracked: [], changed: 0, submodules: false, branches: ['crew/orders/W-1'] })).toBe(' · branches from before: crew/orders/W-1')
    expect(lacksText('orders', { untracked: ['.env'], changed: 1, submodules: true, branches: ['crew/orders/W-1', 'crew/orders/direct'] })).toBe(' · not in its copy: .env · 1 changed file · submodules are not checked out · branches from before: crew/orders/W-1, crew/orders/direct')
    expect(lacksText('o', { untracked: [], changed: 0, submodules: false, branches: ['1', '2', '3', '4', '5', '6', '7', '8'] })).toBe(' · branches from before: 1, 2, 3, 4, 5, 6 (+2)')
  })
})

describe('parseTrees and standing: the copies a repo knows (design E24, the check at an office\u2019s start)', () => {
  // Recorded: `git -C L/shop worktree list --porcelain -z` and the same without `-z`.
  const LISTED_Z = `worktree ${L}/shop\0HEAD fef4adb254f537c3a2839056c7984f361191f112\0branch refs/heads/main\0\0worktree ${L}/office/members/catalog/repo\0HEAD fef4adb254f537c3a2839056c7984f361191f112\0branch refs/heads/crew/catalog/_home\0\0`
  const LISTED = `worktree ${L}/shop\nHEAD fef4adb254f537c3a2839056c7984f361191f112\nbranch refs/heads/main\n\nworktree ${L}/office/members/catalog/repo\nHEAD fef4adb254f537c3a2839056c7984f361191f112\nbranch refs/heads/crew/catalog/_home\n\n`
  // Recorded after the copy's folder was deleted by hand: git still lists it, marked prunable.
  const GONE_Z = `worktree ${L}/shop\0HEAD fef4adb254f537c3a2839056c7984f361191f112\0branch refs/heads/main\0\0worktree ${L}/office/members/orders/repo\0HEAD fef4adb254f537c3a2839056c7984f361191f112\0branch refs/heads/crew/orders/_home\0prunable gitdir file points to non-existent location\0\0worktree ${L}/shop-feature\0HEAD fef4adb254f537c3a2839056c7984f361191f112\0detached\0\0`

  test('with -z and without: the same folders', () => {
    expect(parseWorktrees(LISTED_Z)).toEqual([`${L}/shop`, `${L}/office/members/catalog/repo`])
    expect(parseWorktrees(LISTED)).toEqual([`${L}/shop`, `${L}/office/members/catalog/repo`])
    expect(parseWorktrees(LISTED.replace(/\n/g, '\r\n'))).toEqual([`${L}/shop`, `${L}/office/members/catalog/repo`])
  })

  test('a copy git cannot find on disk any more is not one', () => {
    expect(parseWorktrees(GONE_Z)).toEqual([`${L}/shop`, `${L}/shop-feature`])
  })

  test('a text that ends without its last empty line, and no text', () => {
    expect(parseWorktrees(`worktree ${L}/shop\nHEAD fef4adb\nbranch refs/heads/main`)).toEqual([`${L}/shop`])
    expect(parseWorktrees('')).toEqual([])
  })

  // Recorded (a repo of 20,000 files, `git worktree add` killed a quarter of a second in): git keeps the worktree,
  // with a part of its files, and locks it with the reason it gives a checkout that is under way.
  const CUT_OFF = `worktree ${L}/big\nHEAD c2682540977eb9318187db6b3b8e3b592d1e4500\nbranch refs/heads/main\n\nworktree ${L}/office/members/lost/repo\nHEAD c2682540977eb9318187db6b3b8e3b592d1e4500\nbranch refs/heads/crew/lost/_home\nlocked initializing\n\n`

  test('a copy whose checkout did not finish is not one: git lists it locked, with a reason', () => {
    expect(parseWorktrees(CUT_OFF)).toEqual([`${L}/big`])
    expect(parseWorktrees(CUT_OFF.replace(/\n/g, '\0'))).toEqual([`${L}/big`])
    // Git writes the reason in the language it speaks (its messages are translated): any reason counts.
    expect(parseWorktrees(CUT_OFF.replace('locked initializing', 'locked ilklendiriliyor'))).toEqual([`${L}/big`])
  })

  // Recorded: `git worktree lock <path>` and `git worktree lock --reason "on the usb disk" <path>`.
  test('a lock of the boss’s own that names no reason is still a copy', () => {
    expect(parseWorktrees(CUT_OFF.replace('locked initializing', 'locked'))).toEqual([`${L}/big`, `${L}/office/members/lost/repo`])
    expect(parseWorktrees(CUT_OFF.replace('locked initializing', 'locked on the usb disk'))).toEqual([`${L}/big`])
  })

  test('parseTrees: every record, with its branch, whether its folder is gone and what it is locked for', () => {
    expect(parseTrees(GONE_Z)).toEqual([
      { path: `${L}/shop`, branch: 'refs/heads/main', gone: false },
      { path: `${L}/office/members/orders/repo`, branch: 'refs/heads/crew/orders/_home', gone: true },
      { path: `${L}/shop-feature`, branch: '', gone: false },
    ])
    expect(parseTrees(CUT_OFF)[1]).toEqual({ path: `${L}/office/members/lost/repo`, branch: 'refs/heads/crew/lost/_home', gone: false, lock: 'initializing' })
    expect(parseTrees(CUT_OFF.replace('locked initializing', 'locked'))[1]?.lock).toBe('')
    expect(standing(parseTrees(GONE_Z))).toEqual(parseWorktrees(GONE_Z))
    expect(parseTrees('')).toEqual([])
  })
})

describe('copyArgv: one file, byte for byte, by a program that reads its own arguments (design E27)', () => {
  test('macOS and Linux: mkdir -p, then cp -p', () => {
    expect(copyArgv(false, '/code/shop/services/catalog/secrets/dev.env', '/Users/b/crew/shop/members/catalog/repo/services/catalog/secrets/dev.env')).toEqual([
      ['mkdir', '-p', '/Users/b/crew/shop/members/catalog/repo/services/catalog/secrets'],
      ['cp', '-p', '/code/shop/services/catalog/secrets/dev.env', '/Users/b/crew/shop/members/catalog/repo/services/catalog/secrets/dev.env'],
    ])
    expect(copied(false, 0)).toBe(true)
    expect(copied(false, 1)).toBe(false)
    expect(copied(false, -1)).toBe(false)
  })

  // Windows cannot be run here: this is the command line as the design gives it, compared as text.
  test('Windows: robocopy <from folder> <to folder> <file> /R:1 /W:1 /NJH /NJS /NP; no path ever stands on a cmd line', () => {
    const argv = copyArgv(true, 'C:\\R&D\\shop (new)\\android\\key.properties', 'C:\\Users\\b\\crew\\shop\\members\\app\\repo\\android\\key.properties')

    expect(argv).toEqual([['robocopy', 'C:\\R&D\\shop (new)\\android', 'C:\\Users\\b\\crew\\shop\\members\\app\\repo\\android', 'key.properties', '/R:1', '/W:1', '/NJH', '/NJS', '/NP']])
    expect(argv.flat()).not.toContain('cmd.exe')
    // git writes a Windows path with forward slashes, and robocopy reads `/` as the start of a switch: both folders
    // are written with backslashes, whichever way they came.
    expect(copyArgv(true, 'C:/code/shop/.env', 'C:\\crew\\shop\\members\\orders\\repo\\.env')[0]?.slice(0, 4)).toEqual(['robocopy', 'C:\\code\\shop', 'C:\\crew\\shop\\members\\orders\\repo', '.env'])
    expect(copyArgv(true, 'C:/code/shop/services/catalog/secrets/dev.env', 'C:/crew/shop/members/catalog/repo/services/catalog/secrets/dev.env')[0]?.slice(0, 4)).toEqual(['robocopy', 'C:\\code\\shop\\services\\catalog\\secrets', 'C:\\crew\\shop\\members\\catalog\\repo\\services\\catalog\\secrets', 'dev.env'])
  })

  test('Windows: an exit code below 8 is success (0 nothing to copy, 1 copied, 2 and 4 extra or mismatched files)', () => {
    expect([0, 1, 2, 3, 4, 7].every(code => copied(true, code))).toBe(true)
    expect([8, 9, 16, -1].some(code => copied(true, code))).toBe(false)
  })
})

describe('what git says of the folder a member works in (G6)', () => {
  // Recorded: `git --no-optional-locks status --porcelain -z --branch` (git 2.50.1, macOS, 2026-11-25) in a repo on the
  // branch `review-2` with changed files and one that git does not track; the first three and the last of its entries.
  const STATUS = '## review-2\0 M hooks/register.tsx\0 M src/core/books.ts\0 M src/core/config.ts\0?? src/core/prices.ts\0'
  // Recorded in the same way in a repo with nothing changed.
  const CLEAN = '## main\0'

  test('parseStatus: the branch of the first entry, how many entries follow it, and the first three of their names', () => {
    expect(parseStatus(STATUS)).toEqual({ branch: 'review-2', files: 4, names: ['hooks/register.tsx', 'src/core/books.ts', 'src/core/config.ts'] })
    expect(parseStatus(CLEAN)).toEqual({ branch: 'main', files: 0, names: [] })
  })

  test('parseStatus: what git does not track counts (a file a run made is a change); the second name of a rename is no entry of its own', () => {
    // The entries are the ones recorded for `status --porcelain -z` above (one rename, one change, one added file, five untracked).
    const entries = 'R  docs/GUIDE.md\0docs/README.md\0 M services/catalog/main.go\0A  services/payments/added.go\0?? .env\0?? config/\0?? services/catalog/local.properties\0?? services/catalog/secrets/\0?? services/new/\0'

    expect(parseStatus(`## crew/catalog/W-3\0${entries}`)).toEqual({ branch: 'crew/catalog/W-3', files: 8, names: ['docs/GUIDE.md', 'services/catalog/main.go', 'services/payments/added.go'] })
    // Asked without the branch line, the entries read the same and there is no branch.
    expect(parseStatus(entries)).toEqual({ branch: '', files: 8, names: ['docs/GUIDE.md', 'services/catalog/main.go', 'services/payments/added.go'] })
    expect(parseStatus('')).toEqual({ branch: '', files: 0, names: [] })
  })

  // Not recorded: with `-z` git's manual says a name is written as it is, with no quoting. No file of such a name was made.
  test('parseStatus: a name is kept as one line whatever it holds (a line break, an escape sequence), and a long one keeps its last 120 characters', () => {
    expect(parseStatus('## main\0?? notes\nof today.md\0 M a\tb\r\n.ts\0?? \u001b[31mred\u0007.ts\0').names).toEqual(['notes of today.md', 'a b .ts', '[31mred .ts'])

    const deep = `${'packages/'.repeat(30)}checkout.ts`
    const shown = parseStatus(`## main\0 M ${deep}\0`).names[0] ?? ''

    expect(deep.length).toBe(281)
    expect(shown).toHaveLength(120)
    expect(shown).toStartWith('… ')
    expect(shown).toEndWith('packages/packages/checkout.ts')
    // At the length a record keeps, a name is as git wrote it.
    expect(parseStatus(`## main\0 M ${'a'.repeat(120)}\0`).names).toEqual(['a'.repeat(120)])
    // A name of nothing that can be shown is counted and not named: the next ones are.
    expect(parseStatus('## main\0?? \n\0 M a.ts\0 M b.ts\0 M c.ts\0 M d.ts\0')).toEqual({ branch: 'main', files: 5, names: ['a.ts', 'b.ts', 'c.ts'] })
  })

  // Not recorded: the three lines below are as git's own source writes them (no repo in these states was at hand).
  test('parseStatus: a branch with an upstream, a commit that is no branch’s, a repo without a commit', () => {
    expect(parseStatus('## crew/orders/W-3...origin/crew/orders/W-3 [ahead 2, behind 1]\0 M a.ts\0').branch).toBe('crew/orders/W-3')
    expect(parseStatus('## main...origin/main\0').branch).toBe('main')
    expect(parseStatus('## HEAD (no branch)\0 M a.ts\0')).toEqual({ branch: '', files: 1, names: ['a.ts'] })
    expect(parseStatus('## No commits yet on main\0?? a.ts\0')).toEqual({ branch: 'main', files: 1, names: ['a.ts'] })
    expect(parseStatus('## Initial commit on main\0').branch).toBe('main')
  })
})
