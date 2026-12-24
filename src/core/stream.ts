// Reading the stream-json output of one `claude -p` run (PROTOCOL 6, 8). Pure. The event shapes read here are the ones
// Claude Code 2.1.321 wrote; trimmed recordings are in tests/fixtures/stream.ts.

import { isUnder, key, norm } from './paths'
import { clean, clip, parseJson } from './text'
import type { FailureMove, RunOutcome } from './types'

export type StreamEvent = Record<string, unknown>

function rec(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Assembles stdout pieces (which split anywhere) into parsed JSON lines. Lines that are not JSON objects are dropped. */
export function lineReader(): { push: (text: string) => StreamEvent[] } {
  // What came after the last `\n`: a line is complete only once its line end has arrived.
  let rest = ''

  return {
    push(text: string): StreamEvent[] {
      const lines = (rest + text).split('\n')
      const events: StreamEvent[] = []

      rest = lines.pop() ?? ''

      for (const line of lines) {
        const event = rec(parseJson<unknown>(line))

        if (event !== undefined) events.push(event)
      }

      return events
    },
  }
}

export type RunState = {
  sawInit: boolean
  /** `system/init` listed the plugin (by name) among `plugins` AND `mcp__<plugin>__send` among `tools`. */
  modLoaded: boolean
  /** One short line for the pane: the latest tool call (`Edit src/a.ts`, `Bash npm test`, `send ask → payments`), `thinking` or `compacting`. At most 60 chars. */
  activity: string
  /** Count of tool results seen; the office re-reads the member's outbox when it grows. */
  toolResults: number
  /** The model has begun to answer the run's first request: from then on the provider's cache holds what that request wrote. */
  answered: boolean
  /** Context size from the latest assistant message's usage (input + cache read + cache creation + output); after a compaction, what the engine says is left. 0 until either was seen. */
  contextTokens: number
  /** Context size at the first assistant message of this run: what the conversation weighs right after the run's first request. 0 until one was seen. */
  firstContext: number
  /** How many lines of the run's own answers were seen so far (a subagent's are not its own; a line with no usage is the mod's, not the model's). Whoever reads the stream stamps the clock when it grows: that is when the seat's model last answered. */
  answers: number
  /** The run's working folder as `system/init` names it; tool paths below it are shown relative. */
  cwd?: string
  /** The model of the run's own loop, as `system/init` names it; '' until an init was seen. */
  model: string
  compacted?: { pre: number; post: number }
  /** What turns that were not the run's own spent (a `result` of another origin came before the run's): added to the run's outcome. */
  carried?: Spend
  /** Set by the `result` event of the run's own turn. */
  outcome?: RunOutcome
}

type Spend = { costUsd: number; tokensIn: number; tokensOut: number }

export function newRunState(): RunState {
  return { sawInit: false, modLoaded: false, activity: 'thinking', toolResults: 0, answered: false, contextTokens: 0, firstContext: 0, answers: 0, model: '' }
}

const ACTIVITY_MAX = 60
const DENIAL_MAX = 80

/** The crew tool every seat has. A mod's tool is on the wire as `mcp__<plugin>__<tool>`. */
const SEND_TOOL = 'send'

function wireName(pluginName: string, tool: string): string {
  return `mcp__${pluginName}__${tool}`
}

/** The input field that holds the file a tool works on. */
const PATH_ARG: Record<string, string> = { Read: 'file_path', Edit: 'file_path', Write: 'file_path', NotebookEdit: 'notebook_path' }

/** The input field that says most about any other tool call. */
const TEXT_ARG: Record<string, string> = {
  Bash: 'command',
  PowerShell: 'command',
  Glob: 'pattern',
  Grep: 'pattern',
  Agent: 'description',
  Task: 'description',
  Skill: 'skill',
  WebFetch: 'url',
  WebSearch: 'query',
}

// A tool path as the pane shows it: relative to the run's folder when it lies below it. Tool inputs carry absolute paths.
function shownPath(path: string, cwd: string | undefined): string {
  if (cwd === undefined || cwd === '' || !isUnder(cwd, path) || key(cwd) === key(path)) return path

  return norm(path)
    .slice(norm(cwd).length)
    .replace(/^[\\/]+/, '')
}

// What a model typed into a tool call may hold line breaks; the pane and the denial list give each call one line.
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

// A tool call in words. A mod's tool is on the wire as `mcp__<plugin>__<tool>`; only `<tool>` is shown.
function describeCall(name: string, input: Record<string, unknown>, cwd: string | undefined): { tool: string; arg: string; isPath: boolean } {
  const tool = /^mcp__.+?__(.+)$/.exec(name)?.[1] ?? name
  const pathField = PATH_ARG[name]

  if (pathField !== undefined) return { tool, arg: oneLine(shownPath(str(input[pathField]), cwd)), isPath: true }

  if (tool !== name && tool === SEND_TOOL && oneLine(str(input.kind)) !== '') {
    const kind = oneLine(str(input.kind))
    const to = oneLine(str(input.to)) || oneLine(str(input.colleague))

    return { tool, arg: to === '' ? kind : `${kind} → ${to}`, isPath: false }
  }

  const textField = TEXT_ARG[name]
  const text = textField === undefined ? '' : str(input[textField])

  return { tool, arg: oneLine(text), isPath: false }
}

function activityOf(name: string, input: Record<string, unknown>, cwd: string | undefined): string {
  const { tool, arg, isPath } = describeCall(name, input, cwd)

  if (arg === '') return clip(tool, ACTIVITY_MAX)

  const room = ACTIVITY_MAX - tool.length - 1

  // The end of a long path says which file it is; the start of a long command says what it does.
  if (isPath && arg.length > room && room > 1) return `${tool} …${arg.slice(arg.length - (room - 1))}`

  return clip(`${tool} ${arg}`, ACTIVITY_MAX)
}

function denialOf(entry: unknown, cwd: string | undefined): string {
  const denial = rec(entry) ?? {}
  const { tool, arg } = describeCall(str(denial.tool_name), rec(denial.tool_input) ?? {}, cwd)

  return clip(arg === '' ? tool : `${tool}: ${arg}`, DENIAL_MAX)
}

function onSystem(state: RunState, event: StreamEvent, pluginName: string): RunState {
  const subtype = str(event.subtype)

  if (subtype === 'init') {
    // PROTOCOL 6 Failures. `--safe-mode` and `--bare` still list every plugin and run none of its hooks, so the list
    // alone proves nothing; the send tool is there only when the mod's `session.start` hook ran and registered it.
    const listed = list(event.plugins).some(plugin => rec(plugin)?.name === pluginName)
    const modLoaded = listed && list(event.tools).includes(wireName(pluginName, SEND_TOOL))
    const cwd = str(event.cwd)
    // The model that answers the run's own prompt. The result's usage lists every model that cost something (a
    // subagent's, the whole conversation's history): only this event says which one is the run's.
    const model = str(event.model) || state.model

    return cwd === '' ? { ...state, sawInit: true, modLoaded, model } : { ...state, sawInit: true, modLoaded, cwd, model }
  }

  if (subtype === 'status') return event.status === 'compacting' ? { ...state, activity: 'compacting' } : state

  if (subtype === 'compact_boundary') {
    const meta = rec(event.compact_metadata) ?? {}
    const post = num(meta.post_tokens)

    return { ...state, compacted: { pre: num(meta.pre_tokens), post }, contextTokens: post }
  }

  // The engine reports the model's reasoning as it grows, before the message that carries it.
  if (subtype === 'thinking_tokens') return { ...state, activity: 'thinking', answered: true }

  return state
}

function onAssistant(state: RunState, event: StreamEvent): RunState {
  const message = rec(event.message) ?? {}
  const blocks = list(message.content).map(block => rec(block) ?? {})
  const call = blocks.filter(block => block.type === 'tool_use').pop()
  let activity = state.activity

  if (call !== undefined) activity = activityOf(str(call.name), rec(call.input) ?? {}, state.cwd)
  else if (blocks.some(block => block.type === 'thinking' || block.type === 'text')) activity = 'thinking'

  // A subagent's messages carry the id of the tool call that started it, and their usage is the subagent's own context.
  const isOwn = event.parent_tool_use_id === null || event.parent_tool_use_id === undefined
  const usage = rec(message.usage) ?? {}
  const size = num(usage.input_tokens) + num(usage.cache_read_input_tokens) + num(usage.cache_creation_input_tokens) + num(usage.output_tokens)

  if (!isOwn || size <= 0) return { ...state, activity, answered: true }

  return { ...state, activity, answered: true, contextTokens: size, firstContext: state.firstContext === 0 ? size : state.firstContext, answers: state.answers + 1 }
}

function onUser(state: RunState, event: StreamEvent): RunState {
  const results = list(rec(event.message)?.content).filter(block => rec(block)?.type === 'tool_result').length

  return results === 0 ? state : { ...state, toolResults: state.toolResults + results }
}

/**
 * What one `result` event says was spent since the result before it. `model_usage_since_last_result` is that, per
 * model; `total_cost_usd` is the whole conversation, taken only where the per-model field is missing (`whole`).
 */
function spendOf(event: StreamEvent, whole: boolean): Spend {
  const since = rec(event.model_usage_since_last_result)
  const models = Object.values(since ?? {}).map(model => rec(model) ?? {})
  const costUsd = since === undefined ? (whole ? num(event.total_cost_usd) : 0) : models.reduce((sum, model) => sum + num(model.costUSD), 0)

  // `usage` counts the main conversation's model calls only: it is all zero for a `/compact` wake and leaves out
  // subagents, while the per-model figures cover everything the cost does. They are the same in a plain run.
  const usage = rec(event.usage) ?? {}
  const modelsIn = models.reduce((sum, model) => sum + num(model.inputTokens) + num(model.cacheCreationInputTokens) + num(model.cacheReadInputTokens), 0)
  const modelsOut = models.reduce((sum, model) => sum + num(model.outputTokens), 0)
  const hasModels = modelsIn + modelsOut > 0

  return {
    costUsd,
    tokensIn: hasModels ? modelsIn : whole ? num(usage.input_tokens) + num(usage.cache_creation_input_tokens) + num(usage.cache_read_input_tokens) : 0,
    tokensOut: hasModels ? modelsOut : whole ? num(usage.output_tokens) : 0,
  }
}

/**
 * A `result` that closes something else than the turn of the run's own prompt. The engine closes with a `result`
 * whatever it did for a prompt of any origin, and a background task's notification can be waiting when the session
 * starts: a member that left a server running finds "the task didn't finish before the previous session ended" at
 * its next wake (measured: `origin: { kind: 'task-notification' }`, zero turns, empty text, 20 ms after the start and
 * before the run's own turn). Taken as the run's result it ended the run with an empty answer and cut the member's
 * real turn two seconds in. The run's own result carries no origin.
 */
function isAnothers(event: StreamEvent): boolean {
  return str(rec(event.origin)?.kind) === 'task-notification'
}

/**
 * The context window of the run's own model, as the `result` reports it beside that model's usage: in what the wake
 * spent, else in the conversation's whole usage (a wake whose own loop made no request lists nothing of its own). 0
 * when the event does not say: no init named a model, or neither figure lists it.
 */
function windowOf(event: StreamEvent, model: string): number {
  if (model === '') return 0

  const own = (usage: unknown): number => num(rec(rec(usage)?.[model])?.contextWindow)

  return own(event.model_usage_since_last_result) || own(event.modelUsage)
}

/**
 * What the run's own conversation wrote to the cache, by the lifetime of the entry. The result's `usage` counts the
 * main conversation's requests alone and splits its cache writes in `cache_creation` (recorded: a member's run on a
 * subscription writes one-hour entries and no five-minute ones, its subagent the other way round, and a `/compact`
 * wake names nothing here). Both 0 when the event does not say.
 *
 * not run: a result of an account whose own conversation gets five-minute entries (an API key, usage credits). The
 * field is read where the recorded results name it; that such an account fills it was never seen.
 */
function cacheWriteOf(event: StreamEvent): { short: number; long: number } {
  const written = rec(rec(event.usage)?.cache_creation) ?? {}

  return { short: Math.max(0, num(written.ephemeral_5m_input_tokens)), long: Math.max(0, num(written.ephemeral_1h_input_tokens)) }
}

/**
 * A run that went to its end though some calls were refused because Claude Code's own check does not run in that session
 * (an account or a provider without it). The engine calls it an error; the member did the rest and said what it said,
 * and sent again the same mail would end the same way. The calls stand in `permission_denials` like every other refusal.
 */
const UNCHECKED = /\[auto_mode_unchecked\]\s*$/

function outcomeOf(state: RunState, event: StreamEvent): RunOutcome {
  const named = list(event.errors).filter((item): item is string => typeof item === 'string' && item !== '')
  const unchecked = named.length > 0 && named.every(item => UNCHECKED.test(item))
  const ok = event.subtype === 'success' && (event.is_error !== true || unchecked)
  const text = str(event.result)
  const errors = ok && unchecked ? '' : named.join('; ')
  const error = errors !== '' ? errors : ok ? '' : text || str(event.subtype) || 'failed'
  // A failed run is booked too, so a failed result that names no spend of its own is not taken at the conversation's
  // total: that is every wake there ever was, not this one. What the wake did spend shows in the running total.
  const own = spendOf(event, ok)
  const carried = state.carried ?? { costUsd: 0, tokensIn: 0, tokensOut: 0 }

  return {
    ok,
    text,
    ...(error === '' ? {} : { error }),
    costUsd: own.costUsd + carried.costUsd,
    tokensIn: own.tokensIn + carried.tokensIn,
    tokensOut: own.tokensOut + carried.tokensOut,
    contextTokens: state.contextTokens,
    denials: list(event.permission_denials)
      .map(entry => denialOf(entry, state.cwd))
      .filter(denial => denial !== ''),
    modLoaded: state.modLoaded,
    // The conversation's running total, earlier wakes included: what the books find unseen spend in.
    sessionUsd: Math.max(0, num(event.total_cost_usd)),
    model: state.model,
    contextWindow: Math.max(0, windowOf(event, state.model)),
    cacheWrite: cacheWriteOf(event),
  }
}

/** The state after one more event of the run. Events it has no use for leave the state as it is. */
export function reduceRun(state: RunState, event: StreamEvent, pluginName: string): RunState {
  const type = str(event.type)

  if (type === 'system') return onSystem(state, event, pluginName)
  if (type === 'assistant') return onAssistant(state, event)
  if (type === 'user') return onUser(state, event)
  if (type === 'result') {
    if (!isAnothers(event)) return { ...state, outcome: outcomeOf(state, event) }

    const spent = spendOf(event, false)
    const carried = state.carried ?? { costUsd: 0, tokensIn: 0, tokensOut: 0 }

    return { ...state, carried: { costUsd: carried.costUsd + spent.costUsd, tokensIn: carried.tokensIn + spent.tokensIn, tokensOut: carried.tokensOut + spent.tokensOut } }
  }

  return state
}

const STDERR_TAIL = 400

/** The error word of a child that never ran. `Sys.spawn` reports that as exit code -1 with the reason on stderr. */
const CANNOT_START = 'cannot start'

/** The error word of a run whose `system/init` did not show the mod at work. */
const NO_MOD = 'no mod'

/**
 * The outcome of a run that ended: the `result` event's when there was one (a run is finished at its `result`, PROTOCOL
 * 6), else a failed outcome built from `reason`, the stderr tail (last 400 chars) or the exit code. `cannot start`
 * (the reason, or exit code -1 without one) keeps the stderr tail after it: `cannot start: <why>`. A run that saw init
 * without the mod (`sawInit && !modLoaded`) is failed with error `no mod`, whatever else happened to it.
 */
export function finishRun(state: RunState, end: { code: number | null; stderr: string; reason?: 'timeout' | 'stopped' | 'cannot start' }): RunOutcome {
  const tail = clean(end.stderr).trim().slice(-STDERR_TAIL).trim()
  let outcome = state.outcome

  if (outcome === undefined) {
    let error: string

    // stderr holds why the command could not start; that is worth keeping next to the word.
    if (end.reason === CANNOT_START || (end.reason === undefined && end.code === -1)) error = tail === '' ? CANNOT_START : `${CANNOT_START}: ${tail}`
    // A run we ended ourselves says nothing useful on stderr; our own word is the reason.
    else if (end.reason !== undefined) error = end.reason
    else if (tail !== '') error = tail
    else error = end.code === null ? 'no result' : `no result, exit ${end.code}`

    outcome = { ok: false, text: '', error, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: state.contextTokens, denials: [], modLoaded: state.modLoaded, sessionUsd: 0, model: state.model, contextWindow: 0, cacheWrite: { short: 0, long: 0 } }
  }

  // Without the mod the member had no crew tools and no guards, so whatever it answered does not count (PROTOCOL 6).
  return state.sawInit && !state.modLoaded ? { ...outcome, ok: false, error: NO_MOD } : outcome
}

/**
 * PROTOCOL 6 Failures: `hold` for `no mod` and a command that could not start (nothing changes until the boss acts);
 * `fresh` for "No conversation found" (run again at once with `--session-id`); `resume` for a session id that is
 * "already in use" (run again with `--resume`); else `retry`. When to retry is the scheduler's (`retryDelay`), and
 * `stopped` is the boss's own halt: the caller does not ask about it.
 */
export function failureMove(outcome: RunOutcome): FailureMove {
  const error = outcome.error ?? ''

  if (error === NO_MOD || error === CANNOT_START || error.startsWith(`${CANNOT_START}: `)) return 'hold'
  if (/no conversation found/i.test(error)) return 'fresh'
  if (/session\b.*\balready in use/i.test(error)) return 'resume'

  return 'retry'
}
