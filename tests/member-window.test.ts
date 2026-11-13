import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew, setLimit } from '../src/core/config'
import { changesFiles } from '../src/core/guard'
import { MANAGER } from '../src/core/types'
import type { CrewFile, Envelope, HostFile, SeatRow, SeatStats, WindowLine } from '../src/core/types'
import { OFFICE_CLOSED, waitingLine, windowText, windowView } from '../src/core/view'
import { beatKey, officeUse, statusCount, unbookedUsd } from '../src/core/window'
import { loadCrew, newHost, officePaths, saveCrew, saveHost } from '../src/io/office'
import { readWindow } from '../src/io/window'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// A member's own window, the session's side (design E20, E21): what a member's session does when the boss opened it
// in a terminal himself. The pure rules first, then the member's side on a machine in memory. The wiring that calls
// them is tested in tests/register.test.tsx; the office's side in tests/office-window.test.ts.

const OFFICE = '/Users/b/crew/shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
const HOME = '/Users/b'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const SID_NEXT = '33333333-3333-4333-8333-333333333333'
const PATHS = officePaths(OFFICE)

function crewOf(): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [PLUGIN_ROOT, HOME], sessionId, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  return crew
}

const tell = (id: string, to: string): Envelope => ({ id, n: Number(/\d+$/.exec(id)?.[0] ?? 0), ts: NOON - 60_000, from: MANAGER, to, kind: 'tell', text: `tell ${id}` })

const line = (n: number, more: Partial<WindowLine> = {}): WindowLine => ({ n, ts: NOON, sessionId: SID_ORDERS, usd: 0.1, total: 1, in: 10, out: 5, model: 'claude-haiku-5', context: 1000, window: 200_000, changed: false, text: 'ok', branch: '', commit: '', files: null, ...more })

// ---------------------------------------------------------------------------------------------------------------
// Pure
// ---------------------------------------------------------------------------------------------------------------

describe('who the office is using, by its books (E21: `host.inflight` and `host.compacting`, no process list)', () => {
  test('a seat with a batch in flight is run; a seat a compaction runs for is used too', () => {
    expect(officeUse({ ...newHost(), inflight: { orders: ['m1'] } })).toEqual({ running: ['orders'], compacting: [] })
    expect(officeUse({ ...newHost(), compacting: ['payments'] })).toEqual({ running: [], compacting: ['payments'] })
    expect(officeUse({ ...newHost(), inflight: { orders: [] }, compacting: ['payments'] })).toEqual({ running: ['orders'], compacting: ['payments'] })
  })

  test('no books name nobody', () => {
    expect(officeUse(undefined)).toEqual({ running: [], compacting: [] })
    expect(officeUse(newHost())).toEqual({ running: [], compacting: [] })
  })
})

describe('what a turn did (E21 `changed`): told from its tool calls', () => {
  test('Edit, Write and NotebookEdit change files; reading tools do not', () => {
    for (const tool of ['Edit', 'Write', 'NotebookEdit']) expect(changesFiles(tool, { file_path: '/code/orders/a.go' })).toBe(true)
    for (const tool of ['Read', 'Glob', 'Grep', 'mcp__crew__send', 'WebFetch']) expect(changesFiles(tool, { file_path: '/code/orders/a.go' })).toBe(false)
  })

  test('a shell command changes files unless every verb of it is one the guard lists as reading', () => {
    for (const command of ['ls -la', 'cat go.mod | grep module', 'cd src && head -3 a.go', 'find . -name "*.go"', 'wc -l a.go; stat a.go', 'ls 2>/dev/null']) {
      expect([command, changesFiles('Bash', { command })]).toEqual([command, false])
    }

    for (const command of ['rm a.go', 'git commit -am x', 'npm test', 'cat a.go > b.go', 'ls && touch x', 'find . -delete', 'sed -i s/a/b/ a.go', 'cat $(rm a.go)', 'echo hi >> notes.txt']) {
      expect([command, changesFiles('Bash', { command })]).toEqual([command, true])
    }

    expect(changesFiles('PowerShell', { command: 'Get-Content a.go' })).toBe(false)
    expect(changesFiles('PowerShell', { command: 'Remove-Item a.go' })).toBe(true)
  })

  test('a command that is no text is no change', () => {
    expect(changesFiles('Bash', {})).toBe(false)
  })
})

