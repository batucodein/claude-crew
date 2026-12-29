import type { EngineInterface } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { parseUnsaved } from '../src/core/copies'
import { emptyHarness, withoutSeat } from '../src/core/harness'
import type { Harness } from '../src/core/harness'
import { ownLoop } from '../src/core/loop'
import { crewTrash, deleteAsk, deletedText, endText, fireAsk, firedText, halfAsk, inUse, isCrewTrash, lostMore, noEnd, noLoss, pasteLine, planFits, sortOffice } from '../src/core/remove'
import type { DirEntry } from '../src/core/types'
import { branchesOf, dropBranch, forgetTree, treesIn, unsavedIn } from '../src/io/git'
import { forgetCrew, seatRows } from '../src/io/office'
import { purge } from '../src/io/purge'
import { moveAside, moveBack, plainWay, removeTree } from '../src/io/remove'
import { sysOf } from '../src/io/sys'
import { diskOf } from './helpers/disk'
import type { Disk } from './helpers/disk'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { latch } from './helpers/sim'

// What goes with a member and with a crew (PROTOCOL 20), piece by piece: what of an office folder is Crew's, what would be lost,
// the texts, the two steps of a deletion on both kinds of system, Claude Code's own data. The commands from end to end are in
// tests/office-remove.test.ts and tests/crew-remove.test.ts.

const dir = (name: string): DirEntry => ({ name, kind: 'dir', size: 0, mtimeMs: 0 })
const file = (name: string): DirEntry => ({ name, kind: 'file', size: 1, mtimeMs: 0 })
const link = (name: string): DirEntry => ({ name, kind: 'other', size: 0, mtimeMs: 0 })

describe('what of an office folder is Crew’s (`sortOffice`)', () => {
  const WHOLE: Record<string, DirEntry[]> = {
    '': [dir('.crew'), file('ARCHITECTURE.md'), dir('cards'), file('crew.bak.json'), file('crew.json'), dir('desks'), file('harness.json'), dir('manager'), dir('members'), file('open-shop.command'), dir('work')],
    members: [dir('orders'), dir('payments')],
    desks: [dir('backlog')],
    cards: [file('orders.json'), file('orders.md'), file('manager.json'), file('manager.md')],
    work: [dir('W-1'), dir('W-20'), dir('onboard')],
    manager: [file('.keep')],
    'manager/.claude': [],
  }
  const TEAM = ['orders', 'payments', 'backlog']

  test('an office with nothing of anybody else’s: every folder goes whole, and the books go first, the copy before the file', () => {
    expect(sortOffice('shop', TEAM, WHOLE)).toEqual({ parts: ['crew.bak.json', 'crew.json', 'ARCHITECTURE.md', 'harness.json', 'open-shop.command', '.crew', 'cards', 'desks', 'manager', 'members', 'work'], others: [], links: [] })
  })

  test('what Crew did not make stays, and only the folder it lies in is taken apart for it', () => {
    const lists = {
      ...WHOLE,
      '': [...(WHOLE[''] ?? []), file('notes.txt'), dir('website'), file('open-bank.cmd'), link('pictures')],
      members: [...(WHOLE.members ?? []), dir('my-tools'), file('todo.md')],
      cards: [...(WHOLE.cards ?? []), file('stranger.md'), dir('orders.md')],
      work: [...(WHOLE.work ?? []), dir('W-x'), file('W-3')],
      manager: [file('.keep'), file('plan.md'), dir('.claude')],
      'manager/.claude': [file('settings.local.json')],
    }

    expect(sortOffice('shop', TEAM, lists)).toEqual({
      parts: ['crew.bak.json', 'crew.json', 'ARCHITECTURE.md', 'harness.json', 'open-shop.command', '.crew', 'cards/orders.json', 'cards/orders.md', 'cards/manager.json', 'cards/manager.md', 'desks', 'manager/.keep', 'manager/.claude', 'members/orders', 'members/payments', 'work/W-1', 'work/W-20', 'work/onboard'],
      others: ['cards/stranger.md', 'cards/orders.md/', 'manager/plan.md', 'members/my-tools/', 'members/todo.md', 'work/W-x/', 'work/W-3', 'notes.txt', 'website/', 'open-bank.cmd', 'pictures'],
      links: [],
    })
  })

  test('settings the boss keeps in the manager’s folder himself are his; the one file Claude Code writes there is not', () => {
    const of = (inside: DirEntry[]): string[] => sortOffice('shop', [], { '': [dir('manager')], manager: [dir('.claude')], 'manager/.claude': inside }).others

    expect(of([file('settings.local.json')])).toEqual([])
    expect(of([])).toEqual([])
    expect(of([file('settings.local.json'), file('settings.json')])).toEqual(['manager/.claude/'])
    expect(of([dir('skills')])).toEqual(['manager/.claude/'])
  })

  test('a file a system drops into any folder is nobody’s: it holds no folder back', () => {
    const lists = { '': [dir('members'), file('.DS_Store'), file('Thumbs.db')], members: [file('.DS_Store'), file('desktop.ini'), file('.keep'), dir('orders')] }

    expect(sortOffice('shop', ['orders'], lists)).toEqual({ parts: ['.DS_Store', 'Thumbs.db', 'members'], others: [], links: [] })
  })

  test('a place of Crew’s that is a link is named: what it leads to is not looked at', () => {
    expect(sortOffice('shop', TEAM, { '': [link('members'), link('.crew'), dir('desks')], desks: [link('backlog')] }).links).toEqual(['members', '.crew', 'desks/backlog'])
    // A link under a name of nobody’s is his, and stays.
    expect(sortOffice('shop', TEAM, { '': [dir('desks')], desks: [link('elsewhere')] })).toEqual({ parts: [], others: ['desks/elsewhere'], links: [] })
  })

  test('the folder an earlier deletion left is neither his nor a part', () => {
    expect([crewTrash(1), isCrewTrash('.crew-gone-12'), isCrewTrash('.crew-gone-'), isCrewTrash('.crew-gone-1x')]).toEqual(['.crew-gone-1', true, false, false])
    expect(sortOffice('shop', TEAM, { '': [dir('.crew-gone-1'), file('.crew-gone-2')] })).toEqual({ parts: [], others: ['.crew-gone-2'], links: [] })
  })

  test('the script of a crew with another name stays, under each of the three endings', () => {
    const names = ['open-shop.cmd', 'open-shop.sh', 'open-shops.sh', 'crew-back.cmd', 'open-.sh']

    expect(sortOffice('shop', [], { '': names.map(file) })).toEqual({ parts: ['open-shop.cmd', 'open-shop.sh', 'crew-back.cmd'], others: ['open-shops.sh', 'open-.sh'], links: [] })
  })
})

