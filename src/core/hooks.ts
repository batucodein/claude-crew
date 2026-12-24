// The rules of the boss's hooks (G8). Pure: which hooks apply to one tool call, which tools have a guard for a seat,
// the line a command reads on its standard input, and what a command's end means. Nothing here starts a command or
// reads a file; what a hook is, and how one is written and listed, is src/core/harness.ts.

import { DEV_TOOLS, MANAGER_TOOLS, MEMBER_TOOLS } from './frames'
import { COMMAND_TOOL, EVERY_TOOL, OWN_TOOLS, isFor, safeLine, safeText, secondsOf } from './harness'
import type { Hook, HookWhen } from './harness'
import { clip, completeLines, parseJson } from './text'

// ---------------------------------------------------------------------------------------------------------------
// Which hooks apply
// ---------------------------------------------------------------------------------------------------------------

// The tools Crew registers that no hook applies to, as the engine names them: `mcp__crew__send`, `…card`, `…work`,
// `…status`, `…spend`, `…change`, `…release`. Not `…command`: it changes the team for the boss, and his hooks hold for it as for any tool.
const OWN_NAMES: readonly string[] = [...MANAGER_TOOLS, ...MEMBER_TOOLS, ...DEV_TOOLS].map(tool => `${OWN_TOOLS}${tool.name}`).filter(name => name !== COMMAND_TOOL)

/**
 * Whether a tool is one of Crew's own that no hook applies to (`mcp__crew__send`): a guard on `*` must not keep a
 * member from reporting to its office. The manager's `mcp__crew__command` is not one: his hooks hold for it. By its
 * whole name, never by how it begins: a tool of another server that is also called `crew` (`mcp__crew__shell`) is
 * not Crew's, and a guard on `*` holds for it.
 */
export function ownTool(tool: string): boolean {
  return OWN_NAMES.includes(tool)
}

// Two names of one tool. The engine writes a tool's name one way (`Bash`); a name in other letters (`bash`, a tool
// whose name the office does not know to spell) is still that tool, so that a guard is never one that cannot run.
function sameTool(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/**
 * Whether a hook's `tool` names the tool that is called: the same name (in whatever case), `Bash` for the PowerShell
 * tool too (both are the seat's shell; which one a seat has depends on the machine), `*` for every tool. Never one
 * of Crew's own.
 */
export function hookNames(hook: Pick<Hook, 'tool'>, tool: string): boolean {
  if (ownTool(tool)) return false

  return hook.tool === EVERY_TOOL || sameTool(hook.tool, tool) || (sameTool(hook.tool, 'Bash') && sameTool(tool, 'PowerShell'))
}

/** The input field that holds a shell tool's command line. */
const SHELL_TOOLS: readonly string[] = ['bash', 'powershell']
/** The input field that holds the file a file tool works on. */
const FILE_ARG: Readonly<Record<string, string>> = { read: 'file_path', edit: 'file_path', write: 'file_path', notebookedit: 'notebook_path' }

/** How deep an input is read, for `match` and for the line a command gets. Deeper than any tool's input; a bound so that reading always ends. */
const MAX_DEPTH = 32

// Every text a value holds, down to `MAX_DEPTH` (the names of its fields are not among them).
function texts(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null || depth >= MAX_DEPTH) return []

  return (Array.isArray(value) ? value : Object.values(value)).flatMap(one => texts(one, depth + 1))
}

// Whether a value goes deeper than `texts` reads.
function deeper(value: unknown, depth = 0): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (depth >= MAX_DEPTH) return true

  return (Array.isArray(value) ? value : Object.values(value)).some(one => deeper(one, depth + 1))
}

// The field of a tool's input that `match` is looked for in; undefined for a tool that has none Crew knows.
function matchField(tool: string): string | undefined {
  const name = tool.toLowerCase()

  return SHELL_TOOLS.includes(name) ? 'command' : Object.hasOwn(FILE_ARG, name) ? FILE_ARG[name] : undefined
}

/**
 * The texts of a tool call that a hook's `match` is looked for in. A shell tool: its command line. A file tool: its
 * file path, as the tool was given it. Any other tool (a search, a fetch, another mod's tool), and a shell or file
 * tool whose input has no such field: every text of its input, at any depth. So a hook with a `match` is never
 * skipped because the tool has no field Crew knows: what it is given is searched whole.
 */
export function matchTexts(tool: string, input: Record<string, unknown>): string[] {
  const field = matchField(tool)
  const value = field === undefined ? undefined : input[field]

  return typeof value === 'string' ? [value] : texts(input)
}

