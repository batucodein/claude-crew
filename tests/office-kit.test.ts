import { describe, expect, test } from 'claude-code/testing'

import { addMember, changeRights, findMember, storedCrew } from '../src/core/config'
import type { KitFile } from '../src/core/kit'
import { RIGHTS_BACK, readGrants } from '../src/core/permissions'
import type { SeatStats } from '../src/core/types'
import { loadHost, saveCrew } from '../src/io/office'
import { appendRefused } from '../src/io/refused'
import { writeBeat } from '../src/io/window'
import { fire, HOME, latch, MINUTE, OFFICE, SECOND, simOf } from './helpers/sim'
import type { Sim } from './helpers/sim'
import { SLOW } from './helpers/slow'
import { wake } from './helpers/wake'

// What a member may do (PROTOCOL 19), on the office's side: what each start is laid ready with, what the member reads of
// it, what was refused to it on its way into the books, and the lines the boss reads. The real office with the real
// member side, on the machine in memory (tests/helpers/sim.ts).

const HOUR = 60 * MINUTE
const LIST = [
  { id: 'manual@market', enabled: true, installPath: '/plugins/manual' },
  { id: 'tracker@market', enabled: true, installPath: '/plugins/tracker', mcpServers: ['issues'] },
]

/** The boss's own things on that machine, and a Mac that answers for them. */
async function machine(members = ['orders', 'payments']): Promise<Sim> {
  const sim = await simOf({ members })

  for (const [path, text] of Object.entries({
    [`${HOME}/.claude.json`]: '{"mcpServers":{"linear":{"command":"linear"},"github":{"url":"https://api.githubcopilot.com/mcp/"}}}',
    [`${HOME}/.claude/skills/looks/SKILL.md`]: '# Looks',
    [`${HOME}/.claude/skills/other/SKILL.md`]: '# Other',
    '/plugins/manual/skills/ux/SKILL.md': '# Words',
  }))
    sim.sys.files.set(path, text)

  sim.knobs.exec = argv => {
    if (argv.slice(1).join(' ') === 'plugin list --json') return { code: 0, stdout: JSON.stringify(LIST), stderr: '' }
    if (argv[0] === 'uname') return { code: 0, stdout: 'Darwin 25.2.0\n', stderr: '' }

    return argv[0] === 'chmod' ? { code: 0, stdout: '', stderr: '' } : undefined
  }

  return sim
}

/** `/crew allow` and `/crew deny` as they land in crew.json; the office finds it there at its next look. */
async function change(sim: Sim, verb: 'allow' | 'deny', words: string): Promise<void> {
  const read = readGrants(words.split(' '), 'usage')

  if ('error' in read) throw new Error(read.error)

  const changed = changeRights(sim.crew(), verb, read.grants)

  if ('error' in changed) throw new Error(changed.error)

  sim.sys.clock.now += SECOND
  await saveCrew(sim.sys, OFFICE, changed.crew)
  await sim.tick(5 * SECOND)
}

/** One run of a member, for an urgent notice of the office's. */
async function woken(sim: Sim, seat: string): Promise<{ argv: string[]; frame: string }> {
  const before = sim.runs.length

  await wake(sim, seat, 'Look at the build.')
  await sim.settle()

  const run = sim.runs.slice(before).find(one => one.seat === seat)

  if (run === undefined) throw new Error(`${seat} was not started`)

  return run
}

const json = <T>(sim: Sim, path: string): T => JSON.parse(sim.sys.files.get(path) ?? 'null') as T
const kitOf = (sim: Sim, seat: string): KitFile => json(sim, sim.paths.kit(seat))
const settingsOf = (sim: Sim, seat: string, start: 'run' | 'window' = 'run'): Record<string, unknown> => json(sim, sim.paths.kitSettings(seat, start))
const listed = (sim: Sim): number => sim.sys.execs.filter(one => one.argv.slice(1).join(' ') === 'plugin list --json').length
const flag = (argv: readonly string[], name: string): string | undefined => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)
const seatOf = (sim: Sim, seat: string): SeatStats => sim.host().seats[seat] as SeatStats

