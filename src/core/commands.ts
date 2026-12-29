// Crew's commands as the manager's model sends them through its tool `command` (PROTOCOL 10 Commands through the
// manager): what one line may look like, which commands ask the boss first, the text his question shows, and the
// list of forms. Pure: nothing here runs a command or asks anything. The wiring (hooks/register.tsx) runs what this
// lets through, from the same text and with the same splitting (`words`, `after`), so what the question shows is what
// runs.

import { baseWords } from './behind'
import { giverOf, isSub, leadName, leadOf, subsOf } from './circles'
import { findMember, parseSet, subNameError } from './config'
import { clip, firstLine, oneLine, words } from './text'
import { MANAGER, ONBOARD } from './types'
import type { CrewFile, Ledger } from './types'

// ---------------------------------------------------------------------------------------------------------------
// How a command's text is split (the typed `/crew` and the tool alike)
// ---------------------------------------------------------------------------------------------------------------

/**
 * What follows the first `count` words of a command's arguments, as the boss typed it. A custom member's job is his
 * own words: put together again from the split words (`words`) it would lose its quotes, its apostrophes and its
 * line breaks.
 */
export function after(args: string, count: number): string {
  let left = args.trimStart()

  for (let n = 0; n < count; n++) left = left.replace(/^\S+\s*/, '')

  return left.trim()
}

