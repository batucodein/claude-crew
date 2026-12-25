// Crew's commands as the manager's model sends them through its tool `command` (PROTOCOL 10 Commands through the
// manager): what one line may look like, which commands ask the boss first, the text his question shows, and the
// list of forms. Pure: nothing here runs a command or asks anything. The wiring (hooks/register.tsx) runs what this
// lets through, from the same text and with the same splitting (`words`, `after`), so what the question shows is what
// runs.

import { baseWords } from './behind'
import { parseSet } from './config'
import { clip, firstLine, oneLine, words } from './text'
import { MANAGER } from './types'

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

export const UNSEEN_TEXT = 'NOT RUN: a crew command is one line of visible characters. The boss types this one himself.'
export const TOO_LONG = 'NOT RUN: too long to show the boss in one question (400 characters at most). He types this one himself.'
export const BUDGET_DIGITS = 'NOT RUN: a budget amount is digits only.'
export const OFFICE_TYPED = 'NOT RUN: /crew init, /crew open and /crew delete are typed by the boss.'
export const HOOKS_TYPED = "NOT RUN: hooks are the boss's own programs: he types /crew hook, /crew hooks and /crew unhook himself."
export const OWN_COMPACT = 'NOT RUN: your own conversation cannot be compacted from inside its turn. The boss types /crew compact manager.'
export const SPACED_NAME = 'NOT RUN: a name before the text holds a space. Write several names as orders,payments, with no space.'
export const MIXED_QUOTES = 'NOT RUN: a word holds both kinds of quote marks. The boss types this one himself.'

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
  turn: "NOT SENT: no turn of the boss's is running. Call change in the turn he asks in.",
  mail: 'NOT SENT: a turn that team mail started changes nothing of Crew. Say in your last line what you would change; he asks for it.',
  prompt: "NOT SENT: this turn was not started by a prompt of the boss's. Say what you would change; he asks for it.",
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
  return sub === 'status' || sub === 'spend' || sub === 'permissions' || sub === 'catalog'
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
  'deny <name[,name]|all> <item …|everything>',
  'hire <path> [name]',
  'hire --custom <name> <job>',
  'fire <name>',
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
  'typed by the boss himself: /crew alone, init, open, delete, hook, hooks, unhook, compact manager',
].join('\n')

// ---------------------------------------------------------------------------------------------------------------
// Reading one command for the tool
// ---------------------------------------------------------------------------------------------------------------

/**
 * How many words after its own word each command reads, as the wiring passes them on to the office; what is not here
 * reads all that follows (`set`, `sync`, `bring`, `instruct`, `allow`, `deny`, and `hire --custom`). `hire <path> [name]` reads two.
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
  ['fire', 1],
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
export const ALWAYS_ASK: readonly string[] = ['fire', 'clear', 'uninstruct', 'back', 'allow', 'limit', 'budget']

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

  if (sub === 'hire' && rest[0] === '--custom') return tail([sub, ...rest.slice(0, 2)], after(args, 3))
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
  if (sub === 'hire' && rest[0] === '--custom') return rest.slice(0, 2)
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
  if (sub === 'status' || sub === 'spend' || sub === 'changes' || sub === 'permissions' || sub === 'catalog' || sub === 'deny') return 'now'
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
 * refused; a budget amount that is not digits is refused.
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

  const reads = sub === 'hire' && rest[0] === '--custom' ? undefined : READS.get(sub)
  const extra = reads === undefined ? undefined : rest[reads]

  if (extra !== undefined) return { kind: 'refused', text: extraWord(sub, extra) }

  // Of `allow` and `deny` every word is an item, a name or the stroke between two members; one of commas alone, or an empty one, is none.
  const idle = sub === 'allow' || sub === 'deny' ? rest.find(word => word.split(',').every(part => part.trim() === '')) : undefined

  if (idle !== undefined) return { kind: 'refused', text: extraWord(sub, idle) }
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
