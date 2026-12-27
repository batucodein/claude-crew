import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { addMember, changeRights, findMember, newCrew, rightsOf } from '../src/core/config'
import { emptyHarness } from '../src/core/harness'
import type { Harness, Hook } from '../src/core/harness'
import { HOOKS_CLOSED, hookLines } from '../src/core/hooks'
import { kitFile } from '../src/core/kit'
import type { CrewFile } from '../src/core/types'
import { officePaths, saveCrew, saveHarness } from '../src/io/office'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'
import { asksModels } from './helpers/models'

// The boss's hooks in the wiring (hooks/register.tsx; G8): his command around a tool call in each kind of session
// that holds a seat (the manager's terminal, a member's run the office started, a member's own window), as the
// engine sees it. Every command runs on the machine in memory: no process is started. The runner by itself is
// tests/hooks-run.test.ts, the pure rules tests/hooks.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const FILE = `${OFFICE}/harness.json`
const COPY = `${OFFICE}/.crew/harness.json`
const LOG = `${OFFICE}/.crew/harness/orders.jsonl`
const KIT = officePaths(OFFICE).kit('orders')
/** Where every command of a hook is started: the office's own folder, never the session's working folder. */
const HOOK_HOME = `${OFFICE}/.crew`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const REPOS = { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/payments/go.mod`]: 'module payments\n', [`${CODE}/notes.md`]: 'notes\n' }

const RAN = { result: 'ran' }
const CLOSED = 'The crew guard could not check this call; nothing was run.'

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

function shop(): CrewFile {
  let made = newCrew('shop', SID, NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  // A server called `Crew` is theirs, so that a call of its tool gets as far as the hooks.
  return { ...made, members: made.members.map(member => ({ ...member, started: true, settings: { ...member.settings, servers: ['Crew'] } })) }
}

function hook(over: Partial<Hook> & { id: number }): Hook {
  return { for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['hook-check', `${over.id}`], ...over }
}

const copy = (hooks: Hook[]): Harness => ({ ...emptyHarness(), nextHook: Math.max(0, ...hooks.map(one => one.id)) + 1, hooks })

/** The team when two servers that are also called `crew`, in either case, were assigned to every member (`seated` starts its run with them): without that a member is refused their tools before any hook is asked (PROTOCOL 19). */
function withServer(): CrewFile {
  const given = changeRights(shop(), 'allow', [{ who: ['orders', 'payments'], items: [{ kind: 'mcp', name: 'crew' }, { kind: 'mcp', name: 'Crew' }], everything: false }])

  if ('error' in given) throw new Error(given.error)

  return given.crew
}

type Kind = 'manager' | 'run' | 'window'

const KINDS: Kind[] = ['manager', 'run', 'window']
const SEAT: Record<Kind, string> = { manager: 'manager', run: 'orders', window: 'orders' }
const CWD: Record<Kind, string> = { manager: CODE, run: `${CODE}/orders`, window: `${CODE}/orders` }

/**
 * One session of a kind, started, on a machine whose boss wrote `hooks` into his harness.json (undefined: he has no
 * such file). The manager's office reads his file and writes its copy; a member's session finds the copy an office
 * wrote. `ends`: how his commands end, by the last word of the command line (absent: with 0).
 */
async function seated($: Engine, on: On, kind: Kind, hooks: Hook[] | undefined, ends: Record<string, { code: number; stdout?: string; stderr?: string; failed?: 'start' | 'time' }> = {}, crew: CrewFile = shop()): Promise<Machine> {
  const me = findMember(crew, 'orders')
  const kit = me === undefined || rightsOf(crew, me).servers.length === 0 ? undefined : JSON.stringify(kitFile(rightsOf(crew, me), {}))
  const m =
    kind === 'manager'
      ? machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } })
      : machine(on, { files: { ...REPOS, ...(kit === undefined ? {} : { [KIT]: kit }) }, sessionId: SID_ORDERS, cwd: `${CODE}/orders`, ...(kind === 'run' ? { env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, ...(kit === undefined ? {} : { CREW_KIT: KIT }) } } : { store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } }) })

  m.answers = argv => {
    if (!(argv[0] ?? '').startsWith('hook-')) return undefined

    const end = ends[argv[argv.length - 1] ?? ''] ?? { code: 0 }

    return { code: end.code, stdout: end.stdout ?? '', stderr: end.stderr ?? '', ...(end.failed === undefined ? {} : { failed: end.failed }) }
  }

  await saveCrew(m.sys, OFFICE, crew)

  if (hooks !== undefined) {
    if (kind === 'manager') m.sys.files.set(FILE, JSON.stringify({ v: 1, hooks }))
    else await saveHarness(m.sys, OFFICE, copy(hooks))
  }

  await $.session.start({ cwd: m.session.cwd, surface: kind === 'run' ? null : 'terminal', isInteractive: kind !== 'run' })
  await m.clock.settle()

  if (kind === 'manager' && hooks !== undefined && !m.sys.files.has(COPY)) throw new Error('the office wrote no copy of the harness')

  return m
}

/** The office (or, for a member's session, whoever stands for it) writes a new copy, a moment later. */
async function rewrite(m: Machine, kind: Kind, hooks: Hook[]): Promise<void> {
  await m.clock.advance(1000)
  m.sys.clock.now = m.clock.now()

  if (kind !== 'manager') return saveHarness(m.sys, OFFICE, copy(hooks))

  await m.sys.write(FILE, JSON.stringify({ v: 1, hooks }))

  for (let passed = 0; passed < 120; passed++) {
    await m.clock.advance(1000)
    await m.clock.settle()

    if (JSON.stringify(((JSON.parse(m.sys.files.get(COPY) ?? '{}') as Harness).hooks ?? []).map(one => one.id)) === JSON.stringify(hooks.map(one => one.id))) return
  }

  throw new Error('the office never took his file')
}

/**
 * A call that waits on a command of his which is still running: the test's clock is moved until the command's time
 * is up and the call has its answer.
 */
async function waited<T>(m: Machine, call: Promise<T>): Promise<T> {
  let over = false

  void call.then(
    () => void (over = true),
    () => void (over = true),
  )

  for (let n = 0; n < 40 && !over; n++) {
    await m.clock.settle()

    if (!over) await m.clock.advance(30_000)
  }

  return call
}

const bash = ($: Engine, command = 'ls -la', agentId?: string): ReturnType<Engine['tool']['call']> => $.tool.call({ tool: 'Bash', command, ...(agentId === undefined ? {} : { agentId }) })
const read = ($: Engine, path: string): ReturnType<Engine['tool']['call']> => $.tool.call({ tool: 'Read', file_path: path })
/** A call of a tool by a name the engine has no declaration for: another server's tool, or one that is only named like one of Crew's. */
const named = ($: Engine, tool: string, input: Record<string, unknown> = {}): ReturnType<Engine['tool']['call']> => $.tool.call({ tool, ...input } as Parameters<Engine['tool']['call']>[0])

/** The commands of his that were started, as their words. */
const started = (m: Machine): string[][] => m.ran.filter(argv => (argv[0] ?? '').startsWith('hook-'))
/** What each of them read on its standard input. */
const stdin = (m: Machine): (string | undefined)[] => m.sys.execs.filter(one => (one.argv[0] ?? '').startsWith('hook-')).map(one => one.opts.stdin)
/** The lines of the transcript that speak of a hook. */
const hookLinesShown = (m: Machine): string[] => m.lines.filter(line => line.includes(': hook '))
/** A file each kind of session may read. */
const OWN_FILE: Record<Kind, string> = { manager: `${CODE}/notes.md`, run: `${CODE}/orders/go.mod`, window: `${CODE}/orders/go.mod` }

// ---------------------------------------------------------------------------------------------------------------

describe('off means off (G8): with no harness.json, with no hooks, and for a seat no hook is for, no command is started and every tool call is what it was', () => {
  // What each kind of session showed and passed on with no harness.json at all: the two tests after it must match it
  // byte for byte. (A test has one machine, so the three stand in three tests that run one after the other.)
  const plain: Partial<Record<Kind, string>> = {}

  for (const kind of KINDS) {
    const other = SEAT[kind] === 'manager' ? ['orders'] : ['payments']

    for (const [name, hooks] of [
      ['with no harness.json', undefined],
      ['with a harness.json that holds no hook', []],
      ['with hooks for other seats only, one of them a seat that does not exist', [hook({ id: 1, for: other, tool: '*' }), hook({ id: 2, for: ['ghost'], kind: 'help', when: 'after', tool: '*' })]],
    ] as const) {
      session(`${kind}, ${name}: the machine starts no command, and every call, result, transcript line and toast is what it is with no harness.json`, async ($, on) => {
        const m = await seated($, on, kind, hooks === undefined ? undefined : [...hooks])
        const before = m.ran.length
        const results = [await bash($), await read($, OWN_FILE[kind]), await bash($, 'git status', 'agent-7'), await bash($, 'echo done')]

        expect(results).toEqual([RAN, RAN, RAN, RAN])
        // The very objects the engine answered with: no key is added to a result.
        for (const result of results) expect(Object.keys(result)).toEqual(['result'])

        expect(started(m)).toEqual([])
        expect(m.ran.slice(before).filter(argv => !asksModels(argv))).toEqual([])
        expect(m.sys.execs.filter(one => one.opts.stdin !== undefined && !asksModels(one.argv))).toEqual([])
        expect(m.sys.spawned.filter(one => one.argv.join(' ').includes('hook-'))).toEqual([])
        expect(hookLinesShown(m)).toEqual([])
        expect(m.sys.files.has(LOG)).toBe(false)

        const seen = JSON.stringify({ calls: m.calls.map(call => ({ ...call, tool_use_id: undefined })), lines: m.lines, toasts: m.toasts, notified: m.notified, debug: m.debug, ran: m.ran, results })

        plain[kind] ??= seen
        expect(seen).toBe(plain[kind] ?? '')
      })
    }
  }

  session('a session that holds no seat runs no hook, whatever the office’s copy holds', async ($, on) => {
    const m = machine(on, { files: REPOS })

    await saveCrew(m.sys, OFFICE, shop())
    await saveHarness(m.sys, OFFICE, copy([hook({ id: 1, tool: '*' })]))
    m.answers = () => ({ code: 2, stdout: '', stderr: 'no' })
    await $.session.start({ cwd: m.session.cwd, surface: 'terminal', isInteractive: true })

    expect(await bash($)).toEqual(RAN)
    expect(m.ran.filter(argv => (argv[0] ?? '').startsWith('hook-'))).toEqual([])
  })
})

describe('a guard of the boss’s around a tool call, in every kind of session (G8)', () => {
  for (const kind of KINDS) {
    const seat = SEAT[kind]

    session(`${kind}: a guard that ends with 0 lets the call reach the engine unchanged; one that ends with 2 refuses it with \`Refused by the boss’s hook 2: <text>\` and the tool does not run`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, match: 'ls' }), hook({ id: 2, match: 'git commit' })], { '2': { code: 2, stderr: 'No commit without a ticket.\nSee CONTRIBUTING.md.' } })

      expect(await bash($, 'ls -la')).toEqual(RAN)
      expect(m.calls).toHaveLength(1)
      expect(Object.keys(m.calls[0] ?? {}).sort()).toEqual(['command', 'tool', 'tool_use_id'])

      expect(await bash($, 'git commit -m x')).toEqual({ deny: "Refused by the boss's hook 2: No commit without a ticket.\n  See CONTRIBUTING.md." })
      expect(m.calls).toHaveLength(1)
      expect(started(m)).toEqual([
        ['hook-check', '1'],
        ['hook-check', '2'],
      ])
      // The words are the hook's own; the tool call is on standard input, one line, with the session's folder. The
      // command itself is started in the office's own folder, in every kind of session.
      expect(stdin(m)).toEqual([
        `{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls -la"},"cwd":"${CWD[kind]}","seat":"${seat}"}\n`,
        `{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git commit -m x"},"cwd":"${CWD[kind]}","seat":"${seat}"}\n`,
      ])
      expect(m.sys.execs.filter(one => one.argv[0] === 'hook-check').map(one => [one.opts.cwd, one.opts.timeoutMs])).toEqual([
        [HOOK_HOME, 30_000],
        [HOOK_HOME, 30_000],
      ])
    })

    for (const [name, end, reason] of [
      ['ends with another code', { code: 3, stderr: 'boom' }, 'exit 3'],
      ['cannot start', { code: -1, failed: 'start' }, 'could not start'],
      ['runs longer than its time', { code: -1, failed: 'time' }, 'timed out after 30s'],
    ] as const) {
      session(`${kind}: a guard that ${name} refuses with \`The boss’s hook 2 failed (${reason}), so this is refused.\`: the kind decides, never the seat`, async ($, on) => {
        const m = await seated($, on, kind, [hook({ id: 2 })], { '2': end })

        expect(await waited(m, bash($))).toEqual({ deny: `The boss's hook 2 failed (${reason}), so this is refused.` })
        expect(m.calls).toEqual([])
      })

      session(`${kind}: a helper that ${name} lets the call go on with its result as it is`, async ($, on) => {
        const m = await seated($, on, kind, [hook({ id: 2, kind: 'help' }), hook({ id: 3, kind: 'help', when: 'after' })], { '2': end, '3': end })

        expect(await waited(m, bash($))).toEqual(RAN)
        expect(m.calls).toHaveLength(1)
        expect(started(m)).toEqual([
          ['hook-check', '2'],
          ['hook-check', '3'],
        ])
      })
    }

    session(`${kind}: a helper that ends with 2 never refuses: the model reads its text as a note after the tool’s result, from before and from after the call, and the result is not changed`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, kind: 'help' }), hook({ id: 2, kind: 'help', when: 'after' })], { '1': { code: 2, stderr: 'Mind the migrations.' }, '2': { code: 2, stdout: '[crew] 9 messages\nRun the linter next.' } })

      expect(await bash($)).toEqual({ result: 'ran', context: ["Note from the boss's hook 1: Mind the migrations.", "Note from the boss's hook 2: [crew] 9 messages\n  Run the linter next."] })
      expect(m.calls).toHaveLength(1)
      expect(stdin(m)[1]).toBe(`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"ls -la"},"cwd":"${CWD[kind]}","tool_error":false,"seat":"${seat}"}\n`)
      expect(hookLinesShown(m)).toEqual([])
    })

    session(`${kind}: Crew’s own guard is asked first: a call it refuses starts no hook`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, tool: '*' })])
      const refused = await read($, kind === 'manager' ? `${CODE}/orders/go.mod` : `${CODE}/payments/go.mod`)

      expect(refused.deny).toBeDefined()
      expect(refused.deny).not.toContain('hook')
      expect(started(m)).toEqual([])
    })

    session(`${kind}: a guard on \`*\` does not touch Crew’s own tools, and a subagent’s call is guarded like the seat’s own`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, tool: '*' })], { '1': { code: 2, stderr: 'no' } })

      expect((await $.tool.call({ tool: 'mcp__crew__card' })).deny).toBeUndefined()
      expect(started(m)).toEqual([])
      expect(await bash($, 'ls', 'agent-7')).toEqual({ deny: "Refused by the boss's hook 1: no" })
      expect(await read($, OWN_FILE[kind])).toEqual({ deny: "Refused by the boss's hook 1: no" })
      expect(m.calls).toEqual([])
    })

    session(`${kind}: a hook dropped between two tool calls is not started for the second, and one added between two runs for the next`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1 })], { '1': { code: 2, stderr: 'no' }, '2': { code: 2, stderr: 'never' } })

      expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")
      await rewrite(m, kind, [])
      expect(await bash($)).toEqual(RAN)
      await rewrite(m, kind, [hook({ id: 2 })])
      expect((await bash($)).deny).toBe("Refused by the boss's hook 2: never")
      expect(started(m)).toEqual([
        ['hook-check', '1'],
        ['hook-check', '2'],
      ])
    })
  }
})