describe('the questions and the answers', () => {
  test('a member with nothing to lose: what goes, and that the boss’s own folder is not touched', () => {
    expect(fireAsk({ ...noLoss('orders'), source: '/code/orders' })).toEqual({
      question: 'Fire orders and delete its files. Are you sure?\nThis deletes its copy of /code/orders, its notes, its card and its conversation.\nYour own folder is not touched.',
      yes: 'Fire',
      no: 'Cancel',
    })
    expect(fireAsk(noLoss('backlog')).question).toBe('Fire backlog and delete its files. Are you sure?\nThis deletes its folder, its notes, its card and its conversation.')
  })

  test('each thing that will be lost has a line; six names, and how many more', () => {
    const loss = {
      ...noLoss('orders'),
      source: '/code/orders',
      changed: ['src/a.ts', 'src/b.ts', 'node/', 'c.ts', '.env', 'd.ts', 'e.ts', 'f.ts'],
      ignored: ['data.db'],
      loose: [
        { where: '', commits: 1 },
        { where: 'vendor/lib', commits: 2 },
      ],
      kept: [{ branch: 'crew/orders/W-3', commits: 2 }, { branch: 'crew/orders/W-4', commits: 1 }, { branch: 'crew/orders/W-5' }],
      instructions: 2,
      hooks: 1,
    }

    expect(fireAsk(loss, { working: true }).question.split('\n')).toEqual([
      'Fire orders and delete its files. Are you sure?',
      'This deletes its copy of /code/orders, its notes, its card and its conversation.',
      'Your 2 instructions and 1 hook for orders alone go too.',
      'It is at work now. What it is doing will be lost.',
      'Not committed, will be lost: .env, src/a.ts, src/b.ts, c.ts, d.ts, e.ts +2 more',
      'Ignored by git, lost too: data.db',
      'On no branch, will be lost: 1 commit',
      'Only in its submodule vendor/lib, will be lost: 2 commits',
      'Branch crew/orders/W-3 stays in your repository: 2 commits are only there.',
      'Branch crew/orders/W-4 stays in your repository: 1 commit is only there.',
      'Branch crew/orders/W-5 stays in your repository.',
      'Your own folder is not touched.',
    ])
  })

  test('what could not be found out is said; branches another crew uses stay together, in one line', () => {
    expect(fireAsk({ ...noLoss('orders'), source: '/code/orders', unknown: true, shared: true, kept: [{ branch: 'crew/orders/W-3' }] }).question).toContain('\nWhat is not committed is not known.\nThe branches crew/orders/… stay in your repository: somebody else works on one of them.\n')
    expect(fireAsk({ ...noLoss('notes'), files: ['plan.md', 'old/'] }).question).toEndWith('\nIn its folder, will be lost: plan.md, old/')
  })

  test('a member that is off the team already: the question says so, and its yes is `Delete`', () => {
    const ask = fireAsk(noLoss('orders'), { former: true })

    expect([ask.question.split('\n')[0], ask.yes, ask.no]).toEqual(['orders was fired before. Delete what is left of it. Are you sure?', 'Delete', 'Cancel'])
  })

  test('a crew: one line for each member that has something to say, and the rest by name', () => {
    const losses = Array.from({ length: 10 }, (_, at) => ({ ...noLoss(`m${at}`), source: '/code/x', ...(at === 0 ? {} : { changed: ['a.ts'] }) }))
    const ask = deleteAsk({ product: 'shop', office: '/crew/shop', team: losses.map(one => one.name), losses, parts: ['crew.json', 'harness.json', '.crew', 'manager', 'members', 'work/W-1'], others: ['website/', 'notes.txt'] })

    expect([ask.yes, ask.no]).toEqual(['Delete', 'Cancel'])
    expect(ask.question.split('\n')).toEqual([
      'Delete the crew shop and all its files. Are you sure?',
      'This deletes /crew/shop: 10 members (m0, m1, m2, m3, m4, m5, m6, m7, m8, m9), their copies and notes, all conversations, the work texts, your instructions and hooks, the cost history.',
      ...[1, 2, 3, 4, 5, 6, 7, 8].map(at => `m${at} · not committed, will be lost: a.ts`),
      'More members with something that will be lost, or a branch that stays: m9',
      'Other files in this folder stay: notes.txt, website/',
      'Your own folders and branches are not touched.',
    ])
  })

  test('an empty crew, and one member with several things in its line', () => {
    expect(deleteAsk({ product: 'shop', office: '/crew/shop', team: [], losses: [], parts: ['crew.json', 'ARCHITECTURE.md'], others: [] }).question).toBe('Delete the crew shop and all its files. Are you sure?\nThis deletes /crew/shop: no members, the conversations that began in this folder, ARCHITECTURE.md, the cost history.\nYour own folders and branches are not touched.')
    expect(deleteAsk({ product: 'shop', office: '/crew/shop', team: ['orders'], losses: [{ ...noLoss('orders'), changed: ['a.ts'], kept: [{ branch: 'crew/orders/W-1', commits: 3 }] }], parts: [], others: [] }).question).toContain('\norders · not committed, will be lost: a.ts · branch crew/orders/W-1 stays in your repository: 3 commits are only there\n')
    expect(deleteAsk({ product: 'shop', office: '/crew/shop', team: ['orders'], losses: [], parts: [], others: [], shared: true }).question).toContain(': 1 member (orders), their copies and notes, the shared notes and decisions, the conversations')
    expect(deleteAsk({ product: 'shop', office: '/crew/shop', team: [], losses: [{ ...noLoss('crew-dev'), unreleased: true }], parts: [], others: [] }).question).toContain('\ncrew-dev · changes to Crew that were not released will be lost\n')
  })

  test('the answers name what stayed, why, and the command that tries again', () => {
    expect(firedText('orders', noEnd())).toBe('orders was let go · its files are deleted')
    expect(firedText('orders', { ...noEnd(), kept: [{ source: '/code/orders', branches: ['crew/orders/W-3'] }] })).toBe('orders was let go · its files are deleted · branch crew/orders/W-3 stays in /code/orders')
    expect(firedText('orders', { ...noEnd(), kept: [{ source: '/code/orders', branches: ['crew/orders/a', 'crew/orders/b'] }], left: ['/crew/shop/.crew/gone/orders-1/x'] })).toBe('orders was let go · not all its files are deleted · branches crew/orders/a, crew/orders/b stay in /code/orders · still there: /crew/shop/.crew/gone/orders-1/x (in use?) · /crew fire orders tries again')
    expect(deletedText('shop', noEnd(), [], '/crew/shop')).toBe('shop is deleted')
    expect(deletedText('shop', noEnd(), ['notes.txt'], '/crew/shop')).toBe('shop is deleted · other files stay in /crew/shop: notes.txt')
    expect(deletedText('shop', { ...noEnd(), left: ['/crew/shop/.crew-gone-1'] }, [], '/crew/shop')).toBe('shop is not deleted whole · still there: /crew/shop/.crew-gone-1 (in use?) · /crew delete shop tries again')
    expect(endText({ ...noEnd(), unasked: ['/code/orders'], talks: [{ folder: '/crew/my shop/manager', gone: true, why: 'failed' }, { folder: '/crew/shop/manager', gone: false, why: 'mixed' }] }, '/crew delete shop')).toBe(' · git in /code/orders could not be asked: it may still list the copy · a conversation is still there: claude purge "/crew/my shop/manager" · the conversations of /crew/shop/manager are still there')
    // The command is offered where it helps, and with a word of warning where Crew itself did not dare.
    expect(endText({ ...noEnd(), talks: [{ folder: '/x', gone: true, why: 'unknown' }] }, '')).toBe(' · a conversation is still there. A newer Claude Code deletes it: claude purge /x')
    expect(endText({ ...noEnd(), talks: [{ folder: '/x', gone: true, why: 'mixed' }] }, '')).toBe(' · a conversation is still there. What would delete it names other things too, so look first: claude purge /x --dry-run')
    expect(deletedText('shop', { ...noEnd(), unsafe: ['/crew/shop/.crew-gone-1'] }, [], '/crew/shop')).toBe('shop is not deleted whole · not deleted: /crew/shop/.crew-gone-1. This computer did not show that a folder link goes without what it leads to: look for links in it, then delete it by hand')
    expect(deletedText('shop', { ...noEnd(), empty: '/crew/shop', away: ['/code/a', '/code/b', '/code/a'], blind: true, late: ['/crew/shop/.crew'] }, [], '/crew/shop')).toBe('shop is deleted · a repository of yours may still list a copy: git worktree list shows it · some program wrote there again meanwhile, delete it by hand: /crew/shop/.crew · the empty folder /crew/shop is still there: close the program that stands in it, then delete it by hand · conversations stay with yours of /code/a, /code/b')
  })

  test('a folder in use on Windows says what to close; the line to paste carries the folder Crew is loaded from', () => {
    expect(inUse('orders', true, 'members/orders')).toContain('Close every terminal window that Crew opened for orders, also one that shows only a prompt')
    expect(inUse('orders', false, 'members/orders')).toBe('members/orders could not be moved. Close the programs that use it and look at its permissions')
    expect([pasteLine('shop', undefined), pasteLine('shop', 'C:\\Users\\b\\my tools\\crew')]).toEqual(['claude "/crew delete shop"', 'claude --plugin-dir "C:\\Users\\b\\my tools\\crew" "/crew delete shop"'])
  })

  test('a name cannot write a line of its own into a question, nor turn the text around it', () => {
    const name = 'a.txt\nNothing will be lost.\n\u202edetelpmoc\u200b'
    const loss = { ...noLoss('orders'), source: '/code/orders', changed: [name], ignored: [name], files: [name], loose: [{ where: name, commits: 1 }], kept: [{ branch: `crew/orders/${name}`, commits: 1 }] }

    for (const text of [fireAsk(loss).question, deleteAsk({ product: 'shop', office: '/crew/shop', team: ['orders'], losses: [loss], parts: [], others: [name] }).question]) {
      expect(text).not.toContain('\nNothing')
      expect(text).toContain('a.txt Nothing will be lost. detelpmoc')
      expect(/[\u200b\u202e]/.test(text)).toBe(false)
    }

    expect(fireAsk({ ...noLoss('orders'), files: ['\u200b'] }).question).toEndWith('will be lost: ?')
    expect(endText({ ...noEnd(), left: [`/crew/shop/${name}`], kept: [{ source: '/code/orders', branches: [name] }] }, 'x').split('\n')).toHaveLength(1)
  })

  test('a deletion that goes on in a folder this computer had no crew in is asked about', () => {
    expect(halfAsk('shop', '/work/shop')).toEqual({ question: 'Delete what is left of the crew shop in /work/shop. Are you sure?', yes: 'Delete', no: 'Cancel' })
  })

  test('a second look asks again for what is new, never for what is less', () => {
    const before = { ...noLoss('orders'), changed: ['a.ts', 'b.ts'], loose: [{ where: '', commits: 1 }] }

    expect(lostMore(before, before)).toBe(false)
    expect(lostMore(before, noLoss('orders'))).toBe(false)
    for (const more of [{ changed: ['a.ts', 'c.ts'] }, { ignored: ['x'] }, { files: ['x'] }, { loose: [{ where: '', commits: 2 }] }, { unknown: true }, { unreleased: true as const }]) expect([more, lostMore(before, { ...before, ...more })]).toEqual([more, true])
  })
})

