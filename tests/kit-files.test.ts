import { describe, expect, test } from 'claude-code/testing'

import { addMember, launchArgv, newCrew, setMember, windowArgv } from '../src/core/config'
import type { Kit, MemberPatch } from '../src/core/config'
import type { Gear, GearItem } from '../src/core/gear'
import { key } from '../src/core/paths'
import type { CrewFile, Member } from '../src/core/types'
import { MAX_COPY_BYTES, MAX_COPY_FILES, dropKit, layKit, syncCopies } from '../src/io/kit'
import type { Laid } from '../src/io/kit'
import { officePaths } from '../src/io/office'
import { fakeGit } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { modular } from './helpers/modules'

// What the office lays ready before a member is started (src/io/kit.ts): the two files and the copies of the skills.

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const MINE = '/Users/b/.claude/skills'
const PATHS = officePaths(OFFICE)
const COPIES = PATHS.skills('orders')
const looks = { name: 'looks', path: `${MINE}/looks` }

function machine(files: Record<string, string> = {}, home = HOME): FakeSys {
  const sys = fakeSys({ home, files: { [`${OFFICE}/crew.json`]: '{}', [`${MINE}/looks/SKILL.md`]: '# Looks', [`${MINE}/looks/refs/colours.md`]: 'red', [`${MINE}/looks/refs/type.md`]: 'serif', '/Users/b/.claude/settings.json': 'the boss’s', ...files } })
  const git = fakeGit(sys)

  sys.onExec(argv => git.exec(argv) ?? { code: 127, stdout: '', stderr: '' })

  return sys
}

const below = (sys: FakeSys, folder: string): Record<string, string> => Object.fromEntries([...sys.files].filter(([path]) => path.startsWith(`${folder}/`)).map(([path, text]): [string, string] => [path.slice(folder.length + 1), text]).sort())
const programs = (sys: FakeSys): string[] => sys.execs.map(one => one.argv[0] ?? '')