describe('git’s count for a line (E21 `files`: the count of `git status --porcelain`)', () => {
  test('every entry counts, what git does not track too; the second name of a rename is no entry', () => {
    expect(statusCount('')).toBe(0)
    expect(statusCount(' M src/a.go\0?? notes.txt\0')).toBe(2)
    expect(statusCount('R  new.go\0old.go\0A  b.go\0')).toBe(2)
  })
})

describe('what a window has spent that the books do not hold yet (E9: the session’s own lines above the cursor)', () => {
  test('the lines above the cursor, added up', () => {
    expect(unbookedUsd([line(5, { usd: 0.5 }), line(6, { usd: 0.25 }), line(7, { usd: 0.125 })], 5)).toBe(0.375)
    expect(unbookedUsd([line(5)], 5)).toBe(0)
    expect(unbookedUsd([], 0)).toBe(0)
  })
})

describe('the team as a member’s own window shows it (E21: built from crew.json, host.json and the beats)', () => {
  const base = (change: (host: HostFile) => void = () => {}) => {
    const host = newHost()

    change(host)

    return { now: NOON, crew: crewOf(), host, running: [] as string[], compacting: [] as string[], open: ['orders'], closed: false }
  }
  const row = (rows: SeatRow[], name: string): SeatRow => rows.find(one => one.name === name) as SeatRow

  test('the manager’s row first, then the members; the window’s own seat reads `elsewhere · window open`', () => {
    const view = windowView(base(), OFFICE)

    expect(view.product).toBe('shop')
    expect(view.halted).toBe('')
    expect(view.rows.map(one => `${one.name} ${one.phase} ${one.note}`.trim())).toEqual(['manager idle', 'orders elsewhere window open', 'payments idle'])
  })

  test('who runs is what the books say the office started, with no activity note; a compaction is named', () => {
    const view = windowView({ ...base(), running: ['payments'] }, OFFICE)

    expect(row(view.rows, 'payments')).toMatchObject({ phase: 'working', note: '' })
    expect(row(windowView({ ...base(), compacting: ['payments'] }, OFFICE).rows, 'payments')).toMatchObject({ phase: 'working', note: 'compacting' })
    // A seat the books name and the team does not have is no row.
    expect(windowView({ ...base(), running: ['ghost'] }, OFFICE).rows.map(one => one.name)).toEqual(['manager', 'orders', 'payments'])
  })

  test('mail that waits for the seat is its note, and the status line says how to get it', () => {
    const input = base(host => {
      host.pending = { orders: [tell('m1', 'orders'), tell('m2', 'orders')], payments: [tell('m3', 'payments')] }
    })

    expect(row(windowView(input, OFFICE).rows, 'orders')).toMatchObject({ phase: 'elsewhere', note: '2 waiting' })
    expect(waitingLine(input.host, 'orders')).toBe('2 waiting · close to deliver')
    expect(waitingLine(input.host, 'payments')).toBe('1 waiting · close to deliver')
    expect(waitingLine(newHost(), 'orders')).toBeUndefined()
  })

  test('office closed: the view says so and nothing is drawn as working', () => {
    const view = windowView({ ...base(), running: ['payments'], compacting: ['orders'], closed: true }, OFFICE)

    expect(view.halted).toBe(OFFICE_CLOSED)
    expect(OFFICE_CLOSED).toBe('office closed')
    expect(view.rows.map(one => one.phase)).not.toContain('working')
  })

  test('its own row takes the context from the session’s live reading; a colleague’s comes from the books', () => {
    const input = base(host => {
      host.seats = { orders: { contextTokens: 10_000, contextWindow: 200_000 } as SeatStats }
    })
    const view = windowView({ ...input, own: { seat: 'orders', tokens: 50_000, window: 200_000 } }, OFFICE)

    expect(row(view.rows, 'orders')).toMatchObject({ contextTokens: 50_000, contextPercent: 25 })
    // No live figure yet (a session that has made no request): the books' own stay.
    expect(row(windowView({ ...input, own: { seat: 'orders', tokens: 0, window: 200_000 } }, OFFICE).rows, 'orders').contextTokens).toBe(10_000)
  })

  test('as text (`/crew status`): the same rows, with `office closed` as the first line when it is', () => {
    const open = windowView(base(), OFFICE)
    const closed = windowView({ ...base(), closed: true }, OFFICE)

    expect(windowText(open).split('\n').map(one => one.split(' ')[0])).toEqual(['manager', 'orders', 'payments'])
    expect(windowText(closed).split('\n')[0]).toBe('office closed')
    expect(windowText(closed).split('\n').slice(1)).toEqual(windowText(open).split('\n'))
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The member's side, on a machine in memory
// ---------------------------------------------------------------------------------------------------------------

async function officeOf(change: (host: HostFile) => void = () => {}, crew: CrewFile = crewOf()): Promise<{ sys: FakeSys; crew: CrewFile; host: HostFile }> {
  const sys = fakeSys({ home: HOME, files: { '/code/orders/go.mod': 'module orders\n', '/code/payments/go.mod': 'module payments\n' } })
  const host = newHost()

  change(host)
  await saveCrew(sys, OFFICE, crew)
  await saveHost(sys, OFFICE, host)

  return { sys, crew, host }
}

async function windowOf(sys: FakeSys, seat = 'orders'): Promise<MemberSide> {
  const side = createMember({ sys, office: OFFICE, seat, cwd: `/code/${seat}`, pluginRoot: PLUGIN_ROOT, sessionId: seat === 'orders' ? SID_ORDERS : SID_PAYMENTS, hosted: false, offsetMin: () => 0 })

  if (!(await side.start())) throw new Error(`${seat} did not start`)

  return side
}

/** The office of this folder is alive: its beat in the store is `age` ms old. */
function officeBeat(sys: FakeSys, age = 0): void {
  sys.store.set(`office:${OFFICE}`, { nonce: 'n1', beat: sys.clock.now - age })
}

const TURN = { usd: 0.25, total: 1.5, in: 9000, out: 40, model: 'claude-haiku-5', context: 12_000, window: 200_000, changed: false, text: 'Done.' }

describe('one writer per session (E21): is the office using this seat', () => {
  test('true while the books hold a run or a compaction of the seat and the office is alive; no process is started', async () => {
    const { sys, host } = await officeOf()
    const side = await windowOf(sys)
    let ran = 0

    sys.onExec(() => {
      ran += 1

      return { code: 0, stdout: '', stderr: '' }
    })
    officeBeat(sys)
    expect(await side.busyElsewhere()).toBe(false)

    await saveHost(sys, OFFICE, { ...host, inflight: { orders: ['m1'] } })
    expect(await side.busyElsewhere()).toBe(true)

    await saveHost(sys, OFFICE, { ...host, inflight: { payments: ['m1'] } })
    expect(await side.busyElsewhere()).toBe(false)

    await saveHost(sys, OFFICE, { ...host, compacting: ['orders'] })
    expect(await side.busyElsewhere()).toBe(true)
    expect(ran).toBe(0)
  })

  test('an office that is closed runs nobody: what its books still name is a run that was cut off', async () => {
    const { sys } = await officeOf(host => {
      host.inflight = { orders: ['m1'] }
    })
    const side = await windowOf(sys)

    expect(await side.busyElsewhere()).toBe(false)
    officeBeat(sys, 60_000)
    expect(await side.busyElsewhere()).toBe(false)
    officeBeat(sys, 20_000)
    expect(await side.busyElsewhere()).toBe(true)
  })

  test('a run the office started never asks', async () => {
    const { sys } = await officeOf(host => {
      host.inflight = { orders: ['m1'] }
    })
    const side = createMember({ sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_ORDERS, hosted: true })

    officeBeat(sys)
    expect(await side.start()).toBe(true)
    expect(await side.busyElsewhere()).toBe(false)
  })
})

describe('the beat (E20): store key `window:<office>:<seat>` → `{ sessionId, at, open }`', () => {
  test('written with the session’s conversation and the time; `open: false` when it leaves', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true })

    sys.clock.now = NOON + 30_000
    await side.beat(false)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_ORDERS, at: NOON + 30_000, open: false })
  })

  test('a `/clear` typed there: the seat is kept under the new conversation, and the beat carries its id', async () => {
    const { sys, crew } = await officeOf()
    const side = await windowOf(sys)

    side.adopt(SID_NEXT)
    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toMatchObject({ sessionId: SID_NEXT, open: true })
    // Until the office follows, crew.json names the conversation before: the guard still knows its seat.
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()

    // The office has followed: crew.json names the new conversation.
    await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => (one.name === 'orders' ? { ...one, sessionId: SID_NEXT } : one)) })
    sys.clock.now = NOON + 60_000
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
    expect(await side.guard('Read', { file_path: '/code/payments/go.mod' })).toContain('belongs to payments')

    // A conversation this session never held is not its seat's.
    await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => (one.name === 'orders' ? { ...one, sessionId: SID_PAYMENTS } : one)) })
    sys.clock.now = NOON + 120_000
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not read the team file; nothing was run.')
  })
})

