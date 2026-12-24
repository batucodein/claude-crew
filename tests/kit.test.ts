import { describe, expect, test } from 'claude-code/testing'

import type { Gear } from '../src/core/gear'
import { SHUT, assigned, heldTo, hostOfServer, kitFile, kitSettings, laterItems, leftLine, readKit, withSaid } from '../src/core/kit'
import { EVERY, allowed, itemOf, itemWord, startRights } from '../src/core/permissions'
import type { Rights } from '../src/core/permissions'

const rights = (over: Partial<Rights> = {}): Rights => ({ ...startRights('service'), ...over })
const ENV = { CREW_SEAT: 'orders', GH_TOKEN: 'crew-no-push' }
const settings = (over: Partial<Parameters<typeof kitSettings>[0]> = {}): ReturnType<typeof kitSettings> => kitSettings({ env: ENV, rights: rights(), plugins: [], known: ['github', 'linear'], connectors: false, ...over })

describe('the lists a member’s own session holds everything else back by', () => {
  test('written and read again', () => {
    const kit = kitFile(allowed(rights({ skills: ['ux'], servers: ['github'], plugins: ['manual@market'] }), [{ kind: 'may', id: 'push' }]).rights, { github: 'GitHub' })

    expect(kit).toEqual({ v: 1, may: ['edit', 'run', 'push'], skills: ['ux'], servers: ['github'], plugins: ['manual@market'], also: {}, loads: [], hosts: { github: 'GitHub' } })
    expect(readKit(JSON.stringify(kit))).toEqual(kit)

    const full = kitFile(rights({ skills: ['looks'] }), {}, { host: 'Azure DevOps', also: { 'nice-looks': 'looks' }, loads: ['manual@market'] })

    expect(full).toMatchObject({ skills: ['looks'], also: { 'nice-looks': 'looks' }, loads: ['manual@market'], host: 'Azure DevOps' })
    expect(readKit(JSON.stringify(full))).toEqual(full)
  })

  test('a file that is not there, that is no such file, or that is of another kind opens nothing', () => {
    for (const text of [undefined, '', 'x', '[]', 'null', '7', '{}', '{"v":2,"skills":["*"]}', '{"skills":["*"]}']) expect(readKit(text)).toEqual(SHUT)
    // Whoever writes a skill gives it its second name: one that would stand for every skill is none.
    expect(readKit('{"v":1,"skills":["looks"],"also":{"*":"looks","x":"*","nice":"looks","":"looks","y":7}}').also).toEqual({ nice: 'looks' })
    expect(readKit('{"v":1,"also":["*"],"loads":"*"}')).toEqual(SHUT)
    // A value of the wrong kind is left out; the rest stands.
    expect(readKit('{"v":1,"may":["push","fly",3],"skills":"*","servers":[1,"github",""],"plugins":null,"hosts":{"github":"GitHub","x":"Elsewhere"}}')).toEqual({ ...SHUT, may: ['push'], servers: ['github'], hosts: { github: 'GitHub' } })
  })
})

describe('what of the member’s rights holds in a session', () => {
  const held = (now: Partial<Rights>, then: Partial<Rights>, also: Record<string, string> = {}): Partial<Rights> => {
    const { may: _, ...names } = heldTo(rights(now), kitFile(rights(then), {}, { also }))

    return names
  }

  test('a name that is assigned now and was at the start; a permission as it is now', () => {
    expect(held({ skills: ['a', 'b'], servers: ['x'], plugins: ['p@m'] }, { skills: ['a', 'c'], servers: ['y'], plugins: ['p@m'] })).toEqual({ skills: ['a'], servers: [], plugins: ['p@m'] })
    expect(held({ skills: ['a'] }, { skills: [EVERY] })).toEqual({ skills: ['a'], servers: [], plugins: [] })
    expect(held({ skills: [EVERY] }, { skills: ['a'] })).toEqual({ skills: ['a'], servers: [], plugins: [] })
    expect(held({ skills: [EVERY] }, { skills: [EVERY] })).toEqual({ skills: [EVERY], servers: [], plugins: [] })
    expect(heldTo(allowed(rights(), [{ kind: 'may', id: 'merge' }]).rights, SHUT)).toMatchObject({ may: { merge: true }, skills: [], servers: [], plugins: [] })
  })

  test('a skill’s second name goes with its first one, and never stands for more than itself', () => {
    expect(held({ skills: ['looks'] }, { skills: ['looks'] }, { nice: 'looks' }).skills).toEqual(['looks', 'nice'])
    expect(held({ skills: [] }, { skills: ['looks'] }, { nice: 'looks' }).skills).toEqual([])
    expect(held({ skills: ['looks'] }, { skills: ['looks'] }, { [EVERY]: 'looks' }).skills).toEqual(['looks'])
  })
})