describe('the copies of the boss’s own skills', () => {
  test('one that is assigned is copied whole; one that did not change is not touched again', async () => {
    const sys = machine()

    expect(await syncCopies(sys, OFFICE, 'orders', [looks])).toEqual({})
    expect(below(sys, COPIES)).toEqual({ 'looks/SKILL.md': '# Looks', 'looks/refs/colours.md': 'red', 'looks/refs/type.md': 'serif' })
    // One command for each folder, however many files it holds.
    expect(programs(sys)).toEqual(['mkdir', 'cp', 'mkdir', 'cp'])

    expect(await syncCopies(sys, OFFICE, 'orders', [looks])).toEqual({})
    expect(programs(sys)).toHaveLength(4)
  })

  test('the original changed, by its size or by its time: that file is copied anew; a file that is gone there goes here', async () => {
    const sys = machine()

    await syncCopies(sys, OFFICE, 'orders', [looks])
    sys.files.set(`${MINE}/looks/SKILL.md`, '# Look2')
    sys.written.set(key(`${MINE}/looks/SKILL.md`), 60_000)
    sys.files.set(`${MINE}/looks/refs/colours.md`, 'red and blue')
    sys.files.delete(`${MINE}/looks/refs/type.md`)
    await syncCopies(sys, OFFICE, 'orders', [looks])

    expect(below(sys, COPIES)).toEqual({ 'looks/SKILL.md': '# Look2', 'looks/refs/colours.md': 'red and blue' })
  })

  test('a copy the member changed, or put something into, is the original again at the next start', async () => {
    const sys = machine()

    await syncCopies(sys, OFFICE, 'orders', [looks])
    await sys.write(`${COPIES}/looks/SKILL.md`, '# Mine!!')
    await sys.write(`${COPIES}/looks/extra.md`, 'x')
    await syncCopies(sys, OFFICE, 'orders', [looks])

    expect(below(sys, COPIES)).toEqual({ 'looks/SKILL.md': '# Looks', 'looks/refs/colours.md': 'red', 'looks/refs/type.md': 'serif' })
  })

  test('a skill that is not assigned any more goes; a folder the member made itself stays', async () => {
    const sys = machine({ [`${COPIES}/its-own/SKILL.md`]: 'own' })

    await syncCopies(sys, OFFICE, 'orders', [looks])
    expect(await syncCopies(sys, OFFICE, 'orders', [])).toEqual({})
    expect(below(sys, COPIES)).toEqual({ 'its-own/SKILL.md': 'own' })
    // The original is where it was.
    expect(Object.keys(below(sys, MINE))).toHaveLength(3)
  })

  test('a folder of that name that is the member’s own is not written over; one that is just what would be copied is taken for the office’s', async () => {
    const own = machine({ [`${COPIES}/looks/SKILL.md`]: 'its own' })

    expect(await syncCopies(own, OFFICE, 'orders', [looks])).toEqual({ looks: 'its repository has a skill of that name' })
    expect(below(own, COPIES)).toEqual({ 'looks/SKILL.md': 'its own' })

    // The list of what was laid is gone (the folder `.crew/kit` was cleared): the copies are still the office's.
    const lost = machine()

    await syncCopies(lost, OFFICE, 'orders', [looks])
    lost.files.delete(PATHS.kitCopies('orders'))
    expect(await syncCopies(lost, OFFICE, 'orders', [looks])).toEqual({})
    await syncCopies(lost, OFFICE, 'orders', [])
    expect(below(lost, COPIES)).toEqual({})
  })

  test('more than two hundred files, or five megabytes: refused with a word, and nothing of it is there', async () => {
    const many = machine(Object.fromEntries(Array.from({ length: MAX_COPY_FILES }, (_, at) => [`${MINE}/looks/data/${at}.txt`, 'x'])))

    expect(await syncCopies(many, OFFICE, 'orders', [looks])).toEqual({ looks: 'more than 200 files' })

    const big = machine({ [`${MINE}/looks/film.bin`]: 'x'.repeat(MAX_COPY_BYTES) })

    expect(await syncCopies(big, OFFICE, 'orders', [looks])).toEqual({ looks: 'more than 5 MB' })
    for (const sys of [many, big]) expect(below(sys, COPIES)).toEqual({})
  })

  test('a skill that grew too big, or is gone, takes its copy along', async () => {
    const sys = machine()

    await syncCopies(sys, OFFICE, 'orders', [looks])
    for (const path of [...sys.files.keys()]) if (path.startsWith(MINE)) sys.files.delete(path)
    expect(await syncCopies(sys, OFFICE, 'orders', [looks])).toEqual({ looks: 'not found any more' })
    expect(below(sys, COPIES)).toEqual({})
  })

  test('a skill that is itself a link is copied from where it leads; a link inside it is not followed', async () => {
    const sys = machine({ '/Users/b/.agents/tool/SKILL.md': '# Tool', '/Users/b/.ssh/id_rsa': 'key' })

    sys.links.set(`${MINE}/tool`, '/Users/b/.agents/tool')
    sys.links.set('/Users/b/.agents/tool/keys', '/Users/b/.ssh')
    expect(await syncCopies(sys, OFFICE, 'orders', [{ name: 'tool', path: `${MINE}/tool` }])).toEqual({})
    expect(below(sys, COPIES)).toEqual({ 'tool/SKILL.md': '# Tool' })
  })

  test('a member that made its folder a link into the boss’s own: nothing is written there and nothing taken away', async () => {
    const sys = machine()

    await syncCopies(sys, OFFICE, 'orders', [looks])

    for (const path of [...sys.files.keys()]) if (path.startsWith(`${OFFICE}/members/`)) sys.files.delete(path)

    await sys.write(`${OFFICE}/members/orders/JOB.md`, 'x')
    sys.links.set(`${OFFICE}/members/orders/.claude`, '/Users/b/.claude')

    const before = below(sys, '/Users/b/.claude')

    expect(await syncCopies(sys, OFFICE, 'orders', [looks])).toEqual({ looks: 'its folder in the office is a link' })
    expect(await syncCopies(sys, OFFICE, 'orders', [])).toEqual({})
    expect(below(sys, '/Users/b/.claude')).toEqual(before)
  })

  test('a copy that the member replaced by a link into the boss’s own skills: the link alone goes', async () => {
    const sys = machine()

    for (const want of [[], [looks]]) {
      await syncCopies(sys, OFFICE, 'orders', [looks])
      for (const path of [...sys.files.keys()]) if (path.startsWith(`${COPIES}/looks/`)) sys.files.delete(path)
      sys.links.set(`${COPIES}/looks`, `${MINE}/looks`)
      expect(await syncCopies(sys, OFFICE, 'orders', want)).toEqual({})
      expect(sys.links.size).toBe(0)
      expect(Object.keys(below(sys, MINE))).toHaveLength(3)
      expect(Object.keys(below(sys, COPIES))).toHaveLength(want.length * 3)
    }
  })

  test('a program that fails leaves no half of a skill', async () => {
    const sys = machine()

    sys.onExec(() => ({ code: 1, stdout: '', stderr: 'no space' }))
    expect(await syncCopies(sys, OFFICE, 'orders', [looks])).toEqual({ looks: 'could not be copied' })
    expect(below(sys, COPIES)).toEqual({})
  })

  test('on Windows robocopy copies a folder’s files, with its own way of writing a path', async () => {
    const office = 'C:\\Users\\b\\crew\\shop'
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { [`${office}\\crew.json`]: '{}', 'C:\\Users\\b\\.claude\\skills\\looks\\SKILL.md': '# Looks', 'C:\\Users\\b\\.claude\\skills\\looks\\a b.md': 'x' } })
    const git = fakeGit(sys)

    sys.onExec(argv => git.exec(argv) ?? { code: 127, stdout: '', stderr: '' })
    expect(await syncCopies(sys, office, 'orders', [{ name: 'looks', path: 'C:/Users/b/.claude/skills/looks' }])).toEqual({})
    expect(sys.execs.map(one => one.argv)).toEqual([['robocopy', 'C:\\Users\\b\\.claude\\skills\\looks', `${office}\\members\\orders\\.claude\\skills\\looks`, 'SKILL.md', 'a b.md', '/R:1', '/W:1', '/NJH', '/NJS', '/NP']])
    expect(await sys.read(`${office}\\members\\orders\\.claude\\skills\\looks\\a b.md`)).toBe('x')
  })
})