/** The file of `bring <name> <file>` as the office gets it: the rest of the line (a path may hold spaces), one pair of quotes around it dropped. */
export function bringFile(args: string): string {
  return after(args, 2).replace(/^(["'])(.*)\1$/, '$2')
}

// ---------------------------------------------------------------------------------------------------------------
// The texts the model reads
// ---------------------------------------------------------------------------------------------------------------

/** Who may call the tool, checked in this order before anything else (the first that fails answers). */
export const NOT_MANAGER = 'Only the manager runs crew commands.'
export const NOT_OWN_CALL = "NOT RUN: only the manager's own turn runs a crew command."
export const NO_TURN = "NOT RUN: no turn of the boss's is running."
export const MAIL_TURN = 'NOT RUN: a turn that team mail started runs no crew command. Say in your last line what the boss should run.'
export const NOT_HIS = "NOT RUN: this turn was not started by a prompt of the boss's."

export const UNSEEN_TEXT = 'NOT RUN: a crew command is one line of visible characters. The boss has to type this one.'
export const TOO_LONG = 'NOT RUN: too long to show the boss in one question (400 characters at most). The boss has to type this one.'
export const BUDGET_DIGITS = 'NOT RUN: a budget amount is digits only.'
export const OFFICE_TYPED = 'NOT RUN: /crew init, /crew open and /crew delete are typed by the boss.'
export const HOOKS_TYPED = "NOT RUN: hooks are the boss's own programs: only the boss types /crew hook, /crew hooks and /crew unhook."
export const OWN_COMPACT = 'NOT RUN: your own conversation cannot be compacted from inside its turn. The boss types /crew compact manager.'
export const SPACED_NAME = 'NOT RUN: a name before the text holds a space. Write several names as orders,payments, with no space.'
export const MIXED_QUOTES = 'NOT RUN: a word holds both kinds of quote marks. The boss has to type this one.'

/**
 * What stands in the way of a tool that works on the boss's word alone, in the order it is looked at: this is not the
 * manager's session, the call is not the main loop's own model's, no turn runs, team mail started the turn, no prompt
 * of his is in it.
 */
export type NotHis = 'seat' | 'caller' | 'turn' | 'mail' | 'prompt'

/** The answers of the tool `command` to a call that is not on his word. */
export const COMMAND_REFUSALS: Readonly<Record<NotHis, string>> = { seat: NOT_MANAGER, caller: NOT_OWN_CALL, turn: NO_TURN, mail: MAIL_TURN, prompt: NOT_HIS }

/** The answers of the tool `change`. */
export const CHANGE_REFUSALS: Readonly<Record<NotHis, string>> = {
  seat: 'NOT SENT: only the manager hands over a wish about Crew. Put it in your report.',
  caller: "NOT SENT: only the manager's own turn hands over a wish about Crew. Give it back as text; the manager calls change.",
  turn: "NOT SENT: no turn of the boss's is running. Call change in the turn they ask in.",
  mail: 'NOT SENT: a turn that team mail started changes nothing of Crew. Say in your last line what you would change; the boss asks for it.',
  prompt: "NOT SENT: this turn was not started by a prompt of the boss's. Say what you would change; the boss asks for it.",
}

/**
 * A call of the tool that the main loop's own model made: the engine raised it (`raisedBy` names the plugin whose hook
 * made the call; the model's own call reads `engine`), and no subagent made it. Another plugin can call any tool in
 * the model's name, and a subagent works from what its own task told it.
 */
export function modelsOwnCall(agentId: string | undefined, raisedBy: string): boolean {
  return agentId === undefined && raisedBy === 'engine'
}

/** A word the command would not read: the model may not write its own words into the question. */
export function extraWord(sub: string, word: string): string {
  return `NOT RUN: /crew ${sub} does not read "${word}". Send only the words it reads.`
}

/** What the tool answers when something failed before or after the command ran: the reason, on one line. */
export function commandFailed(error: unknown, way = ''): string {
  return `crew command failed: ${oneLine(error instanceof Error ? error.message : String(error))}${way === '' ? '' : ` · ${way}`}`
}

/**
 * A command the tool ran leaves one transcript line of Crew's: the command and the first line of its answer, each cut to
 * 200 characters. What a member may do from now on is said whole, a member on each line of the answer: 400 characters.
 * `whole`: no question stood before the command, so this line is the only place where the boss reads what ran, and
 * nothing of it is cut off.
 */
export function ranLine(shown: string, answer: string, whole = false): string {
  const said = /^(?:allow|deny) /.test(shown) ? oneLine(answer.split('\n').filter(line => line.trim() !== '').join(' · '), 400) : firstLine(answer, 200)

  // The words are all there; a run of blanks in a text could push what follows onto a row of its own, as if it were another line.
  return `manager ran /crew ${whole ? shown.replace(/ {2,}/g, ' ') : clip(shown, 200)} · ${said}`
}

/** What the tool ran that leaves no transcript line: lists that change nothing, which the manager tells the boss in its own words. */
export function silentRun(sub: string): boolean {
  return sub === 'status' || sub === 'spend' || sub === 'permissions' || sub === 'catalog' || sub === 'notes' || sub === 'sheet'
}

/**
 * The list of forms: what `help`, the empty command and a word that is no command answer through the tool. One form
 * a line: those that run at once, then those that ask the boss first, then the commands he types himself. The typed
 * `/crew` with an unknown word keeps its own one-line list.
 */
export const FORMS = [
  'status',
  'spend [month|last|YYYY-MM|all]',
  'changes',
  'pause <name>',
  'stop <name>',
  'close <work>',
  'permissions [name]',
  'catalog [word]',
  'notes [name|shared|decisions]',
  'sheet',
  'deny <name[,name]|all> <item …|everything>',
  'hire <path> [name] [--under <submanager>]',
  'hire --custom <name> [--under <submanager>] <job>',
  'submanager <name> [member[,member…]]',
  'move <member[,member…]> <submanager|manager>',
  'hand <member> <W-n>',
  'fire <name>',
  'fire <submanager> [submanager|manager] (who takes over)',
  'share <name> <n>',
  'refuse <name> <n>',
  'drop <name|shared|decision> <n>',
  'bring <name> [file]',
  'allow <name[,name]|all> <item …> [/ <name> <item …>] (a name with a space in quotes: "mcp:claude.ai Gmail")',
  'set <name> key=value …',
  'set <name> base=<branch>',
  'set manager ask=on|off',
  'fetch [on|off]',
  'sync <name> [later|done|off]',
  'pause all',
  'resume <name|all>',
  'run <name>',
  'talk <name>',
  'compact <name>',
  'clear <name>',
  'budget <work|today> +<n>',
  'limit <name|manager|all> <usd|none|default>',
  'instruct <all|manager|name[,name]> <text>',
  'instructions',
  'uninstruct <id>',
  'back',
  'now',
  'typed by the boss only: /crew alone, init, open, delete, hook, hooks, unhook, compact manager',
].join('\n')

/** What the typed `/crew` answers to a word that is no command. */
export const HELP =
  'init <product> [folder] · open <product|folder> · delete <product|folder> · hire <path> [name] [--under <submanager>] · hire --custom <name> [--under <submanager>] <job> · submanager <name> [member,…] · move <member,…> <submanager|manager> · hand <member> <W-n> · fire <name> [who takes over] · bring · set · permissions [name] · catalog [word] · allow <name> <item …> · deny <name> <item …> · fetch [on|off] · sync <name> [later|done|off] · pause · resume · run · stop · talk · compact · clear · budget · close · limit · spend · notes [name|shared|decisions] · sheet · share <name> <n> · refuse <name> <n> · drop <name|shared|decision> <n> · instruct · instructions · uninstruct · hook · hooks · unhook · changes · back · now · status'

// ---------------------------------------------------------------------------------------------------------------
// The commands about modules and notes: their words, and why they cannot be done
// ---------------------------------------------------------------------------------------------------------------

export const SUBMANAGER_USAGE = 'usage: /crew submanager <name> [member[,member…]]'
export const MOVE_USAGE = 'usage: /crew move <member[,member…]> <submanager|manager>'
export const HAND_USAGE = 'usage: /crew hand <member> <W-n>'
export const HIRE_USAGE = 'usage: /crew hire <path> [name] [--under <submanager>]'
export const FIRE_USAGE = 'usage: /crew fire <name>, or /crew fire <submanager> <submanager|manager>'
export const NOTES_USAGE = 'usage: /crew notes [name|shared|decisions]'
export const SHARE_USAGE = 'usage: /crew share <name> <n>'
export const REFUSE_USAGE = 'usage: /crew refuse <name> <n>'
export const DROP_USAGE = 'usage: /crew drop <name|shared|decision> <n>'

type Usage = { error: string }

function namesIn(word: string): string[] {
  return [...new Set(word.split(',').map(name => name.trim()).filter(name => name !== ''))]
}

/** The words behind `submanager`. */
export function readSubmanager(rest: readonly string[]): { name: string; members: string[] } | Usage {
  const [name = '', members = '', more] = rest

  return name === '' || more !== undefined || (members !== '' && namesIn(members).length === 0) ? { error: SUBMANAGER_USAGE } : { name, members: namesIn(members) }
}

/** The words behind `move`. */
export function readMove(rest: readonly string[]): { members: string[]; to: string } | Usage {
  const [names = '', to = '', more] = rest
  const members = namesIn(names)

  return members.length === 0 || to === '' || more !== undefined ? { error: MOVE_USAGE } : { members, to }
}

/** The words behind `hand`. */
export function readHand(rest: readonly string[]): { member: string; work: string } | Usage {
  const [member = '', work = '', more] = rest

  return member === '' || work === '' || more !== undefined ? { error: HAND_USAGE } : { member, work }
}

/** The words behind `hire` that stand before a custom member's job: `--custom <name>`, and `--under <submanager>` right behind them. Further on in the line they are words of the job. */
export function deskHead(rest: readonly string[]): string[] {
  return rest.slice(0, rest[2] === '--under' ? 4 : 2)
}

/** The words behind `hire`, but for a custom member's: its job is the rest of the line, whatever stands in it. `--under <submanager>` may stand anywhere among them. */
export function readHire(rest: readonly string[]): { words: string[]; under?: string } | Usage {
  const at = rest.indexOf('--under')

  if (at < 0) return { words: [...rest] }

  const under = rest[at + 1] ?? ''
  const words = [...rest.slice(0, at), ...rest.slice(at + 2)]

  return under === '' || under.startsWith('--') || words.includes('--under') ? { error: HIRE_USAGE } : { words, under }
}

/** The words behind `fire`. `to`: who takes over from a submanager. */
export function readFire(rest: readonly string[]): { name: string; to?: string } | Usage {
  const [name = '', to, more] = rest

  return name === '' || to === '' || more !== undefined ? { error: FIRE_USAGE } : { name, ...(to === undefined ? {} : { to }) }
}

/**
 * Where a note stands, as a command names it: a list of everybody's, or a seat's own notes. A seat that has one of these
 * words as its name, from before they were kept for the lists, is called `member shared`.
 */
export type NoteBook = { list: 'shared' | 'decision' } | { seat: string }

const LISTS: ReadonlyMap<string, 'shared' | 'decision'> = new Map([
  ['shared', 'shared'],
  ['decision', 'decision'],
  ['decisions', 'decision'],
])

/** How many of these words name the book: two for `member shared`. A seat that is itself called `member` is named by that word alone. */
function bookWords(rest: readonly string[], behind: number): number {
  return rest[0] === 'member' && rest.length > 1 + behind ? 2 : 1
}

function bookOf(rest: readonly string[]): NoteBook {
  const list = rest.length === 1 ? LISTS.get(rest[0] ?? '') : undefined

  return list === undefined ? { seat: rest.at(-1) ?? '' } : { list }
}

/** The words behind `notes`: whose; undefined for all of them in short. */
export function readNotes(rest: readonly string[]): { book?: NoteBook } | Usage {
  const count = bookWords(rest, 0)

  if (rest.length > count || rest.includes('')) return { error: NOTES_USAGE }

  return rest.length === 0 ? {} : { book: bookOf(rest) }
}

/** The words behind `share`, `refuse` and `drop`: which note. The first two are about what a seat proposes, so there every word is a seat's. */
export function readNote(sub: 'share' | 'refuse' | 'drop', rest: readonly string[]): { book: NoteBook; n: number } | Usage {
  const count = bookWords(rest, 1)
  const number = rest[count] ?? ''
  const usage = { share: SHARE_USAGE, refuse: REFUSE_USAGE, drop: DROP_USAGE }[sub]

  if (rest.length !== count + 1 || rest.includes('') || !/^[1-9]\d{0,8}$/.test(number)) return { error: usage }

  return { book: sub === 'drop' ? bookOf(rest.slice(0, count)) : { seat: rest[count - 1] ?? '' }, n: Number(number) }
}

type Team = Pick<CrewFile, 'members' | 'modules'>

/** Why these cannot be put under anybody; undefined when they can. */
function memberRefusal(crew: CrewFile, names: readonly string[]): string | undefined {
  const strangers = names.filter(name => findMember(crew, name) === undefined)
  const [sub] = names.filter(name => isSub(crew, name))
  const [dev] = names.filter(name => findMember(crew, name)?.dev === true)

  if (strangers.length > 0) return `no member ${strangers.join(', ')}`
  if (sub !== undefined) return `${sub} is a submanager: it stands under the manager`

  return dev === undefined ? undefined : `${dev} comes with Crew: it stands under the manager`
}

/** Why nobody can be put under `to`; undefined for the manager and for a submanager. */
function overRefusal(crew: Team, to: string): string | undefined {
  if (to === MANAGER || isSub(crew, to)) return undefined

  const subs = subsOf(crew)
  const known = crew.members.some(member => member.name === to)

  return `${known ? `${to} is no submanager` : `no submanager ${to}`} · ${subs.length === 0 ? 'one is made with /crew submanager <name>' : `submanagers: ${subs.join(', ')}`}`
}

/** Why `/crew submanager` cannot be done; undefined when it can. `crew`: before the module is opened. */
export function submanagerRefusal(crew: CrewFile, name: string, members: readonly string[]): string | undefined {
  return subNameError(name, crew) ?? memberRefusal(crew, members)
}

/** Why `/crew move` cannot be done, or changes nothing; undefined when it does something. */
export function moveRefusal(crew: CrewFile, members: readonly string[], to: string): string | undefined {
  const refused = memberRefusal(crew, members) ?? overRefusal(crew, to)

  if (refused !== undefined) return refused

  return members.some(name => leadOf(crew, name) !== to) ? undefined : `${members.join(', ')} ${members.length === 1 ? 'stands' : 'stand'} under ${leadName(to)} already`
}

/** Why a member cannot be hired `--under` this name; undefined when it can. */
export function underRefusal(crew: Team, to: string): string | undefined {
  return overRefusal(crew, to)
}

/** Why `/crew hand` cannot be done, or changes nothing: the piece goes to whom the member stands under. */
export function handRefusal(crew: CrewFile, ledger: Pick<Ledger, 'open'>, member: string, work: string): string | undefined {
  const refused = memberRefusal(crew, [member])

  if (refused !== undefined) return refused

  const order = ledger.open.find(item => item.kind === 'order' && item.to === member && item.work === work)

  // The order that onboards it is the office's own, and so is the report on it.
  if (order === undefined || work === ONBOARD) return `${member} has no open order in ${work}`

  const lead = leadOf(crew, member)

  return giverOf(order) === lead ? `${member} works on ${work} for ${leadName(lead)} already` : undefined
}

/** Why `to` cannot take over from `name`; undefined when it can, and where nobody is named. */
export function fireRefusal(crew: Team, name: string, to: string | undefined): string | undefined {
  if (to === undefined) return undefined
  if (!isSub(crew, name)) return `${name} is no submanager: nobody takes over from it · /crew fire ${name}`

  return to === name ? `${name} cannot take over from itself` : overRefusal(crew, to)
}

// ---------------------------------------------------------------------------------------------------------------
// Reading one command for the tool
// ---------------------------------------------------------------------------------------------------------------

/**
 * How many words after its own word each command reads, as the wiring passes them on to the office; what is not here
 * reads all that follows (`set`, `sync`, `bring`, `instruct`, `allow`, `deny`, and `hire --custom`). `hire <path> [name]` reads
 * two, `--under <submanager>` beside them (`unread`).
 */
const READS: ReadonlyMap<string, number> = new Map([
  ['status', 0],
  ['instructions', 0],
  ['changes', 0],
  ['permissions', 1],
  ['catalog', 1],
  ['back', 0],
  ['now', 0],
  ['spend', 1],
  ['pause', 1],
  ['stop', 1],
  ['close', 1],
  ['fire', 2],
  ['notes', 1],
  ['sheet', 0],
  ['submanager', 2],
  ['move', 2],
  ['hand', 2],
  ['share', 2],
  ['refuse', 2],
  ['drop', 2],
  ['resume', 1],
  ['run', 1],
  ['talk', 1],
  ['compact', 1],
  ['clear', 1],
  ['uninstruct', 1],
  ['fetch', 1],
  ['budget', 2],
  ['limit', 2],
  ['hire', 2],
])

/** The words of a command that it would not read. A few read more or fewer than the list says, by what stands in them. */
function unread(sub: string, rest: string[]): string | undefined {
  if (sub === 'hire') {
    if (rest[0] === '--custom') return undefined

    const read = readHire(rest)

    return 'error' in read ? undefined : read.words[2]
  }

  const count = sub === 'notes' ? bookWords(rest, 0) : sub === 'share' || sub === 'refuse' || sub === 'drop' ? bookWords(rest, 1) + 1 : READS.get(sub)

  return count === undefined ? undefined : rest[count]
}

/** The usage line of a command about modules and notes whose words are not what it takes: the boss is not asked about one that does nothing. */
function misused(sub: string, rest: string[]): string | undefined {
  const read =
    sub === 'submanager' ? readSubmanager(rest)
    : sub === 'move' ? readMove(rest)
    : sub === 'hand' ? readHand(rest)
    : sub === 'hire' && rest[0] !== '--custom' ? readHire(rest)
    : sub === 'notes' ? readNotes(rest)
    : sub === 'share' || sub === 'refuse' || sub === 'drop' ? readNote(sub, rest)
    : undefined

  return read !== undefined && 'error' in read ? read.error : undefined
}

const ALL_THAT_FOLLOWS: ReadonlySet<string> = new Set(['set', 'sync', 'bring', 'instruct', 'allow', 'deny'])
const TYPED_ONLY: ReadonlySet<string> = new Set(['init', 'open', 'delete', 'hook', 'hooks', 'unhook'])

// What is no visible character, or a space other than the plain one: control and format characters (zero width,
// direction marks, the soft hyphen, tag characters), lone surrogates, private-use and unassigned code points, the line
// and paragraph separators, every other space, and the letters and marks that draw nothing (the Hangul fillers, the
// blank Braille pattern, the variation selectors, the combining grapheme joiner, the Khmer inherent vowels, the
// Mongolian free variation selectors). Any of them could make the question show other than what runs.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]|(?! )\p{Zs}|[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\ufe00-\ufe0f\uffa0\u{e0100}-\u{e01ef}]/u

/** Characters, not UTF-16 units: what the boss counts on the screen. */
function length(text: string): number {
  return [...text].length
}

/**
 * A word as the question shows it: as it is, or in quotes where it holds a space, is empty or holds a quote mark, so
 * that the line shown, typed by the boss, splits into the same words. Double quotes, single ones around a word that
 * holds a double quote.
 */
function shownWord(word: string): string {
  if (word !== '' && !/[ "']/.test(word)) return word

  return word.includes('"') ? `'${word}'` : `"${word}"`
}

function joined(parts: string[]): string {
  return parts.map(shownWord).join(' ')
}

/**
 * When a command is put to the boss before it runs. `now`: never. `ask`: unless he turned the questions off (`/crew set
 * manager ask=off`). `always`: whatever he set.
 */
export type CommandGroup = 'now' | 'ask' | 'always'

/**
 * The commands of the group `always`: those that delete what no other command brings back (`back` takes a change to Crew
 * out of every crew of the computer), and those that give a member more than it has or take a brake off. A member's
 * report can come in with his prompt, so a sentence of it must not be enough for one of them.
 */
export const ALWAYS_ASK: readonly string[] = ['fire', 'clear', 'uninstruct', 'drop', 'back', 'allow', 'limit', 'budget']

/** What still asks once he turned the questions off, as the question before it and the answer to it say it. */
export const STILL_ASK = `${ALWAYS_ASK.slice(0, -1).join(', ')} and ${ALWAYS_ASK.at(-1)} still ask`

/**
 * What `set` may set without a question once he turned the questions off. Every other setting gives something, as
 * `allow` and `limit` do (`limit`, `tools`, `mode`, and the older `push`, `mcp` and `user`), and asks as they do; so
 * does one that is added later, until it is named here.
 */
const GIVES_NOTHING: ReadonlySet<string> = new Set(['model', 'effort', 'autocompact', 'compactAt', 'paused'])

/** Whether a command is put to the boss before it runs. `ask`: `crew.manager.ask`, false where he turned the questions off. */
export function asksFirst(group: CommandGroup, ask: false | undefined): boolean {
  return group === 'always' || (group === 'ask' && ask !== false)
}

/**
 * What the tool does with one command: answer the list of forms, answer a refusal, or run `args` (the text after
 * `/crew`, as the wiring's shared function takes it) at once or after the boss said yes to its question
 * (`Run /crew <shown>?`, or the one the command has when he types it).
 */
export type CommandRead = { kind: 'forms'; text: string } | { kind: 'refused'; text: string } | { kind: 'command'; sub: string; shown: string; group: CommandGroup; args: string }

/**
 * The command as the question shows it, built from the parse and not from the text as sent: the split words joined
 * by one space; for the three that keep the rest of the line as typed, the words before it and then that rest as the
 * office gets it.
 */
function shownOf(args: string, sub: string, rest: string[]): string {
  const tail = (head: string[], text: string): string => [joined(head), ...(text === '' ? [] : [text])].join(' ')

  if (sub === 'hire' && rest[0] === '--custom') return tail([sub, ...deskHead(rest)], after(args, 1 + deskHead(rest).length))
  if (sub === 'instruct') return tail([sub, ...rest.slice(0, 1)], after(args, 2))
  if (sub === 'bring') return tail([sub, ...rest.slice(0, 1)], bringFile(args))

  return joined([sub, ...rest])
}

/**
 * The words before the rest of the line, for the three commands that keep that rest as typed; undefined for the
 * others, which are shown word by word. The rest is cut after as many words as stand before it, counted at the spaces
 * (`after`, as the typed command always cut it): a quoted word that holds a space would be counted twice, and the rest
 * would begin inside it. Those words are names, which have no spaces.
 */
function headOf(sub: string, rest: string[]): string[] | undefined {
  if (sub === 'hire' && rest[0] === '--custom') return deskHead(rest)
  if (sub === 'instruct' || sub === 'bring') return rest.slice(0, 1)

  return undefined
}

/** The words after `set <name>`: what gives a member something always asks. Words that cannot be read set nothing, and the answer says why. */
function setGroup(settings: string[]): CommandGroup {
  if (baseWords(settings) !== undefined) return 'ask'

  const read = parseSet(settings)

  return 'error' in read || Object.keys(read.patch).every(key => GIVES_NOTHING.has(key)) ? 'ask' : 'always'
}

/**
 * Which forms never ask: those that lose no conversation, open no door, remove no brake and start no
 * paid work, each with exactly the words its form names. `deny` is one, whatever stands behind it: it can only take
 * away (`denied` in src/core/permissions.ts), and `allow` always asks. Every other form asks; so does `pause all`, whose undo also
 * releases the members the boss paused himself.
 */
function groupOf(sub: string, rest: string[]): CommandGroup {
  if (sub === 'status' || sub === 'spend' || sub === 'changes' || sub === 'permissions' || sub === 'catalog' || sub === 'notes' || sub === 'sheet' || sub === 'deny') return 'now'
  if (sub === 'pause') return rest.length === 1 && rest[0] !== 'all' ? 'now' : 'ask'
  if (sub === 'stop' || sub === 'close') return rest.length === 1 ? 'now' : 'ask'
  if (sub === 'set') return setGroup(rest.slice(1))

  return ALWAYS_ASK.includes(sub) ? 'always' : 'ask'
}

/**
 * One command the manager's model sent (`command`: as the boss types it after `/crew`; a leading `/crew` is dropped),
 * read before anything runs or is asked. The checks, in order: no text, `help` or no command word answers the list;
 * anything but visible characters and the plain space is refused; the commands he types himself are refused; a word
 * with both kinds of quote marks, and a name with a space before a rest of the line, are refused; a command longer
 * than one question shows is refused (400 characters as shown, 2000 as sent); a word the command would not read is
 * refused; words a command about modules and notes cannot be done with, and a budget amount that is not digits, are refused.
 */
export function readCommand(command: unknown): CommandRead {
  if (typeof command !== 'string') return { kind: 'forms', text: FORMS }

  const args = command.replace(/^\s*\/crew(?=\s|$)/, '')
  const [sub = '', ...rest] = words(args)

  if (!READS.has(sub) && !ALL_THAT_FOLLOWS.has(sub) && !TYPED_ONLY.has(sub)) return { kind: 'forms', text: FORMS }

  if (UNSEEN.test(command)) return { kind: 'refused', text: UNSEEN_TEXT }

  if (sub === 'init' || sub === 'open' || sub === 'delete') return { kind: 'refused', text: OFFICE_TYPED }
  if (TYPED_ONLY.has(sub)) return { kind: 'refused', text: HOOKS_TYPED }
  if (sub === 'compact' && rest[0] === MANAGER) return { kind: 'refused', text: OWN_COMPACT }
  // Neither can be shown so that the boss reads the words that run: a word the question shows with both kinds of
  // quote marks has no quoting that splits the same, and a spaced name moves where the rest of the line begins. The
  // rest of the line itself is shown as typed.
  const head = headOf(sub, rest)

  if ((head ?? rest).some(word => word.includes('"') && word.includes("'"))) return { kind: 'refused', text: MIXED_QUOTES }
  if ((head ?? []).some(word => /\s/.test(word))) return { kind: 'refused', text: SPACED_NAME }

  const shown = shownOf(args, sub, rest)

  if (length(shown) > 400 || length(command) > 2000) return { kind: 'refused', text: TOO_LONG }

  const extra = unread(sub, rest)

  if (extra !== undefined) return { kind: 'refused', text: extraWord(sub, extra) }

  // Of `allow` and `deny` every word is an item, a name or the stroke between two members; one of commas alone, or an empty one, is none.
  const idle = sub === 'allow' || sub === 'deny' ? rest.find(word => word.split(',').every(part => part.trim() === '')) : undefined

  if (idle !== undefined) return { kind: 'refused', text: extraWord(sub, idle) }

  const usage = misused(sub, rest)

  if (usage !== undefined) return { kind: 'refused', text: `NOT RUN: ${usage}` }
  if (sub === 'budget' && !/^\+?[0-9]+$/.test(rest[1] ?? '')) return { kind: 'refused', text: BUDGET_DIGITS }

  return { kind: 'command', sub, shown, group: groupOf(sub, rest), args }
}

// ---------------------------------------------------------------------------------------------------------------
// The typed command
// ---------------------------------------------------------------------------------------------------------------

/**
 * The origins of a `/crew` command that the boss raised himself: his Enter at the terminal, the bridge from his
 * phone, the SDK host he runs the session with (his `-p` stdin), and his ping from Slack, each stamped by the engine.
 * Every other origin runs nothing: a schedule, a background task's notification, another session, a coordinating
 * session, an observer, a channel, an automatic follow-up, another plugin, a command the engine queued with no stamp
 * (`unclassified`, which the engine itself frames as no user's), and any kind an engine adds later. A line stored
 * for one of them would otherwise run with no question. A list of the kinds that may, not of those that may not.
 */
export const TYPED_ORIGINS: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk', 'slack-ping'])

/** A typed command runs: its origin is a person's, or the engine names none (an older engine, which ran every one). */
export function typedByPerson(kind: string | undefined): boolean {
  return kind === undefined || TYPED_ORIGINS.has(kind)
}

export const TYPED_BY_BOSS = 'crew commands are typed by the boss'