describe('what a member’s run is started with', () => {
  test('nothing assigned: no server, an empty list, and `claude` is not asked what there is', async () => {
    const sim = await machine()
    const run = await woken(sim, 'orders')

    expect(run.argv).toContain('--strict-mcp-config')
    expect(run.argv).not.toContain('--mcp-config')
    expect(run.argv).not.toContain('--add-dir')
    expect(flag(run.argv, '--tools')).not.toContain('Skill')
    expect(flag(run.argv, '--settings')).toBe(sim.paths.kitSettings('orders', 'run'))
    expect(kitOf(sim, 'orders')).toEqual({ v: 1, may: ['edit', 'run'], skills: [], servers: [], plugins: [], also: {}, loads: [], hosts: {} })
    // The environment of the run itself, whole, once more.
    expect(settingsOf(sim, 'orders')).toEqual({ env: sim.sys.spawned.at(-1)?.env as Record<string, string>, allowedMcpServers: [], disableClaudeAiConnectors: true })
    expect(sim.sys.spawned.at(-1)?.env.CREW_KIT).toBe(sim.paths.kit('orders'))
    expect(listed(sim)).toBe(0)
    expect(run.frame).not.toContain('lets you do')
  })

  test('a skill, a server and a plugin: exactly those, for that member alone; after they are taken back none of it', async () => {
    const sim = await machine()

    await change(sim, 'allow', 'orders skill:looks mcp:linear plugin:manual@market')

    const run = await woken(sim, 'orders')

    expect(kitOf(sim, 'orders')).toMatchObject({ skills: ['looks'], servers: ['linear'], plugins: ['manual@market'] })
    expect(settingsOf(sim, 'orders')).toMatchObject({ enabledPlugins: { 'manual@market': true }, deniedMcpServers: [{ serverName: 'github' }], disableClaudeAiConnectors: true })
    expect(flag(run.argv, '--mcp-config')).toBe(`${HOME}/.claude.json`)
    expect(run.argv).toContain('--strict-mcp-config')
    expect(flag(run.argv, '--add-dir')).toBe(sim.paths.member('orders'))
    expect(flag(run.argv, '--tools')).toContain('Skill')
    expect(sim.sys.files.get(`${sim.paths.skills('orders')}/looks/SKILL.md`)).toBe('# Looks')
    expect(sim.sys.files.has(`${sim.paths.skills('orders')}/other/SKILL.md`)).toBe(false)
    expect(run.frame).toContain('[crew] What the boss lets you do beyond work in your own folder:\n  skill looks\n  MCP server linear\n  plugin manual\n')

    // It is told once.
    expect((await woken(sim, 'orders')).frame).not.toContain('lets you do')
    expect((await woken(sim, 'payments')).argv).not.toContain('--mcp-config')
    expect(kitOf(sim, 'payments')).toMatchObject({ skills: [], servers: [], plugins: [] })

    await change(sim, 'deny', 'orders everything')

    const bare = await woken(sim, 'orders')

    for (const word of ['--mcp-config', '--add-dir']) expect(bare.argv).not.toContain(word)
    expect(kitOf(sim, 'orders')).toMatchObject({ skills: [], servers: [], plugins: [] })
    expect(settingsOf(sim, 'orders')).not.toHaveProperty('enabledPlugins')
    expect([...sim.sys.files.keys()].filter(path => path.startsWith(`${sim.paths.skills('orders')}/`))).toEqual([])
    expect(bare.frame).toStartWith(RIGHTS_BACK)
  })

  test('taken back after a run that read it and failed: it is told so all the same', async () => {
    const sim = await machine(['orders'])

    await change(sim, 'allow', 'orders pr')
    sim.script('orders', () => ({ fail: { result: 'socket hang up' } }))
    expect((await woken(sim, 'orders')).frame).toContain('lets you do')
    sim.script('orders', () => ({ text: 'Seen.' }))
    await change(sim, 'deny', 'orders everything')
    await sim.pass(MINUTE)

    const again = sim.runs.at(-1)

    expect(again?.frame).toStartWith(RIGHTS_BACK)
    // Said once.
    expect((await woken(sim, 'orders')).frame).not.toContain('took back')
  })

  test('what changed about a skill is in the next run; what is gone is left out and said once, and again when it went a second time', async () => {
    const sim = await machine(['orders'])
    const copy = `${sim.paths.skills('orders')}/looks/SKILL.md`
    const gone = 'orders starts without skill looks: not found any more'

    await change(sim, 'allow', 'orders skill:looks')
    await woken(sim, 'orders')
    sim.sys.files.set(`${HOME}/.claude/skills/looks/SKILL.md`, '# Looks, better')
    await woken(sim, 'orders')
    expect(sim.sys.files.get(copy)).toBe('# Looks, better')

    sim.sys.files.delete(`${HOME}/.claude/skills/looks/SKILL.md`)
    await woken(sim, 'orders')
    await sim.tick(6 * MINUTE)
    expect((await woken(sim, 'orders')).frame).not.toContain('skill looks')
    expect(sim.sys.files.has(copy)).toBe(false)
    expect(sim.shown.lines.filter(line => line === gone)).toHaveLength(1)

    sim.sys.files.set(`${HOME}/.claude/skills/looks/SKILL.md`, '# Looks')
    await sim.tick(6 * MINUTE)
    await woken(sim, 'orders')
    expect(sim.sys.files.get(copy)).toBe('# Looks')
    sim.sys.files.delete(`${HOME}/.claude/skills/looks/SKILL.md`)
    await sim.tick(6 * MINUTE)
    await woken(sim, 'orders')
    expect(sim.shown.lines.filter(line => line === gone)).toHaveLength(2)
  })

  test('a skill of the repository: nothing is copied; a member hired a moment ago has its own repository looked through', async () => {
    const sim = await machine(['orders'])

    await change(sim, 'allow', 'orders skill:looks')
    await woken(sim, 'orders')
    sim.sys.files.set('/code/payments/.claude/skills/deploy/SKILL.md', '# Deploy')

    const made = addMember(sim.crew(), { name: 'payments', kind: 'service', root: '/code/payments', office: OFFICE, protect: [], sessionId: '88888888-8888-4888-8888-888888888888', now: 0 })

    if ('error' in made) throw new Error(made.error)

    sim.sys.clock.now += SECOND
    await saveCrew(sim.sys, OFFICE, made.crew)
    await sim.tick(SECOND)
    await change(sim, 'allow', 'payments skill:deploy')

    const run = await woken(sim, 'payments')

    expect(kitOf(sim, 'payments').skills).toEqual(['deploy'])
    expect(run.argv).not.toContain('--add-dir')
    expect(sim.shown.lines.filter(line => line.includes('starts without'))).toEqual([])
  })

  test('the files cannot be written: the member is not started, and its seat says why', async () => {
    const sim = await machine(['orders'])

    sim.knobs.diskFull = path => path === sim.paths.kitSettings('orders', 'run')
    await wake(sim, 'orders', 'Look.')
    await sim.settle()

    expect(sim.sys.spawned).toEqual([])
    expect(seatOf(sim, 'orders').lastError).toBe('what orders may do could not be laid ready: ENOSPC: no space left on device')

    sim.knobs.diskFull = undefined
    await sim.pass(3 * MINUTE)
    expect(sim.runs).toHaveLength(1)
  })

  test('taken away, or the member let go, while its start is made ready: no run with what it had before', async () => {
    for (const fired of [false, true]) {
      const sim = await machine()
      const gate = latch()
      let waits = 0
      let past = false

      await sim.office.allow(['orders', 'push', 'mcp:linear'])
      await sim.settle()

      await sim.tick(11 * MINUTE)
      await sim.settle()

      // The start asks git which server the repository lies on, and git takes its time. The look beside the cycle asks the
      // same by then: both wait, whichever came first.
      sim.knobs.gitGate = command => (command.includes('remote -v') && !past ? ((waits += 1), gate.opened) : undefined)
      sim.sys.clock.now += 11 * MINUTE
      await wake(sim, 'orders', 'Look.')
      await sim.until(() => waits === 2 && sim.office.input().runtime.running.orders !== undefined, 'the start waits for git')
      past = true

      const asked = fired ? await sim.office.fire('orders') : undefined
      // A fire waits until that start is over, which finds that nothing is started for this member any more.
      const answer = asked === undefined ? sim.office.deny(['orders', 'push', 'mcp:linear']) : 'said' in asked ? asked.said : asked.go()

      gate.open()
      expect(await answer).toContain(fired ? 'let go' : 'may no longer')
      await sim.settle()

      const runs = sim.sys.spawned.filter(one => one.env.CREW_SEAT === 'orders')

      expect(runs).toHaveLength(fired ? 0 : 1)
      for (const run of runs) expect([run.env.GH_TOKEN, flag(run.argv, '--mcp-config')]).toEqual(['crew-no-push', undefined])
      if (fired) expect(sim.sys.files.has(sim.paths.kit('orders'))).toBe(false)
      else expect(kitOf(sim, 'orders')).toMatchObject({ may: ['edit', 'run'], servers: [] })
    }
  })

  test('a compaction is started with the same flags: another tool list or settings file would read nothing of what is cached', async () => {
    const sim = await machine(['orders'])

    await change(sim, 'allow', 'orders skill:looks mcp:linear')

    const run = await woken(sim, 'orders')

    await sim.office.compact('orders')
    await sim.settle()
    expect(sim.compactions).toEqual(['orders'])
    expect(sim.sys.spawned.at(-1)?.argv).toEqual(run.argv)
  })
})