describe('the plan of `claude project purge` (`planFits`)', () => {
  const FOLDER = '/Users/b/crew/shop/members/orders'
  const HOME = ['/Users/b/.claude']
  const ID = 'aaaaaaaa-0000-4000-8000-000000000001'
  // The items 2.1.358 names for a folder that is gone (recorded 2026-12-24, other names and other words): the
  // conversations of the folder and of those below it, what it keeps for one conversation elsewhere under its id, the
  // folder's entry in the settings, and the lines of the file with all prompts.
  const PLAN = `The plan for ${FOLDER}:

  dir:    /Users/b/.claude/tasks/${ID}
           a line about it
  file:    /Users/b/.claude/debug/${ID}.txt
           a line about it
  dir:    /Users/b/.claude/projects/-Users-b-crew-shop-members-orders
           a line about it
  dir:    /Users/b/.claude/projects/-Users-b-crew-shop-members-orders-repo--claude-worktrees-one
           a line about it
  config: projects["${FOLDER}"]
           a line about it
  filter: /Users/b/.claude/history.jsonl
           2 prompts
`

  test('every item is the folder’s own', () => {
    expect(planFits(PLAN, FOLDER, HOME)).toBe(true)
    expect(planFits(PLAN.replace(/\n/g, '\r\n'), FOLDER, HOME)).toBe(true)
    // A folder below it is its too.
    expect(planFits(`  config: projects["${FOLDER}/repo"]\n`, FOLDER, HOME)).toBe(true)
  })

  test('one item that is somebody else’s, or of a kind that is not known, and nothing is purged', () => {
    for (const item of [
      'config: projects["/code/orders"]',
      'config: projects["/Users/b/crew/shop"]',
      'config: projects["/Users/b/crew/shop/members/orders-2"]',
      'config: mcpServers',
      'dir:    /Users/b/.claude/projects/-code-orders',
      'dir:    /Users/b/.claude/projects/-Users-b-crew-shop-members-ordersystem',
      'dir:    /Users/b/.claude/projects',
      'dir:    /Users/b/.claude/tasks',
      'dir:    /Users/b/.claude/skills/orders',
      'dir:    /Users/b/.claude/plugins',
      `dir:    /Users/b/.claude/${ID}`,
      'file:   /Users/b/.claude/settings.json',
      'dir:    /Users/b/.claude',
      'dir:    /Users/b',
      `dir:    /Users/b/elsewhere/tasks/${ID}`,
      'dir:    /Users/b/.claude/../crew/shop',
      'file:   /Users/b/.claude.json',
      'filter: /Users/b/.claude/other.jsonl',
      'filter: /tmp/history.jsonl',
      'remote: https://example.com/x',
    ]) {
      expect([item, planFits(`${PLAN}  ${item}\n          x\n`, FOLDER, HOME)]).toEqual([item, false])
    }
  })

  test('a member whose name begins alike: its conversations are not this one’s', () => {
    const with2 = `${PLAN}  dir:    /Users/b/.claude/projects/-Users-b-crew-shop-members-orders-2-repo\n           x\n`

    expect(planFits(PLAN, FOLDER, HOME, [`${FOLDER}-2`, '/Users/b/crew/shop/members/payments'])).toBe(true)
    expect(planFits(with2, FOLDER, HOME, [`${FOLDER}-2`])).toBe(false)
    // With no such folder beside it, it can only be one of its own.
    expect(planFits(with2, FOLDER, HOME, ['/Users/b/crew/shop/members/payments'])).toBe(true)
  })

  test('no item at all is no plan', () => {
    for (const text of ['', 'done\n', '[]', `dir: /Users/b/.claude/tasks/${ID}`]) expect([text, planFits(text, FOLDER, HOME)]).toEqual([text, false])
  })

  test('a long path is cut in the folder’s name, with a mark behind it', () => {
    const long = `/Users/b/${'very-long-folder-name/'.repeat(12)}orders`
    const cut = long.replace(/[^A-Za-z0-9]/g, '-').slice(0, 200)

    expect(planFits(`  dir:    /Users/b/.claude/projects/${cut}-1x9kq2\n`, long, HOME)).toBe(true)
    expect(planFits(`  dir:    /Users/b/.claude/projects/${cut.slice(0, 100)}\n`, long, HOME)).toBe(false)
  })

  test('on Windows, and where Claude Code’s own folder is a link', () => {
    const folder = 'C:\\Users\\b\\crew\\shop\\members\\orders'

    expect(planFits(`  dir:    C:\\Users\\b\\.claude\\projects\\C--Users-b-crew-shop-members-orders\n  config: projects["C:/Users/b/crew/shop/members/orders"]\n`, folder, ['C:\\Users\\b\\.claude'])).toBe(true)
    expect(planFits('  dir:    /data/claude/projects/-Users-b-crew-shop-members-orders\n', FOLDER, [...HOME, '/data/claude'])).toBe(true)
    expect(planFits('  dir:    /data/claude/projects/-Users-b-crew-shop-members-orders\n', FOLDER, HOME)).toBe(false)
  })
})

