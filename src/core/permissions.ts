// What a member may do (PROTOCOL 19): the catalog of permissions, the skills, MCP servers and plugins that are assigned
// to it by name, and the words both are typed and shown with. Pure: plain data in, plain data out. Which command needs
// which permission is src/core/remote.ts; what refuses a call is src/core/guard.ts.

import { oneLine } from './text'

// ---------------------------------------------------------------------------------------------------------------
// The catalog
// ---------------------------------------------------------------------------------------------------------------

export type PermissionId = 'edit' | 'run' | 'push' | 'push-any' | 'read-remote' | 'pr' | 'merge' | 'issues' | 'pipelines' | 'publish' | 'admin' | 'web' | 'agents' | 'settings'

export type Permission = {
  id: PermissionId
  /** What stands behind "may": `open, change and comment on pull requests`. */
  label: string
  /** What stands behind "You may not", where a member is refused it. */
  not: string
  /** What a member has until the boss says otherwise: one that works in a repository, one that does not. */
  start: { service: boolean; custom: boolean }
  /** What it is of no use without: given with it, and it goes when one of them is taken away. */
  needs: readonly PermissionId[]
  /** What it holds in itself: given with it. */
  holds: readonly PermissionId[]
  /** The engine's tools that are offered only with it; the first ones are those a member is given. */
  tools: readonly string[]
}

function entry(id: PermissionId, label: string, start: boolean | { service: boolean; custom: boolean }, more: Partial<Pick<Permission, 'not' | 'needs' | 'holds' | 'tools'>> = {}): Permission {
  return Object.freeze({ id, label, not: more.not ?? label.replace(/ and /g, ' or '), start: typeof start === 'boolean' ? { service: start, custom: start } : start, needs: more.needs ?? [], holds: more.holds ?? [], tools: more.tools ?? [] })
}

/** Every permission there is, in the order it is listed in. An id is written into crew.json: add, never rename or remove. */
export const CATALOG: readonly Permission[] = Object.freeze([
  entry('edit', 'change files in its own copy', true, { not: 'change files', tools: ['Edit', 'Write', 'NotebookEdit'] }),
  entry('run', 'run commands and programs', true, { tools: ['Bash', 'PowerShell', 'Monitor'] }),
  entry('push', 'push its own branches, never with force', false, { not: 'push' }),
  entry('push-any', 'push to any branch, with force, delete branches, push tags', false, { not: 'push to another branch, with force or tags, or delete branches', holds: ['push'] }),
  entry('read-remote', 'read pull requests, issues, work items and pipelines', false),
  entry('pr', 'open, change and comment on pull requests', false, { needs: ['push', 'read-remote'] }),
  entry('merge', 'approve and merge pull requests', false, { needs: ['read-remote'] }),
  entry('issues', 'create, change and close issues and work items', false, { needs: ['read-remote'] }),
  entry('pipelines', 'start, stop and repeat pipelines', false, { needs: ['read-remote'] }),
  entry('publish', 'publish releases and packages', false),
  entry('admin', 'change repository settings, secrets and policies, and run what Crew does not know', false, { needs: ['read-remote'] }),
  entry('web', "search the web and read pages with Claude's own tools", { service: false, custom: true }, { tools: ['WebSearch', 'WebFetch'] }),
  entry('agents', 'start helper agents', { service: false, custom: true }, { tools: ['Agent', 'Workflow', 'Task'] }),
  entry('settings', 'load your personal Claude Code settings', false),
])

export const PERMISSION_IDS: readonly PermissionId[] = Object.freeze(CATALOG.map(one => one.id))

/** The permissions of the remote side: with one of them on, the member's programs can reach the boss's login. */
export const REMOTE_IDS: readonly PermissionId[] = Object.freeze<PermissionId[]>(['push', 'push-any', 'read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin'])

/** The permissions that are a choice of the engine's tools. */
export const TOOL_IDS: readonly PermissionId[] = Object.freeze(CATALOG.filter(one => one.tools.length > 0).map(one => one.id))

