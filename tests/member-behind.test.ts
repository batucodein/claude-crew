// How far each seat is behind, in a member's own window (step 7): a session that only looks. It draws what the office
// stored in `.crew/sync.json` and shows a seat's number only while the two commits it reads itself are read from the
// same things in the same state. It starts no process for it, also where the refs are packed, and writes nothing.

import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { syncText } from '../src/core/sync'
import type { SyncFile } from '../src/core/sync'
import type { CrewFile, SeatRow } from '../src/core/types'
import { baseRow, storedFacts } from '../src/io/behind'
import { loadHost, newHost, officePaths, saveCrew, saveHost } from '../src/io/office'
import { syncPath } from '../src/io/refs'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { fakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const OFFICE = '/Users/b/crew/shop'
const HOME = '/Users/b'
const MINUTE = 60_000
const SOURCE = '/code/payments'
const COPY = `${OFFICE}/members/payments/repo`
const TREE = `${SOURCE}/.git/worktrees/repo`
const WORK = 'refs/heads/crew/payments/W-3'
const TARGET = 'refs/remotes/origin/main'
const OURS = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const THEIRS = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const OTHER = 'b33f94238514475a9ce45eca4c2d436983accdcd'
const SID = '22222222-2222-4222-8222-222222222222'
const FOLLOWS = { kind: 'remote', upstream: TARGET, remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' } as const

function crewOf(): CrewFile {
  const made = addMember(newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', 0), { name: 'payments', kind: 'service', root: SOURCE, office: OFFICE, protect: [], home: HOME, sessionId: SID, now: 0, source: SOURCE, owns: '', base: 'main' })

  if ('error' in made) throw new Error(made.error)

  return made.crew
}

/** What the office wrote: the base was fetched at `fetchedAt`, and the seat is 3 behind for the two commits read from `from`. */
function stored(fetchedAt: number, from: NonNullable<SyncFile['seats'][string]['from']>): SyncFile {
  return {
    v: 1,
    fetch: true,
    bases: [{ source: SOURCE, base: 'main', follows: FOLLOWS, fetchedAt, last: { end: 'ok', at: fetchedAt } }],
    seats: { payments: { target: { ref: TARGET, short: 'origin/main', local: false, commit: THEIRS }, commit: OURS, behind: 3, from } },
  }
}

const FILES = { folder: { from: 'file', ref: WORK, text: OURS }, target: { from: 'file', ref: TARGET, text: THEIRS } } as const

async function window(file: SyncFile | string | undefined, disk: Record<string, string> = {}): Promise<{ sys: FakeSys; side: MemberSide; row: () => Promise<SeatRow> }> {
  const sys = fakeSys({
    home: HOME,
    files: {
      [`${SOURCE}/go.mod`]: 'module payments\n',
      [`${COPY}/go.mod`]: 'module payments\n',
      [`${TREE}/HEAD`]: `ref: ${WORK}\n`,
      [`${TREE}/commondir`]: '../..\n',
      [`${SOURCE}/.git/${WORK}`]: `${OURS}\n`,
      [`${SOURCE}/.git/${TARGET}`]: `${THEIRS}\n`,
      // The office's own folder lies in a repository too, so that git is asked about it once and never again.
      [`${OFFICE}/.git/HEAD`]: 'ref: refs/heads/main\n',
      ...disk,
    },
  })
  const git = fakeGit(sys)

  git.repo(SOURCE)
  git.repo(OFFICE)
  git.linked(SOURCE, COPY, 'crew/payments/W-3')
  sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })
  await saveCrew(sys, OFFICE, crewOf())
  await saveHost(sys, OFFICE, newHost())

  if (file !== undefined) await sys.write(syncPath(OFFICE), typeof file === 'string' ? file : syncText(file))

  const side = createMember({ sys, office: OFFICE, seat: 'payments', cwd: COPY, pluginRoot: '/Users/b/tools/crew', sessionId: SID, hosted: false, offsetMin: () => 0 })

  if (!(await side.start())) throw new Error('the window did not start')

  return { sys, side, row: async () => (await side.view())?.view.rows.find(one => one.name === 'payments') as SeatRow }
}

/** Every command the session ran that is not the one question of step 6 (where a folder's git folder lies). */
const asked = (sys: FakeSys): string[] => sys.execs.map(one => one.argv.slice(3).join(' ')).filter(words => words !== 'rev-parse --absolute-git-dir')

describe('a member’s own window draws how far each seat is behind from what the office stored', () => {
  test('the stored number shows while the session reads the same two commits from the same files; looks in a row start no process and write nothing', async () => {
    const { sys, row } = await window(stored(fakeSys().clock.now, FILES))
    const text = sys.files.get(syncPath(OFFICE))

    expect((await row()).behind).toEqual({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: sys.clock.now, daysAgo: 0 }, failed: null })
    expect((await row()).head).toEqual({ branch: 'crew/payments/W-3', commit: '' })

    const before = sys.execs.length

    for (let n = 0; n < 100; n++) {
      sys.clock.now += 3000
      await row()
    }

    expect(sys.execs.length).toBe(before)
    expect(asked(sys)).toEqual([])
    expect(sys.files.get(syncPath(OFFICE))).toBe(text)
  })

  test('the member committed and the office has not counted yet: the number is not shown; when the office has written the new one, it is', async () => {
    const { sys, row } = await window(stored(fakeSys().clock.now, FILES))

    sys.files.set(`${SOURCE}/.git/${WORK}`, `${OTHER}\n`)
    expect((await row()).behind).toMatchObject({ state: 'wait', count: null, target: 'origin/main' })
    await sys.write(syncPath(OFFICE), syncText({ ...stored(sys.clock.now, { ...FILES, folder: { from: 'file', ref: WORK, text: OTHER } }), seats: { payments: { target: { ref: TARGET, short: 'origin/main', local: false, commit: THEIRS }, commit: OTHER, behind: 0, from: { ...FILES, folder: { from: 'file', ref: WORK, text: OTHER } } } } }))
    expect((await row()).behind).toMatchObject({ state: 'number', count: 0 })
    expect(asked(sys)).toEqual([])
  })

  test('the target moved (somebody fetched) since the office counted: no number', async () => {
    const { sys, row } = await window(stored(fakeSys().clock.now, FILES))

    sys.files.set(`${SOURCE}/.git/${TARGET}`, `${OTHER}\n`)
    expect((await row()).behind).toMatchObject({ state: 'wait', count: null })
    expect(asked(sys)).toEqual([])
  })

  test('where the refs are packed: the number shows while `packed-refs` has the size and time the office wrote down, and no process is started to learn it', async () => {
    const packedText = `${OURS} ${WORK}\n${THEIRS} ${TARGET}\n`
    const { sys, row } = await window(undefined, { [`${SOURCE}/.git/packed-refs`]: packedText })

    sys.files.delete(`${SOURCE}/.git/${WORK}`)
    sys.files.delete(`${SOURCE}/.git/${TARGET}`)

    const entry = (await sys.list(`${SOURCE}/.git`)).find(one => one.name === 'packed-refs')
    const from = { folder: { from: 'packed', ref: WORK, size: entry?.size ?? 0, mtimeMs: entry?.mtimeMs ?? 0 }, target: { from: 'packed', ref: TARGET, size: entry?.size ?? 0, mtimeMs: entry?.mtimeMs ?? 0 } } as const

    await sys.write(syncPath(OFFICE), syncText(stored(sys.clock.now, from)))

    for (let n = 0; n < 20; n++) expect((await row()).behind).toMatchObject({ state: 'number', count: 3 })

    expect(asked(sys)).toEqual([])
    // His `git gc` writes the file again: what the office wrote down is of another state.
    sys.clock.now += 1000
    await sys.write(`${SOURCE}/.git/packed-refs`, `${packedText}# again\n`)
    expect((await row()).behind).toMatchObject({ state: 'wait', count: null })
    expect(asked(sys)).toEqual([])
  })

  test('a target on a remote that was fetched more than 25 minutes ago reads `stale`, by the window’s own clock; a fetch of his own that it reads itself brings the number back', async () => {
    const { sys, row } = await window(stored(fakeSys().clock.now, FILES))

    sys.clock.now += 25 * MINUTE
    expect((await row()).behind).toMatchObject({ state: 'number', count: 3 })
    sys.clock.now += 1000
    expect((await row()).behind).toMatchObject({ state: 'stale', count: null })
    await sys.write(`${SOURCE}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of example\n`)
    expect((await row()).behind).toMatchObject({ state: 'number', count: 3, fetched: { at: sys.clock.now } })
    expect(asked(sys)).toEqual([])
  })

  test('no stored file, and one that cannot be read: the branch and nothing beside it', async () => {
    const none = await window(undefined)

    expect((await none.row()).behind).toBeNull()
    expect((await none.row()).head).toEqual({ branch: 'crew/payments/W-3', commit: '' })
    expect(none.sys.files.has(syncPath(OFFICE))).toBe(false)

    const broken = await window('{"v":1,"bases":[')

    expect((await broken.row()).behind).toBeNull()
    expect(broken.sys.files.get(syncPath(OFFICE))).toBe('{"v":1,"bases":[')
    expect(asked(broken.sys)).toEqual([])
  })

  test('what the stored file says of the fetch is drawn as it is: a branch that is gone, a fetch that failed', async () => {
    const at = fakeSys().clock.now
    const gone = await window({ ...stored(at, FILES), bases: [{ source: SOURCE, base: 'main', follows: FOLLOWS, fetchedAt: at - MINUTE, last: { end: 'gone', at, line: `${SOURCE}: main is gone on origin` } }] })

    expect((await gone.row()).behind).toMatchObject({ state: 'gone', remote: 'origin', count: null })

    const failed = await window({ ...stored(at, FILES), bases: [{ source: SOURCE, base: 'main', follows: FOLLOWS, fetchedAt: at - MINUTE, last: { end: 'failed', at, line: `${SOURCE}: fetch failed: x` } }] })

    expect((await failed.row()).behind).toMatchObject({ state: 'number', count: 3, fetched: { at: at - MINUTE }, failed: { at } })
  })
})

