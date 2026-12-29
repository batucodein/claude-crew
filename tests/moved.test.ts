import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { COPY_SESSION, MANAGER_TOOLS, MEMBER_TOOLS } from '../src/core/frames'
import { kitFile } from '../src/core/kit'
import type { CrewFile, WindowBeat } from '../src/core/types'
import { beatKey } from '../src/core/window'
import { jobOf } from '../src/io/job'
import { loadCrew, loadHost, officePaths, saveCrew } from '../src/io/office'
import { rowFile } from '../src/io/registry'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { processOn } from './helpers/reload'
import type { Load, Process } from './helpers/reload'
import { withRights } from './helpers/rights'
import { SLOW } from './helpers/slow'

// A conversation that moves (PROTOCOL 1 and 14): the left arrow at an empty prompt takes it out of its terminal and into
// a background session. Played by hand as it was measured with Claude Code 2.1.357 on macOS: the old process goes on and
// draws nowhere, with no event; the conversation goes on in a new process with a new id, whose folder of the engine's
// names the old one; and a spare process starts beside it, with the mod loaded, which nobody ever sees.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const PATHS = officePaths(OFFICE)
const JOBS = `${HOME}/.claude/jobs`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const NEXT = 'dddddddd-0000-4000-8000-000000000004'
const SPARE = 'eeeeeeee-0000-4000-8000-000000000005'
const LOOKS_ON = 'the office is running in another terminal'
const TOOLS_OF_MANAGER = MANAGER_TOOLS.map(spec => spec.name)
const TOOLS_OF_MEMBER = MEMBER_TOOLS.map(spec => spec.name)

