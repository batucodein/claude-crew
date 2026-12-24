import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { register } from '../hooks/register'
import { addMember, changeRights, newCrew } from '../src/core/config'
import { emptyHarness } from '../src/core/harness'
import type { Hook } from '../src/core/harness'
import { SHUT } from '../src/core/kit'
import type { KitFile } from '../src/core/kit'
import { itemOf } from '../src/core/permissions'
import { refusedLines } from '../src/core/refused'
import type { CrewFile } from '../src/core/types'
import { officePaths, saveCrew, saveHarness } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'
import { HOME, NOON, machine, rest } from './helpers/kit'
import type { Machine } from './helpers/kit'

// What a member's session holds back, and the guard at Claude Code's own check (hooks/register.tsx; PROTOCOL 19). The
// pure rules are tests/member-kit.test.ts. The two events the engine raises while a session loads have no call in the
// test engine: the first part runs the mod's own `register` and raises them by hand, the way the engine was seen to.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const PATHS = officePaths(OFFICE)
const KIT = PATHS.kit('orders')
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const CLOSED = 'The crew guard could not check this call; nothing was run.'
const HELD = (server: string) => ({ value: { isConnected: false, reason: 'policy', message: `MCP server ${server} is not assigned to this member` } })
const kitText = (over: Partial<KitFile> = {}): string => JSON.stringify({ ...SHUT, ...over })