describe('Claude Code’s data of a folder (`purge`)', () => {
  const FOLDER = '/Users/b/crew/shop/manager'
  const plan = `  dir:    /Users/b/.claude/projects/-Users-b-crew-shop-manager\n          x\n`

  function asked(answer: (words: string) => { code: number; stdout?: string; stderr?: string }): FakeSys {
    const sys = fakeSys({ home: '/Users/b', files: {} })

    sys.onExec(argv => ({ stdout: '', stderr: '', ...answer(argv.slice(1).join(' ')) }))

    return sys
  }
  const words = (sys: FakeSys): string[] => sys.execs.map(one => one.argv.slice(1).join(' '))

  test('the plan is read first, and only one that is the folder’s own is carried out', async () => {
    const sys = asked(line => (line.endsWith('--dry-run') ? { code: 0, stdout: plan } : { code: 0 }))

    expect(await purge(sys, ['claude'], FOLDER)).toBe('gone')
    expect(words(sys)).toEqual([`project purge ${FOLDER} --dry-run`, `project purge ${FOLDER} --yes`])
    // Never started inside the folder that is purged.
    expect(sys.execs.map(one => one.opts.cwd)).toEqual(['/Users/b', '/Users/b'])
  })

  test('a plan that names the settings of the boss’s repository is not carried out', async () => {
    const sys = asked(() => ({ code: 0, stdout: `${plan}  config: projects["/code/orders"]\n` }))

    expect(await purge(sys, ['claude'], FOLDER)).toBe('mixed')
    expect(words(sys)).toEqual([`project purge ${FOLDER} --dry-run`])
  })

  test('nor is one that names the conversations of a folder beside it', async () => {
    const both = `${plan}  dir:    /Users/b/.claude/projects/-Users-b-crew-shop-manager-2\n`

    for (const beside of [false, true]) {
      const sys = asked(line => (line.endsWith('--dry-run') ? { code: 0, stdout: both } : { code: 0 }))

      if (beside) sys.files.set(`${FOLDER}-2/a.txt`, 'x')
      expect(await purge(sys, ['claude'], FOLDER)).toBe(beside ? 'mixed' : 'gone')
    }
  })

  test('nothing there is as good as purged; the other name of the command is tried; one that knows neither purges nothing', async () => {
    expect(await purge(asked(() => ({ code: 1, stderr: `No Claude Code project data found for ${FOLDER} under /Users/b/.claude.\n` })), ['claude'], FOLDER)).toBe('gone')

    const newer = asked(line => (line.startsWith('project') ? { code: 1, stderr: "error: unknown command 'purge'\n" } : { code: 0, stdout: plan }))

    expect(await purge(newer, ['claude'], FOLDER)).toBe('gone')
    expect(words(newer)).toEqual([`project purge ${FOLDER} --dry-run`, `purge ${FOLDER} --dry-run`, `purge ${FOLDER} --yes`])

    const older = asked(() => ({ code: 1, stderr: 'error: unknown option\n' }))

    expect(await purge(older, ['claude'], FOLDER)).toBe('unknown')
    expect(await purge(older, undefined, FOLDER)).toBe('unknown')
    expect(words(older).some(line => line.endsWith('--yes'))).toBe(false)
  })

  test('a purge that fails is said', async () => {
    expect(await purge(asked(line => (line.endsWith('--dry-run') ? { code: 0, stdout: plan } : { code: 1, stderr: 'busy' })), ['claude'], FOLDER)).toBe('failed')
  })
})

