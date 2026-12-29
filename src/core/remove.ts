// A member that is let go with its files, and a crew that is deleted (PROTOCOL 20): what in an office folder is Crew's
// and what is somebody else's, what would be lost, whether a plan of Claude Code's `purge` stays within a folder, and
// every text the boss reads about it. Pure: nothing is looked at or deleted here (src/io/remove.ts, src/host/remove.ts).

import type { Ask } from './asks'
import { gaveOf, leadName, membersOf } from './circles'
import { branchPrefix, shownName, sortUntracked } from './copies'
import { safeLine } from './harness'
import { isUnder, join, key } from './paths'
import { ONBOARD } from './types'
import type { CrewFile, DirEntry, Ledger } from './types'

// ---------------------------------------------------------------------------------------------------------------
// What is Crew's in an office folder
// ---------------------------------------------------------------------------------------------------------------

/** Where the folders of members that were let go wait to be deleted, below the office: `.crew/gone/<name>-<n>/`. */
export const GONE = '.crew/gone'
/** What was let go and by which name, beside its folder. */
export const NOTE = 'note.json'

/** The folder a crew's parts are moved into before they are deleted, directly in the office folder. */
export function crewTrash(n: number): string {
  return `.crew-gone-${n}`
}

export function isCrewTrash(name: string): boolean {
  return /^\.crew-gone-\d+$/.test(name)
}

/** What a system drops into any folder somebody looks into. Nobody misses it. */
const DROPPED: ReadonlySet<string> = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
const KEEP = '.keep'

export function isDropped(entry: DirEntry): boolean {
  return entry.kind === 'file' && DROPPED.has(entry.name)
}

/** The folders of an office that are looked into to tell Crew's files from others: below the office, with `/`. */
export const LOOKED_INTO = ['', 'members', 'desks', 'cards', 'work', 'work/modules', 'manager', 'manager/.claude'] as const

export type Sorted = {
  /** What is moved away, below the office with `/`: `crew.json` and its copy first, a folder whole where nothing in it is somebody else's. */
  parts: string[]
  /** What is not Crew's and stays; a folder ends in `/`. */
  others: string[]
  /** Places of Crew's that are links: what they lead to is not looked at, so nothing can be said about it. */
  links: string[]
}

/**
 * Tells what Crew made in an office folder from what it did not. `names`: every member, present and former. `lists`: what
 * lies in each folder of `LOOKED_INTO` that is there.
 */
export function sortOffice(product: string, names: readonly string[], lists: Readonly<Record<string, readonly DirEntry[]>>): Sorted {
  const known = new Set(names)
  const script = /^(?:open-(.+)|crew-back)\.(?:cmd|command|sh)$/
  const inside: Record<string, (entry: DirEntry) => boolean> = {
    members: entry => entry.kind === 'dir' && known.has(entry.name),
    desks: entry => entry.kind === 'dir' && known.has(entry.name),
    cards: entry => entry.kind === 'file' && /^(.+)\.(?:json|md)$/.test(entry.name) && (known.has(entry.name.replace(/\.(?:json|md)$/, '')) || /^manager\./.test(entry.name)),
    // Below `modules` the office keeps one text for each submanager that is gone.
    work: entry => entry.kind === 'dir' && (/^(?:W-\d+|onboard)$/.test(entry.name) || (entry.name === 'modules' && (lists['work/modules'] ?? []).every(one => one.kind === 'file' && (DROPPED.has(one.name) || (one.name.endsWith('.md') && known.has(one.name.slice(0, -3))))))),
    // Claude Code writes that one file there when the boss says yes for good to a tool of the manager's.
    manager: entry => entry.kind === 'dir' && entry.name === '.claude' && (lists['manager/.claude'] ?? []).every(one => one.kind === 'file' && one.name === 'settings.local.json'),
  }
  const files: string[] = []
  const folders: string[] = []
  const others: string[] = []
  const links: string[] = []
  const named = (path: string, entry: DirEntry): string => `${path}${entry.kind === 'dir' ? '/' : ''}`

  for (const entry of lists[''] ?? []) {
    const { name, kind } = entry
    const mine = inside[name]

    if (mine !== undefined || name === '.crew') {
      if (kind === 'other') links.push(name)
      else if (kind === 'file') others.push(name)
      else if (mine === undefined) folders.push(name)
      else {
        const children = lists[name] ?? []
        const alien = children.filter(child => !mine(child) && !(child.kind === 'file' && (child.name === KEEP || DROPPED.has(child.name))))

        links.push(...alien.filter(child => child.kind === 'other' && known.has(child.name) && name !== 'cards').map(child => `${name}/${child.name}`))

        if (alien.length === 0) folders.push(name)
        else {
          folders.push(...children.filter(child => !alien.includes(child)).map(child => `${name}/${child.name}`))
          others.push(...alien.map(child => named(`${name}/${child.name}`, child)))
        }
      }
    } else if (kind === 'dir' && isCrewTrash(name)) {
      continue
    } else if (kind === 'file' && (name === 'harness.json' || name === 'ARCHITECTURE.md' || DROPPED.has(name) || (script.test(name) && (script.exec(name)?.[1] ?? product) === product))) {
      files.push(name)
    } else if (!(kind === 'file' && (name === 'crew.json' || name === 'crew.bak.json'))) {
      others.push(named(name, entry))
    }
  }

  // The copy goes before the file: a crew is read from its copy when the file is not there.
  const books = ['crew.bak.json', 'crew.json'].filter(name => (lists[''] ?? []).some(entry => entry.name === name && entry.kind === 'file'))

  return { parts: [...books, ...files, ...folders], others, links }
}