describe('what is laid ready before a start', () => {
  const GEAR: GearItem[] = [
    { kind: 'skill', name: 'looks', from: 'yours', also: 'nice-looks', path: `${MINE}/looks` },
    { kind: 'plugin', name: 'manual@market', from: 'plugin', of: 'manual@market' },
    { kind: 'mcp', name: 'github', from: 'yours', host: 'GitHub' },
    { kind: 'mcp', name: 'linear', from: 'yours' },
  ]

  function team(patch: MemberPatch, input: { name?: string; kind?: 'service' | 'custom'; root?: string; source?: string } = {}): { crew: CrewFile; member: Member } {
    const made = addMember(newCrew('shop', 's', 0), { name: 'orders', kind: 'service', root: '/code/orders', ...input, ...(input.kind === 'custom' ? { job: 'x' } : {}), office: OFFICE, protect: [], sessionId: '11111111-1111-4111-8111-111111111111', now: 0 })

    if ('error' in made) throw new Error(made.error)

    const crew = setMember(made.crew, made.member.name, patch)

    if ('error' in crew) throw new Error(crew.error)

    return { crew, member: crew.members[0] as Member }
  }

  const asked: (boolean | undefined)[] = []

  async function lay(sys: FakeSys, at: { crew: CrewFile; member: Member }, start: 'run' | 'window' = 'run', items: GearItem[] = GEAR): Promise<Laid | { error: string }> {
    asked.length = 0

    const gear: Gear = { at: 0, items, missing: [] }

    return layKit(sys, { office: OFFICE, ...at, start, env: kit => launchArgv({ claude: ['claude'], ...at, pluginRoot: '/crew', office: OFFICE, fresh: false, kit }).env, gear: async fresh => (asked.push(fresh), gear), ...(start === 'window' ? { fullscreen: true } : {}) })
  }

  const laid = (done: Laid | { error: string }): Laid => {
    if ('error' in done) throw new Error(done.error)

    return done
  }
  const settings = (sys: FakeSys, start: 'run' | 'window' = 'run'): Record<string, unknown> => JSON.parse(sys.files.get(PATHS.kitSettings('orders', start)) ?? '{}') as Record<string, unknown>

  test('nothing assigned: an empty list, no server, the whole environment of the start, and nobody is asked what there is', async () => {
    const sys = machine()
    const done = laid(await lay(sys, team({})))

    expect(done.kit).toEqual({ file: PATHS.kit('orders'), settings: PATHS.kitSettings('orders', 'run'), strict: true })
    expect(JSON.parse(sys.files.get(PATHS.kit('orders')) ?? '')).toEqual({ v: 1, may: ['edit', 'run'], skills: [], servers: [], plugins: [], also: {}, loads: [], hosts: {} })
    expect(settings(sys)).toMatchObject({ env: { CREW_SEAT: 'orders', CREW_KIT: PATHS.kit('orders'), GH_TOKEN: 'crew-no-push' }, allowedMcpServers: [], disableClaudeAiConnectors: true })
    expect(settings(sys)).not.toHaveProperty('enabledPlugins')
    expect(asked).toEqual([])
    expect(programs(sys)).toEqual([])
  })

  test('a skill, a server and a plugin: exactly those, the boss’s file named and not copied', async () => {
    const sys = machine()
    const done = laid(await lay(sys, team({ skills: ['looks'], servers: ['github'], plugins: ['manual@market'] })))

    // The member works in the boss's own folder and not in the office: its folder there is named to the engine.
    expect(done.kit).toEqual({ file: PATHS.kit('orders'), settings: PATHS.kitSettings('orders', 'run'), servers: '/Users/b/.claude.json', strict: true, dir: `${OFFICE}/members/orders`, copied: true })
    expect(done.file).toEqual({ v: 1, may: ['edit', 'run'], skills: ['looks'], servers: ['github'], plugins: ['manual@market'], also: { 'nice-looks': 'looks' }, loads: ['manual@market'], hosts: { github: 'GitHub' } })
    expect(settings(sys)).toMatchObject({ enabledPlugins: { 'manual@market': true }, deniedMcpServers: [{ serverName: 'linear' }] })
    expect(Object.keys(below(sys, COPIES))).toHaveLength(3)
    expect(done.left).toEqual([])
    expect(asked).toEqual([undefined])
  })

  test('a custom member starts in the folder its copies lie in: that is not named once more', async () => {
    const sys = machine()

    expect(laid(await lay(sys, team({ skills: ['looks'] }, { kind: 'custom', root: `${OFFICE}/members/orders` }))).kit).not.toHaveProperty('dir')
  })

  test('a name that is not found is looked for once more, then left out; what could not be copied is left out as well', async () => {
    const sys = machine()

    sys.onExec(() => ({ code: 1, stdout: '', stderr: '' }))

    const done = laid(await lay(sys, team({ skills: ['gone', 'nice-looks'], servers: ['github'] })))

    expect(asked).toEqual([undefined, true])
    expect(done.left.map(one => one.why)).toEqual(['not found any more', 'could not be copied'])
    expect(done.file).toMatchObject({ skills: [], servers: ['github'] })
    expect(done.rights).toMatchObject({ skills: [], servers: ['github'] })
    expect(done.kit).not.toHaveProperty('dir')
  })

  test('a run and a window have a settings file each; the fullscreen layout stands in the window’s', async () => {
    const sys = machine()

    await lay(sys, team({}))
    expect(laid(await lay(sys, team({}), 'window')).kit.settings).toBe(PATHS.kitSettings('orders', 'window'))
    expect(settings(sys, 'window')).toHaveProperty('tui', 'fullscreen')
    expect(settings(sys)).not.toHaveProperty('tui')
  })

  test('the folder beside the one it starts in: a run names it with the flag, a window in its settings file, where nobody is asked about it; with copied skills a window has the flag, which alone loads them', async () => {
    const OWN = `${OFFICE}/members/orders`
    const copy = { source: '/code/orders' }
    const sys = machine()
    const flags = (at: ReturnType<typeof team>, kit: Kit, window: boolean): string[] => (window ? windowArgv : launchArgv)({ claude: ['claude'], ...at, pluginRoot: '/crew', office: OFFICE, fresh: false, kit }).argv

    for (const [at, inRun, inWindow] of [[team({}, copy), true, 'file'], [team({ skills: ['looks'] }, copy), true, 'flag'], [team({ skills: ['looks'] }), true, 'flag'], [team({}), false, 'none']] as const) {
      const run = laid(await lay(sys, at)).kit
      const window = laid(await lay(sys, at, 'window')).kit

      expect(flags(at, run, false).includes('--add-dir')).toBe(inRun)
      expect(settings(sys)).not.toHaveProperty('permissions')
      expect(flags(at, window, true).includes('--add-dir')).toBe(inWindow === 'flag')
      expect(settings(sys, 'window').permissions).toEqual(inWindow === 'file' ? { additionalDirectories: [OWN] } : undefined)
    }
  })

  test('a submanager’s window has all its folders in the settings file, with copied skills too: it starts in the folder those lie in', async () => {
    const led = modular()
    const crew = setMember(led, 'billing', { skills: ['looks'] })

    if ('error' in crew) throw new Error(crew.error)

    for (const team of [led, crew]) {
      const sys = machine()
      const member = team.members.find(one => one.name === 'billing')

      if (member === undefined) throw new Error('no billing')

      const { kit } = laid(await lay(sys, { crew: team, member }, 'window'))

      expect(kit.copied).toBe(team === crew ? true : undefined)
      expect((JSON.parse(sys.files.get(PATHS.kitSettings('billing', 'window')) ?? '{}') as { permissions?: object }).permissions).toEqual({ additionalDirectories: [`${OFFICE}/members`, `${OFFICE}/work`, '/Users/b/code/invoices'] })
      expect(windowArgv({ claude: ['claude'], crew: team, member, pluginRoot: '/crew', office: OFFICE, kit }).argv).not.toContain('--add-dir')
    }
  })

  test('a file that cannot be written is an answer, and no kit', async () => {
    const sys = machine()

    expect(await layKit({ ...sys, write: () => Promise.reject(new Error('ENOSPC: no space left on device')) }, { office: OFFICE, ...team({}), start: 'run', env: () => ({}), gear: async () => ({ at: 0, items: [], missing: [] }) })).toEqual({ error: 'what orders may do could not be laid ready: ENOSPC: no space left on device' })
  })

  test('a seat that was let go leaves none of it behind, its folder in the office stays', async () => {
    const sys = machine()

    await lay(sys, team({ skills: ['looks'] }))
    await lay(sys, team({ skills: ['looks'] }), 'window')
    await sys.write(PATHS.refused('orders'), 'x')
    await dropKit(sys, OFFICE, 'orders')
    expect(Object.keys(below(sys, `${OFFICE}/.crew`))).toEqual(['kit/orders.copies.json'])
    expect(Object.keys(below(sys, COPIES))).toHaveLength(3)
  })
})