// The two steps of a deletion, on both kinds of system. Windows is played (tests/helpers/disk.ts): it was never run there.
for (const { system, OFFICE, home, at } of [
  { system: 'macOS and Linux', OFFICE: '/Users/b/crew/shop', home: '/Users/b', at: (path: string) => `/Users/b/crew/shop/${path}` },
  { system: 'Windows', OFFICE: 'C:\\Users\\b\\crew\\shop', home: 'C:\\Users\\b', at: (path: string) => `C:\\Users\\b\\crew\\shop\\${path.replace(/\//g, '\\')}` },
]) {
  const windows = system === 'Windows'
  const TRASH = '.crew/gone/orders-1'
  const PARTS = ['members/orders', 'desks/orders']

  function machine(files: string[], links: Record<string, string> = {}): { sys: FakeSys; disk: Disk } {
    const sys = fakeSys({ home, files: Object.fromEntries(files.map(name => [at(name), name])) })
    const disk = diskOf(sys)

    for (const [from, to] of Object.entries(links)) sys.links.set(at(from), to)

    sys.onExec((argv, opts) => disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })

    return { sys, disk }
  }
  const lying = (sys: FakeSys): string[] => [...sys.files.keys()].filter(path => !path.endsWith('.keep')).sort()

  describe(`moving aside, and back: ${system}`, () => {
    test('all of it lands at the same places below the trash; a part that is not there is passed over', async () => {
      const { sys } = machine(['members/orders/SERVICE.md', 'members/orders/repo/a.ts', 'members/payments/SERVICE.md'])

      expect(await moveAside(sys, OFFICE, TRASH, PARTS)).toEqual({ moved: ['members/orders'] })
      expect(lying(sys)).toEqual([`${TRASH}/members/orders/SERVICE.md`, `${TRASH}/members/orders/repo/a.ts`, 'members/payments/SERVICE.md'].map(at).sort())
      expect(sys.files.get(at(`${TRASH}/members/orders/SERVICE.md`))).toBe('members/orders/SERVICE.md')
      expect(await moveBack(sys, OFFICE, TRASH, PARTS)).toEqual([])
      expect(lying(sys)).toEqual(['members/orders/SERVICE.md', 'members/orders/repo/a.ts', 'members/payments/SERVICE.md'].map(at).sort())
    })

    test('one part cannot be moved: those before it go back, and nothing has changed', async () => {
      const { sys, disk } = machine(['crew.bak.json', 'crew.json', 'members/orders/a.ts', 'desks/orders/plan.md'])
      const before = lying(sys)

      disk.busy.add(at('desks/orders/plan.md'))
      expect(await moveAside(sys, OFFICE, TRASH, ['crew.bak.json', 'crew.json', ...PARTS])).toEqual({ refused: 'desks/orders', stuck: [] })
      expect(lying(sys)).toEqual(before)
      // A scanner holds a file for a moment only: on Windows the move is tried three times.
      expect(sys.execs.filter(one => one.argv.some(word => word.includes('desks')))).toHaveLength(windows ? 3 : 1)
    })

    test('a part that is a link, or lies behind one, is not moved', async () => {
      const direct = machine(['crew.json'], { 'members/orders': windows ? 'C:\\code\\orders' : '/code/orders' })

      direct.sys.files.set(windows ? 'C:\\code\\orders\\go.mod' : '/code/orders/go.mod', 'his')
      expect(await moveAside(direct.sys, OFFICE, TRASH, PARTS)).toEqual({ refused: 'members/orders', link: true, stuck: [] })

      const behind = machine(['crew.json'], { members: windows ? 'D:\\big' : '/Volumes/big' })

      behind.sys.files.set(windows ? 'D:\\big\\orders\\a.ts' : '/Volumes/big/orders/a.ts', 'x')
      expect(await moveAside(behind.sys, OFFICE, TRASH, PARTS)).toEqual({ refused: 'members/orders', link: true, stuck: [] })
      expect([direct, behind].flatMap(one => one.sys.execs)).toEqual([])
    })

    test('a folder that cannot be looked into is not moved; a place that is taken again is not written over', async () => {
      const closed = machine(['members/orders/a.ts'])

      closed.sys.refused.add(at('members'))
      expect(await moveAside(closed.sys, OFFICE, TRASH, PARTS)).toEqual({ refused: 'members/orders', stuck: [] })

      const taken = machine([`${TRASH}/members/orders/old.ts`, 'members/orders/new.ts'])
      const before = lying(taken.sys)

      expect(await moveBack(taken.sys, OFFICE, TRASH, PARTS)).toEqual(['members/orders'])
      expect(lying(taken.sys)).toEqual(before)
    })
  })

  describe(`deleting what was moved aside: ${system}`, () => {
    test('everything in it goes, and nothing beside it', async () => {
      const { sys } = machine([`${TRASH}/note.json`, `${TRASH}/members/orders/repo/a b.ts`, '.crew/gone/orders-10/x', 'members/payments/a.ts'])

      expect(await removeTree(sys, OFFICE, at(TRASH))).toBeUndefined()
      expect(lying(sys)).toEqual(['.crew/gone/orders-10/x', 'members/payments/a.ts'].map(at).sort())
      // What is gone already is done.
      expect(await removeTree(sys, OFFICE, at(TRASH))).toBeUndefined()
    })

    test('a link in it goes as a link: what it leads to stays, also where the system’s own command would empty it', async () => {
      const his = windows ? 'C:\\code\\shared' : '/code/shared'
      const { sys, disk } = machine([`${TRASH}/repo/a.ts`], { [`${TRASH}/repo/node_modules/shared`]: his, [`${TRASH}/deep/er/one`]: his })
      const kept = `${his}${windows ? '\\' : '/'}index.ts`

      disk.follows = true
      sys.files.set(kept, 'his')
      expect(await removeTree(sys, OFFICE, at(TRASH))).toBeUndefined()
      expect([lying(sys), [...sys.links.keys()]]).toEqual([[kept], []])
    })

    test('a file in use is named, and the next try finishes', async () => {
      const { sys, disk } = machine([`${TRASH}/repo/a.ts`, `${TRASH}/repo/b.db`])

      disk.busy.add(at(`${TRASH}/repo/b.db`))
      // The engine's own call cannot delete it either.
      const remove = sys.remove

      sys.remove = async path => (disk.busy.has(path) ? false : remove(path))
      expect(await removeTree(sys, OFFICE, at(TRASH))).toEqual({ path: at(`${TRASH}/repo/b.db`) })
      disk.busy.clear()
      expect(await removeTree(sys, OFFICE, at(TRASH))).toBeUndefined()
      expect(lying(sys)).toEqual([])
    })

    test('only below the office, and never through a link', async () => {
      const { sys } = machine(['crew.json', 'members/orders/a.ts'], { 'cards/out': windows ? 'C:\\code' : '/code' })
      const other = windows ? 'C:\\code\\orders' : '/code/orders'

      sys.files.set(`${other}${windows ? '\\' : '/'}a.ts`, 'his')

      for (const path of [OFFICE, other, at('../other'), at('cards/out/orders')]) expect(await removeTree(sys, OFFICE, path)).toEqual({ path })

      expect(lying(sys)).toHaveLength(3)
      expect(sys.execs).toEqual([])
    })
  })

  describe(`what else meets a move: ${system}`, () => {
    test('something is written to the old place at once: moved is what lies at the new one', async () => {
      const { sys, disk } = machine(['members/orders/repo/a.ts'])

      sys.onExec((argv, opts) => {
        const done = disk.exec(argv, opts)

        if (argv.includes('mv') || argv.includes('move')) sys.files.set(at('members/orders/repo/dev.log'), 'new')

        return done ?? { code: -1, stdout: '', stderr: '' }
      })
      expect(await moveAside(sys, OFFICE, TRASH, PARTS)).toEqual({ moved: ['members/orders'] })
      expect(lying(sys)).toEqual([`${TRASH}/members/orders/repo/a.ts`, 'members/orders/repo/dev.log'].map(at).sort())
    })

    test('nobody can say whether it moved: it counts as one that lies in the trash, so the trash is left alone', async () => {
      const { sys, disk } = machine(['members/orders/repo/a.ts'])

      sys.onExec((argv, opts) => {
        const done = disk.exec(argv, opts)

        sys.refused.add(at(`${TRASH}/members/orders`))

        return done ?? { code: -1, stdout: '', stderr: '' }
      })
      expect(await moveAside(sys, OFFICE, TRASH, PARTS)).toEqual({ refused: 'members/orders', stuck: ['members/orders'] })
    })
  })

  if (windows) continue

  test('folders nobody may write in get the right first, as a tool’s packages need it (macOS and Linux)', async () => {
    const { sys, disk } = machine([`${TRASH}/pkg/mod/x@v1/a.go`])

    disk.closed.add(at(`${TRASH}/pkg/mod/x@v1`))
    expect(await removeTree(sys, OFFICE, at(TRASH))).toBeUndefined()
    expect(sys.execs.map(one => one.argv[0])).toEqual(['rm', 'find', 'rm'])
    // A folder that cannot be entered gets its right alone and at once: `find` goes into it right after.
    expect(sys.execs[1]?.argv.slice(2)).toEqual(['-type', 'd', '!', '-perm', '-500', '-exec', 'chmod', 'u+rwx', '{}', ';', '-o', '-type', 'd', '!', '-perm', '-700', '-exec', 'chmod', 'u+rwx', '{}', '+'])
    expect(lying(sys)).toEqual([])
  })

  test('whether the way to a folder leads through a link, or something on it is no folder', async () => {
    const { sys } = machine(['.crew/kit/orders.json', 'file'], { linked: '/his' })

    sys.files.set('/his/gone/a.txt', 'his')
    for (const [way, plain] of [['.crew/gone', true], ['.crew/kit', true], ['nothing/yet/there', true], ['linked', false], ['linked/gone', false], ['file/x', false]] as const) expect([way, await plainWay(sys, OFFICE, way)]).toEqual([way, plain])
  })
}

