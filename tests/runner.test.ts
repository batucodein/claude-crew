import { describe, expect, test } from 'claude-code/testing'

import { addMember, launchArgv, newCrew } from '../src/core/config'
import { stdinLine } from '../src/core/frames'
import { failureMove } from '../src/core/stream'
import type { Child, Chunk } from '../src/core/types'
import { startRun } from '../src/host/runner'
import type { RunEnd, RunHandle, RunRequest } from '../src/host/runner'
import { COMPACT_RUN, CREW_MOD, CWD, DENIED_RUN, IN_USE_STDERR, INTERRUPTED_RESULT, MOD, NO_CONVERSATION_RUN, NO_CONVERSATION_STDERR, SAFE_MODE_MOD, SAFE_MODE_RUN, STALE_TASK_RUN, SUBAGENT_RUN, TOOLS_RUN } from './fixtures/stream'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys, SpawnAnswer, SpawnedChild } from './helpers/fakesys'

// One member run on a machine in memory: the child is scripted by the test, and what it writes are stream-json lines
// recorded from real runs (tests/fixtures/stream.ts). Where a case was not recorded, a recorded line is taken and one
// value in it is replaced. Nothing waits on a clock: time is the machine's, and a test that needs to see what happens
// before a wait is over holds the wait itself.

// ---------------------------------------------------------------------------------------------------------------
// Recorded lines
// ---------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>

const parse = (line: string): Json => JSON.parse(line) as Json

const isInit = (event: Json): boolean => event.type === 'system' && event.subtype === 'init'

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

/**
 * The recorded mods registered no `send` tool (the probe's one tool is `ping`), so as recorded no run counts as one
 * with the mod loaded. This is a recorded run as a mod with a send tool writes it: that one name added to `init.tools`.
 */
function withSend(lines: readonly string[], plugin = MOD): string[] {
  return lines.map(line => (isInit(parse(line)) ? edited(line, event => void (event.tools = [...(event.tools as unknown[]), `mcp__${plugin}__send`])) : line))
}

/** stdout as a child writes it: every line ends in a line end. */
const stdout = (lines: readonly string[]): string => lines.map(line => line + '\n').join('')

/** A text cut into pieces of `size` UTF-16 units: a line, and a character of two units, end up in two pieces. */
function pieces(text: string, size: number): string[] {
  const out: string[] = []

  for (let at = 0; at < text.length; at += size) out.push(text.slice(at, at + size))

  return out
}

/** The recorded member run, with the send tool in its init: thinking, Bash, Read, the mod's own tool, then `ok`. */
const LOADED_RUN = withSend(TOOLS_RUN)
const INIT = lineWhere(LOADED_RUN, isInit)
const BASH_CALL = lineWhere(TOOLS_RUN, event => event.type === 'assistant' && JSON.stringify(event).includes('"name":"Bash"'))
const TEXT_MESSAGE = lineWhere(TOOLS_RUN, event => event.type === 'assistant' && JSON.stringify(event).includes('"type":"text"'))
const RESULT = lineWhere(TOOLS_RUN, event => event.type === 'result')

/** Sizes of the recorded run's own messages: input + cache read + cache creation + output. */
const FIRST_CONTEXT = 2 + 7717 + 8109 + 4
const LAST_CONTEXT = 2 + 16_238 + 71 + 4

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)

/** How the recorded member run ended. Its own conversation wrote 8,592 tokens to the cache, all for an hour; its last answer came at the machine's noon. */
const LOADED_END = { ok: true, text: 'ok', costUsd: 0.00244633, tokensIn: 8 + 8592 + 55_863, tokensOut: 337, contextTokens: LAST_CONTEXT, denials: [], modLoaded: true, sessionUsd: 0.00244633, model: 'claude-haiku-5-5', contextWindow: 1_000_000, cacheWrite: { short: 0, long: 8592 }, firstContext: FIRST_CONTEXT, answeredAt: NOON }

/** What the observers of the recorded run are told, in order. */
const LOADED_SEEN = ['Bash echo crew-stream-fixture', '(tool result)', 'Read does-not-exist.txt', '(tool result)', 'ping', '(tool result)', 'thinking']

// ---------------------------------------------------------------------------------------------------------------
// The run under test
// ---------------------------------------------------------------------------------------------------------------

const ARGV = ['/Users/b/.local/bin/claude', '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--resume', '5e551000-0000-4000-8000-000000000001', '-n', 'shop-orders']
const ENV = { CREW_SEAT: 'orders', CREW_OFFICE: '/Users/b/crew/shop', CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000' }
const INPUT = stdinLine('[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the checkout endpoint.')

/** Starts a run with the request of the tests. `seen`: what the observers were told, in the order they were told. */
function start(sys: FakeSys, more: Partial<RunRequest> = {}): { handle: RunHandle; seen: string[] } {
  const seen: string[] = []
  const handle = startRun(sys, {
    argv: ARGV,
    env: ENV,
    cwd: CWD,
    input: INPUT,
    pluginName: MOD,
    onActivity: line => void seen.push(line),
    onToolResult: () => void seen.push('(tool result)'),
    onAnswer: () => undefined,
    ...more,
  })

  return { handle, seen }
}

/** Lets what is under way go on for a bounded number of turns of the microtask queue. No timer, no real time. */
async function turns(count = 50): Promise<void> {
  for (let turn = 0; turn < count; turn++) await Promise.resolve()
}

async function until(holds: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 2_000_000; turn++) {
    if (holds()) return

    await Promise.resolve()
  }

  throw new Error(`never happened: ${what}`)
}

