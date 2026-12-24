import { describe, expect, test } from 'claude-code/testing'

import { failureMove, finishRun, lineReader, newRunState, reduceRun } from '../src/core/stream'
import type { RunState, StreamEvent } from '../src/core/stream'
import type { RunOutcome } from '../src/core/types'
import {
  COMPACT_RUN,
  CREW_MOD,
  CWD,
  DENIED_RUN,
  IN_USE_STDERR,
  INTERRUPTED_RESULT,
  MOD,
  NO_CONVERSATION_RUN,
  NO_CONVERSATION_STDERR,
  SAFE_MODE_MOD,
  SAFE_MODE_RUN,
  STALE_TASK_RUN,
  SUBAGENT_RUN,
  TOOLS_RUN,
} from './fixtures/stream'

// ---------------------------------------------------------------------------------------------------------------
// Helpers. Every event a test feeds is a recorded line; where a case was not recorded (a Windows path, Crew's own
// send tool, an older engine's result) a recorded line is taken and one value in it is replaced.
// ---------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>

const stdout = (lines: readonly string[]): string => lines.map(line => line + '\n').join('')

const parse = (line: string): Json => JSON.parse(line) as Json

/** The first recorded line of `lines` for which `pick` holds. */
function lineWhere(lines: readonly string[], pick: (event: Json) => boolean): string {
  const found = lines.find(line => pick(parse(line)))

  if (found === undefined) throw new Error('fixture line not found')

  return found
}

/** A recorded line with `change` applied to its parsed form. */
function edited(line: string, change: (event: Json) => void): string {
  const event = parse(line)

  change(event)

  return JSON.stringify(event)
}

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freeze(inner)

    Object.freeze(value)
  }

  return value
}

/** The name a mod's send tool has in `init.tools`. */
const sendTool = (plugin: string): string => `mcp__${plugin}__send`

const isInit = (event: Json): boolean => event.type === 'system' && event.subtype === 'init'

/**
 * The recorded mods registered no `send` tool (the probe's one tool is `ping`), so as recorded no run counts as one
 * with the mod loaded. This is a recorded run as a mod with a send tool writes it: that one name added to `init.tools`.
 */
function withSend(lines: readonly string[], plugin = MOD): string[] {
  return lines.map(line => (isInit(parse(line)) ? edited(line, event => void (event.tools = [...(event.tools as unknown[]), sendTool(plugin)])) : line))
}

/** The state after each event of a run, in order. States and events are frozen, so a reducer that mutates throws. */
function trace(lines: readonly string[], plugin = MOD): RunState[] {
  const states: RunState[] = []
  let state = freeze(newRunState())

  for (const event of lineReader().push(stdout(lines))) {
    state = freeze(reduceRun(state, freeze(event), plugin))
    states.push(state)
  }

  return states
}

function run(lines: readonly string[], plugin = MOD): RunState {
  const states = trace(lines, plugin)

  return states[states.length - 1] ?? newRunState()
}

/** The activity line each time it changed. */
function activities(lines: readonly string[]): string[] {
  const seen: string[] = []

  for (const state of trace(lines)) if (seen[seen.length - 1] !== state.activity) seen.push(state.activity)

  return seen
}

/** The values a field of the state went through, each once, in order. */
function steps(lines: readonly string[], field: 'contextTokens' | 'firstContext' | 'answers'): number[] {
  return [...new Set(trace(lines).map(state => state[field]))]
}

/** The recorded member run, with the send tool in its init. */
const LOADED_RUN = withSend(TOOLS_RUN)

/** As recorded: the plugin is listed, its only tool is `ping`. */
const RECORDED_INIT = lineWhere(TOOLS_RUN, isInit)
const INIT = lineWhere(LOADED_RUN, isInit)
const BASH_CALL = lineWhere(TOOLS_RUN, event => event.type === 'assistant' && JSON.stringify(event).includes('"name":"Bash"'))
const TEXT_MESSAGE = lineWhere(TOOLS_RUN, event => event.type === 'assistant' && JSON.stringify(event).includes('"type":"text"'))
const TOOL_RESULT = lineWhere(TOOLS_RUN, event => event.type === 'user')
const THINKING_TOKENS = lineWhere(TOOLS_RUN, event => event.subtype === 'thinking_tokens')
const RESULT = lineWhere(TOOLS_RUN, event => event.type === 'result')
const BOUNDARY = lineWhere(COMPACT_RUN, event => event.subtype === 'compact_boundary')

/** Sizes of the recorded member run's own messages: input + cache read + cache creation + output. */
const FIRST_CONTEXT = 2 + 7717 + 8109 + 4
const LAST_CONTEXT = 2 + 16_238 + 71 + 4

const initIn = (cwd: string): string => edited(INIT, event => void (event.cwd = cwd))

/** The loaded init with its `tools` or `plugins` replaced. */
const initWith = (field: 'tools' | 'plugins', value: unknown): string => edited(INIT, event => void (event[field] = value))

/** The recorded Bash tool call as a call of another tool. */
function call(name: string, input: unknown): string {
  return edited(BASH_CALL, event => {
    const block = ((event.message as Json).content as Json[])[0] as Json

    block.name = name
    block.input = input
  })
}

/** The activity line after `init` in `cwd` (none when undefined) and one tool call. */
function activityAfter(cwd: string | undefined, name: string, input: unknown): string {
  return run([...(cwd === undefined ? [] : [initIn(cwd)]), call(name, input)]).activity
}

const result = (change: (event: Json) => void): string => edited(RESULT, change)

function outcomeOf(lines: readonly string[]): RunOutcome {
  const outcome = run(lines).outcome

  if (outcome === undefined) throw new Error('no result event')

  return outcome
}

const failed = (error?: string): RunOutcome => ({
  ok: false,
  text: '',
  ...(error === undefined ? {} : { error }),
  costUsd: 0,
  tokensIn: 0,
  tokensOut: 0,
  contextTokens: 0,
  denials: [],
  modLoaded: true,
  sessionUsd: 0,
  model: '',
  contextWindow: 0,
  cacheWrite: { short: 0, long: 0 },
})

// ---------------------------------------------------------------------------------------------------------------

describe('lineReader', () => {
  test('whole lines come out parsed, in order', () => {
    const events = lineReader().push(stdout(TOOLS_RUN))

    expect(events).toHaveLength(TOOLS_RUN.length)
    expect(events.map(event => event.type)).toEqual(TOOLS_RUN.map(line => parse(line).type))
    expect(events[events.length - 1]).toEqual(parse(RESULT))
  })

  test('pieces that split anywhere give the same events', () => {
    const text = stdout(COMPACT_RUN)
    const whole = lineReader().push(text)

    for (const size of [1, 7, 64, 1000]) {
      const reader = lineReader()
      const events: StreamEvent[] = []

      for (let at = 0; at < text.length; at += size) events.push(...reader.push(text.slice(at, at + size)))

      expect(events).toEqual(whole)
    }
  })

  test('a line counts only once its line end has arrived', () => {
    const reader = lineReader()

    expect(reader.push('{"type":"sys')).toEqual([])
    expect(reader.push('tem","n":1}')).toEqual([])
    expect(reader.push('')).toEqual([])
    expect(reader.push('\n{"type":"result"}')).toEqual([{ type: 'system', n: 1 }])
    expect(reader.push('\n')).toEqual([{ type: 'result' }])
    expect(reader.push('\n\n')).toEqual([])
  })

  test('what is not a JSON object is dropped', () => {
    const text = ['warning: something on stdout', '[1,2]', '"text"', '3', 'null', 'true', '', '   ', '{"type":"a"', '{"type":"b"}'].join('\n') + '\n'

    expect(lineReader().push(text)).toEqual([{ type: 'b' }])
  })

  test('Windows line ends and a byte-order mark are read through', () => {
    expect(lineReader().push('\uFEFF{"a":1}\r\n{"b":2}\r\n')).toEqual([{ a: 1 }, { b: 2 }])

    const reader = lineReader()

    // The `\r` and the `\n` of one line end arrive in two pieces.
    expect(reader.push('{"a":1}\r')).toEqual([])
    expect(reader.push('\n{"b":2}\r\n')).toEqual([{ a: 1 }, { b: 2 }])
  })

  test('readers do not share what they hold', () => {
    const one = lineReader()
    const two = lineReader()

    expect(one.push('{"a":')).toEqual([])
    expect(two.push('{"b":2}\n')).toEqual([{ b: 2 }])
    expect(one.push('1}\n')).toEqual([{ a: 1 }])
  })
})

