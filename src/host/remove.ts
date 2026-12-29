// Taking a member's files away, and a whole crew's (PROTOCOL 20): what would be lost with them, looked at before the boss is
// asked, and the work after his yes. The office does it for a member it lets go (src/host/host.ts); for a crew any session
// does that stands outside it (hooks/register.tsx).
//
// The order is always the same. What goes is moved aside first (src/io/remove.ts), and from there on it is nobody's. Then
// what other places know of it: git's list in the boss's repository, its branches that hold nothing of their own, Claude
// Code's conversations, the registry. Then the files. Every step looks at what is there now and may be done twice, so a
// session that ended in the middle is finished by the next one.

import type { Ask } from '../core/asks'
import { isSub } from '../core/circles'
import { productNameError, seatShaped, worktreeOf } from '../core/config'
import { homeBranch } from '../core/copies'
import { withoutSeat } from '../core/harness'
import type { Harness } from '../core/harness'
import { basename, dirname, expandHome, isAbs, isUnder, join, key, resolve } from '../core/paths'
import { GONE, LOOKED_INTO, NOTE, crewTrash, deleteAsk, deletedText, goneAsk, halfAsk, inUse, isCrewTrash, isDropped, lostMore, noEnd, noLoss, sortOffice } from '../core/remove'
import type { Ended, Loss, Sorted, Unpurged } from '../core/remove'
import { parseJson } from '../core/text'
import { MANAGER } from '../core/types'
import type { CrewFile, DirEntry, Member, Modules, Sys } from '../core/types'
import { beatKey, isOpen } from '../core/window'
import { isWindowsHome, liveSessions, resolveClaude } from '../io/claude'
import type { Code } from '../io/code'
import { branchesOf, dropBranch, forgetTree, locate, sameFolder, treesIn, unsavedIn, unwatch } from '../io/git'
import { notesPaths } from '../io/notes'
import { beat, forgetCrew, held, loadCrew, lookupCrew, officePaths, registeredCrews, seatRows, storedCrews, unbeat } from '../io/office'
import { endLeftovers } from '../io/procs'
import { purge, startedIn } from '../io/purge'
import { kindOf, moveAside, plainWay, removeTree } from '../io/remove'
import type { Left } from '../io/remove'
import { readBeat } from '../io/window'
import { commonFolder, goneOffices, knownCrews } from './setup'

/** A member as its files are known by: from the roster, or of a former one what the disk still says. */
export type Who = {
  name: string
  /** The boss's repository its copy is a working tree of. */
  source?: string
  /** Where its sessions start, when that lies in the office. (A member of an office from before copies works in the boss's own folder.) */
  root?: string
  /** The member that changes Crew. */
  dev?: true
  /** A submanager: what it wrote about its module is kept when its folder goes. */
  sub?: true
  /** Where its sessions start when that is a folder of the boss's own (an office from before copies). Its conversation lies among his, and stays. */
  away?: string
  /** Files the boss had brought into its copy: he has them himself. */
  bring: readonly string[]
}

/** `crew`: its positions say whether the member is a submanager, whose text about its module is kept. */
export function whoOf(member: Member, office: string, crew?: Pick<CrewFile, 'members' | 'modules'>): Who {
  return {
    name: member.name,
    ...(member.source === undefined || member.worktree === undefined ? {} : { source: member.source }),
    ...(isUnder(office, member.root) ? { root: member.root } : { away: member.root }),
    ...(member.dev === true ? { dev: true as const } : {}),
    ...(crew !== undefined && isSub(crew, member.name) ? { sub: true as const } : {}),
    bring: member.bring ?? [],
  }
}

/**
 * A member that is off the team and still has files here: let go by an older Crew, or cut off in the middle. Undefined when
 * nothing of it is left. `modules`: the positions, which still name a submanager that is gone.
 */
export async function formerOf(sys: Sys, office: string, name: string, modules?: Modules): Promise<Who | undefined> {
  const paths = officePaths(office)
  const traces = [paths.member(name), paths.desk(name), paths.card(name), paths.cardMd(name), paths.outboxDir(name), paths.notes(name)]

  if (!(await Promise.all(traces.map(path => sys.there(path)))).includes(true)) return undefined

  const copy = worktreeOf(office, name)
  const real = await sys.real(copy)
  const at = real === undefined ? undefined : await locate(sys, copy)
  // Git asked in a folder that is no working tree any more answers for whatever repository lies above it.
  const source = real === undefined || at === undefined || 'error' in at || !sameFolder(at.top, real.path) || sameFolder(at.source, real.path) ? undefined : at.source

  return { name, ...(source === undefined ? {} : { source }), root: source === undefined ? paths.member(name) : copy, ...(modules !== undefined && Object.hasOwn(modules, name) ? { sub: true as const } : {}), bring: [] }
}

