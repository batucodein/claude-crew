// A change to Crew goes live in an open crew (src/host/change.ts): the office's steps one by one, on the real store
// (src/io/code.ts) and the real live folder (src/io/live.ts), on the stand-in machine and its git. A load of new code is
// a new changer on the same disk. The office itself around it: tests/office-change.test.ts.

import { describe, expect, test } from 'claude-code/testing'

import { newCrew, openWork } from '../src/core/config'
import { HOLD_MS, wishOf } from '../src/core/golive'
import { shortId } from '../src/core/live'
import type { CrewFile } from '../src/core/types'
import { createChanger, startFailed } from '../src/host/change'
import type { ChangeDeps, Desk, Facts, OfficeChanger } from '../src/host/change'
import type { Checks } from '../src/io/checks'
import { codeOf } from '../src/io/code'
import type { Code } from '../src/io/code'
import { liveOf } from '../src/io/live'
import type { Live } from '../src/io/live'
import { fakeStore } from './helpers/fakestore'
import type { FakeStore } from './helpers/fakestore'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { SLOW } from './helpers/slow'

const SRC = '/code/crew'
const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const LIVE = `${OFFICE}/.crew/live`
const CLONE = `${OFFICE}/members/crew-dev/code`
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0)

const FREE: Facts = { runs: [], turn: false, busy: false, brief: false }
const GO = { starts: true, hands: true }
const STILL = { starts: false, hands: false }

type Shop = {
  sys: FakeSys
  git: FakeStore
  code: Code
  live: Live
  /** Another version on `live` of the store, as the tool `release` leaves it. */
  release: (note: string, wish?: string) => Promise<string>
  /** A new version of the delivered Crew. */
  deliver: (version: string, text?: string) => void
}

async function shop(): Promise<Shop> {
  const sys = fakeSys({ home: HOME, now: NOW })
  const git = fakeStore(sys)
  const files: Record<string, string> = {
    '.claude-plugin/plugin.json': '{"name":"crew","version":"0.1.3"}',
    'hooks/hooks.json': '{"modules":["./register.tsx"]}',
    'hooks/register.tsx': 'one\nif (guardTool(x)) stop()\ntwo\n',
    'src/a.ts': 'a\n',
    'src/b.ts': 'b\n',
    'src/core/guard.ts': 'guard\n',
  }

  for (const [name, text] of Object.entries(files)) sys.files.set(`${SRC}/${name}`, text)

  git.commit(SRC, 'one')
  sys.onExec((argv, opts) => git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })

  const code = codeOf(sys)

  if (code === undefined) throw new Error('no home')

  let n = 0

  return {
    sys,
    git,
    code,
    live: liveOf(sys, OFFICE),
    release: async (note, wish) => {
      const got = await code.clone(CLONE, { wish: wish ?? note })

      if ('error' in got) throw new Error(got.error)

      sys.files.set(`${CLONE}/src/a.ts`, `a ${++n}\n`)

      const made = await code.candidate(CLONE, note)

      if (made === 'same' || 'refused' in made) throw new Error(JSON.stringify(made))

      const done = await code.release(made, { removed: 0, ...(wish === undefined ? {} : { wish }) })

      if ('refused' in done) throw new Error(done.refused)

      return shortId(done.commit)
    },
    deliver: (version, text) => {
      sys.files.set(`${SRC}/.claude-plugin/plugin.json`, `{"name":"crew","version":"${version}"}`)
      if (text !== undefined) sys.files.set(`${SRC}/src/a.ts`, text)
      git.commit(SRC, version)
    },
  }
}

/** One load of the code, as the office uses it. What the desk answers is the test's to set. */
type LoadOf = {
  changer: OfficeChanger
  said: string[]
  kicks: number
  nudges: number
  reloads: number
  saves: number
  turn: boolean
  elsewhere: boolean
  halted: string | undefined
  over: boolean
  team: CrewFile
  working: string[]
  /** Lets every wait of a second or more that is under way end, one after the other, for so many seconds. */
  pass: (seconds: number) => Promise<void>
  /** Looks until nothing more happens: a look, what it started beside itself, and its end. */
  looks: (facts?: Facts) => Promise<{ starts: boolean; hands: boolean }>
}

async function rest(): Promise<void> {
  for (let n = 0; n < 4000; n++) await Promise.resolve()
}

async function load(at: Shop, init: { fromLive?: boolean; checks?: Checks } = {}): Promise<LoadOf> {
  const fromLive = init.fromLive ?? true
  const mine = fromLive ? await at.live.on() : undefined
  const waits: { at: number; ring: () => void }[] = []
  let clock = 0
  const team = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOW)
  const made: Omit<LoadOf, 'changer'> = {
    said: [],
    kicks: 0,
    nudges: 0,
    reloads: 0,
    saves: 0,
    turn: false,
    elsewhere: false,
    halted: undefined,
    over: false,
    team,
    working: [],
    pass: async seconds => {
      const end = clock + seconds * 1000

      for (;;) {
        await rest()

        const next = waits.filter(one => one.at <= end).sort((a, b) => a.at - b.at)[0]

        if (next === undefined) break

        waits.splice(waits.indexOf(next), 1)
        at.sys.clock.now += next.at - clock
        clock = next.at
        next.ring()
      }

      at.sys.clock.now += end - clock
      clock = end
    },
    looks: async (facts = FREE) => {
      let last = GO

      for (let n = 0, seen = -1; n < 12 && seen !== one.kicks; n++) {
        seen = one.kicks
        last = await changer.look(facts, async () => void (one.saves += 1))
        await changer.ended(one.halted)
        await rest()
      }

      return last
    },
  }
  const desk: Desk = {
    sys: { ...at.sys, sleep: ms => (ms < 1000 ? at.sys.sleep(ms) : new Promise(ring => void waits.push({ at: clock + ms, ring }))) },
    root: fromLive ? LIVE : SRC,
    claude: async () => ['/bin/claude'],
    team: () => one.team,
    books: async () => ({ crew: one.team }),
    dev: () => 'crew-dev',
    launcher: () => 'open-shop.command',
    script: () => 'crew-back.command',
    say: (line, quiet) => void one.said.push(quiet === true ? `(${line})` : line),
    working: () => one.working,
    turn: () => one.turn,
    halted: () => one.halted,
    elsewhere: async () => one.elsewhere,
    orderedAt: async () => undefined,
    over: () => one.over,
    kick: () => void (one.kicks += 1),
    changed: () => undefined,
  }
  const change: ChangeDeps = {
    code: at.code,
    live: at.live,
    checks: () => init.checks ?? { check: async () => ({ removed: 0, known: 0 }), baseline: async () => undefined },
    interactive: true,
    fromLive,
    ...(mine === undefined ? {} : { mine }),
    idle: () => true,
    nudge: async () => void (one.nudges += 1),
    reload: async () => void (one.reloads += 1),
  }
  const changer = createChanger(change, desk)
  const one: LoadOf = Object.assign(made, { changer })

  return one
}

/** A crew whose store and live folder were made by a first wish, and the load of the code that runs from there. */
async function living(): Promise<{ at: Shop; now: LoadOf; base: string }> {
  const at = await shop()
  const first = await load(at, { fromLive: false })

  expect(await first.changer.ready()).toBeUndefined()

  const now = await load(at)

  expect(await now.looks()).toEqual(GO)
  expect(now.said).toEqual([])

  return { at, now, base: (await at.live.on()) ?? '' }
}

/** The engine loads what is on now: the next load of the code, and its looks; with `stop` three of them that do not get to their end. */
async function onTo(old: LoadOf, at: Shop, stop?: string): Promise<LoadOf> {
  old.over = true

  const next = await load(at)

  if (stop === undefined) {
    await next.looks()

    return next
  }

  for (let n = 0; n < 3; n++) {
    await next.changer.look(FREE, async () => undefined)
    await next.changer.ended(stop)
  }

  return next
}

/** What the rescue script does: its mark, the older version on, the other back files one up. */
async function script(at: Shop): Promise<void> {
  const back = (n: number): string => `${LIVE}/back${n}.json`

  at.sys.files.set(`${LIVE}/rescued`, 'rescued\n')

  const first = at.sys.files.get(back(1))

  if (first === undefined) at.sys.files.delete(`${LIVE}/hooks/hooks.json`)
  else at.sys.files.set(`${LIVE}/hooks/hooks.json`, first)

  for (const n of [1, 2]) {
    const text = at.sys.files.get(back(n + 1))

    if (text === undefined) at.sys.files.delete(back(n))
    else at.sys.files.set(back(n), text)
  }

  at.sys.files.delete(back(3))
}