describe('while a session loads, before anybody knows whose it is', () => {
  type Raised = { origin?: { plugin: string; tier: string }; core?: (e: never) => unknown }

  /** One load of the mod: `raise` runs its hook for an event the way the engine does, and its `.catch` when the hook fails. */
  function loaded(env: Record<string, string>, files: Record<string, string> = {}): { raise: (event: string, e: object, how?: Raised) => Promise<unknown>; reads: string[]; env: Map<string, string> } {
    const sys = fakeSys({ home: HOME, files })
    const vars = new Map(Object.entries({ HOME, ...env }))
    const reads: string[] = []
    const hooks = new Map<string, { run: (...args: unknown[]) => unknown; failed?: (...args: unknown[]) => unknown }>()
    const $ = {
      plugin: { root: '/opt/crew', name: 'crew' },
      env: { get: async (name: string) => vars.get(name) },
      fs: {
        read: async (path: string) => {
          reads.push(path)

          const text = await sys.read(path)

          if (text === undefined) throw new Error(`ENOENT: no such file or directory, open '${path}'`)

          return text
        },
      },
    }

    void register(((event: string, ...more: unknown[]) => {
      const hook: { run: (...args: unknown[]) => unknown; failed?: (...args: unknown[]) => unknown } = { run: more[more.length - 1] as () => unknown }

      hooks.set(event, hook)

      return { catch: (failed: () => unknown) => void (hook.failed = failed) }
    }) as unknown as On, {} as never)

    return {
      reads,
      env: vars,
      raise: async (event, e, how = {}) => {
        const hook = hooks.get(event)
        const next = Object.assign(
          async (given: never) => {
            next.called = true

            return how.core === undefined ? { passed: given } : how.core(given)
          },
          { called: false, origin: how.origin ?? { plugin: 'engine', tier: 'core' } },
        )

        try {
          return await hook?.run($, e, next)
        } catch {
          return hook?.failed?.($, e, next)
        }
      },
    }
  }

  const server = (name: string) => ({ server: name, provider: { plugin: `mcp:${name}`, tier: 'user' } })
  const plugin = (id: string, skills: string[] = []) => ({ name: id.split('@')[0], tier: 'user', root: `/plugins/${id}`, provenance: id, unread: [], provides: { hooks: [{ event: 'SessionStart' }], mcpServers: [{ name: 'pages' }], skills } })
  const RUN = { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CREW_KIT: KIT }

  test('a session of the boss’s own holds nothing back and reads no file', async () => {
    const one = loaded({})

    expect(await one.raise('mcp.connect', server('github'))).toEqual({ passed: server('github') })
    expect(await one.raise('plugin.register', plugin('manual@market'))).toEqual({ passed: plugin('manual@market') })
    expect(await one.raise('prompt.attachment', { type: 'skill_listing', text: '- ux: x' })).toEqual({ passed: { type: 'skill_listing', text: '- ux: x' } })
    expect(one.reads).toEqual([])
  })

  test('a run: the assigned server starts, the others do not; the kit is read once', async () => {
    const one = loaded(RUN, { [KIT]: kitText({ servers: ['github'] }) })

    expect(await Promise.all(['github', 'linear', 'crew'].map(name => one.raise('mcp.connect', server(name))))).toEqual([{ passed: server('github') }, HELD('linear'), HELD('crew')])
    expect(one.reads).toEqual([KIT])
  })

  test('Crew’s own tools come through a server of its name, which starts in a run and in a window, and also where no kit could be read', async () => {
    const own = { server: 'crew', provider: { plugin: 'crew@inline', tier: 'user' } }

    for (const env of [RUN, { CREW_KIT: KIT }, { CREW_KIT: '/gone.json' }] as Record<string, string>[]) expect(await loaded(env, { [KIT]: kitText() }).raise('mcp.connect', own)).toEqual({ passed: own })
  })

  test('a member’s own window names no seat, only the kit, and is held the same way', async () => {
    const one = loaded({ CREW_KIT: KIT }, { [KIT]: kitText() })

    expect(await one.raise('mcp.connect', server('github'))).toEqual(HELD('github'))
    expect(await one.raise('plugin.register', plugin('manual@market'))).toEqual({ refuse: 'plugin manual@market is not assigned to this member' })
  })

  test('no kit, an empty one, and one that is not there: everything is held back', async () => {
    for (const env of [{ CREW_SEAT: 'orders' }, { CREW_SEAT: 'orders', CREW_KIT: '' }, { CREW_SEAT: 'orders', CREW_KIT: '/gone.json' }] as Record<string, string>[]) {
      const one = loaded(env)

      expect(await one.raise('mcp.connect', server('github'))).toEqual(HELD('github'))
      expect(await one.raise('plugin.register', plugin('manual@market'))).toHaveProperty('refuse')
      expect(await one.raise('prompt.attachment', { type: 'skill_listing', text: '- ux: x' })).toEqual({ text: null })
    }
  })

  test('a plugin for one skill of it is handed on with that skill alone', async () => {
    const one = loaded(RUN, { [KIT]: kitText({ skills: ['manual:wording'], plugins: ['whole@market'], loads: ['manual@market', 'whole@market'] }) })
    const given = plugin('manual@market', ['manual:wording', 'manual:audit'])

    expect(await one.raise('plugin.register', given)).toEqual({ passed: { ...given, provides: { hooks: [], mcpServers: [], skills: ['manual:wording'] } } })
    expect(await one.raise('plugin.register', plugin('whole@market'))).toEqual({ passed: plugin('whole@market') })
  })

  test('a hook that breaks holds back in a member’s session, and lets go in the boss’s own', async () => {
    const broken = { server: 'x', provider: undefined }
    const refusing = { core: () => Promise.reject(new Error('the list may not be changed')) }
    const own = loaded({})
    const run = loaded(RUN, { [KIT]: kitText({ skills: ['manual:wording'], servers: ['x'], loads: ['manual@market'] }) })

    expect(await run.raise('mcp.connect', broken)).toEqual({ value: { isConnected: false, reason: 'policy', message: CLOSED } })
    expect(await own.raise('mcp.connect', broken)).toEqual({ passed: broken })
    expect(await run.raise('plugin.register', { ...plugin('manual@market'), provides: undefined })).toEqual({ refuse: CLOSED })
    // The engine did not take the shorter list: the plugin does not load whole instead.
    expect(await run.raise('plugin.register', plugin('manual@market', ['manual:wording']), refusing)).toEqual({ refuse: CLOSED })
    expect(await run.raise('prompt.attachment', { type: 'skill_listing', text: undefined })).toEqual({ text: null })
  })

  test('the list of skills is cut to the assigned ones', async () => {
    const one = loaded(RUN, { [KIT]: kitText({ skills: ['ux'] }) })

    expect(await one.raise('prompt.attachment', { type: 'skill_listing', text: 'Skills:\n\n- ux: x\n- other: y' })).toEqual({ passed: { type: 'skill_listing', text: 'Skills:\n\n- ux: x' } })
    expect(await one.raise('prompt.attachment', { type: 'skill_listing', text: 'Skills:\n\n- other: y' })).toEqual({ text: null })
  })
})