describe('what an open window says itself of its next start', () => {
  test('it is added to what the office works out, each once, and only what the member still has', () => {
    const now = allowed(rights({ skills: ['ux'] }), [{ kind: 'may', id: 'web' }]).rights

    expect(withSaid([], ['web', 'skill:ux'], now).map(itemWord)).toEqual(['web', 'skill:ux'])
    expect(withSaid([{ kind: 'skill', name: 'ux' }], ['web', 'skill:ux'], now).map(itemWord)).toEqual(['skill:ux', 'web'])
    // Taken away since the beat, or no item at all.
    expect(withSaid([], ['push', 'skill:other', 'mcp:github', 'no such thing'], now)).toEqual([])
    expect(withSaid([], [], now)).toEqual([])
  })
})

describe('what was given while the session was open', () => {
  const given = (from: Rights, words: string): Rights => allowed(from, words.split(' ').flatMap(word => itemOf(word) ?? [])).rights
  const later = (before: string, now: string): string[] => {
    const start = before === '' ? rights() : given(rights(), before)

    return laterItems(given(start, now), kitFile(start, {})).map(itemWord)
  }

  test('tools, names, a push address and a login are those of the start; what the guard alone kept from it works at once', () => {
    expect(later('', 'web skill:ux mcp:github plugin:manual')).toEqual(['web', 'skill:ux', 'mcp:github', 'plugin:manual'])
    // The first permission of the remote side opens the login: until then everything there waits for a start.
    expect(later('', 'pr')).toEqual(['push', 'read-remote', 'pr'])
    expect(later('read', 'issues merge')).toEqual([])
    expect(later('read', 'pr')).toEqual(['push'])
    expect(later('push', 'push-any')).toEqual(['push-any'])
    expect(later('push-any', 'pr')).toEqual([])
    expect(later('settings', 'skill:ux')).toEqual(['skill:ux'])
    expect(later('mcp:*', 'mcp:github')).toEqual([])
    expect(later('pr', 'pr')).toEqual([])
  })
})

describe('the settings file of a start', () => {
  test('the environment stands in it once more, and with nothing assigned no server is let through, no connector either', () => {
    expect(settings()).toEqual({ env: ENV, allowedMcpServers: [], disableClaudeAiConnectors: true })
  })

  test('servers the engine knows by name are named; with a plugin’s server or one with a space, the others are named instead', () => {
    expect(settings({ rights: rights({ servers: ['github'] }) })).toEqual({ env: ENV, allowedMcpServers: [{ serverName: 'github' }], disableClaudeAiConnectors: true })
    expect(settings({ rights: rights({ servers: ['github', 'plugin:chats:chats'] }) })).toEqual({ env: ENV, deniedMcpServers: [{ serverName: 'linear' }], disableClaudeAiConnectors: true })
    expect(settings({ rights: rights({ servers: ['claude.ai Gmail'] }), connectors: true, known: ['github', 'claude.ai Drive'] })).toEqual({ env: ENV, deniedMcpServers: [{ serverName: 'github' }] })
    expect(settings({ rights: rights({ plugins: ['chats@market'] }), plugins: ['chats@market'] })).toEqual({ env: ENV, enabledPlugins: { 'chats@market': true }, deniedMcpServers: [{ serverName: 'github' }, { serverName: 'linear' }], disableClaudeAiConnectors: true })
    expect(settings({ rights: rights({ servers: [EVERY] }), connectors: true })).toEqual({ env: ENV })
  })

  test('the layout of a window stands in the same file: the engine reads one', () => {
    expect(settings({ fullscreen: true }).tui).toBe('fullscreen')
    expect(settings()).not.toHaveProperty('tui')
  })
})