/** The engine cannot load a version whose folder `bad` names. */
function refuses(at: Shop, bad: (room: string) => boolean): void {
  at.sys.onExec((argv, opts) => {
    if (!argv.includes('validate')) return at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' }

    return bad(argv.at(-1) ?? '') ? { code: 1, stdout: '\n  \u276f register.tsx: does not parse\n', stderr: '' } : { code: 0, stdout: '', stderr: '' }
  })
}

/** Crew 0.1.4 as it was delivered. */
const as14 = (at: Shop) => (room: string): boolean => (at.sys.files.get(`${room}/.claude-plugin/plugin.json`) ?? '').includes('0.1.4') && at.sys.files.get(`${room}/src/a.ts`) === 'a\n'

const ZONE = (): number => 0

describe('the first wish', () => {
  test('makes the store and the live folder; a second call finds both', async () => {
    const at = await shop()
    const one = await load(at, { fromLive: false })

    expect(await at.live.on()).toBeUndefined()
    expect(await Promise.all([one.changer.ready(), one.changer.ready()])).toEqual([undefined, undefined])
    expect(await at.live.on()).toBe(shortId((await at.code.live()) ?? ''))
    expect(await at.live.before()).toEqual([])
    expect(await one.changer.ready()).toBeUndefined()
    // Nothing of his is in it: nothing to say and nothing to wait for.
    expect(await one.looks()).toEqual(GO)
    expect(one.said).toEqual([])
    expect(await one.changer.changes(() => 0)).toStartWith('no changes\n')
  })

  test('the reason when it cannot be, and the next call tries again', async () => {
    const at = await shop()
    const one = await load(at, { fromLive: false })

    at.sys.onExec(() => ({ code: -1, stdout: '', stderr: '' }))
    expect(await one.changer.ready()).toBe('git was not found: install Git for Windows or put it on PATH')
    at.sys.onExec((argv, opts) => at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })
    expect(await one.changer.ready()).toBeUndefined()
  })

  test('where nobody asked for a change, nothing is made, read by git, or said', async () => {
    const at = await shop()
    const one = await load(at, { fromLive: false })

    at.sys.execs.length = 0
    expect(await one.looks()).toEqual(GO)
    expect(at.sys.execs).toEqual([])
    expect([...at.sys.files.keys()].filter(path => path.includes('/.crew/'))).toEqual([])
    expect([await one.changer.back(), await one.changer.now(), await one.changer.changes(() => 0)]).toEqual(['no changes', 'no change waits', 'no changes'])
    expect(await one.changer.facts('back')).toEqual([])
  })
})

describe('a change goes live', () => {
  test('nobody works: the books are saved, the folder is switched, the engine is pushed, and nothing is started or handed over until it has loaded', async () => {
    const { at, now, base } = await living()
    const star = await at.release('a star behind the tab')

    expect(await now.looks()).toEqual(STILL)
    expect(now.saves).toBe(1)
    expect(await at.live.on()).toBe(star)
    expect(await at.live.before()).toEqual([base])
    expect({ ...(await at.live.state()).trying, at: 0 }).toEqual({ to: star, from: base, at: 0, say: ['Crew changed · a star behind the tab'] })
    expect([now.nudges, now.reloads]).toEqual([1, 0])
    // It is never written a second time while the engine takes its time: a new time alone makes it load again.
    const written = at.sys.files.get(`${LIVE}/hooks/hooks.json`)

    at.sys.files.set(`${LIVE}/hooks/hooks.json`, `${written} `)
    await now.looks()
    expect(at.sys.files.get(`${LIVE}/hooks/hooks.json`)).toBe(`${written} `)

    // The load that comes: its first look starts nothing, and with it the change is proven and said.
    now.over = true

    const next = await load(at)

    expect(await next.changer.look(FREE, async () => undefined)).toEqual(STILL)
    expect(next.said).toEqual([])
    await next.changer.ended(undefined)
    expect(next.said).toEqual(['Crew changed · a star behind the tab'])
    expect(await at.live.state()).toEqual({})
    expect(await next.looks()).toEqual(GO)

    // And never again.
    const later = await load(at)

    expect(await later.looks()).toEqual(GO)
    expect(later.said).toEqual([])
  })

  test('a member works: new runs are kept back for ten minutes, hand-overs go on; then the runs may start until it has ended', async () => {
    const { at, now } = await living()
    const busy = { ...FREE, runs: [{ seat: 'orders', works: [] }] }

    await at.release('a star')
    now.working = ['orders']
    expect(await now.looks(busy)).toEqual({ starts: false, hands: true })
    expect(now.changer.view(['orders'])).toEqual({ text: 'change · a star · waits for orders', until: ' · waits for orders', now: true })
    at.sys.clock.now += HOLD_MS
    expect(await now.looks(busy)).toEqual(GO)
    expect(await now.looks({ ...FREE, runs: [{ seat: 'web', works: [] }] })).toEqual({ starts: false, hands: true })
    expect(await now.looks()).toEqual(STILL)
    expect(now.nudges).toBe(1)
  })

  test('`/crew now`: it does not wait for the members, but for a turn, and for a run that has released', async () => {
    const { at, now } = await living()
    const work = openWork(now.team, 'Crew: a star', NOW)

    now.team = work.crew
    expect(await now.changer.now()).toBe('no change waits')
    await at.release('a star', wishOf(now.team, 'W-1'))

    const dev = { ...FREE, runs: [{ seat: 'crew-dev', works: ['W-1'] }] }

    expect(await now.looks(dev)).toEqual({ starts: false, hands: true })
    expect(await now.changer.now()).toBe('change · a star · now')
    expect(await now.looks(dev)).toEqual({ starts: false, hands: true })
    expect(await now.looks({ ...FREE, turn: true })).toEqual({ starts: false, hands: true })
    expect(await now.looks({ ...FREE, runs: [{ seat: 'orders', works: ['W-1x'] }] })).toEqual(STILL)
    expect(now.nudges).toBe(1)
    expect(await now.changer.now()).toBe('already going in')
  })

  test('something that is over in a moment is waited for without a start or a hand-over, ten seconds at most', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks({ ...FREE, brief: true })
    expect(now.changer.clear({ ...FREE, brief: true })).toBe(true)
    expect(await now.looks({ ...FREE, brief: true })).toEqual(STILL)
    at.sys.clock.now += 10_000
    expect(await now.looks({ ...FREE, brief: true })).toEqual({ starts: false, hands: true })
    expect(await now.looks()).toEqual(STILL)
  })

  test('the push: a call a second and ten at most, then the engine’s own command once; never in a turn; after a minute the old code goes on', async () => {
    const { at, now, base } = await living()

    const star = await at.release('a star')

    await now.looks()
    now.turn = true
    await now.pass(120)
    expect([now.nudges, now.reloads]).toEqual([1, 0])
    now.turn = false
    await now.pass(5)
    expect(now.nudges).toBe(6)
    await now.pass(30)
    expect([now.nudges, now.reloads]).toEqual([10, 1])
    expect(await now.looks()).toEqual(STILL)
    await now.pass(40)
    expect(now.said).toEqual(['Crew change ready · reopen with open-shop.command'])
    expect(await now.looks()).toEqual(GO)
    expect([now.nudges, now.reloads]).toEqual([10, 1])
    expect(await at.live.on()).toBe(star)
    // Taken back then: the folder is right for the next start, and this session, which never left the old one, says no more.
    expect(await now.changer.back()).toBe('Crew back · removed: a star · reopen with open-shop.command')
    await now.looks()
    expect(await at.live.on()).toBe(base)
    expect(now.nudges).toBeLessThanOrEqual(11)
  })

  test('a session that was not loaded from the live folder: switched at once for the next start, and he is told once', async () => {
    const at = await shop()
    const one = await load(at, { fromLive: false })

    await one.changer.ready()

    const star = await at.release('a star')

    expect(await one.looks({ ...FREE, runs: [{ seat: 'orders', works: [] }] })).toEqual(GO)
    expect(await at.live.on()).toBe(star)
    expect(one.said).toEqual(['Crew change ready · reopen with open-shop.command'])
    expect([one.nudges, one.reloads]).toEqual([0, 0])
    expect(one.changer.view([])).toEqual({ text: 'change · a star · reopen with open-shop.command', until: ' · reopen with open-shop.command', now: false })
    await one.looks()
    expect(one.said.length).toBe(1)

    // Opened again: it proves itself there, and is said.
    const next = await load(at)

    await next.looks()
    expect(next.said).toEqual(['Crew changed · a star'])
  })

  test('two changes at once: both lines, oldest first, and the script leads past the one that was never at work here', async () => {
    const { at, now, base } = await living()

    await at.release('one')
    await at.release('two')
    await now.looks()
    expect((await at.live.state()).trying?.say).toEqual(['Crew changed · one', 'Crew changed · two'])
    expect(await at.live.before()).toEqual([base])
  })

  test('a disk that takes no switch: said once, the old one stays on, and it is tried again a minute later', async () => {
    const { at, now, base } = await living()

    await at.release('a star')

    const write = at.sys.rename

    at.sys.rename = async () => Promise.reject(new Error('the disk is full'))

    const real = at.sys.write

    at.sys.write = async (path, text) => (path.startsWith(LIVE) ? Promise.reject(new Error('the disk is full')) : real(path, text))
    expect(await now.looks()).toEqual(GO)
    expect(await at.live.on()).toBe(base)
    expect(now.said).toEqual(['(Crew change not ready · the disk is full)'])
    at.sys.write = real
    at.sys.rename = write
    expect(await now.looks()).toEqual(GO)
    at.sys.clock.now += 60_000
    expect(await now.looks()).toEqual(STILL)
    expect(now.said.length).toBe(1)
  })
})