/**
 * How the run ended. A run that never ends fails the test here, at once, instead of at the kit's time limit; one whose
 * `done` rejects fails it with the reason (`done` never rejects).
 */
async function ended(handle: RunHandle): Promise<RunEnd> {
  const got: { end?: RunEnd; rejected?: string } = {}

  void handle.done.then(
    end => void (got.end = end),
    (error: unknown) => void (got.rejected = String(error)),
  )
  await until(() => got.end !== undefined || got.rejected !== undefined, 'the end of the run').catch(() => undefined)

  if (got.rejected !== undefined) throw new Error(`done rejected: ${got.rejected}`)
  if (got.end === undefined) throw new Error('the run did not end')

  return got.end
}

/** Whether the run has ended by now, without waiting for it. */
function watch(handle: RunHandle): { over: () => boolean } {
  let over = false

  void handle.done.then(
    () => void (over = true),
    () => void (over = true),
  )

  return { over: () => over }
}

/** A child that writes all of `text` (in pieces of `size` units when given) and exits with `code`. */
function plays(sys: FakeSys, text: string, code: number | null = 0, more: { stderr?: string; size?: number } = {}): void {
  sys.onSpawn(() => ({ stdout: more.size === undefined ? [text] : pieces(text, more.size), ...(more.stderr === undefined ? {} : { stderr: more.stderr }), code }))
}

/**
 * A child the test drives: it writes when the test says so and stays until the run stops it or the test lets it exit.
 * `write` is usable once `started()` holds (a child starts after the call that made it).
 */
function driven(sys: FakeSys): { started: () => boolean; write: (text: string, stream?: 'stdout' | 'stderr') => void; exit: (code: number | null) => void; stopped: () => boolean } {
  let child: SpawnedChild | undefined
  let stopped = false
  let leave = (_answer: SpawnAnswer): void => {}
  const left = new Promise<SpawnAnswer>(resolve => {
    leave = resolve
  })

  sys.onSpawn((_req, spawned) => {
    child = spawned
    void spawned.stopped.then(() => void (stopped = true))

    return left
  })

  return {
    started: () => child !== undefined,
    write: (text, stream) => {
      if (child === undefined) throw new Error('the child has not started')

      child.emit(text, stream)
    },
    exit: code => leave({ stdout: [], code }),
    stopped: () => stopped,
  }
}

/** A run with a child the test drives, once the child is up. */
async function drive(sys: FakeSys, more: Partial<RunRequest> = {}): Promise<{ handle: RunHandle; seen: string[]; kid: ReturnType<typeof driven> }> {
  const kid = driven(sys)
  const run = start(sys, more)

  await until(kid.started, 'the child starts')

  return { ...run, kid }
}

type Wait = { ms: number; pass: () => void; cancel: (reason: unknown) => void }

/** The same machine with a clock the test holds: a wait is over only when the test says so (or cancels it). */
function holding(sys: FakeSys): { sys: FakeSys; waits: Wait[] } {
  const waits: Wait[] = []

  return {
    sys: {
      ...sys,
      sleep: ms =>
        new Promise<void>((resolve, reject) => {
          waits.push({ ms, pass: resolve, cancel: reject })
        }),
    },
    waits,
  }
}

/** A child put together by hand, for what a scripted one cannot be: a stream that breaks, an exit that is never learned. */
function byHand(sys: FakeSys, child: (stopped: () => void) => Child): { sys: FakeSys; stops: () => number } {
  let stops = 0
  const made = child(() => void (stops += 1))

  return { sys: { ...sys, spawn: () => made }, stops: () => stops }
}

// ---------------------------------------------------------------------------------------------------------------