describe('what of the assigned names a start brings', () => {
  const GEAR: Gear = {
    at: 1,
    missing: [],
    items: [
      { kind: 'plugin', name: 'manual@market', from: 'plugin', of: 'manual@market' },
      { kind: 'plugin', name: 'tracker@market', from: 'plugin', of: 'tracker@market' },
      { kind: 'plugin', name: 'old@market', from: 'plugin', of: 'old@market', off: true },
      { kind: 'skill', name: 'manual:ux', from: 'plugin', of: 'manual@market', also: 'design:User words' },
      { kind: 'skill', name: 'old:thing', from: 'plugin', of: 'old@market' },
      { kind: 'skill', name: 'looks', from: 'yours', path: '/boss/skills/looks', also: 'nice-looks' },
      { kind: 'skill', name: 'deploy', from: 'yours', path: '/boss/skills/deploy' },
      { kind: 'skill', name: 'deploy', from: 'repository', of: 'orders', path: '/code/orders/.claude/skills/deploy' },
      { kind: 'skill', name: 'release', from: 'repository', of: 'orders', path: '/code/orders/.claude/skills/release' },
      { kind: 'skill', name: 'review', from: 'built-in' },
      { kind: 'mcp', name: 'github', from: 'yours', host: 'GitHub' },
      { kind: 'mcp', name: 'linear', from: 'yours' },
      { kind: 'mcp', name: 'db', from: 'repository', of: 'orders' },
      { kind: 'mcp', name: 'queue', from: 'repository', of: 'payments' },
      { kind: 'mcp', name: 'plugin:tracker:issues', from: 'plugin', of: 'tracker@market' },
      { kind: 'mcp', name: 'claude.ai Mail', from: 'connector' },
    ],
  }
  const of = (over: Partial<Rights>, gear: Gear = GEAR, seat = 'orders') => assigned(rights(over), gear, seat)
  const leftOf = (over: Partial<Rights>, gear: Gear = GEAR, seat = 'orders'): string[] => of(over, gear, seat).left.map(left => leftLine(seat, left))

  test('nothing assigned: nothing is brought, and no server is looked at but what is named', () => {
    expect(of({})).toEqual({ rights: rights(), copies: [], also: {}, plugins: [], yours: false, strict: true, connectors: false, hosts: {}, left: [] })
  })

  test('a skill of the boss is copied, by either of its two names; one of a plugin brings the plugin and gives nothing else of it', () => {
    expect(of({ skills: ['looks'] })).toMatchObject({ copies: [{ name: 'looks', path: '/boss/skills/looks' }], also: { 'nice-looks': 'looks' }, plugins: [], strict: true, left: [] })
    expect(of({ skills: ['nice-looks'] })).toMatchObject({ copies: [{ name: 'looks', path: '/boss/skills/looks' }], also: { looks: 'nice-looks' }, left: [] })
    expect(of({ skills: ['manual:ux'] })).toMatchObject({ copies: [], also: { 'design:User words': 'manual:ux' }, plugins: ['manual@market'], strict: true, rights: { plugins: [] } })
    // Switched off, it can be assigned by its name all the same.
    expect(of({ skills: ['old:thing'] }).plugins).toEqual(['old@market'])
    expect(of({ skills: ['release', 'review'] })).toMatchObject({ copies: [], plugins: [], strict: true, left: [], rights: { skills: ['release', 'review'] } })
  })

  test('a skill whose name the member’s repository has too is left out: the repository’s would run in its place', () => {
    expect(of({ skills: ['deploy', 'looks'] })).toMatchObject({ copies: [{ name: 'looks' }], rights: { skills: ['looks'] } })
    expect(leftOf({ skills: ['deploy'] })).toEqual(['orders starts without skill deploy: its repository has a skill of that name'])
    // Another member's repository is no matter of this one.
    expect(of({ skills: ['deploy'] }, GEAR, 'payments')).toMatchObject({ copies: [{ name: 'deploy' }], left: [] })
    // By its second name too.
    expect(leftOf({ skills: ['looks'] }, { ...GEAR, items: [...GEAR.items, { kind: 'skill', name: 'nice-looks', from: 'repository', of: 'orders' }] })).toHaveLength(1)
  })

  test('so is one of a plugin or one built into Claude Code: the name alone does not say which of the two was meant', () => {
    const more = (...items: Gear['items']): Gear => ({ ...GEAR, items: [...GEAR.items, ...items] })

    expect(leftOf({ skills: ['manual:ux'] }, more({ kind: 'skill', name: 'words', also: 'manual:ux', from: 'repository', of: 'orders' }))).toEqual(['orders starts without skill manual:ux: its repository has a skill of that name'])
    expect(leftOf({ skills: ['review'] }, more({ kind: 'skill', name: 'review', from: 'repository', of: 'orders' }))).toEqual(['orders starts without skill review: its repository has a skill of that name'])
    expect(leftOf({ skills: ['review'] }, more({ kind: 'skill', name: 'review', from: 'repository', of: 'payments' }))).toEqual([])
    expect(leftOf({ skills: [EVERY] }, more({ kind: 'skill', name: 'review', from: 'repository', of: 'orders' }))).toEqual([])
  })

  test('a second name that would stand for every skill, or that a repository gives while not everything could be read, is not taken', () => {
    const odd = (item: Partial<Gear['items'][number]>, more: Partial<Gear> = {}): Gear => ({ ...GEAR, ...more, items: [...GEAR.items, { kind: 'skill', name: 'odd', from: 'repository', of: 'orders', ...item }] })

    expect(of({ skills: ['odd'] }, odd({ also: EVERY }))).toMatchObject({ also: {}, rights: { skills: ['odd'] } })
    expect(of({ skills: ['odd'] }, odd({ also: 'second' })).also).toEqual({ second: 'odd' })
    expect(of({ skills: ['odd'] }, odd({ also: 'second' }, { unread: ['session'] })).also).toEqual({})
  })

  test('a second name that another skill has as its own is not opened with it', () => {
    expect(of({ skills: ['looks'] }, { ...GEAR, items: [...GEAR.items, { kind: 'skill', name: 'nice-looks', from: 'built-in' }] }).also).toEqual({})
  })

  test('a server of the boss: their file and no other server; one of the repository, a plugin or a connector: without `strict`', () => {
    expect(of({ servers: ['github'] })).toMatchObject({ yours: true, strict: true, connectors: false, hosts: { github: 'GitHub' } })
    expect(of({ servers: ['db'] })).toMatchObject({ yours: false, strict: false, connectors: false, hosts: {} })
    expect(of({ servers: ['plugin:tracker:issues'] })).toMatchObject({ yours: false, strict: false, plugins: ['tracker@market'], rights: { plugins: [] } })
    expect(of({ servers: ['claude.ai Mail'] })).toMatchObject({ yours: false, strict: false, connectors: true })
    expect(of({ servers: ['github', 'db'] })).toMatchObject({ yours: true, strict: false })
    // A server of a colleague's repository is none here.
    expect(leftOf({ servers: ['queue'] })).toEqual(['orders starts without MCP server queue: not found any more'])
  })

  test('a plugin: loaded; `strict` goes only where it brings a server', () => {
    expect(of({ plugins: ['manual@market'] })).toMatchObject({ plugins: ['manual@market'], strict: true })
    expect(of({ plugins: ['tracker@market'] })).toMatchObject({ plugins: ['tracker@market'], strict: false })
  })

  test('`*`: every one that is switched on, and a skill the repository has too simply stays the repository’s', () => {
    expect(of({ skills: [EVERY] })).toMatchObject({ copies: [{ name: 'looks' }], plugins: ['manual@market'], strict: true, left: [] })
    expect(of({ servers: [EVERY] })).toMatchObject({ yours: true, strict: false, connectors: true, plugins: ['tracker@market'], hosts: { github: 'GitHub' } })
    expect(of({ plugins: [EVERY] })).toMatchObject({ plugins: ['manual@market', 'tracker@market'], strict: false })
    // Without a server of their own no file is named: the engine refuses to start with one that is not there.
    expect(of({ servers: [EVERY] }, { ...GEAR, items: [] })).toMatchObject({ yours: false, strict: false })
  })

  test('what is not there any more is left out, and so is what could not be looked up: whose it is decides what its tools need', () => {
    const none: Gear = { at: 1, items: [], missing: [] }

    expect(leftOf({ skills: ['gone', 'manual:gone'], servers: ['gone', 'plugin:x:y'], plugins: ['x@y'] }, none)).toEqual([
      'orders starts without skill gone: not found any more',
      'orders starts without skill manual:gone: not found any more',
      'orders starts without plugin x@y: not found any more',
      'orders starts without MCP server gone: not found any more',
      'orders starts without MCP server plugin:x:y: not found any more',
    ])
    expect(leftOf({ skills: ['manual:gone'], servers: ['gone', 'plugin:x:y'], plugins: ['x@y'] }, { ...none, unread: ['plugin', 'yours'] }).every(line => line.endsWith(': could not be looked up'))).toBe(true)
    // Every one: it stays assigned, but this start brings none of them, and that is said.
    expect(leftOf({ servers: ['*'], plugins: ['*'] }, { ...none, unread: ['plugin', 'yours'] })).toEqual(['orders starts without your plugins: could not be looked up', 'orders starts without your MCP servers: could not be looked up'])
    expect(of({ servers: ['*'], plugins: ['*'] }, { ...none, unread: ['plugin', 'yours'] }).rights).toMatchObject({ servers: ['*'], plugins: ['*'] })
    expect(leftOf({ servers: ['*'], plugins: ['*'] }, none)).toEqual([])
    // Nothing is let in by these two: a skill that may be the engine's own, and a connector the session has not asked for yet.
    expect(of({ skills: ['review'], servers: ['claude.ai GitHub'] }, { ...none, unread: ['session'] })).toMatchObject({ left: [], connectors: true, hosts: { claude_ai_GitHub: 'GitHub' } })
  })
})

