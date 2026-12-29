import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { MANAGER } from '../src/core/types'
import type { SpendLine, Sys, WindowLine } from '../src/core/types'
import { createOffice } from '../src/host/host'
import { loadHost, readOutbox, readSpend, saveCrew } from '../src/io/office'
import { appendWindow, writeBeat } from '../src/io/window'
import { fakeSys } from './helpers/fakesys'
import { DAY, HOME, MINUTE, NOON, OFFICE, PLUGIN_ROOT, SECOND, latch, simOf as wired } from './helpers/sim'
import { asksModels } from './helpers/models'
import type { Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'

// The office and a member's own window (design E19 to E21, the office's side), with the real office on the
// machine in memory (tests/helpers/sim.ts). The member's session is played by hand: its beat is written to the registry
// and its lines to its window file with the helpers that session will call (src/io/window.ts). The pure rules are in
// tests/window.test.ts.

const simOf = (init: Parameters<typeof wired>[0] = {}): Promise<Sim> => wired({ ...init, readings: false })

const OPEN_DIR = `${OFFICE}/.crew/open`
const SCRIPT = `${OPEN_DIR}/orders.command`
/** The settings file its window is started with. */
const SETTINGS = `${OFFICE}/.crew/kit/orders.window.json`

type Ran = { argv: string[]; cwd: string | undefined; timeoutMs: number | undefined }

/** The machine is a Mac (or what `uname` says), `chmod` works, and a terminal start is on record and ends with `code`. */
function machine(sim: Sim, uname = 'Darwin 25.2.0', code = 0): Ran[] {
  const ran: Ran[] = []

  sim.knobs.exec = (argv, opts) => {
    if (argv[0] === 'uname') return { code: 0, stdout: `${uname}\n`, stderr: '' }
    if (argv[0] === 'chmod') return { code: 0, stdout: '', stderr: '' }
    // git is the fake repo's to answer (a hire makes a copy of the boss's repo).
    if (argv[0] === 'claude' || argv[0] === 'git' || argv[0] === 'ps' || argv[0] === 'kill' || argv.includes('--version') || argv.includes('agents') || asksModels(argv)) return undefined

    ran.push({ argv, cwd: opts?.cwd, timeoutMs: opts?.timeoutMs })

    return { code, stdout: '', stderr: code === 0 ? '' : 'no such program' }
  }

  return ran
}

/** The member's own session reports: it has the role, and it is open (or it left). */
const beats = (sim: Sim, seat: string, open = true, sessionId = sim.member(seat).sessionId): Promise<void> => writeBeat(sim.sys, OFFICE, seat, { sessionId, at: sim.sys.clock.now, open })

/** A turn of the boss in the member's window ended: its line, as the session writes it. */
const turnOf = (sim: Sim, seat: string, more: Partial<WindowLine> = {}): Promise<WindowLine> =>
  appendWindow(sim.sys, OFFICE, seat, { ts: sim.sys.clock.now, sessionId: sim.member(seat).sessionId, usd: 0.1, total: 0.1, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null, ...more })

async function logOf(sim: Sim, month?: string): Promise<SpendLine[]> {
  const read = await readSpend(sim.sys, OFFICE, month)

  if ('unreadable' in read) throw new Error(`${read.unreadable} cannot be read`)

  return read.lines
}

const cents = (usd: number | undefined): number => Math.round((usd ?? 0) * 100)
const booked = async (sim: Sim, month?: string): Promise<string[]> => (await logOf(sim, month)).map(line => `${line.seat} ${line.kind} ${cents(line.usd)}`)

/** The boss opens a work item and orders `orders` in it. */
async function order(sim: Sim): Promise<void> {
  await sim.boss(async manager => {
    const opened = await manager.work({ action: 'open', title: 'checkout' })

    expect(await manager.send({ kind: 'order', to: 'orders', work: opened.split(' ')[0] ?? '', text: 'Build checkout.' })).toStartWith('sent #m')
  })
}

/** The notes that wait for the manager. */
const notes = (sim: Sim): string[] => (sim.host().pending[MANAGER] ?? []).filter(env => env.ride === true).map(env => env.text)

describe('/crew talk <name>: the office opens a member’s window', () => {
  test('the script is written, the terminal is started in the scripts’ folder with the script named from there (macOS: its name alone), and the answer does not wait for it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const ran = machine(sim)

    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    await sim.settle()

    expect(ran).toEqual([{ argv: ['open', 'orders.command'], cwd: OPEN_DIR, timeoutMs: 5000 }])

    const sid = sim.member('orders').sessionId
    const command = `'${HOME}/.local/bin/claude' -n 'shop-orders' `

    // Where its runs start, the no-push variables, then `--resume` and, when that fails, `--session-id`.
    expect(sim.sys.files.get(SCRIPT)?.split('\n').at(-2)).toStartWith("cd '/code/orders' || exit 1; ")
    expect(sim.sys.files.get(SCRIPT)).toContain("; export GIT_TERMINAL_PROMPT='0'; ")
    expect(sim.sys.files.get(SCRIPT)?.split('\n').at(-2)).toContain(`; ${command}`)
    expect(sim.sys.files.get(SCRIPT)?.split('\n').at(-2)).toContain(` --plugin-dir '${PLUGIN_ROOT}' `)
    expect(sim.sys.files.get(SCRIPT)?.split('\n').at(-2)).toMatch(new RegExp(` --resume '${sid}' \\|\\| '${HOME}/.local/bin/claude' .* --session-id '${sid}'; exit$`))
    expect(sim.sys.files.get(SCRIPT)).not.toMatch(/ -p |stream-json|--permission-prompts/)

    expect(sim.office.input().runtime.opening.orders).toBe(sim.sys.clock.now)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window opening' })
    expect(sim.shown.lines).toEqual([])
  })

  test('refused: nobody of that name, a seat at work, a window that is open, a window that is opening', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const ran = machine(sim)
    const gate = latch()

    expect(await sim.office.open('billing')).toBe('no member billing')

    sim.script('orders', async () => void (await gate.opened))
    await order(sim)
    await sim.until(() => sim.sys.spawned.length === 1, 'the run of orders')
    expect(await sim.office.open('orders')).toBe('orders is working: wait, or stop it')
    gate.open()
    await sim.settle()

    await beats(sim, 'payments')
    expect(await sim.office.open('payments')).toBe('payments: its window is open')

    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    expect(await sim.office.open('orders')).toBe('orders: its window is opening')
    await sim.settle()
    expect(ran.map(one => one.argv)).toEqual([['open', 'orders.command']])
  })

  test('a start that fails at once: a transcript line with the script’s whole path, and the window is no longer waited for', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim, 'Darwin 25.2.0', 1)
    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    await sim.settle()

    expect(sim.shown.lines).toEqual([`orders: no terminal could be started. Start it by hand: ${SCRIPT}`])
    expect(sim.shown.toasts).toEqual([])
    expect(sim.office.input().runtime.opening).toEqual({})
    expect(sim.row('orders').phase).toBe('idle')
  })

  test('a start that the time limit ended is no failed start (on Windows `start` holds the call for as long as the window lives): nothing is said, and the window is waited for', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)

    const known = sim.knobs.exec

    sim.knobs.exec = (argv, opts) => {
      if (argv[0] !== 'open') return known?.(argv, opts)

      // The engine ends the call at its limit and rejects: `Sys.exec` answers -1.
      sim.sys.clock.now += opts?.timeoutMs ?? 0

      return { code: -1, stdout: '', stderr: 'timed out' }
    }
    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    await sim.settle()

    expect(sim.shown.lines).toEqual([])
    expect(Object.keys(sim.office.input().runtime.opening)).toEqual(['orders'])
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window opening' })

    // The window reports, and the seat was never the office's in between.
    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })
    expect(sim.shown.lines).toEqual([])
    expect(sim.sys.spawned).toEqual([])
  })

  test('a program that cannot be started at all (-1 at once) is a failed start', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim, 'Darwin 25.2.0', -1)
    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    await sim.settle()
    expect(sim.shown.lines).toEqual([`orders: no terminal could be started. Start it by hand: ${SCRIPT}`])
    expect(sim.office.input().runtime.opening).toEqual({})
  })

  test('no window reports back: told once after 60 s, and after ten minutes the seat is the office’s again', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    await sim.office.open('orders')
    await sim.pass(55 * SECOND)
    expect(sim.shown.lines).toEqual([])
    await sim.pass(10 * SECOND)
    expect(sim.shown.lines).toEqual([`orders: no window reported back. Start it by hand: ${SCRIPT}`])
    expect(sim.shown.toasts).toHaveLength(1)
    await sim.pass(5 * MINUTE)
    expect(sim.shown.lines).toHaveLength(1)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window opening' })

    await sim.pass(5 * MINUTE)
    expect(sim.office.input().runtime.opening).toEqual({})
    expect(sim.row('orders').phase).toBe('idle')

    // Asked for again, it is said again.
    await sim.office.open('orders')
    await sim.pass(65 * SECOND)
    expect(sim.shown.lines).toHaveLength(2)
  })

  test('a window that opened and was closed again between two looks: nobody waits for it, and mail wakes the seat', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    // The beat its last window left does not count for this one.
    await beats(sim, 'orders', false)
    await sim.pass(5 * SECOND)
    await sim.office.open('orders')
    await sim.pass(5 * SECOND)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window opening' })

    await beats(sim, 'orders', false)
    await sim.pass(5 * SECOND)
    expect(sim.office.input().runtime.opening).toEqual({})

    await order(sim)
    await sim.settle()
    expect(sim.woke('orders')[0]).toBe('m1')
    await sim.pass(65 * SECOND)
    expect(sim.shown.lines).toEqual([])
  })

  test('`/crew run <name>` ends the wait for a window, and the seat is started', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    await sim.office.open('orders')
    await sim.settle()
    await order(sim)
    await sim.settle()
    expect(sim.sys.spawned).toEqual([])
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window opening · 1 waiting' })

    expect(await sim.office.run('orders')).toBe('orders: running')
    await sim.settle()
    expect(sim.woke('orders')[0]).toBe('m1')
  })

  test('Linux under Windows: no terminal is started and the script’s path is the answer', async () => {
    const sim = await simOf({ members: ['orders'] })
    const ran = machine(sim, 'Linux 5.15.153.1-microsoft-standard-WSL2')

    expect(await sim.office.open('orders')).toBe(`${OPEN_DIR}/orders.sh`)
    await sim.settle()
    expect(ran).toEqual([])
    expect(sim.sys.files.get(`${OPEN_DIR}/orders.sh`)).toStartWith('#!/bin/sh\n')
    expect(sim.office.input().runtime.opening).toEqual({})
  })

  test('crew.json `terminal` is started in place of the platform’s own way', async () => {
    const sim = await simOf({ members: ['orders'] })
    const ran = machine(sim, 'Linux 6.8.0')

    await saveCrew(sim.sys, OFFICE, { ...sim.crew(), terminal: ['kitty', '--directory', '{dir}', '{script}', '{name}'] })
    sim.sys.clock.now += SECOND
    expect(await sim.office.open('orders')).toBe('orders: opening its window')
    await sim.settle()
    expect(ran).toEqual([{ argv: ['kitty', '--directory', OPEN_DIR, `${OPEN_DIR}/orders.sh`, 'orders'], cwd: OPEN_DIR, timeoutMs: 5000 }])
  })
})

