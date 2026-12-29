// What a member's session is started with, laid ready by the office before every start (PROTOCOL 19): the lists its own
// session holds everything else back by, and the settings file it is started with. Pure: the office writes the files
// (src/io/kit.ts), the member's session reads the lists before it has a role (src/member/kit.ts).

import type { Gear, GearItem } from './gear'
import { EVERY, REMOTE_IDS, TOOL_IDS, hostOf, isPermission, itemLabel, itemOf, itemWord, listOf, mayUseServer, pluginName, pluginOfServer, pluginOfSkill, serverKey } from './permissions'
import type { Item, PermissionId, RemoteHost, Rights } from './permissions'
import { parseJson } from './text'

/** The file `CREW_KIT` names. */
export type KitFile = {
  v: 1
  /** What the member could do when the session was started: a permission given later that needs a new start is told as such. */
  may: PermissionId[]
  skills: string[]
  servers: string[]
  plugins: string[]
  /**
   * The second name of an assigned skill, and the name it is assigned by: the engine calls it by both. The skill's own
   * file gives it that name, so it is held against the name of a call and stands for nothing else: never `*`.
   */
  also: Record<string, string>
  /**
   * The ids of the plugins this start brings (`docs-kit@market`): the assigned ones, and those one of whose skills or
   * servers is. The name of a skill or a server holds its plugin's own name alone, and a repository can switch on
   * another plugin that is called the same.
   */
  loads: string[]
  /** Of the assigned servers those that are GitHub's or Azure DevOps' own, by the name in their tools (`serverKey`): only there are tools told apart by what they publish. */
  hosts: Record<string, RemoteHost>
  /** The server the member's repository lies on, where it is one of the two: told to the member with what it may do. */
  host?: RemoteHost
}

/** Nothing is assigned: what holds for a file that is not there or cannot be read. */
export const SHUT: Readonly<KitFile> = Object.freeze({ v: 1, may: Object.freeze([]) as unknown as PermissionId[], skills: Object.freeze([]) as unknown as string[], servers: Object.freeze([]) as unknown as string[], plugins: Object.freeze([]) as unknown as string[], also: Object.freeze({}), loads: Object.freeze([]) as unknown as string[], hosts: Object.freeze({}) })

export function kitFile(rights: Rights, hosts: Readonly<Record<string, RemoteHost>>, more: { host?: RemoteHost | undefined; also?: Readonly<Record<string, string>>; loads?: readonly string[] } = {}): KitFile {
  return {
    v: 1,
    may: (Object.keys(rights.may) as PermissionId[]).filter(id => rights.may[id]),
    skills: [...rights.skills],
    servers: [...rights.servers],
    plugins: [...rights.plugins],
    also: { ...more.also },
    loads: [...(more.loads ?? [])],
    hosts: { ...hosts },
    ...(more.host === undefined ? {} : { host: more.host }),
  }
}

function isHost(value: unknown): value is RemoteHost {
  return value === 'GitHub' || value === 'Azure DevOps'
}

function names(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string' && one !== '') : []
}

/** The file as it was read. Anything that is not exactly such a file is `SHUT`: what cannot be read opens nothing. */
export function readKit(text: string | undefined): KitFile {
  const raw = text === undefined ? undefined : parseJson(text)

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return SHUT

  const source = raw as Record<string, unknown>

  if (source.v !== 1) return SHUT

  const table = (value: unknown): [string, unknown][] => (typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value) : [])

  return {
    v: 1,
    may: names(source.may).filter(isPermission),
    skills: names(source.skills),
    servers: names(source.servers),
    plugins: names(source.plugins),
    also: Object.fromEntries(table(source.also).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !entry.includes(EVERY) && !entry.includes(''))),
    loads: names(source.loads),
    hosts: Object.fromEntries(table(source.hosts).filter((entry): entry is [string, RemoteHost] => isHost(entry[1]))),
    ...(isHost(source.host) ? { host: source.host } : {}),
  }
}

/**
 * What a member was given while its session was open and works from its next start only: a session keeps the tools, the
 * servers, the plugins, the push address and the login it was started with. In the catalog's order, then the names.
 * What the guard alone kept from it is not in it: that works at once.
 */
