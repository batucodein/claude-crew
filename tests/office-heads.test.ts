import { fire } from './helpers/sim'
import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import type { CrewFile, SeatRow, View } from '../src/core/types'
import { OFFICE_ELSEWHERE } from '../src/core/view'
import { createOffice } from '../src/host/host'
import type { Office } from '../src/host/host'
import { loadCrew, saveCrew } from '../src/io/office'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { SLOW } from './helpers/slow'

// The branch a seat's folder stands on now (G11), in the office's cycle: the real office on the machine in memory,
// git played from recorded answers (tests/helpers/fakegit.ts). The pure part is in tests/head.test.ts, the reading
// and its rule for the cost in tests/heads.test.ts.

const OFFICE = '/home/b/crew/shop'
const HOME = '/home/b'
const SID = 'mmmmmmmm-0000-4000-8000-000000000000'
const SECOND = 1000
const COMMIT = '60a7938afc185a71b7a1a3eb45a345c29b4d9a82'

const headFile = (repo: string): string => `${repo}/.git/HEAD`

type Desk = {
  sys: FakeSys
  git: FakeGit
  office: Office
  /** The view as it was at each call of `ui.changed`: what the wiring would have drawn then. */
  drawn: View[]
  /** The office looks once, as its timer makes it, `ms` later. */
  look: (ms?: number) => Promise<void>
  /** While `until` is set, a read of a HEAD file by the first office does not come back before it resolves (a slow disk); `waiting` counts the reads that are held. */
  hold: { until: Promise<void> | undefined; waiting: number }
  row: (seat: string) => SeatRow
}

/** How often git was asked where a git folder lies, and about which folders. (A fire asks for more than that in one question, which is not counted.) */
const dirAsks = (sys: FakeSys): string[] => sys.execs.filter(one => one.argv.includes('--absolute-git-dir') && !one.argv.includes('--show-toplevel')).map(one => one.argv[2] ?? '')

function crewOf(): CrewFile {
  let crew = newCrew('shop', SID, 0)

  for (const input of [
    { name: 'orders', kind: 'service' as const, root: '/code/orders' },
    { name: 'catalog', kind: 'service' as const, root: '/code/shop/services/catalog' },
    { name: 'backlog', kind: 'custom' as const, root: `${OFFICE}/desks/backlog`, job: 'Sort the tickets.' },
  ]) {
    const made = addMember(crew, { ...input, office: OFFICE, protect: [], home: HOME, sessionId: `${input.name.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-000000000000`, now: 0 })

    if ('error' in made) throw new Error(made.error)

    crew = { ...made.crew, members: made.crew.members.map(member => ({ ...member, started: true })) }
  }

  return crew
}

function open(sys: FakeSys, nonce: string, hold: Desk['hold'] = { until: undefined, waiting: 0 }): { office: Office; drawn: View[] } {
  const drawn: View[] = []
  const office: Office = createOffice({
    sys: {
      ...sys,
      read: async path => {
        if (hold.until !== undefined && path.endsWith('HEAD')) {
          hold.waiting += 1
          await hold.until
        }

        return sys.read(path)
      },
    },
    office: OFFICE,
    pluginRoot: '/home/b/tools/crew',
    nonce,
    sessionId: async () => SID,
    submit: async () => undefined,
    ui: { changed: () => void drawn.push(JSON.parse(JSON.stringify(office.view())) as View), toast: () => undefined, notify: () => undefined, line: () => undefined },
    autoTick: false,
  })

  return { office, drawn }
}