describe('startRun: the launch (PROTOCOL 8)', () => {
  test('the child gets the argv, the folder and the environment it was handed, and the one stdin line', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN))
    await ended(start(sys).handle)

    expect(sys.spawned).toEqual([{ argv: ARGV, cwd: CWD, env: ENV, input: INPUT }])
    // One line, with its line end: `-p --input-format stream-json` reads one message per line.
    expect(INPUT.endsWith('\n')).toBe(true)
    expect(INPUT.trimEnd().includes('\n')).toBe(false)
    expect(JSON.parse(sys.spawned[0]?.input ?? '')).toEqual({ type: 'user', message: { role: 'user', content: '[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the checkout endpoint.' } })
  })

  test('what launchArgv made reaches the child untouched: the runner adds no flag, no variable and no text', async () => {
    const sys = fakeSys({ now: NOON })
    const hired = addMember(newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON), {
      name: 'orders',
      kind: 'service',
      root: '/code/orders',
      office: '/Users/b/crew/shop',
      protect: [],
      sessionId: '5e551000-0000-4000-8000-000000000001',
      now: NOON,
    })

    if ('error' in hired) throw new Error(hired.error)

    const { argv, env } = launchArgv({ claude: ['/Users/b/.local/bin/claude'], crew: hired.crew, member: hired.member, pluginRoot: '/Users/b/tools/crew', office: '/Users/b/crew/shop', fresh: true })

    plays(sys, stdout(LOADED_RUN))
    await ended(start(sys, { argv, env, cwd: hired.member.root }).handle)

    expect(sys.spawned).toEqual([{ argv, cwd: '/code/orders', env, input: INPUT }])
    expect(argv.slice(0, 9)).toEqual(['/Users/b/.local/bin/claude', '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--session-id', '5e551000-0000-4000-8000-000000000001'])
    // The prompt travels on stdin alone: no free text in argv.
    expect(argv.join(' ')).not.toContain('checkout')
    expect(Object.values(env).join(' ')).not.toContain('checkout')
  })

  test('one run is one child, and the request it was started with is not changed', async () => {
    const sys = fakeSys({ now: NOON })
    const argv = Object.freeze([...ARGV]) as string[]
    const env = Object.freeze({ ...ENV })

    plays(sys, stdout(LOADED_RUN))
    await ended(start(sys, { argv, env }).handle)

    expect(sys.spawned).toHaveLength(1)
    expect(argv).toEqual(ARGV)
    expect(env).toEqual(ENV)
  })
})

describe('startRun: reading the stream (PROTOCOL 5: a tool result in a run’s stream triggers a cycle; PROTOCOL 10: the pane shows what a seat is doing)', () => {
  test('the run ends as its result event says', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN))

    const run = start(sys)

    expect(await ended(run.handle)).toEqual(LOADED_END)
    expect(run.seen).toEqual(LOADED_SEEN)
  })

  test('events are reduced as they arrive: the activity line and each tool result are told while the child is still at work', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)
    const run = watch(handle)
    const upTo = (from: number, to: number): string => stdout(LOADED_RUN.slice(from, to))

    // The title, the init, the first thinking: nothing to tell yet. Then the Bash call.
    kid.write(upTo(0, 6))
    await until(() => seen.length === 1, 'the Bash call is told')
    expect(seen).toEqual(['Bash echo crew-stream-fixture'])

    // Its result (after a rate limit event, which is nobody's business).
    kid.write(upTo(6, 8))
    await until(() => seen.length === 2, 'the tool result is told')
    expect(seen).toEqual(['Bash echo crew-stream-fixture', '(tool result)'])

    kid.write(upTo(8, 9))
    await until(() => seen.length === 3, 'the Read call is told')
    // A path below the run's folder is shown relative to it.
    expect(seen[2]).toBe('Read does-not-exist.txt')

    kid.write(upTo(9, 13))
    await until(() => seen.length === LOADED_SEEN.length, 'the rest is told')
    expect(seen).toEqual(LOADED_SEEN)

    // All of that with the child still running and the run not over.
    await turns()
    expect(kid.stopped()).toBe(false)
    expect(run.over()).toBe(false)

    kid.write(upTo(13, 14))
    kid.exit(0)
    expect(await ended(handle)).toEqual(LOADED_END)
    // The result itself is told to nobody: the end of the run says it.
    expect(seen).toEqual(LOADED_SEEN)
  })

  test('an activity that did not change is not told again, and a line with several tool results is one telling', async () => {
    const sys = fakeSys({ now: NOON })
    const twice = edited(lineWhere(TOOLS_RUN, event => event.type === 'user'), event => {
      const message = event.message as Json
      const [first] = message.content as unknown[]

      message.content = [first, first]
    })

    plays(sys, stdout([INIT, BASH_CALL, BASH_CALL, twice, TEXT_MESSAGE, TEXT_MESSAGE, RESULT]))

    const run = start(sys)

    await ended(run.handle)
    expect(run.seen).toEqual(['Bash echo crew-stream-fixture', '(tool result)', 'thinking'])
  })

  test('chunks split in the middle of a line are read as the lines they are', async () => {
    for (const size of [1, 7, 64, 1000, 4096]) {
      const sys = fakeSys({ now: NOON })

      plays(sys, stdout(LOADED_RUN), 0, { size })

      const run = start(sys)

      expect(await ended(run.handle), `pieces of ${size}`).toEqual(LOADED_END)
      expect(run.seen, `pieces of ${size}`).toEqual(LOADED_SEEN)
    }
  })

  test('a character split between two chunks is read whole', async () => {
    const command = 'echo "žluťoučký 日本語 👍"'
    const said = 'Hotovo 👍 — 完了, naïve café'
    const call = edited(BASH_CALL, event => {
      const block = ((event.message as Json).content as Json[])[0] as Json

      block.input = { command }
    })
    const result = edited(RESULT, event => void (event.result = said))
    const text = stdout([INIT, call, result])

    // The thumb is two UTF-16 units: in pieces of one unit its halves always arrive apart.
    expect('👍').toHaveLength(2)

    for (const size of [1, 2, 3, 5]) {
      const sys = fakeSys({ now: NOON })

      plays(sys, text, 0, { size })

      const run = start(sys)
      const end = await ended(run.handle)

      expect(end.text, `pieces of ${size}`).toBe(said)
      expect(run.seen, `pieces of ${size}`).toEqual([`Bash ${command}`])
    }
  })

  test('what is not an event is passed over: text that is no JSON, a blank line, a JSON line that is no object', async () => {
    const sys = fakeSys({ now: NOON })
    const noise = ['(node:4242) Warning: something on stdout', '', '   ', '[1,2,3]', '"result"', 'null', '{"type":"result"']
    const mixed = LOADED_RUN.flatMap((line, at) => [noise[at % noise.length] ?? '', line])

    plays(sys, stdout(mixed))

    const run = start(sys)

    expect(await ended(run.handle)).toEqual(LOADED_END)
    expect(run.seen).toEqual(LOADED_SEEN)
  })

  test('lines that end in CR LF are lines all the same', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, LOADED_RUN.map(line => line + '\r\n').join(''), 0, { size: 9 })

    expect(await ended(start(sys).handle)).toEqual(LOADED_END)
  })

  test('a line counts once its line end has arrived: a result cut off before it is no result', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN).trimEnd(), 0)

    const end = await ended(start(sys).handle)

    expect(end).toMatchObject({ ok: false, error: 'no result, exit 0', text: '', costUsd: 0, contextTokens: LAST_CONTEXT, modLoaded: true })
  })

  test('the recorded runs: a compaction, a run with a subagent, a run whose call was denied', async () => {
    const compaction = fakeSys({ now: NOON })

    plays(compaction, stdout(withSend(COMPACT_RUN)))

    const compacted = start(compaction)

    expect(await ended(compacted.handle)).toEqual({
      ok: true,
      text: '',
      costUsd: 0.00057838,
      tokensIn: 2050 + 36 + 16_238,
      tokensOut: 413,
      contextTokens: 557,
      denials: [],
      modLoaded: true,
      sessionUsd: 0.00302471,
      model: 'claude-haiku-5-5',
      contextWindow: 1_000_000,
      // A compaction's result names no cache write of the conversation's own, and its stream shows no answer.
      cacheWrite: { short: 0, long: 0 },
      compacted: { pre: 16_315, post: 557 },
      firstContext: 0,
      answeredAt: 0,
    })
    expect(compacted.seen).toEqual(['compacting'])

    const nested = fakeSys({ now: NOON })

    plays(nested, stdout(withSend(SUBAGENT_RUN)), 0, { size: 333 })

    const withAgent = start(nested)

    expect(await ended(withAgent.handle)).toMatchObject({ ok: true, text: 'ok', costUsd: 0.0058975, tokensIn: 8 + 31_918 + 29_750, modLoaded: true })
    expect(withAgent.seen.filter(line => line !== '(tool result)')).toEqual(['Agent Run echo sub-fixture', 'Bash echo sub-fixture', 'SubagentHandback', 'thinking'])
    expect(withAgent.seen.filter(line => line === '(tool result)')).toHaveLength(3)

    // That run was recorded with other plugins loaded; one of them stands in for the mod here.
    const denied = fakeSys({ now: NOON })

    plays(denied, stdout(withSend(DENIED_RUN, 'plugin-k')))

    expect(await ended(start(denied, { pluginName: 'plugin-k' }).handle)).toMatchObject({ ok: true, denials: ['Bash: touch oneshot-file.txt'], costUsd: 0.0047963, modLoaded: true })
  })

  test('a result that says the turn failed is a failed run with the result’s own error', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout([INIT, ...INTERRUPTED_RESULT]), 1)

    expect(await ended(start(sys).handle)).toMatchObject({ ok: false, text: '', error: '[ede_diagnostic] result_type=user last_content_type=n/a stop_reason=null', modLoaded: true })
  })
})