// ---------------------------------------------------------------------------------------------------------------
// What would be lost
// ---------------------------------------------------------------------------------------------------------------

/** A branch of the member's that stays in the boss's repository, and how many of its commits are nowhere else (undefined where git did not say). */
export type Kept = { branch: string; commits?: number }

/** `where` of commits in a member's folder that is a clone of its own, no working tree of the boss's repository. No submodule can have that name. */
export const OWN_CLONE = '.'

/** What goes with a member and would be missed, as it was looked at. */
export type Loss = {
  name: string
  /** The boss's repository it works for; absent for a member without one. */
  source?: string
  /** Files it changed or made and did not commit, as git names them. */
  changed: string[]
  /** What git is told to ignore. A file that was brought from the boss's own folder is not among them. */
  ignored: string[]
  /** Commits that no branch, no remote branch and no tag holds; `where`: a submodule's name, `''` for the copy itself. */
  loose: { where: string; commits: number }[]
  /** What lies in its folder and is not what Crew or git put there: for a member without a repository all but its job, else what stands beside its copy. */
  files: string[]
  /** Something could not be asked: git does not know the copy any more, a folder could not be listed. */
  unknown: boolean
  /** Its branches that stay. */
  kept: Kept[]
  /** Its branches that go, since their commits are also elsewhere: a name he may still know. Not the one its copy was parked on. */
  goes: string[]
  /** Every branch of that name stays, since somebody else uses the same names; `kept` and `goes` are empty then. */
  shared: boolean
  /** The boss's own instructions and hooks that name this member alone. */
  instructions: number
  hooks: number
  /** The member that changes Crew has work in its clone that was never released. */
  unreleased?: true
  /** A submanager has written about its module: that text does not go with its folder. */
  moduleText?: true
  /** Where it works when that is no folder of the office (an office from before copies): its conversation lies there, among the boss's own, and stays. */
  away?: string
}

export function noLoss(name: string): Loss {
  return { name, changed: [], ignored: [], loose: [], files: [], unknown: false, kept: [], goes: [], shared: false, instructions: 0, hooks: 0 }
}

/** What a second look names that the first one did not: then the boss is asked again. Less than before is no news. */
export function lostMore(before: Loss, now: Loss): boolean {
  const more = (a: readonly string[], b: readonly string[]): boolean => b.some(one => !a.includes(one))
  const loose = (loss: Loss): string[] => loss.loose.map(one => `${one.where}|${one.commits}`)

  return more(before.changed, now.changed) || more(before.ignored, now.ignored) || more(before.files, now.files) || more(loose(before), loose(now)) || (now.unknown && !before.unknown) || (now.unreleased === true && before.unreleased !== true)
}

/** How many names one line shows. */
const SHOWN = 6