describe('the beat of a seat that is no longer this session’s', () => {
  test('the member was let go, or its seat was given another conversation: the beat says closed, so the office does not take this window for the seat’s', async () => {
    const { sys, crew } = await officeOf()
    const side = await windowOf(sys)

    await side.beat(true)
    await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => (one.name === 'orders' ? { ...one, sessionId: SID_NEXT } : one)) })
    sys.clock.now = NOON + 30_000
    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_ORDERS, at: NOON + 30_000, open: false })
  })

  test('a team file that cannot be read for a moment writes no beat: the last one stands for 90 s', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    await side.beat(true)
    sys.onRead((path, stored) => (path === PATHS.crew || path === PATHS.crewBak ? '{ half' : stored))
    sys.clock.now = NOON + 30_000
    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true })
  })
})

describe('the beat at the edges: a window that closes, and a seat that two conversations claim', () => {
  test('the beat that says closed is the last word: one that was on its way when the session left does not open the window again', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    // The 30 s tick has begun (it reads the team file first) when the session ends.
    await Promise.all([side.beat(true), side.beat(false)])
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toMatchObject({ sessionId: SID_ORDERS, open: false })

    // And nothing this side writes later opens it again.
    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toMatchObject({ open: false })
  })

  test('a session whose seat was given another conversation leaves that conversation’s beat alone, at its tick and when it leaves', async () => {
    const { sys, crew } = await officeOf()
    const old = await windowOf(sys)

    await old.beat(true)
    // The office gave the seat another conversation, and the boss opened that one's window.
    await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => (one.name === 'orders' ? { ...one, sessionId: SID_NEXT } : one)) })

    const next = createMember({ sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_NEXT, hosted: false, offsetMin: () => 0 })

    expect(await next.start()).toBe(true)
    sys.clock.now = NOON + 10_000
    await next.beat(true)

    sys.clock.now = NOON + 30_000
    await old.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_NEXT, at: NOON + 10_000, open: true })
    await old.beat(false)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_NEXT, at: NOON + 10_000, open: true })
  })
})