/** An office with two services that work in the boss's own folders (one of them a path below its repo's top) and a custom member. */
async function desk(files: Record<string, string> = {}): Promise<Desk> {
  const sys = fakeSys({
    home: HOME,
    files: {
      '/code/orders/go.mod': 'module orders\n',
      [headFile('/code/orders')]: 'ref: refs/heads/main\n',
      '/code/shop/services/catalog/main.go': 'package catalog\n',
      [headFile('/code/shop')]: 'ref: refs/heads/crew/catalog/W-3\n',
      ...files,
    },
  })
  const git = fakeGit(sys)

  git.repo('/code/orders')
  git.repo('/code/shop')
  sys.onExec((argv, opts) => git.exec(argv, opts) ?? (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
  await saveCrew(sys, OFFICE, crewOf())

  const hold: Desk['hold'] = { until: undefined, waiting: 0 }
  const { office, drawn } = open(sys, 'one', hold)

  await office.start()
  await office.settled()

  return {
    sys,
    git,
    office,
    drawn,
    hold,
    look: async (ms = 5 * SECOND) => {
      sys.clock.now += ms
      office.kick()
      await office.settled()
    },
    row: seat => office.view().rows.find(one => one.name === seat) as SeatRow,
  }
}

describe('the office reads the branch of every seat’s folder at each look (G11)', () => {
  test('after its start each service’s row holds the branch its folder stands on; a custom member and an office outside every repository hold none', async () => {
    const d = await desk()

    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    // A path below the top of its working tree: the tree's branch.
    expect(d.row('catalog').head).toEqual({ branch: 'crew/catalog/W-3', commit: '' })
    expect(d.row('backlog').head).toBeNull()
    expect(d.row('manager').head).toBeNull()
    // Git was asked once for each folder that may be a working tree; a custom member has none and is not asked about.
    expect(dirAsks(d.sys)).toEqual([OFFICE, '/code/orders', '/code/shop/services/catalog'])
    d.office.stop()
  })

  test('the manager’s row: the branch of the office folder, when that lies in a repository', async () => {
    const d = await desk({ [headFile(OFFICE)]: 'ref: refs/heads/office\n' })

    d.git.repo(OFFICE)
    // The first question came before git knew the folder: the next one is a minute away.
    await d.look(61 * SECOND)
    expect(d.row('manager').head).toEqual({ branch: 'office', commit: '' })
    d.office.stop()
  })

  test('the cost: looks in a row start no process after the first, and read one HEAD file for each seat that has one', async () => {
    const d = await desk()
    const reads: string[] = []
    const started = d.sys.execs.length

    d.sys.onRead((path, stored) => {
      if (path.endsWith('HEAD')) reads.push(path)

      return stored
    })

    // Twelve looks in 36 s, the member switching its branch between them.
    for (let n = 1; n <= 12; n++) {
      d.sys.files.set(headFile('/code/orders'), `ref: refs/heads/crew/orders/W-${n}\n`)
      await d.look(3 * SECOND)
      expect(d.row('orders').head).toEqual({ branch: `crew/orders/W-${n}`, commit: '' })
    }

    expect(d.sys.execs.slice(started).filter(one => one.argv[0] === 'git')).toEqual([])
    expect(d.sys.spawned).toEqual([])
    expect(reads).toEqual(Array.from({ length: 12 }, () => [headFile('/code/orders'), headFile('/code/shop')]).flat())
    d.office.stop()
  })

  test('the cost over time: an hour of looks asks git about a folder outside every repository once a minute at most, and about a known one never again', SLOW, async () => {
    const d = await desk()

    for (let n = 0; n < 240; n++) await d.look(15 * SECOND)

    const asks = dirAsks(d.sys)

    expect(asks.filter(folder => folder === '/code/orders')).toHaveLength(1)
    expect(asks.filter(folder => folder === '/code/shop/services/catalog')).toHaveLength(1)
    expect(asks.filter(folder => folder === OFFICE).length).toBeLessThanOrEqual(61)
    d.office.stop()
  })

  test('a branch that changed in a look where nothing else did reaches the pane: the office calls for a drawing with the new branch in its view', async () => {
    const d = await desk()

    await d.look()

    const before = d.drawn.length

    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/crew/orders/W-3\n')
    await d.look()

    const after = d.drawn.slice(before)

    // The look's own call, and the one made for the branch: the last drawing is the one that holds it.
    expect(after.length).toBe(2)
    expect(after.at(-1)?.rows.find(one => one.name === 'orders')?.head).toEqual({ branch: 'crew/orders/W-3', commit: '' })
    // Nothing else moved: the two views differ in that one key.
    expect({ ...after.at(-1), rows: after.at(-1)?.rows.map(one => ({ ...one, head: null })) }).toEqual({ ...d.drawn.at(before - 1), rows: d.drawn.at(before - 1)?.rows.map(one => ({ ...one, head: null })) } as View)
    d.office.stop()
  })

  test('a look that finds the branches as they were calls for nothing more than a look always does, and writes nothing', async () => {
    const d = await desk()

    await d.look()

    const before = d.drawn.length
    const files = JSON.stringify([...d.sys.files])

    await d.look()
    await d.look()
    expect(d.drawn.length - before).toBe(2)
    expect(JSON.stringify(d.drawn.at(-1))).toBe(JSON.stringify(d.drawn.at(before - 1)))
    expect(JSON.stringify([...d.sys.files])).toBe(files)
    d.office.stop()
  })

  test('a file that could not be read at one look, and that git names again: the looks after it call for nothing more than a look always does', async () => {
    const d = await desk()

    // Long enough after the start that git may be asked again.
    await d.look(120 * SECOND)

    let misses = 1

    d.sys.onRead((path, stored) => (path === headFile('/code/orders') && misses-- > 0 ? undefined : stored))

    const before = d.drawn.length

    await d.look()
    // That look: the branch leaves the row, git is asked, the branch is back; and the look's own call.
    expect(d.drawn.slice(before).map(view => view.rows.find(one => one.name === 'orders')?.head?.branch ?? null)).toEqual([null, 'main', 'main'])
    expect(dirAsks(d.sys).filter(folder => folder === '/code/orders')).toHaveLength(2)

    // The seat that git was asked about was read after the others. What is known is the same as before the miss, in
    // whatever order it was read: the next looks ask for no drawing of their own.
    for (let n = 1; n <= 3; n++) {
      const drawn = d.drawn.length

      await d.look()
      expect(d.drawn.length - drawn).toBe(1)
    }

    expect(JSON.stringify(d.drawn.at(-1))).toBe(JSON.stringify(d.drawn.at(before - 1)))
    d.office.stop()
  })

  test('nothing of it is in the books: a branch that changed writes no file and no store key but the office’s own beat', async () => {
    const d = await desk()

    await d.look()

    const files = JSON.stringify([...d.sys.files].filter(([path]) => !path.endsWith('HEAD')))
    const keys = [...d.sys.store.keys()].sort()

    d.sys.files.set(headFile('/code/orders'), `${COMMIT}\n`)
    await d.look()
    expect(d.row('orders').head).toEqual({ branch: '', commit: '60a7938' })
    expect(JSON.stringify([...d.sys.files].filter(([path]) => !path.endsWith('HEAD')))).toBe(files)
    expect([...d.sys.store.keys()].sort()).toEqual(keys)
    expect(JSON.stringify([...d.sys.files])).not.toContain('60a7938"')
    d.office.stop()
  })

  test('on no branch, then nothing known, then a branch again: the row follows the file at each look', async () => {
    const d = await desk()

    d.sys.files.set(headFile('/code/orders'), `${COMMIT}\n`)
    await d.look()
    expect(d.row('orders').head).toEqual({ branch: '', commit: '60a7938' })

    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/.invalid\n')
    await d.look()
    expect(d.row('orders').head).toBeNull()

    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/main\n')
    await d.look()
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    // The record of its last run is another matter and is as it was: the seat never ran.
    expect(d.row('orders')).toMatchObject({ branch: '', commit: '', files: null })
    d.office.stop()
  })

  test('a member that is fired is no longer read, and its branch leaves the view with its row', async () => {
    const d = await desk()
    const reads: string[] = []

    expect(await fire(d.office, 'orders')).toContain('orders')
    await d.office.settled()
    d.sys.onRead((path, stored) => {
      if (path.endsWith('HEAD')) reads.push(path)

      return stored
    })
    await d.look()
    expect(d.office.view().rows.map(one => one.name)).toEqual(['manager', 'catalog', 'backlog'])
    expect(reads).toEqual([headFile('/code/shop')])
    d.office.stop()
  })

  test('a reading that comes back after the office was stopped is not shown: no drawing is asked of a session that is closing', async () => {
    const d = await desk()
    let release = (): void => undefined

    await d.look()
    d.hold.until = new Promise<void>(done => {
      release = done
    })
    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/crew/orders/W-3\n')
    d.sys.clock.now += 5 * SECOND
    d.office.kick()
    // The look itself is over while the files are still being read: it does not wait for them.
    for (let turns = 0; turns < 200; turns++) await Promise.resolve()

    const before = d.drawn.length

    expect(before).toBeGreaterThan(0)
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    d.office.stop()
    release()
    await d.office.settled()
    expect(d.drawn.length).toBe(before)
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
  })

  test('a look does not wait for the files: with a disk that is slow to answer, the look ends, and the branch is drawn when the file is read', async () => {
    const d = await desk()
    let release = (): void => undefined

    await d.look()

    const before = d.drawn.length

    d.hold.until = new Promise<void>(done => {
      release = done
    })
    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/crew/orders/W-3\n')
    d.sys.clock.now += 5 * SECOND
    d.office.kick()
    for (let turns = 0; turns < 200; turns++) await Promise.resolve()
    // The look is over and was drawn, with the branch as it was last read. A second look does not start a second reading.
    expect(d.drawn.length).toBe(before + 1)
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    d.office.kick()
    for (let turns = 0; turns < 200; turns++) await Promise.resolve()
    expect(d.drawn.length).toBe(before + 2)
    expect(d.hold.waiting).toBe(1)

    release()
    await d.office.settled()
    expect(d.drawn.length).toBe(before + 3)
    expect(d.drawn.at(-1)?.rows.find(one => one.name === 'orders')?.head).toEqual({ branch: 'crew/orders/W-3', commit: '' })
    d.office.stop()
  })
  test('the question that follows a miss finds no repository any more: the branch leaves the row, though the file that was known still reads', async () => {
    const d = await desk()

    d.sys.files.delete(headFile('/code/orders'))
    await d.look()
    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/main\n')
    await d.look()
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })

    // The folder is no working tree any more (its `.git` was taken away; the old git folder lies about elsewhere).
    d.sys.onExec(argv => (argv.includes('--absolute-git-dir') && argv[2] === '/code/orders' ? { code: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' } : (d.git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    await d.look(60 * SECOND)
    expect(d.row('orders').head).toBeNull()
    expect(d.drawn.at(-1)?.rows.find(one => one.name === 'orders')?.head).toBeNull()
    // The colleague's row is as it was.
    expect(d.row('catalog').head).toEqual({ branch: 'crew/catalog/W-3', commit: '' })
    d.office.stop()
  })
})

describe('an office that is only a view (another terminal holds the folder) reads the branches too', () => {
  test('its rows hold them, it follows a change at its next look, and it asks git once for each folder like any office', async () => {
    const d = await desk()
    const second = open(d.sys, 'two')
    const before = d.sys.execs.length

    await second.office.start()
    await second.office.settled()

    const row = (seat: string): SeatRow => second.office.view().rows.find(one => one.name === seat) as SeatRow

    expect(second.office.view().halted).toBe(OFFICE_ELSEWHERE)
    expect(row('orders').head).toEqual({ branch: 'main', commit: '' })
    expect(row('catalog').head).toEqual({ branch: 'crew/catalog/W-3', commit: '' })
    expect(row('backlog').head).toBeNull()

    const drawn = second.drawn.length

    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/crew/orders/W-9\n')

    for (let n = 0; n < 5; n++) {
      d.sys.clock.now += 5 * SECOND
      // The office that holds the folder keeps its beat fresh; the other one looks on.
      d.office.kick()
      await d.office.settled()
      second.office.kick()
      await second.office.settled()
    }

    expect(second.office.view().halted).toBe(OFFICE_ELSEWHERE)
    expect(row('orders').head).toEqual({ branch: 'crew/orders/W-9', commit: '' })
    expect(second.drawn.slice(drawn).some(view => view.rows.find(one => one.name === 'orders')?.head?.branch === 'crew/orders/W-9')).toBe(true)
    // Its own memory: three questions at its start, and none in the looks after.
    expect(d.sys.execs.slice(before).filter(one => one.argv.includes('--absolute-git-dir')).map(one => one.argv[2])).toEqual([OFFICE, '/code/orders', '/code/shop/services/catalog'])
    second.office.stop()
    d.office.stop()
  })
})

describe('a member that works in a copy', () => {
  test('hired into a copy: the row holds the copy’s branch, read from the copy’s own HEAD, not the branch of the boss’s folder', async () => {
    const d = await desk({ '/code/web/package.json': '{}\n', [headFile('/code/web')]: 'ref: refs/heads/main\n' })
    const copy = `${OFFICE}/members/web/repo`

    d.git.repo('/code/web')
    expect(await d.office.hire({ path: '/code/web', cwd: HOME })).toStartWith('hired web')
    await d.office.settled()
    // Git made the copy on the member's own branch, and keeps the copy's HEAD in its own folder of the repository.
    d.sys.files.set('/code/web/.git/worktrees/repo/HEAD', 'ref: refs/heads/crew/web/_home\n')
    await d.look(61 * SECOND)
    expect(d.row('web')).toMatchObject({ root: copy, head: { branch: 'crew/web/_home', commit: '' } })

    // The member's model switches to a branch for its work: the next look shows it.
    d.sys.files.set('/code/web/.git/worktrees/repo/HEAD', 'ref: refs/heads/crew/web/W-1\n')
    await d.look()
    expect(d.row('web').head).toEqual({ branch: 'crew/web/W-1', commit: '' })
    d.office.stop()
  })

  test('two members of one repository are let go and put back into crew.json by hand, their copies made again in the other order: git has swapped the copies’ git folders, and each row holds its own copy’s branch', async () => {
    const d = await desk({ '/code/mono/billing/main.go': 'package billing\n', '/code/mono/search/main.go': 'package search\n', [headFile('/code/mono')]: 'ref: refs/heads/main\n' })
    const copy = (name: string): string => `${OFFICE}/members/${name}/repo`
    // Where git keeps a copy's HEAD: the folder the copy's `.git` file names.
    const dirOf = (name: string): string => /^gitdir: (.+)$/m.exec(d.sys.files.get(`${copy(name)}/.git`) ?? '')?.[1] ?? ''

    d.git.repo('/code/mono')
    // Git writes a copy's HEAD when it makes the copy, before the member has its seat; the stand-in git leaves the
    // file to the test, so it is written here at that same moment.
    d.sys.onExec((argv, opts) => {
      const answer = d.git.exec(argv, opts)
      const made = argv.indexOf('-B')

      if (argv.includes('worktree') && argv.includes('add') && made > 0 && answer?.code === 0) {
        const dir = /^gitdir: (.+)$/m.exec(d.sys.files.get(`${argv[made + 2] ?? ''}/.git`) ?? '')?.[1] ?? ''

        d.sys.files.set(`${dir}/HEAD`, `ref: refs/heads/${argv[made + 1] ?? ''}\n`)
      }

      return answer ?? (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' })
    })

    for (const name of ['billing', 'search']) {
      expect(await d.office.hire({ path: `/code/mono/${name}`, cwd: HOME })).toStartWith(`hired ${name}`)
      await d.office.settled()
    }

    // Every copy's path ends in `repo`: the second copy of one repository gets the next free name (recorded).
    const first = { billing: dirOf('billing'), search: dirOf('search') }

    expect(first).toEqual({ billing: '/code/mono/.git/worktrees/repo', search: '/code/mono/.git/worktrees/repo1' })
    await d.look()
    expect(d.row('billing')).toMatchObject({ root: `${copy('billing')}/billing`, head: { branch: 'crew/billing/_home', commit: '' } })
    expect(d.row('search').head).toEqual({ branch: 'crew/search/_home', commit: '' })

    // He keeps a copy of crew.json, and lets both go. The office gives a name to one member only, so by its own
    // commands neither copy's place is ever used again.
    const whole = await loadCrew(d.sys, OFFICE)

    if (whole.state !== 'ok') throw new Error('crew.json could not be read')

    for (const name of ['billing', 'search']) {
      expect(await fire(d.office, name)).toStartWith(`${name} was let go · its files are deleted`)
      await d.office.settled()
    }

    await d.look()
    expect(d.office.view().rows.map(one => one.name)).toEqual(['manager', 'orders', 'catalog', 'backlog'])

    // Both copies went with them. He makes them again by hand, the other one first: each lies where it lay, and its git
    // folder is the one the other had.
    for (const name of ['billing', 'search']) d.sys.files.delete(`${first[name as 'billing' | 'search']}/HEAD`)

    for (const name of ['search', 'billing']) expect((await d.sys.exec(['git', '-C', '/code/mono', 'worktree', 'add', '-B', `crew/${name}/_home`, copy(name), 'HEAD'])).code).toBe(0)

    expect({ billing: dirOf('billing'), search: dirOf('search') }).toEqual({ billing: first.search, search: first.billing })

    // He puts the file he kept back: both are on the team again, at the places they had. The file each was read
    // from before can be read, and is the other one's now.
    await saveCrew(d.sys, OFFICE, whole.crew)

    for (let n = 0; n < 3; n++) {
      await d.look()
      expect(d.row('billing').head).toEqual({ branch: 'crew/billing/_home', commit: '' })
      expect(d.row('search').head).toEqual({ branch: 'crew/search/_home', commit: '' })
    }

    expect(d.office.view().rows.map(one => one.name)).toEqual(['manager', 'orders', 'catalog', 'backlog', 'billing', 'search'])
    // The price of it: git was asked about each copy once when it joined the team, once when it came back, and by
    // no look in between or after.
    expect(dirAsks(d.sys).filter(folder => folder.startsWith(`${OFFICE}/members/`))).toEqual([`${copy('billing')}/billing`, `${copy('search')}/search`, `${copy('billing')}/billing`, `${copy('search')}/search`])
    d.office.stop()
  })

  test('a copy’s HEAD that could not be read at one look and reads again at the next: the row shows it at once, and git is asked about the folder once more when its minute has passed', SLOW, async () => {
    const d = await desk()

    // Git was asked about every folder at the start; this look comes within that minute.
    d.sys.files.delete(headFile('/code/orders'))
    await d.look()
    expect(d.row('orders').head).toBeNull()
    d.sys.files.set(headFile('/code/orders'), 'ref: refs/heads/main\n')
    await d.look()
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    expect(dirAsks(d.sys).filter(folder => folder === '/code/orders')).toHaveLength(1)

    // The one question that follows the miss. Git names another folder by now (the repository was moved under the
    // office), and the old file can still be read: the row follows what git says.
    d.sys.files.set('/code/elsewhere/.git/HEAD', 'ref: refs/heads/moved\n')
    d.sys.onExec(argv => (argv.includes('--absolute-git-dir') && argv[2] === '/code/orders' ? { code: 0, stdout: '/code/elsewhere/.git\n', stderr: '' } : (d.git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))

    const drawn = d.drawn.length

    await d.look(40 * SECOND)
    expect(dirAsks(d.sys).filter(folder => folder === '/code/orders')).toHaveLength(1)
    expect(d.row('orders').head).toEqual({ branch: 'main', commit: '' })
    await d.look(20 * SECOND)
    expect(dirAsks(d.sys).filter(folder => folder === '/code/orders')).toHaveLength(2)
    expect(d.row('orders').head).toEqual({ branch: 'moved', commit: '' })
    expect(d.drawn.slice(drawn).at(-1)?.rows.find(one => one.name === 'orders')?.head).toEqual({ branch: 'moved', commit: '' })

    // The doubt is settled: an hour of looks asks nothing more about that folder.
    for (let n = 0; n < 240; n++) await d.look(15 * SECOND)

    expect(dirAsks(d.sys).filter(folder => folder === '/code/orders')).toHaveLength(2)
    d.office.stop()
  })
})
