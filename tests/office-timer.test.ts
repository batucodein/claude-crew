import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import type { CrewFile, Sys } from '../src/core/types'
import { createOffice } from '../src/host/host'
import { saveCrew } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'

// The office on its own timer (autoTick), with a clock the test moves: `sleep` resolves only when the test's clock
// has passed its time, as a real timer does. From the review of the cold-start hold.

const OFFICE = '/Users/b/crew/shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
const HOME = '/Users/b'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)

function crewOf(names: string[]): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const [at, name] of names.entries()) {
    const d = String(at + 1)
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [PLUGIN_ROOT, HOME], sessionId: `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  return { ...crew, members: crew.members.map(member => ({ ...member, started: true })) }
}

async function flush(): Promise<void> {
  for (let n = 0; n < 3000; n++) await Promise.resolve()
}

describe('how long a cold start holds the others when the first run gets no answer (PROTOCOL 6 Cold start: 10 s at most)', () => {
  test('the others start ten seconds after the first, also when the office had been idle and its timer sleeps 15 s (found by the review: 15 s)', async () => {
    const names = ['orders', 'payments', 'inventory']
    const fake = fakeSys({ home: HOME, files: Object.fromEntries(names.map(name => [`/code/${name}/go.mod`, `module ${name}\n`])) })
    const timers: { at: number; ms: number; wake: () => void }[] = []
    const slept: number[] = []
    const sys: Sys = {
      now: fake.now,
      read: fake.read,
      write: fake.write,
      create: fake.create,
      list: fake.list,
      look: fake.look,
      there: fake.there,
      remove: fake.remove,
      rename: fake.rename,
      real: fake.real,
      exec: fake.exec,
      spawn: fake.spawn,
      storeGet: fake.storeGet,
      storeSet: fake.storeSet,
      storeEnsure: fake.storeEnsure,
      storeKeys: fake.storeKeys,
      storeDrop: fake.storeDrop,
      classify: fake.classify,
      log: fake.log,
      home: fake.home,
      claude: fake.claude,
      sshEnv: fake.sshEnv,
      sleep: ms =>
        new Promise<void>(resolve => {
          slept.push(ms)
          timers.push({ at: fake.clock.now + ms, ms, wake: resolve })
        }),
    }

    /** Moves the clock, waking every timer on the way in its order. */
    async function advance(ms: number): Promise<void> {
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

    await saveCrew(fake, OFFICE, crewOf(names))
    fake.onExec(argv => (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
    // The provider is slow: no run gets an answer; a child stays until the office ends it.
    fake.onSpawn(async (_req, child) => {
      await child.stopped

      return { stdout: [], code: null }
    })

    const office = createOffice({
      sys,
      office: OFFICE,
      pluginRoot: PLUGIN_ROOT,
      nonce: 'manager-session@1',
      sessionId: async () => 'mmmmmmmm-0000-4000-8000-000000000000',
      submit: async () => undefined,
      ui: { changed: () => undefined, toast: () => undefined, notify: () => undefined, line: () => undefined },
    })

    await office.start()
    await flush()

    // Nothing to do for five minutes: the timer has slowed down.
    await advance(5 * 60_000)

    expect(slept.at(-1)).toBe(15_000)

    // Right after a look of the timer, the boss asks for a feature: three orders leave at the end of the manager's turn.
    office.turnStart('boss')
    expect(await office.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
    for (const name of names) expect(await office.send({ kind: 'order', to: name, work: 'W-1', text: `Build the ${name} part.` })).toStartWith('sent #m')
    office.turnEnd()
    await flush()

    const startedAt = fake.clock.now
    const seats = (): string[] => fake.spawned.map(req => req.env.CREW_SEAT ?? '')

    expect(seats()).toEqual(['orders'])

    // Second by second, until the others have started.
    let heldMs = -1

    for (let second = 1; second <= 20 && heldMs < 0; second++) {
      await advance(1000)

      if (seats().length === 3) heldMs = fake.clock.now - startedAt
    }

    office.stop()
    await flush()
    // PROTOCOL 6 Cold start: "for 10 s at most".
    expect(heldMs).toBeGreaterThan(0)
    expect(heldMs).toBeLessThanOrEqual(10_000)
  })
})