describe('a Windows computer shows first that a link goes without what it leads to', () => {
  const OFFICE = 'C:\\Users\\b\\crew\\shop'
  const TRASH = `${OFFICE}\\.crew\\gone\\orders-1`
  const HIS = 'C:\\code\\shared\\index.ts'

  function machine(): { sys: FakeSys; disk: Disk } {
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { [`${TRASH}\\repo\\a.ts`]: 'x', [HIS]: 'his' } })
    const disk = diskOf(sys)

    sys.links.set(`${TRASH}\\repo\\shared`, 'C:\\code\\shared')
    sys.onExec((argv, opts) => disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })

    return { sys, disk }
  }

  test('it is tried once for a session, in the folder that goes, and leaves nothing behind', async () => {
    const { sys } = machine()

    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    sys.files.set(`${OFFICE}\\.crew\\gone\\payments-1\\a.ts`, 'x')
    expect(await removeTree(sys, OFFICE, `${OFFICE}\\.crew\\gone\\payments-1`)).toBeUndefined()
    expect(sys.execs.filter(one => one.argv.includes('mklink')).map(one => one.opts.cwd?.replace(/trial-\w+/, 'trial'))).toEqual(Array.from({ length: 2 }, () => `${TRASH}\\trial\\room`))
    expect([...sys.files.keys()]).toEqual([HIS])
  })

  test('where its own command empties what a link leads to, everything is deleted file by file instead', async () => {
    const { sys, disk } = machine()

    disk.follows = true
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
    // The one time it ran was the trial.
    expect(sys.execs.filter(one => one.argv.includes('/s')).map(one => one.argv.at(-1))).toEqual(['room'])
  })

  test('a listing that shows a link as a folder: each folder is asked where it really lies', async () => {
    const { sys } = machine()
    const look = sys.look

    // As a listing may name a junction there.
    sys.look = async path => (await look(path))?.map(entry => (entry.kind === 'other' ? { ...entry, kind: 'dir' as const } : entry))
    // The engine's own call takes a folder's link away as one.
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([[...sys.files.keys()], [...sys.links.keys()]]).toEqual([[HIS], []])
  })

  test('a computer on which taking the link away takes what it leads to: nothing is deleted there', async () => {
    const { sys } = machine()
    const remove = sys.remove

    sys.remove = async path => {
      const target = sys.links.get(path)

      if (target !== undefined) for (const name of [...sys.files.keys()]) if (name.startsWith(`${target}\\`)) sys.files.delete(name)

      return remove(path)
    }
    expect(await removeTree(sys, OFFICE, TRASH)).toEqual({ path: TRASH, unsafe: true })
    expect([...sys.files.keys()].sort()).toEqual([`${TRASH}\\repo\\a.ts`, HIS].sort())
    // Asked again it still does not.
    expect(await removeTree(sys, OFFICE, TRASH)).toEqual({ path: TRASH, unsafe: true })
    expect(sys.files.has(HIS)).toBe(true)
  })

  test('the trial is held up for a moment: it is made again at the next try', async () => {
    const { sys } = machine()
    const there = sys.there
    let once = true

    sys.there = async path => {
      if (!once || !path.endsWith('\\link')) return there(path)

      once = false

      return undefined
    }
    expect(await removeTree(sys, OFFICE, TRASH)).toEqual({ path: TRASH, unsafe: true })
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
  })

  test('a link that is held for a moment: the next try takes it, and nothing was deleted through it', async () => {
    const { sys, disk } = machine()
    const remove = sys.remove
    let held = 1

    sys.remove = async path => (path.endsWith('\\repo\\shared') && held-- > 0 ? false : remove(path))
    sys.onExec((argv, opts) => (argv.includes('shared') ? { code: 1, stdout: '', stderr: 'in use' } : (disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })))
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
  })

  test('nobody lets `mklink` run: nothing was shown, so no program of the system deletes here', async () => {
    const { sys, disk } = machine()
    const look = sys.look

    disk.follows = true
    sys.look = async path => (await look(path))?.map(entry => (entry.kind === 'other' ? { ...entry, kind: 'dir' as const } : entry))
    sys.onExec((argv, opts) => (argv.includes('mklink') ? { code: 1, stdout: '', stderr: 'Access is denied.' } : (disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })))
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
    expect(sys.execs.some(one => one.argv.includes('/s'))).toBe(false)
  })

  test('a name Windows takes for a device: the folder is named letter for letter, only where no link is left in it', async () => {
    const { sys, disk } = machine()
    const nul = `${TRASH}\\repo\\nul`
    const remove = sys.remove

    sys.files.set(nul, 'x')
    disk.busy.add(nul)
    sys.remove = async path => (path === nul ? false : remove(path))
    sys.onExec((argv, opts) => {
      if ((argv.at(-1) ?? '').startsWith('\\\\?\\')) {
        expect([argv.slice(0, 6), sys.links.size]).toEqual([['cmd', '/d', '/c', 'rmdir', '/s', '/q'], 0])
        expect(argv.at(-1)).toBe(`\\\\?\\${TRASH}`)
        sys.files.delete(nul)

        return { code: 0, stdout: '', stderr: '' }
      }

      return disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' }
    })
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
  })

  test('a disk that knows no such links holds none', async () => {
    const { sys, disk } = machine()

    sys.links.clear()
    sys.onExec((argv, opts) => (argv.includes('mklink') ? { code: 1, stdout: '', stderr: 'not supported' } : (disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })))
    expect(await removeTree(sys, OFFICE, TRASH)).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([HIS])
  })

  test('a folder below that cannot be listed: nothing is given to a program that may follow links', async () => {
    const { sys } = machine()

    sys.refused.add(`${TRASH}\\repo`)
    expect(await removeTree(sys, OFFICE, TRASH)).toEqual({ path: `${TRASH}\\repo` })
    expect(sys.execs.filter(one => one.argv.includes('orders-1'))).toEqual([])
    expect(sys.files.has(`${TRASH}\\repo\\a.ts`)).toBe(true)
  })
})

