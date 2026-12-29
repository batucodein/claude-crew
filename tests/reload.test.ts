import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import { MANAGER_TOOLS, MEMBER_TOOLS } from '../src/core/frames'
import type { CrewFile } from '../src/core/types'
import { beatKey } from '../src/core/window'
import { loadCrew, saveCrew } from '../src/io/office'
import { rowFile } from '../src/io/registry'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { processOn } from './helpers/reload'
import type { Load, Process } from './helpers/reload'

// What outlives one load of the mod's code (PROTOCOL 1 One office, Lifecycle; PROTOCOL 2 The registry): the wiring
// with the real calls to the engine (src/io/sys.ts) on a process played by hand (tests/helpers/reload.ts), so that one
// process can load the mod twice and two processes can stand on one machine, each with a `$.store` of its own.
//
// not run: none of this is a real reload. That the engine keeps `$.state` over a hot reload, raises no session.end for
// it, and what it does at a `/clear` is played as it was measured; Claude Code itself is not part of these tests.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const NEXT = 'dddddddd-0000-4000-8000-000000000004'
const AFTER_THAT = 'eeeeeeee-0000-4000-8000-000000000005'
const LOOKS_ON = 'the office is running in another terminal'

const rowPath = (key: string): string => `${HOME}/.crew/registry/${rowFile(key)}`
/** Every command the crew started. */
const ran: string[][] = []
const row = (sys: FakeSys, key: string): unknown => {
  const text = sys.files.get(rowPath(key))

  return text === undefined ? undefined : (JSON.parse(text) as { value?: unknown }).value
}
const beatOf = (sys: FakeSys): { nonce: string; beat: number; load: string } => row(sys, `office:${OFFICE}`) as { nonce: string; beat: number; load: string }

function shop(): CrewFile {
  const got = addMember(newCrew('shop', SID, NOON), { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE, protect: [], sessionId: SID_ORDERS, now: NOON })

  if ('error' in got) throw new Error(got.error)

  return got.crew
}

/** A machine with the shop on it, nobody at work. */
async function machine(): Promise<FakeSys> {
  const sys = fakeSys({ now: NOON, home: HOME, files: { '/code/orders/go.mod': 'module orders\n', [`${OFFICE}/manager/.keep`]: '', [`${OFFICE}/members/.keep`]: '' } })

  sys.onExec(argv => (void ran.push(argv), argv.includes('--version') ? { code: 0, stdout: '2.1.322 (Claude Code)\n', stderr: '' } : argv.includes('agents') ? { code: 0, stdout: '[]', stderr: '' } : { code: 1, stdout: '', stderr: '' }))
  await saveCrew(sys, OFFICE, shop())
  sys.files.set(rowPath(`seat:${SID}`), `${JSON.stringify({ key: `seat:${SID}`, value: { office: OFFICE, seat: 'manager' } })}\n`)

  return sys
}

const manager = (sys: FakeSys, id: string = SID): Process => processOn(sys, { id, cwd: `${OFFICE}/manager` })
const window = (sys: FakeSys, id: string = SID_ORDERS): Process => processOn(sys, { id, cwd: '/code/orders' })
const crew = async (load: Load, args: string): Promise<string> => ((await load.raise('command.run', { command: 'crew', args, origin: { kind: 'composer' } })) as { text?: string }).text ?? ''
const TOOLS_OF_MANAGER = MANAGER_TOOLS.map(spec => spec.name)
const TOOLS_OF_MEMBER = MEMBER_TOOLS.map(spec => spec.name)

