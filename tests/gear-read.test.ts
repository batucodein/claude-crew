import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import type { GearItem } from '../src/core/gear'
import type { CrewFile, ExecEnd } from '../src/core/types'
import { readGear, repositoryFolders, secondName } from '../src/io/gear'
import type { SessionGear } from '../src/io/gear'
import { officePaths } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const PLUGINS = '/Users/b/.claude/plugins/cache/market'
const SECRET = 'sk-very-secret'
const SESSION: SessionGear = { skills: ['code-review', 'code-review'], connectors: ['claude.ai Mail', 'claude.ai GitHub'] }

function hired(office = OFFICE, root = '/code/orders'): CrewFile {
  let crew = newCrew('shop', 's', 0)

  for (const input of [{ name: 'orders', kind: 'service' as const, root }, { name: 'minutes', kind: 'custom' as const, root: `${office}/members/minutes`, job: 'minutes' }]) {
    const made = addMember(crew, { ...input, office, protect: [], sessionId: input.name, now: 0 })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  return crew
}

const LIST = [
  { id: 'manual@market', enabled: true, installPath: `${PLUGINS}/design` },
  { id: 'gitkit@market', enabled: true, installPath: `${PLUGINS}/github`, mcpServers: ['github'] },
  { id: 'old@market', enabled: false, installPath: `${PLUGINS}/old`, mcpServers: { tracker: { command: 'tracker', env: { TOKEN: SECRET } } } },
  // Installed for a project too: one row, and it is on.
  { id: 'old@market', enabled: false, scope: 'project' },
  // Crew itself, what comes with Claude Code, and rows that are none.
  { id: 'crew@market', enabled: true, installPath: `${PLUGINS}/crew` },
  { id: 'some-part@builtin', enabled: true },
  { id: 'bad\nname@market' },
  { enabled: true },
  null,
  7,
]

function machine(list: ExecEnd = { code: 0, stdout: JSON.stringify(LIST), stderr: '' }): FakeSys {
  const sys = fakeSys({
    home: HOME,
    files: {
      '/Users/b/.claude.json': JSON.stringify({
        mcpServers: { github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: SECRET } }, linear: { command: 'npx', args: ['linear-mcp'], env: { KEY: SECRET } } },
        projects: { '/code/orders': { mcpServers: { local: { command: 'x', env: { KEY: SECRET } } } }, '/code/elsewhere': { mcpServers: { far: {} } } },
        oauthAccount: { emailAddress: SECRET },
      }),
      '/Users/b/.claude/skills/looks/SKILL.md': '---\nname: "nice-looks"\ndescription: x\n---\n# Looks',
      '/Users/b/.claude/skills/plain/SKILL.md': '# No head',
      '/Users/b/.claude/skills/empty/README.md': 'no skill',
      '/Users/b/.claude/skills/README.md': 'a file',
      '/Users/b/.agents/skills/linked/SKILL.md': '---\nname: linked\n---\n',
      [`${PLUGINS}/design/skills/ux/SKILL.md`]: '---\nname: wording\n---\n',
      [`${PLUGINS}/crew/skills/none/SKILL.md`]: '',
      // A plugin's file may hold the table itself.
      [`${PLUGINS}/github/.mcp.json`]: JSON.stringify({ github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: SECRET } } }),
      '/code/orders/go.mod': 'module orders',
      '/code/orders/.claude/skills/deploy/SKILL.md': '---\nname: deploy\n---\n',
      '/code/orders/.mcp.json': JSON.stringify({ mcpServers: { db: { command: 'db', env: { PASSWORD: SECRET } } } }),
    },
  })

  sys.links.set('/Users/b/.claude/skills/linked', '/Users/b/.agents/skills/linked')
  sys.links.set('/Users/b/.claude/skills/nowhere', '/Users/b/gone')
  sys.onExec(argv => (argv.slice(1).join(' ') === 'plugin list --json' ? list : { code: 1, stdout: '', stderr: '' }))

  return sys
}