// ---------------------------------------------------------------------------------------------------------------

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await rest()
    }
  })
}

function shop(allow: string[] = []): CrewFile {
  let made = newCrew('shop', SID, NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', '22222222-2222-4222-8222-222222222222'],
  ] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  if (allow.length > 0) {
    const given = changeRights(made, 'allow', [{ who: ['orders'], items: allow.flatMap(word => itemOf(word) ?? []), everything: false }])

    if ('error' in given) throw new Error(given.error)

    made = given.crew
  }

  return { ...made, members: made.members.map(member => ({ ...member, started: true })) }
}

type Verdict = { decision: 'allow' | 'ask' | 'deny'; reason?: string; rule?: string; hook?: string; setting?: string }

type Kind = 'manager' | 'run' | 'window' | 'nobody'

/** One session of a kind, started; `verdict` is what Claude Code itself says to every call, `asked` which calls it was asked about. */
async function seated($: Engine, on: On, kind: Kind, hooks: Hook[] = [], allow: string[] = []): Promise<Machine & { verdict: Verdict; checks: unknown[]; ends: { result: string; isError?: true } }> {
  const files = { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/payments/go.mod`]: 'module payments\n', [KIT]: kitText() }
  const m = Object.assign(
    machine(on, {
      files,
      ...(kind === 'run' || kind === 'window' ? { sessionId: SID_ORDERS, cwd: `${CODE}/orders` } : {}),
      ...(kind === 'run' ? { env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CREW_KIT: KIT } } : {}),
      ...(kind === 'window' ? { env: { CREW_KIT: KIT }, store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } } : {}),
      ...(kind === 'manager' ? { store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } } } : {}),
    }),
    { verdict: { decision: 'ask' } as Verdict, checks: [] as unknown[], ends: { result: 'ran' } as { result: string; isError?: true } },
  )

  on('tool.check', (_, e) => {
    m.checks.push(e.input)

    return m.verdict
  })
  on('tool.run', () => m.ends as never)
  m.answers = argv => ((argv[0] ?? '').startsWith('hook-') ? { code: 0, stdout: '', stderr: '' } : undefined)
  await saveCrew(m.sys, OFFICE, shop(allow))
  if (hooks.length > 0) await saveHarness(m.sys, OFFICE, { ...emptyHarness(), nextHook: 9, hooks })
  await $.session.start({ cwd: m.session.cwd, surface: kind === 'run' ? null : 'terminal', isInteractive: kind !== 'run' })
  await m.clock.settle()

  return m
}

const PUSH = { command: 'git push --force' }
const SHELL_TOOLS = ['Bash', 'PowerShell', 'Monitor']

describe('the guard at Claude Code’s own check: a line inside a skill raises nothing else', () => {
  for (const kind of ['run', 'window'] as const) {
    session(`${kind}: a refused line is refused there with the guard’s own words, for each shell tool; Claude Code is not asked`, async ($, on) => {
      const m = await seated($, on, kind)
      const said = (await $.tool.call({ tool: 'Bash', ...PUSH })).deny

      expect(said).toBeDefined()
      m.verdict = { decision: 'allow' }
      for (const tool of ['Bash', 'PowerShell']) expect([tool, await $.tool.check({ tool, input: PUSH })]).toEqual([tool, { decision: 'deny', reason: said }])
      expect((await $.tool.check({ tool: 'Monitor', input: PUSH })).decision).toBe('deny')
      expect(m.checks).toEqual([])
    })

    session(`${kind}: what the guard lets pass is Claude Code’s to judge, and its answer stands as it is`, async ($, on) => {
      const m = await seated($, on, kind)

      for (const verdict of [{ decision: 'deny', reason: 'no', rule: 'Bash(ls*)' }, { decision: 'ask', reason: 'may I' }, { decision: 'allow' }] as Verdict[]) {
        m.verdict = verdict
        expect(await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).toEqual(verdict)
      }

      expect(m.checks).toHaveLength(3)
    })
  }

  for (const kind of ['run', 'window'] as const) {
    session(`${kind}: what the boss gave is let through where Claude Code would only ask; a no, and a question somebody set, stand`, async ($, on) => {
      const m = await seated($, on, kind, [], ['push'])
      const mine = { command: 'git push -u origin crew/orders/W-3' }

      expect(await $.tool.check({ tool: 'Bash', input: mine })).toEqual({ decision: 'allow' })
      // Claude Code was asked first.
      expect(m.checks).toEqual([mine])

      for (const verdict of [{ decision: 'deny', reason: 'no' }, { decision: 'ask', rule: 'Bash(git push:*)' }, { decision: 'ask', hook: 'the team’s own' }, { decision: 'ask', setting: 'ask' }] as Verdict[]) {
        m.verdict = verdict
        expect(await $.tool.check({ tool: 'Bash', input: mine })).toEqual(verdict)
      }

      // Not given, or not in a form that is known: the question stays one, and in a run that is a no.
      m.verdict = { decision: 'ask' }
      for (const command of ['make build', `${mine.command} && make build`]) expect([command, await $.tool.check({ tool: 'Bash', input: { command } })]).toEqual([command, { decision: 'ask' }])
    })
  }

  session('a check that breaks refuses a member’s shell line and leaves everything else to Claude Code', async ($, on) => {
    const m = await seated($, on, 'run')

    m.session.cwdError = 'gone'
    m.verdict = { decision: 'allow' }
    for (const tool of SHELL_TOOLS) expect([tool, await $.tool.check({ tool, input: { command: 'ls' } })]).toEqual([tool, { decision: 'deny', reason: CLOSED }])
    expect(await $.tool.check({ tool: 'Read', input: { file_path: 'go.mod' } })).toEqual({ decision: 'allow' })
  })

  session('a run that did not get its seat has no guard: no shell line runs in it', async ($, on) => {
    const m = await seated($, on, 'run')

    expect((await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).decision).toBe('ask')
    m.sys.files.delete(PATHS.crew)
    m.sys.files.delete(`${OFFICE}/crew.bak.json`)
    await m.clock.advance(60_000)
    m.sys.clock.now = m.clock.now()
    expect((await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).decision).toBe('deny')
  })

  for (const kind of ['manager', 'nobody'] as const) {
    session(`${kind}: nothing of this`, async ($, on) => {
      const m = await seated($, on, kind)

      for (const verdict of [{ decision: 'ask' }, { decision: 'allow' }] as Verdict[]) {
        m.verdict = verdict
        expect(await $.tool.check({ tool: 'Bash', input: PUSH })).toEqual(verdict)
      }

      expect(m.sys.files.has(PATHS.refused('orders'))).toBe(false)
    })
  }
})

describe('a tool of a server that calls itself `crew`', () => {
  const call = ($: Engine, tool: string) => $.tool.call({ tool, x: 1 } as never)

  session('is refused to a member and written down; Crew’s own tools go on', async ($, on) => {
    const m = await seated($, on, 'run')

    expect(await call($, 'mcp__crew__shell')).toEqual({ deny: 'The MCP server "crew" is not assigned to you. Go on without it, and say in your report that you need it.' })
    expect(refusedLines(m.sys.files.get(PATHS.refused('orders')))).toEqual([{ at: m.clock.now(), need: 'mcp:crew', what: '' }])
    expect((await call($, 'mcp__crew__card')).deny).toBeUndefined()
    expect(m.calls).toEqual([])
  })

  session('a refusal that cannot be written down is still a refusal, and the log says so', async ($, on) => {
    const m = await seated($, on, 'run')

    m.diskFull = true
    expect((await call($, 'mcp__crew__shell')).deny).toBeDefined()
    expect(m.debug.filter(line => line.includes('was not written down'))).toHaveLength(1)
  })
})

describe('the boss’s own guards at that check', () => {
  const BEFORE: Hook = { id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['hook-before'] }
  const asked = (m: Machine): number => m.ran.filter(argv => argv[0] === 'hook-before').length
  const says = (m: Machine, code: number): void => void (m.answers = argv => (argv[0] === 'hook-before' ? { code, stdout: '', stderr: 'not on a Friday' } : undefined))

  for (const kind of ['manager', 'run', 'window'] as const) {
    session(`${kind}: a line inside a skill is judged by them, as a call is; a yes leaves it to Claude Code`, async ($, on) => {
      const m = await seated($, on, kind, [BEFORE])

      says(m, 2)
      m.verdict = { decision: 'allow' }
      expect(await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).toEqual({ decision: 'deny', reason: expect.stringContaining('not on a Friday') })
      expect([asked(m), m.checks.length]).toEqual([1, 0])
      // A tool they put no guard on.
      expect(await $.tool.check({ tool: 'Read', input: { file_path: 'go.mod' } })).toEqual({ decision: 'allow' })

      says(m, 0)
      expect(await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).toEqual({ decision: 'allow' })
      expect(asked(m)).toBe(2)
    })
  }

  session('a call they judged already is not put to them again, unless something beneath changed its line', async ($, on) => {
    const m = await seated($, on, 'run', [BEFORE])

    says(m, 0)
    m.verdict = { decision: 'allow' }
    await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 't1' })
    expect([asked(m), m.checks.length]).toEqual([1, 1])
    // The call is over: a check that comes with its id is another one.
    await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, tool_use_id: 't1' })
    expect(asked(m)).toBe(2)
    // Nor does one without a line count as judged only because nothing was.
    await $.tool.check({ tool: 'Bash', input: {}, tool_use_id: 't2' })
    expect(asked(m)).toBe(3)
  })

  session('a check that breaks lets no line pass that the boss has a guard on', async ($, on) => {
    const m = await seated($, on, 'manager', [BEFORE])

    m.verdict = { decision: 'allow' }
    m.session.cwdError = 'gone'
    expect(await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })).toEqual({ decision: 'deny', reason: CLOSED })
    // `Bash` stands for the other shell too; for the one they put no guard on Claude Code judges.
    expect((await $.tool.check({ tool: 'PowerShell', input: { command: 'ls' } })).decision).toBe('deny')
    expect(await $.tool.check({ tool: 'Monitor', input: { command: 'ls' } })).toEqual({ decision: 'allow' })
  })
})

describe('the boss’s hooks after a call that never ran', () => {
  const AFTER: Hook = { id: 1, for: 'all', kind: 'help', when: 'after', tool: 'Bash', run: ['hook-after'] }
  const FAILED = { result: 'Error: no', isError: true as const }
  const bash = ($: Engine, id: string) => $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: id })
  const after = (m: Machine): number => m.ran.filter(argv => argv[0] === 'hook-after').length

  session('a call that Claude Code refused starts none, though it answers it like a tool that failed; a tool that ran and failed does', async ($, on) => {
    const m = await seated($, on, 'run', [AFTER])

    // Refused before any call ran: this session heard the verdict itself.
    m.verdict = { decision: 'deny', reason: 'no' }
    expect((await bash($, 't1')).isError).toBe(true)
    expect(after(m)).toBe(0)

    m.verdict = { decision: 'allow' }
    m.ends = FAILED
    expect(await bash($, 't2')).toMatchObject(FAILED)
    expect(after(m)).toBe(1)

    // A question nobody answered: only that the call never ran tells of it.
    m.verdict = { decision: 'ask' }
    expect((await bash($, 't3')).isError).toBe(true)
    expect(after(m)).toBe(1)
  })
})