/** A name somebody else gave a file, a branch or a submodule, as it may stand in a question: one line, with nothing in it that shows nothing or turns the text around it. A name that could write a line of its own could say that nothing is lost. */
function shown(name: string): string {
  return safeLine(shownName(name)) || '?'
}

/** `c.txt, src/x.ts +4 more`: files before folders, names that look like settings first. */
function some(names: readonly string[]): string {
  const sorted = sortUntracked(names.map(shown))

  return `${sorted.slice(0, SHOWN).join(', ')}${sorted.length > SHOWN ? ` +${sorted.length - SHOWN} more` : ''}`
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** What is lost for good, a part each, in the words of a line that begins with it. Empty: nothing the boss would miss. */
function lostParts(loss: Loss): string[] {
  const parts: string[] = []
  const inCopy = loss.loose.filter(one => one.where === '').reduce((sum, one) => sum + one.commits, 0)

  if (loss.unknown) parts.push('What is not committed is not known.')
  if (loss.changed.length > 0) parts.push(`Not committed, will be lost: ${some(loss.changed)}`)
  if (loss.ignored.length > 0) parts.push(`Ignored by git, lost too: ${some(loss.ignored)}`)
  if (inCopy > 0) parts.push(`On no branch, will be lost: ${count(inCopy, 'commit')}`)
  for (const { where, commits } of loss.loose) if (where !== '') parts.push(`Only in its ${where === OWN_CLONE ? 'own clone' : `submodule ${shown(where)}`}, will be lost: ${count(commits, 'commit')}`)
  if (loss.files.length > 0) parts.push(`In its folder, will be lost: ${some(loss.files)}`)
  if (loss.unreleased === true) parts.push('Changes to Crew that were not released will be lost.')

  return parts
}

/** The line about a branch that stays. */
function keptLine({ branch, commits }: Kept, where: string): string {
  return `Branch ${shown(branch)} stays in ${where}${commits === undefined || commits === 0 ? '.' : `: ${count(commits, 'commit')} ${commits === 1 ? 'is' : 'are'} only there.`}`
}

/** The line about branches that go though no commit is lost with them. */
function goesLines({ goes }: Loss): string[] {
  if (goes.length === 0) return []

  return [goes.length === 1 ? `Branch ${some(goes)} goes: its commits are also elsewhere.` : `These branches go, their commits are also elsewhere: ${some(goes)}`]
}

function keptLines(loss: Loss, where: string): string[] {
  if (loss.shared) return [`The branches ${branchPrefix(loss.name)}… stay in ${where}: somebody else works on one of them.`]

  return [...loss.kept.slice(0, SHOWN).map(one => keptLine(one, where)), ...(loss.kept.length > SHOWN ? [`${loss.kept.length - SHOWN} more of its branches stay there.`] : [])]
}

/** The label that lets a member of the team go; of one that is off it already the label is `Delete`. */
export const FIRE = 'Fire'

/** What changes hands when a submanager goes: its members, the open orders it gave, and the work items it has an order in itself. */
export type HandedOn = { to: string; team: string[]; gave: { seat: string; work: string }[]; part: string[] }

/** What `to`, the manager or another submanager, takes over from the submanager `name`. */
export function handedOn(crew: Pick<CrewFile, 'members' | 'modules'>, ledger: Pick<Ledger, 'open'>, name: string, to: string): HandedOn {
  return {
    to,
    team: membersOf(crew, name),
    gave: gaveOf(ledger, name).flatMap(item => (item.work === undefined ? [] : [{ seat: item.to, work: item.work }])),
    part: ledger.open.flatMap(item => (item.kind === 'order' && item.to === name && item.work !== undefined && item.work !== ONBOARD ? [item.work] : [])),
  }
}

/** `payments, invoices +3 more`, in the order they were given. */
function firstOf(names: readonly string[]): string {
  return `${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ` +${names.length - SHOWN} more` : ''}`
}

function handedLines(name: string, { to, team, gave, part }: HandedOn, text: boolean): string[] {
  const over = leadName(to)

  return [
    team.length === 0 ? 'Nobody stands under it.' : `${over === to ? to : 'The manager'} takes over: ${firstOf(team)}.`,
    ...(gave.length === 0 ? [] : [`Open work it gave goes to ${over} too: ${firstOf(gave.map(one => `${one.seat} on ${one.work}`))}.`]),
    ...(part.length === 0 ? [] : [team.length + gave.length === 0 ? `Its own part in ${firstOf(part)} goes to ${over}.` : `So does its own part in ${firstOf(part)}.`]),
    `The notes and decisions of its module stay${text ? `, and its MODULE.md as work/modules/${name}.md` : ''}.`,
  ]
}

/**
 * The question before a member is let go. `working`: a run of it is under way. `former`: it is off the team already and only
 * its files are left. `handed`: it is a submanager, and this is what somebody else takes over.
 */
export function fireAsk(loss: Loss, opts: { working?: boolean; former?: boolean; handed?: HandedOn } = {}): Ask {
  const { name, source } = loss
  const own = [...(loss.instructions > 0 ? [count(loss.instructions, 'instruction')] : []), ...(loss.hooks > 0 ? [count(loss.hooks, 'hook')] : [])]
  const lines = [
    opts.former === true ? `${name} was fired before. Delete what is left of it. Are you sure?` : `Fire ${name} and delete its files. Are you sure?`,
    source !== undefined ? `This deletes its copy of ${source}, its notes, its card and its conversation.` : loss.away !== undefined ? `This deletes its folder, its notes and its card. Its conversation stays: it lies with yours of ${loss.away}.` : 'This deletes its folder, its notes, its card and its conversation.',
    ...(opts.handed === undefined ? [] : handedLines(name, opts.handed, loss.moduleText === true)),
    ...(own.length > 0 ? [`Your ${own.join(' and ')} for ${name} alone ${loss.instructions + loss.hooks === 1 ? 'goes' : 'go'} too.`] : []),
    ...(opts.working === true ? ['It is at work now. What it is doing will be lost.'] : []),
    ...lostParts(loss),
    ...keptLines(loss, 'your repository'),
    ...goesLines(loss),
    ...(source === undefined && loss.away === undefined ? [] : ['Your own folder is not touched.']),
  ]

  return { question: lines.join('\n'), yes: opts.former === true ? 'Delete' : FIRE, no: 'Cancel' }
}

/** How many members the question about a crew has a line for. */
const MEMBERS = 8

/** The question before a crew is deleted. `team`: the present members of the boss's own. `parts`: what of Crew's lies there (`sortOffice`). `shared`: the crew has shared notes or decisions. */
export function deleteAsk(input: { product: string; office: string; team: readonly string[]; losses: readonly Loss[]; parts: readonly string[]; others: readonly string[]; shared?: boolean }): Ask {
  const { product, office, team, losses, parts, others, shared = false } = input
  const has = (name: string): boolean => parts.some(part => part === name || part.startsWith(`${name}/`))
  const what = [
    team.length === 0 ? 'no members' : `${count(team.length, 'member')} (${team.slice(0, 2 * SHOWN).join(', ')}${team.length > 2 * SHOWN ? ` +${team.length - 2 * SHOWN} more` : ''}), their copies and notes`,
    ...(shared ? ['the shared notes and decisions'] : []),
    has('manager') && losses.every(loss => loss.away === undefined) ? 'all conversations' : 'the conversations that began in this folder',
    ...(has('ARCHITECTURE.md') ? ['ARCHITECTURE.md'] : []),
    ...(has('work') ? ['the work texts'] : []),
    ...(has('harness.json') ? ['your instructions and hooks'] : []),
    'the cost history',
  ]
  // One line for each member that has something to say: a crew of ten must not push the answers off the screen.
  const missed = losses.map(loss => ({ name: loss.name, parts: [...lostParts(loss), ...keptLines(loss, 'your repository')] })).filter(one => one.parts.length > 0)
  const small = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1).replace(/\.$/, '')
  const lines = [
    `Delete the crew ${product} and all its files. Are you sure?`,
    `This deletes ${office}: ${what.join(', ')}.`,
    ...missed.slice(0, MEMBERS).map(one => `${one.name} · ${one.parts.map(small).join(' · ')}`),
    ...(missed.length > MEMBERS ? [`More members with something that will be lost, or a branch that stays: ${missed.slice(MEMBERS).map(one => one.name).join(', ')}`] : []),
    ...(losses.some(loss => loss.goes.length > 0) ? ['Branches of members whose commits are also elsewhere go too.'] : []),
    ...(others.length > 0 ? [`Other files in this folder stay: ${some(others)}`] : []),
    'Your own folders and branches are not touched.',
  ]

  return { question: lines.join('\n'), yes: 'Delete', no: 'Cancel' }
}

