import { describe, expect, test } from 'claude-code/testing'

import { addMember, changeRights, newCrew, setLimit } from '../src/core/config'
import { changesFiles } from '../src/core/guard'
import { waitsText } from '../src/core/frames'
import { HARNESS_BACK, HARNESS_UNKNOWN, harnessDigest, harnessText, instructionsFor } from '../src/core/harness'
import type { Harness, Instruction } from '../src/core/harness'
import { SHUT, kitFile } from '../src/core/kit'
import type { KitFile } from '../src/core/kit'
import { RIGHTS_BACK, itemOf, startRights } from '../src/core/permissions'
import { refusedLines } from '../src/core/refused'
import type { RefusedLine } from '../src/core/refused'
import { MANAGER } from '../src/core/types'
import type { CrewFile, Envelope, HostFile, SeatRow, SeatStats, WindowLine } from '../src/core/types'
import { OFFICE_CLOSED, waitingLine, windowText, windowView } from '../src/core/view'
import { beatKey, officeUse, statusCount, toldInWindow, unbookedUsd } from '../src/core/window'
import { loadCrew, loadHost, newHost, officePaths, saveCrew, saveHarness, saveHost } from '../src/io/office'
import { readWindow } from '../src/io/window'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit } from './helpers/fakegit'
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

    expect(row(windowView(input, OFFICE).rows, 'orders')).toMatchObject({ phase: 'elsewhere', note: 'window open · 2 waiting' })
    expect(waitingLine(input.host, 'orders')).toBe('2 waiting · close to deliver')
    expect(waitingLine(input.host, 'payments')).toBe('1 waiting · close to deliver')
    expect(waitingLine(newHost(), 'orders')).toBeUndefined()
  })

  test('what waits, by its head: beside a prompt of the boss’s in the window, for its model', () => {
    const report: Envelope = { ...tell('pa1', 'orders'), kind: 'report', from: 'payments', work: 'W-1', status: 'done' }

    expect(waitsText([tell('m1', 'orders')], false)).toBe('[crew] 1 message waits for you in the office and comes when this window is closed: #m1 tell from manager.')
    // A submanager may open the copy of a report.
    expect(waitsText([report, tell('m1', 'orders')], true)).toBe('[crew] 2 messages wait for you in the office and come when this window is closed: #pa1 report from payments · W-1 · done · work/W-1/reports/payments-pa1.md; #m1 tell from manager.')
    expect(waitsText([report], false)).toEndWith(': #pa1 report from payments · W-1 · done.')
    expect(waitsText(Array.from({ length: 12 }, (_, at) => tell(`m${at + 1}`, 'orders')), false)).toEndWith('; #m10 tell from manager; and 2 more.')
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

  test('its own row is warm from the window’s own last turn, not from the books (G2): the books may be an hour old, or of no office at all', () => {
    // The books: the office's last run of the seat ended two hours ago, on other settings than it has now.
    const input = base(host => {
      host.seats = { orders: { contextTokens: 10_000, contextWindow: 200_000, lastRequestAt: NOON - 120 * 60_000, model: 'claude-sonnet-5', cacheShort: false, launchKey: 'other|settings' } as SeatStats }
    })
    const own = { seat: 'orders', tokens: 50_000, window: 200_000 }

    // No turn of its own yet: the books speak, and by them the seat is cold.
    expect(row(windowView({ ...input, own }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'cold', warmMin: null })
    expect(row(windowView({ ...input, own: { ...own, turnAt: 0 } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'cold', warmMin: null })
    // A turn of the window ended 7 minutes ago: warm, with that age, whatever key the books hold.
    expect(row(windowView({ ...input, own: { ...own, turnAt: NOON - 7 * 60_000 - 20_000 } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'warm', warmMin: 7, nextUsd: null, contextTokens: 50_000 })
    // A turn of it is in progress: warm, and no age.
    expect(row(windowView({ ...input, own: { ...own, busy: true } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'warm', warmMin: null })
    // A seat with no books at all (the office never booked it) is warm from its own turn too.
    expect(row(windowView({ ...base(), own: { ...own, turnAt: NOON - 60_000 } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'warm', warmMin: 1 })
    // A colleague's row is the books' own.
    expect(row(windowView({ ...input, own: { ...own, busy: true } }, OFFICE).rows, 'payments')).toMatchObject({ warmth: '', warmMin: null })
  })

  test('its own row goes cold 55 minutes after the window’s own last turn, and is then priced by the model that answered that turn and by the live size', () => {
    const input = base(host => {
      host.seats = { orders: { contextTokens: 10_000, contextWindow: 200_000, lastRequestAt: NOON - 300 * 60_000, model: 'claude-sonnet-5', cacheShort: false, launchKey: '' } as SeatStats }
    })
    const own = { seat: 'orders', tokens: 50_000, window: 200_000, turnAt: NOON - 56 * 60_000, model: 'claude-fable-5-2' }
    const cold = row(windowView({ ...input, own }, OFFICE).rows, 'orders')

    // 50,000 tokens at 16 dollars a million.
    expect(cold).toMatchObject({ warmth: 'cold', warmMin: null })
    expect(Math.round((cold.nextUsd ?? 0) * 100)).toBe(80)
    // The turn named no model: the one the books hold is asked, and `sonnet` has no price.
    expect(row(windowView({ ...input, own: { ...own, model: '' } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'cold', nextUsd: null })
  })

  test('a turn the office has booked is in the books: the row is the books’ then, held against the seat’s settings', () => {
    const turnAt = NOON - 5 * 60_000
    const input = base(host => {
      host.seats = { orders: { contextTokens: 10_000, contextWindow: 200_000, lastRequestAt: turnAt, model: 'claude-sonnet-5', cacheShort: false, launchKey: 'other|settings' } as SeatStats }
    })

    expect(row(windowView({ ...input, own: { seat: 'orders', tokens: 50_000, window: 200_000, turnAt } }, OFFICE).rows, 'orders')).toMatchObject({ warmth: 'cold', contextTokens: 50_000 })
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

async function windowOf(sys: FakeSys, seat = 'orders', kit?: KitFile): Promise<MemberSide> {
  const side = createMember({ sys, office: OFFICE, seat, cwd: `/code/${seat}`, pluginRoot: PLUGIN_ROOT, sessionId: seat === 'orders' ? SID_ORDERS : SID_PAYMENTS, hosted: false, offsetMin: () => 0, ...(kit === undefined ? {} : { kit }) })

  if (!(await side.start())) throw new Error(`${seat} did not start`)

  return side
}

/** The office of this folder is alive: its beat in the registry is `age` ms old. */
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
    expect(seen?.view.rows.map(one => `${one.name} ${one.phase} ${one.note}`.trim())).toEqual(['manager idle', 'orders elsewhere window open · 1 waiting', 'payments working'])
    expect(seen?.view.rows[1]?.contextTokens).toBe(50_000)
    expect(seen?.waiting).toBe('1 waiting · close to deliver')
  })

  test('the window’s own row is warm from the last turn `turn` was told of, and while one is in progress; a conversation that a `/clear` started has had none', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)
    const mine = async (own: { tokens: number; window: number; busy?: boolean }): Promise<Pick<SeatRow, 'warmth' | 'warmMin'>> => {
      const found = (await side.view(own))?.view.rows[1]

      return { warmth: found?.warmth ?? '', warmMin: found?.warmMin ?? null }
    }
    const size = { tokens: 50_000, window: 200_000 }

    officeBeat(sys)
    // Nothing happened here yet, and the books hold nothing of the seat.
    expect(await mine(size)).toEqual({ warmth: '', warmMin: null })
    expect(await mine({ ...size, busy: true })).toEqual({ warmth: 'warm', warmMin: null })

    await side.turn(TURN)
    sys.clock.now = NOON + 9 * 60_000
    expect(await mine(size)).toEqual({ warmth: 'warm', warmMin: 9 })
    // No reading of the context (the engine could not be asked): the turn still counts.
    expect(await mine({ tokens: 0, window: 0 })).toEqual({ warmth: 'warm', warmMin: 9 })
    sys.clock.now = NOON + 55 * 60_000
    expect(await mine(size)).toEqual({ warmth: 'cold', warmMin: null })

    // A line that cannot be written is a turn all the same.
    sys.onRead((path, stored) => {
      if (path === PATHS.windowFile('orders')) throw new Error('EIO')

      return stored
    })
    await side.turn(TURN)
    sys.onRead((_, stored) => stored)
    expect(await mine(size)).toEqual({ warmth: 'warm', warmMin: 0 })

    side.adopt(SID_NEXT)
    expect(await mine(size)).toEqual({ warmth: '', warmMin: null })
    // The same conversation named again changes nothing.
    await side.turn(TURN)
    side.adopt(SID_NEXT)
    expect(await mine(size)).toEqual({ warmth: 'warm', warmMin: 0 })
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

// ---------------------------------------------------------------------------------------------------------------
// The branch each seat stands on now, read by the window itself (G11)
// ---------------------------------------------------------------------------------------------------------------

describe('the branch each seat’s folder stands on now, in the view a window builds itself (G11)', () => {
  const HEAD_ORDERS = '/code/orders/.git/HEAD'
  const HEAD_PAYMENTS = '/code/payments/.git/HEAD'
  const row = (rows: SeatRow[] | undefined, name: string): SeatRow => (rows ?? []).find(one => one.name === name) as SeatRow
  const dirAsks = (sys: FakeSys): string[] => sys.execs.filter(one => one.argv.includes('--absolute-git-dir')).map(one => one.argv[2] ?? '')

  /** The team's folders are repositories, each on a branch; git is played from its recorded answers. */
  async function repos(crew: CrewFile = crewOf()): Promise<{ sys: FakeSys; git: FakeGit }> {
    const { sys } = await officeOf(() => {}, crew)
    const git = fakeGit(sys)

    for (const name of ['orders', 'payments']) git.repo(`/code/${name}`)

    sys.files.set(HEAD_ORDERS, 'ref: refs/heads/crew/orders/W-3\n')
    sys.files.set(HEAD_PAYMENTS, 'ref: refs/heads/main\n')
    sys.onExec(argv => git.exec(argv) ?? { code: -1, stdout: '', stderr: '' })

    return { sys, git }
  }

  test('pure: the rows take the branches the session read; a seat it names none for, and a view without any, hold null', () => {
    const input = { now: NOON, crew: crewOf(), host: newHost(), running: [] as string[], compacting: [] as string[], open: ['orders'], closed: false }
    const view = windowView({ ...input, heads: { orders: { branch: 'crew/orders/W-3', commit: '' }, manager: { branch: '', commit: '1a2b3c4' } } }, OFFICE)

    expect(view.rows.map(one => one.head)).toEqual([{ branch: '', commit: '1a2b3c4' }, { branch: 'crew/orders/W-3', commit: '' }, null])
    expect(windowView(input, OFFICE).rows.map(one => one.head)).toEqual([null, null, null])
    // With the office closed, too: where a folder stands is no office's to know.
    expect(windowView({ ...input, closed: true, heads: { payments: { branch: 'main', commit: '' } } }, OFFICE).rows.map(one => one.head)).toEqual([null, null, { branch: 'main', commit: '' }])
  })

  test('its own row and its colleague’s hold the branch of their folders; the manager’s holds none for an office outside every repository', async () => {
    const { sys } = await repos()
    const side = await windowOf(sys)
    const seen = await side.view()

    expect(row(seen?.view.rows, 'orders').head).toEqual({ branch: 'crew/orders/W-3', commit: '' })
    expect(row(seen?.view.rows, 'payments').head).toEqual({ branch: 'main', commit: '' })
    expect(row(seen?.view.rows, MANAGER).head).toBeNull()
    // No office is there (its beat is missing): the window read all of it itself.
    expect(seen?.view.halted).toBe(OFFICE_CLOSED)
    expect(dirAsks(sys)).toEqual([OFFICE, '/code/orders', '/code/payments'])
  })

  test('a custom member has no repository: it is not asked about, and its row holds none', async () => {
    const made = addMember(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog`, job: 'Sort the tickets.', office: OFFICE, protect: [PLUGIN_ROOT], sessionId: SID_NEXT, now: NOON })

    if ('error' in made) throw new Error(made.error)

    const { sys } = await repos(made.crew)
    const side = await windowOf(sys)

    expect(row((await side.view())?.view.rows, 'backlog').head).toBeNull()
    expect(dirAsks(sys)).toEqual([OFFICE, '/code/orders', '/code/payments'])
  })

  test('the cost: a look every 3 s starts no process after the first, and reads one HEAD file for each seat that has one', async () => {
    const { sys } = await repos()
    const side = await windowOf(sys)

    await side.view()

    const started = sys.execs.length
    const reads: string[] = []

    sys.onRead((path, stored) => {
      if (path.endsWith('HEAD')) reads.push(path)

      return stored
    })

    for (let n = 0; n < 15; n++) {
      sys.clock.now += 3000
      await side.view({ tokens: 50_000, window: 200_000 })
    }

    expect(sys.execs.slice(started)).toEqual([])
    expect(sys.spawned).toEqual([])
    expect(reads).toEqual(Array.from({ length: 15 }, () => [HEAD_ORDERS, HEAD_PAYMENTS]).flat())
  })

  test('the cost over time: ten minutes of looks ask git about the office folder, which is in no repository, once a minute at most', async () => {
    const { sys } = await repos()
    const side = await windowOf(sys)

    for (let n = 0; n < 200; n++) {
      await side.view()
      sys.clock.now += 3000
    }

    expect(dirAsks(sys).filter(folder => folder !== OFFICE)).toEqual(['/code/orders', '/code/payments'])
    expect(dirAsks(sys).filter(folder => folder === OFFICE).length).toBeLessThanOrEqual(11)
  })

  test('a branch that changed between two looks is in the next view, and nothing else of the view differs: the wiring pushes a view that is not the one it drew', async () => {
    const { sys } = await repos()
    const side = await windowOf(sys)
    const first = (await side.view())?.view

    // The boss switched the branch by hand in this very window; a colleague's run came to rest on no branch.
    sys.files.set(HEAD_ORDERS, 'ref: refs/heads/hotfix\n')
    sys.files.set(HEAD_PAYMENTS, 'fef4adb254f537c3a2839056c7984f361191f112\n')

    const second = (await side.view())?.view

    expect(JSON.stringify(second)).not.toBe(JSON.stringify(first))
    expect(row(second?.rows, 'orders').head).toEqual({ branch: 'hotfix', commit: '' })
    expect(row(second?.rows, 'payments').head).toEqual({ branch: '', commit: 'fef4adb' })
    expect(second?.rows.map(one => ({ ...one, head: null }))).toEqual(first?.rows.map(one => ({ ...one, head: null })) ?? [])
    // And a look that finds them as they were builds the same view again: nothing is pushed for it.
    expect(JSON.stringify((await side.view())?.view)).toBe(JSON.stringify(second))
  })

  test('two colleagues with copies of one repository leave the team and come back, their copies made again in the other order meanwhile: the window asks git about each anew, and each row holds its own copy’s branch', async () => {
    let crew = crewOf()

    for (const [name, sessionId] of [
      ['billing', '44444444-4444-4444-8444-444444444444'],
      ['search', '55555555-5555-4555-8555-555555555555'],
    ] as const) {
      const made = addMember(crew, { name, kind: 'service', root: `/code/mono/${name}`, source: '/code/mono', owns: name, base: 'main', office: OFFICE, protect: [PLUGIN_ROOT, HOME], sessionId, now: NOON })

      if ('error' in made) throw new Error(made.error)

      crew = made.crew
    }

    const { sys, git } = await repos(crew)
    const copy = (name: string): string => `${OFFICE}/members/${name}/repo`
    // A copy as the office makes it, with its HEAD where git keeps it (the stand-in git writes none). Every copy's
    // path ends in `repo`, and git names its git folder after that: `repo`, `repo1`, the first free one (recorded).
    const make = (name: string): string => {
      expect(git.exec(['git', '-C', '/code/mono', 'worktree', 'add', '-B', `crew/${name}/_home`, copy(name), 'HEAD'])?.code).toBe(0)

      const dir = /^gitdir: (.+)$/m.exec(sys.files.get(`${copy(name)}/.git`) ?? '')?.[1] ?? ''

      sys.files.set(`${dir}/HEAD`, `ref: refs/heads/crew/${name}/_home\n`)

      return dir
    }
    const remove = (name: string, dir: string): void => {
      expect(git.exec(['git', '-C', '/code/mono', 'worktree', 'remove', '--force', copy(name)])?.code).toBe(0)
      sys.files.delete(`${dir}/HEAD`)
    }

    sys.files.set('/code/mono/billing/main.go', 'package billing\n')
    sys.files.set('/code/mono/search/main.go', 'package search\n')
    git.repo('/code/mono')

    const first = { billing: make('billing'), search: make('search') }
    const side = await windowOf(sys)
    const before = (await side.view())?.view.rows

    expect(first).toEqual({ billing: '/code/mono/.git/worktrees/repo', search: '/code/mono/.git/worktrees/repo1' })
    expect(row(before, 'billing')).toMatchObject({ root: `${copy('billing')}/billing`, head: { branch: 'crew/billing/_home', commit: '' } })
    expect(row(before, 'search').head).toEqual({ branch: 'crew/search/_home', commit: '' })

    // Both leave the team; the window's next look reads a crew.json without them.
    await saveCrew(sys, OFFICE, crewOf())
    sys.clock.now += 3000
    expect((await side.view())?.view.rows.map(one => one.name)).toEqual([MANAGER, 'orders', 'payments'])

    // Their copies are removed and made again, the other one first: each has the git folder the other had.
    remove('billing', first.billing)
    remove('search', first.search)
    expect({ search: make('search'), billing: make('billing') }).toEqual({ search: first.billing, billing: first.search })

    // Both are back at the places they had. The file each was read from before can be read, and is the other's now.
    await saveCrew(sys, OFFICE, crew)

    for (let n = 0; n < 3; n++) {
      sys.clock.now += 3000

      const rows = (await side.view())?.view.rows

      expect(row(rows, 'billing').head).toEqual({ branch: 'crew/billing/_home', commit: '' })
      expect(row(rows, 'search').head).toEqual({ branch: 'crew/search/_home', commit: '' })
    }

    expect(dirAsks(sys).filter(folder => folder.startsWith(`${OFFICE}/members/`))).toEqual([`${copy('billing')}/billing`, `${copy('search')}/search`, `${copy('billing')}/billing`, `${copy('search')}/search`])
  })

  test('git is not on the machine: the view is built all the same, with no branch in it, and nothing is written', async () => {
    const { sys, git } = await repos()
    const side = await windowOf(sys)
    const files = JSON.stringify([...sys.files])

    git.missing = true

    const seen = await side.view()

    expect(seen?.view.rows.map(one => one.head)).toEqual([null, null, null])
    expect(JSON.stringify([...sys.files])).toBe(files)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The boss's instructions in a member's own window (G7)
// ---------------------------------------------------------------------------------------------------------------

describe('what a conversation has read of the boss’s instructions, by the window’s own lines (G7)', () => {
  test('the newest line above the cursor that is of this conversation and names a list; an empty one says that the list was taken back', () => {
    const lines = [line(5, { harness: 'a' }), line(6), line(7, { harness: 'b' }), line(8, { sessionId: SID_NEXT, harness: 'c' }), line(9)]

    expect(toldInWindow(lines, 0, SID_ORDERS)).toBe('b')
    expect(toldInWindow(lines, 0, SID_NEXT)).toBe('c')
    expect(toldInWindow([...lines, line(10, { harness: '' })], 0, SID_ORDERS)).toBe('')
  })

  test('a line the office has taken says nothing here (the books hold it), nor does a line that names none', () => {
    expect(toldInWindow([line(5, { harness: 'a' }), line(6)], 5, SID_ORDERS)).toBeUndefined()
    expect(toldInWindow([line(5), line(6)], 0, SID_ORDERS)).toBeUndefined()
    expect(toldInWindow([], 0, SID_ORDERS)).toBeUndefined()
  })
})

describe('the boss’s instructions in a member’s own window (G7): context beside his prompt, attached by the member’s own session', () => {
  const TURKISH: Instruction = { id: 1, for: ['orders'], text: 'Answer the boss in Turkish.' }
  const MIGRATIONS: Instruction = { id: 2, for: 'all', text: 'Never change a file under migrations/.' }
  const OTHERS: Instruction = { id: 3, for: ['payments'], text: 'Never log a card number.' }
  const copy = (...instructions: Instruction[]): Harness => ({ v: 1, nextInstruction: 4, instructions })
  const digestOf = (harness: Harness, seat = 'orders'): string => harnessDigest(instructionsFor(harness, seat))
  /** A seat's stats as a test writes them: the loader of host.json fills in the rest. */
  const seatOf = (): SeatStats => ({ contextTokens: 10_000, contextWindow: 200_000 }) as SeatStats
  /** One prompt of the boss that enters, and the turn it starts: what the prompt carried. */
  const prompt = async (side: MemberSide): Promise<string | undefined> => {
    const due = await side.instructed()

    due?.entered()
    await side.turn(TURN)

    return due?.text
  }
  const written = async (sys: FakeSys): Promise<(string | undefined)[]> => ((await readWindow(sys, OFFICE, 'orders')) ?? []).map(one => one.harness)

  test('the first prompt carries the seat’s whole list, and only what is for the seat: its own and those for all', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH, MIGRATIONS, OTHERS))

    const side = await windowOf(sys)

    expect((await side.instructed())?.text).toBe("[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. Answer the boss in Turkish.\n  2. Never change a file under migrations/.")
    expect((await (await windowOf(sys, 'payments')).instructed())?.text).toBe(harnessText([MIGRATIONS, OTHERS]))
  })

  test('the turn’s line carries the digest of the list its prompt delivered; a turn whose prompt carried nothing has no such field', async () => {
    const { sys } = await officeOf()
    const harness = copy(TURKISH)

    await saveHarness(sys, OFFICE, harness)

    const side = await windowOf(sys)

    expect(await prompt(side)).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBeUndefined()
    expect(await written(sys)).toEqual([digestOf(harness), undefined])
    expect(Object.hasOwn(((await readWindow(sys, OFFICE, 'orders')) ?? [])[1] ?? {}, 'harness')).toBe(false)
  })

  test('an unchanged list is not said again: not at the next prompt, not ten prompts later', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)
    const said: (string | undefined)[] = []

    for (let at = 0; at < 10; at++) said.push(await prompt(side))

    expect(said).toEqual([harnessText([TURKISH]), ...Array.from({ length: 9 }, () => undefined)])
  })

  test('a changed list is said again, whole: one more instruction, and a text that changed under the same id', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    await prompt(side)
    await saveHarness(sys, OFFICE, copy(TURKISH, MIGRATIONS))
    expect(await prompt(side)).toBe(harnessText([TURKISH, MIGRATIONS]))
    expect(await prompt(side)).toBeUndefined()

    const reworded = copy({ ...TURKISH, text: 'Answer the boss in English.' }, MIGRATIONS)

    await saveHarness(sys, OFFICE, reworded)
    expect(await prompt(side)).toBe(harnessText(reworded.instructions))
    expect((await written(sys)).at(-1)).toBe(digestOf(reworded))
  })

  test('a change that is for another seat says nothing here', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    await prompt(side)
    await saveHarness(sys, OFFICE, copy(TURKISH, OTHERS))
    expect(await side.instructed()).toBeUndefined()
  })

  test('a dropped list: the conversation is told once that he took his instructions back, and the line says so with an empty digest', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    await prompt(side)
    await saveHarness(sys, OFFICE, copy(OTHERS))
    expect(await prompt(side)).toBe(HARNESS_BACK)
    expect(await prompt(side)).toBeUndefined()
    expect(await written(sys)).toEqual([digestOf(copy(TURKISH)), '', undefined])
  })

  test('the copy is gone altogether while the conversation still holds a list: taken back too; a conversation that holds none is told nothing', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    await prompt(side)
    sys.files.delete(PATHS.harnessCopy)
    expect(await prompt(side)).toBe(HARNESS_BACK)
    expect(await prompt(side)).toBeUndefined()
    // `payments` never read one.
    expect(await (await windowOf(sys, 'payments')).instructed()).toBeUndefined()
  })

  test('with no harness in the office nothing is attached and no file is made', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys)

    expect(await prompt(side)).toBeUndefined()
    expect(await written(sys)).toEqual([undefined])
    expect([...sys.files.keys()].filter(path => path.includes('harness'))).toEqual([])
  })

  test('never in a run the office started: the office heads the mail with the list, so the run’s own session attaches nothing', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH, MIGRATIONS))

    const side = createMember({ sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_ORDERS, hosted: true, offsetMin: () => 0 })

    expect(await side.start()).toBe(true)
    expect(await side.instructed()).toBeUndefined()
  })

  test('the session reads the office’s copy, never the boss’s own file', async () => {
    const { sys } = await officeOf()

    // His file holds an instruction the office has not checked and copied.
    await sys.write(PATHS.harness, JSON.stringify({ v: 1, instructions: [TURKISH] }))

    const side = await windowOf(sys)
    const reads: string[] = []

    sys.onRead((path, stored) => {
      reads.push(path)

      return stored
    })
    expect(await side.instructed()).toBeUndefined()
    await saveHarness(sys, OFFICE, copy(MIGRATIONS))
    expect((await side.instructed())?.text).toBe(harnessText([MIGRATIONS]))
    expect(reads).toContain(PATHS.harnessCopy)
    expect(reads).not.toContain(PATHS.harness)
  })

  test('a prompt that was dropped told the conversation nothing: the next one carries the list', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    // Asked for, and `entered` never called.
    expect((await side.instructed())?.text).toBe(harnessText([TURKISH]))
    expect((await side.instructed())?.text).toBe(harnessText([TURKISH]))
    await side.turn(TURN)
    expect(await written(sys)).toEqual([undefined])
  })

  test('between the prompt and its turn’s line the session itself remembers: a second prompt typed into the running turn carries nothing', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)
    const due = await side.instructed()

    due?.entered()
    expect(await side.instructed()).toBeUndefined()
    await side.turn(TURN)
    expect(await written(sys)).toEqual([digestOf(copy(TURKISH))])
  })

  test('the conversation was compacted or rewound: the list comes again with the next prompt, once, and one that is empty by then is taken back', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    // It never read one: there is nothing to give again.
    await side.compacted()
    expect(await prompt(side)).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBeUndefined()
    await side.compacted()
    expect(await prompt(side)).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBeUndefined()
    await side.rewound()
    // The prompt was dropped: the next one carries it.
    expect((await side.instructed())?.text).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBeUndefined()
    await side.compacted()
    await saveHarness(sys, OFFICE, copy(OTHERS))
    expect(await prompt(side)).toBe(HARNESS_BACK)
    await side.compacted()
    expect(await prompt(side)).toBeUndefined()
  })

  test('compacted in the middle of a turn: the turn’s line tells the office that what is left is not known, so whoever carries on gets the list', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)
    const due = await side.instructed()

    due?.entered()
    await side.compacted()
    await side.turn(TURN)
    // Read long before the compaction, and told of in an earlier line: the same.
    await prompt(side)
    await prompt(side)
    await side.compacted()
    await side.turn(TURN)
    expect(await written(sys)).toEqual([HARNESS_UNKNOWN, digestOf(copy(TURKISH)), undefined, HARNESS_UNKNOWN])
    // The window is closed, and another one opens the same conversation.
    expect((await (await windowOf(sys)).instructed())?.text).toBe(harnessText([TURKISH]))
  })

  test('a line that could not be written leaves the digest for the next line', async () => {
    const { sys } = await officeOf()
    const harness = copy(TURKISH)

    await saveHarness(sys, OFFICE, harness)

    const side = await windowOf(sys)

    await side.turn(TURN)
    sys.onRead((path, stored) => (path === PATHS.windowFile('orders') ? undefined : stored))

    const due = await side.instructed()

    // The window's file cannot be read: what the conversation holds is not known, and nothing is said.
    expect(due).toBeUndefined()
    sys.onRead((_, stored) => stored)

    const again = await side.instructed()

    again?.entered()
    sys.onRead((path, stored) => (path === PATHS.windowFile('orders') ? undefined : stored))
    await side.turn(TURN)
    sys.onRead((_, stored) => stored)
    expect(await side.instructed()).toBeUndefined()
    await side.turn(TURN)
    expect(await written(sys)).toEqual([undefined, digestOf(harness)])
  })

  test('the office closed for the whole life of the window, and of the next one: the seat is told once and not twice', async () => {
    const { sys } = await officeOf()
    const harness = copy(TURKISH)

    await saveHarness(sys, OFFICE, harness)

    // No office beat: nobody books a line.
    const first = await windowOf(sys)

    expect(await prompt(first)).toBe(harnessText([TURKISH]))
    expect(await prompt(first)).toBeUndefined()
    await first.beat(false)

    // The boss opens the window again: another process, the same conversation, the same lines nobody has taken.
    const second = await windowOf(sys)

    expect(await second.instructed()).toBeUndefined()
    expect(await prompt(second)).toBeUndefined()
    expect(await written(sys)).toEqual([digestOf(harness), undefined, undefined])
    // The books were never written by anybody.
    expect(JSON.stringify(sys.files.get(PATHS.hostFile))).not.toContain('harness')
  })

  test('the starting point is the books: a conversation the office has booked the list for is not told again; one it booked another list for is', async () => {
    const harness = copy(TURKISH)
    const { sys, host } = await officeOf(books => {
      books.seats.orders = { ...seatOf(), harnessSeen: { sessionId: SID_ORDERS, digest: digestOf(harness) } }
    })

    await saveHarness(sys, OFFICE, harness)
    expect(await (await windowOf(sys)).instructed()).toBeUndefined()

    await saveHost(sys, OFFICE, { ...host, seats: { orders: { ...seatOf(), harnessSeen: { sessionId: SID_ORDERS, digest: digestOf(copy(MIGRATIONS)) } } } })
    expect((await (await windowOf(sys)).instructed())?.text).toBe(harnessText([TURKISH]))
  })

  test('what the books hold for another conversation says nothing of this one: it is told', async () => {
    const harness = copy(TURKISH)
    const { sys } = await officeOf(books => {
      books.seats.orders = { ...seatOf(), harnessSeen: { sessionId: SID_NEXT, digest: digestOf(harness) } }
    })

    await saveHarness(sys, OFFICE, harness)
    expect((await (await windowOf(sys)).instructed())?.text).toBe(harnessText([TURKISH]))
  })

  test('after a compaction the office knows of (`?` in the books) the list is said again, and an empty list is said to be taken back', async () => {
    const { sys } = await officeOf(books => {
      books.seats.orders = { ...seatOf(), harnessSeen: { sessionId: SID_ORDERS, digest: HARNESS_UNKNOWN } }
    })

    await saveHarness(sys, OFFICE, copy(TURKISH))
    expect((await (await windowOf(sys)).instructed())?.text).toBe(harnessText([TURKISH]))
    await saveHarness(sys, OFFICE, copy())
    expect((await (await windowOf(sys)).instructed())?.text).toBe(HARNESS_BACK)
  })

  test('a line of its own that the office has not taken yet wins over the books; once the office took it, the books speak', async () => {
    const old = copy(MIGRATIONS)
    const now = copy(TURKISH)
    const { sys, host } = await officeOf(books => {
      books.seats.orders = { ...seatOf(), harnessSeen: { sessionId: SID_ORDERS, digest: digestOf(old) } }
    })

    await saveHarness(sys, OFFICE, now)
    await sys.write(PATHS.windowFile('orders'), `${JSON.stringify(line(NOON, { harness: digestOf(now) }))}\n`)
    expect(await (await windowOf(sys)).instructed()).toBeUndefined()

    // The office took the line (its cursor stands on it) and has compacted the conversation since.
    await saveHost(sys, OFFICE, { ...host, windows: { orders: NOON }, seats: { orders: { ...seatOf(), harnessSeen: { sessionId: SID_ORDERS, digest: HARNESS_UNKNOWN } } } })
    expect((await (await windowOf(sys)).instructed())?.text).toBe(harnessText([TURKISH]))
  })

  test('a `/clear` typed in the window starts a conversation that has read nothing: its first prompt carries the list, and its line names the new conversation', async () => {
    const { sys } = await officeOf()
    const harness = copy(TURKISH)

    await saveHarness(sys, OFFICE, harness)

    const side = await windowOf(sys)

    await prompt(side)
    side.adopt(SID_NEXT)
    expect(await prompt(side)).toBe(harnessText([TURKISH]))
    expect(await prompt(side)).toBeUndefined()
    expect(((await readWindow(sys, OFFICE, 'orders')) ?? []).map(one => [one.sessionId, one.harness])).toEqual([[SID_ORDERS, digestOf(harness)], [SID_NEXT, digestOf(harness)], [SID_NEXT, undefined]])
  })

  test('a copy or books that cannot be read: nothing is said and nothing is taken back, and the next prompt asks again', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, copy(TURKISH))

    const side = await windowOf(sys)

    await prompt(side)

    const good = sys.files.get(PATHS.harnessCopy) ?? ''

    await sys.write(PATHS.harnessCopy, '{"v":1,"instr')
    expect(await side.instructed()).toBeUndefined()
    await sys.write(PATHS.harnessCopy, good)

    await saveHarness(sys, OFFICE, copy(TURKISH, MIGRATIONS))

    const books = sys.files.get(PATHS.hostFile) ?? ''

    // Neither host.json nor its second copy can be used.
    await sys.write(PATHS.hostFile, '{"v":1,')
    await sys.write(PATHS.hostBak, '{"v":1,')
    expect(await side.instructed()).toBeUndefined()
    await sys.write(PATHS.hostFile, books)
    expect((await side.instructed())?.text).toBe(harnessText([TURKISH, MIGRATIONS]))
  })

  test('the pane’s rows in the window come from the office’s copy: every instruction, a name that is no seat marked; a copy that cannot be read shows none', async () => {
    const { sys } = await officeOf()

    expect((await (await windowOf(sys)).view())?.view.instructions).toEqual([])
    await saveHarness(sys, OFFICE, copy(TURKISH, MIGRATIONS, { id: 3, for: ['payments', 'ghost'], text: 'Never log a card number.' }))
    expect((await (await windowOf(sys)).view())?.view.instructions).toEqual([
      { id: 1, whom: 'orders', text: 'Answer the boss in Turkish.' },
      { id: 2, whom: 'all', text: 'Never change a file under migrations/.' },
      { id: 3, whom: 'payments, ghost (no such seat)', text: 'Never log a card number.' },
    ])
    await sys.write(PATHS.harnessCopy, '{"v":1,"instr')
    expect((await (await windowOf(sys)).view())?.view.instructions).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// What a new conversation is given, in a member's own window (G9, G10)
// ---------------------------------------------------------------------------------------------------------------

describe('a new conversation in a member’s own window (G9, G10): its service document and what the last one left, as one block of context beside the first prompt', () => {
  const ROOT = `${OFFICE}/members/orders/repo`
  const DOC = `${OFFICE}/members/orders/SERVICE.md`
  // 2026-11-08 09:00 UTC: two days before the clock of these tests.
  const WRITTEN = Date.UTC(2026, 10, 8, 9, 0)
  const RECORD = { at: WRITTEN, task: 'W-3 Add discount codes to checkout', last: 'Discount codes are validated in checkout.ts; tests pass', branch: 'crew/orders/W-3', commit: 'bff67ce', files: 3, names: ['src/checkout.ts'] }
  const LEFT = '[crew] left by your last conversation (2026-11-08)\n  task     W-3 Add discount codes to checkout\n  last     Discount codes are validated in checkout.ts; tests pass\n  changed  3 files · crew/orders/W-3 · bff67ce'
  const HANDED = '[crew] your conversation is new. Your service document:\n--- your service document\n  # orders\n  Takes orders.'
  const BLOCK = `${LEFT}\n\n${HANDED}`
  const stats = (more: Partial<SeatStats> = {}): SeatStats => ({ contextTokens: 10_000, contextWindow: 200_000, ...more }) as SeatStats

  /** A crew whose `orders` works in a copy of the boss's repo, with its service document beside the copy; `payments` works in his own folder. */
  function copies(change: (orders: CrewFile['members'][number]) => CrewFile['members'][number] = one => ({ ...one, started: true })): CrewFile {
    let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

    for (const input of [
      { name: 'orders', root: '/code/shop', source: '/code/shop', sessionId: SID_ORDERS },
      { name: 'payments', root: '/code/payments', sessionId: SID_PAYMENTS },
    ]) {
      const made = addMember(crew, { ...input, kind: 'service', office: OFFICE, protect: [PLUGIN_ROOT, HOME], now: NOON })

      if ('error' in made) throw new Error(made.error)

      crew = made.crew
    }

    return { ...crew, members: crew.members.map(one => (one.name === 'orders' ? change(one) : { ...one, started: true })) }
  }

  /** The office's folder with those books, and the document (`doc`; null = none). */
  async function shop(seat: Partial<SeatStats> | undefined, doc: string | null = '# orders\nTakes orders.\n', crew: CrewFile = copies()): Promise<FakeSys> {
    const { sys } = await officeOf(host => {
      if (seat !== undefined) host.seats.orders = stats(seat)
    }, crew)

    if (doc !== null) await sys.write(DOC, doc)

    return sys
  }

  const sideOf = async (sys: FakeSys, sessionId = SID_ORDERS, hosted = false): Promise<MemberSide> => {
    const side = createMember({ sys, office: OFFICE, seat: 'orders', cwd: ROOT, pluginRoot: PLUGIN_ROOT, sessionId, hosted, offsetMin: () => 0 })

    if (!(await side.start())) throw new Error('orders did not start')

    return side
  }

  /** One prompt of the boss that enters, and the turn it starts: what the prompt carried (undefined = the conversation is not new). */
  const prompt = async (side: MemberSide, turn: Partial<typeof TURN> = {}): Promise<string | undefined> => {
    const due = await side.arriving()

    due?.entered()
    await side.turn({ ...TURN, ...turn })

    return due?.text
  }
  const marks = async (sys: FakeSys): Promise<(true | undefined)[]> => ((await readWindow(sys, OFFICE, 'orders')) ?? []).map(one => one.arrival)

  test('the first prompt of a conversation the office cleared, with no mail first: the block of the last conversation, then the document under the head of a new conversation', async () => {
    const side = await sideOf(await shop({ record: RECORD, arrival: { sessionId: SID_ORDERS, left: RECORD }, cleared: true }))

    expect((await side.arriving())?.text).toBe(BLOCK)
  })

  test('the day is the one the record was written on, from the books, never today', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })

    sys.clock.now = NOON + 30 * 24 * 3_600_000
    expect((await (await sideOf(sys)).arriving())?.text.split('\n')[0]).toBe('[crew] left by your last conversation (2026-11-08)')
  })

  test('told once: the turn’s line says that the window gave the conversation its parts, and no later prompt of the conversation carries them', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const side = await sideOf(sys)

    expect(await prompt(side)).toBe(BLOCK)
    expect(await prompt(side)).toBeUndefined()
    expect(await prompt(side)).toBeUndefined()
    expect(await marks(sys)).toEqual([true, undefined, undefined])
    expect(Object.hasOwn(((await readWindow(sys, OFFICE, 'orders')) ?? [])[1] ?? {}, 'arrival')).toBe(false)
  })

  test('mail came first: the office gave the conversation its parts and took the mark from the books, so a prompt typed afterwards carries nothing', async () => {
    const side = await sideOf(await shop({ record: RECORD }))

    expect(await side.arriving()).toBeUndefined()
    expect(await prompt(side)).toBeUndefined()
  })

  test('a conversation that is not new is given nothing, whatever the books hold of its record: a compaction makes no conversation new', async () => {
    const sys = await shop({ record: RECORD, harnessSeen: { sessionId: SID_ORDERS, digest: HARNESS_UNKNOWN } })

    expect(await (await sideOf(sys)).arriving()).toBeUndefined()
    // A mark for another conversation than the one this session holds says nothing of this one.
    expect(await (await sideOf(await shop({ record: RECORD, arrival: { sessionId: SID_NEXT, left: RECORD } }))).arriving()).toBeUndefined()
  })

  test('never in a run the office started: the office heads the mail with both, so the run’s own session attaches nothing', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })

    expect(await (await sideOf(sys, SID_ORDERS, true)).arriving()).toBeUndefined()
  })

  test('a prompt that was dropped told the conversation nothing: the next one carries the block', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const side = await sideOf(sys)

    // Asked for, and never entered.
    expect((await side.arriving())?.text).toBe(BLOCK)
    expect(await prompt(side)).toBe(BLOCK)
    expect(await prompt(side)).toBeUndefined()
  })

  test('between the prompt and its turn’s line the session remembers: a second prompt in that gap carries nothing, and the line says so once', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const side = await sideOf(sys)
    const due = await side.arriving()

    due?.entered()
    expect(await side.arriving()).toBeUndefined()
    await side.turn(TURN)
    await side.turn(TURN)
    expect(await marks(sys)).toEqual([true, undefined])
  })

  test('a line that could not be written leaves the mark for the next line', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const side = await sideOf(sys)
    const due = await side.arriving()

    due?.entered()
    sys.onRead((path, stored) => (path === PATHS.windowFile('orders') ? undefined : stored))
    await sys.write(PATHS.windowFile('orders'), '')
    await side.turn(TURN)
    sys.onRead((_, stored) => stored)
    await side.turn(TURN)
    expect(await marks(sys)).toEqual([true])
  })

  test('the office closed for the whole life of the window, and of the next one: the conversation is told once and not twice', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    // No office beat: nobody books a line, and the mark stays in the books.
    const first = await sideOf(sys)

    expect(await prompt(first)).toBe(BLOCK)
    expect(await prompt(first)).toBeUndefined()

    // The boss closes the window and opens it again: a session with nothing in its memory, the same books.
    const second = await sideOf(sys)

    expect(await second.arriving()).toBeUndefined()
    expect(await prompt(second)).toBeUndefined()
    expect(await marks(sys)).toEqual([true, undefined, undefined])
  })

  test('once the office has taken the line and the mark, the books say that the conversation is not new', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const first = await sideOf(sys)

    await prompt(first)

    // The office books the line: its cursor passes it, and the mark leaves the books.
    const got = await loadHost(sys, OFFICE)

    if (got.state !== 'ok') throw new Error('no books')

    const line = ((await readWindow(sys, OFFICE, 'orders')) ?? [])[0]
    const { arrival: _arrival, ...seat } = got.host.seats.orders ?? stats()

    await saveHost(sys, OFFICE, { ...got.host, windows: { orders: line?.n ?? 0 }, seats: { ...got.host.seats, orders: seat } })
    expect(await (await sideOf(sys)).arriving()).toBeUndefined()
    expect(await first.arriving()).toBeUndefined()
  })

  test('a `/clear` typed in the window that the office has not followed: the new conversation is told what the one before left, the books’ record and after it the turns of this window the office has not taken', async () => {
    const sys = await shop({ record: RECORD })
    const side = await sideOf(sys)

    // Not new: the conversation the seat has held all along.
    expect(await prompt(side, { text: 'Renamed the handler.' })).toBeUndefined()
    side.adopt(SID_NEXT)
    expect(await prompt(side, { text: 'Fixed the bug.' })).toBe(`[crew] left by your last conversation (2026-11-10)\n  last     Renamed the handler.\n  changed  3 files · crew/orders/W-3 · bff67ce\n\n${HANDED}`)
    expect(await prompt(side, { text: 'And its test.' })).toBeUndefined()
    expect(await marks(sys)).toEqual([undefined, true, undefined])
    // A second `/clear`: the conversation after it is told of the one it took the place of.
    side.adopt('44444444-4444-4444-8444-444444444444')
    expect((await prompt(side))?.split('\n').slice(0, 2)).toEqual(['[crew] left by your last conversation (2026-11-10)', '  last     And its test.'])
  })

  test('a `/clear` typed there that the office has followed is the books’ own mark: told once by this session, whoever asks afterwards', async () => {
    const crew = copies()
    const sys = await shop({ record: RECORD }, undefined, crew)
    const side = await sideOf(sys)

    side.adopt(SID_NEXT)
    await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => (one.name === 'orders' ? { ...one, sessionId: SID_NEXT, started: false } : one)) })
    await saveHost(sys, OFFICE, { ...newHost(), seats: { orders: stats({ record: RECORD, cleared: true, arrival: { sessionId: SID_NEXT, left: RECORD } }) } })
    expect(await prompt(side)).toBe(BLOCK)
    expect(await prompt(side)).toBeUndefined()
  })

  test('a new hire’s first prompt: nothing was left, and its service document is handed over when the file is there; after its first turn nothing is, though the document may be one it has just written', async () => {
    const hire = copies(one => one)
    const side = await sideOf(await shop(undefined, '# orders\nTakes orders.\n', hire))

    expect((await side.arriving())?.text).toBe(HANDED)

    const sys = await shop(undefined, null, hire)
    const bare = await sideOf(sys)

    // No document yet: the prompt carries nothing, and the conversation counts as begun.
    expect(await prompt(bare)).toBe('')
    await sys.write(DOC, '# orders\nTakes orders.\n')
    expect(await prompt(bare)).toBeUndefined()
    // The same without this session's memory: a turn of the conversation has ended, by the window's own file.
    expect(await (await sideOf(sys)).arriving()).toBeUndefined()
  })

  test('a new hire whose first turn left a line that does not say so (the books could not be read at that prompt): the conversation has begun, and a window opened later hands it nothing', async () => {
    const sys = await shop(undefined, null, copies(one => one))
    const first = await sideOf(sys)

    await first.turn(TURN)
    await sys.write(DOC, '# orders\nTakes orders.\n')
    expect(await marks(sys)).toEqual([undefined])
    expect(await (await sideOf(sys)).arriving()).toBeUndefined()
  })

  test('with no service document and no record the block is empty: nothing is put beside the prompt, and the line still says that the conversation has begun', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS }, cleared: true }, null)
    const side = await sideOf(sys)

    expect(await prompt(side)).toBe('')
    expect(await prompt(side)).toBeUndefined()
    expect(await marks(sys)).toEqual([true, undefined])
  })

  test('one of the two alone: a record and no document, a document and no record', async () => {
    expect((await (await sideOf(await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } }, null))).arriving())?.text).toBe(LEFT)
    expect((await (await sideOf(await shop({ arrival: { sessionId: SID_ORDERS } }))).arriving())?.text).toBe(HANDED)
  })

  test('the document is read as the office reads it: a link, or a file outside its place, is not handed over; a long one is cut in the middle', async () => {
    const linked = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } }, null)

    await linked.write(`${HOME}/.ssh/id_ed25519`, 'PRIVATE KEY')
    linked.links.set(DOC, `${HOME}/.ssh/id_ed25519`)
    expect((await (await sideOf(linked)).arriving())?.text).toBe(LEFT)

    const crew = copies()
    const long = await shop({ arrival: { sessionId: SID_ORDERS } }, `${'a'.repeat(300)}\n${'c'.repeat(300)}`, { ...crew, policy: { ...crew.policy, maxAttachChars: 100 } })

    expect((await (await sideOf(long)).arriving())?.text).toBe(`[crew] your conversation is new. Your service document:\n--- your service document\n  ${'a'.repeat(50)}\n--- cut here: 501 characters are left out. The whole document: ${DOC}\n  ${'c'.repeat(50)}`)
  })

  test('whatever length the crew gives an attached file, the window’s block stays below what the engine reads whole of a context entry (100,000 characters): the document is cut at 90,000', async () => {
    const crew = copies()
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } }, 'x'.repeat(300_000), { ...crew, policy: { ...crew.policy, maxAttachChars: 500_000 } })
    const text = (await (await sideOf(sys)).arriving())?.text ?? ''

    expect(text).toContain(`\n--- cut here: 210000 characters are left out. The whole document: ${DOC}\n`)
    expect(text.length).toBeGreaterThan(90_000)
    expect(text.length).toBeLessThan(100_000)
  })

  test('a document of many short lines: every line that is set in costs two characters, and the block still stays below what the engine reads whole of a context entry', async () => {
    const crew = copies()
    // 100,000 lines of one letter: 200,000 characters as a file, and 90,000 of it are 180,000 once they are set in.
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } }, Array.from({ length: 100_000 }, (_, at) => (at < 50_000 ? 'a' : 'z')).join('\n'), { ...crew, policy: { ...crew.policy, maxAttachChars: 500_000 } })
    const text = (await (await sideOf(sys)).arriving())?.text ?? ''

    expect(text).toStartWith(`${LEFT}\n\n[crew] your conversation is new. Your service document:\n--- your service document\n  a\n`)
    expect(text).toContain('\n--- cut here: ')
    expect(text).toEndWith('\n  z')
    expect(text.length).toBeGreaterThan(60_000)
    expect(text.length).toBeLessThan(100_000)
  })

  test('a member that keeps its document in the boss’s repository is told what was left, and is handed no document', async () => {
    const { sys } = await officeOf(host => {
      host.seats.orders = stats({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    })

    await sys.write('/code/orders/.crew/SERVICE.md', '# orders\n')
    await sys.write(`${OFFICE}/members/orders/SERVICE.md`, '# orders\n')
    expect((await (await windowOf(sys)).arriving())?.text).toBe(LEFT)
  })

  test('books or a team file that cannot be read say nothing; the next prompt asks again', async () => {
    const sys = await shop({ arrival: { sessionId: SID_ORDERS, left: RECORD } })
    const side = await sideOf(sys)
    const books = sys.files.get(PATHS.hostFile) ?? ''

    await sys.write(PATHS.hostFile, '{"v":1,')
    await sys.write(PATHS.hostBak, '{"v":1,')
    expect(await side.arriving()).toBeUndefined()
    await sys.write(PATHS.hostFile, books)
    sys.onRead((path, stored) => (path === PATHS.windowFile('orders') ? undefined : stored))
    await sys.write(PATHS.windowFile('orders'), '')
    expect(await side.arriving()).toBeUndefined()
    sys.onRead((_, stored) => stored)
    expect((await side.arriving())?.text).toBe(BLOCK)
  })
})

describe('a window that was moved to another session (PROTOCOL 14): the same conversation under a new id', () => {
  const TURKISH: Harness = { v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'Answer the boss in Turkish.' }] }
  const movedTo = async (sys: FakeSys): Promise<MemberSide> => {
    const side = createMember({ sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_NEXT, from: [SID_ORDERS], moved: SID_ORDERS, hosted: false, offsetMin: () => 0 })

    if (!(await side.start())) throw new Error('orders did not start')

    return side
  }

  test('what the conversation was told before it moved is not told again: by the window’s own line, and by the books', async () => {
    const { sys } = await officeOf()

    await saveHarness(sys, OFFICE, TURKISH)

    const before = await windowOf(sys)
    const due = await before.instructed()
    const first = await before.arriving()

    due?.entered()
    first?.entered()
    await before.turn(TURN)
    expect(due?.text).toContain('Turkish')
    expect(first).toBeDefined()

    const side = await movedTo(sys)

    expect([await side.instructed(), await side.arriving()]).toEqual([undefined, undefined])

    const books = await officeOf(host => {
      host.seats.orders = { contextTokens: 10_000, contextWindow: 200_000, harnessSeen: { sessionId: SID_ORDERS, digest: harnessDigest(instructionsFor(TURKISH, 'orders')) } } as SeatStats
    }, { ...crewOf(), members: crewOf().members.map(one => ({ ...one, started: true })) })

    await saveHarness(books.sys, OFFICE, TURKISH)

    const again = await movedTo(books.sys)

    expect([await again.instructed(), await again.arriving()]).toEqual([undefined, undefined])
  })

  test('what it has yet to be told it is told there: the list that changed, and the parts of a new conversation that was moved before its first prompt', async () => {
    const { sys } = await officeOf(host => {
      host.seats.orders = { contextTokens: 0, contextWindow: 0, arrival: { sessionId: SID_ORDERS, left: { at: NOON, task: 'W-3', last: 'Half done', branch: '', commit: '', files: null, names: [] } } } as unknown as SeatStats
    })

    await saveHarness(sys, OFFICE, TURKISH)

    const side = await movedTo(sys)

    expect((await side.instructed())?.text).toContain('Turkish')
    expect((await side.arriving())?.text).toContain('left by your last conversation')
  })

  test('a `/clear` typed there starts another conversation: that one is new, and its beat no longer names the one before', async () => {
    const { sys } = await officeOf()
    const side = await movedTo(sys)
    const third = '44444444-4444-4444-8444-444444444444'

    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_NEXT, at: NOON, open: true, from: SID_ORDERS })
    side.adopt(third)
    await side.beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: third, at: NOON, open: true })
    expect(await side.arriving()).toBeDefined()
  })

  test('the session it was moved from writes no beat over an open one of it; over one that is closed or grew old it does', async () => {
    const { sys } = await officeOf()
    const before = await windowOf(sys)
    const side = await movedTo(sys)
    const holder = (): unknown => (sys.store.get(beatKey(OFFICE, 'orders')) as { sessionId: string }).sessionId

    await side.beat(true)
    await before.beat(true)
    await before.beat(false)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toMatchObject({ sessionId: SID_NEXT, open: true })

    const again = await windowOf(sys)

    sys.clock.now += 90_000
    await again.beat(true)
    expect(holder()).toBe(SID_ORDERS)
    await side.beat(true)
    await side.beat(false)
    expect(holder()).toBe(SID_NEXT)
    await again.beat(true)
    expect(holder()).toBe(SID_ORDERS)
  })
})

describe('what the member may do, told in its own window beside the boss’s prompt (PROTOCOL 19)', () => {
  const HEAD = '[crew] What the boss lets you do beyond work in your own folder:'
  const PUSHES = '  push your own branches, each by its name and without force: git push -u origin crew/<work>'
  const FORM = 'Type such a command as a line of its own, at the top of your repository.'
  const given = (words: string, verb: 'allow' | 'deny' = 'allow', from: CrewFile = crewOf()): CrewFile => {
    const made = changeRights(from, verb, [{ who: ['orders'], items: words.split(' ').flatMap(word => itemOf(word) ?? []), everything: false }])

    if ('error' in made) throw new Error(made.error)

    return made.crew
  }
  const laid = (words: string, host?: 'GitHub' | 'Azure DevOps'): KitFile => {
    const may = Object.fromEntries(words.split(' ').map(id => [id, true]))

    return kitFile({ ...startRights('service'), may: { ...startRights('service').may, ...may } }, {}, { host })
  }
  const prompt = async (side: MemberSide): Promise<string | undefined> => {
    const due = await side.instructed()

    due?.entered()
    await side.turn(TURN)

    return due?.text
  }
  const last = async (sys: FakeSys): Promise<string | undefined> => ((await readWindow(sys, OFFICE, 'orders')) ?? []).at(-1)?.harness

  test('a member that was given nothing reads nothing of it, also where its kit could not be read', async () => {
    const { sys } = await officeOf()

    for (const kit of [laid('run'), SHUT]) expect(await (await windowOf(sys, 'orders', kit)).instructed()).toBeUndefined()
  })

  test('with a kit that could not be read every name waits for the next start: this session holds it back', async () => {
    const { sys } = await officeOf(() => {}, given('push skill:ux'))

    expect((await (await windowOf(sys, 'orders', SHUT)).instructed())?.text).toBe([HEAD, PUSHES, '  from your next start: skill:ux', FORM].join('\n'))
  })

  test('told once, with the server its repository lies on; again when it changed, and that it was taken back', async () => {
    const { sys } = await officeOf(() => {}, given('push'))
    const side = await windowOf(sys, 'orders', laid('push', 'GitHub'))

    expect(await prompt(side)).toBe([HEAD, PUSHES, FORM, 'The repository lies on GitHub: gh pr, gh issue, gh run.'].join('\n'))
    // The line of the turn tells the office: no instructions, and behind the stroke what it may do.
    expect(await last(sys)).toMatch(/^#[0-9a-z]+$/)
    expect(await prompt(side)).toBeUndefined()
    // Another window of the same conversation has read it too, by that line.
    expect(await (await windowOf(sys, 'orders', laid('push', 'GitHub'))).instructed()).toBeUndefined()

    await saveCrew(sys, OFFICE, given('push', 'deny', given('push')))
    expect(await prompt(side)).toBe(RIGHTS_BACK)
    expect(await last(sys)).toBe('')
    expect(await prompt(side)).toBeUndefined()
  })

  test('what a session has only from its start is told as that, and as given once it was started anew', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys, 'orders', laid('run'))

    await saveCrew(sys, OFFICE, given('push skill:ux'))
    expect(await prompt(side)).toBe([HEAD, '  from your next start: push, skill:ux'].join('\n'))
    expect(await prompt(await windowOf(sys, 'orders', { ...laid('push'), skills: ['ux'] }))).toBe([HEAD, PUSHES, '  skill ux', FORM].join('\n'))
  })

  test('its beat and its own pane say what waits for the next start; a colleague’s window says it by its beat; gone when it is taken back', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys, 'orders', laid('run'))
    const told = (): unknown => sys.store.get(beatKey(OFFICE, 'orders'))
    const seen = async (): Promise<string[][] | undefined> => (await side.view())?.view.rights.map(row => row.later)

    officeBeat(sys)
    await side.beat(true)
    expect(told()).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true })
    expect((await seen())?.flat()).toEqual([])

    // `merge` with what it needs opens the login, so all of the remote side waits for a start.
    await saveCrew(sys, OFFICE, given('merge skill:ux'))
    await side.beat(true)
    expect(told()).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true, later: ['read-remote', 'merge', 'skill:ux'] })
    expect((await seen())?.[0]).toEqual(['read-remote', 'merge', 'skill:ux'])

    // What a colleague's beat says counts for as long as the colleague has it, and its window is open.
    sys.store.set(beatKey(OFFICE, 'payments'), { sessionId: SID_PAYMENTS, at: NOON, open: true, later: ['edit', 'web'] })
    expect((await seen())?.[1]).toEqual(['edit'])
    sys.store.set(beatKey(OFFICE, 'payments'), { sessionId: SID_PAYMENTS, at: NOON - 120_000, open: true, later: ['edit'] })
    expect((await seen())?.[1]).toEqual([])

    // The window closes: nothing waits any more, its next start has it all.
    await side.beat(false)
    expect(told()).toEqual({ sessionId: SID_ORDERS, at: NOON, open: false })
  })

  test('a session opened without Crew’s script says nothing of a next start in its beat', async () => {
    const { sys } = await officeOf(() => {}, given('push skill:ux'))

    await (await windowOf(sys)).beat(true)
    expect(sys.store.get(beatKey(OFFICE, 'orders'))).toEqual({ sessionId: SID_ORDERS, at: NOON, open: true })
  })

  test('a session opened without Crew’s script holds nothing back: what is given works in it at once', async () => {
    const { sys } = await officeOf(() => {}, given('push skill:ux'))

    sys.files.set(PATHS.kit('orders'), JSON.stringify(kitFile(startRights('service'), {}, { host: 'Azure DevOps' })))
    expect((await (await windowOf(sys)).instructed())?.text).toBe([HEAD, PUSHES, '  skill ux', FORM, 'The repository lies on Azure DevOps: az repos, az boards, az pipelines.'].join('\n'))
  })

  test('beside the boss’s instructions: each of the two comes again only when it changed itself', async () => {
    const { sys } = await officeOf(() => {}, given('push'))
    const rule: Instruction = { id: 1, for: ['orders'], text: 'Answer in Turkish.' }

    await saveHarness(sys, OFFICE, { v: 1, nextInstruction: 2, instructions: [rule] })

    const side = await windowOf(sys, 'orders', laid('push'))

    expect(await prompt(side)).toBe([harnessText([rule]), HEAD, PUSHES, FORM].join('\n'))
    await saveHarness(sys, OFFICE, { v: 1, nextInstruction: 2, instructions: [] })
    expect(await prompt(side)).toBe(HARNESS_BACK)
    await saveCrew(sys, OFFICE, given('push issues'))
    expect(await prompt(side)).toBe([HEAD, PUSHES, '  read pull requests, issues, work items and pipelines', '  create, change and close issues and work items', FORM].join('\n'))
  })

  test('a team file that cannot be read takes nothing back: the next prompt asks again', async () => {
    const { sys } = await officeOf(() => {}, given('push'))
    const side = await windowOf(sys, 'orders', laid('push'))

    await prompt(side)
    sys.onRead((path, stored) => (path.startsWith(OFFICE) && path.includes('crew.') ? undefined : stored))
    expect(await side.instructed()).toBeUndefined()
  })
})

describe('what Claude Code’s own check is answered with (PROTOCOL 19)', () => {
  test('nothing is granted while the team file cannot be read, nor to a member that was given nothing', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys, 'orders', SHUT)

    expect(await side.granted('Bash', { command: 'git push -u origin crew/x' })).toBe(false)
    sys.files.clear()
    sys.clock.now += 60_000
    expect(await side.granted('Skill', { skill: 'ux' })).toBe(false)
    expect(await side.guard('Bash', { command: 'ls' })).toBe('The crew guard could not read the team file; nothing was run.')
  })

  test('a name that was given while the session was open waits for the next start: said in words of its own, and written down for nobody', async () => {
    const { sys } = await officeOf()
    const side = await windowOf(sys, 'orders', kitFile(startRights('service'), {}, {}))
    const lines = (): RefusedLine[] => refusedLines(sys.files.get(PATHS.refused('orders')))

    // The one assigned later, the other not at all.
    const made = changeRights(crewOf(), 'allow', [{ who: ['orders'], items: ['skill:ux', 'mcp:github'].flatMap(word => itemOf(word) ?? []), everything: false }])

    if ('error' in made) throw new Error(made.error)

    await saveCrew(sys, OFFICE, made.crew)
    sys.clock.now += 60_000
    expect(await side.guard('Skill', { skill: 'ux' })).toBe('The skill ux is yours from your next start. Go on without it until then.')
    expect(await side.guard('mcp__github__list_issues', {})).toBe('The MCP server github is yours from your next start. Go on without it until then.')
    expect(await side.granted('Skill', { skill: 'ux' })).toBe(false)
    expect(lines()).toEqual([])

    expect(await side.guard('Skill', { skill: 'other' })).toBe('The skill "other" is not assigned to you. Go on without it, and say in your report that you need it.')
    expect(lines().map(line => line.need)).toEqual(['skill:other'])
  })
})