test('the member that changes Crew has a kit like any other, with its wish in the settings’ environment', SLOW, async () => {
  const sim = await simOf({ members: ['orders'], changes: true })

  await sim.boss(async () => {
    await sim.office.change({ text: 'A star on the tab' }, [{ text: 'put a star on the tab' }])
  })

  const run = sim.runs.find(one => one.seat === 'crew-dev')

  expect(run?.argv).toContain('--strict-mcp-config')
  expect(flag(run?.argv ?? [], '--settings')).toBe(sim.paths.kitSettings('crew-dev', 'run'))
  expect(settingsOf(sim, 'crew-dev')).toMatchObject({ env: { CREW_SEAT: 'crew-dev', CREW_CHANGE: 'W-1' }, allowedMcpServers: [] })
  expect(kitOf(sim, 'crew-dev')).toMatchObject({ may: ['edit', 'run'], skills: [], servers: [], plugins: [] })
})

describe('the server a member’s repository lies on', () => {
  test('read off the address of its remote, without a password in it anywhere, and asked again after ten minutes', async () => {
    const sim = await machine()
    const asked = (): number => sim.git.asked.filter(words => words === 'remote -v').length

    sim.git.repo('/code/orders').remotes.set('origin', 'https://me:hunter2@dev.azure.com/acme/shop/_git/orders')
    sim.git.repo('/code/payments').remotes.set('hub', 'git@github.com:acme/payments.git')
    await sim.tick(11 * MINUTE)
    expect(sim.office.input().runtime.hosts).toEqual({ orders: 'Azure DevOps', payments: 'GitHub' })

    const before = asked()

    await sim.pass(MINUTE)
    expect(asked()).toBe(before)
    await sim.tick(10 * MINUTE)
    expect(asked()).toBe(before + 2)
    expect(`${JSON.stringify(sim.host())}${JSON.stringify(sim.office.view())}${sim.sys.logs.join('\n')}`).not.toContain('hunter2')
  })

  test('a member that may do something there is told where it is, and what its own branches are called', async () => {
    const sim = await machine(['orders'])

    sim.git.repo('/code/orders').remotes.set('origin', 'https://dev.azure.com/acme/shop/_git/orders')
    await sim.tick(11 * MINUTE)
    await change(sim, 'allow', 'orders pr')

    // It works in the boss's own folder, not in a copy: its branches have no name of its own in front.
    expect((await woken(sim, 'orders')).frame).toContain('git push -u origin crew/<work>\n  read pull requests, issues, work items and pipelines\n  open, change and comment on pull requests\nType such a command as a line of its own, at the top of your repository.\nThe repository lies on Azure DevOps: az repos, az boards, az pipelines.')
  })
})

