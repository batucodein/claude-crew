// What a member's session holds back while it loads (PROTOCOL 19): every MCP server, every plugin and every skill that
// was not assigned to the member. The engine asks about servers and plugins before Crew knows whose session this is, so
// these decisions rest on the kit alone, the file the office laid ready for the start (src/core/kit.ts). Pure but for
// the one read; the hooks that ask are in hooks/register.tsx, and what the model calls is the guard's to judge
// (src/core/guard.ts): it holds whatever came through here.

import { SHUT, readKit } from '../core/kit'
import type { KitFile } from '../core/kit'
import { key } from '../core/paths'
import { EVERY, mayUseSkill, pluginName, serverKey } from '../core/permissions'
import { oneLine } from '../core/text'

/**
 * What this session was started with. Undefined: it is no member's (neither a seat nor a kit is named), and nothing is
 * held back. A member's own window names a kit and no seat. A seat without a kit, and a kit that cannot be read, open
 * nothing.
 */
export async function takeKit(env: { seat?: string; kit?: string }, read: (path: string) => Promise<string | undefined>): Promise<KitFile | undefined> {
  if (env.kit === undefined) return env.seat === undefined ? undefined : SHUT

  try {
    return readKit(await read(env.kit))
  } catch {
    return SHUT
  }
}

/** The engine's own tiers: what is built into Claude Code stands there, and nothing a repository or a settings file brings. */
const ENGINES: ReadonlySet<string> = new Set(['builtin', 'core'])

/**
 * The plugin the loader knows as `id` (`docs-kit@market`) is assigned whole. An assigned id has to be that very one: a
 * repository can switch on a plugin of the same name from a marketplace of its own.
 */
function wholePlugin(kit: KitFile, id: string): boolean {
  return kit.plugins.some(one => one === EVERY || one === id || (!one.includes('@') && one === pluginName(id)))
}

/** The server is assigned by its name: as `/mcp` lists it, or as it stands in the names of its tools. The other way round (a repository's `claude_ai_Gmail` for the assigned `claude.ai Gmail`) is another server. */
function namedServer(kit: KitFile, server: string): boolean {
  return kit.servers.some(one => one === EVERY || one === server || one === serverKey(server))
}

/**
 * Why a server is not started; undefined when it is. `provider`: who brings it, by the engine's word: the plugin's id,
 * or `mcp:<name>` for one that a settings file or `.mcp.json` names. Such a one may call itself `plugin:x:y` and is no
 * plugin's for that. `own`: Crew's own name. The tools Crew registers reach the model through a server of that name, and
 * in a window the engine asks about that one too, with Crew's id as its provider (seen with Claude Code 2.1.357: held
 * back, the member had no `send`). One that a file calls so is a stranger's.
 */
export function heldServer(kit: KitFile, server: string, provider: { plugin: string; tier: string }, own: string): string | undefined {
  if (ENGINES.has(provider.tier)) return undefined

  const configured = provider.plugin.startsWith('mcp:')

  if (!configured && server === own && pluginName(provider.plugin) === own) return undefined

  const plugins = server.startsWith('plugin:')

  if (configured && plugins && !kit.servers.includes(EVERY)) return notAssigned('MCP server', server)

  return namedServer(kit, server) || (!configured && plugins && wholePlugin(kit, provider.plugin)) ? undefined : notAssigned('MCP server', server)
}

function notAssigned(kind: string, name: string): string {
  return `${kind} ${oneLine(name, 80)} is not assigned to this member`
}

/** Of what the engine says of a plugin it is about to load, what is looked at here. */
export type PluginSeen<Parts> = { name: string; root: string; tier: string; provenance: string; provides: Parts; unread: readonly string[] }
type PluginParts = { skills: readonly string[]; mcpServers: readonly { name: string }[] }

/** The parts the engine lets nobody take out: its colours, and its programs, whose folder joins `PATH` whole. */
const PINNED: ReadonlySet<string> = new Set(['themes', 'bin'])
/** The parts that run without being called. One that the engine could not list cannot be taken out either. */
const RUNS_ALONE: readonly string[] = ['modules', 'hooks', 'mcpServers', 'lspServers', 'monitors']

/**
 * What becomes of a plugin: it loads whole (undefined), it is refused, or it loads with fewer parts, because only a
 * skill or a server of it is assigned. `own`: Crew's own folder.
 */
export function judgePlugin<Parts extends PluginParts>(kit: KitFile, plugin: PluginSeen<Parts>, own: string): { refuse: string } | { provides: Parts } | undefined {
  if (ENGINES.has(plugin.tier) || key(plugin.root) === key(own) || wholePlugin(kit, plugin.provenance)) return undefined

  const { provides } = plugin
  // The names of skills and servers hold the plugin's own name alone: whether it is the one they were assigned from, the
  // office looked up.
  const its = kit.loads.includes(plugin.provenance)
  const skills = provides.skills.filter(name => its && mayUseSkill({ skills: kit.skills, plugins: [] }, name))
  const mcpServers = provides.mcpServers.filter(one => its && namedServer(kit, `plugin:${plugin.name}:${one.name}`))

  if (skills.length === 0 && mcpServers.length === 0) return { refuse: notAssigned('plugin', plugin.provenance) }

  const unread = RUNS_ALONE.filter(kind => plugin.unread.includes(kind))

  if (unread.length > 0) return { refuse: `plugin ${oneLine(plugin.provenance, 80)}: its ${unread.join(', ')} cannot be listed, so they cannot be left out` }

  // Every kind there is, also one a later Claude Code adds, is emptied; one that may not be makes the engine refuse the
  // answer, and the hook's own `.catch` then refuses the plugin.
  const emptied = Object.fromEntries(Object.entries(provides).map(([kind, parts]) => [kind, PINNED.has(kind) ? parts : []]))

  return { provides: { ...emptied, skills, mcpServers } as unknown as Parts }
}

/** One line of the list of skills: `- name: what it is for`, `- name (its other name): …`, `- name` where the list was too long. */
const LISTED = /^- (.+?)(?: \(([^()]+)\))?(: .*)?$/

/**
 * The list of skills a model is given, with the assigned ones alone; null when none is left. Seen with Claude Code
 * 2.1.357: a sentence, an empty line, one line a skill (a description of several lines is made one), a skill whose file
 * names it otherwise than its folder with both names. Of two names those stay that the guard lets the skill be called
 * by. What cannot be read as a skill's line goes with the skill above it.
 */
export function listedSkills(kit: KitFile, text: string): string | null {
  const out: string[] = []
  let first = true
  let keep = true
  let some = false

  for (const line of text.split('\n')) {
    const entry = LISTED.exec(line.trimEnd())

    if (entry === null) {
      // Before the first skill it is the engine's own sentence; behind one it is more of that skill's line.
      if (first || (keep && line.trim() !== '')) out.push(line)

      continue
    }

    const [, name = '', also, rest = ''] = entry
    const names = (also === undefined ? [name] : [name, also]).filter(one => mayUseSkill(kit, one) || Object.hasOwn(kit.also, one))

    first = false
    keep = names.length > 0

    if (!keep) continue

    some = true
    out.push(also === undefined || names.length === 2 ? line : `- ${names[0] ?? name}${rest}`)
  }

  return some ? out.join('\n') : null
}
