import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { branchParts, gitDirOf, headFolders, parseHead } from '../src/core/head'
import type { CrewFile } from '../src/core/types'

// The branch a seat's folder stands on now (G11), the pure part: what a `HEAD` file says, where git says the git
// folder lies, which seats are asked, and the words for the pane's rows. The texts of `HEAD` and git's answers were
// recorded from git 2.50.1 on macOS (tests/helpers/fakegit.ts says which). The reading is in tests/heads.test.ts.

const COMMIT = '60a7938afc185a71b7a1a3eb45a345c29b4d9a82'

describe('what a HEAD file says', () => {
  test('a branch: `ref: refs/heads/<name>`, a name with slashes whole, and no commit beside it', () => {
    expect(parseHead('ref: refs/heads/main\n')).toEqual({ branch: 'main', commit: '' })
    expect(parseHead('ref: refs/heads/crew/orders/W-3\n')).toEqual({ branch: 'crew/orders/W-3', commit: '' })
    // A repository without a commit names the branch its first commit will make.
    expect(parseHead('ref: refs/heads/trunk\n')).toEqual({ branch: 'trunk', commit: '' })
    // No line feed at the end, a Windows line end, a tab after the colon: git reads all three.
    expect(parseHead('ref: refs/heads/main')).toEqual({ branch: 'main', commit: '' })
    expect(parseHead('ref: refs/heads/main\r\n')).toEqual({ branch: 'main', commit: '' })
    expect(parseHead('ref:\trefs/heads/main\n')).toEqual({ branch: 'main', commit: '' })
    expect(parseHead('ref: refs/heads/süreç/ödeme\n')).toEqual({ branch: 'süreç/ödeme', commit: '' })
  })

  test('on no branch (a detached head, a rebase under way): the commit’s full hex name, shown by its first 7 characters', () => {
    expect(parseHead(`${COMMIT}\n`)).toEqual({ branch: '', commit: '60a7938' })
    // A repository that names its objects with SHA-256.
    expect(parseHead(`${COMMIT}${'0'.repeat(24)}\n`)).toEqual({ branch: '', commit: '60a7938' })
  })

  test('everything else is not known: no file, an empty one, a ref outside refs/heads, the reftable’s `.invalid`, a short or a spoilt hex name', () => {
    expect(parseHead(undefined)).toBeUndefined()
    expect(parseHead('')).toBeUndefined()
    expect(parseHead('\n')).toBeUndefined()
    expect(parseHead('ref: refs/remotes/origin/main\n')).toBeUndefined()
    expect(parseHead('ref: refs/tags/v1\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/.invalid\n')).toBeUndefined()
    expect(parseHead('60a7938\n')).toBeUndefined()
    expect(parseHead(`${COMMIT.slice(0, 39)}g\n`)).toBeUndefined()
    expect(parseHead(`${COMMIT.toUpperCase()}\n`)).toBeUndefined()
    expect(parseHead('main\n')).toBeUndefined()
  })

  test('the text is a stranger’s: only its first line is read, and that only up to a bounded length', () => {
    expect(parseHead('ref: refs/heads/main\nref: refs/heads/other\n')).toEqual({ branch: 'main', commit: '' })
    expect(parseHead(`\nref: refs/heads/main\n`)).toBeUndefined()
    expect(parseHead(`ref: refs/heads/${'a'.repeat(200)}\n`)).toEqual({ branch: 'a'.repeat(200), commit: '' })
    expect(parseHead(`ref: refs/heads/${'a'.repeat(600)}\n`)).toBeUndefined()
    // A megabyte without a line end is one line that is too long.
    expect(parseHead(`ref: refs/heads/${'a'.repeat(1_000_000)}`)).toBeUndefined()
  })

  test('a name that is not one visible line is not shown: white space, a control character, a character that hides or reorders', () => {
    expect(parseHead('ref: refs/heads/two words\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\tb\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\u001b[31mred\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\u0000b\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\u202egnp.exe\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\u200bb\n')).toBeUndefined()
    expect(parseHead('ref: refs/heads/a\u2028b\n')).toBeUndefined()
  })
})

describe('where git says a working tree’s git folder lies', () => {
  test('the one line of its answer, a space kept, the line end gone', () => {
    expect(gitDirOf('/code/orders/.git\n')).toBe('/code/orders/.git')
    expect(gitDirOf('/code/my repo/.git/worktrees/repo\n')).toBe('/code/my repo/.git/worktrees/repo')
    expect(gitDirOf('/code/orders/.git')).toBe('/code/orders/.git')
  })

  test('Git for Windows: a drive path with `/`, and a Windows line end', () => {
    expect(gitDirOf('C:/Users/b/my repo/.git/worktrees/repo\r\n')).toBe('C:/Users/b/my repo/.git/worktrees/repo')
    expect(gitDirOf('C:\\Users\\b\\repo\\.git\n')).toBe('C:\\Users\\b\\repo\\.git')
  })

  test('nothing, a relative path, or more than one line is no answer', () => {
    expect(gitDirOf('')).toBeUndefined()
    expect(gitDirOf('\n')).toBeUndefined()
    expect(gitDirOf('.git\n')).toBeUndefined()
    expect(gitDirOf('/code/orders/.git\n/code/other/.git\n')).toBeUndefined()
  })
})

describe('which seats are asked', () => {
  const OFFICE = '/home/b/crew/shop'

  function crewOf(): CrewFile {
    let crew = newCrew('shop', 's-manager', 0)

    for (const input of [
      { name: 'orders', kind: 'service' as const, root: '/code/orders' },
      { name: 'catalog', kind: 'service' as const, root: '/code/shop/services/catalog' },
      { name: 'backlog', kind: 'custom' as const, root: `${OFFICE}/desks/backlog`, job: 'Sort the tickets.' },
    ]) {
      const made = addMember(crew, { ...input, office: OFFICE, protect: [], sessionId: `s-${input.name}`, now: 0 })

      if ('error' in made) throw new Error(made.error)

      crew = made.crew
    }

    return crew
  }

  test('the manager with the office folder, a service with the folder its runs start in (a path below the top too); a custom member not at all', () => {
    expect(headFolders(crewOf(), OFFICE)).toEqual([
      { seat: 'manager', folder: OFFICE },
      { seat: 'orders', folder: '/code/orders' },
      { seat: 'catalog', folder: '/code/shop/services/catalog' },
    ])
  })
})

describe('the words for the pane', () => {
  const LONG = 'crew/orders/W-12-add-discount-codes-to-checkout'

  test('the line `branch` of a seat’s details: the whole name; `none` and the short commit on no branch; no part when nothing is known', () => {
    expect(branchParts({ branch: LONG, commit: '' }, 60)).toEqual([LONG])
    expect(branchParts({ branch: '', commit: '1a2b3c4' }, 60)).toEqual(['none', '1a2b3c4'])
    expect(branchParts(null, 60)).toEqual([])
    // Only where the pane is narrower than the name is it cut, and then at its start.
    expect(branchParts({ branch: LONG, commit: '' }, 20)).toEqual(['… -codes-to-checkout'])
  })
})