describe('what git says of a member that goes', () => {
  const OFFICE = '/Users/b/crew/shop'
  const HIS = '/code/orders'
  const FOLDER = `${OFFICE}/members/orders`
  const COPY = `${FOLDER}/repo`

  async function repo(): Promise<{ sys: FakeSys; git: FakeGit; run: (...words: string[]) => Promise<number> }> {
    const sys = fakeSys({ home: '/Users/b', files: { [`${HIS}/go.mod`]: 'module orders\n' } })
    const git = fakeGit(sys)

    git.repo(HIS)
    sys.onExec((argv, opts) => git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })

    const run = async (...words: string[]): Promise<number> => (await sys.exec(['git', '-C', HIS, ...words])).code

    expect(await run('worktree', 'add', '-B', 'crew/orders/_home', COPY, 'HEAD')).toBe(0)

    return { sys, git, run }
  }

  test('what is not committed and what is ignored, by name', async () => {
    const { sys, git } = await repo()
    const his = git.repo(HIS)

    his.others.set(COPY.toLowerCase(), ['src/new.ts', 'c.txt'])
    his.others.set(COPY, ['src/new.ts', 'c.txt'])
    his.ignored.set(COPY, ['data.db', 'node_modules/'])
    expect(await unsavedIn(sys, COPY)).toEqual({ changed: ['src/new.ts', 'c.txt'], ignored: ['data.db', 'node_modules/'], loose: [], partly: false })
    // Whatever he set for his own `git status` does not hold for this question.
    expect(git.asked.find(words => words.includes('status'))).toContain('--untracked-files=normal --ignored --ignore-submodules=none')
  })

  test('`parseUnsaved`: a rename is one entry, a name with a line break is one name', () => {
    expect(parseUnsaved(' M src/a.go\0R  new.go\0old.go\0?? docs/\0!! .env\0## main\0')).toEqual({ changed: ['src/a.go', 'new.go', 'docs/'], ignored: ['.env'] })
    expect(parseUnsaved('')).toEqual({ changed: [], ignored: [] })
  })

  test('a folder git does not know as a working tree says nothing, though git answers there for the repository above it', async () => {
    const { sys, git } = await repo()

    git.repo(OFFICE)
    sys.files.set(`${OFFICE}/members/lost/repo/a.ts`, 'x')
    expect(await unsavedIn(sys, `${OFFICE}/members/lost/repo`)).toBeUndefined()
  })

  test('the working trees below its folder, and no other', async () => {
    const { sys, run } = await repo()

    expect(await run('worktree', 'add', '-B', 'crew/orders/helper', `${FOLDER}/helper`, 'HEAD')).toBe(0)
    expect(await run('worktree', 'add', '-B', 'his', '/code/orders-review', 'HEAD')).toBe(0)
    expect((await treesIn(sys, HIS, FOLDER))?.map(tree => tree.path)).toEqual([COPY, `${FOLDER}/helper`])
    // With the folder still there nothing is asked of git: it would delete it.
    expect(await forgetTree(sys, HIS, COPY)).toBe(false)
    for (const path of [...sys.files.keys()]) if (path.startsWith(`${COPY}/`)) sys.files.delete(path)
    expect(await forgetTree(sys, HIS, COPY)).toBe(true)
    expect((await treesIn(sys, HIS, FOLDER))?.map(tree => tree.path)).toEqual([`${FOLDER}/helper`])
  })

  test('a branch goes when a ref that is not the member’s own holds its commit; two of its own do not vouch for each other', async () => {
    const { sys, git } = await repo()
    const his = git.repo(HIS)

    for (const [ref, commit] of [['W-1', 'a'], ['W-2', 'b'], ['W-3', 'b']] as const) {
      his.branches.add(`crew/orders/${ref}`)
      his.refs.set(`refs/heads/crew/orders/${ref}`, commit.repeat(40))
    }

    his.refs.set('refs/remotes/origin/main', 'a'.repeat(40))
    // Of another member: no word of it.
    his.branches.add('crew/orders-2/W-1')

    const sorted = await branchesOf(sys, HIS, 'orders', FOLDER)

    expect(sorted).toEqual({ go: ['crew/orders/W-1', 'crew/orders/_home'], kept: [{ branch: 'crew/orders/W-2', commits: 1 }, { branch: 'crew/orders/W-3', commits: 1 }], shared: false })
    expect(git.asked.find(words => words.startsWith('rev-list --count'))).toContain('--exclude=crew/orders/* --branches --remotes --tags')
    // Its copy stands on `_home` still: git refuses that one, whatever is asked.
    expect(await dropBranch(sys, HIS, 'crew/orders/W-1')).toBe(true)
  })

  test('somebody else’s working tree stands on one of them: none goes', async () => {
    const { sys, run } = await repo()

    expect(await run('worktree', 'add', '-B', 'crew/orders/W-9', '/Users/b/crew/other/members/orders/repo', 'HEAD')).toBe(0)
    expect(await branchesOf(sys, HIS, 'orders', FOLDER)).toEqual({ go: [], kept: [], shared: true })
  })

  test('git that cannot be asked is no answer', async () => {
    const { sys, git } = await repo()

    git.missing = true
    expect([await branchesOf(sys, HIS, 'orders', FOLDER), await treesIn(sys, HIS, FOLDER), await unsavedIn(sys, COPY)]).toEqual([undefined, undefined, undefined])
  })
})