describe('reduceRun on recorded runs', () => {
  test('a new run state', () => {
    expect(newRunState()).toEqual({ sawInit: false, modLoaded: false, activity: 'thinking', toolResults: 0, answered: false, contextTokens: 0, firstContext: 0, answers: 0, model: '' })
    expect(newRunState()).not.toBe(newRunState())
  })

  test('a member run with tool calls', () => {
    const state = run(LOADED_RUN)

    expect(state.sawInit).toBe(true)
    expect(state.modLoaded).toBe(true)
    expect(state.cwd).toBe(CWD)
    expect(state.toolResults).toBe(3)
    // The last assistant message: input 2 + cache read 16,238 + cache creation 71 + output 4.
    expect(state.contextTokens).toBe(16_315)
    // The first one: input 2 + cache read 7,717 + cache creation 8,109 + output 4.
    expect(state.firstContext).toBe(15_832)
    expect(state.compacted).toBeUndefined()
    expect(state.outcome).toEqual({
      ok: true,
      text: 'ok',
      costUsd: 0.00244633,
      tokensIn: 8 + 8592 + 55_863,
      tokensOut: 337,
      contextTokens: 16_315,
      denials: [],
      modLoaded: true,
      sessionUsd: 0.00244633,
      model: 'claude-haiku-5-5',
      contextWindow: 1_000_000,
      cacheWrite: { short: 0, long: 8592 },
    })
    expect(state.outcome !== undefined && 'error' in state.outcome).toBe(false)
  })

  test('the activity line follows the tool calls', () => {
    expect(activities(TOOLS_RUN)).toEqual(['thinking', 'Bash echo crew-stream-fixture', 'Read does-not-exist.txt', 'ping', 'thinking'])
    expect(activities(SUBAGENT_RUN)).toEqual(['thinking', 'Agent Run echo sub-fixture', 'Bash echo sub-fixture', 'SubagentHandback', 'thinking'])
    expect(activities(COMPACT_RUN)).toEqual(['thinking', 'compacting'])
  })

  test('PROTOCOL 5: a tool result in the stream is counted as it arrives (it triggers a cycle)', () => {
    expect(trace(TOOLS_RUN).map(state => state.toolResults)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 3])
  })

  test('PROTOCOL 6 Failures: the mod is loaded when init lists the plugin and its send tool', () => {
    expect(JSON.stringify((parse(INIT).tools as unknown[]).slice(-2))).toBe('["mcp__crewspike__ping","mcp__crewspike__send"]')
    expect(run([INIT]).sawInit).toBe(true)
    expect(run([INIT]).modLoaded).toBe(true)
    // Where the name stands in the list does not matter, and the other tools of the mod are not asked for.
    expect(run([initWith('tools', [sendTool(MOD)])]).modLoaded).toBe(true)
    expect(run([initWith('tools', [sendTool(MOD), 'Bash', 'Read'])]).modLoaded).toBe(true)
    // Any plugin of the session that has a send tool: the name is the caller's.
    expect(run(withSend(TOOLS_RUN, 'builtin-c'), 'builtin-c').modLoaded).toBe(true)
    expect(run(withSend(DENIED_RUN, 'plugin-k'), 'plugin-k').modLoaded).toBe(true)
  })

  test('PROTOCOL 6 Failures: the mod is not in system/init.plugins', () => {
    // The send tool is there in every case below; the plugin is not.
    expect(run(withSend(TOOLS_RUN, 'crew'), 'crew').modLoaded).toBe(false)
    expect(run(withSend(TOOLS_RUN, 'crew'), 'crew').sawInit).toBe(true)
    expect(run(withSend(DENIED_RUN), MOD).modLoaded).toBe(false)
    // A name is matched whole, and a plugin's path or source is not its name.
    expect(run(withSend(TOOLS_RUN, 'crewspik'), 'crewspik').modLoaded).toBe(false)
    expect(run(withSend(TOOLS_RUN, 'crewspike@inline'), 'crewspike@inline').modLoaded).toBe(false)
    expect(run(withSend(TOOLS_RUN, 'Crewspike'), 'Crewspike').modLoaded).toBe(false)
    expect(run(withSend(TOOLS_RUN, ''), '').modLoaded).toBe(false)
    expect(run([initWith('plugins', [])]).modLoaded).toBe(false)
    expect(run([initWith('plugins', ['crewspike'])]).modLoaded).toBe(false)
    expect(run([initWith('plugins', { name: 'crewspike' })]).modLoaded).toBe(false)
    expect(run([edited(INIT, event => void delete event.plugins)]).modLoaded).toBe(false)
  })

  test('PROTOCOL 6 Failures: the crew send tool is not in system/init.tools', () => {
    // As recorded: the plugin is listed and its `ping` tool is there, a send tool is not.
    expect(run([RECORDED_INIT]).sawInit).toBe(true)
    expect(run([RECORDED_INIT]).modLoaded).toBe(false)
    expect(run(TOOLS_RUN).modLoaded).toBe(false)
    expect(run(COMPACT_RUN).modLoaded).toBe(false)
    expect(run(SUBAGENT_RUN).modLoaded).toBe(false)
    // Listed in another session's plugins, without a tool of that name.
    expect(run(DENIED_RUN, 'plugin-k').modLoaded).toBe(false)
    // The name is matched whole, with the plugin's own prefix.
    expect(run([initWith('tools', ['Bash', 'send'])]).modLoaded).toBe(false)
    expect(run([initWith('tools', ['mcp__crewspike__card'])]).modLoaded).toBe(false)
    expect(run([initWith('tools', ['mcp__crewspike__sender', 'mcp__crewspike__sen', 'xmcp__crewspike__send'])]).modLoaded).toBe(false)
    expect(run([initWith('tools', ['mcp__crewspike__Send', 'mcp__Crewspike__send'])]).modLoaded).toBe(false)
    expect(run([initWith('tools', ['mcp__crew__send', 'mcp__crewspike2__send', 'mcp__plugin_crewspike__send'])]).modLoaded).toBe(false)
    // A list of names is the only shape that counts.
    expect(run([initWith('tools', [])]).modLoaded).toBe(false)
    expect(run([initWith('tools', sendTool(MOD))]).modLoaded).toBe(false)
    expect(run([initWith('tools', [{ name: sendTool(MOD) }, [sendTool(MOD)]])]).modLoaded).toBe(false)
    expect(run([initWith('tools', { [sendTool(MOD)]: true })]).modLoaded).toBe(false)
    expect(run([edited(INIT, event => void delete event.tools)]).modLoaded).toBe(false)
  })

  test('PROTOCOL 6 Failures: a plugin that is listed while none of its hooks ran is not loaded (--safe-mode)', () => {
    const state = run(SAFE_MODE_RUN, SAFE_MODE_MOD)
    const init = parse(lineWhere(SAFE_MODE_RUN, isInit))

    // The recorded fact: the mod heads `init.plugins`, and no tool in `init.tools` is a mod's.
    expect(((init.plugins as Json[])[0] as Json).name).toBe(SAFE_MODE_MOD)
    expect((init.tools as string[]).filter(tool => tool.startsWith('mcp__'))).toEqual([])
    expect(state.sawInit).toBe(true)
    expect(state.modLoaded).toBe(false)
    // The run itself went well; only `finishRun` fails it.
    expect(state.outcome).toEqual({
      ok: true,
      text: 'hi',
      costUsd: 0.00096063,
      tokensIn: 2 + 4095 + 13_943,
      tokensOut: 4,
      contextTokens: 2 + 13_943 + 4095 + 1,
      denials: [],
      modLoaded: false,
      sessionUsd: 0.00096063,
      model: 'claude-haiku-5-5',
      contextWindow: 1_000_000,
      cacheWrite: { short: 0, long: 4095 },
    })
    expect(state.firstContext).toBe(18_041)
    expect(run(withSend(SAFE_MODE_RUN, SAFE_MODE_MOD), SAFE_MODE_MOD).modLoaded).toBe(true)
  })

  test('a later init replaces the mark', () => {
    const unlisted = initWith('plugins', [])

    expect(run([INIT, unlisted]).modLoaded).toBe(false)
    expect(run([unlisted, INIT]).modLoaded).toBe(true)
    expect(run([INIT, RECORDED_INIT]).modLoaded).toBe(false)
    expect(run([RECORDED_INIT, INIT]).modLoaded).toBe(true)
    // What a run had read before stays.
    expect(run([INIT, TEXT_MESSAGE, RECORDED_INIT]).contextTokens).toBe(LAST_CONTEXT)
    expect(run([initIn('/repo/orders'), edited(INIT, event => void delete event.cwd)]).cwd).toBe('/repo/orders')
  })

  test('a compaction wake', () => {
    const state = run(withSend(COMPACT_RUN))

    expect(state.sawInit).toBe(true)
    expect(state.modLoaded).toBe(true)
    expect(state.compacted).toEqual({ pre: 16_315, post: 557 })
    expect(state.contextTokens).toBe(557)
    // No model message of its own in a compaction wake.
    expect(state.firstContext).toBe(0)
    expect(state.toolResults).toBe(0)
    expect(state.activity).toBe('compacting')
    // The wake cost what `model_usage_since_last_result` says (0.00057838), not the conversation's total (0.00302471),
    // and its tokens are there too: the event's `usage` is all zero for a local command.
    expect(state.outcome).toEqual({
      ok: true,
      text: '',
      costUsd: 0.00057838,
      tokensIn: 2050 + 36 + 16_238,
      tokensOut: 413,
      contextTokens: 557,
      denials: [],
      modLoaded: true,
      // The conversation's total goes on counting through a compaction: it is not the wake's cost.
      sessionUsd: 0.00302471,
      model: 'claude-haiku-5-5',
      contextWindow: 1_000_000,
      cacheWrite: { short: 0, long: 0 },
    })
  })

  test('a message after a compaction sets the context size again', () => {
    const state = run([INIT, BOUNDARY, TEXT_MESSAGE])

    expect(state.compacted).toEqual({ pre: 16_315, post: 557 })
    expect(state.contextTokens).toBe(16_315)
  })

  test('a subagent does not count as the context, and its tokens are in the outcome', () => {
    const states = trace(withSend(SUBAGENT_RUN))
    const final = states[states.length - 1]

    // Main conversation: 17,548 when it starts the subagent, 18,372 at the end. The subagent's own 12,227 and 13,558
    // never show.
    expect([...new Set(states.map(state => state.contextTokens))]).toEqual([0, 17_548, 18_372])
    expect([...new Set(states.map(state => state.firstContext))]).toEqual([0, 17_548])
    expect(final?.toolResults).toBe(3)
    // `usage` alone would say 35,912 in and 223 out: it leaves the subagent's model calls out, the cost does not.
    expect(final?.outcome).toEqual({
      ok: true,
      text: 'ok',
      costUsd: 0.0058975,
      tokensIn: 8 + 31_918 + 29_750,
      tokensOut: 464,
      contextTokens: 18_372,
      denials: [],
      modLoaded: true,
      sessionUsd: 0.0058975,
      model: 'claude-haiku-5-5',
      contextWindow: 1_000_000,
      cacheWrite: { short: 0, long: 18_366 },
    })
  })

  test('a run without the mod, with a denied tool call', () => {
    const state = run(DENIED_RUN)

    expect(state.sawInit).toBe(true)
    expect(state.modLoaded).toBe(false)
    expect(state.toolResults).toBe(1)
    expect(state.contextTokens).toBe(2 + 29_296 + 5543 + 6)
    expect(state.firstContext).toBe(2 + 14_044 + 15_252 + 5)
    expect(activities(DENIED_RUN)).toEqual(['thinking', 'Bash touch oneshot-file.txt', 'thinking'])
    expect(state.outcome?.ok).toBe(true)
    expect(state.outcome?.denials).toEqual(['Bash: touch oneshot-file.txt'])
    expect(state.outcome?.modLoaded).toBe(false)
    expect(state.outcome?.costUsd).toBe(0.0047963)
    expect(state.outcome?.tokensIn).toBe(4 + 20_795 + 43_340)
    expect(state.outcome?.tokensOut).toBe(407)
    expect(state.outcome?.text.startsWith("I couldn't create `oneshot-file.txt`")).toBe(true)
  })

  test('an interrupted turn', () => {
    // No text (`result: null`), and an empty `model_usage_since_last_result`: the turn cost nothing, whatever
    // `total_cost_usd` (the conversation so far) says.
    expect(outcomeOf(INTERRUPTED_RESULT)).toEqual({
      ok: false,
      text: '',
      error: '[ede_diagnostic] result_type=user last_content_type=n/a stop_reason=null',
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      contextTokens: 0,
      denials: [],
      modLoaded: false,
      // What the turn spent before it was cut is in the conversation's total alone.
      sessionUsd: 0.005576750000000001,
      model: '',
      contextWindow: 0,
      cacheWrite: { short: 0, long: 0 },
    })
  })

  test('a resume of a conversation that is gone', () => {
    const state = run(NO_CONVERSATION_RUN)

    expect(state.sawInit).toBe(false)
    expect(state.outcome).toEqual({
      ok: false,
      text: '',
      error: 'No conversation found with session ID: 5e551000-0000-4000-8000-000000000007',
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      contextTokens: 0,
      denials: [],
      modLoaded: false,
      sessionUsd: 0,
      model: '',
      contextWindow: 0,
      cacheWrite: { short: 0, long: 0 },
    })
  })

  test('events it has no use for change nothing', () => {
    const before = run([INIT, BASH_CALL, TOOL_RESULT])
    const noise = [
      lineWhere(TOOLS_RUN, event => event.type === 'rate_limit_event'),
      lineWhere(TOOLS_RUN, event => event.subtype === 'session_title_changed'),
      lineWhere(SAFE_MODE_RUN, event => event.subtype === 'ui_invalidate'),
      lineWhere(DENIED_RUN, event => event.subtype === 'hook_started'),
      lineWhere(DENIED_RUN, event => event.subtype === 'hook_response'),
      lineWhere(DENIED_RUN, event => event.subtype === 'commands_changed'),
      lineWhere(DENIED_RUN, event => event.subtype === 'permission_denied'),
      lineWhere(SUBAGENT_RUN, event => event.subtype === 'task_started'),
      lineWhere(SUBAGENT_RUN, event => event.subtype === 'task_progress'),
      lineWhere(SUBAGENT_RUN, event => event.subtype === 'task_notification'),
      // The status line that ends a compaction: `status: null`.
      lineWhere(COMPACT_RUN, event => event.subtype === 'status' && event.status === null),
      // The summary and the echoed command of a compaction are user lines without a tool result.
      lineWhere(COMPACT_RUN, event => event.type === 'user' && event.isSynthetic === true),
      lineWhere(COMPACT_RUN, event => event.type === 'user' && event.isReplay === true),
      '{"type":"control_response","response":{"subtype":"success"}}',
      '{"type":"something_new"}',
      '{}',
      '{"type":7,"subtype":null}',
      // `init` is a system event; the word elsewhere means nothing.
      '{"type":"init","plugins":[],"tools":[]}',
      '{"type":"user","subtype":"init","plugins":[],"tools":[]}',
    ]

    for (const line of noise) {
      const event = parse(line)

      expect(reduceRun(before, event, MOD)).toBe(before)
    }

    expect(before.modLoaded).toBe(true)
  })

  test('events with missing or odd parts never throw', () => {
    const odd = [
      '{"type":"system"}',
      '{"type":"system","subtype":"init","plugins":[{"name":"crewspike"}],"tools":[null,7,["mcp__crewspike__send"],{"mcp__crewspike__send":1}]}',
      '{"type":"system","subtype":"init","plugins":[{"name":"crewspike"}],"tools":"mcp__crewspike__send"}',
      '{"type":"system","subtype":"init","plugins":"crewspike","tools":["mcp__crewspike__send"],"cwd":7}',
      '{"type":"system","subtype":"init","plugins":[null,"x",{"name":5}],"tools":["mcp__crewspike__send"]}',
      '{"type":"system","subtype":"init"}',
      '{"type":"system","subtype":"compact_boundary"}',
      '{"type":"system","subtype":"compact_boundary","compact_metadata":{"pre_tokens":"many"}}',
      '{"type":"assistant"}',
      '{"type":"assistant","message":null}',
      '{"type":"assistant","message":{"content":"text","usage":[]}}',
      '{"type":"assistant","message":{"content":[],"usage":{"input_tokens":"9","output_tokens":null,"cache_read_input_tokens":{}}}}',
      '{"type":"assistant","message":{"content":[null,7,{"type":"tool_use"},{"type":"tool_use","name":9,"input":"x"}]}}',
      '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":null}}]}}',
      '{"type":"user"}',
      '{"type":"user","message":{"content":"plain text"}}',
      '{"type":"user","message":{"content":[null,"x",{"type":"text"}]}}',
      '{"type":"result"}',
      '{"type":"result","usage":7,"errors":"x","permission_denials":{"a":1},"model_usage_since_last_result":[]}',
      '{"type":"result","permission_denials":[null,"x",{},{"tool_name":7}],"model_usage_since_last_result":{"m":null,"n":{"costUSD":"1"}}}',
    ]
    let state = newRunState()

    for (const line of odd) {
      state = reduceRun(state, parse(line), MOD)

      expect(state.modLoaded).toBe(false)
    }

    expect(state.sawInit).toBe(true)
    expect(state.toolResults).toBe(0)
    expect(state.contextTokens).toBe(0)
    expect(state.firstContext).toBe(0)
    expect(state.cwd).toBeUndefined()
    expect(state.outcome).toEqual({ ok: false, text: '', error: 'failed', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: '', contextWindow: 0, cacheWrite: { short: 0, long: 0 } })
    expect(state.compacted).toEqual({ pre: 0, post: 0 })
  })
})

