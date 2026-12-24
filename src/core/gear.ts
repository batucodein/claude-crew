// What the boss has that can be assigned to a member (PROTOCOL 19): their skills, MCP servers and plugins, by name and by
// where each comes from; how a typed name is found among them; and what the commands about it answer. Pure: reading
// them is src/io/gear.ts.

import type { GearRow, RefusedRow, RightsRow } from '../../types'
import { findMember, rightsOf } from './config'
import type { MemberPatch, RightsStep } from './config'
import { CATALOG, EVERY, PERMISSION_IDS, differs, givenWith, itemLabel, itemOf, itemWord, listOf, mayUseServer, mayUseSkill, needLabel, openThrough, permissionOf, pluginName, pluginOfServer, pluginOfSkill, serverKey, takenWith } from './permissions'
import type { Grant, Item, PermissionId, RemoteHost, Rights } from './permissions'
import { isWorded } from './remote'
import { age, oneLine } from './text'
import type { CrewFile } from './types'

export type { GearRow } from '../../types'

/** Where a thing comes from: the boss's own, a plugin's, built into Claude Code, a connector of claude.ai, or the repository of a member. */
export type GearFrom = GearRow['from']

export type GearItem = {
  kind: GearRow['kind']
  /** As it is assigned: `docs-kit:glossary`, `plugin:forge:github`, `docs-kit@market`. */
  name: string
  from: GearFrom
  /** `plugin`: the plugin's id. `repository`: the member whose repository holds it. */
  of?: string
  /** A skill's second name, where the one in its file is not its folder's: it is called by both. */
  also?: string
  /** A skill of the boss's own or of a repository: its folder. */
  path?: string
  /** A server that is GitHub's or Azure DevOps' own, told by its address or its program. */
  host?: RemoteHost
  /** A plugin that is installed and switched off: it can be assigned by its name, and `*` does not mean it. */
  off?: true
}

/** The three places that may fail to answer: `claude plugin list`, the boss's own file with the servers, and the manager's session. */
export type GearSource = 'plugin' | 'yours' | 'session'

/** `at`: when it was read. `missing`: what could not be read, one line each. `unread`: the places that gave no answer: a name of theirs that is not in `items` may be there all the same. */
export type Gear = { at: number; items: GearItem[]; missing: string[]; unread?: GearSource[] }

export const NO_GEAR: Readonly<Gear> = Object.freeze({ at: 0, items: Object.freeze([]) as unknown as GearItem[], missing: Object.freeze([]) as unknown as string[] })

// ---------------------------------------------------------------------------------------------------------------
// Names as they are shown and typed
// ---------------------------------------------------------------------------------------------------------------

const NAME_CHARS = 80

/**
 * A name on the boss's screen: one line, cut, without a character that draws nothing. The names of a repository's skills
 * and servers are written by whoever writes that repository, and they stand in the question before `/crew allow`.
 */
export function plainName(name: string): string {
  return oneLine(name.replace(/[\p{Cf}\p{Cs}\p{Co}\p{Cn}\u034f\u115f\u1160\u2800\u3164\ufe00-\ufe0f\uffa0]/gu, '').replace(/\p{Cc}/gu, ' '), NAME_CHARS)
}

/** An item as the boss can type it: a plugin by its own name, in quotes where it holds a space. */
export function typedItem(item: Item): string {
  const word = item.kind === 'may' ? item.id : `${item.kind}:${plainName(item.kind === 'plugin' ? pluginName(item.name) : item.name)}`

  return /\s/.test(word) ? `"${word}"` : word
}

/** An item as it reads behind "may". */
function saidItem(item: Item): string {
  return item.kind === 'may' ? itemLabel(item) : itemLabel({ kind: item.kind, name: plainName(item.kind === 'plugin' ? pluginName(item.name) : item.name) })
}

// ---------------------------------------------------------------------------------------------------------------
// Finding what was typed
// ---------------------------------------------------------------------------------------------------------------

/** A skill, a server or a plugin by its name. */
export type Named = Exclude<Item, { kind: 'may' }>

/** What a typed name stands for; or why not, on one line. `unknown`: nothing of that name is there, so that a new look at what the boss has may find it. */
export type Found = { item: Item } | { error: string; unknown: boolean }

const KIND_SAID: Readonly<Record<Named['kind'], string>> = { skill: 'skill', mcp: 'MCP server', plugin: 'plugin' }

/** The part of a full name that is enough where it fits one thing only: `glossary`, `github`, `Gmail`, `docs-kit`. */
function shortOf(kind: Named['kind'], name: string): string | undefined {
  if (kind === 'skill') return pluginOfSkill(name) === undefined ? undefined : name.slice(name.indexOf(':') + 1)
  if (kind === 'plugin') return pluginName(name)

  return pluginOfServer(name) === undefined ? /^claude\.ai (.+)$/.exec(name)?.[1] : name.slice('plugin:'.length).replace(/^[^:]*:/, '')
}