describe('startRun: after the result (PROTOCOL 6: "A run is finished at its `result` event; the child gets 2 s to exit and is then ended")', () => {
  test('a child that exits by itself ends the run at once: nobody waits out the 2 s', async () => {
    const held = holding(fakeSys({ now: NOON }))

    plays(held.sys, stdout(LOADED_RUN))

    expect(await ended(start(held.sys).handle)).toEqual(LOADED_END)
    // The wait was started at the result and is still held: the run is over without it.
    expect(held.waits.map(wait => wait.ms)).toEqual([2000])
  })

  test('a child that stays is ended 2 s after its result, and not before', async () => {
    const held = holding(fakeSys({ now: NOON }))
    const { handle, kid } = await drive(held.sys)
    const run = watch(handle)

    kid.write(stdout(LOADED_RUN.slice(0, 13)))
    await turns()
    // No result yet: no wait.
    expect(held.waits).toEqual([])

    kid.write(stdout(LOADED_RUN.slice(13)))
    await until(() => held.waits.length === 1, 'the wait after the result')
    expect(held.waits[0]?.ms).toBe(2000)

    // While the 2 s run the child is left alone and the run is not over.
    await turns()
    expect(kid.stopped()).toBe(false)
    expect(run.over()).toBe(false)

    held.waits[0]?.pass()

    // The child was ended (no exit code), and the run is what its result said.
    expect(await ended(handle)).toEqual(LOADED_END)
    expect(kid.stopped()).toBe(true)
    expect(held.waits).toHaveLength(1)
  })

  test('on the machine’s own clock that is 2000 ms after the result', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN))

    expect(await ended(handle)).toEqual(LOADED_END)
    expect(kid.stopped()).toBe(true)
    expect(sys.clock.now - NOON).toBe(2000)
  })

  test('when the wait itself is cancelled (the engine replaces the environment) the child is ended at once', async () => {
    const held = holding(fakeSys({ now: NOON }))
    const { handle, kid } = await drive(held.sys)

    kid.write(stdout(LOADED_RUN))
    await until(() => held.waits.length === 1, 'the wait after the result')
    held.waits[0]?.cancel(new Error('environment replaced'))

    expect(await ended(handle)).toEqual(LOADED_END)
    expect(kid.stopped()).toBe(true)
  })

  test('the run is its first result: a turn the child starts in its last 2 s does not take its place', async () => {
    // Background work the model started ends right after the turn; the child begins a turn of its own and ends it
    // with a second result, whose spend is counted from the first one on.
    const late = edited(RESULT, event => {
      const since = event.model_usage_since_last_result as Record<string, Json>

      event.result = 'The background job finished.'
      event.result_index = 1
      for (const model of Object.values(since)) Object.assign(model, { costUSD: 0.5, inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 })
    })
    const held = holding(fakeSys({ now: NOON }))
    const { handle, seen, kid } = await drive(held.sys)

    kid.write(stdout(LOADED_RUN))
    await until(() => held.waits.length === 1, 'the wait after the result')
    kid.write(stdout([INIT, BASH_CALL, TEXT_MESSAGE, late]))
    await turns(200)

    // One result, one wait: the second result does not give the child 2 s more.
    expect(held.waits).toHaveLength(1)
    held.waits[0]?.pass()

    expect(await ended(handle)).toEqual(LOADED_END)
    expect(seen).toEqual(LOADED_SEEN)
  })

  test('stop() on a run that has its result changes nothing: the result stands', async () => {
    const held = holding(fakeSys({ now: NOON }))
    const { handle, kid } = await drive(held.sys)

    kid.write(stdout(LOADED_RUN))
    await until(() => held.waits.length === 1, 'the wait after the result')
    handle.stop('timeout')

    expect(await ended(handle)).toEqual(LOADED_END)
    expect(kid.stopped()).toBe(true)
  })
})