describe('the activity line', () => {
  test('a file is shown relative to the run folder', () => {
    expect(activityAfter('/repo/orders', 'Edit', { file_path: '/repo/orders/src/a.ts' })).toBe('Edit src/a.ts')
    expect(activityAfter('/repo/orders/', 'Write', { file_path: '/repo/orders//src/./b.ts', content: 'x' })).toBe('Write src/b.ts')
    expect(activityAfter('/repo/orders', 'Read', { file_path: '/repo/orders/src/../README.md' })).toBe('Read README.md')
    expect(activityAfter('/repo/orders', 'NotebookEdit', { notebook_path: '/repo/orders/nb/x.ipynb' })).toBe('NotebookEdit nb/x.ipynb')
    expect(activityAfter('/', 'Read', { file_path: '/etc/hosts' })).toBe('Read etc/hosts')
    // Not below it: whole segments decide, and a path that climbs out is outside.
    expect(activityAfter('/repo/orders', 'Read', { file_path: '/repo/orders-old/a.ts' })).toBe('Read /repo/orders-old/a.ts')
    expect(activityAfter('/repo/orders', 'Read', { file_path: '/repo/orders/../payments/a.ts' })).toBe('Read /repo/orders/../payments/a.ts')
    expect(activityAfter('/repo/orders', 'Read', { file_path: '/repo/orders' })).toBe('Read /repo/orders')
    expect(activityAfter('/repo/orders', 'Read', { file_path: 'src/a.ts' })).toBe('Read src/a.ts')
    // No init seen: the path as the tool got it.
    expect(activityAfter(undefined, 'Read', { file_path: '/repo/orders/src/a.ts' })).toBe('Read /repo/orders/src/a.ts')
  })

  test('Windows paths', () => {
    expect(activityAfter('C:\\code\\orders', 'Edit', { file_path: 'C:\\code\\orders\\src\\a.ts' })).toBe('Edit src\\a.ts')
    // Windows does not tell case apart, and a tool may spell the path with `/`.
    expect(activityAfter('C:\\Code\\Orders', 'Edit', { file_path: 'c:/code/orders/src/a.ts' })).toBe('Edit src/a.ts')
    expect(activityAfter('c:/code/orders', 'Read', { file_path: 'C:\\code\\orders\\.crew\\SERVICE.md' })).toBe('Read .crew\\SERVICE.md')
    expect(activityAfter('C:\\code\\orders\\', 'Read', { file_path: 'C:\\code\\orders\\\\src\\.\\a.ts' })).toBe('Read src\\a.ts')
    expect(activityAfter('C:\\', 'Read', { file_path: 'C:\\code\\a.ts' })).toBe('Read code\\a.ts')
    expect(activityAfter('C:\\code\\orders', 'Read', { file_path: 'C:\\code\\orders2\\a.ts' })).toBe('Read C:\\code\\orders2\\a.ts')
    expect(activityAfter('C:\\code\\orders', 'Read', { file_path: 'D:\\code\\orders\\a.ts' })).toBe('Read D:\\code\\orders\\a.ts')
    expect(activityAfter('C:\\code\\orders', 'Read', { file_path: 'C:\\code\\payments\\x.go' })).toBe('Read C:\\code\\payments\\x.go')
    expect(activityAfter('\\\\server\\share\\orders', 'Read', { file_path: '\\\\server\\share\\orders\\src\\a.ts' })).toBe('Read src\\a.ts')
    expect(activityAfter('C:\\code\\orders', 'PowerShell', { command: 'Get-ChildItem C:\\code\\orders' })).toBe('PowerShell Get-ChildItem C:\\code\\orders')
  })

  test('a long path keeps its end, a long command its start', () => {
    const deep = '/repo/orders/' + 'packages/'.repeat(9) + 'checkout/handler.test.ts'
    const path = activityAfter('/elsewhere', 'Edit', { file_path: deep })

    expect(path).toHaveLength(60)
    expect(path.startsWith('Edit …')).toBe(true)
    expect(path.endsWith('checkout/handler.test.ts')).toBe(true)

    const windows = activityAfter('C:\\code\\orders', 'NotebookEdit', { notebook_path: 'C:\\code\\orders\\' + 'deep\\'.repeat(15) + 'analysis.ipynb' })

    expect(windows).toHaveLength(60)
    expect(windows.startsWith('NotebookEdit …')).toBe(true)
    expect(windows.endsWith('\\deep\\analysis.ipynb')).toBe(true)

    const command = activityAfter('/repo', 'Bash', { command: 'npm test -- ' + 'x'.repeat(100) })

    expect(command).toHaveLength(60)
    expect(command.startsWith('Bash npm test -- xxx')).toBe(true)
    expect(command.endsWith(' …')).toBe(true)

    // Exactly at the limit nothing is cut.
    const exact = '/' + 'a'.repeat(54)

    expect(activityAfter(undefined, 'Read', { file_path: exact })).toBe('Read ' + exact)
    expect(activityAfter(undefined, 'Read', { file_path: exact + 'b' })).toBe('Read …' + 'a'.repeat(53) + 'b')
  })

  test('commands and searches', () => {
    expect(activityAfter('/repo', 'Bash', { command: 'npm test', description: 'Run the tests' })).toBe('Bash npm test')
    expect(activityAfter('/repo', 'Bash', { command: '  cd api &&\n\tgo test ./...\n' })).toBe('Bash cd api && go test ./...')
    expect(activityAfter('/repo', 'Grep', { pattern: 'func main', path: '/repo/cmd' })).toBe('Grep func main')
    expect(activityAfter('/repo', 'Glob', { pattern: '**/*.go' })).toBe('Glob **/*.go')
    expect(activityAfter('/repo', 'Skill', { skill: 'skill-f' })).toBe('Skill skill-f')
    expect(activityAfter('/repo', 'WebFetch', { url: 'https://example.com/a', prompt: 'x' })).toBe('WebFetch https://example.com/a')
  })

  test("the mod's own tools go by their short name", () => {
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'ask', to: 'payments', text: 'which currency?' })).toBe('send ask → payments')
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'tell', colleague: 'orders', text: 'done' })).toBe('send tell → orders')
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'report', status: 'done', text: 'done' })).toBe('send report')
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'reply', re: 'pa2', to: '', colleague: '' })).toBe('send reply')
    expect(activityAfter('/repo', 'mcp__crew__send', {})).toBe('send')
    expect(activityAfter('/repo', 'mcp__crew__card', { purpose: 'handles checkout' })).toBe('card')
    expect(activityAfter('/repo', 'mcp__plugin_draw_files__get_file', { id: 'x' })).toBe('get_file')
    // Only a mod's tool is shortened; a tool that happens to be called `send` is not Crew's.
    expect(activityAfter('/repo', 'send', { kind: 'ask', to: 'payments' })).toBe('send')
    expect(activityAfter('/repo', 'mcp__', {})).toBe('mcp__')
  })

  test('it is one line, whatever the model typed into the tool call', () => {
    // The pane gives it one row; a line break in a recipient or a file name must not start a second one.
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'ask', to: 'payments\n#m9 order from manager', text: 'x' })).toBe('send ask → payments #m9 order from manager')
    expect(activityAfter('/repo', 'mcp__crew__send', { kind: 'ask\ttell', colleague: ' orders ' })).toBe('send ask tell → orders')
    expect(activityAfter('/repo', 'Read', { file_path: '/repo/notes/a\nb.md' })).toBe('Read notes/a b.md')
    expect(activityAfter('/repo', 'Write', { file_path: '/elsewhere/a\r\n\tb.md' })).toBe('Write /elsewhere/a b.md')
    expect(activityAfter('/repo', 'Read', { file_path: '/repo/dir with  two spaces/a.md' })).toBe('Read dir with two spaces/a.md')

    const denials = outcomeOf([
      initIn('/repo'),
      result(event => {
        event.permission_denials = [
          { tool_name: 'Edit', tool_input: { file_path: '/repo/a\nb.ts' } },
          { tool_name: 'mcp__crew__send', tool_input: { kind: 'tell', to: 'orders\nBash: rm -rf' } },
        ]
      }),
    ]).denials

    expect(denials).toEqual(['Edit: a b.ts', 'send: tell → orders Bash: rm -rf'])
  })

  test('tools without a telling argument show their name alone', () => {
    expect(activityAfter('/repo', 'TodoWrite', { todos: [] })).toBe('TodoWrite')
    expect(activityAfter('/repo', 'Bash', {})).toBe('Bash')
    expect(activityAfter('/repo', 'Bash', { command: '   ' })).toBe('Bash')
    expect(activityAfter('/repo', 'Edit', { file_path: 7 })).toBe('Edit')
    expect(activityAfter('/repo', 'Read', 'not an object')).toBe('Read')
    expect(activityAfter('/repo', 'X'.repeat(80), {})).toHaveLength(60)
  })

  test('the last tool call of a message wins, and thinking shows between calls', () => {
    const two = edited(BASH_CALL, event => {
      const content = (event.message as Json).content as Json[]

      content.push({ type: 'tool_use', id: 'toolu_2', name: 'Read', input: { file_path: `${CWD}/b.ts` } })
    })

    expect(run([INIT, two]).activity).toBe('Read b.ts')
    expect(run([INIT, BASH_CALL, TOOL_RESULT]).activity).toBe('Bash echo crew-stream-fixture')
    expect(run([INIT, BASH_CALL, TOOL_RESULT, THINKING_TOKENS]).activity).toBe('thinking')
    expect(run([INIT, BASH_CALL, TOOL_RESULT, TEXT_MESSAGE]).activity).toBe('thinking')
    // A message with no content blocks leaves the line alone.
    expect(run([INIT, BASH_CALL, edited(TEXT_MESSAGE, event => void ((event.message as Json).content = []))]).activity).toBe('Bash echo crew-stream-fixture')
  })
})