describe('a version whose code does not load', () => {
  test('is never switched on: the reason once, the old one stays, and the way back is not asked', async () => {
    const { at, now, base } = await living()
    const asked: string[][] = []

    at.sys.onExec((argv, opts) => {
      if (!argv.includes('validate')) return at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' }

      asked.push(argv)

      return { code: 1, stdout: `Validating hooks: ${argv.at(-1)}/hooks/hooks.json\n\n\u2718 Found 1 error:\n\n  \u276f modules.../register.tsx: does not parse: Expected ";"\n\n\u2718 Validation failed\n`, stderr: '' }
    })

    const star = await at.release('a star')

    expect(await now.looks()).toEqual(GO)
    expect(asked).toEqual([['/bin/claude', 'plugin', 'validate', `${LIVE}/v/${star}`]])
    expect(now.said).toEqual(['(Crew change not ready · modules.../register.tsx: does not parse: Expected ";")'])
    expect(await at.live.on()).toBe(base)
    expect(await now.changer.back()).toBe('Crew back · removed: a star')
    expect(await now.looks()).toEqual(GO)
    expect(asked.length).toBe(1)
  })

  test('an update that does not load, repaired by a change of his: `/crew back` would lead onto it, so it says so and moves nothing', async () => {
    const { at, now, base } = await living()
    const broken = (room: string): boolean => (at.sys.files.get(`${room}/.claude-plugin/plugin.json`) ?? '').includes('0.1.4') && at.sys.files.get(`${room}/src/a.ts`) === 'a\n'

    at.sys.onExec((argv, opts) => {
      if (!argv.includes('validate')) return at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' }

      return broken(argv.at(-1) ?? '') ? { code: 1, stdout: '\n  \u276f register.tsx: does not parse\n', stderr: '' } : { code: 0, stdout: '', stderr: '' }
    })
    at.deliver('0.1.4')

    const old = await onTo(now, at)

    expect(await at.live.on()).toBe(base)

    const fix = await at.release('repairs 0.1.4')

    at.sys.clock.now += 61_000
    await old.looks()

    const fixed = await onTo(old, at)

    expect(await at.live.on()).toBe(fix)

    const store = await at.code.live()

    for (let n = 0; n < 2; n++) {
      expect(await fixed.changer.back()).toBe('not taken back · Crew 0.1.4 does not start here')
      at.sys.clock.now += 61_000
      await fixed.looks()
    }

    expect([await at.live.on(), await at.code.live()]).toEqual([fix, store])
    expect(await fixed.changer.changes(() => 0)).toStartWith('1 ')
  })

  test('the same where this crew learns it only now: whether a version that was never at work here loads is asked before anything moves', async () => {
    const { at, now } = await living()

    at.deliver('0.1.4')

    const update = await onTo(await onTo(now, at), at)
    const fix = await at.release('a star')

    await update.looks()

    const on = await onTo(update, at)
    const store = await at.code.live()

    at.sys.files.delete(`${LIVE}/tried.json`)
    refuses(at, () => true)
    expect(await on.changer.back()).toBe('not taken back · Crew 0.1.4 does not start here')
    await on.looks()
    expect([await at.live.on(), await at.code.live()]).toEqual([fix, store])
    expect(await on.changer.changes(ZONE)).toStartWith('1 ')
  })

  test('an update that waits beside his change and does not load: `/crew back` leads to the version his change was made on', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    refuses(at, room => (at.sys.files.get(`${room}/.claude-plugin/plugin.json`) ?? '').includes('0.1.4'))
    at.deliver('0.1.4', 'a of the update\n')

    const on = await onTo(now, at)

    expect(await on.changer.back()).toBe('Crew back · removed: a star')
    await on.looks()
    expect(await at.live.on()).toBe(base)
    on.over = true

    // The checks of the update refuse it for the same reason.
    const next = await load(at, { checks: { check: async () => ({ refused: 'its code does not load' }), baseline: async () => undefined } })

    await next.looks()
    expect(await at.live.on()).toBe(base)
    expect(await next.changer.changes(ZONE)).toMatch(/^no changes\n .* {2}Crew 0\.1\.3 · \w+\nCrew 0\.1\.4 waits/)
    expect(await next.changer.back()).toBe('no changes')
  })

  test('a change that waits and is not on here goes all the same: nothing here has to lead away from it', async () => {
    const { at, now, base } = await living()

    refuses(at, as14(at))
    at.deliver('0.1.4')

    const old = await onTo(now, at)

    await at.release('a star')
    at.sys.clock.now += 61_000
    await old.looks({ ...FREE, runs: [{ seat: 'orders', works: [] }] })
    expect(old.changer.view(['orders'])?.text).toStartWith('change · a star')
    expect(await old.changer.facts('back')).toEqual(['removes: a star'])
    expect(await old.changer.back()).toBe('Crew back · removed: a star')
    at.sys.clock.now += 61_000
    await old.looks()
    expect(await at.live.on()).toBe(base)
    expect((await at.code.changes())[0]?.update).toBe('0.1.4')
  })

  test('one that is on its way in counts as on: the engine is loading it already', async () => {
    const { at, now } = await living()

    refuses(at, as14(at))
    at.deliver('0.1.4')

    const old = await onTo(now, at)
    const star = await at.release('a star')

    at.sys.clock.now += 61_000
    await old.looks()
    expect(await at.live.on()).toBe(star)
    expect(await old.changer.back()).toBe('not taken back · Crew 0.1.4 does not start here')
  })

  test('a change made on a version that is at work here goes, whatever became of the update that is installed', async () => {
    const { at, now, base } = await living()

    refuses(at, as14(at))
    at.deliver('0.1.4')

    const old = await onTo(now, at)

    await at.release('repair')
    at.sys.clock.now += 61_000
    await old.looks()

    const repaired = await onTo(old, at)

    // Below it is only the update that does not start here: the script is the way out, and takes both.
    expect(await repaired.changer.back()).toBe('not taken back · Crew 0.1.4 does not start here')
    repaired.over = true
    await script(at)

    const back = await load(at)

    await back.looks()
    expect(await at.live.on()).toBe(base)
    expect(shortId((await at.code.live()) ?? '')).toBe(base)

    const star = await at.release('a star')

    at.sys.clock.now += 61_000
    await back.looks()
    expect(await at.live.on()).toBe(star)

    const next = await onTo(back, at)

    expect(await next.changer.facts('back')).toEqual(['removes: a star'])
    expect(await next.changer.back()).toBe('Crew back · removed: a star')
    await next.looks()
    expect(await at.live.on()).toBe(base)
    expect(shortId((await at.code.live()) ?? '')).toBe(base)
  })

  test('an update that does not load: the list says why it is not on, `/crew now` has nothing to put on, and the next order is told; until it loads after all', async () => {
    const { at, now, base } = await living()
    let bad = true

    refuses(at, room => bad && as14(at)(room))
    at.deliver('0.1.4')

    const on = await onTo(now, at)

    expect(await at.live.on()).toBe(base)
    expect(await on.changer.changes(ZONE)).toMatch(/^no changes\n .* {2}Crew 0\.1\.4 · \w+ · did not start: register\.tsx: does not parse$/)
    expect(await on.changer.now()).toBe('no change waits')
    expect(on.changer.told()).toEqual(['The version released last did not start here: register.tsx: does not parse. Repair that first.'])
    bad = false
    at.sys.clock.now += 61_000
    await on.looks()
    expect(on.changer.told()).toEqual([])
    expect(await at.live.on()).not.toBe(base)
  })

  test('a question that has no answer keeps nothing out', async () => {
    const { at, now } = await living()

    at.sys.onExec((argv, opts) => (argv.includes('validate') ? { code: -1, stdout: '', stderr: 'no such command' } : (at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })))
    await at.release('a star')
    expect(await now.looks()).toEqual(STILL)
  })
})