describe('startRun: the mod (PROTOCOL 6 Failures: the mod not in `system/init.plugins`, or the crew send tool not in `system/init.tools` → end the child)', () => {
  const initAt = (lines: readonly string[]): number => lines.findIndex(line => isInit(parse(line)))

  test('a child whose init does not list the mod is ended at once, and the run reads "no mod"', async () => {
    const held = holding(fakeSys({ now: NOON }))
    const { handle, kid } = await drive(held.sys)

    // A run started without --plugin-dir: hooks of other plugins, a title, then the init.
    kid.write(stdout(DENIED_RUN.slice(0, initAt(DENIED_RUN))))
    await turns()
    expect(kid.stopped()).toBe(false)

    kid.write(stdout(DENIED_RUN.slice(initAt(DENIED_RUN), initAt(DENIED_RUN) + 1)))
    await until(kid.stopped, 'the child is ended')
    // At once: no wait was asked for, and the child had written nothing after its init.
    expect(held.waits).toEqual([])

    const end = await ended(handle)

    expect(end).toEqual({ ok: false, text: '', error: 'no mod', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: 'claude-haiku-5-5', contextWindow: 0, cacheWrite: { short: 0, long: 0 }, firstContext: 0, answeredAt: 0 })
    // Nothing changes until the boss acts.
    expect(failureMove(end)).toBe('hold')
  })

  test('the mod listed without its send tool is not at work (--safe-mode lists every plugin and runs none)', async () => {
    const safe = fakeSys({ now: NOON })
    const first = await drive(safe, { pluginName: SAFE_MODE_MOD })

    first.kid.write(stdout(SAFE_MODE_RUN.slice(0, initAt(SAFE_MODE_RUN) + 1)))
    await until(first.kid.stopped, 'the child is ended')
    expect(await ended(first.handle)).toMatchObject({ ok: false, error: 'no mod', modLoaded: false })

    // As recorded, the probe mod is listed and has a tool, but not `send`.
    const recorded = fakeSys({ now: NOON })
    const second = await drive(recorded)

    second.kid.write(stdout(TOOLS_RUN.slice(0, initAt(TOOLS_RUN) + 1)))
    await until(second.kid.stopped, 'the child is ended')
    expect(await ended(second.handle)).toMatchObject({ ok: false, error: 'no mod', modLoaded: false })
  })

  test('with the mod at work the child is left to run after its init', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, initAt(LOADED_RUN) + 1)))
    await turns()
    expect(kid.stopped()).toBe(false)

    kid.exit(0)
    expect(await ended(handle)).toMatchObject({ ok: false, error: 'no result, exit 0', modLoaded: true })
  })

  test('whatever a run without the mod answered does not count: it had no crew tools and no guards', async () => {
    const sys = fakeSys({ now: NOON })

    // The whole recorded run arrives before the stop takes hold: it did answer, with exit code 0.
    plays(sys, stdout(DENIED_RUN))

    const end = await ended(start(sys).handle)

    expect(end).toMatchObject({ ok: false, error: 'no mod', modLoaded: false })
    expect(failureMove(end)).toBe('hold')
  })

  test('a run that showed no init at all is judged by what it said: a conversation that is gone is not "no mod"', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(NO_CONVERSATION_RUN), 1, { stderr: NO_CONVERSATION_STDERR })

    const end = await ended(start(sys).handle)

    expect(end).toMatchObject({ ok: false, error: 'No conversation found with session ID: 5e551000-0000-4000-8000-000000000007', modLoaded: false })
    // PROTOCOL 6 Failures: run again at once with --session-id.
    expect(failureMove(end)).toBe('fresh')
  })
})

