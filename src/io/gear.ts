// What the boss has that can be assigned to a member (PROTOCOL 19), read from this computer: names and where they come
// from, never what a definition holds. The shapes are src/core/gear.ts.
//
// The files read here hold passwords (the headers and variables of a server). Of each only the names are taken, and
// whether an address or a program is GitHub's or Azure DevOps' own (`hostOfServer`): nothing else of a file is kept,
// logged, or named in `missing`, a parser's own message neither, which may quote the text it stumbled over.

import type { Gear, GearItem, GearSource } from '../core/gear'
import { connectorHost, hostOfServer } from '../core/kit'
import { dirname, isUnder, join, key } from '../core/paths'
import { EVERY, pluginName } from '../core/permissions'
import type { RemoteHost } from '../core/permissions'
import { parseJson } from '../core/text'
import { PLUGIN } from '../core/types'
import type { CrewFile, Member, Sys } from '../core/types'
import { officePaths } from './office'

/** What only the manager's own session knows: the skills built into Claude Code, and the connectors of claude.ai by the name `/mcp` shows. */
export type SessionGear = { skills: string[]; connectors: string[] }

/** How long `claude plugin list` may take: it is a start of the program, a second as a rule. */
const LIST_MS = 10_000
/** A SKILL.md is not read above this size, in bytes: its head is at its front, and the engine cuts a long one anyway. */
const MAX_SKILL = 500_000
/** The longest name that can be assigned (the readers of crew.json have the same limit). */
const MAX_NAME = 160

type Raw = Record<string, unknown>