/** The names among `names` that a typed one fits, by the closest way that fits any: the name itself, the name as it stands in a server's tools, the short one. */
function fits(kind: Named['kind'], typed: string, names: readonly string[], also: (name: string) => string | undefined = () => undefined): string[] {
  const ways: ((name: string) => boolean)[] = [
    name => name === typed,
    name => kind === 'mcp' && serverKey(name) === serverKey(typed),
    name => also(name) === typed,
    name => shortOf(kind, name)?.toLowerCase() === typed.toLowerCase(),
  ]

  for (const way of ways) {
    const found = [...new Set(names.filter(way))]

    if (found.length > 0) return found
  }

  return []
}

function several(item: Named, names: readonly string[]): Found {
  return { error: `${KIND_SAID[item.kind]} "${plainName(item.name)}" fits ${names.length}: ${names.slice(0, 4).map(name => fullWord({ kind: item.kind, name })).join(', ')}${names.length > 4 ? ' …' : ''}`, unknown: false }
}

/** As `typedItem`, with a plugin's whole id: where two of one name stand side by side. */
function fullWord(item: Named): string {
  const word = `${item.kind}:${plainName(item.name)}`

  return /\s/.test(word) ? `"${word}"` : word
}

// How many letters one word is away from another.
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at)

  for (let i = 1; i <= a.length; i++) {
    const next = [i]

    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)))

    row = next
  }

  return row[b.length] ?? 0
}

/** The thing whose name is nearest to what was typed: of another kind where the name fits there, else of the same kind and near enough to be meant. */
function nearest(items: readonly GearItem[], item: Named): Named | undefined {
  const typed = item.name.toLowerCase().slice(0, NAME_CHARS)
  const other = items.find(one => one.kind !== item.kind && fits(one.kind, item.name, [one.name]).length > 0)

  if (other !== undefined) return { kind: other.kind, name: other.name }

  const near = items
    .filter(one => one.kind === item.kind)
    .map(one => ({ one, far: Math.min(...[one.name, one.also, shortOf(one.kind, one.name)].flatMap(name => (name === undefined ? [] : [name.toLowerCase()])).map(name => (typed.length > 2 && name.includes(typed) ? 1 : apart(typed, name.slice(0, NAME_CHARS))))) }))
    .filter(({ far }) => far <= Math.max(2, Math.floor(typed.length / 3)))
    .sort((a, b) => a.far - b.far)[0]?.one

  return near === undefined ? undefined : { kind: near.kind, name: near.name }
}

// What a member may be given: what a repository holds counts for the members whose repository it is.
function openTo(gear: Gear, member: string | undefined): GearItem[] {
  return gear.items.filter(one => one.from !== 'repository' || (member !== undefined && one.of === member))
}

// The name itself, else a skill's second name, else a short name that fits exactly one.
function lookUp(gear: Gear, item: Named, member: string | undefined): Found {
  const open = openTo(gear, member)
  const mine = open.filter(one => one.kind === item.kind)
  const names = fits(item.kind, item.name, mine.map(one => one.name), name => mine.find(one => one.name === name && one.also !== undefined)?.also)
  const name = names[0]

  if (name === undefined) {
    const theirs = gear.items.filter(one => one.kind === item.kind && one.from === 'repository' && (one.name === item.name || one.also === item.name))

    if (theirs.length > 0) return { error: `${KIND_SAID[item.kind]} "${plainName(item.name)}" lies in the repository of ${[...new Set(theirs.map(one => one.of ?? ''))].join(', ')}${member === undefined ? ': name the member' : `, not of ${member}`}`, unknown: true }

    const near = nearest(open, item)
    const missing = gear.missing[0]

    return { error: `no ${KIND_SAID[item.kind]} "${plainName(item.name)}"${near === undefined ? ` · /crew catalog ${item.kind}` : ` · nearest: ${typedItem(near)}`}${missing === undefined ? '' : ` · not read: ${oneLine(missing, 120)}`}`, unknown: true }
  }

  return names.length > 1 ? several(item, names) : { item: { kind: item.kind, name } }
}

/**
 * What the boss typed, among what they have (`/crew allow`): the exact name, else a skill's second name, else a short
 * name that fits exactly one. `member`: whom it is for; undefined for `all`, for whom nothing of a repository is found.
 * What the member's repository has under the same name is refused, with both places: a skill of the repository runs in
 * place of the one that was meant. `*` and a permission need no look.
 */
export function findItem(gear: Gear, item: Item, member?: string): Found {
  if (item.kind === 'may' || item.name === EVERY) return { item }

  const found = lookUp(gear, item, member)

  return 'error' in found || found.item.kind === 'may' ? found : (twice(gear, item, found.item, member) ?? found)
}