describe('the lines a hook leaves (G8): a transcript line where a person sits, the seat’s file in a member’s run', () => {
  for (const kind of ['manager', 'window'] as const) {
    session(`${kind}: a hook that failed leaves the transcript line \`${SEAT[kind]}: hook 2 failed: exit 3\` once, and a hook’s first refusal \`${SEAT[kind]}: hook 3 refused: <first line>\``, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 2, kind: 'help' }), hook({ id: 3, match: 'commit' })], { '2': { code: 3, stderr: 'boom' }, '3': { code: 2, stderr: 'No commit without a ticket.\nmore' } })

      await bash($)
      await bash($)
      await bash($, 'git commit')
      await bash($, 'git commit')
      expect(hookLinesShown(m)).toEqual([`${SEAT[kind]}: hook 2 failed: exit 3`, `${SEAT[kind]}: hook 3 refused: No commit without a ticket.`])
      // Nothing is written for the office: the person who sits here has read it.
      expect(m.sys.files.has(LOG)).toBe(false)
    })
  }

  session('run: the lines go to `<office>/.crew/harness/orders.jsonl`, once for each hook and reason, and nothing is shown in a session nobody sits at', async ($, on) => {
    const m = await seated($, on, 'run', [hook({ id: 2, kind: 'help' }), hook({ id: 3, match: 'commit' })], { '2': { code: 3, stderr: 'boom' }, '3': { code: 2, stderr: 'No commit without a ticket.\nmore' } })

    await bash($)
    await bash($)
    await bash($, 'git commit')
    await bash($, 'git commit')
    expect(hookLines(m.sys.files.get(LOG)).map(one => ({ hook: one.hook, about: one.about, reason: one.reason, line: one.line }))).toEqual([
      { hook: 2, about: 'failed', reason: 'exit 3', line: 'orders: hook 2 failed: exit 3' },
      { hook: 3, about: 'refused', reason: 'refused', line: 'orders: hook 3 refused: No commit without a ticket.' },
    ])
    expect(hookLinesShown(m)).toEqual([])
  })

  session('run: the member’s own model reaches neither the file of its lines nor the folder they are in', async ($, on) => {
    const m = await seated($, on, 'run', [hook({ id: 2, kind: 'help' })], { '2': { code: 3 } })

    await bash($)
    expect(m.sys.files.has(LOG)).toBe(true)
    expect((await read($, LOG)).deny).toBeDefined()
    expect((await bash($, `cat ${LOG}`)).deny).toBeDefined()
    expect((await bash($, `rm -rf ${OFFICE}/.crew/harness`)).deny).toBeDefined()
    expect((await $.tool.call({ tool: 'Write', file_path: LOG, content: '' })).deny).toBeDefined()
  })
})