describe('the window of a member', () => {
  const SCRIPT = `${OFFICE}/.crew/open/orders.command`

  test('its script has a settings file of its own, and is written anew when what the member may do changed', async () => {
    const sim = await machine(['orders'])

    await sim.office.open('orders')
    await sim.settle()
    expect(sim.sys.files.get(SCRIPT)).toContain(`--settings '${sim.paths.kitSettings('orders', 'window')}'`)
    expect(sim.sys.files.get(SCRIPT)).toContain(`export CREW_KIT='${sim.paths.kit('orders')}'`)
    expect(sim.sys.files.get(SCRIPT)).not.toContain('--mcp-config')
    expect(settingsOf(sim, 'orders', 'window')).toMatchObject({ env: { CREW_KIT: sim.paths.kit('orders'), GH_TOKEN: 'crew-no-push' }, allowedMcpServers: [] })

    await change(sim, 'allow', 'orders mcp:linear push')
    expect(sim.sys.files.get(SCRIPT)).toContain(`--mcp-config '${HOME}/.claude.json'`)
    expect(settingsOf(sim, 'orders', 'window')).toMatchObject({ allowedMcpServers: [{ serverName: 'linear' }] })
    expect(settingsOf(sim, 'orders', 'window')).not.toMatchObject({ env: { GH_TOKEN: 'crew-no-push' } })
    expect(kitOf(sim, 'orders')).toMatchObject({ servers: ['linear'], may: ['edit', 'run', 'push'] })
  })

  test('what was given while it is open is named as coming with the next start, until that one', async () => {
    const sim = await machine(['orders'])
    const later = (): string[] | undefined => sim.office.input().runtime.later?.orders
    const beat = async (open: boolean): Promise<void> => {
      await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open })
      await sim.tick(SECOND)
    }

    await sim.office.open('orders')
    await sim.settle()
    await beat(true)
    expect(later()).toBeUndefined()
    await change(sim, 'allow', 'orders skill:looks pr')
    await beat(true)
    expect(later()).toEqual(['push', 'read-remote', 'pr', 'skill:looks'])

    // The window is closed and opened again: it has everything.
    await beat(false)
    expect(later()).toBeUndefined()
    await beat(true)
    expect(later()).toBeUndefined()
  })

  test('the answers go by what the open window was started with, not by the kit of the next start', async () => {
    const sim = await machine(['orders'])
    const AGAIN = 'its window is open: close it and open it again'

    await sim.office.open('orders')
    await sim.settle()
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await sim.tick(SECOND)

    // Given: the kit on disk has it from here on, the window has not.
    expect(await sim.office.allow(['orders', 'web'])).toContain(AGAIN)
    expect(kitOf(sim, 'orders').may).toContain('web')
    expect(await sim.office.permissions('orders')).toMatch(/\nyes {2}web .* · from its next start\n/)
    expect(sim.office.view().rights[0]?.later).toEqual(['web'])

    // Taken and given back: the window had it from its start.
    await sim.office.deny(['orders', 'edit'])
    expect(await sim.office.allow(['orders', 'edit'])).not.toContain(AGAIN)
  })

  test('a window from before there were kits: nobody knows what it lacks, and nothing is said', async () => {
    const sim = await simOf({ members: ['orders'] })

    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await sim.tick(SECOND)
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(sim.office.input().runtime.later).toBeUndefined()
  })

  test('an office that starts and finds the window open takes what lay there before it wrote anything', async () => {
    const sim = await machine(['orders'])

    await sim.office.open('orders')
    await sim.settle()

    const given = changeRights(sim.crew(), 'allow', [{ who: ['orders'], items: [{ kind: 'may', id: 'web' }], everything: false }])

    if ('error' in given) throw new Error(given.error)

    // The boss changed the file while no office ran.
    await sim.office.stop()
    sim.sys.clock.now += SECOND
    await saveCrew(sim.sys, OFFICE, given.crew)
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await sim.restart()
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(sim.office.input().runtime.later).toEqual({ orders: ['web'] })
  })

  test('a second change while it is open is told by what the window was started with, and so is `/crew permissions`', async () => {
    const sim = await machine(['orders'])

    await sim.office.open('orders')
    await sim.settle()
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await sim.tick(SECOND)

    // The first one has the window's script written anew, and what stands beside it: that is no longer what is open.
    expect(await sim.office.allow(['orders', 'web'])).toEndWith('its window is open: close it and open it again')
    expect(kitOf(sim, 'orders').may).toContain('web')
    expect(await sim.office.permissions('orders')).toMatch(/\nyes {2}web .* · from its next start\n/)
    await sim.office.deny(['orders', 'web'])
    expect(await sim.office.allow(['orders', 'web'])).toEndWith('its window is open: close it and open it again')
  })

  test('given while its window is open, then the office is closed and opened again: the window’s beat says what waits for its next start', async () => {
    const sim = await machine(['orders'])
    const beat = (later?: string[]): Promise<void> => writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true, ...(later === undefined ? {} : { later }) })

    await sim.office.open('orders')
    await sim.settle()
    await beat()
    await sim.tick(SECOND)
    await sim.office.allow(['orders', 'web'])
    // The kit on disk has it: by that alone the next office takes the window for one that was started with it.
    expect(kitOf(sim, 'orders').may).toContain('web')
    await beat(['web', 'skill:gone'])
    await sim.restart()
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(sim.office.view().rights[0]?.later).toEqual(['web'])
    expect(await sim.office.permissions('orders')).toMatch(/\nyes {2}web .* · from its next start\n/)

    // Taken away, before the window's next beat: nothing waits. The window was closed and opened again: neither.
    await sim.office.deny(['orders', 'web'])
    await sim.tick(SECOND)
    expect(sim.office.view().rights[0]?.later).toEqual([])
    await sim.office.allow(['orders', 'web'])
    await beat()
    await sim.restart()
    expect(sim.office.view().rights[0]?.later).toEqual([])
  })

  test('a window an older Crew opened: nothing lay ready for it, and only what is given since comes with its next start', async () => {
    const sim = await machine(['orders'])

    await sim.office.stop()
    for (const path of [sim.paths.kit('orders'), sim.paths.kitSettings('orders', 'window')]) sim.sys.files.delete(path)
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await sim.restart()
    expect(sim.office.input().runtime.windows).toEqual({ orders: 'open' })
    expect(sim.office.input().runtime.later).toBeUndefined()
    await sim.office.allow(['orders', 'web'])
    await sim.tick(SECOND)
    expect(sim.office.input().runtime.later).toEqual({ orders: ['web'] })
  })

  test('the same for a run in progress', async () => {
    const sim = await machine(['orders'])

    sim.script('orders', run => run.stopped)
    await wake(sim, 'orders', 'Look.')
    await sim.rest()
    await change(sim, 'allow', 'orders web')
    expect(sim.office.input().runtime.later).toEqual({ orders: ['web'] })
    await change(sim, 'deny', 'orders web')
    expect(sim.office.input().runtime.later).toBeUndefined()
  })
})

