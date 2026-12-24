// A change to Crew goes live in an open session, seen from outside (hooks/register.tsx, src/host/host.ts and
// src/host/change.ts together): a process that loads the mod from the office's live folder, once for each version, on
// the stand-in machine and its git. The steps one by one: tests/change-live.test.ts.
//
// not run: none of this is a real reload (tests/helpers/reload.ts plays it as it was measured). The engine reads
// hooks.json again when a tool is called; here a test looks at the call and loads the code itself.

import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew, setLimit } from '../src/core/config'
import { LIMIT_CUT } from '../src/core/frames'
import { typedOf } from '../src/core/golive'
import type { Typed } from '../src/core/golive'
import { shortId } from '../src/core/live'
import type { CrewFile, TurnNote } from '../src/core/types'
import { codeOf } from '../src/io/code'
import type { Code } from '../src/io/code'
import { liveOf } from '../src/io/live'
import type { Live } from '../src/io/live'
import { saveCrew } from '../src/io/office'
import { rowFile } from '../src/io/registry'
import { createMember } from '../src/member/member'
import { fakeStore } from './helpers/fakestore'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { processOn } from './helpers/reload'
import type { Load, Process } from './helpers/reload'
import { SLOW } from './helpers/slow'
import { wake } from './helpers/wake'

const NOON = Date.UTC(2026, 11, 22, 12, 0, 0)
const HOME = '/Users/b'
const SRC = `${HOME}/tools/crew`
const OFFICE = `${HOME}/crew/shop`
const LIVE = `${OFFICE}/.crew/live`
const CLONE = `${OFFICE}/members/crew-dev/code`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'

type Shop = { sys: FakeSys; code: Code; live: Live; base: string; release: (note: string) => Promise<string> }

const FILES: Record<string, string> = {
  '.claude-plugin/plugin.json': '{"name":"crew","version":"0.1.3"}',
  'hooks/hooks.json': '{"modules":["./register.tsx"]}',
  'hooks/register.tsx': 'one\n',
  'src/a.ts': 'a\n',
}

function team(): CrewFile {
  let crew = newCrew('shop', SID, NOON)

  for (const [name, sessionId] of [['orders', '11111111-1111-4111-8111-111111111111'], ['web', '22222222-2222-4222-8222-222222222222']] as const) {
    const got = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in got) throw new Error(got.error)

    crew = got.crew
  }

  return crew
}

/** A crew that was changed before: the store and the live folder are there, the version on is the delivered one. */
async function shop(): Promise<Shop> {
  const sys = fakeSys({ now: NOON, home: HOME, files: { '/code/orders/go.mod': 'module orders\n', '/code/web/go.mod': 'module web\n', [`${OFFICE}/manager/.keep`]: '', [`${OFFICE}/members/.keep`]: '' } })
  const git = fakeStore(sys)

  for (const [name, text] of Object.entries(FILES)) sys.files.set(`${SRC}/${name}`, text)

  git.commit(SRC, 'one')
  sys.onExec((argv, opts) =>
    argv[0] === 'uname' ? { code: 0, stdout: 'Darwin\n', stderr: '' } : argv.includes('--version') ? { code: 0, stdout: '2.1.355 (Claude Code)\n', stderr: '' } : argv.includes('agents') || argv.includes('list') ? { code: 0, stdout: '[]', stderr: '' } : (git.exec(argv, opts) ?? { code: 0, stdout: '', stderr: '' }),
  )
  await saveCrew(sys, OFFICE, team())
  sys.files.set(`${HOME}/.crew/registry/${rowFile(`seat:${SID}`)}`, `${JSON.stringify({ key: `seat:${SID}`, value: { office: OFFICE, seat: 'manager' } })}\n`)

  const code = codeOf(sys)

  if (code === undefined) throw new Error('no home')

  const live = liveOf(sys, OFFICE)
  const got = await code.prepare({ root: SRC, live: LIVE, claude: ['claude'] })

  if ('error' in got) throw new Error(got.error)

  const base = shortId(got.live)

  expect(await live.put(got.live, code.fill)).toBeUndefined()
  await live.point(base, { before: [], state: {} })

  let n = 0

  return {
    sys,
    code,
    live,
    base,
    release: async note => {
      const clone = await code.clone(CLONE, { wish: note })

      if ('error' in clone) throw new Error(clone.error)

      sys.files.set(`${CLONE}/src/a.ts`, `a ${++n}\n`)

      const made = await code.candidate(CLONE, note)

      if (made === 'same' || 'refused' in made) throw new Error(JSON.stringify(made))

      const done = await code.release(made, { removed: 0 })

      if ('refused' in done) throw new Error(done.refused)

      return shortId(done.commit)
    },
  }
}