/** Whether another crew of this computer has a member of that name for that repository: they share the names of its branches. */
export async function sharedWith(sys: Sys, office: string, who: Who): Promise<boolean> {
  if (who.source === undefined) return false

  for (const other of await knownCrews(sys)) {
    if (key(other.office) === key(office)) continue

    const there = await loadCrew(sys, other.office)

    if (there.state === 'ok' && there.crew.members.some(one => one.name === who.name && one.source !== undefined && sameFolder(one.source, who.source ?? ''))) return true
  }

  return false
}

/** What a submanager wrote about its module, as it lies in its folder. A link of that name is no text of its own, and goes with the folder. */
function isModuleText(entry: DirEntry): boolean {
  return entry.kind === 'file' && entry.name === 'MODULE.md'
}

/** What would be gone for good with a member's files. Reads only. `code`: how the clone of the member that changes Crew is asked. */
export async function lossOf(sys: Sys, office: string, who: Who, more: { harness?: Harness; code?: Pick<Code, 'unfinished'> } = {}): Promise<Loss> {
  const paths = officePaths(office)
  const folder = paths.member(who.name)
  const own = more.harness === undefined ? { instructions: 0, hooks: 0 } : withoutSeat(more.harness, who.name)
  const loss: Loss = { ...noLoss(who.name), instructions: own.instructions, hooks: own.hooks, ...(who.away === undefined ? {} : { away: who.away }) }

  if (who.dev === true) {
    const open = more.code === undefined || (await sys.there(folder)) === false ? false : await more.code.unfinished(join(folder, 'code'))

    return { ...loss, unknown: open === undefined, ...(open === true ? { unreleased: true as const } : {}) }
  }

  const copy = worktreeOf(office, who.name)
  const real = (await sys.real(copy))?.path ?? copy
  const trees = who.source === undefined ? [] : await treesIn(sys, who.source, folder)
  // What lies in its folder and is nothing of Crew's or git's. What stands beside a copy no `git status` names.
  const known = ['.claude', '.keep', '.DS_Store', 'JOB.md', ...(who.source === undefined ? [] : ['repo', 'SERVICE.md'])]

  for (const place of [folder, paths.desk(who.name)]) {
    const entries = await sys.look(place)

    loss.unknown ||= entries === undefined
    if (who.sub === true && place === folder && entries?.some(isModuleText) === true) loss.moduleText = true
    loss.files.push(...(entries ?? []).filter(entry => !known.includes(entry.name) && !(who.sub === true && place === folder && isModuleText(entry)) && !(trees ?? []).some(tree => sameFolder(tree.path, join(place, entry.name)))).map(entry => `${entry.name}${entry.kind === 'dir' ? '/' : ''}`))
  }

  if (who.source === undefined) return loss

  loss.source = who.source

  // Its copy, and every other working tree of that repository that a helper of its made below its folder.
  for (const path of [copy, ...(trees ?? []).map(tree => tree.path).filter(one => !sameFolder(one, copy) && !sameFolder(one, real))]) {
    if ((await sys.there(path)) === false) continue

    const got = await unsavedIn(sys, path)
    const front = path === copy ? '' : `${key(path).slice(key(real).length - 'repo'.length)}/`

    if (got === undefined || got.partly) loss.unknown = true
    if (got === undefined) continue

    loss.changed.push(...got.changed.map(name => front + name))
    loss.ignored.push(...got.ignored.filter(name => front !== '' || !who.bring.includes(name)).map(name => front + name))
    loss.loose.push(...got.loose)
  }

  const branches = await branchesOf(sys, who.source, who.name, folder)

  if (branches === undefined || trees === undefined) loss.unknown = true

  loss.shared = branches?.shared === true || (await sharedWith(sys, office, who))
  loss.kept = loss.shared ? [] : (branches?.kept ?? [])
  loss.goes = loss.shared ? [] : (branches?.go ?? []).filter(branch => branch !== homeBranch(who.name))

  return loss
}

// ---------------------------------------------------------------------------------------------------------------
// After the yes
// ---------------------------------------------------------------------------------------------------------------

/**
 * Keeps a submanager's `MODULE.md` as `work/modules/<name>.md`, for whoever takes over and for a submanager made under that
 * name again. Before its folder goes. True also where it wrote none: what was kept of an earlier one then stays.
 */