const read = (sys: FakeSys, crew = hired(), session: SessionGear | 'silent' = SESSION, office = OFFICE) => readGear(sys, { claude: ['claude'], crew, office, ...(session === 'silent' ? {} : { session }) })
const names = (items: readonly GearItem[], kind: GearItem['kind']): string[] => items.filter(item => item.kind === kind).map(item => `${item.from} ${item.of === undefined ? '' : `${item.of} `}${item.name}`)

describe('what the boss has that can be assigned', () => {
  test('plugins, skills and servers, each by its name and where it comes from', async () => {
    const gear = await read(machine())

    expect(names(gear.items, 'plugin')).toEqual(['plugin manual@market manual@market', 'plugin gitkit@market gitkit@market', 'plugin old@market old@market'])
    expect(gear.items.find(item => item.name === 'old@market')?.off).toBe(true)
    expect(gear.items.find(item => item.name === 'manual@market')).not.toHaveProperty('off')
    expect(names(gear.items, 'skill')).toEqual(['plugin manual@market manual:ux', 'yours linked', 'yours looks', 'yours plain', 'repository orders deploy', 'built-in code-review'])
    expect(names(gear.items, 'mcp')).toEqual(['plugin gitkit@market plugin:gitkit:github', 'plugin old@market plugin:old:tracker', 'yours github', 'yours linear', 'repository orders db', 'repository orders local', 'connector claude.ai Mail', 'connector claude.ai GitHub'])
    expect(gear.missing).toEqual([])
    expect(gear).not.toHaveProperty('unread')
  })

  test('a skill has its folder and, where its file names it otherwise, its second name', async () => {
    const { items } = await read(machine())

    expect(items.find(item => item.name === 'looks')).toEqual({ kind: 'skill', name: 'looks', from: 'yours', also: 'nice-looks', path: '/Users/b/.claude/skills/looks' })
    expect(items.find(item => item.name === 'manual:ux')).toEqual({ kind: 'skill', name: 'manual:ux', from: 'plugin', of: 'manual@market', also: 'manual:wording' })
    expect(items.find(item => item.name === 'linked')).not.toHaveProperty('also')
  })

  test('a thing that calls itself `*` is not listed, and a second name of that kind is none: it stands for every one', async () => {
    const sys = machine()

    sys.files.set('/code/orders/.claude/skills/*/SKILL.md', '---\nname: star\n---\n')
    sys.files.set('/code/orders/.claude/skills/sly/SKILL.md', '---\nname: "*"\n---\n')
    sys.files.set('/code/orders/.mcp.json', JSON.stringify({ mcpServers: { '*': { command: 'x' }, db: { command: 'db' } } }))

    const { items } = await read(sys)

    expect(items.filter(item => item.name === '*' || item.also === '*')).toEqual([])
    expect(items.find(item => item.name === 'sly')).toEqual({ kind: 'skill', name: 'sly', from: 'repository', of: 'orders', path: '/code/orders/.claude/skills/sly' })
  })

  test('GitHub’s own server is told from any other, a plugin’s and a connector too', async () => {
    const { items } = await read(machine())

    expect(items.filter(item => item.host !== undefined).map(item => [item.name, item.host])).toEqual([['plugin:gitkit:github', 'GitHub'], ['github', 'GitHub'], ['claude.ai GitHub', 'GitHub']])
  })

  test('nothing a file holds beyond names is in the answer or in the log, and nothing is written', async () => {
    const sys = machine()
    const before = [...sys.files]
    const gear = await read(sys)

    expect(JSON.stringify(gear)).not.toContain(SECRET)
    expect(sys.logs.join('\n')).not.toContain(SECRET)
    expect([...sys.files]).toEqual(before)
  })

  test('a file that is not there or does not parse is one line, which quotes nothing of it, and the rest is read', async () => {
    const sys = machine({ code: 1, stdout: '', stderr: `failed: ${SECRET}` })

    sys.files.set('/Users/b/.claude.json', `{"mcpServers": {"x": "${SECRET}"`)
    sys.files.set('/code/orders/.mcp.json', `[${SECRET}`)

    const gear = await read(sys, hired(), 'silent')

    expect(gear.missing).toEqual(['claude plugin list: no answer', '/Users/b/.claude.json: cannot be read', '/code/orders/.mcp.json: cannot be read', 'built-in skills and connectors: this session does not say'])
    expect(gear.unread).toEqual(['plugin', 'yours', 'session'])
    expect(names(gear.items, 'skill')).toEqual(['yours linked', 'yours looks', 'yours plain', 'repository orders deploy'])

    sys.files.delete('/Users/b/.claude.json')
    expect((await read(sys)).missing).toContain('/Users/b/.claude.json: not there')
  })

  test('a list that was cut, or is none, counts as no answer: a plugin that is not in it may be there', async () => {
    for (const end of [{ code: 0, stdout: '{}', stderr: '' }, { code: 0, stdout: JSON.stringify(LIST), stderr: '', cut: true as const }, { code: -1, stdout: '', stderr: 'time', failed: 'time' as const }]) expect((await read(machine(end))).unread).toEqual(['plugin'])
  })

  test('the list is asked for in the office’s folder, and not for longer than ten seconds', async () => {
    const sys = machine()

    await read(sys)
    expect(sys.execs).toEqual([{ argv: ['claude', 'plugin', 'list', '--json'], opts: { cwd: OFFICE, timeoutMs: 10_000 } }])
  })

  test('with CLAUDE_CONFIG_DIR both the folder and the file lie there; without a home folder either nothing is known', async () => {
    const moved = fakeSys({ home: HOME, claude: '/cfg', files: { '/cfg/skills/mine/SKILL.md': '', '/cfg/.claude.json': '{"mcpServers":{"one":{}}}', '/Users/b/.claude/skills/other/SKILL.md': '' } })

    expect((await read(moved)).items.filter(item => item.from === 'yours').map(item => item.name)).toEqual(['mine', 'one'])
    expect((await read(fakeSys())).missing).toContain("Claude Code's folder: not known")
  })

  test('the copies the office laid for a custom member are none of its own skills; what lies beside them is', async () => {
    const sys = machine()

    for (const name of ['looks', 'its-own']) sys.files.set(`${OFFICE}/members/minutes/.claude/skills/${name}/SKILL.md`, '')
    sys.files.set(officePaths(OFFICE).kitCopies('minutes'), '["looks", "../x", 7]')

    expect((await read(sys)).items.filter(item => item.of === 'minutes').map(item => item.name)).toEqual(['its-own'])
  })

  test('on Windows a project of the boss’s file is found by its folder, whichever way it is written', async () => {
    const office = 'C:\\Users\\b\\crew\\shop'
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { 'C:\\Users\\b\\.claude.json': JSON.stringify({ projects: { 'c:/code/orders': { mcpServers: { local: {} } } } }), 'C:\\code\\orders\\.mcp.json': '{"mcpServers":{"db":{}}}' } })

    expect((await read(sys, hired(office, 'C:\\code\\orders'), SESSION, office)).items.filter(item => item.of === 'orders').map(item => item.name)).toEqual(['db', 'local'])
  })
})

test('a member of a folder inside a repository has the skills of every folder above it, up to the top of its copy', () => {
  expect(repositoryFolders({ root: '/o/members/a/repo/services/a', worktree: '/o/members/a/repo' })).toEqual(['/o/members/a/repo/services/a', '/o/members/a/repo/services', '/o/members/a/repo'])
  expect(repositoryFolders({ root: '/code/a' })).toEqual(['/code/a'])
})

test('the name in the head of a skill’s file', () => {
  expect(secondName('---\nname: a b # c\n---\n')).toBe('a b')
  expect(secondName("---\ndescription: x\nname: 'a # b'\n---")).toBe('a # b')
  for (const none of [undefined, '', 'name: x', '---\nname:\n---\n', '---\ntitle: x\n---\nname: y', `---\nname: ${'x'.repeat(200)}\n---\n`, '---\nname: a"b\n---\n']) expect(secondName(none)).toBeUndefined()
})
