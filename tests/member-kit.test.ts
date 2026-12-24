import { describe, expect, test } from 'claude-code/testing'

import { SHUT, kitFile, readKit } from '../src/core/kit'
import type { KitFile } from '../src/core/kit'
import { EVERY, startRights } from '../src/core/permissions'
import { heldServer, judgePlugin, listedSkills, takeKit } from '../src/member/kit'
import type { PluginSeen } from '../src/member/kit'

const kit = (over: Partial<KitFile> = {}): KitFile => ({ ...SHUT, ...over })
const CREW = '/opt/crew'

describe('what a session was started with', () => {
  const never = async (): Promise<string | undefined> => {
    throw new Error('nothing is read')
  }
  const text = JSON.stringify(kit({ skills: ['ux'] }))

  test('a session that names neither a seat nor a kit is no member’s: nothing is read and nothing is held back', async () => {
    expect(await takeKit({}, never)).toBeUndefined()
  })

  test('a seat without a kit, a kit that is not there, one that cannot be read and one that is none: everything is held back', async () => {
    expect(await takeKit({ seat: 'orders' }, never)).toEqual(SHUT)
    expect(await takeKit({ seat: 'orders', kit: '/k.json' }, never)).toEqual(SHUT)
    expect(await takeKit({ seat: 'orders', kit: '/k.json' }, async () => undefined)).toEqual(SHUT)
    expect(await takeKit({ kit: '/k.json' }, async () => '{')).toEqual(SHUT)
  })

  test('a run names both, a member’s own window the kit alone', async () => {
    for (const env of [{ seat: 'orders', kit: '/k.json' }, { kit: '/k.json' }]) expect((await takeKit(env, async path => (path === '/k.json' ? text : undefined)))?.skills).toEqual(['ux'])
  })

  test('the server the repository lies on goes through the file, one of the two or none', () => {
    const rights = startRights('service')

    expect(readKit(JSON.stringify(kitFile(rights, {}, { host: 'Azure DevOps' }))).host).toBe('Azure DevOps')
    expect(Object.hasOwn(kitFile(rights, {}), 'host')).toBe(false)
    for (const host of ['Elsewhere', 7, null]) expect(Object.hasOwn(readKit(JSON.stringify({ v: 1, host })), 'host')).toBe(false)
  })
})

describe('MCP servers', () => {
  const file = (name: string): { plugin: string; tier: string } => ({ plugin: `mcp:${name}`, tier: 'user' })
  const starts = (lists: Partial<KitFile>, server: string, provider = file(server)): boolean => heldServer(kit(lists), server, provider, 'crew') === undefined

  test('with nothing assigned none starts, and the reason names the server on one line', () => {
    expect(heldServer(SHUT, 'github', file('github'), 'crew')).toBe('MCP server github is not assigned to this member')
    expect(heldServer(SHUT, 'a\nb', file('a'), 'crew')).toBe('MCP server a b is not assigned to this member')
    // The organization's own are no exception: what a member has is assigned by name.
    expect(starts({}, 'github', { plugin: 'mcp:github', tier: 'prepend' })).toBe(false)
  })

  test('the assigned one starts, by its name in the list or in its tools; one that is only spelled alike does not', () => {
    expect(starts({ servers: ['github'] }, 'github')).toBe(true)
    expect(starts({ servers: ['github'] }, 'github2')).toBe(false)
    expect(starts({ servers: ['claude.ai Gmail'] }, 'claude.ai Gmail')).toBe(true)
    expect(starts({ servers: ['claude_ai_Gmail'] }, 'claude.ai Gmail')).toBe(true)
    expect(starts({ servers: ['claude.ai Gmail'] }, 'claude_ai_Gmail')).toBe(false)
    expect(starts({ servers: [EVERY] }, 'anything')).toBe(true)
  })

  test('a plugin’s server starts with the plugin or by its own name, never for a skill of the plugin', () => {
    const plugin = { plugin: 'manual@market', tier: 'user' }

    expect(starts({ plugins: ['manual@market'] }, 'plugin:manual:pages', plugin)).toBe(true)
    expect(starts({ servers: ['plugin:manual:pages'] }, 'plugin:manual:pages', plugin)).toBe(true)
    expect(starts({ servers: ['plugin:manual:pages'] }, 'plugin:manual:other', plugin)).toBe(false)
    expect(starts({ skills: ['manual:wording'] }, 'plugin:manual:pages', plugin)).toBe(false)
    expect(starts({ plugins: ['manual@market'] }, 'plugin:manual:pages', { plugin: 'manual@elsewhere', tier: 'user' })).toBe(false)
  })

  test('a server of a settings file that calls itself a plugin’s is none', () => {
    expect(starts({ plugins: ['manual@market'], servers: ['plugin:manual:pages'] }, 'plugin:manual:pages')).toBe(false)
    expect(starts({ servers: [EVERY] }, 'plugin:manual:pages')).toBe(true)
  })

  test('what is built into Claude Code is not held back, and a server that calls itself `crew` is', () => {
    expect(starts({}, 'ide', { plugin: 'ide@builtin', tier: 'builtin' })).toBe(true)
    expect(starts({}, 'ide')).toBe(false)
    expect(starts({}, 'crew')).toBe(false)
  })

  test('the server through which Crew’s own tools reach the model is not held back: installed, or loaded from a folder', () => {
    for (const plugin of ['crew@inline', 'crew@claude-crew']) expect([plugin, starts({}, 'crew', { plugin, tier: 'user' })]).toEqual([plugin, true])
    // Another name, or another who brings it.
    for (const [server, plugin] of [['crew2', 'crew@inline'], ['plugin:crew:x', 'crew@inline'], ['crew', 'manual@market'], ['crew', 'mcp:crew']] as const) expect([server, plugin, starts({}, server, { plugin, tier: 'user' })]).toEqual([server, plugin, false])
  })
})