export function permissionOf(id: PermissionId): Permission {
  const found = CATALOG.find(one => one.id === id)

  if (found === undefined) throw new Error(`no permission ${id}`)

  return found
}

export function isPermission(word: string): word is PermissionId {
  return (PERMISSION_IDS as readonly string[]).includes(word)
}

/** What a refusal was for: a permission, a name that is not assigned, or Claude Code's own check (`claude`). */
export type Need = PermissionId | `skill:${string}` | `mcp:${string}` | `plugin:${string}` | 'claude'

/** How a need reads behind "may": a permission by its label, a name as `skill house-style`, `MCP server github`. */
export function needLabel(need: string): string {
  if (isPermission(need)) return permissionOf(need).label
  if (need === 'claude') return "Claude Code's own check"

  const item = itemOf(need)

  return item === undefined || item.kind === 'may' ? need : `${KIND_WORDS[item.kind]} ${item.name}`
}

// ---------------------------------------------------------------------------------------------------------------
// What one member has
// ---------------------------------------------------------------------------------------------------------------

/** The name that stands for every one the boss has. */
export const EVERY = '*'

/** What a member may do: every permission with a yes or a no, and what is assigned to it by name (`*` = every one). */
export type Rights = {
  may: Record<PermissionId, boolean>
  /** Skills as the engine names them: `house-style`, `docs-kit:glossary`. */
  skills: string[]
  /** MCP servers as `/mcp` lists them: `github`, `plugin:forge:github`, `claude.ai Gmail`. */
  servers: string[]
  /** Plugins as `claude plugin list` names them: `docs-kit@market`. */
  plugins: string[]
}

/** Whose start a member has: one with a repository, one without, or a submanager. */
export type StartKind = 'service' | 'custom' | 'sub'

/**
 * What a submanager does not have of a custom member's start. Mail alone wakes it, and it reads the code of a whole
 * module: with a shell, the web and helper agents it could do more in such a turn than the manager itself.
 */
const NOT_SUB: readonly PermissionId[] = ['run', 'web', 'agents']

/** What a member of a kind has at the start. A fresh value each time. */
export function startMay(kind: StartKind): Record<PermissionId, boolean> {
  return Object.fromEntries(CATALOG.map(one => [one.id, kind === 'sub' ? one.start.custom && !NOT_SUB.includes(one.id) : one.start[kind]])) as Record<PermissionId, boolean>
}

export function startRights(kind: StartKind): Rights {
  return { may: startMay(kind), skills: [], servers: [], plugins: [] }
}

/** The member may do something on the remote side, so the boss's login is open to its programs. */
export function reachesRemote(rights: Pick<Rights, 'may'>): boolean {
  return REMOTE_IDS.some(id => rights.may[id])
}

// ---------------------------------------------------------------------------------------------------------------
// Names of skills, servers and plugins
// ---------------------------------------------------------------------------------------------------------------

/** The plugin's own name: `docs-kit` of `docs-kit@market`. */
export function pluginName(id: string): string {
  const at = id.lastIndexOf('@')

  return at > 0 ? id.slice(0, at) : id
}

/** A server's name as it stands in the names of its tools: every character but letters, digits, `_` and `-` is a `_`. */
export function serverKey(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_')
}

/** The plugin a server or a skill comes with (`plugin:forge:github`, `docs-kit:glossary`), by its own name; undefined for one that comes with none. */
export function pluginOfServer(name: string): string | undefined {
  return /^plugin:([^:]+):/.exec(name)?.[1]
}

export function pluginOfSkill(name: string): string | undefined {
  return /^([^:]+):./.exec(name)?.[1]
}

function holdsPlugin(rights: Pick<Rights, 'plugins'>, plugin: string | undefined): boolean {
  return plugin !== undefined && rights.plugins.some(id => id === EVERY || pluginName(id) === plugin)
}