const rowPath = (key: string): string => `${HOME}/.crew/registry/${rowFile(key)}`
const row = (sys: FakeSys, key: string): unknown => {
  const text = sys.files.get(rowPath(key))

  return text === undefined ? undefined : (JSON.parse(text) as { value?: unknown }).value
}
const setRow = (sys: FakeSys, key: string, value: unknown): void => void sys.files.set(rowPath(key), `${JSON.stringify({ key, value })}\n`)
const officeBeat = (sys: FakeSys): { nonce: string; beat: number } => row(sys, `office:${OFFICE}`) as { nonce: string; beat: number }
const windowBeat = (sys: FakeSys): WindowBeat => row(sys, beatKey(OFFICE, 'orders')) as WindowBeat
const crewOf = async (sys: FakeSys): Promise<CrewFile> => {
  const got = await loadCrew(sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no crew.json')

  return got.crew
}
const crew = async (load: Load, args: string): Promise<string> => ((await load.raise('command.run', { command: 'crew', args, origin: { kind: 'composer' } })) as { text?: string }).text ?? ''

/** A machine with the shop on it. A member's run never ends by itself; `ended`: whose runs were ended, in order. */
async function machine(): Promise<{ sys: FakeSys; ended: string[] }> {
  const sys = fakeSys({ now: NOON, home: HOME, files: { '/code/orders/go.mod': 'module orders\n', [`${OFFICE}/manager/.keep`]: '', [`${OFFICE}/members/.keep`]: '' } })
  const made = addMember(newCrew('shop', SID, NOON), { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE, protect: [], sessionId: SID_ORDERS, now: NOON })
  const ended: string[] = []

  if ('error' in made) throw new Error(made.error)

  sys.onExec(argv => (argv.includes('--version') ? { code: 0, stdout: '2.1.357 (Claude Code)\n', stderr: '' } : argv.includes('agents') ? { code: 0, stdout: '[]', stderr: '' } : { code: 1, stdout: '', stderr: '' }))
  sys.onSpawn(async (req, child) => {
    await child.stopped
    ended.push(req.env.CREW_SEAT ?? '')

    return { stdout: [], code: null }
  })
  await saveCrew(sys, OFFICE, { ...made.crew, members: made.crew.members.map(one => ({ ...one, started: true })) })
  setRow(sys, `seat:${SID}`, { office: OFFICE, seat: 'manager' })
  setRow(sys, `seat:${SID_ORDERS}`, { office: OFFICE, seat: 'orders' })

  return { sys, ended }
}

const manager = (sys: FakeSys, more: Partial<Parameters<typeof processOn>[1]> = {}): Process => processOn(sys, { id: SID, cwd: `${OFFICE}/manager`, ...more })
const window = (sys: FakeSys, more: Partial<Parameters<typeof processOn>[1]> = {}): Process => processOn(sys, { id: SID_ORDERS, cwd: '/code/orders', ...more })

/** The engine's folder of a background session. `from`: what `state.json` in it says; undefined: there is no such file. */
function job(sys: FakeSys, id: string, from?: unknown): { id: string; env: Record<string, string> } {
  const folder = `${JOBS}/${id.slice(0, 8)}`

  if (from !== undefined) sys.files.set(`${folder}/state.json`, typeof from === 'string' && !from.includes('{') ? JSON.stringify({ state: 'working', sessionId: id, movedFromSessionId: from }) : String(from))

  return { id, env: { CLAUDE_JOB_DIR: folder } }
}

/** Time passes for all of them, half a second at a time. Answers how long it took until `until` held. */
async function pass(sys: FakeSys, ms: number, processes: Process[], until?: () => boolean): Promise<number> {
  const from = sys.clock.now

  while (sys.clock.now - from < ms) {
    sys.clock.now += 500
    for (const one of processes) await one.advance(0)
    if (until?.() === true) break
  }

  return sys.clock.now - from
}

/** The left arrow: the process draws nowhere from now on, and its conversation goes on in another one. */
async function moves(sys: FakeSys, one: Process, cwd: string, id: string = NEXT, env: Record<string, string> = {}, fixed: string[] = []): Promise<{ moved: Process; load: Load }> {
  const made = job(sys, id, one.session.id)
  const moved = processOn(sys, { id: made.id, cwd, env: { ...env, ...made.env }, fixed })

  one.session.surfaces = []
  moved.session.turns = 3

  const load = await moved.load()

  await moved.settle()

  return { moved, load }
}

const TURN = (id: string): string => `${id}:turn`
/** A turn the boss typed. */
async function turn(load: Load, one: Process, text = 'hello'): Promise<void> {
  await load.raise('turn.start', { turnId: TURN(text), text })
  await one.settle()
  await load.raise('turn.complete', { turnId: TURN(text), answer: 'ok', usage: { input_tokens: 1, output_tokens: 1 } })
  await one.settle()
}

/** The manager's model opens a work item and orders `orders` in it. */
async function order(load: Load, one: Process): Promise<void> {
  const call = async (tool: string, input: Record<string, unknown>): Promise<string> => ((await load.raise('tool.call', { tool: `mcp__crew__${tool}`, tool_use_id: tool, ...input })) as { result: string }).result

  await load.raise('turn.start', { turnId: 'order', text: 'order it' })
  expect(await call('work', { action: 'open', title: 'checkout' })).toContain('W-1 opened')
  expect(await call('send', { kind: 'order', to: 'orders', work: 'W-1', text: 'Build it.' })).toContain('sent #m')
  await load.raise('turn.complete', { turnId: 'order', answer: 'ok', usage: { input_tokens: 1, output_tokens: 1 } })
  await one.settle()
}

describe('the engine’s folder of a background session', () => {
  test('it is this session’s when it bears the beginning of its id; where the conversation came from is read from state.json', async () => {
    const { sys } = await machine()
    const { env } = job(sys, NEXT, SID)
    const folder = env.CLAUDE_JOB_DIR

    expect(await jobOf(sys, folder, NEXT)).toEqual({ from: SID })
    // A terminal of its own; a program a background session started; a folder whose name says nothing.
    expect(await jobOf(sys, undefined, NEXT)).toBe(undefined)
    expect(await jobOf(sys, folder, SID)).toBe(undefined)
    expect(await jobOf(sys, '', NEXT)).toBe(undefined)
    expect(await jobOf(sys, `${JOBS}/dd`, NEXT)).toBe(undefined)
    expect(await jobOf(sys, `C:\\Users\\b\\.claude\\jobs\\${NEXT.slice(0, 8)}`, NEXT)).toEqual({})
  })

  test('what cannot be read says that nothing was moved', async () => {
    const { sys } = await machine()

    for (const text of [undefined, '{"movedFromSessionId": ', '{"movedFromSessionId": 7}', '{"movedFromSessionId": ""}', `{"movedFromSessionId": "${NEXT}"}`, '{"state":"working"}']) {
      sys.files.delete(`${JOBS}/${NEXT.slice(0, 8)}/state.json`)
      expect(await jobOf(sys, job(sys, NEXT, text).env.CLAUDE_JOB_DIR, NEXT), String(text)).toEqual({})
    }
  })
})

describe('the manager’s conversation moves to a background session', () => {
  test('after minutes in which nothing moved: the old office gives the folder up after two looks, and the moved session has it well within 15 s', async () => {
    const { sys } = await machine()
    const one = manager(sys)

    await one.load()
    await one.settle()
    await pass(sys, 5 * 60_000, [one])

    const { nonce } = officeBeat(sys)
    const { moved, load } = await moves(sys, one, `${OFFICE}/manager`)

    // It looks on for now, as the manager's session: guard, tools, view only.
    expect(load.tools).toEqual(TOOLS_OF_MANAGER)
    expect(await crew(load, 'status')).toContain(LOOKS_ON)
    expect(officeBeat(sys).nonce).toBe(nonce)

    const took = await pass(sys, 40_000, [one, moved], () => officeBeat(sys).nonce !== nonce)

    expect(took).toBeLessThan(10_000)
    expect(await crew(load, 'status')).not.toContain(LOOKS_ON)
    // Nobody else beats from here on, and the old one says nothing.
    await pass(sys, 60_000, [one, moved], () => officeBeat(sys).nonce === nonce)
    expect(officeBeat(sys).nonce).not.toBe(nonce)
    expect(await crew(load, 'allow orders push')).toContain('orders may now')
  })

  test('a member at work: its run is ended before the folder is free, the old office writes no book after that, and the moved one settles the run once', async () => {
    const { sys, ended } = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()
    await order(old, one)
    await pass(sys, 4000, [one])
    expect(sys.spawned.map(req => req.env.CREW_SEAT)).toEqual(['orders'])
    expect(ended).toEqual([])

    const { nonce } = officeBeat(sys)
    const { moved, load } = await moves(sys, one, `${OFFICE}/manager`)
    let freed: string[] | undefined

    await pass(sys, 20_000, [one, moved], () => {
      if (freed === undefined && (officeBeat(sys).beat === 0 || officeBeat(sys).nonce !== nonce)) freed = [...ended]

      return officeBeat(sys).nonce !== nonce
    })
    expect(freed).toEqual(['orders'])

    const wrote = one.writes.length
    const books = await loadHost(sys, OFFICE)

    expect(books.state === 'ok' ? [books.host.inflight, books.host.seats.orders?.attempts, books.host.seats.orders?.lastError] : []).toEqual([{}, 1, 'the office stopped during its run'])

    // It is started again by the moved one, and by nobody else.
    await pass(sys, 60_000, [one, moved])
    expect(one.writes.slice(wrote)).toEqual([])
    expect(sys.spawned.map(req => req.env.CREW_SEAT)).toEqual(['orders', 'orders'])
    expect(await crew(load, 'status')).toContain('orders · working')
  })

  test('a run that takes its time to end holds the folder up, for three seconds and no longer; and once it was given up, no process is ended that carries a member’s mark', async () => {
    for (const dies of [true, false]) {
      const { sys } = await machine()
      const { spawn } = sys
      let die = (): void => undefined
      const dead = new Promise<void>(resolve => (die = resolve))

      sys.spawn = req => {
        const child = spawn(req)

        return { ...child, exit: child.exit.then(async end => (await dead, end)) }
      }

      const one = manager(sys)
      const old = await one.load()

      await one.settle()
      await order(old, one)
      await pass(sys, 4000, [one])
      expect(sys.spawned).toHaveLength(1)
      one.session.surfaces = []
      await pass(sys, 20_000, [one], () => sys.logs.some(line => line.includes('nobody sees this session')))
      await pass(sys, 2000, [one])
      expect(officeBeat(sys).beat).toBeGreaterThan(0)
      if (dies) die()
      await pass(sys, dies ? 500 : 1500, [one])
      expect(officeBeat(sys).beat, String(dies)).toBe(0)

      // The marks are the next office's from here on: whatever still comes to this one looks at nothing.
      const ran = sys.execs.length

      die()
      await turn(old, one, 'late')
      await pass(sys, 10_000, [one])
      expect(sys.execs.slice(ran)).toEqual([])
    }
  })

  test('the seat in crew.json follows with the first turn there and not before: until then the engine has the conversation nowhere on disk', async () => {
    const { sys } = await machine()
    const one = manager(sys)

    await one.load()
    await one.settle()

    const { moved, load } = await moves(sys, one, `${OFFICE}/manager`)

    await pass(sys, 15_000, [one, moved])
    expect((await crewOf(sys)).manager.sessionId).toBe(SID)
    expect(row(sys, `seat:${NEXT}`)).toEqual({ office: OFFICE, seat: 'manager', moved: SID })
    await turn(load, moved)
    expect((await crewOf(sys)).manager.sessionId).toBe(NEXT)
  })

  test('moved in the middle of a turn, which goes on there: the seat follows with the turn’s end, whose start nobody heard there; also when it ends before the folder is free', async () => {
    for (const early of [false, true]) {
      const { sys } = await machine()
      const one = manager(sys)

      await one.load()
      await one.settle()
      one.session.surfaces = []

      const moved = processOn(sys, { cwd: `${OFFICE}/manager`, ...job(sys, NEXT, SID) })

      moved.session.running = true

      const load = await moved.load()

      if (!early) await pass(sys, 15_000, [one, moved])
      expect((await crewOf(sys)).manager.sessionId).toBe(SID)
      moved.session.running = false
      await load.raise('turn.complete', { turnId: 't', answer: 'ok', usage: { input_tokens: 1, output_tokens: 1 } })
      await moved.settle()
      if (early) await pass(sys, 15_000, [one, moved])
      expect((await crewOf(sys)).manager.sessionId, String(early)).toBe(NEXT)
    }
  })

  test('it is the same conversation: what it has read is not given to it again, and its spend is counted on', async () => {
    const { sys } = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()
    // Its first prompt: what the crew's memory had for it is read.
    await old.raise('prompt.submit', { text: 'hello', origin: { kind: 'composer' } }, { text: 'hello' })
    one.session.usd = 1
    await turn(old, one, 'first')
    one.session.usd = 1.5
    await turn(old, one, 'second')

    const { moved, load } = await moves(sys, one, `${OFFICE}/manager`)

    await pass(sys, 15_000, [one, moved])
    // The engine's running total goes on: a turn that costs a quarter more.
    moved.session.usd = 1.5
    await load.raise('turn.start', { turnId: 't', text: 'third' })
    await moved.settle()
    moved.session.usd = 1.75
    await load.raise('turn.complete', { turnId: 't', answer: 'ok', usage: { input_tokens: 1, output_tokens: 1 } })
    await moved.settle()

    const books = await loadHost(sys, OFFICE)

    expect(books.state === 'ok' ? [books.host.seats.manager?.sessionId, books.host.seats.manager?.sessionUsd, books.host.seats.manager?.costUsd] : []).toEqual([NEXT, 1.75, 0.75])
    expect(books.state === 'ok' ? books.host.briefed.map(entry => entry.split(' ')[0]) : []).toEqual([NEXT])
    expect(books.state === 'ok' ? books.host.seats.manager?.notesSeen?.sessionId : '').toBe(NEXT)
  })

  test('the moved session loads the code anew: it is the manager still, also when the engine’s note is gone, before it has the folder and after', async () => {
    const { sys } = await machine()
    const one = manager(sys)

    await one.load()
    await one.settle()

    const { moved } = await moves(sys, one, `${OFFICE}/manager`)

    sys.files.set(`${JOBS}/${NEXT.slice(0, 8)}/state.json`, '{"state":"working"}')
    expect((await moved.load()).tools).toEqual(TOOLS_OF_MANAGER)
    await pass(sys, 15_000, [one, moved])

    const again = await moved.load()

    await moved.settle()
    expect(again.tools).toEqual(TOOLS_OF_MANAGER)
    expect(await crew(again, 'status')).not.toContain(LOOKS_ON)
  })

  test('a second terminal that only looked on moves: it has no row in the registry, and the moved one takes what it had by the folder', async () => {
    const { sys } = await machine()
    const one = manager(sys)
    const second = manager(sys, { id: 'bbbbbbbb-0000-4000-8000-000000000002' })

    await one.load()
    await one.settle()
    await second.load()
    await second.settle()

    const { nonce } = officeBeat(sys)
    const { moved, load } = await moves(sys, second, `${OFFICE}/manager`)

    expect(load.tools).toEqual(TOOLS_OF_MANAGER)
    await pass(sys, 60_000, [one, second, moved])
    // The first one is seen by somebody: it keeps the folder.
    expect(officeBeat(sys).nonce).toBe(nonce)

    // And the hidden one takes no folder that is free.
    one.session.surfaces = []
    await pass(sys, 60_000, [one, second])
    expect(officeBeat(sys)).toMatchObject({ nonce, beat: 0 })
  })
})

describe('what is no move', () => {
  test('a moment without a screen changes nothing: one look that finds none', async () => {
    const { sys } = await machine()
    const one = manager(sys)

    await one.load()
    await one.settle()
    await pass(sys, 60_000, [one])

    const { nonce } = officeBeat(sys)

    for (let n = 0; n < 20; n++) {
      one.session.surfaces = []
      await pass(sys, 2000, [one])
      one.session.surfaces = ['terminal']
      await pass(sys, 3500, [one], () => officeBeat(sys).beat === 0)
      expect(officeBeat(sys).beat, `after ${n}`).toBeGreaterThan(0)
    }

    expect(officeBeat(sys).nonce).toBe(nonce)
  })

  test('a session that never had a terminal: `-p`, and one that an app draws, whose window is closed', async () => {
    for (const surfaces of [[], ['desktop']]) {
      const { sys } = await machine()
      const one = manager(sys, surfaces.length === 0 ? { interactive: false } : {})

      one.session.surfaces = surfaces

      const load = await one.load()

      await pass(sys, 20_000, [one])
      one.session.surfaces = []
      await pass(sys, 60_000, [one], () => officeBeat(sys).beat === 0)
      expect(sys.clock.now - officeBeat(sys).beat).toBeLessThan(20_000)
      expect(await crew(load, 'status')).not.toContain(LOOKS_ON)
    }
  })

  test('a hot reload and a `/clear` of a session somebody sees', async () => {
    const { sys } = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()

    const { nonce } = officeBeat(sys)

    await one.clear(old, NEXT)
    await pass(sys, 20_000, [one], () => officeBeat(sys).beat === 0)

    const fresh = await one.load()

    await pass(sys, 20_000, [one], () => officeBeat(sys).beat === 0)
    expect(officeBeat(sys)).toMatchObject({ nonce })
    expect(officeBeat(sys).beat).toBeGreaterThan(0)
    expect(await crew(fresh, 'status')).not.toContain(LOOKS_ON)
  })
})

describe('what the question costs', () => {
  test('an office at rest asks its own process every three seconds and reads its files every fifteen, as before; one that nobody sees reads none', async () => {
    const { sys } = await machine()
    const one = manager(sys)

    await one.load()
    await pass(sys, 5 * 60_000, [one])

    const { read } = sys
    const reads: number[] = []

    sys.read = path => (reads.push(sys.clock.now), read(path))
    await pass(sys, 60_000, [one])
    expect(new Set(reads).size).toBeLessThanOrEqual(5)

    one.session.surfaces = []
    await pass(sys, 20_000, [one])
    reads.length = 0
    await pass(sys, 60_000, [one])
    expect(reads).toEqual([])
  })
})

describe('the old process, which nobody sees any more', () => {
  test('the terminal comes back to it: it takes the folder again when it is free, and not before', async () => {
    const { sys } = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    const { nonce } = officeBeat(sys)

    one.session.surfaces = []
    await pass(sys, 60_000, [one])
    // Free, and nobody took it: a session nobody sees leaves it so.
    expect(officeBeat(sys)).toMatchObject({ nonce, beat: 0 })

    const other = manager(sys, { id: NEXT })
    const second = await other.load()

    await other.settle()
    one.session.surfaces = ['terminal']
    await pass(sys, 40_000, [one, other])
    expect(await crew(load, 'status')).toContain(LOOKS_ON)
    expect(await crew(second, 'status')).not.toContain(LOOKS_ON)

    await second.raise('session.end', { reason: 'other', sessionId: NEXT })
    await pass(sys, 40_000, [one])
    expect(await crew(load, 'status')).not.toContain(LOOKS_ON)
  })

  test('its terminal is closed: the folder of the moved one stays as it is', async () => {
    const { sys } = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()

    const { moved } = await moves(sys, one, `${OFFICE}/manager`)

    await pass(sys, 15_000, [one, moved])

    const last = officeBeat(sys)

    await old.raise('session.end', { reason: 'other', sessionId: SID })
    expect(officeBeat(sys)).toEqual(last)
  })

  test('it loads the code anew: it keeps no folder that is free', async () => {
    for (const cleared of [false, true]) {
      const { sys } = await machine()
      const one = manager(sys)
      const load = await one.load()

      await one.settle()
      if (cleared) await one.clear(load, NEXT)
      one.session.surfaces = []
      await pass(sys, 20_000, [one])
      await one.load()
      await pass(sys, 20_000, [one])
      expect(officeBeat(sys)).toMatchObject({ beat: 0 })
    }
  })
})

describe('the spare session the engine keeps ready', () => {
  test('it takes no seat by the folder it stands in, also when the folder is free; so does one whose note cannot be read', async () => {
    for (const note of [undefined, '{ broken', '{"state":"working"}']) {
      const { sys } = await machine()
      const spare = processOn(sys, { cwd: `${OFFICE}/manager`, ...job(sys, SPARE, note) })
      const load = await spare.load()

      await pass(sys, 60_000, [spare])
      expect(load.tools).toEqual([])
      expect(officeBeat(sys)).toBe(undefined)
      expect(row(sys, `seat:${SPARE}`)).toBe(undefined)
      expect((await crewOf(sys)).manager.sessionId).toBe(SID)
    }
  })

  test('a session in a terminal of its own that inherited the variable of another takes the seat as ever', async () => {
    const { sys } = await machine()
    const { env } = job(sys, NEXT, SID)
    const one = processOn(sys, { id: SPARE, cwd: `${OFFICE}/manager`, env })
    const load = await one.load()

    await one.settle()
    expect(load.tools).toEqual(TOOLS_OF_MANAGER)
    expect((await crewOf(sys)).manager.sessionId).toBe(SPARE)
  })
})

describe('a member’s own window moves', () => {
  /** The office is open in the manager's terminal, and the member's window in another. */
  async function open(): Promise<{ sys: FakeSys; office: Process; main: Load; own: Process; old: Load }> {
    const { sys } = await machine()
    const office = manager(sys)
    const main = await office.load()

    await office.settle()

    const own = window(sys)
    const old = await own.load()

    await pass(sys, 10_000, [office, own])
    expect(windowBeat(sys)).toEqual({ sessionId: SID_ORDERS, at: windowBeat(sys).at, open: true })

    return { sys, office, main, own, old }
  }

  test('the moved session is the member’s window at once; the old one writes no beat over it, and its end takes none away', async () => {
    const { sys, office, main, own, old } = await open()
    const { moved, load } = await moves(sys, own, '/code/orders')

    expect(load.tools).toEqual(TOOLS_OF_MEMBER)
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: true, from: SID_ORDERS })

    await pass(sys, 100_000, [office, own, moved], () => windowBeat(sys).sessionId !== NEXT || !windowBeat(sys).open)
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: true, from: SID_ORDERS })
    expect(await crew(main, 'status')).toContain('orders · elsewhere · window open')

    await old.raise('session.end', { reason: 'other', sessionId: SID_ORDERS })
    await own.settle()
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: true })
  })

  test('its guard judges there as in the window, and in the old one no tool runs once the seat has gone over', async () => {
    const { sys, office, own, old } = await open()
    const { moved, load } = await moves(sys, own, '/code/orders')
    const push = { tool: 'Bash', command: 'git push origin main', tool_use_id: 't1' }

    expect(await load.raise('tool.call', push, { result: 'ran' })).toMatchObject({ deny: expect.stringContaining('push') })
    await turn(load, moved)
    await pass(sys, 40_000, [office, own, moved])
    expect(await old.raise('tool.call', { tool: 'Bash', command: 'ls', tool_use_id: 't2' }, { result: 'ran' })).toMatchObject({ deny: expect.stringContaining('nothing was run') })
  })

  test('the seat goes over with the first turn there, with nothing told to the boss and nothing begun anew', async () => {
    const { sys, office, main, own, old } = await open()

    own.session.usd = 1
    await turn(old, own)
    await pass(sys, 10_000, [office, own])

    const { moved, load } = await moves(sys, own, '/code/orders')

    moved.session.usd = 1
    await pass(sys, 20_000, [office, own, moved])
    // No turn there yet: the engine has it nowhere on disk, and a run could not resume it.
    expect((await crewOf(sys)).members[0]?.sessionId).toBe(SID_ORDERS)

    // An agent went on between the turns: the total holds more than the turns do.
    moved.session.usd = 1.125
    await load.raise('turn.start', { turnId: 't', text: 'go on' })
    await moved.settle()
    moved.session.usd = 1.25
    await load.raise('turn.complete', { turnId: 't', answer: 'went on', usage: { input_tokens: 1, output_tokens: 1 } })
    await pass(sys, 10_000, [office, own, moved])
    expect((await crewOf(sys)).members[0]).toMatchObject({ sessionId: NEXT, started: true })
    expect(row(sys, `seat:${NEXT}`)).toEqual({ office: OFFICE, seat: 'orders' })
    expect(sys.files.has(rowPath(`seat:${SID_ORDERS}`))).toBe(false)
    expect(main.shown.join('\n')).not.toContain('cleared')

    const books = await loadHost(sys, OFFICE)
    const stats = books.state === 'ok' ? books.host.seats.orders : undefined

    expect([stats?.sessionUsd, stats?.costUsd, stats?.arrival, stats?.cleared]).toEqual([1.25, 0.25, undefined, undefined])
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: true })
  })

  test('mail that waits is run only once the moved window is closed: in its conversation, or in the one before when no turn ended there', SLOW, async () => {
    for (const talked of [true, false]) {
      const { sys, office, main, own } = await open()
      const { moved, load } = await moves(sys, own, '/code/orders')

      if (talked) await turn(load, moved)
      await pass(sys, 10_000, [office, own, moved])
      await order(main, office)
      await pass(sys, 100_000, [office, own, moved])
      expect(sys.spawned.map(req => req.env.CREW_SEAT)).toEqual([])

      await load.raise('session.end', { reason: 'other', sessionId: NEXT })
      await pass(sys, 15_000, [office, own])

      const argv = sys.spawned[0]?.argv ?? []

      expect(argv[argv.indexOf('--resume') + 1], String(talked)).toBe(talked ? NEXT : SID_ORDERS)
      expect(sys.spawned).toHaveLength(1)
    }
  })

  test('the moved window loads the code anew before the office has followed: it is the member’s window still', async () => {
    const { sys, office, own } = await open()
    const { moved } = await moves(sys, own, '/code/orders')

    sys.files.set(`${JOBS}/${NEXT.slice(0, 8)}/state.json`, '{"state":"working"}')

    const again = await moved.load()

    await pass(sys, 40_000, [office, own, moved])
    expect(again.tools).toEqual(TOOLS_OF_MEMBER)
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: true, from: SID_ORDERS })
  })

  test('a window that was moved and closed is opened again in the conversation before: its own beat counts', async () => {
    const { sys, own } = await open()
    const { load, moved } = await moves(sys, own, '/code/orders')

    await load.raise('session.end', { reason: 'other', sessionId: NEXT })
    await moved.settle()
    // Nobody sees the old one, so it does not become the window again.
    await pass(sys, 100_000, [own])
    expect(windowBeat(sys)).toMatchObject({ sessionId: NEXT, open: false })

    const again = window(sys)

    await again.load()
    await again.settle()
    expect(windowBeat(sys)).toMatchObject({ sessionId: SID_ORDERS, open: true })
  })
})