describe('a member’s own window draws the core of each seat from what the office stored (step 7, part B)', () => {
  const BASE = 'refs/heads/main'

  /**
   * The books and the file as the office left them: the seat was onboarded, its core was checked at `OURS`, and the
   * last look found two commits of the target in its part, and the owner's local base three commits behind its target.
   */
  async function cored(over: { core?: Record<string, unknown>; marks?: { seen: string[] }; disk?: Record<string, string> } = {}): Promise<Awaited<ReturnType<typeof window>>> {
    const base = stored(fakeSys().clock.now, FILES)
    const seat = base.seats.payments ?? {}
    const file: SyncFile = { ...base, seats: { payments: { ...seat, marks: { seen: [OURS] }, core: { target: THEIRS, folder: OURS, base: OURS, marks: `|${OURS}`, at: 1, count: 2, pair: [0, 3], ...over.core } } } }
    const w = await window(file, { [`${SOURCE}/.git/${BASE}`]: `${OURS}\n`, [`${SOURCE}/.git/HEAD`]: 'ref: refs/heads/main\n', ...over.disk })
    const path = officePaths(OFFICE).hostFile
    const books = JSON.parse(w.sys.files.get(path) ?? '{}') as { seats: Record<string, unknown> }

    // The seat has run (its onboarding), and the books hold the marks of its core.
    books.seats = { payments: { runs: 1, coreMarks: over.marks ?? { seen: [OURS] } } }
    await w.sys.write(path, JSON.stringify(books))

    const read = await loadHost(w.sys, OFFICE)

    if (read.state !== 'ok' || read.host.seats.payments?.coreMarks === undefined) throw new Error('the books were not read with the marks')

    return w
  }

  test('the stored state of a core is drawn while the session reads the same commits from the files: the sign, the line `core`, the line `base` with its step; no process is started and nothing is written', async () => {
    const { sys, row } = await cored()
    const text = sys.files.get(syncPath(OFFICE))
    const first = await row()

    expect(first.core).toMatchObject({ state: 'behind', count: 2, target: 'origin/main', local: false, sign: 'core behind', warn: true, line: '2 commits behind origin/main' })
    expect(first.coreBase).toEqual({ base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: SOURCE, line: `main · 3 behind origin/main · pull in ${SOURCE}` })

    const before = sys.execs.length

    for (let n = 0; n < 50; n++) {
      sys.clock.now += 3000
      await row()
    }

    expect(sys.execs.length).toBe(before)
    expect(asked(sys)).toEqual([])
    expect(sys.files.get(syncPath(OFFICE))).toBe(text)
  })

  test('a sync that is ordered in the books reads `sync ordered` there too', async () => {
    const { sys, row } = await cored()
    const path = officePaths(OFFICE).hostFile
    const books = JSON.parse(sys.files.get(path) ?? '{}') as { seats: Record<string, Record<string, unknown>> }

    books.seats.payments = { ...books.seats.payments, coreSync: { state: 'ordered', how: 'mail', at: 1 } }
    await sys.write(path, JSON.stringify(books))
    expect((await row()).core).toMatchObject({ state: 'ordered', sign: 'sync ordered', warn: false, line: 'sync ordered' })
    expect(asked(sys)).toEqual([])
  })

  test('the member committed, or the target moved, since the office looked at the core: nothing is drawn of it until the office has looked again', async () => {
    const moved = await cored()

    moved.sys.files.set(`${SOURCE}/.git/${WORK}`, `${OTHER}\n`)
    expect((await moved.row()).core).toBeNull()
    expect((await moved.row()).coreBase).toBeNull()

    const fetched = await cored()

    fetched.sys.files.set(`${SOURCE}/.git/${TARGET}`, `${OTHER}\n`)
    expect((await fetched.row()).core).toBeNull()
    expect(asked(fetched.sys)).toEqual([])
  })

  test('the office has read the commits this session reads, and its look at the core is still the one for older commits: nothing is drawn of the core', async () => {
    const target = await cored({ core: { target: OTHER } })

    expect((await target.row()).core).toBeNull()
    expect((await target.row()).coreBase).toBeNull()

    const folder = await cored({ core: { folder: OTHER } })

    expect((await folder.row()).core).toBeNull()
    expect(asked(folder.sys)).toEqual([])
  })

  test('the marks in the books are other ones than the stored answers were asked for: nothing is drawn of the core', async () => {
    const { row } = await cored({ marks: { seen: [OTHER] } })

    expect((await row()).core).toBeNull()
  })

  test('the owner’s local base moved since the office asked how it lies to its target: the line `core` stays, the line `base` is not drawn; and without his folder on that branch there is no step', async () => {
    const pulled = await cored()

    pulled.sys.files.set(`${SOURCE}/.git/${BASE}`, `${THEIRS}\n`)
    expect((await pulled.row()).core).toMatchObject({ state: 'behind', line: '2 commits behind origin/main' })
    expect((await pulled.row()).coreBase).toBeNull()

    const elsewhere = await cored({ disk: { [`${SOURCE}/.git/HEAD`]: 'ref: refs/heads/feature/x\n' } })

    expect((await elsewhere.row()).coreBase).toEqual({ base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: '', line: 'main · 3 behind origin/main' })
    expect(asked(elsewhere.sys)).toEqual([])
  })
})