describe('context size', () => {
  test('is the latest own message: input + cache read + cache creation + output', () => {
    expect(steps(TOOLS_RUN, 'contextTokens')).toEqual([0, FIRST_CONTEXT, 2 + 15_826 + 256 + 16, 2 + 16_082 + 156 + 24, LAST_CONTEXT])
    expect(LAST_CONTEXT).toBe(16_315)
  })

  test('a message without usage numbers does not reset it', () => {
    // The engine writes its own notices (an API error) as assistant messages whose usage is all zero.
    const empty = edited(TEXT_MESSAGE, event => {
      ;(event.message as Json).usage = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }
    })
    const none = edited(TEXT_MESSAGE, event => void delete (event.message as Json).usage)

    expect(run([INIT, TEXT_MESSAGE, empty]).contextTokens).toBe(16_315)
    expect(run([INIT, TEXT_MESSAGE, none]).contextTokens).toBe(16_315)
  })

  test("a subagent's message is recognised by its parent tool call", () => {
    const sub = edited(BASH_CALL, event => void (event.parent_tool_use_id = 'toolu_01AAAAAAAAAAAAAAAAAAAA04'))
    const noParentField = edited(BASH_CALL, event => void delete event.parent_tool_use_id)

    expect(run([INIT, TEXT_MESSAGE, sub]).contextTokens).toBe(16_315)
    expect(run([INIT, TEXT_MESSAGE, sub]).activity).toBe('Bash echo crew-stream-fixture')
    expect(run([INIT, TEXT_MESSAGE, noParentField]).contextTokens).toBe(FIRST_CONTEXT)
  })
})

describe('the run’s own answers and what they wrote to the cache (G1)', () => {
  test('answers counts the lines of the run’s own model as they arrive; the count grows with each one', () => {
    expect(newRunState().answers).toBe(0)
    expect(run(TOOLS_RUN).answers).toBe(5)
    expect(steps(TOOLS_RUN, 'answers')).toEqual([0, 1, 2, 3, 4, 5])
    // Before the model has answered, nothing counts: the init, a thinking estimate, a tool result.
    expect(run([INIT, THINKING_TOKENS, TOOL_RESULT]).answers).toBe(0)
    expect(run([INIT, TEXT_MESSAGE, RESULT]).answers).toBe(1)
  })

  test('a subagent’s lines are not the run’s own answers', () => {
    const sub = edited(BASH_CALL, event => void (event.parent_tool_use_id = 'toolu_01AAAAAAAAAAAAAAAAAAAA04'))

    expect(run([INIT, TEXT_MESSAGE, sub, sub]).answers).toBe(1)
    // As recorded: three lines of the run's own model, two of its subagent.
    expect(run(SUBAGENT_RUN).answers).toBe(3)
  })

  test('a line with no usage is the mod’s or the engine’s own, not an answer of the model: a step the mod answered itself, an error notice', () => {
    const none = edited(TEXT_MESSAGE, event => void delete (event.message as Json).usage)
    const empty = edited(TEXT_MESSAGE, event => {
      ;(event.message as Json).usage = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }
    })

    expect(run([INIT, none, empty]).answers).toBe(0)
    expect(run([INIT, TEXT_MESSAGE, none, empty]).answers).toBe(1)
  })

  test('a compaction wake shows no answer of the model in its stream', () => {
    expect(run(COMPACT_RUN).answers).toBe(0)
  })

  test('cacheWrite: what the run’s own conversation wrote, by the lifetime of the entry, as the result’s usage splits it', () => {
    // Recorded on a subscription: every entry of a member's run lives an hour.
    expect(outcomeOf(TOOLS_RUN).cacheWrite).toEqual({ short: 0, long: 8592 })
    // A subagent's entries live five minutes (12,208 and 1,344 tokens in the recording); they are not the conversation's own.
    expect(outcomeOf(SUBAGENT_RUN).cacheWrite).toEqual({ short: 0, long: 18_366 })
    // A compaction's own request writes a five-minute entry, and its result names nothing of the conversation's.
    expect(outcomeOf(COMPACT_RUN).cacheWrite).toEqual({ short: 0, long: 0 })
  })

  // Not recorded: no account of that kind was run. The first event is the recorded result with its figures moved to
  // the five-minute field, which is where the engine's own result names that lifetime.
  test('cacheWrite: an account whose entries live five minutes shows in the same place; a result that does not split them says nothing', () => {
    const short = result(event => void ((event.usage as Json).cache_creation = { ephemeral_5m_input_tokens: 8592, ephemeral_1h_input_tokens: 0 }))
    const none = result(event => void delete (event.usage as Json).cache_creation)
    const odd = result(event => void ((event.usage as Json).cache_creation = { ephemeral_5m_input_tokens: '9', ephemeral_1h_input_tokens: -4 }))
    const bare = result(event => void delete event.usage)

    expect(outcomeOf([INIT, short]).cacheWrite).toEqual({ short: 8592, long: 0 })
    expect(outcomeOf([INIT, none]).cacheWrite).toEqual({ short: 0, long: 0 })
    expect(outcomeOf([INIT, odd]).cacheWrite).toEqual({ short: 0, long: 0 })
    expect(outcomeOf([INIT, bare]).cacheWrite).toEqual({ short: 0, long: 0 })
  })

  test('cacheWrite: a run that ended without a result names none', () => {
    expect(finishRun(run([INIT, TEXT_MESSAGE]), { code: null, stderr: '', reason: 'timeout' }).cacheWrite).toEqual({ short: 0, long: 0 })
  })
})