describe('the window scripts are kept right', () => {
  test('written at hire, again at a changed setting, and at an office’s start when the text differs', async () => {
    const sim = await simOf()
    const ran = machine(sim)

    expect(await sim.office.hire({ path: '/code/orders', cwd: '/code' })).toStartWith('hired orders')

    const first = sim.sys.files.get(SCRIPT) ?? ''

    expect(first).toContain(`--session-id '${sim.member('orders').sessionId}'`)
    expect(first).not.toContain("--model 'opus'")

    expect(await sim.office.set('orders', ['model=opus'])).toStartWith('orders: opus')
    expect(sim.sys.files.get(SCRIPT)).toContain("--model 'opus'")

    // Somebody changed the file while no office ran; one that is right is left alone.
    const right = sim.sys.files.get(SCRIPT) ?? ''

    sim.sys.files.set(SCRIPT, first)
    await sim.restart()
    expect(sim.sys.files.get(SCRIPT)).toBe(right)

    const writes = sim.sys.logs.length

    await sim.restart()
    expect(sim.sys.files.get(SCRIPT)).toBe(right)
    expect(sim.sys.logs.slice(writes).filter(line => line.includes('window script'))).toEqual([])
    // No terminal was started by any of it.
    expect(ran).toEqual([])
  })

  test('the manager’s session is fullscreen: its settings file says so and the window is started with it', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    sim.knobs.fullscreen = true
    await sim.office.open('orders')
    await sim.settle()

    expect(sim.sys.files.get(SETTINGS)).toContain('"tui": "fullscreen"')
    expect(sim.sys.files.get(SCRIPT)).toContain(` --settings '${SETTINGS}' `)
  })

  test('the layout becomes known after the office started (the session’s first command): the scripts are written again with it', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    await sim.restart()
    expect(sim.sys.files.get(SETTINGS)).not.toContain('fullscreen')

    sim.knobs.fullscreen = true
    await sim.tick(5 * SECOND)
    expect(sim.sys.files.get(SCRIPT)).toContain(` --settings '${SETTINGS}' `)
    expect(sim.sys.files.get(SETTINGS)).toContain('"tui": "fullscreen"')
  })

  test('a machine that cannot be told (no `uname`) gets no script, and the hire stands', async () => {
    const sim = await simOf()

    expect(await sim.office.hire({ path: '/code/orders', cwd: '/code' })).toStartWith('hired orders')
    expect([...sim.sys.files.keys()].filter(path => path.startsWith(OPEN_DIR))).toEqual([])
    expect(sim.crew().members.map(one => one.name)).toEqual(['orders'])

    const seated = await simOf({ members: ['orders'] })

    expect(await seated.office.open('orders')).toBe('orders: no window script: cannot tell which kind of machine this is (`uname` fails)')
  })
})