describe('the line of a turn (E21): `<office>/.crew/window/<seat>.jsonl`, written by the window alone', () => {
  const git = (answers: { branch?: string; commit?: string; status?: string; fail?: boolean }) => (argv: string[]) => {
    if (argv[0] !== 'git' || answers.fail === true) return { code: 128, stdout: '', stderr: 'fatal: not a git repository' }
    if (argv.includes('status')) return { code: 0, stdout: answers.status ?? '', stderr: '' }
    if (argv.includes('symbolic-ref')) return { code: 0, stdout: `${answers.branch ?? 'main'}\n`, stderr: '' }
    if (argv.includes('rev-parse')) return { code: 0, stdout: `${answers.commit ?? '1a2b3c4'}\n`, stderr: '' }

    return { code: 129, stdout: '', stderr: '' }
  }

  test('a turn that changed nothing: the figures and the start of the answer, and git is not asked', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)
    let asked = 0

    sys.onExec(() => {
      asked += 1

      return { code: 0, stdout: '', stderr: '' }
    })
    await side.turn({ ...TURN, text: `${'x'.repeat(700)}` })

    const [written] = (await readWindow(sys, OFFICE, 'orders')) ?? []

    expect(written).toMatchObject({ n: NOON, ts: NOON, sessionId: SID_ORDERS, usd: 0.25, total: 1.5, in: 9000, out: 40, model: 'claude-haiku-5', context: 12_000, window: 200_000, changed: false, branch: '', commit: '', files: null })
    // The first 600 chars, cut as an attachment is cut (`answerHead`).
    expect(written?.text).toHaveLength(600)
    expect(written?.text).toEndWith('x …')
    expect(asked).toBe(0)
  })

  test('a turn that changed something carries git’s words: the branch, the short commit, the count of `git status --porcelain`', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)
    const ran: string[][] = []

    sys.onExec((argv, opts) => {
      ran.push([...argv, `cwd=${opts?.cwd ?? ''}`])

      return git({ branch: 'crew/orders/direct', commit: '1a2b3c4', status: ' M a.go\0?? b.go\0' })(argv)
    })
    await side.turn({ ...TURN, changed: true })

    expect(((await readWindow(sys, OFFICE, 'orders')) ?? [])[0]).toMatchObject({ changed: true, branch: 'crew/orders/direct', commit: '1a2b3c4', files: 2 })
    // Asked in the folder the member's runs start in.
    expect(ran.every(argv => argv.includes('/code/orders'))).toBe(true)
  })

  test('git fails: the words are left out, the line is written all the same', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    sys.onExec(git({ fail: true }))
    await side.turn({ ...TURN, changed: true })
    expect(((await readWindow(sys, OFFICE, 'orders')) ?? [])[0]).toMatchObject({ changed: true, usd: 0.25, branch: '', commit: '', files: null })
  })

  test('`n` only grows, each rewrite drops what the office has booked (`host.windows[seat]`), and the line names the conversation of the moment', async () => {
    const { sys, host } = await officeOf()
    const side = await windowOf(sys)

    await side.turn(TURN)
    await side.turn(TURN)

    const [first, second] = (await readWindow(sys, OFFICE, 'orders')) ?? []

    expect(second?.n).toBe((first?.n ?? 0) + 1)

    await saveHost(sys, OFFICE, { ...host, windows: { orders: first?.n ?? 0 } })
    side.adopt(SID_NEXT)
    await side.turn(TURN)

    const kept = (await readWindow(sys, OFFICE, 'orders')) ?? []

    expect(kept.map(one => one.n)).toEqual([(first?.n ?? 0) + 1, (first?.n ?? 0) + 2])
    expect(kept.map(one => one.sessionId)).toEqual([SID_ORDERS, SID_NEXT])
  })

  test('a file that is there and cannot be read is not written over, and that is no error of the turn', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    await side.turn(TURN)

    const before = sys.files.get(PATHS.windowFile('orders'))

    sys.onRead((path, stored) => (path === PATHS.windowFile('orders') ? undefined : stored))
    await side.turn(TURN)
    expect(sys.files.get(PATHS.windowFile('orders'))).toBe(before)
  })
})