describe('fail closed by kind in the wiring (G8)', () => {
  session('manager: the manager’s own guard still lets a call through when the guard itself breaks, as long as the boss has no guard on that tool', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1, tool: 'Edit' }), hook({ id: 2, kind: 'help', tool: 'Bash' })])

    m.session.cwdError = 'the session has no working folder'
    expect(await bash($)).toEqual(RAN)
    expect(m.debug.filter(line => line.includes('guard failed open on Bash'))).toHaveLength(1)
    // The helper still ran, and was told of the folder the session started in.
    expect(m.sys.execs.filter(one => one.argv[0] === 'hook-check').map(one => one.opts.cwd)).toEqual([HOOK_HOME])
    expect(stdin(m).map(line => (JSON.parse(line ?? '{}') as { cwd: string }).cwd)).toEqual([CODE])
  })

  for (const whom of ['manager', 'all'] as const) {
    session(`manager: with a guard hook for \`${whom}\` on that tool, a call whose guard breaks is refused; a tool he has no guard on still goes through`, async ($, on) => {
      const m = await seated($, on, 'manager', [hook({ id: 1, for: whom, tool: 'Bash' })])

      expect(await bash($)).toEqual(RAN)
      m.session.cwdError = 'the session has no working folder'
      expect(await bash($)).toEqual({ deny: CLOSED })
      expect(await $.tool.call({ tool: 'PowerShell', command: 'dir' })).toEqual({ deny: CLOSED })
      expect(await read($, `${CODE}/notes.md`)).toEqual(RAN)
      expect(m.calls.map(call => call.tool)).toEqual(['Bash', 'Read'])
    })
  }

  session('manager: a guard hook for a member only leaves the manager’s terminal as it was: its broken guard lets the call through', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1, for: ['orders'], tool: 'Bash' })])

    m.session.cwdError = 'the session has no working folder'
    expect(await bash($)).toEqual(RAN)
    expect(started(m)).toEqual([])
  })

  session('manager: the very first call of a session is judged by the list as it is on disk, also when its own guard breaks', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1, tool: 'Bash' })])

    m.session.cwdError = 'the session has no working folder'
    expect(await bash($)).toEqual({ deny: CLOSED })
    expect(m.calls).toEqual([])
  })

  for (const kind of ['run', 'window'] as const) {
    session(`${kind}: when the copy of the harness cannot be read, a member’s tool calls are refused, as they are when its team file cannot be read; Crew’s own tools still answer; a copy that can be read again lets it work`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, for: ['payments'] })])

      expect(await bash($)).toEqual(RAN)
      await m.clock.advance(1000)
      m.sys.clock.now = m.clock.now()
      m.sys.files.set(COPY, JSON.stringify({ ...emptyHarness(), hooks: [{ id: 1, kind: 'guard' }] }))
      expect(await bash($)).toEqual({ deny: HOOKS_CLOSED })
      expect(await read($, OWN_FILE[kind])).toEqual({ deny: HOOKS_CLOSED })
      expect((await $.tool.call({ tool: 'mcp__crew__card' })).deny).toBeUndefined()
      expect(m.calls).toHaveLength(1)
      expect(started(m)).toEqual([])

      await saveHarness(m.sys, OFFICE, copy([]))
      expect(await bash($)).toEqual(RAN)
    })
  }

  session('manager: when the copy cannot be read the last list that was read stays in force', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1 })], { '1': { code: 2, stderr: 'no' } })

    expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")
    // Another program wrote over the copy; his own file has not changed, so the office does not write it anew.
    await m.clock.advance(1000)
    m.sys.clock.now = m.clock.now()
    m.sys.files.set(COPY, '{"v":1,"nextInstruction":1,"instructions":[],"hooks":"gone"}')
    expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")
    expect(await read($, `${CODE}/notes.md`)).toEqual(RAN)
  })

  session('run: a hook’s command that cannot be handed to the machine at all refuses a guarded tool and lets a helped one go on', async ($, on) => {
    const m = await seated($, on, 'run', [hook({ id: 1 }), hook({ id: 2, kind: 'help', tool: 'Read' })])

    m.answers = () => {
      throw new Error('the machine cannot be asked')
    }
    // As the machine in memory answers a handler that throws: the command could not start.
    expect(await bash($)).toEqual({ deny: "The boss's hook 1 failed (could not start), so this is refused." })
    expect(await read($, `${CODE}/orders/go.mod`)).toEqual(RAN)
    expect(hookLines(m.sys.files.get(LOG)).map(one => one.line)).toEqual(['orders: hook 1 failed: could not start', 'orders: hook 2 failed: could not start'])
  })
})