describe('the proof', () => {
  async function tried(): Promise<{ at: Shop; next: LoadOf; base: string; star: string }> {
    const { at, now, base } = await living()
    const star = await at.release('a star')

    await now.looks()
    now.over = true

    return { at, next: await load(at), base, star }
  }

  test('three looks in a row that do not get to their end: the version before is on again, the store is not touched, and the change stays out', async () => {
    const { at, next, base, star } = await tried()
    const store = await at.code.live()

    for (let n = 1; n <= 3; n++) {
      expect(await at.live.on()).toBe(star)
      expect(await next.changer.look(FREE, async () => undefined)).toEqual(STILL)
      await next.changer.ended('x is not a function')
    }

    expect(await at.live.on()).toBe(base)
    expect(await at.code.live()).toBe(store)
    await rest()
    expect(next.nudges).toBe(1)
    next.over = true

    // The version before says so, once, and does not go forward again.
    const old = await load(at)

    expect(await old.looks()).toEqual(GO)
    expect(old.said).toEqual(['Crew change did not start · a star · x is not a function'])
    expect(await at.live.on()).toBe(base)
    expect(old.changer.told()).toEqual(['The version released last did not start here: x is not a function. Repair that first.'])
    expect(await old.changer.changes(() => 0)).toContain('a star · did not start: x is not a function\n')
    expect(await old.changer.now()).toBe('no change waits')

    const again = await load(at)

    await again.looks()
    expect(again.said).toEqual([])
    expect(again.changer.told().length).toBe(1)

    // Until the store names another one.
    const repaired = await at.release('a star that starts')

    expect(await again.looks()).toEqual(STILL)
    expect(await at.live.on()).toBe(repaired)
    expect((await at.live.state()).trying?.from).toBe(base)
    expect(again.changer.told()).toEqual([])
  })

  test('a look that got to its end between two that did not: no failure', async () => {
    const { at, next, star } = await tried()

    for (const stop of ['x', 'x', undefined, 'x', 'x', 'x']) {
      await next.changer.look(FREE, async () => undefined)
      await next.changer.ended(stop)
    }

    expect(await at.live.on()).toBe(star)
    expect(next.said).toEqual(['Crew changed · a star'])
  })

  test('an office that stood still before the switch for the same reason proves it all the same; for another one it does not', async () => {
    for (const [after, stays] of [['claude not found', true], ['crew.json cannot be read', false]] as const) {
      const { at, now, base } = await living()

      now.halted = 'claude not found'

      const star = await at.release('a star')

      await now.looks()
      now.over = true

      const next = await load(at)

      next.halted = after
      for (let n = 0; n < 3; n++) {
        await next.changer.look(FREE, async () => undefined)
        await next.changer.ended(after)
      }

      expect(await at.live.on()).toBe(stays ? star : base)
    }
  })

  test('a terminal that only looks on judges nothing', async () => {
    const { at, next, star } = await tried()

    next.elsewhere = true
    for (let n = 0; n < 5; n++) {
      await next.changer.look(FREE, async () => undefined)
      await next.changer.ended('x')
    }

    expect(await at.live.on()).toBe(star)
  })

  test('a version whose first look never comes back is given up after a minute; a slow one that came is not', async () => {
    const { at, next, base } = await tried()

    await next.pass(59)
    expect(await at.live.on()).not.toBe(base)
    await next.pass(2)
    expect(await at.live.on()).toBe(base)
    expect((await at.live.state()).failed?.reason).toBe('the office does not answer')

    const other = await tried()

    await other.next.pass(30)
    await other.next.looks()
    await other.next.pass(60)
    expect(await other.at.live.on()).toBe(other.star)
  })

  test('given up while its first look was still under way: when that look ends after all, the version still counts as one that did not start here', async () => {
    const { at, next, base, star } = await tried()

    await next.changer.look(FREE, async () => undefined)
    await next.pass(61)
    expect(await at.live.on()).toBe(base)
    expect((await at.live.tried()).failed).toEqual([star])
    await next.changer.ended(undefined)
    await next.changer.ended(undefined)
    expect((await at.live.tried()).failed).toEqual([star])

    const old = await onTo(next, at)

    expect(old.said).toEqual(['Crew change did not start · a star · the office does not answer'])
    await at.release('repaired')
    await old.looks()

    const fixed = await onTo(old, at)

    expect(await fixed.changer.back()).toBe('Crew back · removed: repaired\nCrew back · removed: a star')
    await fixed.looks()
    expect(await at.live.on()).toBe(base)
  })

  test('a disk that was full at the first good look: that the version ran is noted at a later one, and the script leads to it', async () => {
    const { at, next, star } = await tried()
    const write = at.sys.write
    let full = true

    at.sys.write = async (path, text) => {
      if (full && path.includes('/tried.json')) throw new Error('no space left on device')

      return write(path, text)
    }
    await next.looks()
    expect((await at.live.tried()).ran).not.toContain(star)
    full = false
    await next.looks()
    expect((await at.live.tried()).ran).toContain(star)
    await at.release('two')
    await next.looks()
    expect((await at.live.before())[0]).toBe(star)
  })

  test('the start of the session threw: the version before is on again; not for another version, nor beside an office that holds the folder', async () => {
    const { at, base, star } = await tried()
    const error = new Error('x is\nnot a function')

    expect(await startFailed(at.live, error, 5, async () => true)).toBe(false)
    expect(await at.live.on()).toBe(star)
    expect(await startFailed(at.live, error, 5, async () => false)).toBe(true)
    expect(await at.live.on()).toBe(base)
    expect((await at.live.state()).failed).toEqual({ id: star, note: 'a star', reason: 'x is not a function', at: 5 })
    expect(await startFailed(at.live, error, 5, async () => false)).toBe(false)
  })

  test('stopped between the state and hooks.json on the way back: the next load judges it again', async () => {
    const { at, next, base, star } = await tried()
    const { trying } = await at.live.state()

    // `point` writes the state, then the way back, then hooks.json.
    await at.live.settle({ ...(trying === undefined ? {} : { trying }), failed: { id: star, note: 'a star', reason: 'x', at: 1 } })
    next.over = true

    const again = await load(at)

    expect(await again.changer.look(FREE, async () => undefined)).toEqual(STILL)
    expect(again.said).toEqual([])
    expect(await startFailed(at.live, new Error('x'), 5, async () => false)).toBe(true)
    expect(await at.live.on()).toBe(base)
  })
})

