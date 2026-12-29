// The questions about a member's core, below the office (src/io/coresync.ts): the one place that starts git for
// them, the line the questions about one seat stand in, and when a look is made again. And the two additions to a
// member's mail (src/core/frames.ts): the sync's own part, and the line that follows an order. Git is played by the
// stand-in machine; no test starts a real process.

import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import { knownWords, marksKey } from '../src/core/coresync'
import type { CoreAnswers, CoreLookInput } from '../src/core/coresync'
import { renderBatch } from '../src/core/frames'
import type { FrameCtx } from '../src/core/frames'
import { newLedger } from '../src/core/ledger'
import type { Envelope, ExecEnd, ExecOpts } from '../src/core/types'
import { CORE_ASK_MS, CORE_ENV, LOOK_ERROR_MS, LOOK_GAP_MS, LOOK_MISS_MS, LOOK_UNNAMED_MS, coreAsk, coreSys, coresOf, lookDue } from '../src/io/coresync'
import { fakeSys } from './helpers/fakesys'
import { KEEP } from './helpers/lines'

const SOURCE = '/code/payments'
const T = '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432'
const F = '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d'
const B = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const AT = Date.UTC(2026, 10, 10, 12, 0, 0)
const SECOND = 1000

const input = (more: Partial<CoreLookInput> = {}): CoreLookInput => ({ source: SOURCE, owns: '', target: T, folder: F, base: B, remote: true, marks: { seen: [F] }, busy: false, now: AT, ...more })
const kept = (more: Partial<CoreAnswers> = {}): CoreAnswers => ({ target: T, folder: F, base: B, marks: marksKey({ seen: [F] }), at: AT, count: 2, ...more })