/** The names a thing answers to: a skill's two, and of a server's name what stands in the names of its tools. */
function called(one: GearItem): string[] {
  return one.kind === 'mcp' ? [serverKey(one.name)] : [one.name, ...(one.also === undefined ? [] : [one.also])]
}

/**
 * The same name in the member's repository and outside of it. Two servers of exactly one name are no such pair: a member
 * that is given it starts with the boss's own. Two that only their tools' names make one (`my server`, `my_server`) are:
 * nothing tells their calls apart.
 */
function twice(gear: Gear, typed: Named, item: Named, member: string | undefined): Found | undefined {
  const same = gear.items.filter(one => one.kind === item.kind)
  const meant = new Set(openTo(gear, member).filter(one => one.kind === item.kind && one.name === item.name).flatMap(called))
  const fits = (one: GearItem): boolean => called(one).some(word => meant.has(word))
  const theirs = same.find(one => one.from === 'repository' && (member === undefined || one.of === member) && fits(one))
  const own = same.find(one => one.from !== 'repository' && fits(one) && (item.kind !== 'mcp' || (theirs !== undefined && one.name !== theirs.name)))

  if (own === undefined || theirs === undefined || (item.kind === 'mcp' && same.some(one => one.from !== 'repository' && one.name === theirs.name))) return undefined

  const from = own.from === 'built-in' ? 'built into Claude Code' : fromSaid([own])
  const other = own.name === theirs.name ? '' : `${plainName(theirs.name)} `

  return { error: `${KIND_SAID[item.kind]} "${plainName(typed.name)}" is there twice: ${from}${place(own)} · ${other}in the repository of ${theirs.of ?? ''}${place(theirs)}`, unknown: false }
}

/** The names among `items` that only the member's own repository holds: whoever writes that repository wrote them. */
export function fromTheirs(gear: Gear, items: readonly Item[], member: string): string[] {
  return items.flatMap(item => {
    if (item.kind === 'may') return []

    const all = gear.items.filter(one => one.kind === item.kind && one.name === item.name && (one.from !== 'repository' || one.of === member))

    return all.length > 0 && all.every(one => one.from === 'repository') ? [plainName(item.name)] : []
  })
}

function place(item: GearItem): string {
  return item.path === undefined ? '' : ` (${oneLine(item.path)})`
}

/**
 * What the boss typed behind `/crew deny`: among what the member has (`held`; for `all` what anybody has) and was
 * refused first, since a thing can be taken away that is no longer installed; then among what there is, for a name that
 * comes with something wider. A name nobody has and nothing bears is refused, so that a slip of the finger is not
 * answered as if something had been taken.
 */
export function findHeld(held: readonly Rights[], refused: readonly RefusedRow[], gear: Gear, item: Item, member?: string): Found {
  if (item.kind === 'may' || item.name === EVERY) return { item }

  const list = held.flatMap(rights => rights[listOf(item.kind)])
  const names = fits(item.kind, item.name, list.filter(name => name !== EVERY))

  if (names.length > 1) return several(item, names)
  if (names[0] !== undefined) return { item: { kind: item.kind, name: names[0] } }
  if (refused.some(row => namesRow(item, row.need))) return { item }

  const found = lookUp(gear, item, member)

  if ('item' in found) return found

  // Had with something wider though nobody knows it any more: the answer says with what.
  return held.some(rights => (item.kind === 'skill' ? mayUseSkill(rights, item.name) : item.kind === 'mcp' ? mayUseServer(rights, item.name) : rights.plugins.includes(EVERY))) ? { item } : found
}

/** The grants with every typed name in place of what was typed, one grant for each member: a short name may stand for another thing in another repository. */
export function findGrants(input: { gear: Gear; crew: CrewFile; verb: 'allow' | 'deny'; grants: readonly Grant[]; refused?: Readonly<Record<string, readonly RefusedRow[] | undefined>> }): { grants: Grant[] } | { error: string; unknown: boolean } {
  const { gear, crew, verb } = input
  const out: Grant[] = []

  for (const grant of input.grants) {
    for (const name of grant.who.includes('all') ? ['all'] : grant.who) {
      const member = name === 'all' ? undefined : findMember(crew, name)

      // A name that is no member is the crew's to refuse (`changeRights`), before anything is said of the rest.
      if (name !== 'all' && member === undefined) return { grants: [{ ...grant, who: [name] }] }

      const held = member === undefined ? [...crew.members.map(one => rightsOf(crew, one)), hiredRights(crew, 'service'), hiredRights(crew, 'custom')] : [rightsOf(crew, member)]
      const refused = Object.entries(input.refused ?? {}).flatMap(([seat, rows]) => (member === undefined || seat === name ? (rows ?? []) : []))
      const items: Item[] = []

      for (const item of grant.items) {
        const found = verb === 'allow' ? findItem(gear, item, member?.name) : findHeld(held, refused, gear, item, member?.name)

        if ('error' in found) return found
        if (!items.some(one => itemWord(one) === itemWord(found.item))) items.push(found.item)
      }

      out.push({ who: [name], items, everything: grant.everything })
    }
  }

  return { grants: out }
}