describe('/crew back', () => {
  async function two(): Promise<{ at: Shop; now: LoadOf; base: string; one: string; two: string }> {
    const { at, now, base } = await living()
    const one = await at.release('one')

    await now.looks()
    now.over = true

    const middle = await load(at)

    await middle.looks()

    const second = await at.release('two')

    await middle.looks()
    middle.over = true

    const next = await load(at)

    await next.looks()
    next.said.length = 0

    return { at, now: next, base, one, two: second }
  }

  test('takes the last change out, switches at once beside the members, and needs no proof; what was answered is not said again', async () => {
    const { at, now, one, two: last } = await two()
    const busy = { ...FREE, runs: [{ seat: 'orders', works: [] }] }

    now.working = ['orders']
    expect(await now.changer.facts('back')).toEqual(['removes: two', 'stops: orders'])
    expect(await now.changer.back()).toBe('Crew back · removed: two')
    expect(await now.changer.back()).toBe('already going back · removed: two')
    expect(await now.looks(busy)).toEqual(STILL)
    expect(await at.live.on()).toBe(one)
    expect(await at.live.state()).toEqual({})
    expect(await at.live.before()).not.toContain(last)
    expect(shortId((await at.code.live()) ?? '')).toBe(one)
  })

  test('two typed at one moment take one', async () => {
    const { at, now, one } = await two()

    expect(await Promise.all([now.changer.back(), now.changer.back()])).toEqual(['Crew back · removed: two', 'already going back · removed: two'])
    expect(shortId((await at.code.live()) ?? '')).toBe(one)
  })

  test('down to the original, and no further', async () => {
    const { at, now, base } = await two()
    let load_ = now

    for (const [note, on] of [['two', undefined], ['one', base]] as const) {
      expect(await load_.changer.back()).toBe(`Crew back · removed: ${note}`)
      await load_.looks()
      load_.over = true
      if (on !== undefined) expect(await at.live.on()).toBe(on)
      load_ = await load(at)
      await load_.looks()
      expect(load_.said).toEqual([])
    }

    expect(await load_.changer.back()).toBe('Crew back · original version')
    expect(await load_.changer.facts('back')).toEqual([])
  })

  test('a change that never was on here is taken out with no switch', async () => {
    const { at, now, two: last } = await two()

    await at.release('three')
    await now.looks({ ...FREE, runs: [{ seat: 'orders', works: [] }] })
    expect(await now.changer.facts('back')).toEqual(['removes: three'])
    expect(await now.changer.back()).toBe('Crew back · removed: three')
    expect(await now.looks()).toEqual(GO)
    expect(await at.live.on()).toBe(last)
    expect(now.nudges).toBe(0)
  })

  test('past a version that did not start here and was repaired: neither the command nor the script leads to it', async () => {
    const { at, now, base } = await living()

    await at.release('broken')
    await now.looks()
    now.over = true

    const bad = await load(at)

    for (let n = 0; n < 3; n++) {
      await bad.changer.look(FREE, async () => undefined)
      await bad.changer.ended('boom')
    }

    bad.over = true

    const old = await load(at)

    await old.looks()
    await at.release('repaired')
    await old.looks()
    old.over = true

    const next = await load(at)

    await next.looks()
    expect(next.said).toEqual(['Crew changed · broken', 'Crew changed · repaired'])
    expect(await at.live.before()).toEqual([base])
    expect(await next.changer.facts('back')).toEqual(['removes: repaired', 'removes: broken'])
    expect(await next.changer.back()).toBe('Crew back · removed: repaired\nCrew back · removed: broken')
    await next.looks()
    expect(await at.live.on()).toBe(base)
    expect(shortId((await at.code.live()) ?? '')).toBe(base)
    expect(await at.live.state()).toEqual({})
  })

  test('to a version that never was at work here: it is on trial, and when it does not start the one below it is on', async () => {
    const { at, now, base } = await living()
    const one = await at.release('one')

    await at.release('two')
    await now.looks()
    now.over = true

    const next = await load(at)

    await next.looks()
    expect(await next.changer.back()).toBe('Crew back · removed: two')
    await next.looks()
    expect(await at.live.on()).toBe(one)
    expect((await at.live.state()).trying).toMatchObject({ to: one, from: base, note: 'one' })
    next.over = true
    expect(await startFailed(at.live, new Error('boom'), 5, async () => false)).toBe(true)
    expect(await at.live.on()).toBe(base)

    const last = await load(at)

    await last.looks()
    expect(last.said).toEqual(['Crew change did not start · one · boom'])
    expect(await last.changer.back()).toBe('Crew back · removed: one')
    await last.looks()
    expect(await at.live.on()).toBe(base)
    expect(await last.changer.back()).toBe('Crew back · original version')
  })

  test('to a version that does not start, which nothing here knew any more: the next one takes that out too', async () => {
    const { at, now, base } = await living()

    await at.release('broken')
    await now.looks()

    const old = await onTo(await onTo(now, at, 'boom'), at)

    await at.release('repaired')
    await old.looks()

    const fixed = await onTo(old, at)
    const repaired = await at.live.on()

    // A power cut emptied the file that says which versions did not start here.
    at.sys.files.set(`${LIVE}/tried.json`, '')
    expect(await fixed.changer.back()).toBe('Crew back · removed: repaired')
    await fixed.looks()

    const again = await onTo(await onTo(fixed, at, 'boom'), at)

    expect(again.said).toEqual(['Crew change did not start · broken · boom'])
    expect(await at.live.on()).toBe(repaired)
    expect(await again.changer.facts('back')).toEqual(['removes: broken'])
    expect(await again.changer.back()).toBe('Crew back · removed: broken')
    await again.looks()
    expect(await at.live.on()).toBe(base)
  })

  test('while the version is still on trial: that it is on is not said after he read that it goes', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true

    const next = await load(at)

    await next.changer.look(FREE, async () => undefined)
    expect(await next.changer.back()).toBe('Crew back · removed: a star')
    await next.changer.ended(undefined)
    await rest()
    await next.looks()
    expect(next.said).toEqual([])
    expect(await at.live.on()).toBe(base)
  })

  test('what he took back is no way out of the version that comes instead', async () => {
    const { at, now, one } = await two()

    await now.changer.back()
    const other = await at.release('other')

    await now.looks()
    expect(await at.live.on()).toBe(other)
    expect((await at.live.state()).trying?.from).toBe(one)
  })

  test('from a session of the delivered Crew: the line ends with what he does next, unless nothing of his is left', async () => {
    const at = await shop()
    const one = await load(at, { fromLive: false })

    await one.changer.ready()
    await at.release('one')
    await at.release('two')
    await one.looks()
    // `/crew now` puts nothing on in this session, so the question before it names nothing.
    expect(await one.changer.facts('now')).toEqual([])
    expect(await one.changer.now()).toBe('change · two · 1 more · reopen with open-shop.command')
    expect(await one.changer.back()).toBe('Crew back · removed: two · reopen with open-shop.command')
    await one.looks()
    expect(await one.changer.back()).toBe('Crew back · removed: one')
    await one.looks()
    expect(await at.live.on()).toBe(shortId((await at.code.upstream()) ?? ''))
  })
})