describe('the one place a question about a core starts git', () => {
  test('every command runs with a limit of 5 seconds and the two variables, in the folder it is asked in; whatever the caller set of them is replaced', async () => {
    const sys = fakeSys()

    sys.onExec(() => ({ code: 0, stdout: `${F}\n`, stderr: '' }))
    expect(await coreAsk(sys)('/copies/pay ments/repo', ['rev-parse', 'HEAD'])).toEqual({ code: 0, stdout: `${F}\n`, stderr: '' })
    await coreSys(sys).exec(['git', '-C', SOURCE, 'rev-parse', 'refs/heads/main'], { timeoutMs: 30_000, env: { GIT_NO_LAZY_FETCH: '0', OTHER: 'kept' } })
    expect(sys.execs).toEqual([
      { argv: ['git', '-C', '/copies/pay ments/repo', 'rev-parse', 'HEAD'], opts: { timeoutMs: CORE_ASK_MS, env: { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' } } },
      { argv: ['git', '-C', SOURCE, 'rev-parse', 'refs/heads/main'], opts: { timeoutMs: CORE_ASK_MS, env: { OTHER: 'kept', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' } } },
    ])
    expect(CORE_ASK_MS).toBe(5000)
    expect(CORE_ENV).toEqual({ GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' })
  })

  test('a command that was cut by the time limit is handed on as that, and one that cannot be asked at all is no answer: neither rejects', async () => {
    const sys = fakeSys()

    sys.onExec(() => ({ code: -1, stdout: '', stderr: '', failed: 'time' }))
    expect(await coreAsk(sys)(SOURCE, ['rev-parse', 'HEAD'])).toEqual({ code: -1, stdout: '', stderr: '', failed: 'time' })
    expect(await coreAsk({ ...sys, exec: () => Promise.reject(new Error('EMFILE')) })(SOURCE, ['rev-parse', 'HEAD'])).toBeUndefined()
  })
})

describe('the questions about one seat stand in one line', () => {
  /** A machine whose git answers only when the test lets it: `open()` lets the oldest command that waits end. */
  const slow = (): { sys: ReturnType<typeof fakeSys>; most: () => number; waiting: () => string[]; open: () => Promise<void> } => {
    const sys = fakeSys()
    const gates: { words: string; open: () => void }[] = []
    let running = 0
    let most = 0
    const exec = async (argv: string[], _opts?: ExecOpts): Promise<ExecEnd> => {
      running += 1
      most = Math.max(most, running)
      await new Promise<void>(open => void gates.push({ words: `${argv[2] ?? ''}: ${argv.slice(3).join(' ')}`, open }))
      running -= 1

      return { code: 0, stdout: `${F}\n`, stderr: '' }
    }

    return {
      sys: { ...sys, exec },
      most: () => most,
      waiting: () => gates.map(one => one.words),
      open: async () => {
        gates.shift()?.open()
        // What waited behind it starts.
        for (let n = 0; n < 10; n++) await Promise.resolve()
      },
    }
  }

  test('never two at once for one seat, whoever asks; another seat’s questions do not wait for them', async () => {
    const machine = slow()
    const cores = coresOf(machine.sys)
    const first = cores.ask('payments', SOURCE, ['rev-parse', 'HEAD'])
    const second = cores.ask('payments', '/copies/payments/repo', ['merge-base', '--is-ancestor', T, 'HEAD'])
    const other = cores.ask('catalog', '/code/shop', ['rev-parse', 'HEAD'])

    for (let n = 0; n < 10; n++) await Promise.resolve()

    expect(machine.waiting()).toEqual([`${SOURCE}: rev-parse HEAD`, '/code/shop: rev-parse HEAD'])
    await machine.open()
    expect(machine.waiting()).toEqual(['/code/shop: rev-parse HEAD', `/copies/payments/repo: merge-base --is-ancestor ${T} HEAD`])
    await machine.open()
    await machine.open()
    expect((await first)?.code).toBe(0)
    expect((await second)?.code).toBe(0)
    expect((await other)?.code).toBe(0)
  })

  test('a look that is out is not started a second time, and a question that fails does not hold the line', async () => {
    const machine = slow()
    const cores = coresOf(machine.sys)
    const look = cores.look('payments', undefined, input())

    // Also when the 10 seconds between two looks have passed: the first one is still out.
    expect(cores.due('payments', undefined, input({ now: AT + 11 * SECOND }))).toBe(false)
    expect(await cores.look('payments', undefined, input({ now: AT + 11 * SECOND }))).toBeUndefined()

    for (let n = 0; n < 10; n++) await Promise.resolve()

    expect(machine.waiting()).toEqual([`${SOURCE}: ${knownWords([F]).join(' ')}`])

    // The look goes on to its end, one question after the other.
    for (let n = 0; n < 12 && machine.waiting().length > 0; n++) await machine.open()

    expect((await look)?.answers).toMatchObject({ target: T, folder: F })
    expect(machine.most()).toBe(1)

    const broken = coresOf({ ...machine.sys, exec: () => Promise.reject(new Error('EMFILE')) })

    expect(await broken.ask('payments', SOURCE, ['rev-parse', 'HEAD'])).toBeUndefined()
    expect(await broken.ask('payments', SOURCE, ['rev-parse', 'HEAD'])).toBeUndefined()
  })

  test('a seat that left the team is not looked at, and what was kept of it is forgotten', async () => {
    const sys = fakeSys()

    sys.onExec(() => ({ code: 0, stdout: `${F}\n`, stderr: '' }))

    const cores = coresOf(sys)

    cores.only(['catalog'])
    expect(cores.due('payments', undefined, input())).toBe(false)
    expect(await cores.look('payments', undefined, input())).toBeUndefined()
    expect(sys.execs).toEqual([])
    cores.only(['catalog', 'payments'])
    expect(cores.due('payments', undefined, input())).toBe(true)
  })
})

describe('when a look is made again', () => {
  test('once for its commits and marks: answers that are of this look’s commits, base and marks ask for nothing', () => {
    expect(lookDue(undefined, input(), AT)).toBe(true)
    expect(lookDue(kept(), input(), AT + 24 * 3600 * SECOND)).toBe(false)
    expect(lookDue(kept(), input({ target: B }), AT)).toBe(true)
    expect(lookDue(kept(), input({ folder: T }), AT)).toBe(true)
    expect(lookDue(kept(), input({ base: T }), AT)).toBe(true)
    expect(lookDue(kept(), input({ marks: { synced: T, seen: [F] } }), AT)).toBe(true)
    // A member that is at work is looked at without the test of its own commit, and once more when its run has ended.
    expect(lookDue(kept(), input({ busy: true }), AT)).toBe(true)
    expect(lookDue(kept({ busy: true }), input({ busy: true }), AT)).toBe(false)
    expect(lookDue(kept({ busy: true }), input(), AT)).toBe(true)
  })

  test('a seat whose commits move again and again is looked at once in 10 seconds at most', () => {
    expect(LOOK_GAP_MS).toBe(10 * SECOND)
    expect(lookDue(kept(), input({ folder: T }), AT + 9 * SECOND, AT)).toBe(false)
    expect(lookDue(kept(), input({ folder: T }), AT + 10 * SECOND, AT)).toBe(true)
    // A clock that was set back does not hold a look off for good.
    expect(lookDue(kept(), input({ folder: T }), AT - 60 * SECOND, AT)).toBe(true)
  })

  test('after a question that got no answer in time: not within a minute; after one git answered with an error: after ten minutes; while a mark is not named: after an hour', () => {
    expect([LOOK_MISS_MS, LOOK_ERROR_MS, LOOK_UNNAMED_MS]).toEqual([60 * SECOND, 600 * SECOND, 3600 * SECOND])
    expect(lookDue(kept({ failed: 'time' }), input(), AT + 59 * SECOND, AT)).toBe(false)
    expect(lookDue(kept({ failed: 'time' }), input(), AT + 60 * SECOND, AT)).toBe(true)
    expect(lookDue(kept({ failed: 'code' }), input(), AT + 599 * SECOND, AT)).toBe(false)
    expect(lookDue(kept({ failed: 'code' }), input(), AT + 600 * SECOND, AT)).toBe(true)
    expect(lookDue(kept({ unnamed: true }), input(), AT + 3599 * SECOND, AT)).toBe(false)
    expect(lookDue(kept({ unnamed: true }), input(), AT + 3600 * SECOND, AT)).toBe(true)
    expect(lookDue(kept({ failed: 'time' }), input(), AT - 5 * SECOND, AT)).toBe(true)
  })
})

describe('what a member’s mail carries for a sync and for an order’s branch', () => {
  const env = (id: string, kind: Envelope['kind'], more: Partial<Envelope> = {}): Envelope => ({ id, n: 1, ts: AT, from: 'manager', to: 'payments', kind, text: 'text', ...more })
  const ctx = (more: Partial<FrameCtx> = {}): FrameCtx => ({ seat: 'payments', crew: newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', AT), ledger: newLedger(), cards: {}, files: {}, directory: false, again: false, ...more })
  const SYNC = '[crew] The boss asks for a sync. Do this first.\nSecond line of the office.'

  test('the sync’s part stands in front of the messages, a part of its own with every line at column zero', () => {
    expect(renderBatch([env('m4', 'ask', { text: 'Which port?' })], ctx({ sync: SYNC }))).toBe([SYNC, '', '[crew] 1 message', '', '#m4 ask from manager — answer with send kind=reply re=m4', '  Which port?'].join('\n'))
  })

  test('a run that was started for a sync alone is told of no messages: its prompt is the sync’s part', () => {
    expect(renderBatch([], ctx({ sync: SYNC }))).toBe(SYNC)
    // Without a sync an empty mail still says so, as it always did.
    expect(renderBatch([], ctx())).toBe('[crew] 0 messages')
    expect(renderBatch([], ctx({ sync: '' }))).toBe('[crew] 0 messages')
  })

  test('the line for an order follows its own message at column zero, and no other', () => {
    const line = `[crew] If crew/payments/W-3 does not exist yet, make it from this commit and not from main: git switch -c crew/payments/W-3 ${T}`
    const frame = renderBatch([env('m4', 'order', { work: 'W-3', text: 'Add the refund endpoint.' }), env('m5', 'ask', { text: 'Which port?' })], ctx({ after: { m4: line, toString: 'never' } }))

    expect(frame).toBe(['[crew] 2 messages', '', '#m4 order from manager · W-3', '  Add the refund endpoint.', line, '', '#m5 ask from manager — answer with send kind=reply re=m5', '  Which port?', '', KEEP].join('\n'))
  })
})