describe('two copies of the mod on one computer, each with a store of its own', () => {
  test('the member’s own window finds the seat the manager’s session wrote, and works as that member', async () => {
    const sys = await machine()

    await sys.remove(rowPath(`seat:${SID}`))
    // The manager's session has the installed Crew: its row is in that store, where an older Crew left it.
    const main = processOn(sys, { id: SID, cwd: `${OFFICE}/manager`, store: new Map([[`seat:${SID}`, { office: OFFICE, seat: 'manager' }]]), plugin: '/Users/b/.claude/plugins/crew' })
    const first = await main.load()

    await main.settle()
    expect(first.tools).toEqual(TOOLS_OF_MANAGER)
    expect(row(sys, `seat:${SID_ORDERS}`)).toEqual({ office: OFFICE, seat: 'orders' })

    // The window was started with `--plugin-dir`: another store, and it is empty.
    const own = window(sys)
    const opened = await own.load()

    await own.settle()
    expect(own.store.size).toBe(0)
    expect(opened.tools).toEqual(TOOLS_OF_MEMBER)
    expect(row(sys, beatKey(OFFICE, 'orders'))).toMatchObject({ sessionId: SID_ORDERS, open: true })
    // And nothing was written into the store the old row came from.
    expect([...main.store]).toEqual([[`seat:${SID}`, { office: OFFICE, seat: 'manager' }]])
  })

  test('the second one that opens the crew looks on: one office for one folder', async () => {
    const sys = await machine()
    const one = manager(sys)
    const two = manager(sys)
    const first = await one.load()

    await one.settle()

    const mine = beatOf(sys)
    const second = await two.load()

    await two.settle()
    expect(await crew(first, 'status')).not.toContain(LOOKS_ON)
    expect(await crew(second, 'status')).toContain(LOOKS_ON)
    expect(beatOf(sys)).toEqual(mine)
  })
})

describe('an office that takes hold of its folder', () => {
  test('writes the registry’s rows of everybody in crew.json into the files, although the old store has them; a second start finds them right and writes none again', async () => {
    const sys = await machine()

    await sys.remove(rowPath(`seat:${SID}`))

    const seat = (name: string): object => ({ office: OFFICE, seat: name })
    const before = new Map<string, unknown>([[`seat:${SID}`, seat('manager')], [`seat:${SID_ORDERS}`, seat('orders')], ['crew:shop', { office: OFFICE }], ['crews', { shop: OFFICE, bank: '/Users/b/crew/bank' }]])
    const one = processOn(sys, { id: SID, cwd: `${OFFICE}/manager`, store: before })
    const load = await one.load()

    await one.settle()
    expect([row(sys, `seat:${SID}`), row(sys, `seat:${SID_ORDERS}`), row(sys, 'crew:shop'), row(sys, 'crews')]).toEqual([seat('manager'), seat('orders'), { office: OFFICE }, { shop: OFFICE, bank: '/Users/b/crew/bank' }])
    await load.raise('session.end', { reason: 'other', sessionId: SID })
    await one.settle()

    const two = manager(sys)

    await two.load()
    await two.settle()
    expect(two.writes.some(path => path.includes('/registry/office-'))).toBe(true)
    expect(two.writes.filter(path => path.includes('/registry/') && !path.includes('/registry/office-'))).toEqual([])
  })
})

describe('a hot reload (PROTOCOL 1 One office)', () => {
  test('the new load holds the folder at once; the old one, should it still be going, ends without a word: it draws nothing, writes nothing, gives nothing up and ends no process', async () => {
    const sys = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()

    const before = beatOf(sys)

    expect(old.drawn).toBeGreaterThan(0)

    const fresh = await one.load()

    await one.settle()

    const after = beatOf(sys)

    expect(after.nonce).toBe(before.nonce)
    expect(after.load).not.toBe(before.load)
    expect(await crew(fresh, 'status')).not.toContain(LOOKS_ON)

    // The old one's timer still rings here. It looks once, finds the new load, and that was its last look.
    const drawn = old.drawn
    const shown = [...old.shown]

    await one.advance(60_000)
    expect(beatOf(sys)).toMatchObject({ nonce: before.nonce, load: after.load })
    expect(beatOf(sys).beat).toBeGreaterThan(after.beat)
    expect([old.drawn, old.shown]).toEqual([drawn, shown])
    expect(sys.logs.filter(line => line.includes('a newer load'))).toHaveLength(1)

    // A turn's start that a hook of the old code still brings changes nothing the boss sees.
    await old.raise('turn.start', { turnId: 't1', text: 'hello' })
    await one.settle()
    expect([old.drawn, old.shown]).toEqual([drawn, shown])

    // Its end is silent too: the folder stays the new one's.
    const last = beatOf(sys)
    const started = ran.length

    await old.raise('session.end', { reason: 'other', sessionId: SID })
    await one.settle()
    expect(beatOf(sys)).toEqual(last)
    expect(ran.slice(started).filter(argv => ['ps', 'kill', 'powershell.exe'].includes(argv[0] ?? ''))).toEqual([])
    expect(await crew(fresh, 'status')).not.toContain(LOOKS_ON)
  })
})