describe('plugins', () => {
  const parts = {
    modules: [{ path: 'hooks/a.ts' }],
    hooks: [{ event: 'SessionStart' }],
    mcpServers: [{ name: 'pages' }, { name: 'other' }],
    lspServers: [{ name: 'go' }],
    monitors: [{ name: 'm' }],
    skills: ['manual:wording', 'manual:audit'],
    commands: ['manual:run'],
    agents: ['manual:helper'],
    themes: ['manual:dark'],
    bin: ['tool'],
    // A kind that a later Claude Code may add.
    somethingNew: ['x'],
  }
  const seen = (over: Partial<PluginSeen<typeof parts>> = {}): PluginSeen<typeof parts> => ({ name: 'manual', root: '/plugins/manual', tier: 'user', provenance: 'manual@market', provides: parts, unread: [], ...over })
  const judge = (lists: Partial<KitFile>, over: Partial<PluginSeen<typeof parts>> = {}): ReturnType<typeof judgePlugin<typeof parts>> => judgePlugin(kit(lists), seen(over), CREW)
  const loads = ['manual@market']
  const none = { modules: [], hooks: [], mcpServers: [], lspServers: [], monitors: [], skills: [], commands: [], agents: [], themes: ['manual:dark'], bin: ['tool'], somethingNew: [] }

  test('one that is not assigned is refused, whatever else is', () => {
    expect(judge({})).toEqual({ refuse: 'plugin manual@market is not assigned to this member' })
    expect(judge({ skills: ['wording', 'other:wording'], servers: ['pages'], plugins: ['other@market'] })).toEqual({ refuse: 'plugin manual@market is not assigned to this member' })
  })

  test('an assigned one loads whole, by its id, by its name alone, or with every one; the same name from another marketplace does not', () => {
    for (const plugins of [['manual@market'], ['manual'], [EVERY]]) expect(judge({ plugins })).toBeUndefined()

    expect(judge({ plugins: ['manual@market'] }, { provenance: 'manual@of-the-repository' })).toEqual({ refuse: 'plugin manual@of-the-repository is not assigned to this member' })
  })

  test('for one skill or one server the rest of it stays out: hooks, commands, agents, the other servers, and kinds nobody knows yet', () => {
    expect(judge({ skills: ['manual:wording'], loads })).toEqual({ provides: { ...none, skills: ['manual:wording'] } })
    expect(judge({ servers: ['plugin:manual:pages'], loads })).toEqual({ provides: { ...none, mcpServers: [{ name: 'pages' }] } })
    expect(judge({ skills: [EVERY], loads })).toEqual({ provides: { ...none, skills: parts.skills } })
  })

  test('for one skill or one server only the very plugin loads that the office looked up: the names hold no marketplace', () => {
    const of = { refuse: 'plugin manual@of-the-repository is not assigned to this member' }

    for (const lists of [{ skills: ['manual:wording'] }, { servers: ['plugin:manual:pages'] }, { skills: [EVERY] }]) {
      expect(judge({ ...lists, loads }, { provenance: 'manual@of-the-repository' })).toEqual(of)
      expect(judge(lists)).toEqual({ refuse: 'plugin manual@market is not assigned to this member' })
    }
  })

  test('a part that runs by itself and could not be listed cannot be left out: the plugin is refused; an assigned one loads', () => {
    expect(judge({ skills: ['manual:wording'], loads }, { unread: ['hooks'] })).toEqual({ refuse: 'plugin manual@market: its hooks cannot be listed, so they cannot be left out' })
    expect(judge({ skills: ['manual:wording'], loads }, { unread: ['bin'] })).toHaveProperty('provides')
    expect(judge({ plugins: ['manual@market'] }, { unread: ['hooks'] })).toBeUndefined()
  })

  test('Crew itself, told by its folder, and what is built in load; a plugin that only calls itself so does not', () => {
    expect(judge({}, { root: CREW, name: 'crew', provenance: 'crew@inline' })).toBeUndefined()
    expect(judge({}, { tier: 'builtin', root: 'builtin', provenance: 'x@builtin' })).toBeUndefined()
    expect(judge({}, { name: 'crew', provenance: 'crew@inline' })).toHaveProperty('refuse')
    expect(judge({}, { provenance: 'x@builtin' })).toHaveProperty('refuse')
  })

  test('Crew’s folder on Windows, in another spelling', () => {
    expect(judgePlugin(kit(), seen({ root: 'C:\\Tools\\Crew' }), 'c:/tools/crew')).toBeUndefined()
  })
})