describe('the limit in a window (E9): what is left = the limit, less the month in the books, less its own lines the office has not booked', () => {
  test('lines above the cursor come off; booked ones are in the month’s total already', async () => {
    const limited = setLimit(crewOf(), 'orders', '5')

    if ('error' in limited) throw new Error(limited.error)

    const { sys, host } = await officeOf(books => {
      books.spend = { month: '2026-11', seats: { orders: 1 } }
    }, limited.crew)
    const side = await windowOf(sys)

    expect(await side.left()).toBe(4)

    await side.turn({ ...TURN, usd: 0.5 })
    await side.turn({ ...TURN, usd: 0.25 })
    expect(await side.left()).toBe(3.25)

    // The office booked the first: its cost is in the month now, and only the second is the window's own.
    const [first] = (await readWindow(sys, OFFICE, 'orders')) ?? []

    await saveHost(sys, OFFICE, { ...host, spend: { month: '2026-11', seats: { orders: 1.5 } }, windows: { orders: first?.n ?? 0 } })
    expect(await side.left()).toBe(3.25)
  })

  test('the month turned with the office closed: lines of the month before are that month’s spend, not this one’s', async () => {
    const limited = setLimit(crewOf(), 'orders', '5')

    if ('error' in limited) throw new Error(limited.error)

    // The books are October's still (no office has turned them over), and so is the first line.
    const { sys } = await officeOf(books => {
      books.spend = { month: '2026-10', seats: { orders: 4 } }
    }, limited.crew)

    await sys.write(PATHS.windowFile('orders'), `${JSON.stringify(line(Date.UTC(2026, 9, 31, 22, 0, 0), { ts: Date.UTC(2026, 9, 31, 22, 0, 0), usd: 3 }))}\n${JSON.stringify(line(NOON, { usd: 0.5 }))}\n`)

    const side = await windowOf(sys)

    expect(await side.left()).toBe(4.5)
  })

  test('a run the office started reads no window file', async () => {
    const limited = setLimit(crewOf(), 'orders', '5')

    if ('error' in limited) throw new Error(limited.error)

    const { sys } = await officeOf(() => {}, limited.crew)

    await sys.write(PATHS.windowFile('orders'), `${JSON.stringify(line(NOON, { usd: 2 }))}\n`)

    const side = createMember({ sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_ORDERS, hosted: true, offsetMin: () => 0 })

    expect(await side.left()).toBe(5)
  })
})