async function keepModule(sys: Sys, office: string, name: string): Promise<boolean> {
  const paths = officePaths(office)

  // A folder that is a link is not moved either (`moveAside`), and that answer names it.
  if (!(await plainWay(sys, office, `members/${name}`))) return true

  const entries = await sys.look(paths.member(name))

  if (entries === undefined) return false
  if (!entries.some(isModuleText)) return true

  const text = await sys.read(paths.moduleText(name))

  if (text === undefined || !(await plainWay(sys, office, 'work/modules'))) return false
  if (text.trim() === '') return true

  const kept = paths.keptModule(name)
  // The text of a module of this name from before gives way to this one. What is no plain file there (a link leads
  // somewhere else) is not written through.
  if (!['nothing', 'file'].includes((await kindOf(sys, kept)) ?? '')) return false

  try {
    await sys.write(kept, text)
  } catch (error) {
    sys.log(`${kept} could not be written: ${error instanceof Error ? error.message : String(error)}`)

    return false
  }

  return true
}

/**
 * Deletes the own notes of members that are off the team, for a member that an older Crew let go: it knows no notes and left
 * them. Only names that were let go: one that a hand took out of crew.json comes back, and finds its notes. When the
 * office takes hold of its folder; a submanager that is made under such a name again must not find them. Never rejects.
 */