// Whether a call cannot be searched whole for a `match`: its input is no object, or it is one that is searched whole
// and goes deeper than the search reads. A `match` then keeps no hook from the call: a text nobody looked at may be
// the one the hook is for.
function unsearched(tool: string, input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return true

  const field = matchField(tool)

  return !(field !== undefined && typeof (input as Record<string, unknown>)[field] === 'string') && deeper(input)
}

/** One tool call of a seat, before or after it ran. `seat`: `manager`, or a member's name; '' for a session that has no seat. */
export type HookCall = { seat: string; when: HookWhen; tool: string; input: Record<string, unknown> }

// A text as `match` is looked for in it: in small letters, and with every `\` as a `/`. One file has many spellings
// (`C:\code\Migrations\1.sql` and `c:/code/migrations/1.sql` are the same file on Windows), and a hook that misses
// one of them is a guard that does not run. So the comparison only ever finds more, never less.
function loose(text: string): string {
  return text.toLowerCase().replace(/\\/g, '/')
}

/** Whether a hook's `match` stands in one of a call's texts (`matchTexts`): without regard to case, a `\` read as a `/`. */
export function matches(match: string, texts: readonly string[]): boolean {
  const wanted = loose(match)

  return texts.some(text => loose(text).includes(wanted))
}

/**
 * The hooks that apply to one tool call, in the order of their ids (the order they run in; the first refusal ends
 * it). A hook applies when it is for the seat (`all` is every seat and the manager; never a session without a seat),
 * is for this side of the call (`when`), names the tool (`hookNames`), and its `match`, when it has one, stands in
 * one of the call's texts (`matchTexts`, `matches`). A call that cannot be searched whole (its input is no object,
 * or is nested deeper than the search reads) is a call every such hook applies to.
 *
 * `match` chooses the calls a command is started for; it is no fence. It is a text that is looked for, and a command
 * line can say one thing in many ways (`git  commit`, `git -C . commit`). What must hold whatever the call looks like
 * is a hook without a `match`, whose command reads the call and decides.
 */
export function hooksFor(hooks: readonly Hook[], call: HookCall): Hook[] {
  return hooks
    .filter(hook => isFor(hook.for, call.seat) && hook.when === call.when && hookNames(hook, call.tool))
    .filter(hook => hook.match === undefined || unsearched(call.tool, call.input) || matches(hook.match, matchTexts(call.tool, call.input)))
    .sort((a, b) => a.id - b.id)
}

/** The tools that have a guard for one seat: every tool but Crew's own (`all`), or the tools named. */
export type Guarded = { all: boolean; tools: string[] }

/** No guard for the seat. A fresh value each time. */
export function noGuards(): Guarded {
  return { all: false, tools: [] }
}

/**
 * Which tools have a guard for a seat. A session keeps this in memory, so that a call of such a tool is refused when
 * the code that would run the guard breaks. A hook's `match` is not looked at: when the hooks cannot be worked out,
 * whether a call matches cannot either, so every call of a guarded tool counts.
 */
export function guardedTools(hooks: readonly Hook[], seat: string): Guarded {
  const guards = hooks.filter(hook => hook.kind === 'guard' && isFor(hook.for, seat))
  const tools = guards.map(hook => hook.tool).filter(tool => tool !== EVERY_TOOL)

  return { all: guards.some(hook => hook.tool === EVERY_TOOL), tools: tools.filter((tool, at) => tools.indexOf(tool) === at).sort() }
}

/** Whether a tool is among the guarded ones, by the rule of `hookNames` (any case; `Bash` stands for the PowerShell tool here too). Never one of Crew's own. */
export function isGuarded(guarded: Guarded, tool: string): boolean {
  if (ownTool(tool)) return false

  return guarded.all || guarded.tools.some(name => hookNames({ tool: name }, tool))
}

// ---------------------------------------------------------------------------------------------------------------
// What a command reads
// ---------------------------------------------------------------------------------------------------------------

/**
 * The longest text of a tool's input a helper's command is given, in chars; a longer one is cut to this.
 *
 * not run: the number is a guess at what a command that does not read its input can be sent without harm. No real
 * command was ever sent a line of any length.
 */
export const MAX_INPUT_TEXT = 8000