describe('the manager’s tool `command` and the boss’s hooks (G8)', () => {
  session('his guard on `*` judges a `command` call before it runs: refused, nothing runs and nothing is asked', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1, tool: '*' })], { '1': { code: 2, stderr: 'not today' } })

    expect(await named($, 'mcp__crew__command', { command: 'pause orders' })).toEqual({ deny: "Refused by the boss's hook 1: not today" })
    expect(started(m)).toHaveLength(1)
    expect(m.dialogs).toEqual([])
  })

  session('a guard that names `mcp__crew__command` holds for it; one on `Bash` does not, and the call reaches the tool', async ($, on) => {
    const named1 = await seated($, on, 'manager', [hook({ id: 1, tool: 'mcp__crew__command' }), hook({ id: 2, tool: 'Bash' })], { '1': { code: 2, stderr: 'ask me first' }, '2': { code: 2, stderr: 'no shell' } })

    expect(await named($, 'mcp__crew__command', { command: 'status' })).toEqual({ deny: "Refused by the boss's hook 1: ask me first" })
    expect(started(named1)).toHaveLength(1)
  })

  session('with a guard on `Bash` only, a `command` call passes his hooks and the tool answers it (here: no turn is running)', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 2, tool: 'Bash' })], { '2': { code: 2, stderr: 'no shell' } })

    expect(await named($, 'mcp__crew__command', { command: 'status' })).toEqual({ result: "NOT RUN: no turn of the boss's is running." })
    expect(started(m)).toEqual([])
  })
})