/** What a member of this kind has the moment it is hired: the start of its kind, and what was given to `all`. */
export function hiredRights(crew: CrewFile, kind: 'service' | 'custom'): Rights {
  return rightsOf(crew, { name: '', kind, root: '', sessionId: '', tag: '', hiredAt: 0, started: false, paused: false, settings: {} })
}

// ---------------------------------------------------------------------------------------------------------------
// What was refused
// ---------------------------------------------------------------------------------------------------------------

/** The row of a refusal is one the item names. A server is told by its name as it stands in its tools too: that is all a refused call shows of it. */
function namesRow(item: Item, need: string): boolean {
  const row = itemOf(need)

  if (row === undefined || row.kind !== item.kind) return false
  if (row.kind === 'may' || item.kind === 'may') return row.kind === 'may' && item.kind === 'may' && row.id === item.id
  if (item.name === EVERY) return true
  if (item.kind === 'mcp') return serverKey(row.name) === serverKey(item.name)

  return item.kind === 'plugin' ? pluginName(row.name) === pluginName(item.name) : row.name === item.name
}

/** The rows of a member that stay when the boss takes something away: what they named is answered, whether the member had it or not. */
export function rowsLeft(rows: readonly RefusedRow[], grant: Pick<Grant, 'items' | 'everything'>): RefusedRow[] {
  return grant.everything ? [] : rows.filter(row => !grant.items.some(item => namesRow(item, row.need)))
}

/** `merge (gh pr merge 12) 2×`: what, by what command, how often. `bare`: without the command. */
export function refusedWord(row: Pick<RefusedRow, 'need' | 'what' | 'n'>, bare = false): string {
  const item = itemOf(row.need)
  const need = item === undefined ? plainName(needLabel(row.need)) : typedItem(item)
  const what = plainName(row.what)

  return `${need}${bare || what === '' ? '' : ` (${what})`} ${row.n}×`
}

/** A name in one piece of plain signs. */
const PLAIN_NAME = /^[\w.@:/-]{1,60}$/

/**
 * As `refusedWord`, for a line the office says in its own words to the manager's model. The member's model chose the name
 * it called, and could have written a sentence there: a name is said only when the boss has a thing of that name
 * (`known`), else its kind alone. A command is said when it is one the guard itself would have put into those words, or
 * one of Claude Code's own tools. The boss reads the whole of it in `/crew permissions` and in the pane.
 */
export function refusedPlain(row: Pick<RefusedRow, 'need' | 'what' | 'n'>, known: (item: Named) => boolean): string {
  return refusedWord(plainRow(row, known))
}

/** The row with nothing in it that the member's model wrote: for whatever the manager's model reads of it, a list it asked for too. */
export function plainRow<Row extends Pick<RefusedRow, 'need' | 'what' | 'n'>>(row: Row, known: (item: Named) => boolean): Row {
  const item = itemOf(row.need)

  if (item !== undefined && item.kind !== 'may') return { ...row, need: PLAIN_NAME.test(item.name) && known(item) ? itemWord(item) : `${item.kind === 'mcp' ? 'an' : 'a'} ${KIND_SAID[item.kind]}`, what: '' }

  return isWorded(row.what) || CATALOG.some(one => one.tools.includes(row.what)) ? row : { ...row, what: '' }
}

// ---------------------------------------------------------------------------------------------------------------
// What a change is answered with
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a yes to the question before `/crew allow` is about: the grants with every name found, and what they come to
 * (`gainsOf`). Between the question and the answer a repository may have got a skill of the same name.
 */
export type AllowAsked = { grants: Grant[]; gains: string }

/** What each member gains, whoever is hired later too, and every place a thing of such a name lies at, as one text to compare. */
export function gainsOf(gear: Gear, steps: readonly RightsStep[], hired: readonly Item[]): string {
  const named = [...steps.flatMap(step => step.items), ...hired].filter(item => item.kind !== 'may').map(itemWord)
  const places = gear.items.filter(one => named.includes(itemWord({ kind: one.kind, name: one.name }))).map(one => [one.kind, one.name, one.from, one.of ?? '', one.path ?? ''].join('\n'))

  return JSON.stringify([steps.map(step => [step.name, step.items.map(itemWord)]), hired.map(itemWord), places.sort()])
}

export const ASK_AGAIN = 'nothing was given: what it would give changed while the question stood · run it again'

export const ALLOW_USAGE = 'usage: /crew allow <name[,name]|all> <item …> [/ <name> <item …>] · items: /crew catalog'
export const DENY_USAGE = 'usage: /crew deny <name[,name]|all> <item …|everything> [/ <name> <item …>] · items: /crew catalog'