describe('startRun: stop (PROTOCOL 6: a run with no result after runTimeoutMs is stopped; PROTOCOL 10: `stop <name>`)', () => {
  test('stop("timeout") ends the child, and the run is a failed one whose error is "timeout"', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 6)))
    await until(() => seen.length === 1, 'the child is at work')
    handle.stop('timeout')

    const end = await ended(handle)

    expect(kid.stopped()).toBe(true)
    expect(end).toEqual({ ok: false, text: '', error: 'timeout', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: FIRST_CONTEXT, denials: [], modLoaded: true, sessionUsd: 0, model: 'claude-haiku-5-5', contextWindow: 0, cacheWrite: { short: 0, long: 0 }, firstContext: FIRST_CONTEXT, answeredAt: NOON })
    expect(failureMove(end)).toBe('retry')
  })

  test('stop("stopped") is the boss’s own halt: the error is "stopped"', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 6)))
    await until(() => seen.length === 1, 'the child is at work')
    handle.stop('stopped')

    expect(await ended(handle)).toMatchObject({ ok: false, error: 'stopped', modLoaded: true })
    expect(kid.stopped()).toBe(true)
  })

  test('a child stopped before it wrote anything', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, kid } = await drive(sys)

    handle.stop('stopped')

    expect(await ended(handle)).toEqual({ ok: false, text: '', error: 'stopped', costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, denials: [], modLoaded: false, sessionUsd: 0, model: '', contextWindow: 0, cacheWrite: { short: 0, long: 0 }, firstContext: 0, answeredAt: 0 })
    expect(kid.stopped()).toBe(true)
  })

  test('the first reason given is the run’s; our own word stands whatever the dying child wrote on stderr', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 2)))
    kid.write('Terminated: 15\n', 'stderr')
    await turns()
    handle.stop('timeout')
    handle.stop('stopped')

    expect(await ended(handle)).toMatchObject({ ok: false, error: 'timeout' })
  })

  test('stop() after the run is over does nothing', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN))

    const { handle } = start(sys)
    const end = await ended(handle)

    handle.stop('stopped')
    handle.stop('timeout')

    expect(await handle.done).toBe(end)
    expect(end).toEqual(LOADED_END)
  })
})

describe('startRun: a run that failed (PROTOCOL 6 Failures)', () => {
  test('a child that cannot start: "cannot start" with the reason, and the seat is held until the boss acts', async () => {
    const sys = fakeSys({ now: NOON })

    sys.onSpawn(() => {
      throw new Error("ENOENT: no such file or directory, posix_spawn '/Users/b/.local/bin/claude'")
    })

    const end = await ended(start(sys).handle)

    expect(end).toEqual({
      ok: false,
      text: '',
      error: "cannot start: ENOENT: no such file or directory, posix_spawn '/Users/b/.local/bin/claude'",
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
      firstContext: 0,
      answeredAt: 0,
    })
    expect(failureMove(end)).toBe('hold')
  })

  test('stderr is the error of a run that ended without a result', async () => {
    const sys = fakeSys({ now: NOON })

    // `--session-id` on a conversation that exists: nothing on stdout, exit 1.
    plays(sys, '', 1, { stderr: IN_USE_STDERR })

    const end = await ended(start(sys).handle)

    expect(end).toMatchObject({ ok: false, error: 'Error: Session ID 5e551000-0000-4000-8000-000000000001 is already in use.', modLoaded: false })
    // PROTOCOL 6 Failures: run again with --resume.
    expect(failureMove(end)).toBe('resume')
  })

  test('stderr written in pieces while the child ran is one text, and the two streams do not mix', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 3)))
    kid.write('API Error: 529 {"type":"over', 'stderr')
    kid.write(stdout(LOADED_RUN.slice(3, 6)))
    kid.write('loaded_error","message":"Overl', 'stderr')
    kid.write('oaded"}\n', 'stderr')
    await until(() => seen.length === 1, 'stdout is read between the pieces of stderr')
    kid.exit(1)

    expect(await ended(handle)).toMatchObject({ ok: false, error: 'API Error: 529 {"type":"overloaded_error","message":"Overloaded"}', contextTokens: FIRST_CONTEXT })
  })

  test('of a long stderr the end is kept: its last 400 chars', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, kid } = await drive(sys)
    const lines = Array.from({ length: 200 }, (_, at) => `at frame ${String(at).padStart(3, '0')} (/opt/claude/cli.js:${at}:1)`)

    for (const line of lines) kid.write(line + '\n', 'stderr')

    kid.exit(1)

    const end = await ended(handle)
    const whole = lines.join('\n')

    expect(end.error).toBe(whole.slice(-400).trim())
    expect(end.error?.endsWith('at frame 199 (/opt/claude/cli.js:199:1)')).toBe(true)
  })

  test('no result and nothing on stderr: the exit code is all there is', async () => {
    const codes: [number | null, string][] = [
      [1, 'no result, exit 1'],
      [0, 'no result, exit 0'],
      [143, 'no result, exit 143'],
      [null, 'no result'],
    ]

    for (const [code, error] of codes) {
      const sys = fakeSys({ now: NOON })

      plays(sys, stdout(LOADED_RUN.slice(0, 2)), code)

      expect(await ended(start(sys).handle), `exit ${String(code)}`).toMatchObject({ ok: false, error, modLoaded: true })
    }

    // The machine's own answer for a child nobody scripted: it exits 1 at once.
    expect(await ended(start(fakeSys({ now: NOON })).handle)).toMatchObject({ ok: false, error: 'no result, exit 1', modLoaded: false })
  })

  test('a run with its result is that result, whatever the child’s exit code and stderr say afterwards', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN), 1, { stderr: 'warning: could not write the session title\n' })

    expect(await ended(start(sys).handle)).toEqual(LOADED_END)
  })
})