describe('an open window is known by its beat', () => {
  test('a window that came and was closed again between two looks: nothing is waited for, and the mail goes out', async () => {
    const sim = await simOf({ members: ['orders'] })

    machine(sim)
    // The beat of the window before says nothing about this one.
    await beats(sim, 'orders', false)
    await sim.tick(SECOND)
    await sim.office.open('orders')
    await sim.settle()
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'opening' })
    sim.sys.clock.now += SECOND
    await beats(sim, 'orders', true)
    await beats(sim, 'orders', false)
    await sim.tick(5 * SECOND)
    expect([sim.office.input().runtime.opening, sim.office.input().runtime.windows]).toEqual([{}, {}])
    await order(sim)
    await sim.pass(MINUTE)
    expect(sim.sys.spawned.length).toBeGreaterThan(0)
    expect(await sim.office.open('orders')).toBe('orders: opening its window')
  })

  test('a fresh beat turns `opening` into an open window; the seat is not run and no session check is made for it; a beat that goes stale gives the seat back', async () => {
    const sim = await simOf({ members: ['orders'] })
    let agents = 0

    machine(sim)
    sim.knobs.onAgents = () => void (agents += 1)
    await sim.office.open('orders')
    await sim.settle()
    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(sim.office.input().runtime.opening).toEqual({})
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })

    await order(sim)
    await sim.settle()

    const asked = agents

    // The session keeps its beat every 30 s; the mail waits behind it.
    for (let n = 0; n < 4; n++) {
      await beats(sim, 'orders')
      await sim.pass(30 * SECOND)
    }

    expect(sim.sys.spawned).toEqual([])
    expect(agents).toBe(asked)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open · 1 waiting', pending: 1 })
    expect(sim.shown.lines).toEqual([])

    // The console is closed without a word: 90 s later the window is forgotten by itself.
    await sim.pass(95 * SECOND)
    await sim.settle()
    expect(sim.office.input().runtime.windows).toEqual({})
    expect(sim.woke('orders')[0]).toBe('m1')
  })

  test('a window the boss started by hand (the script, a double click) is known the same way; one that says it left is closed at once', async () => {
    const sim = await simOf({ members: ['orders'] })

    // Another conversation id (he typed /clear there): an open window all the same.
    await beats(sim, 'orders', true, 'cccccccc-0000-4000-8000-000000000000')
    await sim.tick(5 * SECOND)
    expect(sim.row('orders')).toMatchObject({ phase: 'elsewhere', note: 'window open' })

    await beats(sim, 'orders', false)
    await sim.tick(5 * SECOND)
    expect(sim.row('orders').phase).toBe('idle')
  })
  test('an office that loses the folder to another terminal forgets the windows it knew: its pane shows the books, and it looks at its slow pace', async () => {
    const sim = await simOf({ members: ['orders'] })
    const first = sim.office

    await beats(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(first.view().rows.find(row => row.name === 'orders')?.note).toBe('window open')

    // The first terminal hangs for a while; a second one finds a stale beat and takes the folder.
    sim.sys.clock.now += MINUTE
    await beats(sim, 'orders')

    const second = await sim.another('another-session:1')

    first.kick()
    await sim.rest()
    expect(first.view().halted).toBe('the office is running in another terminal')
    expect(first.input().runtime.windows).toEqual({})
    expect(first.view().rows.find(row => row.name === 'orders')?.note).not.toBe('window open')
    expect(second.office.input().runtime.windows).toEqual({ orders: 'open' })
  })
})