describe('`/clear` in the manager’s session', () => {
  test('the nonce and the pane’s view are back in the session’s state as soon as the new conversation starts, and the engine’s answer goes on as it was', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    const nonce = one.state.get('crew/nonce')?.value
    const view = one.state.get('crew/view')?.value

    expect(nonce).toMatchObject({ value: beatOf(sys).nonce })
    expect(await one.clear(load, NEXT)).toEqual({ additionalContext: ['from a hook beneath'] })
    expect(one.state.get('crew/nonce')?.value).toEqual(nonce)
    expect(one.state.get('crew/view')?.value).toEqual(view)
    expect(await crew(load, 'status')).not.toContain(LOOKS_ON)
  })

  test('the new conversation has the manager’s rules in its system prompt: they do not stand beside its first prompt too, nor after a reload', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()
    /** Whether the rules stand beside a prompt of the boss's. */
    const beside = async (at: Load): Promise<boolean> => {
      const entered = (await at.raise('prompt.submit', { text: 'go on', origin: { kind: 'composer' } }, (e: unknown) => e)) as { context?: string[] }

      return (entered.context ?? []).some(block => block.startsWith('# Crew'))
    }

    await one.settle()
    // The engine counts a turn in it before its first prompt (measured).
    one.session.turns = 1
    await one.clear(load, NEXT)
    await one.settle()
    expect(await beside(load)).toBe(false)

    await one.clear(load, 'ffffffff-0000-4000-8000-000000000001')
    await one.settle()

    const fresh = await one.load()

    await one.settle()
    expect(await beside(fresh)).toBe(false)

    // A conversation that began elsewhere has never read them.
    one.session.id = 'ffffffff-0000-4000-8000-000000000002'
    sys.store.set(`seat:${one.session.id}`, { office: OFFICE, seat: 'manager' })
    await one.settle()
    expect(await beside(fresh)).toBe(true)
  })

  test('a reload right after it goes on at once, in the same process: nobody waits 45 s for a beat to go stale', async () => {
    const sys = await machine()
    const one = manager(sys)
    const old = await one.load()

    await one.settle()

    const { nonce } = beatOf(sys)

    await one.clear(old, NEXT)

    const fresh = await one.load()

    await one.settle()
    expect(sys.clock.now - NOON).toBeLessThan(1000)
    expect(fresh.tools).toEqual(TOOLS_OF_MANAGER)
    expect(await crew(fresh, 'status')).not.toContain(LOOKS_ON)
    expect(beatOf(sys).nonce).toBe(nonce)
  })

  test('the first start of a session, `/resume` and a compaction raise the same event: nothing is done for them', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()
    one.state.clear()

    for (const source of ['startup', 'resume', 'compact']) expect(await load.raise('classic.SessionStart', { source, session_id: SID }, { ok: source })).toEqual({ ok: source })

    expect(one.state.size).toBe(0)
  })

  test('a session that is on no crew: nothing is asked of the machine and nothing is written', async () => {
    const sys = fakeSys({ now: NOON, home: HOME })
    const one = processOn(sys, { id: SID, cwd: '/code/orders' })
    const load = await one.load()

    expect(await one.clear(load, NEXT)).toEqual({ additionalContext: ['from a hook beneath'] })
    await one.settle()
    expect([one.state.size, sys.files.size, one.store.size]).toEqual([0, 0, 0])
  })
})

describe('`/resume` in the manager’s session', () => {
  test('of the conversation that is open, or there and back with nothing typed in the other: the office is there again at the next command', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    // The engine ends the conversation, and raises no session.start for the one that follows.
    await load.raise('session.end', { reason: 'resume', sessionId: SID })
    expect(beatOf(sys)).toMatchObject({ beat: 0 })
    expect(await crew(load, 'status')).toContain('manager · idle')
    expect(beatOf(sys).beat).toBeGreaterThan(0)

    await load.raise('session.end', { reason: 'resume', sessionId: SID })
    one.session.id = NEXT
    await load.raise('session.end', { reason: 'resume', sessionId: NEXT })
    one.session.id = SID
    expect(await crew(load, 'status')).toContain('manager · idle')
  })

  test('the end of the session is no such change: a hook that still runs behind it does not bring the office back', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()
    await load.raise('session.end', { reason: 'prompt_input_exit', sessionId: SID })
    await crew(load, 'status')
    await one.settle()
    expect(beatOf(sys)).toMatchObject({ beat: 0 })
  })
})