/** From this many permissions on they are named by their ids: a line of ten labels is read by nobody. */
const LABELS = 6
/** This many skills, servers and plugins are named in one line, and how many more there are. */
const NAMES = 12

/** What the office knows of a member beside the step itself. */
export type StepFacts = {
  /** What was typed for it, names found; empty for a change that was not typed as items. */
  asked: readonly Item[]
  /** `everything` was typed. */
  everything?: boolean
  /** Its next prompt is billed anew, at this price where one is known. */
  anew?: { price?: string }
  /** The member's rights after the change. */
  rights: Rights
  /** What works only from its next start, while a session of it is open: in a window of its own, or a run. */
  later: readonly Item[]
  open?: 'window' | 'run'
  /** The servers given that are GitHub's or Azure DevOps' own, whose tools a permission is needed for too. */
  hosts?: readonly string[]
  /** The names given that only the member's own repository holds (`fromTheirs`). */
  theirs?: readonly string[]
}

/** The items of a step, what was asked first, and behind each other one what it came or went with. */
function itemsSaid(verb: 'allow' | 'deny', items: readonly Item[], asked: readonly Item[]): string {
  const typed = asked.flatMap(item => (item.kind === 'may' ? [item.id] : []))
  const named = (item: Item): boolean => asked.length === 0 || item.kind !== 'may' || typed.includes(item.id)
  const brief = items.filter(item => item.kind === 'may').length > LABELS

  const why = (id: PermissionId): string => {
    if (verb === 'allow') {
      const by = typed.find(one => givenWith(one).includes(id))

      return by === undefined ? '' : permissionOf(by).holds.includes(id) ? ` (${by} holds it)` : ` (${by} needs it)`
    }

    const by = typed.find(one => permissionOf(id).holds.includes(one) || permissionOf(id).needs.includes(one)) ?? typed.find(one => takenWith(one).includes(id))

    return by === undefined ? '' : permissionOf(id).holds.includes(by) ? ` (holds ${by})` : ` (needs ${by})`
  }

  const said = [...items.filter(named), ...items.filter(item => !named(item))]
  const ids = said.flatMap(item => (item.kind === 'may' ? [item.id] : []))
  const names = said.filter(item => item.kind !== 'may').map(saidItem)

  return [
    ...(brief ? [ids.join(', ')] : ids.map(id => `${permissionOf(id).label}${named({ kind: 'may', id }) ? '' : why(id)}`)),
    ...names.slice(0, names.length > NAMES ? NAMES - 1 : NAMES),
    ...(names.length > NAMES ? [`${names.length - NAMES + 1} more`] : []),
  ].join(' · ')
}

/** What stands behind a change, each only where it is so. */
function notesOf(verb: 'allow' | 'deny', step: RightsStep, facts: StepFacts): string[] {
  const later = facts.later.filter(item => step.items.some(one => itemWord(one) === itemWord(item)))
  const taken = step.items.flatMap(item => (item.kind === 'may' ? [item.id] : []))
  const open = verb === 'deny' ? taken.map(id => openThrough(facts.rights, id)).find(id => id !== undefined) : undefined

  return [
    ...(step.still.length === 0 ? [] : [`still: ${step.still.join(', ')}`]),
    ...(open === undefined ? [] : [`its programs still can: deny ${open} too`]),
    ...(verb === 'deny' || facts.theirs === undefined || facts.theirs.length === 0 ? [] : [`from its own repository: ${facts.theirs.join(', ')}`]),
    ...(verb === 'allow' && step.items.some(item => item.kind === 'mcp') ? ['its tools go with every prompt'] : []),
    ...(facts.anew === undefined ? [] : [`its next prompt is billed anew${facts.anew.price === undefined ? '' : ` (~${facts.anew.price})`}`]),
    ...(later.length === 0 || facts.open === undefined ? [] : [facts.open === 'window' ? 'its window is open: close it and open it again' : later.length === step.items.length ? 'from its next run' : `from its next run: ${later.map(typedItem).join(', ')}`]),
  ]
}

/**
 * What stays of what a `deny` named: every skill or server was taken from a member that has a plugin, which brings its
 * own; or a plugin from one that has a skill or a server of it by name. "May no longer" alone would be read as all of it.
 */
function leftOf(facts: StepFacts): string[] {
  const { skills, servers, plugins } = facts.rights
  const every = facts.asked.some(item => (item.kind === 'skill' || item.kind === 'mcp') && item.name === EVERY)
  const gone = facts.asked.flatMap(item => (item.kind === 'plugin' ? [item.name === EVERY ? EVERY : pluginName(item.name)] : []))
  const named = (plugin: string | undefined): boolean => plugin !== undefined && (gone.includes(EVERY) || gone.includes(plugin))
  const names = [...skills.filter(name => named(pluginOfSkill(name))).map((name): Item => ({ kind: 'skill', name })), ...servers.filter(name => named(pluginOfServer(name))).map((name): Item => ({ kind: 'mcp', name }))]

  return [...(every && plugins.length > 0 ? [`what comes with ${some(plugins.map((name): Item => ({ kind: 'plugin', name })))} stays`] : []), ...(names.length === 0 ? [] : [`still: ${some(names)}`])]
}