export async function dropFormerNotes(sys: Sys, office: string, crew: Pick<CrewFile, 'members' | 'retired'>): Promise<void> {
  try {
    const gone = new Set(crew.retired.map(one => one.name).filter(name => name !== '' && !crew.members.some(member => member.name === name)))

    for (const entry of gone.size === 0 ? [] : await sys.list(dirname(officePaths(office).notes('orders')))) if (entry.kind === 'dir' && gone.has(entry.name)) await dropFiles(sys, office, await notesOf(sys, office, entry.name))
  } catch (error) {
    sys.log(`notes of former members were not all deleted: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** A seat's own notes and the folder they lie in, the folder last. */
async function notesOf(sys: Sys, office: string, name: string): Promise<string[]> {
  const folder = officePaths(office).notes(name)

  return [...(await sys.list(folder)).filter(entry => entry.kind === 'file').map(entry => join(folder, entry.name)), folder]
}

/** The files an office keeps about a member beside its folder: its card, what its starts and its runs left, its mail, its own notes, its onboarding. Answers those that are still there. */
export async function dropSeatFiles(sys: Sys, office: string, name: string): Promise<string[]> {
  const paths = officePaths(office)
  const files = [paths.card(name), paths.cardMd(name), paths.kit(name), paths.kitSettings(name, 'run'), paths.kitSettings(name, 'window'), paths.kitCopies(name), paths.refused(name), paths.hookLog(name), paths.windowFile(name), paths.costless(name)]
  const of = async (folder: string, mine: RegExp): Promise<string[]> => (await sys.list(folder)).filter(entry => entry.kind === 'file' && mine.test(entry.name)).map(entry => join(folder, entry.name))

  files.push(...(await of(paths.openDir, new RegExp(`^${name}\\.(?:cmd|command|sh)$`))))
  files.push(...(await of(paths.outboxDir(name), /./)), paths.outboxDir(name), ...(await notesOf(sys, office, name)))

  // `<name>-<id>.md`, where an id is a tag of letters and a number: `orders-2` is another member than `orders`.
  for (const kind of ['orders', 'reports']) files.push(...(await of(join(paths.workDir('onboard'), kind), new RegExp(`^${name}-[a-z]+\\d+\\.md$`))))

  return dropFiles(sys, office, files)
}

/** Deletes these files and empty folders of an office, in this order. Answers those that are still there. */
async function dropFiles(sys: Sys, office: string, files: readonly string[]): Promise<string[]> {
  const stayed: string[] = []
  const left: string[] = []
  const open = new Map<string, boolean>()

  for (const file of files) {
    const folder = dirname(file)

    // Not through a link: what it leads to is somebody else's.
    if (!open.has(folder)) open.set(folder, await plainWay(sys, office, key(folder).slice(key(office).length + 1)))
    if (open.get(folder) !== true || !(await sys.remove(file))) stayed.push(file)
  }

  for (const file of stayed) if ((await sys.there(file)) !== false) left.push(file)

  return left
}

/** Takes the registry's rows of these seats of an office away, and with them the rows that say nothing (an older Crew left one for each conversation that lost its seat). */
async function dropRows(sys: Sys, office: string, names: ReadonlySet<string>): Promise<void> {
  try {
    for (const name of await sys.storeKeys('seat:')) {
      const row = await sys.storeGet(name).catch(() => undefined)
      const { office: at, seat } = (typeof row === 'object' && row !== null ? row : {}) as { office?: unknown; seat?: unknown }

      if (row === null || (typeof at === 'string' && key(at) === key(office) && typeof seat === 'string' && names.has(seat))) await sys.storeDrop(name)
    }

    for (const name of names) await sys.storeDrop(beatKey(office, name))
  } catch (error) {
    sys.log(`registry rows of ${office} were not all removed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** What other places know of a member whose folder was moved aside: git in the boss's repository, Claude Code. */
async function forgotten(sys: Sys, office: string, who: Who, claude: readonly string[] | undefined, end: Ended): Promise<void> {
  const folder = officePaths(office).member(who.name)

  if (who.source !== undefined) {
    const trees = await treesIn(sys, who.source, folder)

    for (const tree of trees ?? []) await forgetTree(sys, who.source, tree.path)

    const branches = await branchesOf(sys, who.source, who.name, folder)

    if (trees === undefined || branches === undefined) end.unasked.push(who.source)
    else if (!branches.shared && !(await sharedWith(sys, office, who))) {
      const kept = branches.kept.map(one => one.branch)

      for (const branch of branches.go) if (!(await dropBranch(sys, who.source, branch))) kept.push(branch)

      if (kept.length > 0) end.kept.push({ source: who.source, branches: kept })
    }
  }

  if (who.away !== undefined) end.away.push(who.away)

  // The folder its sessions started in, by its name; then its own.
  await silenced(sys, folder, who.root === undefined ? [] : [who.root], claude, end)
}

/** Takes the conversations of a folder of the office out of Claude Code's own, and of those below it where a session began: `began`, and what Claude Code's settings name. */
async function silenced(sys: Sys, folder: string, began: readonly string[], claude: readonly string[] | undefined, end: Ended): Promise<void> {
  let why: Unpurged | undefined

  for (const place of new Set([...began, ...(await startedIn(sys, folder)), folder])) {
    const got = await purge(sys, claude, place)

    if (got !== 'gone') why ??= got
  }

  if (why !== undefined) end.talks.push({ folder, gone: (await sys.there(folder)) === false, why })
}

/** What a member's trash folder says about it. */
type Note = Omit<Who, 'bring'>

/**
 * A member as a note names it. A note is a file in a folder others can write in, and what it says is acted on without a
 * question: only a name that can be a member's counts, and no folder outside the office.
 */
function noted(raw: unknown, office: string): Note | undefined {
  const { name, source, root, dev, sub, away } = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Who, unknown>>

  if (typeof name !== 'string' || !seatShaped(name)) return undefined

  return { name, ...(typeof source === 'string' && isAbs(source) ? { source } : {}), ...(typeof root === 'string' && isUnder(office, root) ? { root } : {}), ...(dev === true ? { dev: true as const } : {}), ...(sub === true ? { sub: true as const } : {}), ...(typeof away === 'string' && isAbs(away) ? { away } : {}) }
}

/** What waits in the office to be deleted: each trash folder below the office, and the member it was. */
export async function waiting(sys: Sys, office: string): Promise<{ trash: string; note: Note | undefined }[]> {
  const found: { trash: string; note: Note | undefined }[] = []

  for (const entry of await sys.list(join(office, ...GONE.split('/')))) {
    if (entry.kind === 'dir') found.push({ trash: `${GONE}/${entry.name}`, note: noted(parseJson(await sys.read(join(office, ...GONE.split('/'), entry.name, NOTE))), office) })
  }

  return found
}

/** Deletes a trash folder, its note last: by the note a deletion that was cut off, or that something in use held up, is found again. What is still there goes into `end`. */
async function emptied(sys: Sys, office: string, trash: string, end: Ended): Promise<boolean> {
  const place = join(office, ...trash.split('/'))
  let left: Left | undefined

  for (const entry of await sys.list(place)) if (entry.kind === 'dir') left = (await removeTree(sys, office, join(place, entry.name))) ?? left

  left ??= await removeTree(sys, office, place)

  if (left !== undefined) (left.unsafe === true ? end.unsafe : end.left).push(left.path)

  return left === undefined
}

/** The first place in the trash that is free for a member. */
async function freeTrash(sys: Sys, office: string, named: (n: number) => string): Promise<string> {
  for (let n = 1; ; n++) if ((await sys.there(join(office, ...named(n).split('/')))) === false) return named(n)
}

/**
 * Moves a member's folder into the trash of its office, with a note of who it was. Undefined when something of it is in use or
 * is a link: nothing has changed then, and `why` says it in words for the boss.
 */
export async function asideMember(sys: Sys, office: string, who: Who): Promise<{ trash: string } | { why: string }> {
  // Behind a link nothing is ever deleted, so nothing may be moved behind one.
  if (!(await plainWay(sys, office, GONE))) return { why: `the way to ${join(office, ...GONE.split('/'))} leads through a link, and nothing is deleted through one` }

  if (who.sub === true && !(await keepModule(sys, office, who.name))) return { why: `${officePaths(office).moduleText(who.name)} could not be kept as work/modules/${who.name}.md` }

  const trash = await freeTrash(sys, office, n => `${GONE}/${who.name}-${n}`)
  const place = join(office, ...trash.split('/'))
  const { bring: _, ...note } = who

  await sys.write(join(place, NOTE), `${JSON.stringify(note)}\n`)
  await unwatched(sys, office, who)

  const aside = await moveAside(sys, office, trash, [`members/${who.name}`, `desks/${who.name}`])

  if ('moved' in aside) return { trash }
  if (aside.stuck.length === 0) await removeTree(sys, office, place)

  const why = aside.link === true ? `${aside.refused} is a link, and what it leads to is not looked at. Delete it by hand` : inUse(who.name, isWindowsHome(sys.home ?? office), aside.refused)

  return { why: aside.stuck.length === 0 ? why : `${why}. ${aside.stuck.join(', ')} could not be put back and ${aside.stuck.length === 1 ? 'lies' : 'lie'} in ${place}: the next start of the crew puts it back` }
}

/** Ends git's own watchers of a member's working trees (`unwatch`): one of them would hold the move up. */
async function unwatched(sys: Sys, office: string, who: Who): Promise<void> {
  if (who.source === undefined) return

  // Only those git itself names: in any other folder it would answer for whatever repository lies above it.
  for (const tree of (await treesIn(sys, who.source, officePaths(office).member(who.name))) ?? []) await unwatch(sys, tree.path)
}

/** Finishes a member that was moved aside, whoever moved it: everything but its folder first, then its trash. Never rejects. */
export async function finishMember(sys: Sys, office: string, trash: string, who: Who, claude: readonly string[] | undefined): Promise<Ended> {
  const end = noEnd()
  const paths = officePaths(office)

  try {
    // Some program wrote to the old place again after the move: it goes the same way, or git would not forget the copy.
    if ((await Promise.all([paths.member(who.name), paths.desk(who.name)].map(place => sys.there(place)))).includes(true)) await moveAside(sys, office, await freeTrash(sys, office, n => `${trash}/again-${n}`), [`members/${who.name}`, `desks/${who.name}`])

    end.left.push(...(await dropSeatFiles(sys, office, who.name)))
    await forgotten(sys, office, who, claude, end)
    await dropRows(sys, office, new Set([who.name]))

    // The folder of the trash goes with the last one in it.
    if (await emptied(sys, office, trash, end)) await sys.remove(join(office, ...GONE.split('/')))

    for (const place of [paths.member(who.name), paths.desk(who.name)]) if ((await sys.there(place)) === true) end.left.push(place)
  } catch (error) {
    sys.log(`${who.name} could not be finished: ${error instanceof Error ? error.message : String(error)}`)
    end.left.push(join(office, ...trash.split('/')))
  }

  return end
}

// ---------------------------------------------------------------------------------------------------------------
// A whole crew
// ---------------------------------------------------------------------------------------------------------------

export type Doomed = { product: string; office: string; crew: CrewFile; who: Who[]; sorted: Sorted; losses: Loss[]; shared: boolean; claude: string[] | undefined; ids: string[] }

/** What the session that asks stands in and was loaded from, and what `code` is for (`lossOf`). */
export type Asker = { cwd: string; places: readonly string[]; code?: Pick<Code, 'unfinished'> }

async function listsOf(sys: Sys, office: string): Promise<Record<string, DirEntry[]> | { closed: string }> {
  const lists: Record<string, DirEntry[]> = {}

  for (const name of LOOKED_INTO) {
    const entries = await sys.look(name === '' ? office : join(office, ...name.split('/')))

    if (entries === undefined) return { closed: name === '' ? office : join(office, ...name.split('/')) }

    lists[name] = entries
  }

  return lists
}

/** The offices a word can mean: every crew of that name this computer knows (two may have one name), or the folder it names. */
async function officesOf(sys: Sys, target: string, cwd: string): Promise<string[]> {
  const real = async (folder: string): Promise<string> => (await sys.real(folder))?.path ?? folder

  if (/[\\/~]/.test(target) || isAbs(target)) return [await real(resolve(cwd, expandHome(target, sys.home)))]

  const row = await lookupCrew(sys, target)
  const found: string[] = []

  for (const folder of [...(row === undefined ? [] : [row]), ...(await knownCrews(sys)).filter(one => one.name === target).map(one => one.office)]) {
    const at = await real(folder)

    if (!found.some(one => sameFolder(one, at))) found.push(at)
  }

  return found
}

/** What he can name after `/crew delete`: the crews this computer knows, and the folders that are not there any more. */
export async function crewsText(sys: Sys): Promise<string> {
  const crews = (await knownCrews(sys)).map(one => `${one.name} (${one.office})`)
  const gone = await goneOffices(sys)

  return `${crews.length === 0 ? '' : ` · crews: ${crews.join(' · ')}`}${gone.length === 0 ? '' : ` · not there any more: ${gone.join(' · ')} · /crew delete <folder> clears up what is left`}`
}

/** How a crew is called in a command that is to reach this folder: by its name where that leads here and nowhere else, else by the folder. */
export async function callFor(sys: Sys, office: string, name: string | undefined): Promise<string> {
  const offices = name === undefined ? [] : await officesOf(sys, name, office)

  return name !== undefined && offices.length === 1 && sameFolder(offices[0] ?? '', (await sys.real(office))?.path ?? office) ? name : office
}

/** Whether a word is the name of a crew this computer knows. */
export async function isCrewName(sys: Sys, name: string): Promise<boolean> {
  return !/[\\/~]/.test(name) && (await officesOf(sys, name, '/')).length > 0
}

/**
 * What is left of a crew: a deletion was cut off (`trash`: the folder its parts lie in), or its folder is not there any more
 * (`gone`). `known`: the registry of this computer names the folder, so a deletion that was cut off was begun here.
 */
export type Half = { product: string; office: string; trash: string; known: boolean; gone?: true }

/** The question before that is finished. Undefined where he said yes to it already: it was begun here, and only cut off. */
export function halfQuestion(half: Half): Ask | undefined {
  return half.gone === true ? goneAsk(half.product, half.office) : half.known ? undefined : halfAsk(half.product, half.office)
}

async function registered(sys: Sys, office: string): Promise<boolean> {
  for (const folder of [...Object.values(await storedCrews(sys)), ...(await registeredCrews(sys))]) if (sameFolder((await sys.real(folder))?.path ?? folder, office)) return true

  return (await sys.storeGet(`office:${key(office)}`).catch(() => undefined)) !== undefined || (await seatRows(sys, office)).length > 0
}

/**
 * Looks at a crew before it is deleted. `error`: why it is not, one line. `here`: the session that asks stands in it. `half`: only
 * something is left of it. Changes nothing.
 */
export async function lookAtCrew(sys: Sys, target: string, asker: Asker): Promise<{ doomed: Doomed } | { half: Half } | { here: string } | { error: string }> {
  const [office, second] = await officesOf(sys, target, asker.cwd)
  const named = productNameError(target) === undefined ? target : undefined

  if (office !== undefined && second !== undefined) return { error: `more than one crew is called ${target}: ${(await officesOf(sys, target, asker.cwd)).join(' · ')} · type /crew delete <folder>` }

  const missing = async (): Promise<{ error: string }> => ({ error: `no crew ${target}${await crewsText(sys)}` })

  if (office === undefined) return missing()

  // Deleted by hand, or the disk it lies on is not there: he is asked, and the question names the folder.
  if ((await sys.there(office)) === false) return (await registered(sys, office)) ? { half: { product: named ?? basename(office), office, trash: '', known: true, gone: true } } : missing()

  // An office in the home folder has its state where Crew keeps what all crews share: the registry, and his changes to Crew.
  const common = await commonFolder(sys)

  if (common !== undefined && (isUnder(office, common) || isUnder(common, office))) return { error: `${office} holds what all your crews share (${common}) · nothing was deleted` }

  for (const place of asker.places) {
    const real = (await sys.real(place))?.path

    if (isUnder(office, place) || (real !== undefined && isUnder(office, real))) return { here: office }
  }

  const lists = await listsOf(sys, office)

  if ('closed' in lists) return { error: `${String(lists.closed)} cannot be looked into · nothing was deleted` }

  const there = await loadCrew(sys, office)
  const trash = (lists[''] ?? []).find(entry => entry.kind === 'dir' && isCrewTrash(entry.name))?.name

  if (there.state === 'none') {
    if (trash === undefined) return { error: `no crew at ${office}` }

    return { half: { product: named ?? productIn(parseJson(await sys.read(join(office, trash, NOTE)))) ?? basename(office), office, trash, known: await registered(sys, office) } }
  }

  if (there.state === 'broken') return { error: `${there.path} cannot be read · nothing was deleted` }

  const { crew } = there
  const { product } = crew
  const now = await sys.now()

  if (await held(sys, office, '', now)) return { error: `${product} is open in another terminal or in the background, or was closed less than a minute ago · close it, then type this again` }

  for (const { name } of crew.members) if (isOpen(await readBeat(sys, office, name), now)) return { error: `the window of ${name} is open · close it, then type this again` }

  const rows = await seatRows(sys, office)
  const ids = [...new Set([crew.manager.sessionId, ...crew.members.map(one => one.sessionId), ...rows.flatMap(row => [row.id, ...row.from])])].filter(id => id !== '')
  const claude = await resolveClaude(sys, crew)
  // Without a `claude` on this computer nobody has a conversation open.
  const live = claude === undefined ? [] : await liveSessions(sys, claude)

  if (live === undefined) return { error: `nobody could say whether a conversation of ${product} is open · nothing was deleted · type this again` }
  if (live.some(id => ids.includes(id))) return { error: `a conversation of ${product} is still open in a terminal or in the background (claude agents lists them) · close it, then type this again` }

  const present = crew.members.map(one => whoOf(one, office, crew))
  const former: Who[] = []
  // A fire that was cut off: what its note says is the only thing that still knows the repository.
  const cut = (await waiting(sys, office)).flatMap(one => one.note ?? [])

  for (const name of new Set([...cut.map(one => one.name), ...crew.retired.map(one => one.name)])) {
    if (present.some(one => one.name === name)) continue

    const note = cut.find(one => one.name === name)
    const who = note === undefined ? await formerOf(sys, office, name, crew.modules) : { ...note, bring: [] }

    if (who !== undefined) former.push(who)
  }

  const who = [...present, ...former]
  const sorted = sortOffice(product, [...present.map(one => one.name), ...crew.retired.map(one => one.name)], lists)

  if (sorted.links.length > 0) return { error: `${sorted.links.join(', ')} in ${office} ${sorted.links.length === 1 ? 'is a link' : 'are links'}, and what a link leads to is not looked at · delete it by hand first · nothing was deleted` }

  const losses: Loss[] = []

  for (const one of who) {
    const loss = await lossOf(sys, office, one, asker.code === undefined ? {} : { code: asker.code })

    // Its folder lies in the trash: what is not committed there was not looked at.
    losses.push(cut.some(note => note.name === one.name) && present.some(member => member.name === one.name) ? { ...loss, unknown: true } : loss)
  }

  const { book } = notesPaths(office)
  const shared = (await sys.list(book('shared', ''))).length + (await sys.list(book('decision', ''))).length > 0

  return { doomed: { product, office, crew, who, sorted, losses, shared, claude, ids } }
}

export function crewAsk(doomed: Doomed): Ask {
  const { product, office, crew, sorted, losses, shared } = doomed

  return deleteAsk({ product, office, team: crew.members.filter(one => one.dev !== true).map(one => one.name), losses, parts: sorted.parts, others: sorted.others, shared })
}

/** What a second look has that the boss was not told of. */
export function changedSince(before: Doomed, now: Doomed): boolean {
  return now.losses.some(loss => lostMore(before.losses.find(one => one.name === loss.name) ?? noLoss(loss.name), loss)) || now.sorted.parts.some(part => /^(?:members|desks)\//.test(part) && !before.sorted.parts.includes(part) && !before.sorted.parts.includes(part.split('/')[0] ?? ''))
}

type CrewNote = { product: string; who: Who[] }

/** The crew's name as its note has it, when it can be one. */
function productIn(note: unknown): string | undefined {
  const { product } = (typeof note === 'object' && note !== null ? note : {}) as { product?: unknown }

  return typeof product === 'string' && productNameError(product) === undefined ? product : undefined
}

/** Moves parts of an office into a trash folder of their own, its note first. `why`: a part could not be moved, and everything is back. */
async function asideCrew(sys: Sys, office: string, note: CrewNote, parts: readonly string[]): Promise<{ trash: string } | { why: string }> {
  const trash = await freeTrash(sys, office, crewTrash)
  const place = join(office, trash)

  await sys.write(join(place, NOTE), `${JSON.stringify(note)}\n`)

  for (const one of note.who) await unwatched(sys, office, one)

  const aside = await moveAside(sys, office, trash, parts)

  if ('moved' in aside) return { trash }
  if (aside.stuck.length === 0) await removeTree(sys, office, place)

  const why = aside.link === true ? `${aside.refused} is a link, and what it leads to is not looked at. Delete it by hand` : inUse(note.product, isWindowsHome(sys.home ?? office), aside.refused)

  return { why: `${why}, then type this again${aside.stuck.length === 0 ? '' : `. ${aside.stuck.join(', ')} could not be put back and ${aside.stuck.length === 1 ? 'lies' : 'lie'} in ${place}`}` }
}

/** Deletes a crew he said yes to. Answers the line he reads. Never rejects. */
export async function deleteCrew(sys: Sys, doomed: Doomed, nonce: string): Promise<string> {
  const { product, office, sorted, who, claude, ids } = doomed

  try {
    if ((await beat(sys, office, nonce, await sys.now())) !== 'mine') return `${product} was opened meanwhile · nothing was deleted`

    await endLeftovers(sys, ids)

    const aside = await asideCrew(sys, office, { product, who }, sorted.parts)

    if ('why' in aside) {
      await unbeat(sys, office, nonce)

      return `${product} is not deleted: ${aside.why} · nothing was deleted`
    }

    return await finished(sys, { product, office, who, claude, nonce, others: sorted.others })
  } catch (error) {
    return `${product} is not deleted whole: ${error instanceof Error ? error.message : String(error)} · /crew delete ${product} goes on`
  }
}

/** Finishes what is left of a crew. Looked at once more first: another command may have put it back, or taken it away, since. Never rejects. */
export async function resumeDelete(sys: Sys, half: Half, nonce: string): Promise<string> {
  const { office, trash } = half
  const changed = `${half.product} changed meanwhile · nothing was deleted · type this again`

  try {
    const claude = await resolveClaude(sys, { claudePath: null })

    if (half.gone === true) {
      if ((await sys.there(office)) !== false) return changed

      // Whose folders they were is known from the registry alone, and which repositories they worked for from nowhere.
      const names = [...new Set((await seatRows(sys, office)).map(row => row.seat))].filter(name => name !== MANAGER && seatShaped(name))

      return await finished(sys, { product: half.product, office, who: names.map(name => ({ name, root: worktreeOf(office, name), bring: [] })), claude, nonce, blind: true })
    }

    if ((await loadCrew(sys, office)).state !== 'none') return changed

    const note = parseJson<Partial<Record<keyof CrewNote, unknown>>>(await sys.read(join(office, trash, NOTE)))
    const who = (Array.isArray(note?.who) ? note.who : []).flatMap(one => noted(one, office) ?? []).map(one => ({ ...one, bring: [] }))
    const product = productIn(note) ?? half.product
    const lists = await listsOf(sys, office)

    if ('closed' in lists) return `${String(lists.closed)} cannot be looked into · type this again`

    // Without its note nothing in the folder can be told from his own files: only the trash goes. What is still in its
    // place is moved into a trash of its own: a part of the same name may lie in the first one.
    const parts = note === undefined ? [] : sortOffice(product, who.map(one => one.name), lists).parts

    if (parts.length > 0) {
      const aside = await asideCrew(sys, office, { product, who }, parts)

      if ('why' in aside) return `${product} is not deleted whole: ${aside.why}`
    }

    return await finished(sys, { product, office, who, claude, nonce })
  } catch (error) {
    return `${half.product} is not deleted whole: ${error instanceof Error ? error.message : String(error)} · /crew delete ${half.product} goes on`
  }
}

/** The rest of a deletion, once everything of Crew's lies in the trash. `others`: what was found that is not Crew's, for the answer. `blind`: the folder was gone before. */
async function finished(sys: Sys, input: { product: string; office: string; who: readonly Who[]; claude: string[] | undefined; nonce: string; others?: readonly string[]; blind?: true }): Promise<string> {
  const { product, office, who, claude, nonce, blind } = input
  const end: Ended = { ...noEnd(), ...(blind === undefined ? {} : { blind }) }

  for (const one of who) await forgotten(sys, office, one, claude, end)

  await silenced(sys, join(office, 'manager'), [], claude, end)
  await dropRows(sys, office, new Set([MANAGER, ...who.map(one => one.name)]))

  // Also one that an earlier try left behind.
  for (const entry of await sys.list(office)) if (entry.kind === 'dir' && isCrewTrash(entry.name)) await emptied(sys, office, entry.name, end)

  const names = async (): Promise<DirEntry[]> => (await sys.list(office)).filter(entry => !isCrewTrash(entry.name))

  // Only an empty folder goes. What is left in it now is his, but for what the system drops there while somebody looks at it.
  if ((await names()).every(isDropped)) for (const entry of await names()) await sys.remove(join(office, entry.name))

  await sys.remove(office)

  const there = (await names()).map(entry => `${entry.name}${entry.kind === 'dir' ? '/' : ''}`)
  const others = there.length === 0 ? [] : (input.others ?? there)

  end.late.push(...there.filter(name => !others.some(one => one.startsWith(name))).map(name => join(office, name.replace(/\/$/, ''))))

  const done = end.left.length === 0 && end.unsafe.length === 0

  if ((await sys.there(office)) === false) {
    if (claude !== undefined) await purge(sys, claude, office)
    if (sys.home !== undefined && key(dirname(office)) === key(join(sys.home, 'crew'))) await sys.remove(dirname(office))
  } else if (there.length === 0 && done) end.empty = office

  // The name goes last: until everything is gone, `/crew delete <name>` finds its way back here.
  if (done) await forgetCrew(sys, office)

  await unbeat(sys, office, nonce)
  if (done) await sys.storeDrop(`office:${key(office)}`)

  return deletedText(product, end, others, office)
}