// `text` cut to `max` chars, and never between the two halves of one character.
function head(text: string, max: number): string {
  if (text.length <= max) return text

  const last = text.charCodeAt(max - 1)

  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

// A value as JSON can hold it, every text of it cut to `max` chars. `mark` is called when something was cut or left
// out.
function cutTexts(value: unknown, max: number, mark: () => void, depth = 0): unknown {
  if (typeof value === 'string') {
    if (value.length > max) mark()

    return head(value, max)
  }

  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean' || value === null) return value
  if (typeof value !== 'object') return null

  if (depth >= MAX_DEPTH) {
    mark()

    return null
  }

  if (Array.isArray(value)) return value.map(one => cutTexts(one, max, mark, depth + 1))

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, one]) => one !== undefined && typeof one !== 'function' && typeof one !== 'symbol')
      .map(([name, one]) => [name, cutTexts(one, max, mark, depth + 1)]),
  )
}

/** One tool call as a hook's command is told of it. `error`: for `after` only, whether the tool failed (absent = it did not). */
export type HookTold = HookCall & { cwd: string; error?: boolean }

// The line for a call, every text of its input cut to `max` chars; `cut`: something of the input is not in it.
function lineOf(told: HookTold, max: number): { line: string; cut: boolean } {
  let cut = false
  const input = cutTexts(told.input, max, () => {
    cut = true
  })
  const line = JSON.stringify({
    hook_event_name: told.when === 'before' ? 'PreToolUse' : 'PostToolUse',
    tool_name: told.tool,
    tool_input: input,
    cwd: told.cwd,
    ...(told.when === 'after' ? { tool_error: told.error === true } : {}),
    seat: told.seat,
    ...(cut ? { cut: true } : {}),
  })

  return { line: line.replace(/[\u0085\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`), cut }
}

/**
 * The one line of JSON a helper's command reads on its standard input, without a line end. The field names are those
 * Claude Code gives its own hooks, so a script written for those reads this: `hook_event_name` (`PreToolUse` before,
 * `PostToolUse` after), `tool_name`, `tool_input`, `cwd`, and after the call `tool_error`. `seat` is Crew's own.
 * A text of the input longer than `MAX_INPUT_TEXT` is cut to that, and then `"cut": true` stands at the end.
 *
 * It is one line whatever the input holds: JSON writes a line feed as `\n`, and the three line ends it would leave
 * as they are (U+0085, U+2028, U+2029) are written as escapes here. Nothing of it is ever put on a command line.
 *
 * A guard does not read this line: see `guardInput`.
 *
 * not run: no real command ever read this. A command that ends without reading a long line may leave the writer with
 * a closed pipe; what the machine does then is not known.
 */
export function hookInput(told: HookTold): string {
  return lineOf(told, MAX_INPUT_TEXT).line
}

/** The longest line a guard is given, in chars: as much as the engine keeps of what a command writes. */
export const MAX_GUARD_INPUT = 4_000_000

/**
 * The line a guard's command reads: the same line as a helper's with nothing of the input cut, or undefined when
 * the call cannot be shown whole (the line would be longer than `MAX_GUARD_INPUT`, or the input is nested deeper than
 * any tool's). A guard judges the call, so it reads all of it: a command that was shown the first 8,000 characters
 * of a command line would let through whatever stands behind them, and a script written for Claude Code's own hooks
 * does not know that a text was cut. A call that cannot be shown whole is refused for a guard, never shown in part
 * (`hookEnd` with `size`).
 *
 * not run: no real command ever read such a line. If the machine fails a command that ends without reading a long
 * line, a guard that does not read its input refuses every large call; it never lets one through.
 */
export function guardInput(told: HookTold): string | undefined {
  const whole = lineOf(told, Number.MAX_SAFE_INTEGER)

  return whole.cut || whole.line.length > MAX_GUARD_INPUT ? undefined : whole.line
}

// ---------------------------------------------------------------------------------------------------------------
// What a command's end means
// ---------------------------------------------------------------------------------------------------------------

/** How much of what a command wrote anybody reads, in chars. */
export const MAX_SAID = 500
/** How much of its first line stands in the line that is left for the boss. */
const MAX_SAID_LINE = 120
// How much of a stream is looked at for those: a command may write megabytes.
const SAID_READ = 4000

// What a command wrote, as text that may stand before a model and on a screen: the start of it, made safe, at most
// `MAX_SAID` chars. '' when it wrote nothing that shows.
function shown(stream: string): string {
  return head(safeText(stream.slice(0, SAID_READ)), MAX_SAID).trimEnd()
}

/**
 * What a hook's command said: the first `MAX_SAID` chars of its standard error, or of its standard output when the
 * other shows nothing, as `safeText` leaves them. A stranger's text: whoever shows it sets every line of it but the
 * first in from column zero (`hookEnd` does).
 */
export function hookSaid(out: string, err: string): string {
  return shown(err) || shown(out)
}

// A text behind a head of Crew's own, every further line of it set in: no line of a command's text starts at column
// zero, where the office and the engine write.
function behind(headText: string, text: string): string {
  return `${headText}${text.split('\n').join('\n  ')}`
}

/**
 * How a hook's command ended: with a code, or it could not be started (`start`), or it ran longer than its time and
 * was stopped (`time`). `size`: it was not started, because it is a guard and the call cannot be shown to it whole
 * (`guardInput`).
 */
export type HookEnd = { code: number } | 'start' | 'time' | 'size'

/** The reasons a line can name (`hookEnd`), and no other: what is read back from a seat's file is checked against them. */
const REASON = /^(?:exit (?:-?\d{1,12}|\?)|timed out after \d{1,4}s|could not start|input too large|refused)$/

/**
 * What a command's end means for the tool call.
 * `does`: `go`, the call goes on (or, after it, nothing more happens); `refuse`, the call is not made and the model
 * reads `text` in its place; `note`, the call goes on and the model reads `text` after its result.
 * `line`: what is left for the boss, when there is something; `about` says which kind of line it is and `reason` what
 * tells two lines of one hook apart (`exit 3`, `timed out after 30s`, `could not start`, `input too large`; `refused`
 * for every refusal), so that whoever leaves the lines can leave one for each hook and reason, and one for a hook's first
 * refusal.
 */
export type HookVerdict = { does: 'go' } | { does: 'go'; line: string; about: 'failed'; reason: string } | { does: 'refuse'; text: string; line: string; about: 'failed' | 'refused'; reason: string } | { does: 'note'; text: string }

/**
 * What the end of a hook's command means (G8). The kind of the hook decides, never the seat:
 *
 * | The command                                   | a guard (always before)   | a helper before        | a helper after |
 * | ends with 0                                   | go                        | go                     | go             |
 * | ends with 2                                   | refuse, with what it said | go, and a note         | a note         |
 * | any other code, cannot start, over its time   | refuse: it failed         | go, and a line         | a line         |
 * | not started: the call cannot be shown whole   | refuse: it failed         | (a helper reads a cut) |                |
 *
 * 2 is "no", as for Claude Code's own hooks. A helper never refuses: its "no" is a note for the model, and a note
 * that would be empty is none. A command that failed leaves a line whatever its kind; a guard's refusal leaves one
 * too (a shell ends with 2 for a script it cannot read, so a broken guard looks like a refusal).
 *
 * The texts: `Refused by the boss's hook 2: <what it said>` (`Refused by the boss's hook 2.` when it said nothing),
 * `The boss's hook 2 failed (exit 3), so this is refused.`, `Note from the boss's hook 2: <what it said>`; the lines
 * `orders: hook 2 failed: exit 3` and `orders: hook 2 refused: <its first line>` (`orders: hook 2 refused` when it
 * said nothing). What it said is `hookSaid`.
 */
export function hookEnd(hook: Hook, seat: string, end: HookEnd, out: string, err: string): HookVerdict {
  const code = typeof end === 'string' ? undefined : end.code

  if (code === 0) return { does: 'go' }

  if (code === 2) {
    const said = hookSaid(out, err)

    if (hook.kind !== 'guard') return said === '' ? { does: 'go' } : { does: 'note', text: behind(`Note from the boss's hook ${hook.id}: `, said) }

    const first = clip(said.split('\n')[0] ?? '', MAX_SAID_LINE)

    return {
      does: 'refuse',
      text: said === '' ? `Refused by the boss's hook ${hook.id}.` : behind(`Refused by the boss's hook ${hook.id}: `, said),
      line: `${seat}: hook ${hook.id} refused${first === '' ? '' : `: ${first}`}`,
      about: 'refused',
      reason: 'refused',
    }
  }

  // A code that is no whole number (the machine answered something else) reads `exit ?`: it is not 0, so it failed.
  const reason = end === 'start' ? 'could not start' : end === 'time' ? `timed out after ${secondsOf(hook)}s` : end === 'size' ? 'input too large' : `exit ${typeof code === 'number' && Number.isSafeInteger(code) ? code : '?'}`
  const line = `${seat}: hook ${hook.id} failed: ${reason}`

  return hook.kind === 'guard' ? { does: 'refuse', text: `The boss's hook ${hook.id} failed (${reason}), so this is refused.`, line, about: 'failed', reason } : { does: 'go', line, about: 'failed', reason }
}

/**
 * What becomes of a tool call when the code that handles it broke past every catch of its own: the last resort of
 * the wiring (G8). `ran`: the tool had already run, so its result stands (refusing then would undo nothing). Before
 * that, a member's session refuses whatever the tool (`guard`: it runs unattended), and any seat refuses a tool the
 * boss has put a guard on (`hooks`): the kind of the hook decides, never the seat. Anything else goes on (`on`), as
 * it always did in the boss's own terminal.
 */
export function whenBroken(ran: boolean, member: boolean, guarded: boolean): 'on' | 'guard' | 'hooks' {
  return ran ? 'on' : member ? 'guard' : guarded ? 'hooks' : 'on'
}

/**
 * What the model reads in place of a tool's result when the session cannot work out the boss's hooks for a tool that
 * has a guard (`isGuarded`): the code that runs them broke, or the copy of the harness cannot be read.
 */
export const HOOKS_CLOSED = "The boss's hooks could not be checked for this call; nothing was run."

// ---------------------------------------------------------------------------------------------------------------
// The lines a member's run leaves: `<office>/.crew/harness/<seat>.jsonl`
// ---------------------------------------------------------------------------------------------------------------

/** How many lines a seat's file keeps: the last ones. */
export const MAX_HOOK_LINES = 50
// How much of a line anybody reads. A line of Crew's own is shorter: a seat's name, a hook's id and 120 chars.
const MAX_HOOK_LINE = 240

/**
 * One line a hook left in a member's run (G8): which hook, whether it `failed` or `refused`, the `reason` that tells
 * two lines of one hook apart (`exit 3`, `timed out after 30s`, `could not start`, `refused`), and the `line` for the
 * boss as `hookEnd` wrote it. `at`: when.
 */
export type HookLine = { at: number; hook: number; about: 'failed' | 'refused'; reason: string; line: string }

/**
 * A line of the file with exactly the fields of the type, or undefined for what is none. The file is written by a
 * member's session and read by the office, which shows it to the boss: its two texts are read as a stranger's, one
 * safe line each, cut.
 */
export function hookLineOf(raw: unknown): HookLine | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined

  const r = raw as Record<string, unknown>

  if (typeof r.at !== 'number' || !Number.isFinite(r.at) || typeof r.hook !== 'number' || !Number.isSafeInteger(r.hook) || r.hook < 1) return undefined
  if ((r.about !== 'failed' && r.about !== 'refused') || typeof r.reason !== 'string' || typeof r.line !== 'string') return undefined

  // The reason is one of Crew's own, of the kind the line says it is about: the office tells the boss once for each
  // hook and reason, so a file that held reasons of its own making would have him told without end.
  if (!REASON.test(r.reason) || (r.about === 'refused') !== (r.reason === 'refused')) return undefined

  const line = clip(safeLine(r.line), MAX_HOOK_LINE)

  return line === '' ? undefined : { at: r.at, hook: r.hook, about: r.about, reason: r.reason, line }
}

/** The lines of a seat's file, oldest first. What is no line is left out; a last line that is half written is too. */
export function hookLines(text: string | undefined): HookLine[] {
  return completeLines(text ?? '').flatMap(one => hookLineOf(parseJson<unknown>(one)) ?? [])
}

/** A seat's file with one more line, as its writer writes it whole: the last `MAX_HOOK_LINES` lines. */
export function withHookLine(text: string | undefined, line: HookLine): string {
  return [...hookLines(text), ...(hookLineOf(line) === undefined ? [] : [line])]
    .slice(-MAX_HOOK_LINES)
    .map(one => `${JSON.stringify(one)}\n`)
    .join('')
}

/** The key the office remembers a line by, so that the boss is told once for each hook and reason of a seat (`HostFile.told`). The hook's id stands first: a hook that is dropped takes its keys with it. */
export function hookToldKey(seat: string, line: Pick<HookLine, 'hook' | 'reason'>): string {
  return `hook:${line.hook}:${seat}:${line.reason}`
}

/** The id of the hook such a key is of; undefined for a key of something else. */
export function hookOfToldKey(key: string): number | undefined {
  const found = /^hook:(\d+):/.exec(key)

  return found === null ? undefined : Number(found[1])
}