/** The skill `name` (as the `Skill` tool is given it, a leading `/` too) is assigned: by its own name, with its plugin, or with every one. */
export function mayUseSkill(rights: Pick<Rights, 'skills' | 'plugins'>, name: string): boolean {
  const bare = name.trim().replace(/^\//, '')

  return rights.skills.some(one => one === EVERY || one === bare) || holdsPlugin(rights, pluginOfSkill(bare))
}

/** The server `name` (as `/mcp` lists it) is assigned. */
export function mayUseServer(rights: Pick<Rights, 'servers' | 'plugins'>, name: string): boolean {
  const at = serverKey(name)

  return rights.servers.some(one => one === EVERY || serverKey(one) === at) || holdsPlugin(rights, pluginOfServer(name))
}

/**
 * The assigned server a tool belongs to (`mcp__github__create_issue`), told by the front of its name: a server's name may
 * hold `__` itself, so the tool's name alone does not say where it ends. `''`: every server is assigned. Undefined: the
 * tool is no server's, or its server is not assigned.
 */
export function serverOfTool(rights: Pick<Rights, 'servers' | 'plugins'>, tool: string): string | undefined {
  if (!tool.startsWith('mcp__')) return undefined

  const rest = tool.slice('mcp__'.length)
  const named = rights.servers.filter(one => one !== EVERY && rest.startsWith(`${serverKey(one)}__`)).sort((a, b) => b.length - a.length)[0]

  if (named !== undefined) return named
  if (rights.servers.includes(EVERY)) return ''

  const plugin = rights.plugins.find(id => id !== EVERY && rest.startsWith(`${serverKey(`plugin:${pluginName(id)}:`)}`))

  return plugin !== undefined ? `plugin:${pluginName(plugin)}` : rights.plugins.includes(EVERY) && rest.startsWith('plugin_') ? '' : undefined
}

/** The server's part of a tool's name as far as it can be told without a list: `github` of `mcp__github__create_issue`. */
export function serverInTool(tool: string): string | undefined {
  return /^mcp__(.+?)__[^_]/.exec(tool)?.[1]
}

/** The tool's own name behind its server's: `create_issue` of `mcp__github__create_issue`. */
export function toolInTool(tool: string): string {
  const at = tool.lastIndexOf('__')

  return at < 0 ? tool : tool.slice(at + 2)
}

// ---------------------------------------------------------------------------------------------------------------
// What is typed: `pr`, `skill:house-style`, `mcp:github`, `plugin:docs-kit`
// ---------------------------------------------------------------------------------------------------------------

export type ItemKind = 'may' | 'skill' | 'mcp' | 'plugin'
export type Item = { kind: 'may'; id: PermissionId } | { kind: 'skill' | 'mcp' | 'plugin'; name: string }

const KIND_WORDS: Readonly<Record<'skill' | 'mcp' | 'plugin', string>> = { skill: 'skill', mcp: 'MCP server', plugin: 'plugin' }

/** The words that are understood for an id, besides the id itself. */
const ALSO: ReadonlyMap<string, PermissionId> = new Map([
  ...(['prs', 'pull-request', 'pull-requests', 'pullrequest', 'pullrequests'] as const).map((word): [string, PermissionId] => [word, 'pr']),
  ...(['issue', 'work-item', 'work-items', 'workitem', 'workitems', 'boards'] as const).map((word): [string, PermissionId] => [word, 'issues']),
  ...(['pipeline', 'ci', 'actions', 'workflows'] as const).map((word): [string, PermissionId] => [word, 'pipelines']),
  ...(['release', 'releases', 'packages'] as const).map((word): [string, PermissionId] => [word, 'publish']),
  ...(['agent', 'subagent', 'subagents'] as const).map((word): [string, PermissionId] => [word, 'agents']),
  ...(['read', 'remote', 'read-pr', 'read-prs', 'read-issues'] as const).map((word): [string, PermissionId] => [word, 'read-remote']),
  ['user', 'settings'],
  ['force-push', 'push-any'],
  ['shell', 'run'],
  ['write', 'edit'],
])

/** One item as typed; undefined when it is none. The name behind `skill:`, `mcp:` and `plugin:` is taken as it stands. */
export function itemOf(word: string): Item | undefined {
  const named = /^(skill|skills|mcp|server|plugin|plugins):(.+)$/is.exec(word.trim())

  if (named !== null) {
    const kind = (named[1] ?? '').toLowerCase()
    const name = oneLine((named[2] ?? '').trim())

    return name === '' ? undefined : { kind: kind.startsWith('skill') ? 'skill' : kind.startsWith('plugin') ? 'plugin' : 'mcp', name }
  }

  const id = word.trim().toLowerCase()

  if (isPermission(id)) return { kind: 'may', id }

  const also = ALSO.get(id)

  return also === undefined ? undefined : { kind: 'may', id: also }
}

/** An item as it is typed. */
export function itemWord(item: Item): string {
  return item.kind === 'may' ? item.id : `${item.kind}:${item.name}`
}

/** An item as it reads behind "may": the permission's label, `skill house-style`, `every MCP server`. */
export function itemLabel(item: Item): string {
  if (item.kind === 'may') return permissionOf(item.id).label

  return item.name === EVERY ? `every ${KIND_WORDS[item.kind]}` : `${KIND_WORDS[item.kind]} ${item.name}`
}

/** The words that stand for the whole catalog and every name. */
const EVERYTHING: ReadonlySet<string> = new Set(['everything', 'all', EVERY])

/** What stands behind a member's name: the items in the order typed, each once, and whether `everything` was among them. */
export type ItemsRead = { items: Item[]; everything: boolean }

/**
 * The words behind `/crew allow <who>` as items. Several stand in one word with commas between them (`push,pr`); a comma
 * inside a name cannot be typed. `error`: the first word that is none.
 */
export function readItems(words: readonly string[]): ItemsRead | { error: string } {
  const read: ItemsRead = { items: [], everything: false }

  for (const word of words.flatMap(one => one.split(',')).map(one => one.trim()).filter(one => one !== '')) {
    if (EVERYTHING.has(word.toLowerCase())) {
      read.everything = true
      continue
    }

    const item = itemOf(word)

    if (item === undefined) return { error: `no permission or item "${oneLine(word, 60)}" · /crew catalog` }
    if (!read.items.some(one => itemWord(one) === itemWord(item))) read.items.push(item)
  }

  return read
}

/** One part of `/crew allow` and `/crew deny`: whom it is about (names as typed, or `all`), and what. */
export type Grant = ItemsRead & { who: string[] }

/**
 * `orders pr / payments skill:house-style mcp:github / docs,catalog web`: several members in one line, a `/` that
 * stands alone between them, so that the boss is asked once. `usage` when a part names nobody or nothing.
 */
export function readGrants(words: readonly string[], usage: string): { grants: Grant[] } | { error: string } {
  const parts: string[][] = [[]]

  for (const word of words) {
    if (word === '/') parts.push([])
    else (parts[parts.length - 1] ?? []).push(word)
  }

  const grants: Grant[] = []

  for (const [names, ...rest] of parts) {
    const who = (names ?? '').split(',').map(name => name.trim()).filter(name => name !== '')
    const read = readItems(rest)

    if ('error' in read) return read
    if (who.length === 0 || (read.items.length === 0 && !read.everything)) return { error: usage }

    grants.push({ who, ...read })
  }

  return { grants }
}

// ---------------------------------------------------------------------------------------------------------------
// Giving and taking
// ---------------------------------------------------------------------------------------------------------------

/** What is given with a permission: itself, what it holds, what it is of no use without; each once, itself first. */
export function givenWith(id: PermissionId): PermissionId[] {
  const out: PermissionId[] = [id]

  for (const one of out) for (const more of [...permissionOf(one).holds, ...permissionOf(one).needs]) if (!out.includes(more)) out.push(more)

  return out
}

/** What goes when a permission is taken away: itself, every one that holds it, and every one that is of no use without it. */
export function takenWith(id: PermissionId): PermissionId[] {
  const out: PermissionId[] = [id]

  for (const one of out) for (const other of CATALOG) if ((other.holds.includes(one) || other.needs.includes(one)) && !out.includes(other.id)) out.push(other.id)

  return out
}

const LISTS: Readonly<Record<'skill' | 'mcp' | 'plugin', 'skills' | 'servers' | 'plugins'>> = { skill: 'skills', mcp: 'servers', plugin: 'plugins' }

/** The list of `Rights` an item of this kind stands in. */
export function listOf(kind: 'skill' | 'mcp' | 'plugin'): 'skills' | 'servers' | 'plugins' {
  return LISTS[kind]
}

/** The rights with these items given. `added`: what the member did not have before, in the catalog's order, then the names. */
export function allowed(rights: Rights, items: readonly Item[]): { rights: Rights; added: Item[] } {
  const next: Rights = { may: { ...rights.may }, skills: [...rights.skills], servers: [...rights.servers], plugins: [...rights.plugins] }
  const added: Item[] = []

  for (const item of items) {
    if (item.kind === 'may') {
      for (const id of givenWith(item.id)) {
        if (!next.may[id]) added.push({ kind: 'may', id })

        next.may[id] = true
      }
    } else {
      const list = LISTS[item.kind]

      if (next[list].includes(EVERY) || next[list].includes(item.name)) continue

      next[list] = item.name === EVERY ? [EVERY] : [...next[list], item.name].sort()
      added.push(item)
    }
  }

  return { rights: next, added: inOrder(added) }
}

/** An item that could not be taken away, because the member has it with something wider: `mcp:*`, `plugin:docs-kit`. */
export type Stuck = { item: Item; through: Item }

/** What a name is had with, when it does not stand in its own list. */
function throughOf(rights: Rights, item: Item): Item | undefined {
  if (item.kind === 'may') return undefined
  if (rights[LISTS[item.kind]].includes(EVERY)) return { kind: item.kind, name: EVERY }
  if (item.kind === 'plugin') return undefined

  const plugin = item.kind === 'skill' ? pluginOfSkill(item.name) : pluginOfServer(item.name)
  const id = plugin === undefined ? undefined : rights.plugins.find(one => one === EVERY || pluginName(one) === plugin)

  return id === undefined ? undefined : { kind: 'plugin', name: id }
}

/**
 * The rights with these items taken away. `removed`: what the member had before. `still`: what had been given along with
 * a permission that went (`push` with `pr`) and stays, so that the answer can say so. `stuck`: a name the member has with
 * something wider, which has to be named itself; it is out of its own list all the same (the rights may differ with
 * nothing in `removed`).
 */
export function denied(rights: Rights, items: readonly Item[]): { rights: Rights; removed: Item[]; still: PermissionId[]; stuck: Stuck[] } {
  const next: Rights = { may: { ...rights.may }, skills: [...rights.skills], servers: [...rights.servers], plugins: [...rights.plugins] }
  const removed: Item[] = []
  const stuck: Stuck[] = []

  for (const item of items) {
    if (item.kind === 'may') {
      for (const id of takenWith(item.id)) {
        if (next.may[id]) removed.push({ kind: 'may', id })

        next.may[id] = false
      }
      continue
    }

    const list = LISTS[item.kind]

    if (item.name === EVERY) {
      // By the names it had: "no longer: every skill" would be said of a member that had one.
      removed.push(...next[list].map((name): Item => ({ kind: item.kind, name })))
      next[list] = []
    } else {
      const had = next[list].includes(item.name)

      next[list] = next[list].filter(one => one !== item.name)

      // Gone from its own list, and still had with something wider: nothing was taken from the member yet.
      const through = throughOf(next, item)

      if (through !== undefined) stuck.push({ item, through })
      else if (had) removed.push(item)
    }
  }

  const gone = removed.flatMap(item => (item.kind === 'may' ? givenWith(item.id) : []))

  return { rights: next, removed: inOrder(removed), still: PERMISSION_IDS.filter(id => next.may[id] && gone.includes(id)), stuck }
}

/** `allow <who> everything`: the whole catalog, and every skill, server and plugin. */
export function everyItem(): Item[] {
  return [...PERMISSION_IDS.map((id): Item => ({ kind: 'may', id })), { kind: 'skill', name: EVERY }, { kind: 'mcp', name: EVERY }, { kind: 'plugin', name: EVERY }]
}

/** `deny <who> everything`: whatever the member has beyond the start of its kind, and every name; what it had from the start stays. */
export function beyondStart(rights: Rights, kind: StartKind): Item[] {
  const start = startMay(kind)
  const names = (['skill', 'mcp', 'plugin'] as const).flatMap((one): Item[] => (rights[LISTS[one]].length === 0 ? [] : [{ kind: one, name: EVERY }]))

  return [...PERMISSION_IDS.filter(id => rights.may[id] && !start[id]).map((id): Item => ({ kind: 'may', id })), ...names]
}

function inOrder(items: Item[]): Item[] {
  const place = (item: Item): number => (item.kind === 'may' ? PERMISSION_IDS.indexOf(item.id) : PERMISSION_IDS.length + ['skill', 'mcp', 'plugin'].indexOf(item.kind))

  return [...items].sort((a, b) => place(a) - place(b))
}

// ---------------------------------------------------------------------------------------------------------------
// What is shown
// ---------------------------------------------------------------------------------------------------------------

/** What a member has on one line: `edit · run · push · pr · skill house-style · mcp github`; `nothing` when it has nothing. */
export function rightsLine(rights: Rights): string {
  const parts = [...PERMISSION_IDS.filter(id => rights.may[id]), ...rights.skills.map(name => `skill ${name}`), ...rights.servers.map(name => `mcp ${name}`), ...rights.plugins.map(id => `plugin ${pluginName(id)}`)]

  return parts.length === 0 ? 'nothing' : parts.join(' · ')
}

/** What a member has beyond the start of its kind, and what of the start was taken from it, as items. */
export function differs(rights: Rights, kind: 'service' | 'custom'): { more: Item[]; less: Item[] } {
  const start = startMay(kind)
  const names = [...rights.skills.map((name): Item => ({ kind: 'skill', name })), ...rights.servers.map((name): Item => ({ kind: 'mcp', name })), ...rights.plugins.map((id): Item => ({ kind: 'plugin', name: pluginName(id) }))]

  return {
    more: [...PERMISSION_IDS.filter(id => rights.may[id] && !start[id]).map((id): Item => ({ kind: 'may', id })), ...names],
    less: PERMISSION_IDS.filter(id => !rights.may[id] && start[id]).map((id): Item => ({ kind: 'may', id })),
  }
}

/**
 * What a permission that is off does not stop, because a program can do it too: said beside it, so that an empty box is
 * not read as more than it is. Undefined where nothing of the kind is on.
 */
export function openThrough(rights: Pick<Rights, 'may'>, id: PermissionId): PermissionId | undefined {
  return (id === 'edit' || id === 'web') && !rights.may[id] && rights.may.run ? 'run' : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// The server a repository lies on
// ---------------------------------------------------------------------------------------------------------------

export type RemoteHost = 'GitHub' | 'Azure DevOps'

/** Which of the two servers an address of a git remote names; undefined for any other. */
export function hostOf(address: string): RemoteHost | undefined {
  const text = address.trim().toLowerCase()
  const host = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:]+)/.exec(text)?.[1] ?? /^(?:[^/@:]+@)?([^/:]+):/.exec(text)?.[1] ?? ''

  if (host === 'github.com' || host === 'ssh.github.com' || host.endsWith('.ghe.com')) return 'GitHub'
  if (host === 'dev.azure.com' || host === 'ssh.dev.azure.com' || host.endsWith('.visualstudio.com') || /\/_(?:git|ssh)\//.test(text)) return 'Azure DevOps'

  return undefined
}

/** The commands of that server's own program, as a member is told them. */
export const HOST_COMMANDS: Readonly<Record<RemoteHost, string>> = {
  GitHub: 'gh pr, gh issue, gh run',
  'Azure DevOps': 'az repos, az boards, az pipelines',
}

// ---------------------------------------------------------------------------------------------------------------
// What the member itself is told
// ---------------------------------------------------------------------------------------------------------------

export const RIGHTS_HEAD = '[crew] What the boss lets you do beyond work in your own folder:'
export const RIGHTS_BACK = '[crew] the boss took back what you could do beyond work in your own folder'

/** What a member's prompt says of its rights besides the rights themselves. */
export type RightsTold = {
  /** What the names of its own branches start with (`crew/orders/`). */
  own: string
  /** The server its repository lies on, where it is one of the two. */
  host?: RemoteHost
  /** It works at a desk of its own and not in a repository: no form of a command passes there by itself. */
  desk?: boolean
  /** What was given while its session was open and works from its next start only (a tool, a server, a push address). */
  later?: readonly Item[]
}

/**
 * What the boss lets a member do, as the member reads it at the head of a prompt: only what is beyond work in its own
 * folder (what its rules already say it may not, less what it now may). '' when there is nothing of the kind: a member
 * that was given nothing reads nothing of this. The same rights give the same bytes.
 */
export function rightsText(rights: Rights, told: RightsTold): string {
  const later = new Set((told.later ?? []).map(itemWord))
  const may = REMOTE_IDS.filter(id => rights.may[id] && !later.has(id) && !(id === 'push' && rights.may['push-any'] && !later.has('push-any')))
  const names: Item[] = [...rights.skills.map((name): Item => ({ kind: 'skill', name })), ...rights.servers.map((name): Item => ({ kind: 'mcp', name })), ...rights.plugins.map((name): Item => ({ kind: 'plugin', name }))]
  const now = names.filter(item => !later.has(itemWord(item)))
  const lines = [
    ...may.map(id => (id === 'push' ? `push your own branches, each by its name and without force: git push -u origin ${told.own}<work>` : permissionOf(id).label)),
    ...now.map(item => (item.kind === 'plugin' && item.name !== EVERY ? `plugin ${pluginName(item.name)}` : itemLabel(item))),
    ...(later.size === 0 ? [] : [`from your next start: ${(told.later ?? []).map(itemWord).join(', ')}`]),
  ]

  if (lines.length === 0) return ''

  // A line of that form is not asked about by Claude Code's own check (src/core/shapes.ts).
  const form = may.length > 0 && told.desk !== true ? ['Type such a command as a line of its own, at the top of your repository.'] : []
  const server = told.host !== undefined && may.length > 0 ? [`The repository lies on ${told.host}: ${HOST_COMMANDS[told.host]}.`] : []
  const answer = told.host === 'GitHub' && may.includes('pr') ? ["An answer to a comment on a line of a pull request: gh api 'repos/{owner}/{repo}/pulls/<number>/comments/<id>/replies' -f 'body=<text>'."] : []
  const comment = told.host === 'Azure DevOps' && may.includes('pr') ? ['A comment on a pull request there: az devops invoke --area git --resource pullRequestThreads --http-method POST --in-file <file>. Claude Code may refuse that one: then say in your report what it was to say.'] : []

  return [RIGHTS_HEAD, ...lines.map(line => `  ${line}`), ...form, ...server, ...answer, ...comment].join('\n')
}