describe('startRun: done never rejects', () => {
  /** stdout pieces, then `after` (the stream breaks, or ends and something else goes wrong). */
  async function* streamOf(lines: readonly string[], after: () => void): AsyncGenerator<Chunk, void, undefined> {
    for (const line of lines) yield { stream: 'stdout', text: line + '\n' }

    after()
  }

  test('the child’s stream breaks while it is read: a failed run with the reason, and the child is ended, not left running unwatched', async () => {
    const made = byHand(fakeSys({ now: NOON }), stopped => {
      let leave = (_end: { code: number | null }): void => {}
      const exit = new Promise<{ code: number | null }>(resolve => {
        leave = resolve
      })

      return {
        chunks: streamOf(LOADED_RUN.slice(0, 6), () => {
          throw new Error('stream lost')
        }),
        // This child goes on until it is told to stop.
        exit,
        stop: () => {
          stopped()
          leave({ code: null })
        },
      }
    })
    const run = start(made.sys)
    const end = await ended(run.handle)

    expect(end).toMatchObject({ ok: false, text: '', error: 'Error: stream lost', contextTokens: FIRST_CONTEXT, modLoaded: true })
    expect(made.stops()).toBe(1)
    // What was read before the break was told.
    expect(run.seen).toEqual(['Bash echo crew-stream-fixture'])
    expect(failureMove(end)).toBe('retry')
  })

  test('how the child exited is never learned: the run ends all the same, as its result said', async () => {
    const made = byHand(fakeSys({ now: NOON }), stopped => {
      let fail = (_error: Error): void => {}
      const exit = new Promise<{ code: number | null }>((_resolve, reject) => {
        fail = reject
      })

      return { chunks: streamOf(LOADED_RUN, () => fail(new Error('exit lost'))), exit, stop: stopped }
    })

    expect(await ended(start(made.sys).handle)).toEqual(LOADED_END)
  })

  test('how the child exited is never learned and it had no result: a failed run', async () => {
    const made = byHand(fakeSys({ now: NOON }), stopped => {
      let fail = (_error: Error): void => {}
      const exit = new Promise<{ code: number | null }>((_resolve, reject) => {
        fail = reject
      })

      return { chunks: streamOf(LOADED_RUN.slice(0, 6), () => fail(new Error('exit lost'))), exit, stop: stopped }
    })

    expect(await ended(start(made.sys).handle)).toMatchObject({ ok: false, error: 'no result', modLoaded: true })
  })

  test('an observer that throws changes nothing about the run: it is logged, the stream is read on, the other observer is still told', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys, {
      onActivity: () => {
        throw new Error('the pane is gone')
      },
    })
    const run = watch(handle)

    kid.write(stdout(LOADED_RUN.slice(0, 13)))
    await until(() => seen.length === 3, 'the three tool results are told')

    // The child is at work as before: it was not ended for what the office's own side did.
    await turns()
    expect(kid.stopped()).toBe(false)
    expect(run.over()).toBe(false)
    expect(seen).toEqual(['(tool result)', '(tool result)', '(tool result)'])

    kid.write(stdout(LOADED_RUN.slice(13)))
    kid.exit(0)

    expect(await ended(handle)).toEqual(LOADED_END)
    // One line in the debug log for each activity line that could not be told.
    expect(sys.logs).toEqual(Array.from({ length: 4 }, () => 'run observer failed: Error: the pane is gone'))
  })

  test('the same for the observer of tool results', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(LOADED_RUN))

    const run = start(sys, {
      onToolResult: () => {
        throw new Error('no cycle')
      },
    })

    expect(await ended(run.handle)).toEqual(LOADED_END)
    expect(run.seen).toEqual(LOADED_SEEN.filter(line => line !== '(tool result)'))
    expect(sys.logs).toEqual(Array.from({ length: 3 }, () => 'run observer failed: Error: no cycle'))
  })

  test('a wake that opens with the notification of an old background task ends at its own result, not at the notification’s (recorded)', async () => {
    const sys = fakeSys({ now: NOON })

    plays(sys, stdout(STALE_TASK_RUN))

    const end = await ended(start(sys, { pluginName: CREW_MOD }).handle)

    expect(end).toMatchObject({ ok: true, text: 'pong', modLoaded: true })
    expect(end.costUsd).toBeGreaterThan(0)
  })

  test('and for the observer of the first answer, which is told once a run: at the first sign that the model answers (PROTOCOL 6 Member runs: a cold start)', async () => {
    const sys = fakeSys({ now: NOON })
    let told = 0

    plays(sys, stdout(LOADED_RUN))
    expect(await ended(start(sys, { onAnswer: () => void (told += 1) }).handle)).toEqual(LOADED_END)
    expect(told).toBe(1)

    // A run the model never got to answer: nothing is told.
    plays(sys, stdout(NO_CONVERSATION_RUN))
    await ended(start(sys, { onAnswer: () => void (told += 1) }).handle)
    expect(told).toBe(1)

    plays(sys, stdout(LOADED_RUN))

    const run = start(sys, {
      onAnswer: () => {
        throw new Error('no look')
      },
    })

    // The third run on this machine: the two before it each waited out their 2 s on its clock.
    expect(await ended(run.handle)).toEqual({ ...LOADED_END, answeredAt: NOON + 4000 })
    expect(run.seen).toEqual(LOADED_SEEN)
    expect(sys.logs.filter(text => text.includes('no look'))).toEqual(['run observer failed: Error: no look'])
  })

  test('a clock that cannot even start the 2 s: the child is ended at once and the result stands', async () => {
    const sys = fakeSys({ now: NOON })
    const clockless: FakeSys = {
      ...sys,
      sleep: () => {
        throw new Error('no clock')
      },
    }
    const { handle, kid } = await drive(clockless)

    kid.write(stdout(LOADED_RUN))

    expect(await ended(handle)).toEqual(LOADED_END)
    expect(kid.stopped()).toBe(true)
  })
})