describe('what was refused to a member', () => {
  const refuse = (sim: Sim, need: string, what: string, seat = 'orders'): Promise<void> => appendRefused(sim.sys, OFFICE, seat, { at: (sim.sys.clock.now += 1), need, what })
  const SAID = 'orders was refused: open, change and comment on pull requests (gh pr create)'

  test('written by its own session, it is in the books with how often, and in the transcript once', async () => {
    const sim = await machine()

    sim.script('orders', async () => refuse(sim, 'pr', 'gh pr create'))
    await woken(sim, 'orders')
    expect(seatOf(sim, 'orders').refused).toEqual([{ need: 'pr', what: 'gh pr create', n: 1, at: expect.any(Number) as unknown as number }])
    expect(sim.shown.lines).toContain(SAID)
    // A line in the transcript, and nothing that calls the boss.
    expect(sim.shown.toasts).toEqual([])

    await refuse(sim, 'pr', 'gh pr create')
    await refuse(sim, 'merge', 'gh pr merge 12')
    await sim.tick(5 * SECOND)
    await sim.pass(MINUTE)
    expect(seatOf(sim, 'orders').refused?.map(({ need, what, n }) => [need, what, n])).toEqual([['merge', 'gh pr merge 12', 1], ['pr', 'gh pr create', 2]])
    expect(sim.shown.lines.filter(line => line.startsWith('orders was refused'))).toEqual([SAID, 'orders was refused: approve and merge pull requests (gh pr merge 12)'])
    expect(sim.host().seats.payments?.refused).toBeUndefined()
  })

  test('a restart counts nothing twice and says nothing twice', async () => {
    const sim = await machine(['orders'])

    await refuse(sim, 'pr', 'gh pr create')
    await sim.tick(5 * SECOND)
    await sim.restart()
    await sim.tick(5 * SECOND)
    expect(seatOf(sim, 'orders').refused?.map(row => row.n)).toEqual([1])
    expect(sim.shown.lines.filter(line => line === SAID)).toEqual([])

    const stored = await loadHost(sim.sys, OFFICE)

    expect(stored.state === 'ok' ? stored.host.seats.orders?.refused : undefined).toEqual(seatOf(sim, 'orders').refused)
  })

  test('given, the row goes, and an old line does not bring it back; refused once more after it was taken away, it is said again', async () => {
    const sim = await machine(['orders'])

    await refuse(sim, 'pr', 'gh pr create')
    await sim.tick(5 * SECOND)
    await change(sim, 'allow', 'orders pr')
    expect(seatOf(sim, 'orders').refused).toBeUndefined()
    await change(sim, 'deny', 'orders pr')
    await refuse(sim, 'merge', 'gh pr merge 1')
    await sim.tick(5 * SECOND)
    expect(seatOf(sim, 'orders').refused?.map(row => row.need)).toEqual(['merge'])
    await refuse(sim, 'pr', 'gh pr create')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines.filter(line => line === SAID)).toHaveLength(2)
    expect(seatOf(sim, 'orders').refused?.find(row => row.need === 'pr')?.n).toBe(1)
  })

  test('after a day the same refusal is news again', async () => {
    const sim = await machine(['orders'])

    await refuse(sim, 'skill:looks', '')
    await sim.tick(5 * SECOND)
    await sim.tick(23 * HOUR)
    await refuse(sim, 'skill:looks', '')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines.filter(line => line === 'orders was refused: skill looks')).toHaveLength(1)
    await sim.tick(2 * HOUR)
    await refuse(sim, 'skill:looks', '')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines.filter(line => line === 'orders was refused: skill looks')).toHaveLength(2)
  })

  test('Claude Code’s own refusals of a run count too, by the tool’s name alone: a command may hold a secret', async () => {
    const sim = await machine(['orders'])

    sim.script('orders', () => ({ denied: ['curl -H "token: hunter2" https://x', 'rm -rf /'] }))
    await woken(sim, 'orders')
    expect(seatOf(sim, 'orders').refused?.map(({ need, what, n }) => [need, what, n])).toEqual([['claude', 'Bash', 2]])
    expect(sim.shown.lines.filter(line => line.includes('was refused'))).toEqual([])
    expect(sim.sys.files.get(`${OFFICE}/.crew/host.json`)).not.toContain('hunter2')
  })

  test('a member that is let go takes its rows and its files along', async () => {
    const sim = await machine()

    await refuse(sim, 'pr', 'gh pr create')
    await sim.tick(5 * SECOND)
    await fire(sim.office, 'orders')
    await sim.settle()
    expect([...sim.sys.files.keys()].filter(path => /\/\.crew\/(kit|refused)\/orders/.test(path))).toEqual([])
    expect(seatOf(sim, 'orders')?.refused).toBeUndefined()
  })
})