describe('a base’s row of the stored file', () => {
  test('is found by the repository’s folder however it is spelled (crew.json is the owner’s to edit by hand), and by the base’s exact name', () => {
    const file: SyncFile = { v: 1, fetch: true, bases: [{ source: 'C:/code/My Shop', base: 'main', follows: FOLLOWS, fetchedAt: 5 }], seats: {} }

    expect(baseRow(file, 'C:/code/My Shop', 'main')?.fetchedAt).toBe(5)
    expect(baseRow(file, 'C:\\code\\My Shop\\', 'main')?.fetchedAt).toBe(5)
    expect(baseRow(file, 'C:\\code\\My Shop', 'release/2.5')).toBeUndefined()
    expect(baseRow(file, 'C:\\code\\other', 'main')).toBeUndefined()
    expect(storedFacts(file, { seat: 'payments', folder: 'C:\\crew\\shop\\members\\payments\\repo', source: 'C:\\code\\My Shop', base: 'main' })).toEqual({ base: 'main', follows: FOLLOWS, shallow: false, crewAt: 5 })
    expect(storedFacts(file, { seat: 'payments', folder: 'C:\\crew\\shop\\members\\payments\\repo', source: 'C:\\code\\My Shop', base: 'develop' })).toEqual({ base: 'develop', shallow: false })
  })
})