describe('the rescue script ran', () => {
  test('the store follows, he reads what went, and the mark goes', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    await script(at)

    const next = await load(at)

    await next.looks()
    expect(next.said).toEqual(['Crew back · removed: a star'])
    expect(shortId((await at.code.live()) ?? '')).toBe(base)
    expect(await at.live.on()).toBe(base)
    expect(await at.live.rescued()).toBe(false)
  })

  test('after its last step the delivered Crew runs: everything of his goes from the store', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    await script(at)
    await script(at)
    expect(await at.live.on()).toBeUndefined()

    const next = await load(at, { fromLive: false })

    await next.looks()
    expect(next.said).toEqual(['Crew back · removed: a star'])
    expect(await at.code.live()).toBe(await at.code.upstream())
    expect(await at.live.rescued()).toBe(false)
  })

  test('a store that cannot follow now: the mark stays and nothing is switched on; `/crew back` tries again', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    await script(at)
    at.sys.onExec(() => ({ code: 1, stdout: '', stderr: 'fatal: locked' }))

    const next = await load(at)

    expect(await next.looks()).toEqual(GO)
    expect(next.said.length).toBe(1)
    expect(next.said[0]).toStartWith('(Crew back waits · ')
    expect(await at.live.on()).toBe(base)
    expect(await at.live.rescued()).toBe(true)
    at.sys.onExec((argv, opts) => at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })
    expect(await next.changer.back()).toBe('Crew back')
    expect(await at.live.rescued()).toBe(false)
    expect(await next.looks()).toEqual(GO)
    expect(await at.live.on()).toBe(base)
  })

  test('another crew went back further meanwhile: nothing is left to take back, and this crew follows the store', async () => {
    const { at, now, base } = await living()

    await at.release('one')
    await now.looks()

    const first = await onTo(now, at)

    await at.release('two')
    await first.looks()

    const second = await onTo(first, at)

    await at.code.back()
    await at.code.back()
    second.over = true
    await script(at)

    const next = await load(at)

    await next.looks()
    // It waits a moment for a script that is still at it, as where `live` is the very version it led to.
    await next.pass(2)
    await next.looks()
    expect(await at.live.rescued()).toBe(false)
    expect(next.said).toEqual([])
    expect(await next.changer.ready()).toBeUndefined()
    expect(await at.live.on()).toBe(base)
  })

  test('it led to an update that lies beside his changes: his last change is taken out, as with every run of the script', async () => {
    const { at, now, base } = await living()
    const star = await at.release('a star')

    await now.looks()
    at.deliver('0.1.4', 'a of the update\n')

    const on = await onTo(now, at)
    const update = shortId((await at.code.upstream()) ?? '')

    // In this crew the waiting update was at work and the version below his change never was.
    expect(await at.live.put((await at.code.upstream()) ?? '', at.code.fill)).toBeUndefined()
    await at.live.point(star, { before: [update], state: {} })
    on.over = true
    await script(at)
    expect(await at.live.on()).toBe(update)
    at.deliver('0.1.5', 'a of the next update\n')
    // Another crew on this computer took it into the store.
    await at.code.prepare({ root: SRC, live: '/Users/b/crew/two/.crew/live', claude: ['claude'] })

    const next = await load(at)

    await next.looks()
    await next.pass(2)
    await next.looks()
    expect(next.said).toContain('Crew back · removed: a star')
    expect(await at.live.rescued()).toBe(false)
    // Nothing of his is left: the store is on the Crew he has installed, which goes on here in its turn.
    expect(await at.code.live()).toBe(await at.code.upstream())
    expect(await next.changer.ready()).toBeUndefined()
    expect(new Set([base, star, update, shortId((await at.code.live()) ?? '')]).size).toBe(4)
  })

  test('one run of it takes one change, also when the start that follows is cut off before the mark is gone, or the mark cannot be removed', async () => {
    for (const how of ['cut', 'stays'] as const) {
      const { at, now } = await living()

      await at.release('one')
      await now.looks()

      const first = await onTo(now, at)
      const two = await at.release('two')

      await first.looks()
      at.deliver('0.1.4', 'a of the update\n')

      const on = await onTo(first, at)
      const update = (await at.code.upstream()) ?? ''

      // In this crew the waiting update was at work and the version below his change never was.
      expect(await at.live.put(update, at.code.fill)).toBeUndefined()
      await at.live.point(two, { before: [shortId(update)], state: {} })
      on.over = true
      await script(at)
      at.deliver('0.1.5', 'a of the next update\n')
      await at.code.prepare({ root: SRC, live: '/Users/b/crew/two/.crew/live', claude: ['claude'] })

      const remove = at.sys.remove

      at.sys.remove = async path => (path.endsWith('/rescued') ? (how === 'cut' ? new Promise<boolean>(() => undefined) : false) : remove(path))

      const cut = await load(at)
      const starts = async (one: LoadOf): Promise<void> => {
        void one.looks()
        await one.pass(2)
        await rest()
      }

      await starts(cut)
      expect(cut.said).toContain('Crew back · removed: two')
      expect((await at.code.changes())[0]?.note).toBe('one')
      cut.over = true
      if (how === 'cut') at.sys.remove = remove
      // The folder names the version the script led to until a look has got to its end.
      at.sys.files.set(`${LIVE}/hooks/hooks.json`, JSON.stringify({ modules: [`../v/${shortId(update)}/hooks/register.tsx`] }))

      const again = await load(at)

      await starts(again)
      expect(again.said).not.toContain('Crew back · removed: one')
      expect((await at.code.changes())[0]?.note).toBe('one')
      again.over = true
      // The script again: that is another run, and takes another one.
      at.sys.files.set(`${LIVE}/rescued`, 'rescued\n')
      at.sys.files.set(`${LIVE}/hooks/hooks.json`, JSON.stringify({ modules: [`../v/${shortId(update)}/hooks/register.tsx`] }))

      const more = await load(at)

      await starts(more)
      expect(more.said).toContain('Crew back · removed: one')
    }
  })

  test('beside an open session: the engine is pushed to what is on, and hooks.json is not written over', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true

    const next = await load(at)

    await next.looks()
    await script(at)
    expect(await next.looks()).toEqual(STILL)
    expect(next.nudges).toBe(1)
    expect(await at.live.on()).toBe(base)
  })
})

describe('an update of Crew', () => {
  test('without changes of his it goes live like any change', async () => {
    const { at, now } = await living()

    now.over = true
    at.deliver('0.1.4')

    const next = await load(at)

    expect(await next.looks()).toEqual(STILL)
    expect((await at.live.state()).trying?.say).toEqual([`Crew changed · ${(await at.code.changes())[0]?.note}`])
    expect((await at.code.changes())[0]?.note).toStartWith('Crew 0.1.4')
  })

  test('with changes of his it is joined, checked, released, and goes live; another crew that is at it is left alone for a quarter of an hour', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    at.deliver('0.1.4')
    at.sys.files.set(`${HOME}/.crew/joining.json`, JSON.stringify({ version: '0.1.4', at: at.sys.clock.now }))

    const waiting = await load(at)

    expect(await waiting.looks()).toEqual(GO)
    expect(at.sys.files.has(`${HOME}/.crew/joining.json`)).toBe(true)
    waiting.over = true
    at.sys.clock.now += 16 * 60_000

    const next = await load(at)

    expect(await next.looks()).toEqual(STILL)
    expect((await at.live.state()).trying?.say[0]).toStartWith('Crew changed · Crew 0.1.4')
    expect(at.sys.files.has(`${HOME}/.crew/joining.json`)).toBe(false)
    expect([...at.sys.files.keys()].filter(path => path.includes('/.crew/trial/'))).toEqual([])
  })

  test('conflicts, and tests that fail with his changes: one line each, and his version stays on', async () => {
    for (const [text, checks, line] of [
      ['a of the update\n', undefined, 'Crew 0.1.4 waits · conflicts · say: take in the update'],
      [undefined, { check: async () => ({ refused: 'a test fails' }), baseline: async () => undefined } satisfies Checks, 'Crew 0.1.4 waits · its tests fail with your changes · say: take in the update'],
    ] as const) {
      const { at, now } = await living()
      const star = await at.release('a star')

      await now.looks()
      now.over = true
      at.deliver('0.1.4', text)

      const next = await load(at, checks === undefined ? {} : { checks })

      expect(await next.looks()).toEqual(GO)
      expect(next.said).toEqual(['Crew changed · a star', `(${line})`])
      expect(await at.live.on()).toBe(star)
      expect(await next.changer.changes(() => 0)).toContain(`\n${line}`)
    }
  })

  test('taken back out of his changes it is said to wait; the last step back ends on the Crew he has installed', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    at.deliver('0.1.4')

    const joins = await load(at)

    await joins.looks()
    joins.over = true

    const joined = await load(at)

    await joined.looks()
    expect(await joined.changer.changes(() => 0)).toMatch(/^1 .* {2}Crew 0\.1\.4 · \w+\n2 .* {2}a star\n .* {2}Crew 0\.1\.4 · \w+$/)
    expect(await joined.changer.back()).toStartWith('Crew back · removed: Crew 0.1.4')
    await joined.looks()
    joined.over = true

    const old = await load(at)

    await old.looks()
    expect(await old.changer.changes(() => 0)).toMatch(/^1 .* {2}a star\n .* {2}Crew 0\.1\.3 · \w+\nCrew 0\.1\.4 waits · taken back · say: take in the update$/)
    expect(await old.changer.back()).toBe('Crew back · removed: a star')
    await old.looks()
    old.over = true

    // It never was at work here by itself: on trial, and what he took back is no way out of it.
    const upstream = shortId((await at.code.upstream()) ?? '')

    expect(await at.live.on()).toBe(upstream)
    expect((await at.live.state()).trying).toMatchObject({ to: upstream, from: base })

    const last = await load(at)

    await last.looks()
    expect(last.said[0]).toStartWith('Crew changed · Crew 0.1.4')
    expect(await last.changer.changes(() => 0)).toMatch(/^no changes\n .* {2}Crew 0\.1\.4 · \w+$/)
    expect(await last.changer.back()).toBe('Crew back · original version')
  })

  test('the last step back, typed twice before the switch: the second one takes nothing and says what is on its way out', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    at.deliver('0.1.4')

    const joined = await onTo(await onTo(now, at), at)

    expect(await joined.changer.back()).toStartWith('Crew back · removed: Crew 0.1.4')
    await joined.looks()

    const old = await onTo(joined, at)
    const star = await at.live.on()

    expect(await old.changer.back()).toBe('Crew back · removed: a star')
    await old.looks({ ...FREE, turn: true })
    expect(await at.live.on()).toBe(star)
    expect(await old.changer.facts('back')).toEqual(['removes: a star'])
    expect(await old.changer.back()).toBe('already going back · removed: a star')
  })

  test('the reason an update waits is said of that update alone, not of the next one', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    at.deliver('0.1.4', 'a of the update\n')

    const next = await onTo(now, at)

    expect(await next.changer.changes(() => 0)).toContain('\nCrew 0.1.4 waits · conflicts · say: take in the update')
    at.deliver('0.1.5', 'a of the next update\n')
    // Another crew on this computer took it into the store.
    await at.code.prepare({ root: SRC, live: '/Users/b/crew/two/.crew/live', claude: ['claude'] })
    expect(await next.changer.changes(() => 0)).toContain('\nCrew 0.1.5 waits')
    expect(await next.changer.changes(() => 0)).not.toContain('conflicts')
  })

  test('where the script went below the installed Crew, nothing says that the older one is the original', async () => {
    const { at, now, base } = await living()

    now.over = true
    at.deliver('0.1.4')

    const next = await load(at)

    await next.looks()
    next.over = true

    const on = await load(at)

    await on.looks()
    on.over = true
    at.sys.files.set(`${LIVE}/rescued`, 'rescued\n')
    at.sys.files.set(`${LIVE}/hooks/hooks.json`, at.sys.files.get(`${LIVE}/back1.json`) ?? '')
    at.sys.files.delete(`${LIVE}/back1.json`)

    const old = await load(at)

    await old.looks()
    expect(await at.live.on()).toBe(base)
    expect(await old.changer.changes(() => 0)).toMatch(/^no changes\n .* {2}Crew 0\.1\.3 · \w+\nCrew 0\.1\.4 waits · taken back · say: take in the update$/)
    expect(await at.live.on()).toBe(base)
  })

  test('while another crew is at it, `/crew changes` names the version his changes stand on and the one that waits; a crew that was closed in the middle keeps nobody waiting for good', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    at.deliver('0.1.4')
    at.sys.files.set(`${HOME}/.crew/joining.json`, JSON.stringify({ version: '0.1.4', at: at.sys.clock.now }))

    const next = await load(at)

    await next.looks()
    expect(await next.changer.changes(() => 0)).toMatch(/^1 .* {2}a star\n .* {2}Crew 0\.1\.3 · \w+\nCrew 0\.1\.4 waits$/)
    await next.pass(14 * 60)
    expect((await at.code.stands())?.waits).toBeDefined()
    await next.pass(2 * 60)
    expect((await at.code.stands())?.waits).toBeUndefined()
    expect(await next.looks()).toEqual(STILL)
    expect((await at.live.state()).trying?.say[0]).toStartWith('Crew changed · Crew 0.1.4')
  })

  test('a delivery that cannot be looked at is one line at the start, and in `/crew changes`', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    for (const name of [...at.sys.files.keys()]) if (name.startsWith(SRC)) at.sys.files.delete(name)

    const next = await load(at)

    await next.looks()
    expect(next.said[1]).toStartWith('(Crew update not taken in · ')
    expect(await next.changer.changes(() => 0)).toContain('\nCrew update not taken in · ')
  })
})