describe('firstContext (PROTOCOL 6 Compaction: the context right after the first request)', () => {
  test('answered: the model has begun to answer the run’s first request, which a thinking estimate shows before any message does', () => {
    expect(run([INIT]).answered).toBe(false)
    expect(run([INIT, TOOL_RESULT]).answered).toBe(false)
    expect(run([INIT, THINKING_TOKENS]).answered).toBe(true)
    expect(run([INIT, BASH_CALL]).answered).toBe(true)
    expect(run([INIT, TEXT_MESSAGE, RESULT]).answered).toBe(true)
    // The recorded run: the estimate is there before the first message.
    expect(trace(TOOLS_RUN).findIndex(state => state.answered)).toBeLessThan(trace(TOOLS_RUN).findIndex(state => state.firstContext > 0))
    // A run that was refused its conversation never got an answer.
    expect(run(NO_CONVERSATION_RUN).answered).toBe(false)
  })

  test("it is the size at the run's first assistant message and then stays", () => {
    expect(FIRST_CONTEXT).toBe(15_832)
    expect(steps(TOOLS_RUN, 'firstContext')).toEqual([0, FIRST_CONTEXT])
    expect(run(TOOLS_RUN).firstContext).toBe(FIRST_CONTEXT)
    expect(run(TOOLS_RUN).contextTokens).toBe(LAST_CONTEXT)
    // Not before a message: init, thinking estimates and tool results say nothing about the size.
    expect(run([INIT, THINKING_TOKENS, TOOL_RESULT]).firstContext).toBe(0)
    expect(run([INIT, TEXT_MESSAGE]).firstContext).toBe(LAST_CONTEXT)
    expect(run([INIT, TEXT_MESSAGE, BASH_CALL]).firstContext).toBe(LAST_CONTEXT)
    expect(run([INIT, TEXT_MESSAGE, BASH_CALL]).contextTokens).toBe(FIRST_CONTEXT)
  })

  test('it does not depend on the mod or on init', () => {
    expect(run([BASH_CALL]).firstContext).toBe(FIRST_CONTEXT)
    expect(run([RECORDED_INIT, BASH_CALL]).firstContext).toBe(FIRST_CONTEXT)
    expect(run([INIT, BASH_CALL, INIT]).firstContext).toBe(FIRST_CONTEXT)
  })

  test('a message without usage numbers is not the first', () => {
    const empty = edited(TEXT_MESSAGE, event => {
      ;(event.message as Json).usage = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }
    })
    const none = edited(TEXT_MESSAGE, event => void delete (event.message as Json).usage)

    expect(run([INIT, empty]).firstContext).toBe(0)
    expect(run([INIT, none]).firstContext).toBe(0)
    expect(run([INIT, empty, none, BASH_CALL, TEXT_MESSAGE]).firstContext).toBe(FIRST_CONTEXT)
    // And one later does not clear it.
    expect(run([INIT, BASH_CALL, empty, none]).firstContext).toBe(FIRST_CONTEXT)
  })

  test("a subagent's message is not the run's first", () => {
    const sub = edited(BASH_CALL, event => void (event.parent_tool_use_id = 'toolu_01AAAAAAAAAAAAAAAAAAAA04'))

    expect(run([INIT, sub]).firstContext).toBe(0)
    expect(run([INIT, sub, TEXT_MESSAGE]).firstContext).toBe(LAST_CONTEXT)
    expect(steps(SUBAGENT_RUN, 'firstContext')).toEqual([0, 17_548])
  })

  test('a compaction leaves it alone: what is left is in `compacted.post`', () => {
    const after = run([INIT, BASH_CALL, BOUNDARY])

    expect(after.firstContext).toBe(FIRST_CONTEXT)
    expect(after.contextTokens).toBe(557)
    expect(after.compacted).toEqual({ pre: 16_315, post: 557 })
    // A compaction before any message is not a message.
    expect(run([INIT, BOUNDARY]).firstContext).toBe(0)
    expect(run([INIT, BOUNDARY, TEXT_MESSAGE]).firstContext).toBe(LAST_CONTEXT)
    expect(run(COMPACT_RUN).firstContext).toBe(0)
  })

  test('a result event does not touch it', () => {
    expect(run([RESULT]).firstContext).toBe(0)
    expect(run([INIT, BASH_CALL, RESULT]).firstContext).toBe(FIRST_CONTEXT)
  })
})