describe('the view a window reads from disk (E21)', () => {
  test('crew.json, host.json and the beats: a colleague’s open window, a run, mail that waits, the office’s own beat', async () => {
    const { sys } = await officeOf(host => {
      host.inflight = { payments: ['m9'] }
      host.pending = { orders: [tell('m1', 'orders')] }
    })
    const side = await windowOf(sys)

    officeBeat(sys)

    const seen = await side.view({ tokens: 50_000, window: 200_000 })

    expect(seen?.view.halted).toBe('')
    expect(seen?.view.rows.map(one => `${one.name} ${one.phase} ${one.note}`.trim())).toEqual(['manager idle', 'orders elsewhere 1 waiting', 'payments working'])
    expect(seen?.view.rows[1]?.contextTokens).toBe(50_000)
    expect(seen?.waiting).toBe('1 waiting · close to deliver')
  })

  test('host.json is read once per look: the run and the compaction come from the same books as everything else', async () => {
    const { sys } = await officeOf(host => {
      host.inflight = { payments: ['m9'] }
      host.compacting = ['payments']
    })
    const side = await windowOf(sys)
    const read: string[] = []

    officeBeat(sys)
    sys.onRead((path, stored) => {
      read.push(path)

      return stored
    })

    const seen = await side.view()

    expect(seen?.view.rows[2]).toMatchObject({ name: 'payments', phase: 'working', note: 'compacting' })
    expect(read.filter(path => path === PATHS.hostFile || path === PATHS.hostBak)).toEqual([PATHS.hostFile])
  })

  test('a colleague whose own window is open reads `elsewhere`, by its beat; a beat that went stale is no window', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    officeBeat(sys)
    sys.store.set(beatKey(OFFICE, 'payments'), { sessionId: SID_PAYMENTS, at: NOON, open: true })
    expect((await side.view())?.view.rows[2]).toMatchObject({ phase: 'elsewhere', note: 'window open' })
    sys.store.set(beatKey(OFFICE, 'payments'), { sessionId: SID_PAYMENTS, at: NOON - 120_000, open: true })
    expect((await side.view())?.view.rows[2]).toMatchObject({ phase: 'idle' })
  })

  test('the office’s beat is older than 45 s, or there is none: `office closed`, and nobody works', async () => {
    const { sys } = await officeOf(host => {
      host.inflight = { payments: ['m9'] }
    })
    const side = await windowOf(sys)

    expect((await side.view())?.view.halted).toBe('office closed')
    officeBeat(sys, 46_000)
    expect((await side.view())?.view.halted).toBe('office closed')
    expect((await side.view())?.view.rows.map(one => one.phase)).toEqual(['idle', 'elsewhere', 'idle'])
    officeBeat(sys, 44_000)
    expect((await side.view())?.view.halted).toBe('')
  })

  test('a team file that cannot be read gives no view, and never an error', async () => {
    const { sys, crew } = await officeOf()
    const side = await windowOf(sys)

    await sys.write(PATHS.crew, '{ not json')
    await sys.write(PATHS.crewBak, '{ not json')
    expect(await side.view()).toBeUndefined()
    await saveCrew(sys, OFFICE, crew)
    expect((await loadCrew(sys, OFFICE)).state).toBe('ok')
    expect(await side.view()).not.toBeUndefined()
  })
})