describe('a store that cannot be read', () => {
  const file = (name: string): string => `${HOME}/.crew/code.git/${name}`

  test('a branch that a power cut emptied is repaired at the next start, and by a command before that; never "no changes"', async () => {
    const { at, now, base } = await living()
    const star = await at.release('a star')

    await now.looks()
    now.over = true

    const next = await load(at)

    await next.looks()
    at.sys.files.set(file('refs/heads/live'), '')
    expect(await next.changer.changes(() => 0)).toContain('  a star\n')
    expect(shortId((await at.code.live()) ?? '')).toBe(star)

    at.sys.files.set(file('refs/heads/live'), '')
    next.over = true

    for (const fromLive of [true, false]) {
      const again = await load(at, { fromLive })

      await again.looks()
      expect(shortId((await at.code.live()) ?? '')).toBe(star)
      again.over = true
      at.sys.files.set(file('refs/heads/live'), '')
    }

    const last = await load(at)

    await last.looks()
    at.sys.files.set(file('refs/heads/live'), '')
    expect(await last.changer.back()).toBe('Crew back · removed: a star')
    await last.looks()
    expect(await at.live.on()).toBe(base)
  })

  test('where it cannot be repaired: one line with the reason and the way out that needs no store, at the start and for each command', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    at.sys.files.set(file('refs/heads/live'), '')
    at.sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal: no space left' }))

    const next = await load(at)

    expect(await next.looks()).toEqual(GO)

    const line = "Crew's changes cannot be read now · fatal: no space left · crew-back.command takes the last change out"

    expect(next.said).toContain(`(${line})`)
    expect([await next.changer.changes(() => 0), await next.changer.back(), await next.changer.now()]).toEqual([line, line, line])
  })

  test('the branches can be read and git does not answer: the list says so, it never says "no changes"', async () => {
    const { at, now } = await living()

    await at.release('a star')
    await now.looks()

    const next = await onTo(now, at)

    at.sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal: no space left' }))
    expect(await next.changer.changes(() => 0)).toBe("Crew's changes cannot be read now · the store of Crew's code cannot be read · crew-back.command takes the last change out")

    const again = await onTo(next, at)

    expect(await again.changer.changes(() => 0)).toStartWith("Crew's changes cannot be read now · ")
  })

  test('a crew that runs the delivered Crew has nothing the script could take out: the line does not name it', async () => {
    const { at, now } = await living()

    await at.release('a star')
    now.over = true
    at.sys.files.set(file('refs/heads/live'), '')
    at.sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal: no space left' }))
    for (const path of [...at.sys.files.keys()]) if (path.startsWith(`${LIVE}/`)) at.sys.files.delete(path)

    const other = await load(at, { fromLive: false })

    await other.looks()

    const line = "Crew's changes cannot be read now · fatal: no space left"

    expect(other.said).toEqual([`(${line})`])
    expect([await other.changer.changes(() => 0), await other.changer.back()]).toEqual([line, line])
  })

  test('after the script a wish does not bring back what it took out, also when the branch had to be repaired', async () => {
    const { at, now, base } = await living()

    await at.release('a star')
    await now.looks()
    now.over = true
    at.sys.files.set(`${LIVE}/rescued`, 'rescued\n')
    at.sys.files.set(`${LIVE}/hooks/hooks.json`, at.sys.files.get(`${LIVE}/back1.json`) ?? '')
    at.sys.files.delete(file('refs/heads/live'))
    at.sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal: no space left' }))

    const next = await load(at)

    await next.looks()
    expect(await at.live.rescued()).toBe(true)
    at.sys.onExec((argv, opts) => at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })
    expect(await next.changer.ready()).toBeUndefined()
    expect(await at.live.rescued()).toBe(false)
    await next.looks()
    expect([await at.live.on(), shortId((await at.code.live()) ?? '')]).toEqual([base, base])
    expect(next.said).toContain('Crew back · removed: a star')
  })
})

describe('what the manager reads about a wish', () => {
  test('released, and taken back before the report is read', async () => {
    const { at, now } = await living()

    now.team = openWork(now.team, 'Crew: a star', NOW).crew
    await at.release('a star', wishOf(now.team, 'W-1'))
    await now.changer.back()
    expect(await now.changer.about('W-1')).toBe('Released and taken back:\n  a star')
  })

  test('what was taken back cannot be read: the office does not know, it never says that nothing was released', async () => {
    const { at, now } = await living()

    now.team = openWork(now.team, 'Crew: a star', NOW).crew
    await at.release('a star', wishOf(now.team, 'W-1'))
    await now.changer.back()
    expect(await now.changer.about('W-1')).toBe('Released and taken back:\n  a star')
    at.sys.onExec((argv, opts) => (argv.includes('for-each-ref') ? { code: 128, stdout: '', stderr: 'fatal: no space left' } : (at.git.exec(argv, opts) ?? { code: 0, stdout: '[]', stderr: '' })))
    expect(await now.changer.about('W-1')).toBe('Whether W-1 is on cannot be read right now.')
  })

  test('from the store and the live folder: not yet, on, nothing released, no wish', async () => {
    const { at, now } = await living()

    now.team = openWork(openWork(openWork(now.team, 'Crew: a star', NOW).crew, 'checkout', NOW).crew, 'Crew: nothing', NOW).crew
    await at.release('one star', wishOf(now.team, 'W-1'))
    await at.release('a star', wishOf(now.team, 'W-1'))
    now.working = ['orders', 'web']
    expect(await now.changer.about('W-1')).toBe('Released, not on yet, waits for orders, web:\n  a star\n  one star')
    expect(await now.changer.about('W-2')).toBeUndefined()
    expect(await now.changer.about('W-3')).toBe('Nothing was released for W-3.')
    await now.looks()
    // hooks.json names it and the engine has yet to load it: a prompt he sends now carries the report along. Nothing is
    // to be opened again.
    expect(await now.changer.about('W-1')).toBe('Released, not on yet:\n  a star\n  one star')

    const next = await load(at)

    next.team = now.team
    await next.changer.look(FREE, async () => undefined)
    // Loaded, and on trial still.
    expect(await next.changer.about('W-1')).toBe('Released, not on yet:\n  a star\n  one star')
    await next.looks()
    expect(await next.changer.about('W-1')).toBe('Released, on now:\n  a star\n  one star')

    const other = await load(at, { fromLive: false })

    other.team = now.team
    await other.looks()
    expect(await other.changer.about('W-1')).toBe('Released, not on yet, the boss reopens with open-shop.command:\n  a star\n  one star')

    // A store that does not answer is never "nothing was released".
    at.sys.files.delete(`${HOME}/.crew/code.git/refs/heads/live`)
    expect(await other.changer.about('W-1')).toBe('Whether W-1 is on cannot be read right now.')
  })
})