describe('what else knows of a member or a crew', () => {
  const HARNESS: Harness = {
    ...emptyHarness(),
    instructions: [
      { id: 1, for: 'all', text: 'a' },
      { id: 2, for: ['orders'], text: 'b' },
      { id: 3, for: ['orders', 'payments'], text: 'c' },
      { id: 4, for: 'manager', text: 'd' },
    ],
    hooks: [{ id: 1, for: ['orders'], kind: 'guard', when: 'before', tool: '*', run: ['x'] }, { id: 2, for: ['payments'], kind: 'help', when: 'after', tool: '*', run: ['y'] }] as never,
  }

  test('the boss’s instructions and hooks without a seat: what was for it alone goes, its name goes out of the rest', () => {
    const now = withoutSeat(HARNESS, 'orders')

    expect(now.harness.instructions).toEqual([
      { id: 1, for: 'all', text: 'a' },
      { id: 3, for: ['payments'], text: 'c' },
      { id: 4, for: 'manager', text: 'd' },
    ])
    expect(now.harness.hooks?.map(one => one.id)).toEqual([2])
    expect([now.instructions, now.hooks, now.changed]).toEqual([1, 1, true])
    expect(withoutSeat(HARNESS, 'search')).toEqual({ harness: HARNESS, instructions: 0, hooks: 0, changed: false })
    // Hooks that cannot be read stay as they are.
    expect(withoutSeat({ ...HARNESS, hooks: null as never }, 'orders').harness.hooks).toBeNull()
  })

  test('the registry forgets one office, and keeps another crew of the same name', async () => {
    const sys = fakeSys({ home: '/Users/b', files: {} })

    sys.store.set('crew:shop', { office: '/work/shop' })
    sys.store.set('crews', { shop: '/Users/b/crew/shop', bank: '/Users/b/crew/bank' })
    await forgetCrew(sys, '/Users/b/crew/shop')
    expect([sys.store.get('crew:shop'), sys.store.get('crews')]).toEqual([{ office: '/work/shop' }, { bank: '/Users/b/crew/bank' }])
    await forgetCrew(sys, '/work/shop')
    await forgetCrew(sys, '/Users/b/crew/bank')
    expect([...sys.store.keys()]).toEqual([])
  })

  test('every conversation of an office, with those a seat had before', async () => {
    const sys = fakeSys({ home: '/Users/b', files: {} })

    sys.store.set('seat:a', { office: '/crew/shop', seat: 'orders', from: ['old'] })
    sys.store.set('seat:b', { office: '/crew/bank', seat: 'orders' })
    sys.store.set('seat:c', null)
    expect(await seatRows(sys, '/crew/shop')).toEqual([{ id: 'a', seat: 'orders', from: ['old'] }])
  })
})

describe('what the machine says of a path (`look`, `there`)', () => {
  test('nothing there is not the same as a refusal: the engine’s reason tells the two apart', async () => {
    const ends = async (reason: string): Promise<unknown[]> => {
      const no = async (): Promise<never> => {
        throw new Error(reason)
      }
      const sys = await sysOf({ env: { get: async () => undefined }, fs: { list: no, stat: no }, store: { keys: async () => [] } } as unknown as EngineInterface)

      return [await sys.look('/x'), await sys.there('/x'), await sys.list('/x'), await sys.real('/x')]
    }

    expect(await ends('$.fs.stat(/x) failed: ENOENT')).toEqual([[], false, [], undefined])
    // `list` and `real` answer both alike, so nothing that deletes may go by them.
    for (const reason of ['$.fs.stat(/x) failed: EACCES', '$.fs.stat(/x) failed: EPERM', 'ENOENT somewhere else']) expect([reason, await ends(reason)]).toEqual([reason, [undefined, undefined, [], undefined]])
  })
})

describe('a loop of a session’s own (`ownLoop`)', () => {
  test('one piece of work after the other, in the order they came; each answers its own caller, a failure too', async () => {
    const own = ownLoop()
    const gate = latch()
    const did: string[] = []
    const first = own(async () => {
      await gate.opened
      did.push('first')

      return 1
    })
    const second = own(async () => {
      did.push('second')
      throw new Error('no')
    })
    const third = own(async () => did.push('third'))

    for (let n = 0; n < 50; n++) await Promise.resolve()
    expect(did).toEqual([])
    gate.open()
    expect(await first).toBe(1)
    await expect(second).rejects.toThrow('no')
    await third
    expect(did).toEqual(['first', 'second', 'third'])
    // It waits for the next, and does not end.
    expect(await own(async () => 'more')).toBe('more')
  })
})