const terminal = (sys: FakeSys, plugin: string = LIVE): Process => processOn(sys, { id: SID, cwd: `${OFFICE}/manager`, plugin })
const crew = async (load: Load, args: string): Promise<string> => ((await load.raise('command.run', { command: 'crew', args, origin: { kind: 'composer' } })) as { text?: string }).text ?? ''
const types = (load: Load, text: string): Promise<unknown> => load.raise('prompt.submit', { text, origin: { kind: 'composer' } }, {})
const said = (load: Load): string[] => load.shown.filter(line => line.startsWith('line Crew')).map(line => line.slice(5))
const note = (process: Process): unknown => (process.state.get('crew/turn')?.value as { value?: unknown } | undefined)?.value
const wait = (process: Process): string | undefined => (process.state.get('crew/view')?.value as { value?: { change?: { text: string } } } | undefined)?.value?.change?.text

/** The first load of a session that was opened by the launcher, its office at rest. */
async function opened(at: Shop): Promise<{ main: Process; first: Load }> {
  const main = terminal(at.sys)
  const first = await main.load()

  await main.advance(6000)

  return { main, first }
}

describe('a version that is released while the crew is open', () => {
  test('nobody works: it is on within seconds, one call makes the engine look, and the load after it says so once', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const star = await at.release('a star behind the tab')

    await main.advance(16_000)
    expect(await at.live.on()).toBe(star)
    expect(main.asked.reloads).toBe(0)
    expect(main.asked.calls).toBeGreaterThan(0)
    expect(said(first)).toEqual([])

    const next = await main.load()

    await main.advance(16_000)
    expect(said(next)).toEqual(['Crew changed · a star behind the tab'])
    expect(await at.live.state()).toEqual({})
    expect(await crew(next, 'changes')).toMatch(/^1 {2}.* {2}a star behind the tab\n {3}.* {2}Crew 0\.1\.3/)
    const { calls } = main.asked

    await main.advance(20_000)
    expect(said(next).length).toBe(1)
    expect(main.asked.calls).toBe(calls)

    // The way back, in the same conversation.
    expect(await crew(next, 'back')).toBe('Crew back · removed: a star behind the tab')
    await main.advance(16_000)
    expect(await at.live.on()).toBe(at.base)
  })

  test('in his turn it waits, the pane says it, and it goes in behind the turn', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await types(first, 'think about it')
    await first.raise('turn.start', { text: 'think about it' }, {})
    await at.release('a star')
    await main.advance(16_000)
    expect(await at.live.on()).toBe(at.base)
    expect(wait(main)).toBe('change · a star')
    await first.raise('turn.complete', { messageCount: 1 }, undefined)
    await main.advance(4000)
    expect(await at.live.on()).not.toBe(at.base)
  })

  test('a prompt he sends in the second of the switch is not lost: nothing is written while it lands', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await at.release('a star')
    await types(first, 'hello')
    await main.advance(2000)
    expect(await at.live.on()).toBe(at.base)
    // It never became a turn of its own: three seconds, not for ever.
    await main.advance(16_000)
    expect(await at.live.on()).not.toBe(at.base)
  })

  test('two terminals on one office: the one that looks on writes nothing, and asks its engine to look when it has taken the folder over', SLOW, async () => {
    const at = await shop()
    const { main } = await opened(at)
    const other = terminal(at.sys)

    await other.load()
    await other.advance(6000)
    other.writes.length = 0

    const star = await at.release('a star')

    await other.advance(1000)
    expect(await at.live.on()).toBe(at.base)
    expect(other.writes.filter(path => path.startsWith(LIVE))).toEqual([])
    await main.advance(16_000)
    expect(await at.live.on()).toBe(star)
    expect(main.asked.calls).toBeGreaterThan(0)
  })

  test('a session of the delivered Crew is told what to do, and its engine is left alone', SLOW, async () => {
    const at = await shop()
    const main = terminal(at.sys, SRC)
    const first = await main.load()

    await main.advance(6000)

    const star = await at.release('a star')

    await main.advance(16_000)
    expect(await at.live.on()).toBe(star)
    expect(main.asked).toEqual({ calls: 0, reloads: 0 })
    expect(said(first).length).toBe(1)
    expect(said(first)[0]).toMatch(/^Crew change ready · reopen with open-shop\.(command|sh|cmd)$/)
  })
})