describe('what the boss did in a member’s window (its lines)', () => {
  test('taken in order: the cursor moves, the spend is booked as `window` with the session’s total, the context is kept', async () => {
    const sim = await simOf({ members: ['orders'] })

    await beats(sim, 'orders')

    const first = await turnOf(sim, 'orders', { usd: 0.1, total: 0.1 })

    sim.sys.clock.now += SECOND

    // The session's total holds 5 cents the turn does not name (a compaction typed there): found as unseen.
    const second = await turnOf(sim, 'orders', { usd: 0.2, total: 0.35, context: 41_000, window: 180_000 })

    await sim.tick(5 * SECOND)

    expect(sim.host().windows).toEqual({ orders: second.n })
    expect(second.n).toBeGreaterThan(first.n)
    expect(await booked(sim)).toEqual(['orders window 10', 'orders window 20', 'orders unseen 5'])
    expect((await logOf(sim))[0]).toMatchObject({ kind: 'window', works: [], model: 'claude-sonnet-5', in: 100, out: 20 })
    expect(cents(sim.host().spend.seats.orders)).toBe(35)
    expect(sim.host().seats.orders).toMatchObject({ sessionUsd: 0.35, contextTokens: 41_000, contextWindow: 180_000 })

    // On disk too, and a second look books nothing twice.
    const disk = await loadHost(sim.sys, OFFICE)

    expect(disk.state === 'ok' ? disk.host.windows : undefined).toEqual({ orders: second.n })
    await sim.pass(MINUTE)
    expect(await booked(sim)).toHaveLength(3)

    // The session's next rewrite drops what the office booked; its new line is taken alone.
    sim.sys.clock.now += SECOND
    await turnOf(sim, 'orders', { usd: 0.05, total: 0.4 })
    expect(sim.sys.files.get(`${OFFICE}/.crew/window/orders.jsonl`)?.trim().split('\n')).toHaveLength(1)
    await sim.tick(5 * SECOND)
    expect(await booked(sim)).toEqual(['orders window 10', 'orders window 20', 'orders unseen 5', 'orders window 5'])
  })

  test('a line of another month goes to that month’s log only', async () => {
    const sim = await simOf({ members: ['orders'] })

    await turnOf(sim, 'orders', { ts: Date.UTC(2026, 9, 31, 23, 0, 0), usd: 0.3, total: 0.3 })
    await sim.tick(5 * SECOND)

    expect(await booked(sim, '2026-10')).toEqual(['orders window 30'])
    expect(await booked(sim, '2026-11')).toEqual([])
    expect(sim.host().spend).toEqual({ month: '2026-11', seats: {} })
    // All-time, it is the seat's.
    expect(cents(sim.host().seats.orders?.costUsd)).toBe(30)
  })

  test('a turn ended there, so the conversation exists: a member that never ran is `started`', async () => {
    const sim = await simOf()

    machine(sim)
    await sim.office.hire({ path: '/code/orders', cwd: '/code' })
    // Its onboarding order waits behind the window the boss opened first.
    await beats(sim, 'orders')
    await sim.settle()
    expect(sim.member('orders').started).toBe(false)

    await turnOf(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(sim.member('orders').started).toBe(true)
    expect(sim.sys.spawned).toEqual([])
  })

  test('a line of a conversation that is not the member’s (he typed /clear there) books its own cost and leaves the kept total alone', async () => {
    const sim = await simOf({ members: ['orders'] })

    await turnOf(sim, 'orders', { usd: 0.2, total: 0.2 })
    await sim.tick(5 * SECOND)
    await turnOf(sim, 'orders', { sessionId: 'cccccccc-0000-4000-8000-000000000000', usd: 0.05, total: 0.05, context: 2000, window: 1_000_000 })
    await sim.tick(5 * SECOND)

    expect(await booked(sim)).toEqual(['orders window 20', 'orders window 5'])
    expect(sim.host().seats.orders?.sessionUsd).toBe(0.2)
    // Nor is its size this seat's: the row shows the conversation the seat has.
    expect(sim.host().seats.orders).toMatchObject({ contextTokens: 30_000, contextWindow: 200_000 })
  })
})

describe('the note to the manager about work the boss did with a member himself', () => {
  test('a turn that changed nothing makes none; one that did makes one that waits: no hand-over, however long', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    await turnOf(sim, 'orders')
    await sim.tick(5 * SECOND)
    expect(notes(sim)).toEqual([])

    await turnOf(sim, 'orders', { changed: true, text: 'Added the retry.', branch: 'crew/orders/direct', commit: '1a2b3c4', files: 0 })
    await sim.tick(5 * SECOND)
    expect(notes(sim)).toEqual(['orders worked with the boss directly (1 turn): Added the retry. · branch crew/orders/direct, commit 1a2b3c4'])
    expect((await readOutbox(sim.sys, OFFICE, 'office', [DAY])).at(-1)).toMatchObject({ from: 'office', to: MANAGER, kind: 'notice', ride: true })

    await sim.pass(30 * MINUTE)
    expect(sim.handed).toEqual([])
    expect(notes(sim)).toHaveLength(1)
    // Outside every count: the day's budget has not moved.
    expect(sim.host().ledger.scopes[`day:${DAY}`]?.total ?? 0).toBe(0)
  })

  test('one note per seat waits: a newer one takes its place and counts its turns; it rides on the boss’s next prompt under its own heading', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await turnOf(sim, 'orders', { changed: true, text: 'Added the retry.', files: 2, branch: 'main', commit: 'aaaaaaa' })
    await sim.tick(5 * SECOND)
    await turnOf(sim, 'payments', { changed: true, text: 'Renamed the queue.' })
    await sim.tick(5 * SECOND)
    await turnOf(sim, 'orders', { changed: true, text: 'And its test.', files: 0, branch: 'main', commit: 'bbbbbbb' })
    await turnOf(sim, 'orders', { changed: true, text: 'Tidied up.', files: 0, branch: 'main', commit: 'ccccccc' })
    await sim.tick(5 * SECOND)

    expect(notes(sim)).toEqual(['payments worked with the boss directly (1 turn): Renamed the queue. · files changed', 'orders worked with the boss directly (3 turns): Tidied up. · branch main, commit ccccccc'])

    const blocks = await sim.boss()

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toStartWith('Work the boss did with a member directly\n\n#o')
    expect(blocks[0]).toContain('  payments worked with the boss directly (1 turn): Renamed the queue. · files changed')
    expect(blocks[0]).toContain('  orders worked with the boss directly (3 turns): Tidied up. · branch main, commit ccccccc')
    await sim.settle()
    expect(notes(sim)).toEqual([])

    // What he does there afterwards is a new note: the one that was handed over is not counted again.
    await turnOf(sim, 'orders', { changed: true, text: 'One more.' })
    await sim.tick(5 * SECOND)
    expect(notes(sim)).toEqual(['orders worked with the boss directly (1 turn): One more. · files changed'])
  })

  test('it goes with the next hand-over, under its own heading and outside the count of messages', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const gate = latch()

    sim.script('orders', async run => {
      await gate.opened
      await run.send({ kind: 'report', status: 'blocked', text: 'No credentials.' })
    })
    await order(sim)
    await sim.until(() => sim.sys.spawned.length === 1, 'the run of orders')

    // While orders works, the boss talks to payments in its window.
    await turnOf(sim, 'payments', { changed: true, text: 'Renamed the queue.' })
    await sim.tick(5 * SECOND)
    expect(notes(sim)).toHaveLength(1)
    expect(sim.handed).toEqual([])

    gate.open()
    await sim.settle()

    expect(sim.handed).toHaveLength(1)
    expect(sim.handed[0]?.frame).toStartWith('[crew] 1 message\n\n#or1 report from orders')
    expect(sim.handed[0]?.frame).toContain('\n\n[crew] Work the boss did with a member directly\n\n#o1 notice from office\n  payments worked with the boss directly (1 turn): Renamed the queue. · files changed')
    expect(notes(sim)).toEqual([])
  })

  test('an office that starts again reads the note and the cursor from the books: the note still rides, nothing is booked twice', SLOW, async () => {
    const sim = await simOf({ members: ['orders'] })

    await turnOf(sim, 'orders', { changed: true, text: 'Added the retry.' })
    await sim.tick(5 * SECOND)

    const before = await booked(sim)
    const cursor = sim.host().windows.orders

    await sim.restart()
    await sim.pass(30 * MINUTE)

    expect(notes(sim)).toEqual(['orders worked with the boss directly (1 turn): Added the retry. · files changed'])
    expect(sim.handed).toEqual([])
    expect(await booked(sim)).toEqual(before)
    expect(sim.host().windows.orders).toBe(cursor)
  })

  test('an office that died between the note’s write and the books’ save writes it again at its next start: one note waits', async () => {
    const sim = await simOf({ members: ['orders'] })
    const books = (await sim.sys.read(sim.paths.hostFile)) ?? ''

    await turnOf(sim, 'orders', { changed: true, text: 'Added the retry.' })
    await sim.tick(5 * SECOND)
    expect(notes(sim)).toHaveLength(1)

    // Killed before the save: the note is in the office's outbox, the cursor and the queue are as they were.
    sim.sys.clock.now += MINUTE
    await sim.sys.write(sim.paths.hostFile, books)
    await turnOf(sim, 'orders', { changed: true, text: 'And its test.' })

    const next = await sim.another('another-session:1')

    expect(next.office.view().halted).toBe('')
    expect((next.office.input().host.pending[MANAGER] ?? []).filter(env => env.ride === true).map(env => env.text)).toEqual(['orders worked with the boss directly (2 turns): And its test. · files changed'])
  })

  test('only the office writes `ride`: on a line of a member’s outbox it is not read', async () => {
    const sim = await simOf({ members: ['orders'] })
    const line = { id: 'or1', n: 1, ts: NOON, from: 'orders', to: 'manager', kind: 'report', status: 'partial', work: 'W-1', text: 'half', ride: true }

    await sim.sys.write(sim.paths.outboxFile('orders', DAY), `${JSON.stringify(line)}\n`)
    expect((await readOutbox(sim.sys, OFFICE, 'orders', [DAY]))[0]).toEqual({ id: 'or1', n: 1, ts: NOON, from: 'orders', to: 'manager', kind: 'report', status: 'partial', work: 'W-1', text: 'half' })
  })
})

