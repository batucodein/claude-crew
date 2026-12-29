// The boss's own harness for his team (G7, G8): instructions and hooks, each with the seats it is for. Pure: the shape
// of `<office>/harness.json` and of the office's copy of it, the check of a file he wrote by hand, the list for one
// seat, the text a seat reads, the digest the office remembers a delivery by, and the lines the commands answer.
//
// A hook is a command of his that runs around a seat's tool calls. Here is what a hook is and how one is written and
// listed; which hooks apply to a call and what a command's end means is src/core/hooks.ts.

import { seatShaped } from './config'
import { RIGHTS_BACK } from './permissions'
import { clean, clip, hash16, oneLine } from './text'
import { MANAGER, PLUGIN } from './types'

/** How many instructions a team may have, and how long one may be, in characters of its text as it is stored. */
export const MAX_INSTRUCTIONS = 20
export const MAX_INSTRUCTION_CHARS = 600

/**
 * How many conversations the manager's seat held before its present one are remembered by what they read of the
 * boss's instructions (`SeatStats.harnessBefore`). He may resume any of them; a conversation older than these is
 * given the list as it is then, and is not told of a list that was taken back meanwhile.
 */
export const MAX_BEFORE = 20

/**
 * How many hooks a team may have, how many words a hook's command, and how long one word and a `match` may be, in
 * chars. A word may be a whole path, or a script given to an interpreter (`node -e …`), so it is the longest of them.
 * Every hook that applies starts one process for each tool call, which is why there are no more than the instructions.
 */
export const MAX_HOOKS = 20
export const MAX_HOOK_WORDS = 32
export const MAX_HOOK_WORD_CHARS = 1000
export const MAX_MATCH_CHARS = 200
/**
 * How long a hook's command may run, in seconds: the bounds of `timeoutSec` and what holds without one. The upper
 * bound is the longest the engine lets a command run.
 *
 * not run: no command was ever left to run for 30 seconds, or for 600, while a real tool call waited on it.
 */
export const MAX_HOOK_SECONDS = 600
export const HOOK_SECONDS = 30

/** The word for every seat, the manager too. */
const ALL = 'all'

/** Whom an instruction is for: every seat (the manager too), the manager alone, or the seats named. */
export type Whom = typeof ALL | typeof MANAGER | string[]

export type Instruction = {
  /** Given by the office, from 1 up; never given twice, so `/crew uninstruct 3` can mean one text only. */
  id: number
  for: Whom
  /** One paragraph of plain text (`safeText`). */
  text: string
}

/** `guard`: the call is refused when the command says no or fails. `help`: the call goes on whatever the command does. */
export type HookKind = 'guard' | 'help'
export type HookWhen = 'before' | 'after'

/** A command of the boss's that runs around a tool call of the seats it is for (G8). */
export type Hook = {
  /** Given by the office from a counter of its own, from 1 up; never given twice. An instruction may have the same number. */
  id: number
  for: Whom
  kind: HookKind
  /** A guard is always `before`: what ran cannot be refused. */
  when: HookWhen
  /** A tool's name as the engine has it (`Bash`, `Edit`, `mcp__github__create_issue`), or `*`: every tool but Crew's own. */
  tool: string
  /** A text the call must contain, in whatever case and with either slash (src/core/hooks.ts `hooksFor`); absent = every call of the tool. */
  match?: string
  /** The command as words, started as they are: no shell reads them. At least one. */
  run: string[]
  /** 1 to `MAX_HOOK_SECONDS`; absent = `HOOK_SECONDS`. */
  timeoutSec?: number
}

/**
 * `<office>/.crew/harness.json`: the office's copy of the boss's `harness.json`, the one every session reads. It holds
 * what the office last found valid in his file, so a file he has broken changes nothing.
 */
export type Harness = {
  v: 1
  /** The id the next new instruction gets. Kept here and not in his file: an id that was dropped is not given again. */
  nextInstruction: number
  instructions: Instruction[]
  /** The id the next new hook gets; absent = 1 (no hook ever got one), so a copy without hooks reads as it always did. */
  nextHook?: number
  /**
   * The hooks, checked; absent when his file has no `hooks`. `null`: the copy's file held a `hooks` value that is no
   * list of whole hooks, so what is in force is not known. That is never "no hooks": a guard may be among them
   * (`hooksOf`). Only a reader of the copy meets it; what the office checked in his file is always a list.
   */
  hooks?: Hook[] | null
}

/** No harness: what an office holds that never had a `harness.json`. A fresh value each time. */
export function emptyHarness(): Harness {
  return { v: 1, nextInstruction: 1, instructions: [] }
}

/** Nothing in it and no id ever given: such a copy is not worth a file. */
export function isBlank(harness: Harness): boolean {
  return harness.instructions.length === 0 && harness.hooks === undefined && harness.nextInstruction <= 1 && (harness.nextHook ?? 1) <= 1
}

/**
 * The copy once his file is gone: no instruction and no hook, and both counters as they stood, so that an id that was
 * given is not given again when he writes a new file.
 */