describe('members at work', () => {
  /** Both have mail; every run hangs until it is ended. Answers the seats whose runs were started, in order. */
  async function working(at: Shop): Promise<string[]> {
    const started: string[] = []

    at.sys.onSpawn(async (req, child) => {
      started.push(req.cwd.split('/').pop() ?? '')
      await child.stopped

      return { stdout: [], code: null }
    })

    return started
  }

  test('a run is not cut; new ones wait, ten minutes at most, and the pane names who is waited for', SLOW, async () => {
    const at = await shop()
    const { main } = await opened(at)
    const started = await working(at)

    await wake({ sys: at.sys, office: OFFICE }, 'orders')
    await main.advance(16_000)
    expect(started).toEqual(['orders'])
    await at.release('a star')
    await main.advance(16_000)
    expect(wait(main)).toBe('change · a star · waits for orders')
    await wake({ sys: at.sys, office: OFFICE }, 'web')
    await main.advance(5 * 60_000)
    expect(started).toEqual(['orders'])
    expect(await at.live.on()).toBe(at.base)
    await main.advance(6 * 60_000)
    expect(started).toEqual(['orders', 'web'])
    expect(await at.live.on()).toBe(at.base)
  })

  test('`/crew now` cuts them, and the load that comes sends what they were given again', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const started = await working(at)

    await wake({ sys: at.sys, office: OFFICE }, 'orders')
    await main.advance(16_000)
    await at.release('a star')
    await main.advance(16_000)
    expect(await crew(first, 'now')).toBe('change · a star · now')
    await main.advance(4000)
    expect(await at.live.on()).not.toBe(at.base)

    const next = await main.load()

    await main.advance(60_000)
    expect(said(next)).toEqual(['Crew changed · a star'])
    expect(started).toEqual(['orders', 'orders'])
  })
})