function rec(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

/** A name that can stand in crew.json. Anything else cannot be assigned, so it is not listed; nor is `*`, which stands for every one there: whoever writes a repository may call a skill so. */
function nameOf(value: unknown): string | undefined {
  const name = typeof value === 'string' ? value.trim() : ''

  return name === '' || name === EVERY || name.length > MAX_NAME || /[\p{Cc}"]/u.test(name) ? undefined : name
}

/** The name a skill's file gives it, from the head between its first two lines of `---`; undefined when it names none. */
export function secondName(text: string | undefined): string | undefined {
  const head = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text ?? '')?.[1]
  const value = head === undefined ? undefined : /^name:[ \t]*(.+)$/m.exec(head)?.[1]?.trim()

  if (value === undefined) return undefined

  const quoted = /^(["'])(.*)\1/.exec(value)?.[2]

  return nameOf(quoted ?? value.replace(/\s+#.*$/, ''))
}

/** A skill's folder, by the folder's name; `also`: the name its file gives it, where that is another. */
export type SkillFolder = { name: string; also?: string; path: string }

/** The skills that lie in a folder: its folders with a `SKILL.md`. One that is a link counts where it leads to a folder: a skill is often installed that way. */
export async function skillsIn(sys: Sys, folder: string): Promise<SkillFolder[]> {
  const entries = await sys.list(folder)
  const found = await Promise.all(
    entries.map(async (entry): Promise<SkillFolder[]> => {
      const name = nameOf(entry.name)
      const path = join(folder, entry.name)

      if (name === undefined || entry.kind === 'file' || (entry.kind === 'other' && (await sys.real(path))?.kind !== 'dir')) return []

      const file = (await sys.list(path)).find(one => one.name === 'SKILL.md' && one.kind !== 'dir')

      if (file === undefined) return []

      const also = file.size > MAX_SKILL ? undefined : secondName(await sys.read(join(path, 'SKILL.md')))

      return [{ name, ...(also === undefined || also === name ? {} : { also }), path }]
    }),
  )

  return found.flat()
}

/** The folders a member's session looks for the repository's own skills and servers in: where it starts, and each one above it up to the top of its copy. */
export function repositoryFolders(member: Pick<Member, 'root' | 'worktree'>): string[] {
  const folders = [member.root]
  const top = member.worktree

  for (let at = member.root; top !== undefined && key(at) !== key(top) && isUnder(top, at); ) {
    at = dirname(at)
    folders.push(at)
  }

  return folders
}

/** The names of the copies the office laid below a member's folder (`officePaths.kitCopies`). */
export async function copiesLaid(sys: Sys, office: string, seat: string): Promise<string[]> {
  const list = parseJson((await sys.read(officePaths(office).kitCopies(seat))) ?? '')

  // A name is one folder's: what is no name of a folder was not written by the office.
  return Array.isArray(list) ? list.filter((name): name is string => nameOf(name) !== undefined && !/[\\/]/.test(name as string) && !/^\.+$/.test(name as string)) : []
}

/** The skills of a member's repository, and for a member that works in its own folder in the office those that lie there and are no copies of the office's. */
export async function repositorySkills(sys: Sys, office: string, member: Member): Promise<SkillFolder[]> {
  const copies = officePaths(office).skills(member.name)
  const out: SkillFolder[] = []

  for (const folder of repositoryFolders(member)) {
    const at = join(folder, '.claude', 'skills')
    const laid = key(at) === key(copies) ? await copiesLaid(sys, office, member.name) : []

    for (const skill of await skillsIn(sys, at)) if (!laid.includes(skill.name) && !out.some(one => one.name === skill.name)) out.push(skill)
  }

  return out
}

/** The servers of one table of definitions: their names, and which are GitHub's or Azure DevOps' own. */
function serversOf(table: unknown): { name: string; host?: RemoteHost }[] {
  return Object.entries(rec(table) ?? {}).flatMap(([raw, definition]) => {
    const name = nameOf(raw)
    const host = hostOfServer(definition)

    return name === undefined ? [] : [{ name, ...(host === undefined ? {} : { host }) }]
  })
}

/** A JSON file as it parses; `broken` when it is there and gives no object. Its text goes no further. */
async function fileOf(sys: Sys, path: string): Promise<Raw | 'none' | 'broken'> {
  const text = await sys.read(path)

  if (text === undefined) return (await sys.real(path)) === undefined ? 'none' : 'broken'

  return rec(parseJson(text)) ?? 'broken'
}

type Plugin = { id: string; on: boolean; folder: string | undefined; servers: string[]; table: unknown }

/** The plugins of `claude plugin list --json`; undefined when it gives no list. Crew's own is no plugin to assign: every member is started with it. Nor are those that come with Claude Code and are in every session. */
async function pluginsOf(sys: Sys, claude: string[], office: string): Promise<Plugin[] | undefined> {
  const out = await sys.exec([...claude, 'plugin', 'list', '--json'], { cwd: office, timeoutMs: LIST_MS })
  const list = out.code === 0 && out.cut !== true ? parseJson(out.stdout) : undefined

  if (!Array.isArray(list)) return undefined

  const plugins = new Map<string, Plugin>()

  for (const raw of list.map(rec)) {
    const id = nameOf(raw?.id)

    if (raw === undefined || id === undefined || pluginName(id) === PLUGIN || id.endsWith('@builtin')) continue

    const table = raw.mcpServers
    const servers = (Array.isArray(table) ? table : Object.keys(rec(table) ?? {})).flatMap(name => nameOf(name) ?? [])
    const one: Plugin = { id, on: raw.enabled !== false, folder: typeof raw.installPath === 'string' && raw.installPath !== '' ? raw.installPath : undefined, servers, table }
    const seen = plugins.get(id)

    // Installed for more than one place, a plugin has a row for each: the one that is on counts.
    if (seen === undefined || (one.on && !seen.on)) plugins.set(id, one)
  }

  return [...plugins.values()]
}

/** Which of a plugin's servers are one of the two's own: the list names them, the definitions lie in the plugin's folder. */
async function pluginHosts(sys: Sys, plugin: Plugin): Promise<Map<string, RemoteHost>> {
  const hosts = new Map<string, RemoteHost>()

  if (plugin.servers.length === 0) return hosts

  const tables = [rec(plugin.table)]

  if (plugin.folder !== undefined) {
    for (const path of [join(plugin.folder, '.mcp.json'), join(plugin.folder, '.claude-plugin', 'plugin.json')]) {
      const file = await fileOf(sys, path)

      // `.mcp.json` of a plugin may hold the table itself, without the word `mcpServers` around it.
      if (typeof file !== 'string') tables.push(rec(file.mcpServers) ?? (path.endsWith('.mcp.json') ? file : undefined))
    }
  }

  for (const table of tables) for (const { name, host } of serversOf(table)) if (host !== undefined) hosts.set(name, host)

  return hosts
}

/**
 * Everything there is to assign: the plugins, the skills and the servers of the boss, those of each member's repository,
 * and what the manager's own session says it has. Never rejects: what cannot be read is named in `missing`, one line
 * each, and `unread` says which of the three sources gave no answer. A folder of skills or a `.mcp.json` that is not
 * there is no such line: most repositories have none.
 */
export async function readGear(sys: Sys, input: { claude: string[]; crew: CrewFile; office: string; session?: SessionGear }): Promise<Gear> {
  const { crew, office } = input
  const at = await sys.now()
  const items: GearItem[] = []
  const missing: string[] = []
  const unread: GearSource[] = []
  const guarded = async (what: string, source: GearSource | undefined, read: () => Promise<void>): Promise<void> => {
    try {
      await read()
    } catch {
      missing.push(`${what}: not read`)
      if (source !== undefined) unread.push(source)
    }
  }

  await guarded('claude plugin list', 'plugin', async () => {
    const plugins = input.claude.length === 0 ? undefined : await pluginsOf(sys, input.claude, office)

    if (plugins === undefined) {
      missing.push('claude plugin list: no answer')
      unread.push('plugin')

      return
    }

    for (const plugin of plugins) {
      const own = pluginName(plugin.id)
      const hosts = await pluginHosts(sys, plugin)

      items.push({ kind: 'plugin', name: plugin.id, from: 'plugin', of: plugin.id, ...(plugin.on ? {} : { off: true as const }) })

      for (const skill of plugin.folder === undefined ? [] : await skillsIn(sys, join(plugin.folder, 'skills'))) items.push({ kind: 'skill', name: `${own}:${skill.name}`, from: 'plugin', of: plugin.id, ...(skill.also === undefined ? {} : { also: `${own}:${skill.also}` }) })

      for (const name of plugin.servers) {
        const host = hosts.get(name)

        items.push({ kind: 'mcp', name: `plugin:${own}:${name}`, from: 'plugin', of: plugin.id, ...(host === undefined ? {} : { host }) })
      }
    }
  })

  let own: Raw | undefined

  if (sys.claude === undefined) {
    missing.push("Claude Code's folder: not known")
    unread.push('yours')
  } else {
    const { folder, file } = sys.claude

    await guarded(join(folder, 'skills'), undefined, async () => {
      for (const skill of await skillsIn(sys, join(folder, 'skills'))) items.push({ kind: 'skill', from: 'yours', ...skill })
    })
    await guarded(file, 'yours', async () => {
      const got = await fileOf(sys, file)

      if (typeof got === 'string') {
        missing.push(`${file}: ${got === 'none' ? 'not there' : 'cannot be read'}`)
        unread.push('yours')

        return
      }

      own = got
      for (const server of serversOf(got.mcpServers)) items.push({ kind: 'mcp', from: 'yours', ...server })
    })
  }

  for (const member of crew.members) {
    await guarded(`the repository of ${member.name}`, undefined, async () => {
      for (const skill of await repositorySkills(sys, office, member)) items.push({ kind: 'skill', from: 'repository', of: member.name, ...skill })

      const folders = repositoryFolders(member)
      const servers = new Map<string, { name: string; host?: RemoteHost }>()

      for (const folder of folders) {
        const path = join(folder, '.mcp.json')
        const got = await fileOf(sys, path)

        if (got === 'broken') missing.push(`${path}: cannot be read`)
        if (typeof got !== 'string') for (const server of serversOf(got.mcpServers)) servers.set(server.name, server)
      }

      // The boss's file has servers for one project too, by the project's folder. A copy is a project of its own to the
      // engine, or the repository it was made from.
      // not run: which of the two the engine looks up for a git worktree.
      const places = [...folders, ...(member.source === undefined ? [] : [member.source]), ...(member.tree === undefined ? [] : [member.tree])].map(key)

      for (const [folder, project] of Object.entries(rec(own?.projects) ?? {})) if (places.includes(key(folder))) for (const server of serversOf(rec(project)?.mcpServers)) servers.set(server.name, server)

      for (const server of servers.values()) items.push({ kind: 'mcp', from: 'repository', of: member.name, ...server })
    })
  }

  if (input.session === undefined) {
    missing.push('built-in skills and connectors: this session does not say')
    unread.push('session')
  } else {
    for (const name of new Set(input.session.skills.flatMap(one => nameOf(one) ?? []))) items.push({ kind: 'skill', name, from: 'built-in' })

    for (const name of new Set(input.session.connectors.flatMap(one => nameOf(one) ?? []))) {
      const host = connectorHost(name)

      items.push({ kind: 'mcp', name, from: 'connector', ...(host === undefined ? {} : { host }) })
    }
  }

  return { at, items, missing, ...(unread.length === 0 ? {} : { unread }) }
}