export function emptied(harness: Harness): Harness {
  return { v: 1, nextInstruction: harness.nextInstruction, instructions: [], ...((harness.nextHook ?? 1) > 1 ? { nextHook: harness.nextHook } : {}) }
}

/**
 * The hooks of a copy, for whoever is about to act on them: the list (`[]` when the copy has none), or undefined when
 * the copy's `hooks` cannot be read. Undefined is not an empty list. Whoever runs hooks treats it as it treats a copy
 * that cannot be read at all: what is in force is not known.
 */
export function hooksOf(harness: Harness): Hook[] | undefined {
  return harness.hooks === null ? undefined : (harness.hooks ?? [])
}

type Raw = Record<string, unknown>

function rec(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

function idOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// The text of an instruction
// ---------------------------------------------------------------------------------------------------------------

// Every character that ends a line somewhere, as a frame reads them (src/core/frames.ts `indent`).
const BREAKS = /\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g
// What is no text: the control characters (the line feed is kept until the lines are split), and the characters
// that show nothing and hide or reorder what stands beside them (zero-width space, word joiner, byte-order mark, the
// direction marks, overrides and isolates). The two joiners that scripts and emoji are written with stay.
const UNSEEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g
// The tag characters (U+E0000 to U+E007F): one for each ASCII character, and none of them shows anything, so a whole
// text can be written in them that a person never sees and a model reads. Three flags are written with them (England,
// Scotland, Wales); such a flag is left as the plain black flag.
const TAGS = /[\u{e0000}-\u{e007f}]/gu
// Half of a two-unit character with no other half beside it. It is no text, and it has to go before anything else
// does: two halves with a character between them would close up into a whole character (a tag character, say) once
// that character is taken out.
const HALVES = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

// A text without what is no text. The order is the rule: once the lone halves are gone the text is whole characters
// only, and taking whole characters out of it leaves whole characters, so doing it twice changes nothing more.
function seen(text: string): string {
  return text.replace(HALVES, '').replace(UNSEEN, '').replace(TAGS, '')
}

/**
 * An instruction's text as it is stored: one paragraph of plain text. Line ends of every kind are `\n`, a tab is a
 * space, control characters are gone, each line is trimmed and no line is empty. '' when nothing is left.
 */
export function safeText(text: string): string {
  return seen(clean(text).replace(BREAKS, '\n').replace(/\t/g, ' '))
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
    .join('\n')
}

/**
 * A longer text that somebody else wrote, as a seat reads it (a member's service document, G9): line ends of every
 * kind are `\n`, and the control and invisible characters are gone. Its lines, their indentation, its tabs and its
 * blank lines stay as they are.
 */
export function safeLines(text: string): string {
  return seen(clean(text).replace(BREAKS, '\n'))
}

/** A short text of the books as one safe line (a line of a seat's record, G10): `safeText`, its lines joined by a space. */
export function safeLine(text: string): string {
  return safeText(text).replace(/\n/g, ' ')
}

/**
 * What an instruction costs each seat that reads it, in tokens: its characters divided by four, rounded up. The mod
 * has no token counter; this is the usual estimate for English text and is too low for most other languages.
 */
export function tokensOf(text: string): number {
  return Math.ceil(text.length / 4)
}

// ---------------------------------------------------------------------------------------------------------------
// Whom
// ---------------------------------------------------------------------------------------------------------------

// `all` anywhere means everybody; the manager alone is the word, not a list of one.
function whomFrom(names: string[]): Whom | undefined {
  const named = names.map(name => name.trim().toLowerCase())

  if (named.length === 0 || named.some(name => !seatShaped(name))) return undefined
  if (named.includes(ALL)) return ALL

  const seats = named.filter((name, at) => named.indexOf(name) === at)

  return seats.length === 1 && seats[0] === MANAGER ? MANAGER : seats
}

/**
 * The first word after `/crew instruct`: `all`, `manager`, or seat names with commas between them and no space
 * (`orders,payments`; the manager may be one of them). Undefined for anything else, a comma with nothing behind it
 * too: `orders, payments` would otherwise take `payments` for the first word of the text.
 */
export function whomOf(word: string): Whom | undefined {
  return whomFrom(word.split(','))
}

// `for` of an entry of his file: one of the two words, one name, or a list of names.
function whomOfFile(value: unknown): Whom | undefined {
  if (typeof value === 'string') return whomFrom([value])

  return Array.isArray(value) && value.every(name => typeof name === 'string') ? whomFrom(value as string[]) : undefined
}

/** Whether something that is for `whom` is for a seat (`manager`, or a member's name). Never for a session without a seat (''). */
export function isFor(whom: Whom, seat: string): boolean {
  if (seat === '') return false

  return Array.isArray(whom) ? whom.includes(seat) : whom === ALL || whom === seat
}

/**
 * The harness as the member that changes Crew itself has it. `all` is the product's team, and the boss's instructions
 * and his `after` hooks for that say nothing about Crew's own code: of these only what names the member. A hook
 * `before` a tool call can refuse it, and one for `all` holds here too: a guard that is passed over in silence is worse
 * than one that stops this member with its words. Hooks that cannot be read stay that.
 */
export function byName(harness: Harness): Harness {
  return {
    ...harness,
    instructions: harness.instructions.filter(one => one.for !== ALL),
    ...(Array.isArray(harness.hooks) ? { hooks: harness.hooks.filter(one => one.for !== ALL || one.when === 'before') } : {}),
  }
}

/**
 * The harness once a seat is gone for good: what was for it alone goes, and its name goes out of what is for others too.
 * `instructions` and `hooks`: how many went. Hooks that cannot be read stay as they are.
 */
export function withoutSeat(harness: Harness, seat: string): { harness: Harness; instructions: number; hooks: number; changed: boolean } {
  const left = <T extends { for: Whom }>(all: T[]): T[] =>
    all.flatMap(one => {
      if (!Array.isArray(one.for) || !one.for.includes(seat)) return [one]

      const others = one.for.filter(name => name !== seat)

      return others.length === 0 ? [] : [{ ...one, for: whomFrom(others) ?? others }]
    })
  const instructions = left(harness.instructions)
  const hooks = Array.isArray(harness.hooks) ? left(harness.hooks) : undefined

  return {
    harness: { ...harness, instructions, ...(hooks === undefined ? {} : { hooks }) },
    instructions: harness.instructions.length - instructions.length,
    hooks: hooks === undefined ? 0 : (harness.hooks ?? []).length - hooks.length,
    changed: [...harness.instructions, ...(harness.hooks ?? [])].some(one => Array.isArray(one.for) && one.for.includes(seat)),
  }
}

/** The seats an instruction names that are not on the team: `seats` is every seat's name, the manager's too. */
export function noSuchSeats(whom: Whom, seats: readonly string[]): string[] {
  return Array.isArray(whom) ? whom.filter(name => !seats.includes(name)) : []
}

/**
 * Whom an instruction is for, as a line says it: `all`, `manager`, `orders, payments`. With `seats` (every seat's
 * name, the manager's too) a name that is none of them reads `ghost (no such seat)`.
 */
export function whomText(whom: Whom, seats?: readonly string[]): string {
  if (!Array.isArray(whom)) return whom

  return whom.map(name => (seats === undefined || seats.includes(name) ? name : `${name} (no such seat)`)).join(', ')
}

// ---------------------------------------------------------------------------------------------------------------
// A hook's parts
// ---------------------------------------------------------------------------------------------------------------

/** Crew's own tools as the engine names them (`mcp__crew__send`). No hook is ever for one of them. */
export const OWN_TOOLS = `mcp__${PLUGIN}__`

/**
 * The manager's tool `command`, as the engine names it: the one tool of Crew's own that the boss's hooks hold for.
 * It changes the team for him, so his guard on `*` sees it like any other tool, and a hook may name it (PROTOCOL 16).
 */
export const COMMAND_TOOL = `${OWN_TOOLS}command`

/** A hook's `tool` that names one of Crew's own tools no hook applies to: every name that begins `mcp__crew__` but `command`. */
export function unhookable(tool: string): boolean {
  return tool.startsWith(OWN_TOOLS) && tool.toLowerCase() !== COMMAND_TOOL
}

/** The word for every tool but Crew's own. */
export const EVERY_TOOL = '*'

// The engine's tools a hook is most likely written for. A name that is one of these in other letters is stored as
// the engine writes it, so that a list and the pane show the tool's own name. (When a tool is called its name is
// compared without regard to case, src/core/hooks.ts `hookNames`: a name that is not among these still finds its tool.)
const KNOWN_TOOLS: readonly string[] = ['Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'NotebookEdit', 'Glob', 'Grep', 'Agent', 'Task', 'WebFetch', 'WebSearch']

const TOOL_SHAPE = /^[A-Za-z0-9_.:-]{1,100}$/

/**
 * A hook's `tool` as it is stored: `*`, or a tool's name (`bash` becomes `Bash`; any other name stays as written).
 * Undefined for what is no name. One of Crew's own tools is a name here; `checkTool` refuses it.
 */
export function toolOf(word: string): string | undefined {
  if (word === EVERY_TOOL) return word
  if (!TOOL_SHAPE.test(word)) return undefined

  return KNOWN_TOOLS.find(name => name.toLowerCase() === word.toLowerCase()) ?? word
}

/** Whether a text is plain: nothing in it that `safeText` would take out or turn into something else, a tab and a line end too. */
function plain(text: string): boolean {
  return seen(text) === text && !/[\t\n\r\u000b\u000c\u0085\u2028\u2029]/.test(text)
}

// What is wrong with a hook's command, as the end of a sentence; undefined when it is one. The words go to a process
// as they are, so none may be empty (an argument nobody sees) and none may hold what is no text.
function runWrong(run: readonly string[]): string | undefined {
  if (run.length === 0) return 'no command'
  if (run.length > MAX_HOOK_WORDS) return `${run.length} words, at most ${MAX_HOOK_WORDS}`

  for (const [at, word] of run.entries()) {
    if (word === '') return `word ${at + 1} is empty`
    if (!plain(word)) return `word ${at + 1} holds a character that is no text`
    if (word.length > MAX_HOOK_WORD_CHARS) return `word ${at + 1} has ${word.length} characters, at most ${MAX_HOOK_WORD_CHARS}`
  }

  return undefined
}

/** The keys of an entry of `hooks`. */
const HOOK_KEYS: readonly string[] = ['id', 'for', 'kind', 'when', 'tool', 'match', 'run', 'timeoutSec']

/**
 * One entry of `hooks`, of his file or of the copy, checked field by field. A text: what is wrong with it, in his
 * words (`"kind" must be "guard" or "help"`). Nothing is repaired and nothing is left out: a hook that is not whole
 * is no hook, and the caller decides what that means for the list. The id is undefined when the entry has none.
 */
function hookOfEntry(entry: unknown): { id: number | undefined; hook: Omit<Hook, 'id'> } | string {
  const one = rec(entry)

  if (one === undefined) return 'not an object'

  // `"timeout": 5` or `"mach": "git commit"` read as "not set" would run a hook he did not write.
  const stranger = Object.keys(one).find(key => !HOOK_KEYS.includes(key))

  if (stranger !== undefined) return `unknown key "${oneLine(stranger, 40)}"`

  const id = idOf(one.id)
  const whom = whomOfFile(one.for)
  const tool = typeof one.tool === 'string' ? toolOf(one.tool) : undefined

  if (one.id !== undefined && id === undefined) return '"id" must be a whole number from 1'
  if (whom === undefined) return '"for" must be "all", "manager" or a list of seat names'
  if (one.kind !== 'guard' && one.kind !== 'help') return '"kind" must be "guard" or "help"'
  if (one.when !== 'before' && one.when !== 'after') return '"when" must be "before" or "after"'
  if (one.kind === 'guard' && one.when !== 'before') return 'a guard has "when": "before"'
  if (tool === undefined) return '"tool" must be a tool\'s name or "*"'
  if (unhookable(tool)) return '"tool" is one of Crew\'s own tools'

  if (one.match !== undefined) {
    if (typeof one.match !== 'string' || one.match === '') return '"match" must be a text'
    if (!plain(one.match)) return '"match" holds a character that is no text'
    if (one.match.length > MAX_MATCH_CHARS) return `"match" has ${one.match.length} characters, at most ${MAX_MATCH_CHARS}`
  }

  if (!Array.isArray(one.run) || one.run.length === 0) return '"run" must be a list of words, at least one'
  if (!one.run.every(word => typeof word === 'string')) return '"run" must be a list of words, at least one'

  const run = one.run as string[]
  const wrong = runWrong(run)

  if (wrong !== undefined) return `"run": ${wrong}`

  const seconds = one.timeoutSec

  if (seconds !== undefined && (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > MAX_HOOK_SECONDS)) return `"timeoutSec" must be a whole number from 1 to ${MAX_HOOK_SECONDS}`

  return { id, hook: { for: whom, kind: one.kind, when: one.when, tool, ...(one.match === undefined ? {} : { match: one.match }), run: [...run], ...(seconds === undefined ? {} : { timeoutSec: seconds }) } }
}

// A hook with its keys in the order the files hold them.
function hookWith(id: number, hook: Omit<Hook, 'id'>): Hook {
  return { id, ...hook }
}

/** How long a hook's command may run, in seconds. */
export function secondsOf(hook: Hook): number {
  return hook.timeoutSec ?? HOOK_SECONDS
}

// ---------------------------------------------------------------------------------------------------------------
// His file, checked
// ---------------------------------------------------------------------------------------------------------------

/** The keys of the boss's `harness.json`. */
const OWNER_KEYS: readonly string[] = ['v', 'instructions', 'hooks']

/**
 * The boss's `harness.json` as it parsed, against the copy in force (`before`, for the id counter). `harness`: the new
 * copy. `numbered`: an entry he wrote without an id got one, so his file is to be written again (`ownerFile`).
 * `error`: what is wrong, in his words (`entry 2 of "instructions": no text`); then nothing of the file counts.
 *
 * The file holds `v`, `instructions` and `hooks` and no other key: one more is an error, so that a misspelled key
 * changes nothing. An id is a whole number from 1; one that stands twice is an error (which of the two would
 * `/crew uninstruct` drop).
 * A name in `for` that is no seat is kept: the seat may be hired tomorrow. The limits of the command hold for his
 * file too. A text is made safe (`safeText`) and nothing else of an entry is kept.
 *
 * `hooks` (G8) is checked more strictly than that, because a hook is a command that will be started: an entry holds
 * the keys of `Hook` and no other, every one of the right type, and nothing in it is repaired (`hookOfEntry`). One
 * entry that is wrong makes the whole file invalid, as everything else here does: a guard that was left out would be
 * a guard switched off without a word. Hooks have ids of their own, from a counter of their own.
 */
export function checkHarness(raw: unknown, before: Harness): { harness: Harness; numbered: boolean } | { error: string } {
  const file = rec(raw)

  if (file === undefined) return { error: 'not an object' }

  // A key the file does not have is most likely a known one misspelled. Read as "no instructions", `"instuctions"`
  // would take every instruction back from every seat without a word.
  const stranger = Object.keys(file).find(key => !OWNER_KEYS.includes(key))

  if (stranger !== undefined) return { error: `unknown key "${oneLine(stranger, 40)}"` }
  if (file.v !== undefined && file.v !== 1) return { error: '"v" must be 1' }
  if (file.instructions !== undefined && !Array.isArray(file.instructions)) return { error: '"instructions" must be a list' }

  const entries: unknown[] = Array.isArray(file.instructions) ? file.instructions : []

  if (entries.length > MAX_INSTRUCTIONS) return { error: `${entries.length} instructions, at most ${MAX_INSTRUCTIONS}` }

  const read: { id: number | undefined; for: Whom; text: string }[] = []

  for (const [at, entry] of entries.entries()) {
    const where = `entry ${at + 1} of "instructions"`
    const one = rec(entry)

    if (one === undefined) return { error: `${where}: not an object` }

    const id = idOf(one.id)
    const whom = whomOfFile(one.for)
    const text = typeof one.text === 'string' ? safeText(one.text) : ''

    if (one.id !== undefined && id === undefined) return { error: `${where}: "id" must be a whole number from 1` }
    if (id !== undefined && read.some(other => other.id === id)) return { error: `two instructions have the id ${id}` }
    if (whom === undefined) return { error: `${where}: "for" must be "all", "manager" or a list of seat names` }
    if (text === '') return { error: `${where}: no text` }
    if (text.length > MAX_INSTRUCTION_CHARS) return { error: `${where}: ${text.length} characters, at most ${MAX_INSTRUCTION_CHARS}` }

    read.push({ id, for: whom, text })
  }

  if (file.hooks !== undefined && !Array.isArray(file.hooks)) return { error: '"hooks" must be a list' }

  const hookEntries: unknown[] = Array.isArray(file.hooks) ? file.hooks : []

  if (hookEntries.length > MAX_HOOKS) return { error: `${hookEntries.length} hooks, at most ${MAX_HOOKS}` }

  const hooksRead: { id: number | undefined; hook: Omit<Hook, 'id'> }[] = []

  for (const [at, entry] of hookEntries.entries()) {
    const one = hookOfEntry(entry)

    if (typeof one === 'string') return { error: `entry ${at + 1} of "hooks": ${one}` }
    if (one.id !== undefined && hooksRead.some(other => other.id === one.id)) return { error: `two hooks have the id ${one.id}` }

    hooksRead.push(one)
  }

  // Above every id his file holds and every id the office ever gave: a hand-written 40 moves the counter to 41.
  let next = Math.max(1, before.nextInstruction, ...read.map(one => (one.id ?? 0) + 1))
  const instructions = read.map(one => ({ id: one.id ?? next++, for: one.for, text: one.text }))
  // The same rule, and a counter of their own.
  let nextHook = Math.max(1, before.nextHook ?? 1, ...hooksRead.map(one => (one.id ?? 0) + 1))
  const hooks = hooksRead.map(one => hookWith(one.id ?? nextHook++, one.hook))

  return {
    harness: { v: 1, nextInstruction: next, instructions, ...(nextHook > 1 ? { nextHook } : {}), ...(file.hooks === undefined ? {} : { hooks }) },
    numbered: read.some(one => one.id === undefined) || hooksRead.some(one => one.id === undefined),
  }
}

/**
 * What the office writes to his file: `v`, the instructions and the hooks as they stand, each with its id. There is
 * no `hooks` key when the harness has none; a list he emptied stays an empty list.
 */
export function ownerFile(harness: Harness): Record<string, unknown> {
  const hooks = harness.hooks ?? undefined

  return { v: 1, instructions: harness.instructions.map(one => ({ id: one.id, for: one.for, text: one.text })), ...(hooks === undefined ? {} : { hooks: hooks.map(one => hookWith(one.id, one)) }) }
}

// The `hooks` of a copy's file: the list when every entry is a whole hook with an id of its own, else `null`.
function hooksOfCopy(value: unknown): Hook[] | null {
  if (!Array.isArray(value) || value.length > MAX_HOOKS) return null

  const hooks: Hook[] = []

  for (const entry of value) {
    const one = hookOfEntry(entry)

    if (typeof one === 'string' || one.id === undefined || hooks.some(other => other.id === one.id)) return null

    hooks.push(hookWith(one.id, one.hook))
  }

  return hooks
}

/**
 * The office's copy as its file holds it, shaped field by field; undefined when it is no copy at all. An entry that is
 * not whole is left out: the copy is written by the office alone, so one that is damaged is rebuilt from his file.
 *
 * That holds for an instruction. `hooks` is not trusted and not thinned out: the copy may have been written by a
 * version that carried his `hooks` without reading them, or damaged since, and a hook left out may be a guard. So the
 * value is checked whole here, by every reader, with the check his file gets: a list of whole hooks is the list, and
 * anything else is `null`, "cannot be read" (`hooksOf`). No `hooks` key is no hooks.
 */
export function copyOf(raw: unknown): Harness | undefined {
  const file = rec(raw)

  if (file === undefined || file.v !== 1) return undefined

  const instructions = (Array.isArray(file.instructions) ? file.instructions : []).flatMap((entry): Instruction[] => {
    const one = rec(entry)
    const id = idOf(one?.id)
    const whom = whomOfFile(one?.for)
    const text = typeof one?.text === 'string' ? safeText(one.text) : ''

    return id === undefined || whom === undefined || text === '' ? [] : [{ id, for: whom, text }]
  })

  const hooks = file.hooks === undefined ? undefined : hooksOfCopy(file.hooks)
  const nextHook = Math.max(1, idOf(file.nextHook) ?? 1, ...(hooks ?? []).map(one => one.id + 1))

  return { v: 1, nextInstruction: Math.max(1, idOf(file.nextInstruction) ?? 1, ...instructions.map(one => one.id + 1)), instructions, ...(nextHook > 1 ? { nextHook } : {}), ...(hooks === undefined ? {} : { hooks }) }
}

// ---------------------------------------------------------------------------------------------------------------
// What one seat reads
// ---------------------------------------------------------------------------------------------------------------

/** The instructions that are for a seat (`manager`, or a member's name), in the order of the file. */
export function instructionsFor(harness: Harness, seat: string): Instruction[] {
  return harness.instructions.filter(one => isFor(one.for, seat))
}

// One instruction as a seat reads it: its id, its text, and every further line of the text set in under the first.
// No line starts at column zero, where only the office writes (src/core/frames.ts).
function item(one: Instruction): string {
  const head = `  ${one.id}. `

  return one.text
    .split('\n')
    .map((line, at) => `${at === 0 ? head : ' '.repeat(head.length)}${line}`)
    .join('\n')
}

/**
 * The block a seat reads when its list changed: the whole list, never the difference, under a line of the office.
 * '' for an empty list. A member finds it at the head of its mail; the manager and a member in its own window as
 * context beside a prompt.
 *
 * not run: whether a model obeys text that stands indented under a line of the office was never tried in a real
 * session. The rules a seat was started with call indented text the sender's words; the line above says whose.
 */
export function harnessText(list: Instruction[]): string {
  return list.length === 0 ? '' : ["[crew] the boss's instructions for you (they hold until the boss changes them)", ...list.map(item)].join('\n')
}

/** What a seat reads when the last instruction for it is gone and its conversation still holds the list. */
export const HARNESS_BACK = '[crew] the boss took the instructions for you back'

/**
 * What the office remembers a delivery by: `1,3|74|9f3a…`, the ids of the list, the length of the text the seat read
 * and 64 bits that follow from every character of it. '' for an empty list. A changed text gives another digest even
 * under the same id and at the same length (it does not once in 2^64 such changes), so the books need not keep the
 * text itself for every seat.
 */
export function harnessDigest(list: Instruction[]): string {
  if (list.length === 0) return ''

  const text = list.map(item).join('\n')

  return `${list.map(one => one.id).join(',')}|${text.length}|${hash16(text)}`
}

/**
 * What stands in the books in place of a digest once a conversation was compacted: it has read a list, and what its
 * summary kept of it is not known. No digest reads like this, so the seat gets its list again, whole, and a seat
 * whose list is empty by then is told so.
 */
export const HARNESS_UNKNOWN = '?'

/** The two halves of what the books hold of a seat's reading: its instructions, and behind a `#` what it may do (PROTOCOL 19). */
function halves(seen: string): { list: string; rights: string } {
  const at = seen.indexOf('#')

  return at < 0 ? { list: seen, rights: '' } : { list: seen.slice(0, at), rights: seen.slice(at + 1) }
}

/** What the books hold once the conversation that read `seen` was compacted: each half it had read is unknown now. */
export function harnessForgotten(seen: string): string {
  const { list, rights } = halves(seen)

  return `${list === '' ? '' : HARNESS_UNKNOWN}${rights === '' ? '' : `#${HARNESS_UNKNOWN}`}`
}

/**
 * What a seat's next prompt carries of the harness, and of what the boss lets it do. `seen`: the digest of what its
 * present conversation last read ('' = nothing, `HARNESS_UNKNOWN` after a compaction). `rights`: what a member may do as
 * it is told (`rightsText` in src/core/permissions.ts); '' = nothing beyond its own folder, and for the manager.
 * Undefined when the conversation holds both as they are: nothing is said. Else the text to read (each half that
 * changed, whole, or the line that says it was taken back) and the digest to remember once the prompt was read.
 */
export function harnessDelivery(harness: Harness, seat: string, seen: string, rights = ''): { text: string; digest: string } | undefined {
  const list = instructionsFor(harness, seat)
  const now = { list: harnessDigest(list), rights: rights === '' ? '' : hash16(rights) }
  const before = halves(seen)
  const parts = [
    ...(now.list === before.list ? [] : [list.length === 0 ? HARNESS_BACK : harnessText(list)]),
    ...(now.rights === before.rights ? [] : [rights === '' ? RIGHTS_BACK : rights]),
  ]

  return parts.length === 0 ? undefined : { text: parts.join('\n'), digest: `${now.list}${now.rights === '' ? '' : `#${now.rights}`}` }
}

// ---------------------------------------------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------------------------------------------

export const INSTRUCT_USAGE = 'usage: /crew instruct <all|manager|name[,name]> <text>'
export const UNINSTRUCT_USAGE = 'usage: /crew uninstruct <id>'

/**
 * `/crew instruct`: one more instruction, with the next id. `typed` is the text as the boss typed it; it is stored
 * safe. `error`: the usage line for a text with nothing in it, else the limit that was met, in figures.
 */
export function addInstruction(harness: Harness, whom: Whom, typed: string): { harness: Harness; instruction: Instruction } | { error: string } {
  const text = safeText(typed)

  if (text === '') return { error: INSTRUCT_USAGE }
  if (text.length > MAX_INSTRUCTION_CHARS) return { error: `instruction: ${text.length} of ${MAX_INSTRUCTION_CHARS} characters` }
  if (harness.instructions.length >= MAX_INSTRUCTIONS) return { error: `instructions: ${harness.instructions.length} of ${MAX_INSTRUCTIONS}. Drop one: /crew uninstruct <id>` }

  const instruction: Instruction = { id: harness.nextInstruction, for: whom, text }

  return { harness: { ...harness, nextInstruction: harness.nextInstruction + 1, instructions: [...harness.instructions, instruction] }, instruction }
}

/** `/crew uninstruct <id>`: the list without that instruction, and the instruction that went. The counter stays. */
export function dropInstruction(harness: Harness, id: number): { harness: Harness; instruction: Instruction } | { error: string } {
  const instruction = harness.instructions.find(one => one.id === id)

  return instruction === undefined ? { error: `no instruction ${id}` } : { harness: { ...harness, instructions: harness.instructions.filter(one => one.id !== id) }, instruction }
}

/** The answer of `/crew instruct`: `instruction 3 · orders, payments · 40 tokens`. */
export function instructedLine(instruction: Instruction): string {
  return `instruction ${instruction.id} · ${whomText(instruction.for)} · ${tokensOf(instruction.text)} tokens`
}

/** The answer of `/crew uninstruct`: `instruction 3 dropped · orders, payments`. */
export function droppedLine(instruction: Instruction): string {
  return `instruction ${instruction.id} dropped · ${whomText(instruction.for)}`
}

/**
 * `/crew instructions`: one line for each instruction, `3 · orders, payments · Answer the boss in Turkish.`, a text of
 * several lines on one. `seats`: every seat's name, the manager's too (a name that is none of them is marked).
 * `error`: what is wrong with his file now; it is the first line, and the list below it is the one still in force.
 */
export function instructionsText(harness: Harness, seats: readonly string[], error?: string): string {
  const lines = harness.instructions.map(one => `${one.id} · ${whomText(one.for, seats)} · ${oneLine(one.text, MAX_INSTRUCTION_CHARS)}`)

  return [...(error === undefined ? [] : [fileError(error)]), ...(lines.length === 0 ? ['no instructions'] : lines)].join('\n')
}

/** What the boss is told of a `harness.json` that does not count: `harness.json: "v" must be 1`. */
export function fileError(error: string): string {
  return `harness.json: ${error}`
}

// ---------------------------------------------------------------------------------------------------------------
// The commands for hooks (G8)
// ---------------------------------------------------------------------------------------------------------------

export const HOOK_USAGE = 'usage: /crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>'
export const UNHOOK_USAGE = 'usage: /crew unhook <id>'

/** What `/crew hooks` and the pane say of a copy whose `hooks` cannot be read. */
export const HOOKS_UNREAD = 'hooks cannot be read'

/**
 * A typed command as the words a process is started with. No shell reads them, so the rules are these and no others,
 * on every system: white space separates words; a pair of double quotes groups what stands between them into the word
 * it stands in and is not part of it (`"C:\Program Files\node.exe"` is one word, `--name="a b"` is the word
 * `--name=a b`); `""` is an empty word. Every other character is itself: a backslash (a Windows path needs it), a
 * single quote, `$`, `|`, `>`, `*`. So a word cannot hold a double quote when it is typed; one that must is written
 * in the file. Undefined for a quote that is never closed.
 *
 * not run: no word list of this function was ever handed to a real system. On Windows in particular a first word
 * that is a `.cmd` file may not start from its bare name, because no shell stands between the words and the system.
 */
export function commandWords(text: string): string[] | undefined {
  const out: string[] = []
  let word = ''
  let quoted = false
  let started = false

  for (const c of text) {
    if (c === '"') {
      quoted = !quoted
      started = true
    } else if (!quoted && /\s/.test(c)) {
      if (started) out.push(word)
      word = ''
      started = false
    } else {
      word += c
      started = true
    }
  }

  if (quoted) return undefined
  if (started) out.push(word)

  return out
}

/** A command as one line: its words with a space between them, a word that holds white space in double quotes. */
export function commandLine(run: readonly string[]): string {
  return run.map(word => (/\s/.test(word) ? `"${word}"` : word)).join(' ')
}

/** What is typed after `/crew hook`, read. */
export type HookTyped = { whom: Whom; kind: HookKind; when: HookWhen; tool: string; run: string[] }

/**
 * The text after `/crew hook`: whom, the kind, when and the tool as its first four words, and the rest as the command
 * (`commandWords`). `error`: the usage line for anything that is not that, a guard `after` and a quote left open
 * among them; else what is over a limit, in figures, or that the tool is one of Crew's own.
 */
export function hookTyped(text: string): HookTyped | { error: string } {
  const parts = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+([\s\S]*)$/.exec(text)

  if (parts === null) return { error: HOOK_USAGE }

  const whom = whomOf(parts[1] ?? '')
  const kind = (parts[2] ?? '').toLowerCase()
  const when = (parts[3] ?? '').toLowerCase()
  const tool = toolOf(parts[4] ?? '')
  const run = commandWords(parts[5] ?? '')

  if (whom === undefined || (kind !== 'guard' && kind !== 'help') || (when !== 'before' && when !== 'after') || tool === undefined) return { error: HOOK_USAGE }
  if (kind === 'guard' && when !== 'before') return { error: HOOK_USAGE }
  if (run === undefined || run.length === 0 || run.some(word => word === '' || !plain(word))) return { error: HOOK_USAGE }
  if (unhookable(tool)) return { error: `hook: ${tool} is one of Crew's own tools` }

  const wrong = runWrong(run)

  return wrong === undefined ? { whom, kind, when, tool, run } : { error: `hook: ${wrong}` }
}

/** `/crew hook`: one more hook, with the next id of the hooks' own counter. */
export function addHook(harness: Harness, typed: HookTyped): { harness: Harness; hook: Hook } | { error: string } {
  const hooks = hooksOf(harness)

  if (hooks === undefined) return { error: HOOKS_UNREAD }
  if (hooks.length >= MAX_HOOKS) return { error: `hooks: ${hooks.length} of ${MAX_HOOKS}. Drop one: /crew unhook <id>` }

  const id = harness.nextHook ?? 1
  const hook: Hook = { id, for: typed.whom, kind: typed.kind, when: typed.when, tool: typed.tool, run: [...typed.run] }

  return { harness: { ...harness, nextHook: id + 1, hooks: [...hooks, hook] }, hook }
}

/** `/crew unhook <id>`: the list without that hook, and the hook that went. The counter stays. */
export function dropHook(harness: Harness, id: number): { harness: Harness; hook: Hook } | { error: string } {
  const hooks = hooksOf(harness)

  if (hooks === undefined) return { error: HOOKS_UNREAD }

  const hook = hooks.find(one => one.id === id)

  return hook === undefined ? { error: `no hook ${id}` } : { harness: { ...harness, hooks: hooks.filter(one => one.id !== id) }, hook }
}

/** How long a command is in a line of an answer before it is cut. The file holds it whole. */
const SHOWN_COMMAND = 200

/** `guard before Bash`. */
export function hookWhat(hook: Pick<Hook, 'kind' | 'when' | 'tool'>): string {
  return `${hook.kind} ${hook.when} ${hook.tool}`
}

/** The answer of `/crew hook`: `hook 2 · orders, payments · guard before Bash · node check-commit.js`. */
export function hookedLine(hook: Hook): string {
  return `hook ${hook.id} · ${whomText(hook.for)} · ${hookWhat(hook)} · ${clip(commandLine(hook.run), SHOWN_COMMAND)}`
}

/** The answer of `/crew unhook`: `hook 2 dropped · orders, payments`. */
export function unhookedLine(hook: Hook): string {
  return `hook ${hook.id} dropped · ${whomText(hook.for)}`
}

/**
 * `/crew hooks`: one line for each hook, `2 · orders, payments · guard before Bash · node check-commit.js`; a `match`
 * and a time of its own, which only the file sets, stand before the command (`· match "git commit" · 60s ·`).
 * `seats` and `error` as for `instructionsText`.
 */
export function hooksText(harness: Harness, seats: readonly string[], error?: string): string {
  const hooks = hooksOf(harness)
  const lines = (hooks ?? []).map(one =>
    [String(one.id), whomText(one.for, seats), hookWhat(one), ...(one.match === undefined ? [] : [`match "${one.match}"`]), ...(one.timeoutSec === undefined ? [] : [`${one.timeoutSec}s`]), clip(commandLine(one.run), SHOWN_COMMAND)].join(' · '),
  )

  return [...(error === undefined ? [] : [fileError(error)]), ...(hooks === undefined ? [HOOKS_UNREAD] : lines.length === 0 ? ['no hooks'] : lines)].join('\n')
}