describe('the timer while a window is open', () => {
  test('a look every 5 s, however long nothing else moves; 15 s again once the window is gone', async () => {
    const fake = fakeSys({ home: HOME, files: { '/code/orders/go.mod': 'module orders\n' } })
    const timers: { at: number; wake: () => void }[] = []
    const slept: number[] = []
    const sys: Sys = {
      ...fake,
      sleep: ms =>
        new Promise<void>(resolve => {
          slept.push(ms)
          timers.push({ at: fake.clock.now + ms, wake: resolve })
        }),
    }
    const flush = async (): Promise<void> => {
      for (let n = 0; n < 3000; n++) await Promise.resolve()
    }
    const advance = async (ms: number): Promise<void> => {
      const end = fake.clock.now + ms

      for (;;) {
        await flush()

        const due = timers.filter(timer => timer.at <= end).sort((a, b) => a.at - b.at)[0]

        if (due === undefined) break

        timers.splice(timers.indexOf(due), 1)
        fake.clock.now = Math.max(fake.clock.now, due.at)
        due.wake()
      }

      fake.clock.now = end
      await flush()
    }
    const made = addMember(newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON), { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE, protect: [PLUGIN_ROOT], home: HOME, sessionId: '11111111-1111-4111-8111-111111111111', now: NOON })

    if ('error' in made) throw new Error(made.error)

    await saveCrew(fake, OFFICE, made.crew)
    fake.onExec(argv => (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: argv[0] === 'uname' ? 1 : 0, stdout: '[]', stderr: '' }))

    const office = createOffice({ sys, office: OFFICE, pluginRoot: PLUGIN_ROOT, nonce: 'manager-session@1', sessionId: async () => 'mmmmmmmm-0000-4000-8000-000000000000', submit: async () => undefined, ui: { changed: () => undefined, toast: () => undefined, notify: () => undefined, line: () => undefined } })

    await office.start()
    await advance(5 * MINUTE)
    expect(slept.at(-1)).toBe(15_000)

    // The window keeps its beat; the office watches it at 5 s.
    for (let n = 0; n < 12; n++) {
      await writeBeat(fake, OFFICE, 'orders', { sessionId: '11111111-1111-4111-8111-111111111111', at: fake.clock.now, open: true })
      await advance(30 * SECOND)
    }

    expect(slept.slice(-6)).toEqual([5000, 5000, 5000, 5000, 5000, 5000])

    await writeBeat(fake, OFFICE, 'orders', { sessionId: '11111111-1111-4111-8111-111111111111', at: fake.clock.now, open: false })
    await advance(5 * MINUTE)
    expect(slept.at(-1)).toBe(15_000)
    office.stop()
  })
})