/** The question before a deletion goes on that nobody began on this computer: a folder that says of itself that it is one. */
export function halfAsk(product: string, office: string): Ask {
  return { question: `Delete what is left of the crew ${product} in ${office}. Are you sure?`, yes: 'Delete', no: 'Cancel' }
}

/** The question about a crew whose folder is not there any more: deleted by hand, or on a disk that is not connected, which is why it names the folder first. */
export function goneAsk(product: string, office: string): Ask {
  return { question: `The folder of the crew ${product} is not there: ${office}\nDelete what is left of it, its conversations and what Crew has noted? Are you sure?`, yes: 'Delete', no: 'Cancel' }
}

// ---------------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------------

/** Why a conversation is still there: no `claude` that knows the command, a plan that names other things too, an error. */
export type Unpurged = 'unknown' | 'mixed' | 'failed'

/** How a deletion ended. */
export type Ended = {
  /** Branches that stayed, by the repository they are in. */
  kept: { source: string; branches: string[] }[]
  /** What could not be deleted: whole paths. */
  left: string[]
  /** What was not tried: this computer did not show that a link goes without what it leads to (src/io/remove.ts, `trial`). */
  unsafe: string[]
  /** Folders whose conversations Claude Code still has. `gone`: the folder is not there any more, so its command names nothing but them. */
  talks: { folder: string; gone: boolean; why: Unpurged }[]
  /** Folders of the boss's in which a member worked: its conversation stays among his own. */
  away: string[]
  /** Repositories whose git could not be asked: its list may still name a copy that is gone. */
  unasked: string[]
  /** Nobody knows any more which repositories they were: the folder with the books was gone already. */
  blind?: true
  /** The office folder, when it is empty and could not be deleted: some program stands in it. */
  empty?: string
  /** What some program wrote into the office folder again after everything was moved away. */
  late: string[]
}

