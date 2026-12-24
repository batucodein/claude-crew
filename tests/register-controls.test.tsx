import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import type { CrewFile, HostFile } from '../src/core/types'
import { loadCrew, loadHost, saveCrew } from '../src/io/office'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'

// The controls in the wiring (hooks/register.tsx; design E10 to E12): the typed commands `/crew compact <name>`
// and `/crew clear <name>`, which ask no question, and the manager's own compaction, which is the wiring's to make:
// only this session's engine can compact this conversation. The office's side is in tests/office-controls.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const SPEND = `${OFFICE}/.crew/spend/2026-11.jsonl`
/** What a turn that ended counted, as `turn.complete` carries it. */
const COUNTED = { model: 'claude-fable-5', input_tokens: 12, cache_creation_input_tokens: 500, cache_read_input_tokens: 9000, output_tokens: 240 }

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

/** A machine that holds the shop's office (`orders` and `payments`, both of which have run before), with this session as its manager. */
async function managed(on: On): Promise<Machine> {
  const m = machine(on, {
    files: { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/payments/go.mod`]: 'module payments\n' },
    store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } },
  })
  let made = newCrew('shop', SID, NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  await saveCrew(m.sys, OFFICE, { ...made, members: made.members.map(member => ({ ...member, started: true })) })

  return m
}

const boot = ($: Engine, m: Machine): Promise<{ cwd: string }> => $.session.start({ cwd: m.session.cwd, surface: 'terminal', isInteractive: true })

/** `/crew <args>` typed by the boss: what the command printed. */
async function crew($: Engine, args: string): Promise<string> {
  return (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''
}

async function roster(m: Machine): Promise<CrewFile> {
  const got = await loadCrew(m.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no crew.json that can be read')

  return got.crew
}

async function books(m: Machine): Promise<HostFile> {
  const got = await loadHost(m.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json that can be read')

  return got.host
}

/** One main-loop turn of the manager: the session has cost `to` dollars when it ends and holds `tokens`. */
async function turn($: Engine, m: Machine, id: string, to: number, tokens: number): Promise<void> {
  await $.turn.start({ text: `prompt of ${id}`, turnId: id })
  m.usage.usd = to
  m.usage.tokens = tokens
  await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: id, reason: 'answer', usage: COUNTED })
  await m.clock.settle()
}

const spendLines = (m: Machine): string[] =>
  (m.sys.files.get(SPEND) ?? '')
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line) as { seat: string; kind: string; usd: number })
    .map(line => `${line.seat} ${line.kind} ${Math.round(line.usd * 100)}`)

describe('/crew compact <name> and /crew clear <name>: what only shortens a conversation asks nothing, what deletes one asks first', () => {
  session('a member is compacted by the office, in a run of its own; the answer is a transcript line and nothing is asked', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'compact billing')).toBe('no member billing')
    expect(await crew($, 'compact orders')).toBe('orders: compacting')
    await m.clock.settle()

    expect(m.lines.slice(-2)).toEqual(['no member billing', 'orders: compacting'])
    expect(m.sys.spawned.map(run => [run.env.CREW_SEAT, run.input.includes('"/compact ')])).toEqual([['orders', true]])
    expect((await books(m)).compacting).toEqual(['orders'])
    // The engine of this session was not asked: a member's conversation is not this one.
    expect(m.compaction.asked).toBe(0)
  })

  session('a member is cleared after a yes: it goes on under a new session id', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    // Whom there is none of is said at once.
    expect(await crew($, 'clear billing')).toBe('no member billing')
    expect(m.dialogs).toEqual([])

    for (const no of ['Cancel', undefined]) {
      m.pick = () => no
      expect(await crew($, 'clear payments')).toBe('payments: not cleared')
    }

    expect((await roster(m)).members.map(one => one.sessionId).slice(0, 2)).toEqual([SID_ORDERS, SID_PAYMENTS])
    m.pick = () => 'Clear'
    expect(await crew($, 'clear payments')).toBe('payments: cleared')
    expect(m.dialogs).toEqual(Array.from({ length: 3 }, () => ({ question: 'Clear payments? It forgets its chat history. Its notes, its card and its open orders stay.', labels: ['Cancel', 'Clear'] })))

    const after = (await roster(m)).members.map(one => one.sessionId)

    expect(after[0]).toBe(SID_ORDERS)
    expect(after[1]).not.toBe(SID_PAYMENTS)
    expect((await roster(m)).members.map(one => one.started)).toEqual([true, false, false])
    // The manager's own conversation is cleared with Claude Code's `/clear`.
    expect(await crew($, 'clear manager')).toBe('no member manager')
  })

  session('both words are in the list of commands', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'dance')).toContain(' · talk · compact · clear · ')
  })
})

describe('/crew compact manager: this session’s own conversation (E10)', () => {
  /** The command answers at once; the engine is asked when the command's own hook has returned, and the outcome is a line of its own. */
  async function compacted($: Engine, m: Machine): Promise<string | undefined> {
    expect(await crew($, 'compact manager')).toBe('manager: compacting')
    await m.clock.advance(5000)
    await m.clock.settle()

    return m.lines.at(-1)
  }

  session('compacted by the engine: the answer names the percentage it reports, what it cost is booked as `compact`, and the row is fresh', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turn($, m, 't1', 2, 150_000)
    expect((await books(m)).seats.manager).toMatchObject({ contextTokens: 150_000, sessionUsd: 2 })

    m.compaction.usd = 0.4
    m.compaction.after = 18_000
    expect(await compacted($, m)).toBe('manager: compacted, 9%')

    expect(m.toasts).toEqual(['manager: compacted, 9%'])
    expect(m.compaction.asked).toBe(1)
    expect((await books(m)).seats.manager).toMatchObject({ contextTokens: 18_000, contextWindow: 200_000, sessionUsd: 2.4 })
    expect(spendLines(m)).toEqual(['manager turn 200', 'manager compact 40'])
    expect(await crew($, 'status')).toStartWith('manager · idle · $2.40')
  })

  session('during a turn it is refused with `manager is working`, and the engine is not asked', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await $.turn.start({ text: 'a prompt', turnId: 't1' })
    expect(await crew($, 'compact manager')).toBe('manager is working')
    expect(m.compaction.asked).toBe(0)
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer', usage: COUNTED })
    await m.clock.settle()
  })

  session('a hook that vetoes it and an engine that refuses: `not compacted`, with the reason; nothing is booked', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turn($, m, 't1', 2, 150_000)

    m.compaction.skip = 'a hook kept the conversation as it is'
    expect(await compacted($, m)).toBe('manager: not compacted: a hook kept the conversation as it is')
    expect(m.compaction.asked).toBe(1)
    m.compaction.skip = undefined
    // The engine refuses (the kit's hook throws, and the engine names a reason of its own): asked three times, a
    // second apart, then the reason is the answer.
    m.compaction.error = 'a turn is running'
    expect(await compacted($, m)).toStartWith('manager: not compacted: ')
    expect(m.compaction.asked).toBe(4)

    expect((await books(m)).seats.manager).toMatchObject({ contextTokens: 150_000, sessionUsd: 2 })
    expect(spendLines(m)).toEqual(['manager turn 200'])
  })

  session('the engine reports no size: the answer names none, and the row keeps its last figure', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turn($, m, 't1', 2, 150_000)
    expect(await compacted($, m)).toBe('manager: compacted')
    expect((await books(m)).seats.manager).toMatchObject({ contextTokens: 150_000 })
  })
})

describe('crew.manager.compactAt (E11): a manager turn that ends at or above it is followed by a compaction', () => {
  session('`/crew set manager compactat=<n>` keeps it; below it nothing happens, at it the engine is asked once and the boss is told', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'set manager compactat=60')).toBe('manager: compact at 60%')
    expect((await roster(m)).manager.compactAt).toBe(60)

    // 55% of its window of 200k.
    await turn($, m, 't1', 1, 110_000)
    await m.clock.advance(5000)
    expect(m.compaction.asked).toBe(0)

    m.compaction.usd = 0.3
    m.compaction.after = 20_000
    await turn($, m, 't2', 2, 120_000)
    await m.clock.advance(5000)
    await m.clock.settle()

    expect(m.compaction.asked).toBe(1)
    expect(m.toasts).toContain('manager: compacted, 10%')
    expect((await books(m)).seats.manager).toMatchObject({ contextTokens: 20_000, sessionUsd: 2.3 })
    expect(spendLines(m)).toEqual(['manager turn 100', 'manager turn 100', 'manager compact 30'])
  })

  session('with none set the engine’s own autocompact decides: nothing is asked however full the conversation is', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await turn($, m, 't1', 1, 190_000)
    await m.clock.advance(5000)
    expect(m.compaction.asked).toBe(0)
  })

  session('the engine still holds the turn: tried again a moment later, and given up when the next turn has begun', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    await crew($, 'set manager compactat=60')
    m.compaction.error = 'a turn is running'
    m.compaction.after = 20_000
    await turn($, m, 't1', 1, 130_000)
    expect(m.compaction.asked).toBe(1)

    m.compaction.error = undefined
    await m.clock.advance(1000)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(2)
    expect(m.toasts).toEqual(['manager: compacted, 10%'])
    expect(m.lines.at(-1)).toBe('manager: compacted, 10%')

    // A prompt that was queued starts the next turn at once: its own end asks again.
    m.compaction.error = 'a turn is running'
    await $.turn.start({ text: 'prompt of t2', turnId: 't2' })
    m.usage.usd = 2
    m.usage.tokens = 130_000
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't2', reason: 'answer', usage: COUNTED })
    await m.clock.settle()
    expect(m.compaction.asked).toBe(3)
    await $.turn.start({ text: 'prompt of t3', turnId: 't3' })
    await m.clock.advance(5000)
    expect(m.compaction.asked).toBe(3)
    await $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId: 't3', reason: 'answer', usage: COUNTED })
    await m.clock.settle()
  })
})

describe('found by the review of M3', () => {
  const DROP = 'manager: limit reached ($1.00 this month). Raise it: /crew limit manager <usd>'
  const told = (m: Machine): string[] => m.toasts.filter(line => line.includes('compact'))

  session('the manager at its spend limit is not compacted: the command answers the limit line, and a turn that ends above its `compact at` is followed by none', async ($, on) => {
    const m = await managed(on)

    await boot($, m)
    expect(await crew($, 'set manager compactat=60')).toBe('manager: compact at 60%')
    expect(await crew($, 'limit manager 1')).toBe('manager: limit $1.00 a month · $0.00 spent')

    // The turn costs $2 and ends at 75% of the window: at its limit, and above its `compact at`.
    await turn($, m, 't1', 2, 150_000)
    await m.clock.advance(5000)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(0)

    expect(await crew($, 'compact manager')).toBe(DROP)
    await m.clock.advance(5000)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(0)
    expect(told(m)).toEqual([])
    expect(spendLines(m)).toEqual(['manager turn 200'])
  })

  session('asked again while the engine compacts the manager’s conversation: it is asked once, and the outcome is told once', async ($, on) => {
    const m = await managed(on)
    let open = (): void => {}

    await boot($, m)
    await turn($, m, 't1', 2, 150_000)
    m.compaction.after = 18_000
    m.compaction.gate = new Promise<void>(resolve => void (open = resolve))

    expect(await crew($, 'compact manager')).toBe('manager: compacting')
    await m.clock.advance(100)
    expect(m.compaction.asked).toBe(1)

    expect(await crew($, 'compact manager')).toBe('manager: compacting')
    await m.clock.advance(5000)
    expect(m.compaction.asked).toBe(1)

    open()
    await m.clock.advance(100)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(1)
    expect(told(m)).toEqual(['manager: compacted, 9%'])
  })
})