describe('stopped after any single step', () => {
  /**
   * The machine goes off after its n-th step from here: no later write, removal, move or command does anything, nor what
   * is tried to put things right. (They fail; one that never came back would keep the locks this process shares with
   * the load that comes.) Answers how many steps were asked for, and what switches it on again.
   */
  function cut(sys: FakeSys, after: number): { steps: () => number; on: () => void } {
    const { write, rename, remove, exec } = sys
    let steps = 0
    const off = async (): Promise<never> => Promise.reject(new Error('the machine is off'))
    const gone = (): boolean => ++steps > after

    sys.write = async (path, text) => (gone() ? off() : write(path, text))
    sys.rename = async (from, to) => (gone() ? off() : rename(from, to))
    sys.remove = async path => (gone() ? false : remove(path))
    sys.exec = async (argv, opts) => (gone() ? { code: -1, stdout: '', stderr: 'the machine is off' } : exec(argv, opts))

    return { steps: () => steps, on: () => void Object.assign(sys, { write, rename, remove, exec }) }
  }

  /** The same disk for a new process: nothing in memory is left of the one that was stopped. */
  function restarted(at: Shop): Shop {
    const code = codeOf(at.sys)

    if (code === undefined) throw new Error('no home')

    return { ...at, code, live: liveOf(at.sys, OFFICE) }
  }

  /** Opens the crew again and again, as he would, until a load finds nothing left to do; answers every line he reads. */
  async function settled(at: Shop): Promise<string[]> {
    const said: string[] = []

    for (let n = 0; n < 5; n++) {
      // Longer than a lock that a stopped git left counts, and than the wait after a step that failed.
      at.sys.clock.now += 3 * 60_000

      const one = await load(at)
      const last = await one.looks()

      await one.pass(2)
      at.sys.clock.now += 3 * 60_000

      const later = await one.looks()

      said.push(...one.said)
      one.over = true
      if (last.starts && later.starts && one.nudges === 0) return said
    }

    throw new Error('it does not come to rest')
  }

  /**
   * How many steps lie between two that are tried here, so that the suite stays quick. With 1 every single one is: run
   * so once, apart from the suite, on 2026-12-22.
   */
  const STRIDE = 4

  /** Runs `act` with the machine off after its steps in turn, until it gets through; answers how many there were. */
  async function sweep(make: () => Promise<Shop>, act: (at: Shop, one: LoadOf) => Promise<void>, holds: (at: Shop, said: string[], n: number) => Promise<void>): Promise<number> {
    for (let n = 0; n < 200; n += STRIDE) {
      let at = await make()
      const one = await load(at)
      const power = cut(at.sys, n)

      void act(at, one)
      await rest()

      const steps = power.steps()

      power.on()
      one.over = true
      at = restarted(at)

      // Whatever hooks.json names is a version that is complete: the next start always has one to run.
      const on = await at.live.on()

      expect(on === undefined || (await at.live.ready(on))).toBe(true)
      await holds(at, await settled(at), n)
      if (steps <= n) return steps
    }

    throw new Error('it never got through')
  }

  test('the switch: the new version ends up on and proven, said once, with the way back beneath it', SLOW, async () => {
    let base = ''
    let star = ''
    const steps = await sweep(
      async () => {
        const got = await living()

        got.now.over = true
        base = got.base
        star = await got.at.release('a star')

        return got.at
      },
      async (_, one) => void (await one.looks()),
      async (at, said) => {
        expect(await at.live.on()).toBe(star)
        expect(await at.live.state()).toEqual({})
        expect(await at.live.before()).toEqual([base])
        expect(said).toEqual(['Crew changed · a star'])
      },
    )

    expect(steps).toBeGreaterThan(5)
  })

  test('a version that does not start: the one before ends up on, the store keeps the change, and he reads why', SLOW, async () => {
    let base = ''
    let star = ''
    const steps = await sweep(
      async () => {
        const got = await living()

        base = got.base
        star = await got.at.release('a star')
        await got.now.looks()
        got.now.over = true

        return got.at
      },
      async (_, one) => {
        for (let n = 0; n < 3; n++) {
          await one.changer.look(FREE, async () => undefined)
          await one.changer.ended('x')
        }

        await rest()
      },
      async (at, said) => {
        // Stopped before the third look had its say, the next start finds it on trial, and there (in this test) it works.
        const on = await at.live.on()

        expect(shortId((await at.code.live()) ?? '')).toBe(star)
        if (on === star) expect(said).toEqual(['Crew changed · a star'])
        else {
          expect(on).toBe(base)
          expect(said).toEqual(['Crew change did not start · a star · x'])
        }
      },
    )

    expect(steps).toBeGreaterThan(2)
  })

  test('`/crew back`: either nothing has happened, or the version before is on and stays on', SLOW, async () => {
    let base = ''
    let star = ''
    const steps = await sweep(
      async () => {
        const got = await living()

        base = got.base
        star = await got.at.release('a star')
        await got.now.looks()
        got.now.over = true

        const proven = await load(got.at)

        await proven.looks()
        proven.over = true

        return got.at
      },
      async (_, one) => {
        await one.looks()
        await one.changer.back()
        await one.looks()
      },
      async at => {
        const live = shortId((await at.code.live()) ?? '')

        expect([base, star]).toContain(live)
        expect(await at.live.on()).toBe(live)
        expect(await at.live.state()).toEqual({})
      },
    )

    expect(steps).toBeGreaterThan(5)
  })

  test('after the rescue script: what it took out never comes back on, and the mark goes', SLOW, async () => {
    let base = ''
    const steps = await sweep(
      async () => {
        const got = await living()

        base = got.base
        await got.at.release('a star')
        await got.now.looks()
        got.now.over = true
        got.at.sys.files.set(`${LIVE}/rescued`, 'rescued\n')
        got.at.sys.files.set(`${LIVE}/hooks/hooks.json`, got.at.sys.files.get(`${LIVE}/back1.json`) ?? '')
        got.at.sys.files.delete(`${LIVE}/back1.json`)

        return got.at
      },
      async (_, one) => void (await one.looks()),
      async at => {
        expect(await at.live.on()).toBe(base)
        expect(shortId((await at.code.live()) ?? '')).toBe(base)
        expect(await at.live.rescued()).toBe(false)
      },
    )

    expect(steps).toBeGreaterThan(2)
  })

  test('the first wish: the next one finds or makes what is missing', SLOW, async () => {
    for (let n = 0; n < 200; n += STRIDE) {
      let at = await shop()
      const one = await load(at, { fromLive: false })
      const power = cut(at.sys, n)

      void one.changer.ready()
      await rest()

      const steps = power.steps()

      power.on()
      at = restarted(at)
      at.sys.clock.now += 3 * 60_000

      const next = await load(at, { fromLive: false })

      await next.looks()
      expect(await next.changer.ready()).toBeUndefined()
      expect(await at.live.on()).toBe(shortId((await at.code.live()) ?? ''))
      if (steps <= n) return void expect(steps).toBeGreaterThan(20)
    }

    throw new Error('it never got through')
  })
})