export function noEnd(): Ended {
  return { kept: [], left: [], unsafe: [], talks: [], away: [], unasked: [], late: [] }
}

/** The rest of an answer: what stayed and why, each part with ` · ` in front. `again`: the command that tries once more. */
export function endText(end: Ended, again: string): string {
  const quoted = (path: string): string => (/[\s\\]/.test(path) ? `"${path}"` : path)
  const talk = ({ folder, gone, why }: Ended['talks'][number]): string => {
    if (!gone) return `the conversations of ${folder} are still there`
    if (why === 'unknown') return `a conversation is still there. A newer Claude Code deletes it: claude purge ${quoted(folder)}`
    if (why === 'mixed') return `a conversation is still there. What would delete it names other things too, so look first: claude purge ${quoted(folder)} --dry-run`

    return `a conversation is still there: claude purge ${quoted(folder)}`
  }

  return [
    ...end.kept.filter(one => one.branches.length > 0).map(({ source, branches }) => `${branches.length === 1 ? 'branch' : 'branches'} ${some(branches)} ${branches.length === 1 ? 'stays' : 'stay'} in ${source}`),
    ...end.unasked.map(source => `git in ${source} could not be asked: it may still list the copy`),
    ...(end.blind === true ? ['a repository of yours may still list a copy: git worktree list shows it'] : []),
    ...(end.left.length > 0 ? [`still there: ${end.left.map(safeLine).join(', ')} (in use?) · ${again} tries again`] : []),
    ...(end.unsafe.length > 0 ? [`not deleted: ${end.unsafe.join(', ')}. This computer did not show that a folder link goes without what it leads to: look for links in it, then delete it by hand`] : []),
    ...(end.late.length > 0 ? [`some program wrote there again meanwhile, delete it by hand: ${end.late.join(', ')}`] : []),
    ...(end.empty === undefined ? [] : [`the empty folder ${end.empty} is still there: close the program that stands in it, then delete it by hand`]),
    ...end.talks.map(talk),
    ...(end.away.length > 0 ? [`${end.away.length === 1 ? 'its conversation stays' : 'conversations stay'} with yours of ${[...new Set(end.away)].join(', ')}`] : []),
  ]
    .map(part => ` · ${part}`)
    .join('')
}