describe('the first start with a crew.json from before the catalog', () => {
  const TEAM = 'members use skills, MCP servers and plugins only when assigned · /crew permissions'

  /** The file as an older Crew wrote it: three switches, and none of the newer keys. */
  async function older(sim: Sim, notes: Record<string, unknown> = {}): Promise<void> {
    const made = addMember(sim.crew(), { name: 'minutes', kind: 'custom', root: `${OFFICE}/members/minutes`, job: 'minutes', office: OFFICE, protect: [], sessionId: '99999999-9999-4999-8999-999999999999', now: 0 })

    if ('error' in made) throw new Error(made.error)

    const file = storedCrew(made.crew, OFFICE) as { defaults: Record<string, Record<string, unknown>>; members: { name: string; settings: Record<string, unknown> }[] }

    for (const kind of ['service', 'custom']) {
      const { may: _may, skills: _skills, servers: _servers, plugins: _plugins, ...kept } = file.defaults[kind] ?? {}

      file.defaults[kind] = { ...kept, push: false, mcp: kind === 'custom', userSettings: kind === 'custom' }
    }

    for (const member of file.members) if (member.name === 'minutes') member.settings = notes

    sim.sys.clock.now += SECOND
    for (const path of [sim.paths.crew, sim.paths.crewBak]) await sim.sys.write(path, JSON.stringify(file))
    await sim.sys.write(`${OFFICE}/members/minutes/JOB.md`, 'minutes')
  }

  test('each member that lost something is named once, with the words that bring it back, and the team once', async () => {
    const sim = await machine(['orders'])

    await older(sim)
    await sim.restart()
    expect(findMember(sim.crew(), 'minutes')?.name).toBe('minutes')
    expect(sim.shown.lines).toEqual(['minutes no longer has your MCP servers, settings, skills and plugins · /crew allow minutes mcp:* settings skill:* plugin:*', TEAM])
    expect(sim.shown.toasts).toEqual([])

    await sim.restart()
    expect(sim.shown.lines).toEqual([])
  })

  test('only what was lost is named', async () => {
    const sim = await machine(['orders'])

    await older(sim, { mcp: false })
    await sim.restart()
    expect(sim.shown.lines).toEqual(['minutes no longer has your settings, skills and plugins · /crew allow minutes settings skill:* plugin:*', TEAM])
  })

  test('an older Crew was at work in between, and dropped what was allowed: each member is named with the words that give it again', async () => {
    const sim = await machine(['orders', 'payments'])

    await sim.office.allow(['orders', 'pr', 'skill:looks', 'mcp:linear'])
    await sim.settle()

    // As that one writes the file: the switches shut, and nothing it does not know.
    const file = JSON.parse(sim.sys.files.get(sim.paths.crew) ?? '') as { defaults: Record<string, Record<string, unknown>>; members: { settings: Record<string, unknown> }[] }

    for (const settings of [...Object.values(file.defaults), ...file.members.map(member => member.settings)]) for (const name of ['may', 'skills', 'servers', 'plugins']) delete settings[name]

    sim.sys.clock.now += SECOND
    await sim.sys.write(sim.paths.crew, JSON.stringify(file))
    await sim.restart()
    expect(sim.shown.lines).toEqual(['orders no longer has what you allowed it: an older Crew wrote the team file · /crew allow orders push read-remote pr skill:looks mcp:linear', TEAM])

    await sim.restart()
    expect(sim.shown.lines).toEqual([])
  })

  test('a file that knows the catalog says nothing', async () => {
    const sim = await machine(['orders'])

    await sim.restart()
    expect(sim.shown.lines).toEqual([])
  })
})

describe('what the boss has, for the pane', () => {
  test('read when it is asked for, again after five minutes, and a list that fails once leaves what was known', async () => {
    const sim = await machine(['orders'])
    const names = async (): Promise<string[]> => (await sim.office.gear()).map(row => `${row.kind} ${row.name}`)
    const all = ['plugin manual@market', 'skill manual:ux', 'plugin tracker@market', 'mcp plugin:tracker:issues', 'skill looks', 'skill other', 'mcp linear', 'mcp github']

    expect(await names()).toEqual(all)
    await Promise.all([names(), names()])
    expect(listed(sim)).toBe(1)

    const working = sim.knobs.exec

    sim.knobs.exec = (argv, opts) => (argv.includes('plugin') ? { code: 1, stdout: '', stderr: '' } : working?.(argv, opts))
    sim.sys.clock.now += 5 * MINUTE
    expect([...(await names())].sort()).toEqual([...all].sort())
    expect(listed(sim)).toBe(2)
    expect(Object.keys((await sim.office.gear())[0] ?? {})).toEqual(['kind', 'name', 'from'])
  })
})