describe('a load in the middle of a turn', () => {
  test('the office waits for the end of that turn, told by the event or by the engine’s word; what he typed is known to the new load', SLOW, async () => {
    for (const heard of [true, false]) {
      const at = await shop()
      const { main, first } = await opened(at)

      await types(first, 'make the tabs capital')
      await first.raise('turn.start', { text: 'make the tabs capital' }, {})
      main.session.running = true
      expect(note(main)).toEqual({ typed: [{ text: 'make the tabs capital' }], at: expect.any(Number), turn: 'boss', his: true })

      const next = await main.load()

      await at.release('a star')
      await main.advance(16_000)
      expect(await at.live.on()).toBe(at.base)
      main.session.running = false
      if (heard) await next.raise('turn.complete', { messageCount: 1 }, undefined)
      await main.advance(6000)
      expect(await at.live.on()).not.toBe(at.base)
      expect((note(main) as { his?: boolean }).his).toBeUndefined()
      expect((note(main) as TurnNote).typed).toEqual([{ text: 'make the tabs capital' }])
    }
  })

  test('mail that was handed over before the load, and a mail turn the load falls into, stay the office’s: such a turn keeps its limits', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const side = createMember({ sys: at.sys, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: LIVE, sessionId: '11111111-1111-4111-8111-111111111111', hosted: false })
    const mail = (): string => (note(main) as { mail?: string[] } | undefined)?.mail?.[0] ?? ''
    const denied = async (load: Load): Promise<string> => JSON.stringify(await load.raise('tool.call', { tool: 'Bash', input: { command: 'ls' }, command: 'ls' }, { result: 'listed' }))

    expect(await side.start()).toBe(true)
    expect(await side.send({ kind: 'escalate', category: 'scope', text: 'Which currency?' })).toStartWith('sent')
    first.raise('command.run', { command: 'crew', args: 'status', origin: { kind: 'composer' } }).catch(() => undefined)
    for (let n = 0; n < 60 && mail() === ''; n++) await main.advance(1000)
    expect(mail()).toStartWith('[crew] ')

    // Handed over, no turn yet: the new code knows the turn when it comes.
    const second = await main.load()

    main.session.running = true
    await second.raise('turn.start', { text: `The crew plugin sent a message: ${mail()} …` }, {})
    expect(note(main)).toEqual({ typed: [], turn: 'office' })
    expect(await denied(second)).not.toContain('listed')

    // In the middle of it, and the engine cannot say whether a turn runs: the note does.
    main.session.running = undefined

    const third = await main.load()

    expect(await denied(third)).not.toContain('listed')
    expect(JSON.stringify(await third.raise('tool.call', { tool: 'mcp__crew__change', text: 'Open the guard.' }))).toContain('team mail started')
    await third.raise('turn.complete', { messageCount: 1 }, undefined)
    expect(note(main)).toEqual({ typed: [] })
    expect(await denied(third)).toContain('listed')
  })

  test('a tool call that reaches the new load before its start is over waits for it: the manager is the manager, and a member’s call is judged', SLOW, async () => {
    const at = await shop()
    const { main } = await opened(at)
    let answer: unknown
    let judged: unknown

    await main.load(async (load) => {
      answer = await load.raise('tool.call', { tool: 'mcp__crew__status' })
    })
    expect(JSON.stringify(answer)).toContain('orders')

    const sid = '11111111-1111-4111-8111-111111111111'

    at.sys.files.set(`${HOME}/.crew/registry/${rowFile(`seat:${sid}`)}`, `${JSON.stringify({ key: `seat:${sid}`, value: { office: OFFICE, seat: 'orders' } })}\n`)
    await processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE }).load(async (load) => {
      judged = await load.raise('tool.call', { tool: 'Bash', command: 'git push', input: { command: 'git push' } }, { result: 'pushed' })
    })
    expect(JSON.stringify(judged)).not.toContain('pushed')
  })

  test('where the start takes longer than the wait, a call is refused and says to call again: no member’s call meets no guard', SLOW, async () => {
    const at = await shop()
    const sid = '11111111-1111-4111-8111-111111111111'

    at.sys.files.set(`${HOME}/.crew/registry/${rowFile(`seat:${sid}`)}`, `${JSON.stringify({ key: `seat:${sid}`, value: { office: OFFICE, seat: 'orders' } })}\n`)

    const slow = processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE })
    const go = slow.hold(path => path.includes('/registry/'), 'read')
    const push = (load: Load): Promise<unknown> => load.raise('tool.call', { tool: 'Bash', command: 'git push', input: { command: 'git push' } }, { result: 'pushed' })

    const load = await slow.load(async one => {
      const asked = push(one)

      await slow.advance(5001)
      expect(await asked).toEqual({ deny: 'Crew is still starting in this session. Make the same call again.' })
      go()
    })
    const again = JSON.stringify(await push(load))

    expect(again).not.toContain('pushed')
    expect(again).not.toContain('still starting')
  })

  test('a seat with a limit is held to it in the rest of that turn, counted from the turn’s own start', SLOW, async () => {
    const at = await shop()
    const limited = setLimit(team(), 'orders', '5')
    const sid = '11111111-1111-4111-8111-111111111111'

    if ('error' in limited) throw new Error(limited.error)

    await saveCrew(at.sys, OFFICE, limited.crew)
    at.sys.files.set(`${HOME}/.crew/registry/${rowFile(`seat:${sid}`)}`, `${JSON.stringify({ key: `seat:${sid}`, value: { office: OFFICE, seat: 'orders' } })}\n`)

    const window = processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE })
    const isCut = async (load: Load): Promise<boolean> => {
      try {
        const steps = (await load.raise('turn.step', { turnId: 't', index: 1 }, [])) as AsyncGenerator<{ text?: string }>

        return (await steps.next()).value?.text === LIMIT_CUT
      } catch {
        // The step went on to the engine, which nothing plays here.
        return false
      }
    }
    const first = await window.load()

    window.session.usd = 1
    await first.raise('turn.start', { text: 'go' }, {})
    window.session.running = true
    window.session.usd = 4

    const next = await window.load()

    expect(await isCut(next)).toBe(false)
    window.session.usd = 6.01
    expect(await isCut(next)).toBe(true)
  })

  test('Crew’s own tools are refused with the same words, and not with "this session is not on a crew": a report is sent again, not lost', SLOW, async () => {
    const at = await shop()
    const sid = '11111111-1111-4111-8111-111111111111'

    at.sys.files.set(`${HOME}/.crew/registry/${rowFile(`seat:${sid}`)}`, `${JSON.stringify({ key: `seat:${sid}`, value: { office: OFFICE, seat: 'orders' } })}\n`)

    for (const process of [processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE }), terminal(at.sys)]) {
      const go = process.hold(path => path.includes('/registry/'), 'read')
      const report = { kind: 'report', status: 'done', text: 'done' }

      await process.load(async one => {
        const asked = Promise.all(['send', 'card', 'change', 'release', 'work', 'status', 'spend', 'command'].map(tool => one.raise('tool.call', { tool: `mcp__crew__${tool}`, ...report, input: report })))

        await process.advance(5001)
        go()
        expect(new Set((await asked).map(answer => JSON.stringify(answer)))).toEqual(new Set([JSON.stringify({ deny: 'Crew is still starting in this session. Make the same call again.' })]))
      })
    }
  })

  test('a start that hangs holds no session for good: after a minute its calls go on', SLOW, async () => {
    const at = await shop()
    const main = processOn(at.sys, { id: 'cccccccc-0000-4000-8000-000000000003', cwd: '/code/other', plugin: LIVE })
    const go = main.hold(path => path.includes('/registry/'), 'read')
    const list = (load: Load): Promise<unknown> => load.raise('tool.call', { tool: 'Bash', command: 'ls', input: { command: 'ls' } }, { result: 'listed' })

    await main.load(async one => {
      for (const [later, said] of [[0, 'still starting'], [40_000, 'still starting'], [10_000, 'listed']] as const) {
        await main.advance(later)

        const asked = list(one)

        await main.advance(5000)
        expect(JSON.stringify(await asked)).toContain(said)
      }

      go()
    })
  })

  test('a run the office started is refused as long as its start lasts: it is a member’s for sure, and nobody sits in front of it', SLOW, async () => {
    const at = await shop()
    const sid = '11111111-1111-4111-8111-111111111111'
    const run = processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE, interactive: false, env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CREW_RUN: sid } })
    const go = run.hold(path => path.endsWith('/crew.json'), 'read')

    await run.load(async one => {
      for (const later of [0, 70_000, 600_000]) {
        await run.advance(later)

        const asked = one.raise('tool.call', { tool: 'Bash', command: 'ls', input: { command: 'ls' } }, { result: 'listed' })

        await run.advance(5000)
        expect(await asked).toEqual({ deny: 'Crew is still starting in this session. Make the same call again.' })
      }

      go()
    })
  })

  test('and for good where its start breaks off or finds no such seat: no guard would judge its calls', SLOW, async () => {
    const at = await shop()
    const sid = '11111111-1111-4111-8111-111111111111'
    const runOf = (seat: string): Process => processOn(at.sys, { id: sid, cwd: '/code/orders', plugin: LIVE, interactive: false, env: { CREW_SEAT: seat, CREW_OFFICE: OFFICE, CREW_RUN: sid } })
    const list = (load: Load): Promise<unknown> => load.raise('tool.call', { tool: 'Bash', command: 'ls', input: { command: 'ls' } }, { result: 'listed' })
    const broken = runOf('orders')

    broken.session.broken = 'x is not a function'

    // The engine takes the failure of the hook for its log and goes on with the run.
    let load: Load | undefined

    await broken.load(async one => void (load = one)).catch(() => undefined)
    await broken.settle()
    broken.session.broken = undefined
    if (load === undefined) throw new Error('no load')
    expect(await list(load)).toEqual({ deny: 'Crew did not start in this session, so no tool runs in it. End your turn.' })
    expect(await list(await runOf('gone').load())).toEqual({ deny: 'Crew did not start in this session, so no tool runs in it. End your turn.' })
    // The seat that is there works.
    expect(await list(await runOf('orders').load())).toEqual({ result: 'listed' })
  })

  /** What he types and what the manager's model does in the turn that begins with it. */
  async function turnOf(main: Process, first: Load, text: string, act: () => Promise<unknown>): Promise<void> {
    await types(first, text)
    await first.raise('turn.start', { text }, {})
    await act()
    await first.raise('turn.complete', { messageCount: 1 }, undefined)
    await main.advance(4000)
  }
  const asks = async (load: Load, text: string): Promise<string> => JSON.stringify(await load.raise('tool.call', { tool: 'mcp__crew__change', text }))
  /** The order of a wish as the member that changes Crew gets it. */
  const orderOf = (at: Shop, work: string): string =>
    [...at.sys.files]
      .filter(([path]) => path.includes('/outbox/manager'))
      .flatMap(([, text]) => text.split('\n'))
      .flatMap(line => (line.includes(`"work":"${work}"`) ? [(JSON.parse(line) as { text: string }).text] : []))
      .join('\n')
  const EARLIER = 'The boss typed earlier, for another wish:\n'

  test('two prompts in one turn, and a word of his before the second wish goes out: that order holds his words for it all the same', SLOW, async () => {
    const at = await shop()
    const { first } = await opened(at)

    await types(first, 'put a star in front of the open tab')
    await first.raise('turn.start', { text: 'put a star in front of the open tab' }, {})
    await types(first, 'and make the member names in the pane capitals')
    await asks(first, 'A star.')
    await types(first, 'ok thanks')
    await asks(first, 'Member names in capitals.')
    expect(orderOf(at, 'W-1')).toBe("The boss typed, oldest first:\n  put a star in front of the open tab\n  and make the member names in the pane capitals\nThe manager's order:\nA star.")
    expect(orderOf(at, 'W-2')).toBe(`${EARLIER}  put a star in front of the open tab\n  and make the member names in the pane capitals\nThe boss typed, oldest first:\n  ok thanks\nThe manager's order:\nMember names in capitals.`)
  })

  test('one prompt with two wishes, the second handed over after a question: both orders hold that prompt', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const both = 'in this pane: a star on the open tab, and the cost of each member in another colour'

    await turnOf(main, first, both, () => asks(first, 'A star.'))
    await turnOf(main, first, 'red', () => asks(first, 'The cost of each member in red.'))
    expect(orderOf(at, 'W-2')).toBe(`${EARLIER}  ${both}\nThe boss typed, oldest first:\n  red\nThe manager's order:\nThe cost of each member in red.`)
  })

  test('the first prompt after a /resume back into the conversation is on record: the wish in it goes out with his words', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await first.raise('session.end', { reason: 'resume' }, undefined)
    await main.advance(2000)
    await turnOf(main, first, 'a star on the open tab', () => asks(first, 'A star.'))
    expect(orderOf(at, 'W-1')).toBe("The boss typed, oldest first:\n  a star on the open tab\nThe manager's order:\nA star.")
  })

  test('a prompt that ends one wish and asks for the next is the next one’s, however the first is closed', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const closes = [(work: string) => first.raise('tool.call', { tool: 'mcp__crew__work', action: 'close', work }), (work: string) => crew(first, `close ${work}`)]

    for (const [n, close] of closes.entries()) {
      const [one, two] = [`make the tabs capital ${n}`, `great, that is done. Now show the cost of each member in red ${n}`]

      await turnOf(main, first, one, () => asks(first, 'Capitals.'))
      await turnOf(main, first, two, async () => {
        await close(`W-${2 * n + 1}`)
        await asks(first, 'Cost in red.')
      })

      const words = orderOf(at, `W-${2 * n + 2}`)

      expect(words.slice(words.indexOf('The boss typed, oldest first:'))).toBe(`The boss typed, oldest first:\n  ${two}\nThe manager's order:\nCost in red.`)
      expect(words.slice(0, words.indexOf('The boss typed, oldest first:'))).toContain(`  ${one}\n`)
    }
  })

  test('nor does closing the last wish, or taking a change back, take away what he said of the next one', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const wanted = 'show the cost of each member in colour, right of the name'

    await turnOf(main, first, 'make the tabs capital', () => asks(first, 'Capitals.'))
    await turnOf(main, first, wanted, async () => undefined)
    // The report of the first one came: the manager closes it in the turn of that mail.
    await first.raise('turn.start', { text: '[crew] mail' }, {})
    await first.raise('tool.call', { tool: 'mcp__crew__work', action: 'close', work: 'W-1' })
    await first.raise('turn.complete', { messageCount: 1 }, undefined)
    await main.advance(4000)
    await at.release('a star')
    expect(await crew(first, 'back')).toBe('Crew back · removed: a star')
    await turnOf(main, first, 'red', () => asks(first, 'Cost of each member in red.'))
    expect(orderOf(at, 'W-2')).toBe(`${EARLIER}  make the tabs capital\nThe boss typed, oldest first:\n  ${wanted}\n  red\nThe manager's order:\nCost of each member in red.`)
  })

  test('what he types while an order is on its way to the disk was not in it: it is new in the next one', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await types(first, 'make the tabs capital')
    await first.raise('turn.start', { text: 'make the tabs capital' }, {})

    const go = main.hold(path => path.includes('/outbox/'), 'write')
    const asked = asks(first, 'Capitals.')

    await main.settle()
    await types(first, 'show the cost in red')
    go()
    await asked
    await main.settle()
    expect((note(main) as TurnNote).typed).toEqual([{ text: 'make the tabs capital', wish: 'W-1' }, { text: 'show the cost in red' }])
  })

  test('a prompt that another hook stops while an order goes out is off the record, and the words of that order stay marked', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await types(first, 'make the tabs capital')
    await first.raise('turn.start', { text: 'make the tabs capital' }, {})

    let drop = (): void => undefined
    const typed = first.raise('prompt.submit', { text: 'and the cost in red', origin: { kind: 'composer' } }, new Promise<{ drop: string }>(resolve => (drop = () => resolve({ drop: 'a hook of his said no' }))))

    await main.settle()
    // It is on its way in at this moment, so this order may hold it.
    await asks(first, 'Capitals.')
    drop()
    await typed
    expect((note(main) as TurnNote).typed).toEqual([{ text: 'make the tabs capital', wish: 'W-1' }])
  })

  test('an order that goes on with a wish has his first words for it too, as his words for it', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await turnOf(main, first, 'make the tabs capital', () => asks(first, 'Capitals.'))
    await turnOf(main, first, 'no, only the open one', async () => {
      await first.raise('tool.call', { tool: 'mcp__crew__change', text: 'Only the open tab.', change: 'W-1' })
    })
    expect(orderOf(at, 'W-1').split("Capitals.\n")[1]).toBe("The boss typed, oldest first:\n  make the tabs capital\n  no, only the open one\nThe manager's order:\nOnly the open tab.")
  })

  test('a prompt, a turn or a `/crew` that comes before the start of the load is over: what he typed before is kept, and the role is decided once', SLOW, async () => {
    const acts: ((load: Load) => Promise<unknown>)[] = [load => types(load, 'in red please'), load => load.raise('turn.start', { text: 'in red please' }, {}), load => crew(load, 'status')]

    for (const [n, act] of acts.entries()) {
      const at = await shop()
      const { main, first } = await opened(at)

      await turnOf(main, first, 'I want the cost of each member in the pane', async () => undefined)

      const go = main.hold(path => path.includes('/registry/'), 'read')
      const next = await main.load(async load => {
        await main.settle()

        const sent = act(load)

        await main.settle()
        go()
        await sent
      })

      expect((note(main) as TurnNote).typed.map(one => one.text)).toEqual(['I want the cost of each member in the pane', ...(n === 0 ? ['in red please'] : [])])
      expect(next.tools.filter(tool => tool === 'change')).toEqual(['change'])
    }
  })

  test('what he typed for a wish is marked as that in the next one: not a new wish after it was sent', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)
    const typed = (): Typed => typedOf((note(main) as TurnNote).typed)

    await turnOf(main, first, 'make the tabs capital', async () => {
      // One prompt can hold two wishes: both orders carry it.
      expect(await asks(first, 'Capitals.')).not.toContain('NOT SENT')
      expect(await asks(first, 'A star.')).not.toContain('NOT SENT')
    })
    expect(orderOf(at, 'W-2')).toBe(`${EARLIER}  make the tabs capital\nThe manager's order:\nA star.`)
    await turnOf(main, first, 'hello', async () => undefined)
    expect(typed()).toEqual({ before: ['make the tabs capital'], now: ['hello'] })
    // One that was not sent leaves them: he is about to say it again.
    await turnOf(main, first, 'wider', async () => expect(await asks(first, '')).toContain('NOT SENT'))
    await turnOf(main, first, 'the pane I mean', async () => undefined)
    expect(typed()).toEqual({ before: [], now: ['hello', 'wider', 'the pane I mean'] })
  })

  test('a `/crew` that comes with the load waits for the start: the crew answers it, and not "no crew here"', SLOW, async () => {
    const at = await shop()
    const { main } = await opened(at)
    let answer = ''

    await main.load(async (load) => {
      answer = await crew(load, 'status')
    })
    expect(answer).toContain('manager · ')
    expect(answer).not.toContain('no crew here')
  })

  test('`/clear` empties what he typed', SLOW, async () => {
    const at = await shop()
    const { main, first } = await opened(at)

    await types(first, 'make the tabs capital')
    await main.clear(first, 'dddddddd-0000-4000-8000-000000000004')
    expect(note(main)).toBeUndefined()

    // And the office of the new conversation still takes a change in.
    await main.advance(6000)
    await at.release('a star')
    await main.advance(16_000)
    expect(await at.live.on()).not.toBe(at.base)
  })
})