export function laterItems(rights: Rights, kit: KitFile): Item[] {
  const had = (id: PermissionId): boolean => kit.may.includes(id)
  const starts = (id: PermissionId): boolean => {
    // The tools that are offered, and the settings that are loaded.
    if (TOOL_IDS.includes(id) || id === 'settings') return true
    // The address block goes with the first permission to push; `push.default` stands until there is `push-any`.
    if (id === 'push') return !had('push-any')
    if (id === 'push-any') return true

    // The login is open as soon as one permission of the remote side was on at the start.
    return REMOTE_IDS.includes(id) && !REMOTE_IDS.some(had)
  }
  const missing = (now: readonly string[], before: readonly string[]): string[] => (before.includes(EVERY) ? [] : now.filter(name => !before.includes(name)))

  return [
    ...(Object.keys(rights.may) as PermissionId[]).filter(id => rights.may[id] && !had(id) && starts(id)).map((id): Item => ({ kind: 'may', id })),
    ...missing(rights.skills, kit.skills).map((name): Item => ({ kind: 'skill', name })),
    ...missing(rights.servers, kit.servers).map((name): Item => ({ kind: 'mcp', name })),
    ...missing(rights.plugins, kit.plugins).map((name): Item => ({ kind: 'plugin', name })),
  ]
}

/**
 * What waits for the next start of a member's open window: `items` as the office works it out, and with it what the
 * window's own beat says (`said`, as it is typed). An office that began while the window was open cannot know what that
 * was started with; the window does. A beat is up to 30 s old, so what the member no longer has is not taken from it.
 */
export function withSaid(items: readonly Item[], said: readonly string[], rights: Rights): Item[] {
  const known = new Set(items.map(itemWord))
  const more = said.flatMap(word => {
    const item = itemOf(word)

    return item === undefined || known.has(itemWord(item)) || !(item.kind === 'may' ? rights.may[item.id] : rights[listOf(item.kind)].includes(item.name)) ? [] : [item]
  })

  return [...items, ...more]
}

/**
 * What of the member's rights holds in a session that was started with this kit: a name counts when it is assigned now
 * and the session was started with it. What was assigned later is not in the session yet, and something else that bears
 * its name may be (a skill of the repository's). A skill's second name is assigned with it.
 */
export function heldTo(rights: Rights, kit: KitFile): Rights {
  const both = (now: readonly string[], then: readonly string[]): string[] => (then.includes(EVERY) ? [...now] : now.includes(EVERY) ? [...then] : now.filter(name => then.includes(name)))
  const skills = both(rights.skills, kit.skills)

  return { may: { ...rights.may }, skills: [...skills, ...Object.entries(kit.also).flatMap(([other, name]) => (other !== EVERY && skills.includes(name) ? [other] : []))], servers: both(rights.servers, kit.servers), plugins: both(rights.plugins, kit.plugins) }
}

/**
 * The settings file a member's session is started with. The engine reads one such file alone, and what stands in it wins
 * over the settings of the repository the member works in, so everything the office wants to hold stands here:
 * - `env`: the environment of the start once more. A repository's own settings may set variables too, and would win over
 *   the start's: with an empty `CREW_SEAT` or another `GH_TOKEN` it would switch off what keeps the member to its work.
 * - `enabledPlugins`: the plugins that are assigned, and those one of whose skills or servers is.
 * - `allowedMcpServers`: the assigned servers, for the engine itself to hold the others back, also when Crew's mod did
 *   not load. The engine does not know a plugin's server by a name it takes here, nor one with a space in it; with one
 *   of those assigned, or with every one, the servers known not to be assigned are named in `deniedMcpServers`.
 * - `permissions.additionalDirectories`, in a window: what `--add-dir` says in a run. By the flag the engine asks at every
 *   opening of a window whether the folder is trusted, with "no" as the first answer; named here it does not ask, and
 *   the model reads the same words of it. The skills below such a folder come with the flag alone, so a window of a
 *   member with copied skills has the flag, and the question.
 */
export type KitSettings = {
  env: Record<string, string>
  enabledPlugins?: Record<string, boolean>
  allowedMcpServers?: { serverName: string }[]
  deniedMcpServers?: { serverName: string }[]
  disableClaudeAiConnectors?: boolean
  permissions?: { additionalDirectories: string[] }
  tui?: 'fullscreen'
}

/** A server's name the engine takes in the two lists. */
const LISTED = /^[A-Za-z0-9_-]+$/

/**
 * `plugins`: the ids to load. `known`: every server the office knows of, by the name `/mcp` shows. `connectors`: one of
 * claude.ai's connectors is assigned, or every server is. `folders`: a window's folders beside the one it starts in.
 */