describe('startRun: when the run’s own model last answered (G1)', () => {
  const MINUTE = 60_000
  /** A line of the recorded run's subagent would be: the Bash call, as a subagent writes one. */
  const SUB_CALL = edited(BASH_CALL, event => void (event.parent_tool_use_id = 'toolu_01AAAAAAAAAAAAAAAAAAAA04'))
  const TOOL_RESULT = lineWhere(TOOLS_RUN, event => event.type === 'user')

  test('answeredAt is the arrival of the last answer, not the end of the run: a run that hangs in a command for 45 minutes and is ended at the time limit', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 6)))
    await until(() => seen.length === 1, 'the child is at work')
    await turns()

    // The command the model started never comes back; the office ends the run at its time limit.
    sys.clock.now = NOON + 45 * MINUTE
    handle.stop('timeout')

    expect(await ended(handle)).toMatchObject({ ok: false, error: 'timeout', answeredAt: NOON })
  })

  test('each answer of the run’s own model moves it; a tool result, a subagent’s line and the result itself do not', async () => {
    const sys = fakeSys({ now: NOON })
    const { handle, seen, kid } = await drive(sys)

    kid.write(stdout(LOADED_RUN.slice(0, 6)))
    await until(() => seen.length === 1, 'the first answer')
    await turns()

    sys.clock.now = NOON + 10_000
    kid.write(stdout([TOOL_RESULT, SUB_CALL]))
    await turns()

    sys.clock.now = NOON + 20_000
    kid.write(stdout([TEXT_MESSAGE]))
    await turns()

    sys.clock.now = NOON + 30_000
    kid.write(stdout([RESULT]))
    kid.exit(0)

    expect(await ended(handle)).toMatchObject({ ok: true, answeredAt: NOON + 20_000 })
  })

  test('a run whose model never answered has none: a conversation that is gone, a compaction', async () => {
    const gone = fakeSys({ now: NOON })

    plays(gone, stdout(NO_CONVERSATION_RUN), 1, { stderr: NO_CONVERSATION_STDERR })
    expect((await ended(start(gone).handle)).answeredAt).toBe(0)

    const compaction = fakeSys({ now: NOON })

    plays(compaction, stdout(withSend(COMPACT_RUN)))
    expect((await ended(start(compaction).handle)).answeredAt).toBe(0)
  })

  test('a clock that does not answer leaves the stamp of the answer before it, and the run is read to its end', async () => {
    const fake = fakeSys({ now: NOON })
    let asked = 0
    const sys = {
      ...fake,
      // The first reading answers; every later one fails.
      now: async (): Promise<number> => {
        asked += 1

        if (asked > 1) throw new Error('the clock is gone')

        return fake.clock.now
      },
    }

    plays(fake, stdout(LOADED_RUN))

    const run = start(sys)

    expect(await ended(run.handle)).toEqual(LOADED_END)
    expect(run.seen).toEqual(LOADED_SEEN)
    // One reading for each of the five lines of the run's own model.
    expect(asked).toBe(5)
  })
})