describe('a member’s kit in a background session', () => {
  const KIT = { CREW_KIT: PATHS.kit('orders') }
  const NO_PUSH = { GH_TOKEN: 'crew-no-push', AZURE_DEVOPS_EXT_PAT: 'crew-no-push', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_CONFIG_COUNT: '5', GIT_CONFIG_KEY_0: 'url.crew-no-push://blocked/.pushInsteadOf' }
  const server = { server: 'tracker', provider: { plugin: 'mcp:tracker', tier: 'user' } }
  const withKit = async (): Promise<FakeSys> => {
    const { sys } = await machine()

    await sys.write(PATHS.kit('orders'), JSON.stringify(kitFile(withRights(), {})))

    return sys
  }

  test('a copy of the window whose origin is not known does no work: every step is answered with one line, and `/crew` with it', async () => {
    const sys = await withKit()
    const copy = processOn(sys, { cwd: '/code/orders', ...job(sys, SPARE), env: { ...job(sys, SPARE).env, ...KIT } })
    const load = await copy.load()

    await copy.settle()
    expect(load.tools).toEqual([])
    expect(await crew(load, 'status')).toBe(COPY_SESSION)

    const step = (await load.raise('turn.step', { turnId: 't', index: 0 })) as AsyncGenerator<unknown, { answer: string; toolUses: unknown[] }>
    let last = await step.next()

    while (last.done !== true) last = await step.next()

    expect(last.value).toMatchObject({ answer: COPY_SESSION, toolUses: [] })
    expect(windowBeat(sys)).toBe(undefined)
  })

  test('the manager’s moved session finds the variables of a member’s window, from which the engine started all background sessions: they are not its own', async () => {
    const sys = await withKit()
    const one = manager(sys)

    await one.load()
    await one.settle()

    const { moved, load } = await moves(sys, one, `${OFFICE}/manager`, NEXT, { ...KIT, ...NO_PUSH })

    // Before anything is asked of it: the office starts the members' runs from this process.
    expect(moved.env.has('GH_TOKEN')).toBe(false)
    expect(await load.raise('mcp.connect', server, { value: { isConnected: true } })).toEqual({ value: { isConnected: true } })
    await pass(sys, 15_000, [one, moved])
    expect(await crew(load, 'status')).not.toContain(LOOKS_ON)

    // Nor are they handed to the members' runs.
    const { env } = moved

    expect([...env.keys()].filter(name => Object.hasOwn({ ...KIT, ...NO_PUSH }, name))).toEqual(['GIT_CONFIG_KEY_0'])
  })

  test('moved after the manager’s terminal was, or after a colleague’s window: it finds no kit, or a stranger’s, and takes its own from the office', async () => {
    const others: Record<string, string>[] = [{}, { CREW_KIT: PATHS.kit('payments'), GH_TOKEN: 'crew-no-push', GIT_CONFIG_COUNT: '5', GIT_CONFIG_KEY_0: NO_PUSH.GIT_CONFIG_KEY_0 }]

    for (const found of others) {
      const sys = await withKit()

      await sys.write(PATHS.kit('payments'), JSON.stringify(kitFile(withRights('merge'), {})))

      const own = window(sys, { env: KIT })

      await own.load()
      await own.settle()

      const { load, moved } = await moves(sys, own, '/code/orders', NEXT, found)

      expect(await load.raise('mcp.connect', server, { value: { isConnected: true } })).toMatchObject({ value: { isConnected: false, reason: 'policy' } })
      // And what its programs read of the remote side: `orders` may do nothing there.
      expect([moved.env.get('CREW_KIT'), moved.env.get('GH_TOKEN'), moved.env.get('GIT_CONFIG_COUNT'), moved.env.get('GIT_CONFIG_VALUE_4')]).toEqual([PATHS.kit('orders'), 'crew-no-push', '5', 'git@'])
    }
  })

  test('it finds its own kit, beside what a window of its had that was still allowed to push: what git and gh read is written anew', async () => {
    const sys = await withKit()
    const own = window(sys, { env: KIT })

    await own.load()
    await own.settle()

    const { load, moved } = await moves(sys, own, '/code/orders', NEXT, { ...KIT, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'push.default', GIT_CONFIG_VALUE_0: 'nothing' })

    expect(load.tools).toEqual(TOOLS_OF_MEMBER)
    expect(Object.fromEntries(Object.keys(NO_PUSH).map(name => [name, moved.env.get(name)]))).toEqual(NO_PUSH)
  })

  test('where the engine does not let them be written it takes no seat and does no work, with another conversation neither', async () => {
    for (const fixed of [['GH_TOKEN'], ['GIT_CONFIG_COUNT'], ['CREW_KIT']]) {
      const sys = await withKit()
      const own = window(sys, { env: KIT })

      await own.load()
      await own.settle()

      const { load, moved } = await moves(sys, own, '/code/orders', NEXT, {}, fixed)

      expect(load.tools, fixed[0]).toEqual([])
      expect(await load.raise('tool.call', { tool: 'Bash', tool_use_id: 'x', command: 'ls' })).toEqual({ deny: COPY_SESSION })

      moved.session.id = SID_ORDERS
      expect(await crew(load, 'status')).toBe(COPY_SESSION)
      await moved.settle()
      expect(load.tools).toEqual([])
      expect(windowBeat(sys)).toMatchObject({ sessionId: SID_ORDERS })
    }
  })

  test('its own file is gone: it opens nothing', async () => {
    const sys = await withKit()
    const own = window(sys, { env: KIT })

    await sys.write(PATHS.kit('orders'), JSON.stringify(kitFile({ ...withRights('push'), servers: ['tracker'] }, {})))
    await own.load()
    await own.settle()
    await sys.remove(PATHS.kit('orders'))

    const { load, moved } = await moves(sys, own, '/code/orders')

    expect(await load.raise('mcp.connect', server, { value: { isConnected: true } })).toMatchObject({ value: { isConnected: false, reason: 'policy' } })
    expect(moved.env.get('GIT_CONFIG_COUNT')).toBe('5')
  })

  test('the copy whose origin is not known runs no tool either, also from a folder below the member’s', async () => {
    const sys = await withKit()
    const copy = processOn(sys, { cwd: '/code/orders/pkg', ...job(sys, SPARE), env: { ...job(sys, SPARE).env, ...KIT } })
    const load = await copy.load()

    await copy.settle()
    expect(await load.raise('tool.call', { tool: 'Bash', tool_use_id: 'x', command: 'git push origin main' })).toEqual({ deny: COPY_SESSION })
    expect(await load.raise('tool.check', { tool: 'Bash', tool_use_id: 'y', input: { command: 'git push origin main' } })).toEqual({ decision: 'deny', reason: COPY_SESSION })
  })

  test('the moved window’s kit is its own, and holds back what was not assigned', async () => {
    const sys = await withKit()
    const own = window(sys, { env: KIT })

    await own.load()
    await own.settle()

    const { load, moved } = await moves(sys, own, '/code/orders', NEXT, { ...KIT, ...NO_PUSH })

    expect(await load.raise('mcp.connect', server, { value: { isConnected: true } })).toMatchObject({ value: { isConnected: false, reason: 'policy' } })
    expect(moved.env.get('GH_TOKEN')).toBe('crew-no-push')
  })
})