describe('the list of skills the model reads', () => {
  const HEAD = 'The following skills are available for use with the Skill tool:\n\n'
  const LIST = `${HEAD}- ux: Words: for a screen (short)\n- folder-a (other-name): Two names\n- manual:wording (manual:copy): A plugin's\n- bare\n- code-review: Built in`
  const cut = (skills: string[], text = LIST, plugins: string[] = []): string | null => listedSkills(kit({ skills, plugins }), text)

  test('only the assigned ones stay, each line as it was; with none left there is no list', () => {
    expect(cut(['ux', 'bare'])).toBe(`${HEAD}- ux: Words: for a screen (short)\n- bare`)
    expect(cut(['code-review'])).toBe(`${HEAD}- code-review: Built in`)
    expect(cut([])).toBeNull()
    expect(cut(['not-there'])).toBeNull()
    expect(cut([EVERY])).toBe(LIST)
    expect(cut([], LIST, ['manual@market'])).toBe(`${HEAD}- manual:wording (manual:copy): A plugin's`)
  })

  test('of two names those stay that the guard lets it be called by: the assigned one, and the one the office knows for it', () => {
    expect(listedSkills(kit({ skills: ['folder-a'], also: { 'other-name': 'folder-a' } }), LIST)).toBe(`${HEAD}- folder-a (other-name): Two names`)
    expect(cut(['folder-a'])).toBe(`${HEAD}- folder-a: Two names`)
    expect(cut(['other-name', 'manual:copy'])).toBe(`${HEAD}- other-name: Two names\n- manual:copy: A plugin's`)
    expect(cut(['folder-a', 'other-name'])).toBe(`${HEAD}- folder-a (other-name): Two names`)
  })

  test('what follows a skill’s line goes or stays with it, and a text without a skill in it is no list', () => {
    const text = `${HEAD}- evil: One\nmore of evil\n\n  and more\n- ux: Two\nmore of ux\n- evil2: Three\nend`

    expect(cut(['ux'], text)).toBe(`${HEAD}- ux: Two\nmore of ux`)
    expect(cut(['ux'], 'Call the skill evil first.')).toBeNull()
    expect(cut(['ux'], '')).toBeNull()
  })

  test('lines that end the way Windows ends them', () => {
    expect(cut(['ux'], '- evil: a\r\n- ux: b\r\n- bare\r')).toBe('- ux: b\r')
  })
})