describe('ways past a guard that are closed, in every kind of session (G8)', () => {
  for (const kind of KINDS) {
    const seat = SEAT[kind]

    session(`${kind}: a tool that is only named like one of Crew’s own (another server called \`crew\`) is held by a guard on \`*\`, and so is the manager’s \`command\`; Crew’s own five still go on`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, tool: '*' })], { '1': { code: 2, stderr: 'no' } }, withServer())

      for (const tool of ['mcp__crew__shell', 'mcp__crew__send_all', 'mcp__crew__', 'mcp__Crew__send', 'mcp__crew__command']) expect([tool, await named($, tool, { command: 'ls' })]).toEqual([tool, { deny: "Refused by the boss's hook 1: no" }])

      expect(m.calls).toEqual([])
      expect(started(m)).toHaveLength(5)
      for (const tool of ['mcp__crew__send', 'mcp__crew__card', 'mcp__crew__work', 'mcp__crew__status', 'mcp__crew__spend']) expect([tool, (await named($, tool)).deny]).toEqual([tool, undefined])
      expect(started(m)).toHaveLength(5)
    })

    session(`${kind}: with no hook such a tool reaches the engine as it always did, and nothing is started`, async ($, on) => {
      const m = await seated($, on, kind, undefined, {}, withServer())

      expect(await named($, 'mcp__crew__shell', { command: 'ls' })).toEqual(RAN)
      expect(m.calls.map(call => call.tool)).toEqual(['mcp__crew__shell'])
      expect(started(m)).toEqual([])
    })

    session(`${kind}: a guard on \`Bash\` holds for the PowerShell tool, and its command is told the tool’s real name`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, match: 'commit' })], { '1': { code: 2, stderr: 'no' } })

      expect(await $.tool.call({ tool: 'PowerShell', command: 'git Commit -m x' })).toEqual({ deny: "Refused by the boss's hook 1: no" })
      expect(m.calls).toEqual([])
      expect(stdin(m)).toEqual([`{"hook_event_name":"PreToolUse","tool_name":"PowerShell","tool_input":{"command":"git Commit -m x"},"cwd":"${CWD[kind]}","seat":"${seat}"}\n`])
    })

    session(`${kind}: a guard is shown the call whole: a command behind 8,000 characters of padding is read by it, on one line, and nothing of the call is on its command line`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1 })])
      const padded = `: ${'a'.repeat(9000)}\n"; echo done 😀`

      m.answers = (argv, opts) => (argv[0] === 'hook-check' ? { code: (opts.stdin ?? '').includes('echo done') ? 2 : 0, stdout: '', stderr: 'seen' } : undefined)
      expect(await bash($, padded)).toEqual({ deny: "Refused by the boss's hook 1: seen" })
      expect(started(m)).toEqual([['hook-check', '1']])

      const line = stdin(m)[0] ?? ''

      expect(line.endsWith('}\n')).toBe(true)
      expect(line.slice(0, -1)).not.toMatch(/[\n\r]/)
      expect((JSON.parse(line) as { tool_input: { command: string } }).tool_input.command).toBe(padded)
    })

    session(`${kind}: a helper that fails before a guard does not end it: the guard still refuses; and when the first guard lets the call go on the second still refuses`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, kind: 'help' }), hook({ id: 2 }), hook({ id: 3 }), hook({ id: 4 })], { '1': { code: 9 }, '3': { code: 2, stderr: 'the second guard says no' } })

      expect(await bash($)).toEqual({ deny: "Refused by the boss's hook 3: the second guard says no" })
      expect(m.calls).toEqual([])
      // In the order of their ids, and nothing after the refusal.
      expect(started(m)).toEqual([
        ['hook-check', '1'],
        ['hook-check', '2'],
        ['hook-check', '3'],
      ])
    })

    session(`${kind}: two tool calls at the same moment are each judged by their own command’s end`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1 })])

      m.answers = (argv, opts) => (argv[0] === 'hook-check' ? { code: (opts.stdin ?? '').includes('make deploy') ? 2 : 0, stdout: '', stderr: 'no deploy' } : undefined)
      expect(await Promise.all([bash($, 'make deploy'), bash($, 'ls'), bash($, 'make deploy now', 'agent-7'), bash($, 'pwd')])).toEqual([{ deny: "Refused by the boss's hook 1: no deploy" }, RAN, { deny: "Refused by the boss's hook 1: no deploy" }, RAN])
      expect(m.calls.map(call => call.command)).toEqual(['ls', 'pwd'])
    })

    session(`${kind}: a call that is refused beneath (a permission, a hook the repository carries) did not run: nothing is started after it, and the refusal is passed on as it is`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, kind: 'help' }), hook({ id: 2, kind: 'help', when: 'after' })], { '1': { code: 2, stderr: 'a note' }, '2': { code: 2, stderr: 'after' } })

      m.beneath = () => ({ deny: 'The user declined.' })
      expect(await bash($)).toEqual({ deny: 'The user declined.' })
      expect(started(m)).toEqual([['hook-check', '1']])
    })

    session(`${kind}: a tool that ran and reported an error is passed on as it is, and a helper after it is told \`"tool_error":true\``, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 2, kind: 'help', when: 'after' })])

      m.beneath = () => ({ result: 'exit 1', isError: true })
      expect(await bash($)).toEqual({ result: 'exit 1', isError: true })
      expect(stdin(m)).toEqual([`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"ls -la"},"cwd":"${CWD[kind]}","tool_error":true,"seat":"${seat}"}\n`])
    })
  }

  session('manager: his file became invalid: the last valid hooks stay in force, and the guard still refuses', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1 })], { '1': { code: 2, stderr: 'no' } })
    const copy = m.sys.files.get(COPY)

    expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")

    for (const text of ['{ "v": 1, "hooks": [ { "id": 1, "for": "all", "kind": "gard"', JSON.stringify({ v: 1, hooks: [{ ...hook({ id: 1 }), kind: 'gard' }] }), JSON.stringify({ v: 1, hoks: [] }), JSON.stringify({ v: 1, hooks: [{ ...hook({ id: 1 }), timeout: 5 }] })]) {
      await m.clock.advance(1000)
      m.sys.clock.now = m.clock.now()
      await m.sys.write(FILE, text)

      for (let passed = 0; passed < 30; passed++) {
        await m.clock.advance(1000)
        await m.clock.settle()
      }

      expect(m.sys.files.get(COPY)).toBe(copy ?? '')
      expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")
    }

    expect(m.lines.filter(line => line.startsWith('harness.json: '))).toHaveLength(4)
  })

  session('manager: his file is gone: the hooks go after the same ten seconds as the instructions, not earlier and not never', async ($, on) => {
    const m = await seated($, on, 'manager', [hook({ id: 1 })], { '1': { code: 2, stderr: 'no' } })

    expect((await bash($)).deny).toBe("Refused by the boss's hook 1: no")
    m.sys.files.delete(FILE)
    await m.clock.settle()

    // The office looks every few seconds: within the ten seconds the guard holds at every look.
    for (let passed = 0; passed < 8; passed++) {
      await m.clock.advance(1000)
      m.sys.clock.now = m.clock.now()
      await m.clock.settle()
      expect([passed, (await bash($)).deny]).toEqual([passed, "Refused by the boss's hook 1: no"])
    }

    for (let passed = 0; passed < 60; passed++) {
      await m.clock.advance(1000)
      m.sys.clock.now = m.clock.now()
      await m.clock.settle()
    }

    expect(await bash($)).toEqual(RAN)
    // The copy stays a file, emptied, with the counter: an id that was given is not given again.
    expect(JSON.parse(m.sys.files.get(COPY) ?? '{}')).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 2 })
  })

  for (const kind of ['run', 'window'] as const) {
    session(`${kind}: a copy an older version wrote, with a \`hooks\` value nobody checked, is trusted by no member: every call is refused, none is started, and Crew’s own tools go on`, async ($, on) => {
      const m = await seated($, on, kind, undefined)

      // As step S2 wrote it: his `hooks` carried as his file held them, here with a key the check does not know.
      m.sys.files.set(COPY, JSON.stringify({ v: 1, nextInstruction: 1, instructions: [], hooks: [{ for: 'all', kind: 'help', when: 'before', tool: 'Bash', run: ['hook-check', '1'], shell: true }] }))
      expect(await bash($)).toEqual({ deny: HOOKS_CLOSED })
      expect(await read($, OWN_FILE[kind])).toEqual({ deny: HOOKS_CLOSED })
      expect((await $.tool.call({ tool: 'mcp__crew__send', kind: 'report', text: 'done', status: 'done' })).deny).toBeUndefined()
      expect(started(m)).toEqual([])
      expect(m.calls).toEqual([])
    })

    session(`${kind}: a copy that held hooks and is gone is not "no hooks": a member is refused, and is let through when a copy is there again`, async ($, on) => {
      const m = await seated($, on, kind, [hook({ id: 1, match: 'commit' })])

      expect(await bash($)).toEqual(RAN)
      await m.clock.advance(1000)
      m.sys.clock.now = m.clock.now()
      m.sys.files.delete(COPY)
      expect(await bash($, 'git commit')).toEqual({ deny: HOOKS_CLOSED })
      expect(await bash($)).toEqual({ deny: HOOKS_CLOSED })
      await saveHarness(m.sys, OFFICE, copy([]))
      expect(await bash($)).toEqual(RAN)
    })
  }
})