describe('a version that does not start', () => {
  test('the start of the session throws: the version before is on again at once, the engine is asked to look, and the old one says why', SLOW, async () => {
    const at = await shop()
    const { main } = await opened(at)

    await at.release('a star')
    await main.advance(16_000)
    expect(await at.live.on()).not.toBe(at.base)
    main.asked.calls = 0
    main.session.broken = 'x is not a function'

    const bad = await main.load()

    await main.settle()
    expect(await at.live.on()).toBe(at.base)
    expect(await crew(bad, 'status')).toMatch(/^the crew did not start · x is not a function · crew-back\.(command|sh|cmd) takes the last change out$/)
    await main.advance(2000)
    expect(main.asked.calls).toBeGreaterThan(0)
    main.session.broken = undefined

    const next = await main.load()

    await main.advance(6000)
    expect(said(next)).toEqual(['Crew change did not start · a star · x is not a function'])
    await main.advance(30_000)
    expect(await at.live.on()).toBe(at.base)
    expect(await crew(next, 'back')).toBe('Crew back · removed: a star')
  })

  test('a start that fails where nothing is being tried changes no version, and `/crew` says what happened', SLOW, async () => {
    const at = await shop()
    const main = terminal(at.sys)

    main.session.broken = 'x'

    const bad = await main.load()

    await main.settle()
    expect(await at.live.on()).toBe(at.base)
    expect(await crew(bad, 'changes')).toStartWith('the crew did not start · x · crew-back.')
  })
})