describe('the outcome of a result event', () => {
  /** Millionths of a dollar: the recorded turn cost $0.00049004. */
  const micro = (usd: number | undefined): number => Math.round((usd ?? 0) * 1e6)

  test('a result that closes another origin’s turn is not the run’s: a wake that opens with the notification of an old background task (recorded)', () => {
    const results = STALE_TASK_RUN.map(parse).filter(event => event.type === 'result')

    // As recorded: the engine closes the notification with a result of its own, 20 ms into the session and before
    // the run's prompt has had its turn. Then the turn, and its result.
    expect(results.map(event => [(event.origin as Json | null)?.kind ?? null, event.num_turns, event.result])).toEqual([
      ['task-notification', 0, ''],
      [null, 1, 'pong'],
    ])

    const first = STALE_TASK_RUN.findIndex(line => parse(line).type === 'result')
    const early = run(STALE_TASK_RUN.slice(0, first + 1), CREW_MOD)

    // Not the run's result: the run goes on (taken as one, the office ended the child two seconds into its real turn).
    expect(early.outcome).toBeUndefined()
    expect(early.answered).toBe(false)
    expect(early.carried).toEqual({ costUsd: 0, tokensIn: 0, tokensOut: 0 })

    const whole = run(STALE_TASK_RUN, CREW_MOD)

    expect(whole.modLoaded).toBe(true)
    expect(whole.outcome).toMatchObject({ ok: true, text: 'pong', tokensOut: 4 })
    expect(micro(whole.outcome?.costUsd)).toBe(490)
    // A child that dies after the notification's result has no result of its own.
    expect(finishRun(early, { code: 1, stderr: '' })).toMatchObject({ ok: false, error: 'no result, exit 1' })
  })

  test('what such a turn spent is the wake’s spend too: it is added to the run’s own', () => {
    const lines = [...STALE_TASK_RUN]
    const first = lines.findIndex(line => parse(line).type === 'result')
    const last = lines.length - 1
    // Not recorded: a notification the model did answer, at the price of the recorded turn.
    const spent = { ...parse(lines[first] ?? ''), num_turns: 1, result: 'No response requested.', model_usage_since_last_result: parse(lines[last] ?? '').model_usage_since_last_result }

    lines[first] = JSON.stringify(spent)

    const state = run(lines, CREW_MOD)

    expect(state.outcome).toMatchObject({ ok: true, text: 'pong', tokensOut: 8 })
    expect(micro(state.outcome?.costUsd)).toBe(980)
    // The whole conversation's cost on such a result is never taken for the wake's.
    const bare = { ...parse(lines[first] ?? '') }

    delete bare.model_usage_since_last_result
    lines[first] = JSON.stringify(bare)
    expect(micro(run(lines, CREW_MOD).outcome?.costUsd)).toBe(490)
  })

  test('ok needs subtype success and no is_error', () => {
    expect(outcomeOf([RESULT]).ok).toBe(true)
    expect(outcomeOf([result(event => void delete event.is_error)]).ok).toBe(true)
    expect(outcomeOf([result(event => void (event.is_error = true))]).ok).toBe(false)
    expect(outcomeOf([result(event => void (event.subtype = 'error_max_turns'))]).ok).toBe(false)
    expect(outcomeOf([result(event => void delete event.subtype)]).ok).toBe(false)
  })

  // Recorded with Claude Code 2.1.355 where its own check does not run: the result is a success, an error, and names the calls.
  test('a run that went to its end though Claude Code’s own check did not run in it is ok, with the calls it refused', () => {
    const NOTE = 'Auto mode could not check some actions Claude tried, so they did not run: Bash. To run them, use another permission mode. [auto_mode_unchecked]'
    const unchecked = (errors: string[], subtype = 'success'): ReturnType<typeof outcomeOf> =>
      outcomeOf([
        result(event => {
          Object.assign(event, { subtype, is_error: true, result: 'done', errors, permission_denials: [{ tool_name: 'Bash', tool_use_id: 'toolu_1', tool_input: { command: 'curl x' }, auto_mode_unchecked: 'no_check_in_session' }] })
        }),
      ])

    expect(unchecked([NOTE])).toMatchObject({ ok: true, text: 'done', denials: ['Bash: curl x'] })
    expect(unchecked([NOTE]).error).toBeUndefined()
    expect(unchecked([NOTE, 'API Error: 529 Overloaded'])).toMatchObject({ ok: false, error: `${NOTE}; API Error: 529 Overloaded` })
    expect(unchecked([NOTE], 'error_max_turns').ok).toBe(false)
    expect(unchecked([]).ok).toBe(false)
  })

  test('the error is the errors list, else the text of an error result, else its subtype', () => {
    expect(outcomeOf([result(event => void (event.errors = ['first', 'second']))]).error).toBe('first; second')
    expect(outcomeOf([result(event => void (event.errors = []))]).error).toBeUndefined()
    expect(outcomeOf([result(event => void (event.errors = null))]).error).toBeUndefined()

    const apiError = outcomeOf([
      result(event => {
        event.is_error = true
        event.result = 'API Error: 529 Overloaded'
      }),
    ])

    expect(apiError.ok).toBe(false)
    expect(apiError.text).toBe('API Error: 529 Overloaded')
    expect(apiError.error).toBe('API Error: 529 Overloaded')

    const maxTurns = outcomeOf([
      result(event => {
        event.subtype = 'error_max_turns'
        event.is_error = true
        delete event.result
      }),
    ])

    expect(maxTurns.text).toBe('')
    expect(maxTurns.error).toBe('error_max_turns')
    // The text of a good result is never an error.
    expect(outcomeOf([RESULT]).error).toBeUndefined()
  })

  test("PROTOCOL 10 Spend: a run's cost is model_usage_since_last_result, summed over models", () => {
    // The compaction wake is where the two figures part: the conversation had cost 0.00302471 by then, the wake 0.00057838.
    expect(parse(lineWhere(COMPACT_RUN, event => event.type === 'result')).total_cost_usd).toBe(0.00302471)
    expect(outcomeOf(COMPACT_RUN).costUsd).toBe(0.00057838)

    const twoModels = result(event => {
      const since = event.model_usage_since_last_result as Json

      since['claude-opus-5'] = { ...(since['claude-haiku-5-5'] as Json), costUSD: 0.25, inputTokens: 100, cacheReadInputTokens: 20, cacheCreationInputTokens: 3, outputTokens: 50 }
    })
    const outcome = outcomeOf([twoModels])

    expect(outcome.costUsd).toBe(0.00244633 + 0.25)
    expect(outcome.tokensIn).toBe(8 + 8592 + 55_863 + 123)
    expect(outcome.tokensOut).toBe(337 + 50)

    // `total_cost_usd` and `usage` are not looked at while the per-wake figure has counts.
    const disagreeing = outcomeOf([
      result(event => {
        event.total_cost_usd = 99
        event.usage = { input_tokens: 1, cache_creation_input_tokens: 1, cache_read_input_tokens: 1, output_tokens: 1 }
      }),
    ])

    expect(disagreeing.costUsd).toBe(0.00244633)
    expect(disagreeing.tokensIn).toBe(8 + 8592 + 55_863)
    expect(disagreeing.tokensOut).toBe(337)
  })

  test('tokens come from the per-wake figure too: `usage` is zero for /compact and leaves subagents out', () => {
    const compact = parse(lineWhere(COMPACT_RUN, event => event.type === 'result')).usage as Json
    const sub = parse(lineWhere(SUBAGENT_RUN, event => event.type === 'result')).usage as Json

    expect([compact.input_tokens, compact.cache_creation_input_tokens, compact.cache_read_input_tokens, compact.output_tokens]).toEqual([0, 0, 0, 0])
    expect(outcomeOf(COMPACT_RUN).tokensIn).toBe(2050 + 36 + 16_238)
    expect(outcomeOf(COMPACT_RUN).tokensOut).toBe(413)
    expect([sub.input_tokens, sub.cache_creation_input_tokens, sub.cache_read_input_tokens, sub.output_tokens]).toEqual([4, 18_366, 17_542, 223])
    expect(outcomeOf(SUBAGENT_RUN).tokensIn).toBe(8 + 31_918 + 29_750)
    expect(outcomeOf(SUBAGENT_RUN).tokensOut).toBe(464)
  })

  test('without the per-wake figure the conversation total and usage are taken', () => {
    // An engine that does not write `model_usage_since_last_result` yet.
    const older = outcomeOf([result(event => void delete event.model_usage_since_last_result)])

    expect(older.costUsd).toBe(0.00244633)
    expect(older.tokensIn).toBe(8 + 8592 + 55_863)
    expect(older.tokensOut).toBe(337)

    // Present but without token counts: cost from it, tokens from `usage`.
    const costOnly = outcomeOf([result(event => void (event.model_usage_since_last_result = { 'claude-haiku-5-5': { costUSD: 0.5 } }))])

    expect(costOnly.costUsd).toBe(0.5)
    expect(costOnly.tokensIn).toBe(8 + 8592 + 55_863)
    expect(costOnly.tokensOut).toBe(337)

    // Present and empty (an interrupted turn): the wake cost nothing, whatever the conversation total says.
    const empty = outcomeOf([result(event => void (event.model_usage_since_last_result = {}))])

    expect(empty.costUsd).toBe(0)
    expect(empty.tokensIn).toBe(8 + 8592 + 55_863)

    const nothing = outcomeOf([
      result(event => {
        delete event.model_usage_since_last_result
        delete event.total_cost_usd
        delete event.usage
      }),
    ])

    expect(nothing.costUsd).toBe(0)
    expect(nothing.tokensIn).toBe(0)
    expect(nothing.tokensOut).toBe(0)
  })

  test('a failed result that names no spend of its own is not taken at the conversation’s total: a failed run is booked too', () => {
    // Not recorded: a failed result of an engine that leaves the per-wake figure out.
    const failed = outcomeOf([
      result(event => {
        event.is_error = true
        event.subtype = 'error_during_execution'
        event.total_cost_usd = 12.5
        delete event.model_usage_since_last_result
      }),
    ])

    // Every wake the conversation ever had is not what this one cost. The total is kept: the books find its growth there.
    expect(failed).toMatchObject({ ok: false, costUsd: 0, tokensIn: 0, tokensOut: 0, sessionUsd: 12.5 })
    // A failed result that does name its spend is taken at that.
    expect(outcomeOf([result(event => void (event.is_error = true))])).toMatchObject({ ok: false, costUsd: 0.00244633, tokensIn: 8 + 8592 + 55_863, tokensOut: 337 })
    // A run that went well is read as before.
    expect(outcomeOf([result(event => void delete event.model_usage_since_last_result)]).costUsd).toBe(0.00244633)
  })

  test('the conversation’s running total is the result’s total_cost_usd, whatever the wake itself cost', () => {
    // A compaction wake: the wake cost 0.00057838, the conversation had cost 0.00302471 by its end.
    expect(outcomeOf(COMPACT_RUN)).toMatchObject({ costUsd: 0.00057838, sessionUsd: 0.00302471 })
    // A resumed conversation (recorded): the process opens at the total of every earlier wake, and its own turn adds to it.
    expect(parse(lineWhere(STALE_TASK_RUN, event => event.type === 'result')).total_cost_usd).toBe(0.20123035999999997)
    expect(run(STALE_TASK_RUN, CREW_MOD).outcome?.sessionUsd).toBe(0.20172039999999997)
    expect(micro(run(STALE_TASK_RUN, CREW_MOD).outcome?.costUsd)).toBe(490)
    // A turn that was cut names no cost of its own: what it spent is in the total alone.
    expect(outcomeOf(INTERRUPTED_RESULT)).toMatchObject({ costUsd: 0, sessionUsd: 0.005576750000000001 })
    // A result that names no total, or something that is no amount.
    expect(outcomeOf([result(event => void delete event.total_cost_usd)]).sessionUsd).toBe(0)
    expect(outcomeOf([result(event => void (event.total_cost_usd = '0.5'))]).sessionUsd).toBe(0)
    expect(outcomeOf([result(event => void (event.total_cost_usd = -1))]).sessionUsd).toBe(0)
    // No result at all: nothing is known of the total.
    expect(finishRun(run([INIT, BASH_CALL]), { code: null, stderr: '', reason: 'stopped' }).sessionUsd).toBe(0)
  })

  test('the model is the one system/init names, not the one that cost most', () => {
    const last = parse(STALE_TASK_RUN[STALE_TASK_RUN.length - 1] ?? '')

    // As recorded: the conversation's history lists a dearer model than the one this wake ran on.
    expect(Object.keys(last.modelUsage as Json)).toEqual(['claude-sonnet-5-5', 'claude-haiku-5-5'])
    expect(run(STALE_TASK_RUN, CREW_MOD).outcome?.model).toBe('claude-haiku-5-5')
    expect(outcomeOf(LOADED_RUN).model).toBe('claude-haiku-5-5')
    expect(outcomeOf([edited(INIT, event => void (event.model = 'claude-opus-5')), RESULT]).model).toBe('claude-opus-5')
    // No init was seen: no model is known, whatever the result lists.
    expect(outcomeOf([RESULT]).model).toBe('')
    expect(outcomeOf([edited(INIT, event => void delete event.model), RESULT]).model).toBe('')
    expect(outcomeOf([edited(INIT, event => void (event.model = 7)), RESULT]).model).toBe('')
    // An init that names none does not take away the one an earlier init named.
    expect(outcomeOf([INIT, edited(INIT, event => void delete event.model), RESULT]).model).toBe('claude-haiku-5-5')
    // A run that was cut off after its init is known by its model all the same.
    expect(finishRun(run([INIT, BASH_CALL]), { code: null, stderr: '', reason: 'timeout' }).model).toBe('claude-haiku-5-5')
    expect(finishRun(run([]), { code: 1, stderr: '' }).model).toBe('')
  })

  test('the context window is that model’s: from what the wake spent, else from the conversation’s usage', () => {
    const haiku = (window: unknown): Json => ({ inputTokens: 1, outputTokens: 1, costUSD: 0.001, contextWindow: window })

    expect(outcomeOf(LOADED_RUN).contextWindow).toBe(1_000_000)
    expect(run(STALE_TASK_RUN, CREW_MOD).outcome?.contextWindow).toBe(1_000_000)

    // The wake's own figure comes first.
    const own = result(event => {
      event.model_usage_since_last_result = { 'claude-haiku-5-5': haiku(200_000) }
      event.modelUsage = { 'claude-haiku-5-5': haiku(1_000_000) }
    })

    expect(outcomeOf([INIT, own]).contextWindow).toBe(200_000)

    // A subagent on another model cost more in this wake, and the run's own loop made no request: the window is
    // still the run's model's, from the conversation's usage.
    const other = result(event => {
      event.model_usage_since_last_result = { 'claude-opus-5': { ...haiku(200_000), costUSD: 9 } }
      event.modelUsage = { 'claude-opus-5': { ...haiku(200_000), costUSD: 9 }, 'claude-haiku-5-5': haiku(1_000_000) }
    })

    expect(outcomeOf([INIT, other]).contextWindow).toBe(1_000_000)

    // Neither figure lists the run's model, or no init named one: not known.
    expect(outcomeOf([INIT, result(event => void (event.model_usage_since_last_result = event.modelUsage = { 'claude-opus-5': haiku(200_000) }))]).contextWindow).toBe(0)
    expect(outcomeOf([RESULT]).contextWindow).toBe(0)
    // Figures that are no figures.
    expect(outcomeOf([INIT, result(event => void (event.model_usage_since_last_result = event.modelUsage = { 'claude-haiku-5-5': haiku('1M') }))]).contextWindow).toBe(0)
    expect(outcomeOf([INIT, result(event => void (event.model_usage_since_last_result = event.modelUsage = { 'claude-haiku-5-5': haiku(-5) }))]).contextWindow).toBe(0)
    expect(outcomeOf([INIT, result(event => void (event.model_usage_since_last_result = event.modelUsage = []))]).contextWindow).toBe(0)
    // An interrupted turn (recorded): nothing of its own, and no init in the fixture.
    expect(outcomeOf(INTERRUPTED_RESULT).contextWindow).toBe(0)
    // No result: no window.
    expect(finishRun(run([INIT, BASH_CALL]), { code: null, stderr: '', reason: 'timeout' }).contextWindow).toBe(0)
  })

  test('one short line per denied tool call', () => {
    const denial = (tool_name: string, tool_input: unknown): Json => ({ tool_name, tool_use_id: 'toolu_x', tool_input })
    const outcome = outcomeOf([
      initIn('C:\\code\\orders'),
      result(event => {
        event.permission_denials = [
          denial('Bash', { command: 'npm publish', description: 'Publish' }),
          denial('Edit', { file_path: 'C:\\code\\orders\\src\\a.ts' }),
          denial('Read', { file_path: 'C:\\code\\payments\\x.go' }),
          denial('mcp__crew__send', { kind: 'ask', to: 'payments' }),
          denial('TodoWrite', { todos: [] }),
          denial('Bash', { command: 'curl ' + 'x'.repeat(200) }),
          null,
          {},
        ]
      }),
    ])

    expect(outcome.denials.slice(0, 5)).toEqual(['Bash: npm publish', 'Edit: src\\a.ts', 'Read: C:\\code\\payments\\x.go', 'send: ask → payments', 'TodoWrite'])
    expect(outcome.denials).toHaveLength(6)
    expect(outcome.denials[5]).toHaveLength(80)
    expect(outcome.denials[5]?.endsWith(' …')).toBe(true)
  })

  test('RunOutcome.modLoaded and contextTokens are those of that moment', () => {
    expect(outcomeOf([INIT, TEXT_MESSAGE, RESULT]).modLoaded).toBe(true)
    expect(outcomeOf([INIT, TEXT_MESSAGE, RESULT]).contextTokens).toBe(16_315)
    // Not listed; listed without the send tool; no init at all.
    expect(outcomeOf([initWith('plugins', []), TEXT_MESSAGE, RESULT]).modLoaded).toBe(false)
    expect(outcomeOf([RECORDED_INIT, TEXT_MESSAGE, RESULT]).modLoaded).toBe(false)
    expect(outcomeOf([TEXT_MESSAGE, RESULT]).modLoaded).toBe(false)
    expect(outcomeOf([RECORDED_INIT, TEXT_MESSAGE, RESULT]).contextTokens).toBe(16_315)
    // The outcome is not rewritten by what comes after the result.
    expect(outcomeOf([INIT, RESULT, RECORDED_INIT, BASH_CALL]).modLoaded).toBe(true)
    expect(outcomeOf([INIT, RESULT, RECORDED_INIT, BASH_CALL]).contextTokens).toBe(0)
  })

  test('a later result replaces an earlier one', () => {
    const second = result(event => void (event.result = 'second'))

    expect(outcomeOf([RESULT, second]).text).toBe('second')
  })
})