function already(verb: 'allow' | 'deny', facts: StepFacts): string {
  if (facts.everything === true && facts.asked.length === 0) return verb === 'allow' ? 'already may: everything' : 'already has nothing beyond its start'

  return `already may${verb === 'allow' ? '' : ' not'}: ${facts.asked.map(saidItem).join(' · ')}`
}

function stuckSaid(name: string, step: RightsStep): string[] {
  return step.stuck.map(({ item, through }) => {
    const wider = typedItem(through)

    return `${name} has ${item.kind === 'may' ? item.id : plainName(item.name)} with ${wider} · /crew deny ${name} ${wider}, then allow the ones you want`
  })
}

/** The answer of `/crew allow` and `/crew deny` for one member, on one line. */
export function stepLine(verb: 'allow' | 'deny', step: RightsStep, facts: StepFacts): string {
  const changed = step.items.length === 0 ? [] : [[`${step.name} may ${verb === 'allow' ? 'now' : 'no longer'}: ${itemsSaid(verb, step.items, facts.asked)}`, ...notesOf(verb, step, facts)].join(' · ')]
  const stuck = stuckSaid(step.name, step)

  return [...(changed.length + stuck.length === 0 ? [`${step.name} ${already(verb, facts)}`] : [...changed, ...stuck]), ...(verb === 'deny' ? leftOf(facts) : [])].join(' · ')
}

/**
 * The whole answer: one line for each member that changed or was named itself (`named`); with `all` those who had it
 * already are not listed one by one. `hired`: what changed for whoever is hired later. `kept`: what they have all the
 * same beyond the start of their kind, after a `deny`.
 */
export function changeText(verb: 'allow' | 'deny', steps: readonly { step: RightsStep; facts: StepFacts; named: boolean }[], hired: readonly Item[], kept: readonly Item[] = []): string {
  const told = steps.filter(({ step, facts, named }) => named || step.items.length > 0 || step.stuck.length > 0 || (verb === 'deny' && leftOf(facts).length > 0))
  const lines = told.map(({ step, facts }) => stepLine(verb, step, facts))
  const first = steps[0]

  if (lines.length === 0 && first !== undefined) lines.push(`everybody ${already(verb, first.facts)}`)
  if (hired.length > 0) lines.push(`hired later may ${verb === 'allow' ? 'now' : 'no longer'}: ${itemsSaid(verb, hired, [])}${kept.length === 0 ? '' : ` · still: ${some(kept)}`}`)

  return lines.length === 0 ? 'nothing changed' : lines.join('\n')
}

/** The lines under the question before `/crew allow`: what each member may do then, those with the same together, then what it costs. */
export function askLines(steps: readonly { step: RightsStep; facts: StepFacts }[], hired: readonly Item[]): string[] {
  const changed = steps.filter(({ step }) => step.items.length > 0)
  const heads = new Map<string, string[]>()
  const servers = new Set<string>()
  const notes = new Map<string, string[]>()
  const add = (to: Map<string, string[]>, line: string, name: string): void => void to.set(line, [...(to.get(line) ?? []), name])

  for (const { step, facts } of changed) {
    add(heads, itemsSaid('allow', step.items, facts.asked), step.name)

    for (const item of step.items) if (item.kind === 'mcp') servers.add(`${saidItem(item)}: every tool of it${facts.hosts?.includes(item.name) === true ? ' that no permission covers' : ''}`)
    for (const note of notesOf('allow', step, facts)) add(notes, note, step.name)
  }

  return [
    ...[...heads].map(([line, names]) => `${names.join(', ')} may then: ${line}`),
    ...(hired.length === 0 ? [] : [`hired later may then: ${itemsSaid('allow', hired, [])}`]),
    ...servers,
    ...[...notes].map(([line, names]) => (changed.length === 1 ? line : `${names.join(', ')}: ${line}`)),
  ]
}

/** What differs between two states of a member's rights, for a change that was not typed as items (`/crew set <name> push=on`). */
export function rightsBetween(was: Rights, now: Rights): { gained: Item[]; lost: Item[] } {
  const beyond = (a: Rights, b: Rights): Item[] => [
    ...PERMISSION_IDS.filter(id => a.may[id] && !b.may[id]).map((id): Item => ({ kind: 'may', id })),
    ...(['skill', 'mcp', 'plugin'] as const).flatMap(kind => a[listOf(kind)].filter(name => !b[listOf(kind)].includes(name) && !b[listOf(kind)].includes(EVERY)).map((name): Item => ({ kind, name }))),
  ]

  return { gained: beyond(now, was), lost: beyond(was, now) }
}