const whole = (end: Ended): boolean => end.left.length === 0 && end.unsafe.length === 0

/** `handed`: of a submanager, what somebody else has now. */
export function firedText(name: string, end: Ended, handed?: HandedOn): string {
  const went = handed === undefined || handed.team.length === 0 ? '' : ` · ${firstOf(handed.team)} ${handed.team.length === 1 ? 'stands' : 'stand'} under ${leadName(handed.to)} now`

  return `${name} was let go${went} · ${whole(end) ? 'its files are deleted' : 'not all its files are deleted'}${endText(end, `/crew fire ${name}`)}`
}

export function deletedText(product: string, end: Ended, others: readonly string[], office: string): string {
  return `${product} is ${whole(end) ? 'deleted' : 'not deleted whole'}${others.length > 0 ? ` · other files stay in ${office}: ${some(others)}` : ''}${endText(end, `/crew delete ${product}`)}`
}

/** Why a part could not be moved, and what to do about it. On Windows a window that Crew opened stays at a prompt after `claude` has ended, and the prompt stands in the folder. */
export function inUse(who: string, windows: boolean, part: string): string {
  return windows ? `something in it is still in use. Close every terminal window that Crew opened for ${who}, also one that shows only a prompt, and every program that has a file of it open` : `${part} could not be moved. Close the programs that use it and look at its permissions`
}

/** The line to paste into another terminal, from the manager's own. `target`: the crew's name, or its folder where the name leads to another crew. `plugin`: the folder Crew is loaded from, undefined when it is installed. */
export function pasteLine(target: string, plugin: string | undefined): string {
  return `claude ${plugin === undefined ? '' : `--plugin-dir "${plugin}" `}"/crew delete ${target}"`
}

// ---------------------------------------------------------------------------------------------------------------
// The plan of `claude project purge`
// ---------------------------------------------------------------------------------------------------------------

/** A folder's path as Claude Code names its folder in `projects/`: all but letters and digits as `-`, and of a long one the first 200 characters with a mark behind them (seen with 2.1.358). */
const NAME_CHARS = 200

function projectName(folder: string): string {
  return folder.replace(/[^A-Za-z0-9]/g, '-').slice(0, NAME_CHARS).toLowerCase()
}

/** A conversation's id, which begins the name of whatever Claude Code keeps for one conversation outside `projects/`. */
const TALK = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:$|[^0-9a-f])/i

/**
 * Whether everything the plan names belongs to `folder`. An item is a line with two spaces, a word and a colon; the line below
 * it says what it is, in words. `claude`: Claude Code's own folder in every spelling it may print. `beside`: the folders that
 * lie beside this one: `orders-2` begins like `orders` once every `/` is written as `-`. A kind of item that is not known here,
 * or a plan without one, is no plan to go by.
 */
export function planFits(text: string, folder: string, claude: readonly string[], beside: readonly string[] = []): boolean {
  const items = text.split('\n').flatMap(line => {
    const item = /^ {2}([a-z]+):\s+(\S.*?)\s*$/.exec(line)

    return item === null ? [] : [{ kind: item[1] ?? '', what: item[2] ?? '' }]
  })
  const begins = (name: string, front: string): boolean => name === front || name.startsWith(`${front}-`)
  const own = projectName(folder)
  const others = beside.map(projectName).filter(name => name !== own && begins(name, own))
  const ours = ({ kind, what }: { kind: string; what: string }): boolean => {
    if (kind === 'config') return isUnder(folder, /^projects\["(.*)"\]$/.exec(what)?.[1] ?? '')
    if (kind === 'filter') return claude.some(one => key(join(one, 'history.jsonl')) === key(what))
    if (kind !== 'dir' && kind !== 'file') return false

    const root = claude.find(one => isUnder(one, what))
    const [place = '', name = ''] = root === undefined ? [] : key(what).slice(key(root).length + 1).split('/')

    return place === 'projects' ? begins(name.toLowerCase(), own) && !others.some(one => begins(name.toLowerCase(), one)) : TALK.test(name)
  }

  return items.length > 0 && items.every(ours)
}