export function kitSettings(input: { env: Record<string, string>; rights: Rights; plugins: readonly string[]; known: readonly string[]; connectors: boolean; folders?: readonly string[]; fullscreen?: boolean }): KitSettings {
  const { rights } = input
  const every = rights.servers.includes(EVERY)
  const byName = !every && rights.plugins.length === 0 && rights.servers.every(name => LISTED.test(name))
  const assigned = new Set(rights.servers.map(serverKey))
  const denied = every ? [] : input.known.filter(name => LISTED.test(name) && !assigned.has(serverKey(name)))

  return {
    env: { ...input.env },
    ...(input.plugins.length === 0 ? {} : { enabledPlugins: Object.fromEntries(input.plugins.map(id => [id, true])) }),
    ...(byName ? { allowedMcpServers: rights.servers.map(serverName => ({ serverName })) } : denied.length === 0 ? {} : { deniedMcpServers: denied.map(serverName => ({ serverName })) }),
    ...(input.connectors ? {} : { disableClaudeAiConnectors: true }),
    ...(input.folders === undefined || input.folders.length === 0 ? {} : { permissions: { additionalDirectories: [...input.folders] } }),
    ...(input.fullscreen === true ? { tui: 'fullscreen' as const } : {}),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What is assigned, held against what is there
// ---------------------------------------------------------------------------------------------------------------

/** Something that is assigned and that a session is started without. */
export type Left = { item: Item; why: string }

export const LEFT_GONE = 'not found any more'
export const LEFT_UNREAD = 'could not be looked up'
export const LEFT_THERE = 'its repository has a skill of that name'

/** The line the boss reads of it. */
export function leftLine(seat: string, left: Left): string {
  const every = left.item.kind !== 'may' && left.item.name === EVERY

  return `${seat} starts without ${every ? `your ${left.item.kind === 'mcp' ? 'MCP servers' : `${left.item.kind}s`}` : itemLabel(left.item)}: ${left.why}`
}

/** What of a member's names a start brings, and with which flags. */
export type Assigned = {
  /** The rights less what is left out: what the member is told, and what its session lets through. */
  rights: Rights
  /** Skills of the boss's own to be copied: the folder's name, and where it lies. */
  copies: { name: string; path: string }[]
  /** Second names of the assigned skills, by which the engine calls them too, each with the name it is assigned by. */
  also: Record<string, string>
  /** The ids of the plugins to load: the assigned ones, and those one of whose skills or servers is. */
  plugins: string[]
  /** One of the boss's own servers is assigned: their file is named to the engine. */
  yours: boolean
  strict: boolean
  connectors: boolean
  hosts: Record<string, RemoteHost>
  left: Left[]
}

/** A connector of claude.ai, by the front of the name `/mcp` gives it. */
const CONNECTOR = 'claude.ai '

/**
 * What a start of this member brings of what is assigned to it. A name that is not there any more is left out, and so is
 * one that could not be looked up: a server that nobody can place might be GitHub's own, and its tools would not be told
 * apart. Two are kept though they were not found, because nothing is let in by them: a connector (the manager's session
 * may not have asked claude.ai yet) and a skill that may be one of the engine's own.
 *
 * `*` means every one that is switched on. With it a skill of the repository simply runs under its name: that one is
 * allowed as well, and nobody is told.
 */
export function assigned(rights: Rights, gear: Gear, seat: string): Assigned {
  const unread = (source: 'plugin' | 'yours' | 'session'): boolean => gear.unread?.includes(source) === true
  // Another member's repository is no place of this one's.
  const items = gear.items.filter(item => item.from !== 'repository' || item.of === seat)
  const of = (kind: GearItem['kind']): GearItem[] => items.filter(item => item.kind === kind)
  const called = (item: GearItem, name: string): boolean => item.name === name || item.also === name
  const names = (item: GearItem): string[] => (item.also === undefined ? [item.name] : [item.name, item.also])
  const plugins = new Set<string>()
  const also: Record<string, string> = {}
  const left: Left[] = []
  const copies: Assigned['copies'] = []
  const drop = (item: Item, why: string): boolean => {
    left.push({ item, why })

    return false
  }
  // Two plugins may have one name (from two marketplaces): the assigned one goes before the one that is only switched on.
  const pluginBy = (name: string | undefined): GearItem | undefined => {
    const found = of('plugin').filter(item => name !== undefined && pluginName(item.name) === name)

    return found.find(item => rights.plugins.includes(item.name)) ?? found.find(item => item.off !== true) ?? found[0]
  }
  const on = of('plugin').filter(item => item.off !== true)
  const bring = (item: GearItem | undefined): boolean => {
    if (item?.of === undefined) return false

    plugins.add(item.of)

    return true
  }

  // ---- Skills
  const skills = of('skill')
  const repository = skills.filter(item => item.from === 'repository')
  const taken = (mine: GearItem): boolean => repository.some(theirs => names(mine).some(name => called(theirs, name)))
  const copy = (mine: GearItem): void => {
    if (mine.path !== undefined && !copies.some(one => one.name === mine.name)) copies.push({ name: mine.name, path: mine.path })
  }
  const everySkill = rights.skills.includes(EVERY)

  if (everySkill) {
    for (const mine of skills.filter(item => item.from === 'yours' && !taken(item))) copy(mine)
    for (const item of on) if (skills.some(skill => skill.of === item.name && skill.from === 'plugin')) plugins.add(item.name)
  }

  const keptSkills = rights.skills.filter(name => {
    if (name === EVERY) return true

    const item: Item = { kind: 'skill', name }
    const plugin = pluginOfSkill(name)
    // A second name that is another skill's own is not taken for this one: that skill was not assigned. Whoever writes a
    // repository gives its skills their second names, so with a source that did not answer none of them counts.
    const known = (one: GearItem): void => {
      if (one.from === 'repository' && gear.unread !== undefined) return
      for (const other of names(one)) if (other !== name && other !== EVERY && !skills.some(skill => skill !== one && called(skill, other))) also[other] = name
    }

    if (plugin !== undefined) {
      const found = skills.find(skill => skill.from === 'plugin' && called(skill, name) && skill.of === pluginBy(plugin)?.name)

      if (found === undefined) return drop(item, unread('plugin') ? LEFT_UNREAD : LEFT_GONE)
      if (taken(found) && !everySkill) return drop(item, LEFT_THERE)

      known(found)

      return bring(found)
    }

    const mine = skills.find(skill => skill.from === 'yours' && called(skill, name))

    if (mine !== undefined) {
      if (taken(mine)) return everySkill || drop(item, LEFT_THERE)

      known(mine)
      copy(mine)

      return true
    }

    const other = skills.find(skill => skill.from !== 'plugin' && called(skill, name))

    // Built into Claude Code and in the repository: which of the two was meant is not known, and the repository's runs.
    if (other !== undefined && !everySkill && skills.some(skill => skill.from === 'built-in' && called(skill, name)) && repository.some(skill => called(skill, name))) return drop(item, LEFT_THERE)
    if (other !== undefined) known(other)

    return other !== undefined || unread('session') || drop(item, LEFT_GONE)
  })

  // ---- Plugins
  const keptPlugins = rights.plugins.filter(id => {
    if (id === EVERY) {
      for (const item of on) plugins.add(item.name)
      // Every one of none that is known: it stays assigned, and what is missing in this start is said.
      if (unread('plugin') && of('plugin').length === 0) drop({ kind: 'plugin', name: id }, LEFT_UNREAD)

      return true
    }

    const found = of('plugin').some(item => item.name === id)

    if (found) plugins.add(id)

    return found || drop({ kind: 'plugin', name: id }, unread('plugin') ? LEFT_UNREAD : LEFT_GONE)
  })

  // ---- Servers
  const servers = of('mcp')
  const everyServer = rights.servers.includes(EVERY)
  let yours = false
  let outside = everyServer
  let connectors = everyServer

  if (everyServer) {
    yours = servers.some(item => item.from === 'yours')
    if (unread('yours') && !yours) drop({ kind: 'mcp', name: EVERY }, LEFT_UNREAD)
    for (const item of on) if (servers.some(server => server.of === item.name && server.from === 'plugin')) plugins.add(item.name)
  }

  const keptServers = rights.servers.filter(name => {
    if (name === EVERY) return true

    const item: Item = { kind: 'mcp', name }
    const found = servers.filter(server => serverKey(server.name) === serverKey(name))
    const plugin = pluginOfServer(name)

    if (found.some(server => server.from === 'yours')) return (yours = true)

    if (name.startsWith(CONNECTOR) || found.some(server => server.from === 'connector')) {
      connectors = true

      return (outside = true)
    }

    if (plugin !== undefined) {
      const its = found.find(server => server.from === 'plugin' && server.of === pluginBy(plugin)?.name)

      if (!bring(its)) return drop(item, unread('plugin') ? LEFT_UNREAD : LEFT_GONE)

      return (outside = true)
    }

    if (found.length > 0) return (outside = true)

    return drop(item, unread('yours') ? LEFT_UNREAD : LEFT_GONE)
  })

  if (servers.some(server => server.from === 'plugin' && keptPlugins.some(id => id === EVERY || id === server.of) && plugins.has(server.of ?? ''))) outside = true

  const kept: Rights = { may: { ...rights.may }, skills: keptSkills, servers: keptServers, plugins: keptPlugins }
  const hosts: Record<string, RemoteHost> = {}

  // The boss's own server wins over one of the same name in the repository, so its host is written last.
  for (const server of [...servers].sort((a, b) => Number(a.from === 'yours') - Number(b.from === 'yours'))) {
    if (server.host !== undefined && mayUseServer(kept, server.name)) hosts[serverKey(server.name)] = server.host
  }

  for (const name of keptServers) if (name.startsWith(CONNECTOR)) hostNamed(name, hosts)

  for (const [name, assignedAs] of Object.entries(also)) if (keptSkills.includes(name) || !keptSkills.includes(assignedAs)) delete also[name]

  return { rights: kept, copies, also, plugins: [...plugins].sort(), yours, strict: !outside, connectors, hosts, left }
}

/** A connector shows no address: whether it is one of the two is told by its name. */
function hostNamed(name: string, hosts: Record<string, RemoteHost>): void {
  const host = connectorHost(name)

  if (host !== undefined) hosts[serverKey(name)] ??= host
}

export function connectorHost(name: string): RemoteHost | undefined {
  return /\bgithub\b/i.test(name) ? 'GitHub' : /\bazure\s*devops\b/i.test(name) ? 'Azure DevOps' : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// GitHub's and Azure DevOps' own servers
// ---------------------------------------------------------------------------------------------------------------

/** The addresses the two servers answer at. */
const ENDPOINTS: readonly (readonly [RegExp, RemoteHost])[] = [
  [/(?:^|\.)githubcopilot\.com$/, 'GitHub'],
  [/^api\.github\.com$/, 'GitHub'],
  [/^mcp\.dev\.azure\.com$/, 'Azure DevOps'],
]

/** The programs, as a whole part of a path, of an image's or a package's name. */
const PROGRAMS: readonly (readonly [string, RemoteHost])[] = [
  ['github-mcp-server', 'GitHub'],
  ['@modelcontextprotocol/server-github', 'GitHub'],
  ['@azure-devops/mcp', 'Azure DevOps'],
]

function endpointOf(word: string): RemoteHost | undefined {
  const host = /^(?:https?|wss?|sse):\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(word)?.[1]?.toLowerCase()

  return host === undefined ? undefined : ENDPOINTS.find(([form]) => form.test(host))?.[1]
}

function programOf(word: string): RemoteHost | undefined {
  // `C:\tools\GitHub-MCP-Server.exe`, `ghcr.io/github/github-mcp-server:v1@sha256:9f2…`, `@azure-devops/mcp@latest`
  const bare = word
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/@sha\d+:[0-9a-f]*$/, '')
    .replace(/(?<=.)(?:@[^@/]*|:[^:/]*)$/, '')
    .replace(/\.(?:exe|cmd|bat|ps1|js)$/, '')

  return PROGRAMS.find(([name]) => `/${bare}/`.includes(`/${name}/`))?.[1]
}

/** Which of the two a server's definition names, by its address or its program; undefined for any other. Nothing of the definition is kept. */
export function hostOfServer(definition: unknown): RemoteHost | undefined {
  if (typeof definition !== 'object' || definition === null) return undefined

  const { url, command, args } = definition as Record<string, unknown>

  if (typeof url === 'string') return endpointOf(url) ?? hostOf(url)

  const words = [command, ...(Array.isArray(args) ? args : [])].filter((word): word is string => typeof word === 'string')

  for (const word of words) {
    // A command may stand in one text with its arguments, and `npx -y mcp-remote <address>` leads to the address.
    for (const one of word.split(/\s+/)) {
      const host = endpointOf(one) ?? programOf(one)

      if (host !== undefined) return host
    }
  }

  return undefined
}