/** What the three switches of `/crew set` from before the catalog are called now, as commands to type; empty for a patch that holds none of them. */
export function switchedTo(name: string, patch: Pick<MemberPatch, 'may' | 'servers'>): { verb: 'allow' | 'deny'; items: Item[]; line: string }[] {
  const may = patch.may === undefined || patch.may === 'default' ? {} : patch.may
  const word = (verb: 'allow' | 'deny', typed: string): { verb: 'allow' | 'deny'; items: Item[]; line: string } => ({ verb, items: typed.split(' ').flatMap(one => itemOf(one) ?? []), line: `/crew ${verb} ${name} ${typed}` })

  return [
    ...(may.push === undefined ? [] : [may.push ? word('allow', 'push') : word('deny', 'push read-remote publish')]),
    ...(patch.servers === undefined || patch.servers === 'default' ? [] : [word(patch.servers.length > 0 ? 'allow' : 'deny', 'mcp:*')]),
    ...(may.settings === undefined ? [] : [word(may.settings ? 'allow' : 'deny', 'settings')]),
  ]
}

// ---------------------------------------------------------------------------------------------------------------
// `/crew permissions`
// ---------------------------------------------------------------------------------------------------------------

/** A row of the view as rights. */
export function rowRights(row: Pick<RightsRow, 'may' | 'skills' | 'servers' | 'plugins'>): Rights {
  return { may: Object.fromEntries(PERMISSION_IDS.map(id => [id, row.may.includes(id)])) as Rights['may'], skills: row.skills, servers: row.servers, plugins: row.plugins }
}

/** How many things one line of the list names before it counts the rest. */
const NAMED = 12

function some(items: readonly Item[]): string {
  return `${items.slice(0, NAMED).map(typedItem).join(', ')}${items.length > NAMED ? ` +${items.length - NAMED}` : ''}`
}

/** `may push, pr`, `may not run`: what a member has beyond the start of its kind, and what of the start was taken from it; '' for none. */
export function moreSaid(rights: Rights, kind: 'service' | 'custom'): { more: string; less: string } {
  const { more, less } = differs(rights, kind)

  return { more: more.length === 0 ? '' : `may ${some(more)}`, less: less.length === 0 ? '' : `may not ${some(less)}` }
}

/** `refused merge 2×, web 1×`; '' for none. */
export function refusedSaid(rows: readonly RefusedRow[]): string {
  return rows.length === 0 ? '' : `refused ${rows.map(row => refusedWord(row, true)).join(', ')}`
}

/** `/crew permissions`: one line for each member, and one for whoever is hired later where the boss gave or took something for all. */
export function teamText(rows: readonly RightsRow[], hired: Readonly<Record<'service' | 'custom', Rights>>): string {
  const later = (['service', 'custom'] as const).flatMap(kind => {
    const { more, less } = moreSaid(hired[kind], kind)

    return more === '' && less === '' ? [] : [[`hired later ${kind === 'service' ? 'with' : 'without'} a repository`, more, less].filter(part => part !== '').join(' · ')]
  })
  const lines = rows.map(row => {
    const { more, less } = moreSaid(rowRights(row), row.kind)
    const said = [more, less, refusedSaid(row.refused)].filter(part => part !== '')

    return [row.name, ...(said.length === 0 ? ['nothing given'] : said)].join(' · ')
  })

  return lines.length + later.length === 0 ? 'no members' : [...lines, ...later].join('\n')
}

const ID_WIDTH = Math.max(...PERMISSION_IDS.map(id => id.length), 'plugin:<name>'.length) + 2