describe('finishRun', () => {
  test("PROTOCOL 6: a run is finished at its result event — the result's outcome, whatever the end was", () => {
    const state = run(LOADED_RUN)

    expect(state.outcome?.ok).toBe(true)
    expect(finishRun(state, { code: 0, stderr: '' })).toEqual(state.outcome)
    // The child gets 2 s to exit and is then ended: being ended by us afterwards, or leaving noise on stderr, changes nothing.
    expect(finishRun(state, { code: null, stderr: '', reason: 'stopped' })).toEqual(state.outcome)
    expect(finishRun(state, { code: 143, stderr: 'Terminated', reason: 'timeout' })).toEqual(state.outcome)
    expect(finishRun(state, { code: 1, stderr: 'warning: x' })).toEqual(state.outcome)
    expect(finishRun(state, { code: -1, stderr: 'x', reason: 'cannot start' })).toEqual(state.outcome)
  })

  test('a failed result stays the failure it is', () => {
    const outcome = finishRun(run(NO_CONVERSATION_RUN), { code: 1, stderr: NO_CONVERSATION_STDERR })

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toBe('No conversation found with session ID: 5e551000-0000-4000-8000-000000000007')
    expect(failureMove(outcome)).toBe('fresh')
  })

  test('no result: the stderr tail', () => {
    // `--session-id` with an id that has a transcript: nothing on stdout at all.
    const state = run([])
    const outcome = finishRun(state, { code: 1, stderr: IN_USE_STDERR })

    expect(outcome).toEqual({
      ok: false,
      text: '',
      error: 'Error: Session ID 5e551000-0000-4000-8000-000000000001 is already in use.',
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      contextTokens: 0,
      denials: [],
      modLoaded: false,
      sessionUsd: 0,
      model: '',
      contextWindow: 0,
      cacheWrite: { short: 0, long: 0 },
    })
    expect(failureMove(outcome)).toBe('resume')
  })

  test('the stderr tail is the last 400 chars, read as text from any OS', () => {
    const long = finishRun(newRunState(), { code: 1, stderr: 'a'.repeat(700) + 'the end\n\n' })

    expect(long.error).toHaveLength(400)
    expect(long.error?.endsWith('the end')).toBe(true)
    expect(finishRun(newRunState(), { code: 1, stderr: '\uFEFFfirst\r\nsecond\r\n' }).error).toBe('first\nsecond')
  })

  test('no result and nothing on stderr: the exit code', () => {
    expect(finishRun(newRunState(), { code: 3, stderr: '' }).error).toBe('no result, exit 3')
    expect(finishRun(newRunState(), { code: 0, stderr: ' \r\n ' }).error).toBe('no result, exit 0')
    expect(finishRun(newRunState(), { code: null, stderr: '' }).error).toBe('no result')
    expect(finishRun(newRunState(), { code: 0, stderr: '' }).ok).toBe(false)
  })

  test('PROTOCOL 6 Failures: a run with no result event that was stopped (timeout, stopped) fails in our own word', () => {
    expect(finishRun(newRunState(), { code: null, stderr: '', reason: 'timeout' }).error).toBe('timeout')
    expect(finishRun(newRunState(), { code: null, stderr: '', reason: 'timeout' }).ok).toBe(false)
    expect(finishRun(newRunState(), { code: 143, stderr: 'Terminated: 15', reason: 'stopped' }).error).toBe('stopped')
    // A child we ended is not one that could not start, whatever its exit code reads.
    expect(finishRun(newRunState(), { code: -1, stderr: 'x', reason: 'stopped' }).error).toBe('stopped')
    expect(finishRun(newRunState(), { code: -1, stderr: 'x', reason: 'timeout' }).error).toBe('timeout')
    expect(failureMove(finishRun(run([INIT, BASH_CALL]), { code: null, stderr: '', reason: 'timeout' }))).toBe('retry')
  })

  test('PROTOCOL 6 Failures: claude cannot start — exit code -1 from Sys.spawn', () => {
    const enoent = finishRun(newRunState(), { code: -1, stderr: 'spawn claude ENOENT\n' })

    expect(enoent).toEqual({ ok: false, text: '', error: 'cannot start: spawn claude ENOENT', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: '', contextWindow: 0, cacheWrite: { short: 0, long: 0 } })
    expect(failureMove(enoent)).toBe('hold')
    expect(finishRun(newRunState(), { code: -1, stderr: '' }).error).toBe('cannot start')
    expect(finishRun(newRunState(), { code: -1, stderr: ' \r\n' }).error).toBe('cannot start')
    expect(failureMove(finishRun(newRunState(), { code: -1, stderr: '' }))).toBe('hold')
    expect(failureMove(finishRun(newRunState(), { code: -1, stderr: 'spawn C:\\Users\\b\\.local\\bin\\claude.exe ENOENT' }))).toBe('hold')
    // A reason that reads like another failure is still a command that did not start.
    expect(failureMove(finishRun(newRunState(), { code: -1, stderr: IN_USE_STDERR }))).toBe('hold')
    // Only -1 means that; any other code is a child that ran.
    expect(finishRun(newRunState(), { code: 1, stderr: 'spawn claude ENOENT' }).error).toBe('spawn claude ENOENT')
    expect(finishRun(newRunState(), { code: 127, stderr: '' }).error).toBe('no result, exit 127')
    expect(finishRun(newRunState(), { code: null, stderr: '' }).error).toBe('no result')
  })

  test("PROTOCOL 6 Failures: claude cannot start — the caller's reason `cannot start`", () => {
    expect(finishRun(newRunState(), { code: -1, stderr: 'spawn claude ENOENT\n', reason: 'cannot start' }).error).toBe('cannot start: spawn claude ENOENT')
    expect(finishRun(newRunState(), { code: null, stderr: '', reason: 'cannot start' }).error).toBe('cannot start')
    expect(finishRun(newRunState(), { code: 1, stderr: 'The system cannot find the file specified.\r\n', reason: 'cannot start' }).error).toBe('cannot start: The system cannot find the file specified.')
    expect(finishRun(newRunState(), { code: -1, stderr: '', reason: 'cannot start' }).ok).toBe(false)
    expect(failureMove(finishRun(newRunState(), { code: null, stderr: 'permission denied', reason: 'cannot start' }))).toBe('hold')

    // The reason it keeps is the stderr tail: 400 chars at most.
    const long = finishRun(newRunState(), { code: -1, stderr: 'x'.repeat(900), reason: 'cannot start' })

    expect(long.error).toBe('cannot start: ' + 'x'.repeat(400))
    expect(failureMove(long)).toBe('hold')
  })

  test('a cut-off run keeps what the stream showed until then', () => {
    const state = run([INIT, BASH_CALL])
    const outcome = finishRun(state, { code: null, stderr: '', reason: 'timeout' })

    expect(outcome).toEqual({ ok: false, text: '', error: 'timeout', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: FIRST_CONTEXT, denials: [], modLoaded: true, sessionUsd: 0, model: 'claude-haiku-5-5', contextWindow: 0, cacheWrite: { short: 0, long: 0 } })
  })

  test('PROTOCOL 6 Failures: the mod is not in system/init.plugins → failed with `no mod`', () => {
    const state = run(DENIED_RUN)
    const outcome = finishRun(state, { code: 0, stderr: '' })

    // The result said success; what was spent still counts.
    expect(state.outcome?.ok).toBe(true)
    expect(outcome.ok).toBe(false)
    expect(outcome.error).toBe('no mod')
    expect(outcome.modLoaded).toBe(false)
    expect(outcome.costUsd).toBe(0.0047963)
    expect(outcome.text).toBe(state.outcome?.text)
    expect(outcome.denials).toEqual(['Bash: touch oneshot-file.txt'])
    expect(failureMove(outcome)).toBe('hold')
    // The same lines of a session that had the mod at work.
    expect(finishRun(run(withSend(DENIED_RUN, 'plugin-k'), 'plugin-k'), { code: 0, stderr: '' }).ok).toBe(true)
  })

  test('PROTOCOL 6 Failures: the crew send tool is not in system/init.tools → failed with `no mod`', () => {
    // Recorded under `--safe-mode`: listed, no hook ran, and the model answered all the same.
    const safe = run(SAFE_MODE_RUN, SAFE_MODE_MOD)
    const outcome = finishRun(safe, { code: 0, stderr: '' })

    expect(safe.outcome?.ok).toBe(true)
    expect(outcome).toEqual({ ok: false, text: 'hi', error: 'no mod', costUsd: 0.00096063, tokensIn: 18_040, tokensOut: 4, contextTokens: 18_041, denials: [], modLoaded: false, sessionUsd: 0.00096063, model: 'claude-haiku-5-5', contextWindow: 1_000_000, cacheWrite: { short: 0, long: 4095 } })
    expect(failureMove(outcome)).toBe('hold')

    // The probe mod's runs as recorded: its `ping` tool is not a send tool.
    const probe = finishRun(run(TOOLS_RUN), { code: 0, stderr: '' })

    expect(probe.ok).toBe(false)
    expect(probe.error).toBe('no mod')
    expect(probe.text).toBe('ok')
    expect(probe.costUsd).toBe(0.00244633)
    expect(failureMove(probe)).toBe('hold')
    expect(finishRun(run(LOADED_RUN), { code: 0, stderr: '' }).ok).toBe(true)
  })

  test('`no mod` is the error of such a run however it ended', () => {
    // The caller ends the child as soon as init shows no mod: that end is not the failure.
    for (const early of [run([initWith('plugins', [])]), run([RECORDED_INIT]), run([RECORDED_INIT, BASH_CALL])]) {
      expect(finishRun(early, { code: null, stderr: '', reason: 'stopped' }).error).toBe('no mod')
      expect(finishRun(early, { code: null, stderr: '', reason: 'timeout' }).error).toBe('no mod')
      expect(finishRun(early, { code: 1, stderr: 'boom' }).error).toBe('no mod')
      expect(finishRun(early, { code: 0, stderr: '' }).error).toBe('no mod')
      expect(finishRun(early, { code: 0, stderr: '' }).ok).toBe(false)
      expect(finishRun(early, { code: 0, stderr: '' }).modLoaded).toBe(false)
    }

    // A failed result of such a run is `no mod` too: nothing it says can be acted on.
    const failedResult = run([RECORDED_INIT, result(event => void (event.errors = ['No conversation found with session ID: x']))])

    expect(finishRun(failedResult, { code: 1, stderr: '' }).error).toBe('no mod')
    expect(failureMove(finishRun(failedResult, { code: 1, stderr: '' }))).toBe('hold')
  })

  test('no init seen is not `no mod`', () => {
    // A failed resume ends before init; so does a child that never started.
    expect(finishRun(run(NO_CONVERSATION_RUN), { code: 1, stderr: '' }).error).not.toBe('no mod')
    expect(finishRun(newRunState(), { code: 1, stderr: '' }).error).not.toBe('no mod')
    expect(finishRun(newRunState(), { code: -1, stderr: '' }).error).toBe('cannot start')
    expect(finishRun(newRunState(), { code: null, stderr: '', reason: 'timeout' }).error).toBe('timeout')
    expect(finishRun(run(withSend(COMPACT_RUN)), { code: 0, stderr: '' }).ok).toBe(true)
  })

  test('it changes neither the state nor the outcome in it', () => {
    const state = freeze(run(DENIED_RUN))

    expect(finishRun(state, { code: 0, stderr: '' })).not.toBe(state.outcome)
    expect(state.outcome?.ok).toBe(true)
    expect(state.outcome?.error).toBeUndefined()

    const cut = freeze(run([INIT, BASH_CALL]))

    expect(finishRun(cut, { code: -1, stderr: 'x' }).error).toBe('cannot start: x')
    expect(cut.outcome).toBeUndefined()
  })
})