test('GitHub’s and Azure DevOps’ own servers are told by their address or their program, and no other is', () => {
  const host = (definition: unknown): string | undefined => hostOfServer(definition)

  expect(host({ type: 'http', url: 'https://api.githubcopilot.com/mcp/' })).toBe('GitHub')
  expect(host({ url: 'https://mcp.dev.azure.com/acme' })).toBe('Azure DevOps')
  expect(host({ url: 'https://dev.azure.com/acme' })).toBe('Azure DevOps')
  expect(host({ command: 'docker', args: ['run', '-i', '--rm', 'ghcr.io/github/github-mcp-server:v1'] })).toBe('GitHub')
  expect(host({ command: 'C:\\tools\\github-mcp-server.exe', args: ['stdio'] })).toBe('GitHub')
  for (const image of ['ghcr.io/github/github-mcp-server:v1@sha256:9f2ac1', 'ghcr.io/github/github-mcp-server@sha256:9f2ac1', 'GHCR.io/GitHub/GitHub-MCP-Server:latest', 'localhost:5000/github-mcp-server']) expect([image, host({ command: 'docker', args: ['run', image] })]).toEqual([image, 'GitHub'])
  expect(host({ command: 'npx', args: ['-y', '@modelcontextprotocol/server-github@2025.1.1'] })).toBe('GitHub')
  expect(host({ command: 'cmd', args: ['/c', 'npx -y @azure-devops/mcp@latest acme'] })).toBe('Azure DevOps')
  expect(host({ command: 'npx', args: ['mcp-remote', 'https://api.githubcopilot.com/mcp/'] })).toBe('GitHub')
  // A program that is only fetched from there is another's.
  expect(host({ command: 'uvx', args: ['--from', 'git+https://github.com/acme/tracker', 'tracker'] })).toBeUndefined()
  expect(host({ url: 'https://githubcopilot.com.evil.dev/mcp' })).toBeUndefined()
  for (const other of [undefined, null, 'x', [], {}, { url: 7 }, { command: 'node', args: 'github-mcp-server' }, { url: 'https://mcp.linear.app/sse' }]) expect(host(other)).toBeUndefined()
})