/** `/crew permissions <name>`: every permission with yes or no, what is assigned by name, and what was refused. */
export function memberText(row: RightsRow, more: { mode: string; now: number }): string {
  const rights = rowRights(row)
  const later = (word: string): string => (row.later.includes(word) ? ' · from its next start' : '')
  const names = (label: string, kind: Named['kind']): string => {
    const list = rights[listOf(kind)].map(name => `${name === EVERY ? 'every one' : plainName(kind === 'plugin' ? pluginName(name) : name)}${later(itemWord({ kind, name }))}`)

    return `${label}: ${list.length === 0 ? 'none' : list.join(', ')}`
  }

  return [
    [row.name, ...(row.host === '' ? [] : [`repository on ${row.host}`]), `mode ${oneLine(more.mode, 40)}`].join(' · '),
    ...CATALOG.map(one => `${rights.may[one.id] ? 'yes' : 'no '}  ${one.id.padEnd(ID_WIDTH)}${one.label}${openThrough(rights, one.id) === undefined ? '' : ' · its programs still can'}${rights.may[one.id] ? later(one.id) : ''}`),
    names('skills', 'skill'),
    names('MCP servers', 'mcp'),
    names('plugins', 'plugin'),
    ...(row.refused.length === 0 ? ['refused: nothing'] : row.refused.map(one => `refused: ${refusedWord(one)} · ${age(more.now - one.at)} ago`)),
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------
// `/crew catalog`
// ---------------------------------------------------------------------------------------------------------------

const KINDS: readonly Named['kind'][] = ['skill', 'mcp', 'plugin']
/** The most names one answer lists: the manager's model reads it too. */
const MAX_LISTED = 200

function missingLines(gear: Gear): string[] {
  return gear.missing.map(line => `not read: ${oneLine(line, 160)}`)
}

/** `/crew catalog`: every permission with its label, and how many skills, servers and plugins there are. */
export function catalogText(gear: Gear): string {
  return [
    ...CATALOG.map(one => `${one.id.padEnd(ID_WIDTH)}${one.label}${one.needs.length === 0 ? '' : ` · needs ${one.needs.join(', ')}`}${one.holds.length === 0 ? '' : ` · holds ${one.holds.join(', ')}`}`),
    ...KINDS.map(kind => `${`${kind}:<name>`.padEnd(ID_WIDTH)}${new Set(gear.items.filter(one => one.kind === kind).map(one => one.name)).size} · /crew catalog ${kind}`),
    ...missingLines(gear),
  ].join('\n')
}

function fromSaid(items: readonly GearItem[]): string {
  const first = items[0]

  if (first === undefined) return ''
  if (first.from === 'repository') return `repository of ${items.map(one => one.of ?? '').join(', ')}`
  if (first.from === 'plugin') return first.of === undefined || first.kind === 'plugin' ? 'plugin' : `plugin ${plainName(pluginName(first.of))}`

  return first.from === 'connector' ? 'claude.ai' : first.from
}

function kindOf(word: string): Named['kind'] | undefined {
  return /^skills?$/.test(word) ? 'skill' : /^(mcp|servers?)$/.test(word) ? 'mcp' : /^plugins?$/.test(word) ? 'plugin' : undefined
}

/**
 * `/crew catalog <word>`: the permissions and names that hold the word (`skill`, `mcp`, `plugin`: all of that kind;
 * `skill:ux`: of that kind with `ux` in it), each with where it comes from and who has it.
 */
export function catalogNames(gear: Gear, word: string, members: readonly { name: string; rights: Rights }[]): string {
  const typed = oneLine(word, NAME_CHARS).toLowerCase()
  const at = typed.indexOf(':')
  const kind = kindOf(typed) ?? (at < 0 ? undefined : kindOf(typed.slice(0, at)))
  const part = kindOf(typed) !== undefined ? '' : kind === undefined ? typed : typed.slice(at + 1).trim()
  const has = (one: GearItem, rights: Rights): boolean => (one.kind === 'skill' ? mayUseSkill(rights, one.name) : one.kind === 'mcp' ? mayUseServer(rights, one.name) : rights.plugins.some(id => id === EVERY || id === one.name))
  const groups = new Map<string, GearItem[]>()

  for (const one of gear.items) {
    if ((kind !== undefined && one.kind !== kind) || !`${one.name}\n${one.also ?? ''}`.toLowerCase().includes(part)) continue

    const key = `${one.kind}|${one.name}|${one.from}|${one.from === 'repository' ? '' : (one.of ?? '')}`

    groups.set(key, [...(groups.get(key) ?? []), one])
  }

  const names = [...groups.values()]
    .sort((a, b) => KINDS.indexOf(a[0]?.kind ?? 'skill') - KINDS.indexOf(b[0]?.kind ?? 'skill') || (a[0]?.name ?? '').localeCompare(b[0]?.name ?? '', 'en'))
    .flatMap(group => {
      const one = group[0]

      if (one === undefined) return []

      const who = members.filter(({ name, rights }) => has(one, rights) && (one.from !== 'repository' || group.some(item => item.of === name))).map(({ name }) => name)

      return [[fullWord({ kind: one.kind, name: one.name }), ...(one.also === undefined ? [] : [`also ${plainName(one.also)}`]), fromSaid(group), ...(who.length === 0 ? [] : [who.join(', ')])].join(' · ')]
    })
  const permissions = kind !== undefined ? [] : CATALOG.filter(one => one.id.includes(part) || one.label.toLowerCase().includes(part)).map(one => {
    const who = members.filter(({ rights }) => rights.may[one.id]).map(({ name }) => name)

    return [one.id, one.label, ...(who.length === 0 ? [] : [who.join(', ')])].join(' · ')
  })
  const lines = [...permissions, ...names.slice(0, MAX_LISTED), ...(names.length > MAX_LISTED ? [`+${names.length - MAX_LISTED}`] : [])]

  return [...(lines.length === 0 ? [`nothing with "${plainName(word)}" in its name`] : lines), ...missingLines(gear)].join('\n')
}