describe('`/clear` in a member’s own window', () => {
  /** The office is alive in another terminal, and it does not look again: it has yet to follow the clear. */
  async function windowOpen(): Promise<{ sys: FakeSys; own: Process; load: Load }> {
    const sys = await machine()

    sys.files.set(rowPath(`seat:${SID_ORDERS}`), `${JSON.stringify({ key: `seat:${SID_ORDERS}`, value: { office: OFFICE, seat: 'orders' } })}\n`)

    const own = window(sys)
    const load = await own.load()

    await own.settle()
    expect(load.tools).toEqual(TOOLS_OF_MEMBER)

    return { sys, own, load }
  }

  test('the registry knows the new conversation at once; a reload before the office has followed finds the seat, and so does the next `/clear` after it', async () => {
    const { sys, own, load } = await windowOpen()

    expect(await own.clear(load, NEXT)).toEqual({ additionalContext: ['from a hook beneath'] })
    expect(row(sys, `seat:${NEXT}`)).toEqual({ office: OFFICE, seat: 'orders', from: [SID_ORDERS] })
    // The team in its pane is drawn again too: the engine had taken it away.
    expect(own.state.get('crew/view')?.value).toBeDefined()

    const again = await own.load()

    await own.settle()
    expect(again.tools).toEqual(TOOLS_OF_MEMBER)
    expect(row(sys, beatKey(OFFICE, 'orders'))).toMatchObject({ sessionId: NEXT, open: true })

    // crew.json still names the first conversation.
    await own.clear(again, AFTER_THAT)
    expect(row(sys, `seat:${AFTER_THAT}`)).toEqual({ office: OFFICE, seat: 'orders', from: [SID_ORDERS, NEXT] })

    const third = await own.load()

    await own.settle()
    expect(third.tools).toEqual(TOOLS_OF_MEMBER)
  })

  test('the seat was given another conversation meanwhile, or let go: the old window gets no seat back at a reload', async () => {
    for (const change of ['fresh', 'fired'] as const) {
      const { sys, own, load } = await windowOpen()
      const got = await loadCrew(sys, OFFICE)

      if (got.state !== 'ok') throw new Error('no crew.json')

      await saveCrew(sys, OFFICE, { ...got.crew, members: change === 'fired' ? [] : got.crew.members.map(one => ({ ...one, sessionId: AFTER_THAT })) })
      await own.clear(load, NEXT)

      const again = await own.load()

      await own.settle()
      expect(again.tools, change).toEqual([])
    }
  })
})

describe('the end of the manager’s session', () => {
  test('it waits for the beat that gives the folder up; the next session holds the crew at once', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    const open = one.hold(path => path.includes('/registry/office-'))
    let ended = false
    const end = load.raise('session.end', { reason: 'prompt_input_exit', sessionId: SID }).then(() => (ended = true))

    await one.settle()
    expect(ended).toBe(false)
    expect(beatOf(sys).beat).toBe(NOON)

    open()
    await end
    expect(beatOf(sys)).toMatchObject({ beat: 0 })

    const two = manager(sys)
    const next = await two.load()

    await two.settle()
    expect(await crew(next, 'status')).not.toContain(LOOKS_ON)
  })

  test('a beat that was on its way when the session ended does not take the folder back', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    // Its cycle reads the row to see whether a newer load is there, then once more to beat: it is held up at the
    // second, when it has read its beat and is about to write the next one.
    one.hold(path => path.includes('/registry/office-'), 'read')()

    const open = one.hold(path => path.includes('/registry/office-'), 'read')

    await one.advance(20_000)
    expect(beatOf(sys).beat).toBe(NOON)

    const end = load.raise('session.end', { reason: 'other', sessionId: SID })

    await one.settle()
    open()
    await end
    await one.settle()
    expect(beatOf(sys)).toMatchObject({ beat: 0 })
  })

  test('a disk that does not answer holds the end up for a second, no longer', async () => {
    const sys = await machine()
    const one = manager(sys)
    const load = await one.load()

    await one.settle()

    const open = one.hold(path => path.includes('/registry/office-'))
    let ended = false
    const end = load.raise('session.end', { reason: 'prompt_input_exit', sessionId: SID }).then(() => (ended = true))

    await one.advance(999)
    expect(ended).toBe(false)
    await one.advance(1)
    expect(ended).toBe(true)
    open()
    await end
    await one.settle()
  })
})