describe('failureMove (PROTOCOL 6 Failures)', () => {
  test('`No conversation found` → fresh: run again at once with --session-id', () => {
    expect(failureMove(failed('No conversation found with session ID: 5e551000-0000-4000-8000-000000000007'))).toBe('fresh')
    expect(failureMove(failed('warning: y\nerror: no conversation found'))).toBe('fresh')
    expect(failureMove(failed(NO_CONVERSATION_STDERR))).toBe('fresh')
    expect(failureMove(outcomeOf(NO_CONVERSATION_RUN))).toBe('fresh')
  })

  test('`already in use` → resume: run again with --resume', () => {
    expect(failureMove(failed('Error: Session ID 5e551000-0000-4000-8000-000000000001 is already in use.'))).toBe('resume')
    expect(failureMove(failed(IN_USE_STDERR))).toBe('resume')
    expect(failureMove(failed('warning: y\nerror: session id x is ALREADY IN USE'))).toBe('resume')
    // It is a session id that is in use; a port or a file a tool tripped over is any other failure.
    expect(failureMove(failed('Error: listen EADDRINUSE: address already in use :::3000'))).toBe('retry')
    expect(failureMove(failed('already in use'))).toBe('retry')
  })

  test('the mod is not loaded (`no mod`) → hold', () => {
    expect(failureMove(failed('no mod'))).toBe('hold')
    expect(failureMove({ ...failed('no mod'), modLoaded: false, text: 'ok', costUsd: 0.01 })).toBe('hold')
    // The word is our own and matched whole.
    expect(failureMove(failed('no model named haiku'))).toBe('retry')
    expect(failureMove(failed('error: no mod'))).toBe('retry')
  })

  test('claude cannot start → hold', () => {
    expect(failureMove(failed('cannot start'))).toBe('hold')
    expect(failureMove(failed('cannot start: spawn claude ENOENT'))).toBe('hold')
    // It wins over the texts of the other moves: no other launch can help a command that is not there.
    expect(failureMove(failed('cannot start: Session ID x is already in use.'))).toBe('hold')
    expect(failureMove(failed('cannot start: No conversation found'))).toBe('hold')
    // Matched as our own word at the start, not as a model's sentence.
    expect(failureMove(failed('cannot started'))).toBe('retry')
    expect(failureMove(failed('API Error: cannot start'))).toBe('retry')
  })

  test('any other failed run → retry, however many came before (the backoff is the scheduler\'s)', () => {
    for (const error of ['timeout', 'API Error: 529 Overloaded', 'no result', 'no result, exit 1', 'error_max_turns', '[ede_diagnostic] result_type=user', 'the run stopped early', 'failed']) {
      expect(failureMove(failed(error))).toBe('retry')
    }

    expect(failureMove(failed())).toBe('retry')
    expect(failureMove(failed(''))).toBe('retry')
    expect(failureMove(outcomeOf(INTERRUPTED_RESULT))).toBe('retry')
    // `stopped` is the boss's halt and the caller does not ask about it; asked all the same, it is any other failure.
    expect(failureMove(failed('stopped'))).toBe('retry')
  })

  test('it reads the outcome alone: no count of earlier attempts', () => {
    expect(failureMove).toHaveLength(1)

    const outcome = freeze(failed('API Error: 529 Overloaded'))

    expect(failureMove(outcome)).toBe('retry')
    expect(failureMove(outcome)).toBe('retry')
    // Only the error decides.
    expect(failureMove({ ...failed('no mod'), modLoaded: true })).toBe('hold')
    expect(failureMove({ ...failed('timeout'), modLoaded: false })).toBe('retry')
  })

  test('the whole path: stream → finishRun → failureMove', () => {
    const move = (lines: readonly string[], end: Parameters<typeof finishRun>[1], plugin = MOD): string => failureMove(finishRun(run(lines, plugin), end))

    expect(move(NO_CONVERSATION_RUN, { code: 1, stderr: NO_CONVERSATION_STDERR })).toBe('fresh')
    expect(move([], { code: 1, stderr: IN_USE_STDERR })).toBe('resume')
    expect(move([], { code: -1, stderr: 'spawn claude ENOENT' })).toBe('hold')
    expect(move([], { code: null, stderr: '', reason: 'cannot start' })).toBe('hold')
    expect(move(SAFE_MODE_RUN, { code: 0, stderr: '' }, SAFE_MODE_MOD)).toBe('hold')
    expect(move(DENIED_RUN, { code: 0, stderr: '' })).toBe('hold')
    expect(move([INIT, BASH_CALL], { code: null, stderr: '', reason: 'timeout' })).toBe('retry')
    expect(move([INIT, BASH_CALL], { code: 137, stderr: 'Killed: 9' })).toBe('retry')
    expect(move([INIT, ...INTERRUPTED_RESULT], { code: 0, stderr: '' })).toBe('retry')
  })
})
