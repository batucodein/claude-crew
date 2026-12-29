import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import { NOT_LOADED, trialName } from '../src/core/suite'
import { basename, dirname, isAbs, join } from '../src/core/paths'
import type { CrewFile, ExecEnd, HostFile, Member } from '../src/core/types'
import { checksOf, dropTrial } from '../src/io/checks'
import type { CheckInput, Checks, Version } from '../src/io/checks'
import { loadCrew, loadHost, newHost, saveCrew, saveHost } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys, SpawnRequest } from './helpers/fakesys'

// The checks on a machine in memory. `claude` is a script here: what its two commands and a headless start print is
// written as the real program printed it (tests/suite.test.ts holds the recorded outputs). Nothing here says that the
// real program behaves like this.

const BASE: Version = { commit: `ba5e${'0'.repeat(36)}`, tree: 'tree-base' }
const NEXT: Version = { commit: `4e47${'1'.repeat(36)}`, tree: 'tree-next' }
const B = BASE.commit.slice(0, 12)
const N = NEXT.commit.slice(0, 12)
const VERSION = '2.1.355 (Claude Code)'

type Result = { pass?: string[]; fail?: string[]; late?: string[]; until?: Promise<void> }
type StartSays = { code?: number; tools?: string[]; said?: string[]; errors?: string; hang?: boolean; after?: (office: string) => Promise<void>; idle?: boolean; result?: string }

/** What `claude plugin test` prints for these tests, all of one file. */
function printed({ pass = [], fail = [], late = [] }: Result): string {
  const lines = [...pass.map(name => `(pass) ${name} [1.00ms]`), ...fail.map(name => `(fail) ${name} [1.00ms]\n  AssertionError: ${name} is wrong`), ...late.map(name => `(fail) ${name} [5001.00ms]\n  Error: timed out after 5000 ms`)]
  const failed = fail.length + late.length

  return `Testing the mod in /x\n\ntests/a.test.ts:\n${lines.join('\n')}\n\n ${pass.length} pass\n ${failed} fail\nRan ${pass.length + failed} tests across 1 file. [1.00s]\n`
}

type World = {
  sys: FakeSys
  home: string
  checks: Checks
  input: CheckInput
  progress: string[]
  /** What was started, in order: `validate ba5e…`, `test …`, `open …`, `status …`, each with the version it ran on. */
  started: () => string[]
  requests: SpawnRequest[]
  /** What validate complains about, by version; nothing: it passes. */
  invalid: Record<string, string>
  /** The runs of the suite, by version, one after the other; the last one stays. `hang`: it never ends. */
  suites: Record<string, (Result | 'hang' | 'cut')[]>
  /** When the suite that never ends began. */
  hung: { at: number }
  /** What a start does, by the number of the start (1 to 4). */
  starts: Record<number, StartSays>
  /** What the launcher does that a version wrote, given the trial office; undefined: it starts nothing. Default: a good one. */
  launchers: Record<string, ((office: string, id: string) => string | undefined) | 'none' | 'hang'>
  /** The trial's books as each start found them. */
  found: { crew: CrewFile; host: HostFile }[]
}

function crewOf(office: string): CrewFile {
  const crew = newCrew('shop', '11111111-1111-4111-8111-111111111111', 1)
  const member = (name: string, tag: string, n: number, more: Partial<Member>): Member => ({ name, kind: 'custom', root: join(office, 'members', name), sessionId: `${String(n).repeat(8)}-1111-4111-8111-111111111111`, tag, hiredAt: 1, started: true, paused: false, job: name, settings: {}, ...more })

  return { ...crew, members: [member('orders', 'or', 2, { kind: 'service', root: '/code/orders' }), member('crew-dev', 'cd', 3, {})] }
}

function world(user = '/home/x'): World {
  const sys = fakeSys({ home: user })
  const home = join(user, '.crew')
  const requests: SpawnRequest[] = []
  const names: string[] = []
  const progress: string[] = []
  const host = newHost()
  const w: Omit<World, 'checks'> = {
    sys,
    home,
    requests,
    progress,
    started: () => names,
    invalid: {},
    suites: { [B]: [{ pass: ['one', 'two'] }], [N]: [{ pass: ['one', 'two', 'three'] }] },
    hung: { at: 0 },
    starts: {},
    launchers: {},
    found: [],
    input: {
      home,
      fill: async (commit, folder) => {
        await sys.write(join(folder, 'hooks', 'register.tsx'), commit)

        return undefined
      },
      base: BASE,
      next: NEXT,
      books: { crew: crewOf('/office'), host: JSON.stringify({ ...host, ledger: { ...host.ledger, at: 5, seq: { office: 50 } }, inflight: { orders: ['m1'] } }), ledger: JSON.stringify(host.ledger) },
      dev: 'crew-dev',
      progress: line => progress.push(line),
    },
  }
  let started = 0
  const ran: Record<string, number> = {}

  sys.onExec(command)

  sys.onSpawn(async (req, child) => {
    requests.push(req)

    const [program = '', what, sub] = req.argv
    const file = [program, what, sub, req.argv[3]].find(word => word !== undefined && /open-shop\.\w+$/.test(word))

    if (file !== undefined) {
      const at = isAbs(file) ? dirname(file) : req.cwd
      const by = (await sys.read(join(at, basename(file)))) ?? 'none'
      const does = w.launchers[by] ?? good
      const wrote = typeof does === 'string' ? undefined : does(at, (await crewIn(sys, at)).manager.sessionId)

      names.push(`launcher ${by}`)
      if (does === 'hang') await child.stopped
      if (wrote !== undefined) await sys.write(join(dirname(at), 'stand-in', 'started.txt'), wrote)

      return { stdout: [], stderr: 'line 3: a word\n', code: 0 }
    }

    if (what === 'plugin') {
      const id = basename(req.cwd)

      names.push(`${sub} ${id}`)
      // The version is there, written out.
      if ((await sys.read(join(req.cwd, 'hooks', 'register.tsx')))?.slice(0, 12) !== id) return { stdout: ['nothing there\n'], code: 1 }

      if (sub === 'validate') {
        const wrong = w.invalid[id]

        return wrong === undefined ? { stdout: ['✔ Validation passed\n'], code: 0 } : { stdout: [`Validating hooks: ${req.cwd}/src/a.ts\n\n✘ Found 1 error:\n\n  ❯ ${wrong}\n\n✘ Validation failed\n`], code: 1 }
      }

      const all = w.suites[id] ?? []
      const at = ran[id] ?? 0
      const one = all[Math.min(at, all.length - 1)] ?? {}

      ran[id] = at + 1

      if (one === 'hang') {
        w.hung.at = sys.clock.now
        child.emit('Testing the mod in /x\n\ntests/a.test.ts:\n(pass) one [1.00ms]\n')
        await child.stopped

        return { stdout: [], code: null }
      }

      if (one !== 'cut') await one.until
      if (one === 'cut') return { stdout: ['Testing the mod in /x\n\ntests/a.test.ts:\n(pass) one [1.00ms]\n'], stderr: 'out of memory\n', code: 134 }

      return { stdout: [printed(one)], code: (one.fail ?? []).length + (one.late ?? []).length === 0 ? 0 : 1 }
    }

    const live = req.argv[req.argv.indexOf('--plugin-dir') + 1] ?? ''
    const id = /v\/([0-9a-f]{12})\//.exec((await sys.read(join(live, 'hooks', 'hooks.json'))) ?? '')?.[1] ?? ''
    const office = join(live, '..', '..')
    const own = join(req.env.HOME ?? '', '.crew', 'registry', 'office-shop-1.json')
    const says = w.starts[++started] ?? {}
    const open = sub === '/crew open ..'

    names.push(`${sub?.split(' ')[1]} ${id}`)
    w.found.push({ crew: await crewIn(sys, office), host: await hostIn(sys, office) })

    if (says.hang === true) {
      await child.stopped

      return { stdout: [], code: null }
    }

    // A sign of life that is still there: a second terminal.
    if (open && (await sys.read(own)) !== undefined) return { stdout: [`${JSON.stringify({ type: 'system', subtype: 'ui_status', plugin: 'crew', text: 'the office is running in another terminal' })}\n`], code: 0 }

    if (open && says.idle !== true) {
      const { crew, host: books } = w.found[w.found.length - 1] ?? { crew: crewOf(office), host: newHost() }

      sys.clock.now += 300
      await saveCrew(sys, office, { ...crew, manager: { ...crew.manager, sessionId: `session-${started}` } })
      await saveHost(sys, office, { ...books, seats: { ...books.seats, orders: { ...ZERO } } })
      await sys.write(own, '{}')
      if (w.launchers[id] !== 'none') await sys.write(join(office, /^[A-Z]:/.test(office) ? 'open-shop.cmd' : 'open-shop.sh'), id)
    }

    await says.after?.(office)

    if (says.errors !== undefined) await sys.write(req.argv[req.argv.indexOf('--debug-file') + 1] ?? '', says.errors)

    const tools = says.tools ?? (open ? ['send', 'card', 'change'] : ['send', 'card', 'release'])
    const rows = [...(says.said ?? ["shop: this is the manager's terminal"]).map(text => ({ type: 'system', subtype: 'ui_log', plugin: 'crew', text })), { type: 'system', subtype: 'init', tools: ['Bash', ...tools.map(name => `mcp__crew__${name}`)] }, ...(says.result === undefined ? [] : [{ type: 'result', subtype: 'success', result: says.result }])]

    return { stdout: rows.map(row => `${JSON.stringify(row)}\n`), code: says.code ?? 0 }
  })

  return { ...w, checks: checksOf(sys, ['/bin/claude']) }
}

/** The commands that are run to their end. */
function command(argv: string[]): ExecEnd {
  return { code: 0, stdout: argv[1] === '--version' ? `${VERSION}\n` : argv[0] === 'uname' ? 'Linux 6.1.0\n' : '', stderr: '' }
}

const good = (office: string, id: string): string => (/^[A-Z]:/.test(office) ? `"${office}\\manager"\r\n--resume ${id} --plugin-dir "..\\.crew\\live"\r\n` : `${office}/manager\n--resume\n${id}\n--plugin-dir\n${office}/.crew/live\n`)

const ZERO = { runs: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '' }

async function crewIn(sys: FakeSys, office: string): Promise<CrewFile> {
  const got = await loadCrew(sys, office)

  if (got.state !== 'ok') throw new Error(`no crew in ${office}`)

  return got.crew
}

async function hostIn(sys: FakeSys, office: string): Promise<HostFile> {
  const got = await loadHost(sys, office)

  return got.state === 'ok' ? got.host : newHost()
}

async function refusal(w: World): Promise<string> {
  const end = await w.checks.check(w.input)

  return 'refused' in end ? end.refused : `not refused: ${JSON.stringify(end)}`
}

const inTrial = (w: World): string[] => [...w.sys.files.keys()].filter(name => name.includes('/trial/') || name.includes('\\trial\\'))
const keptFiles = (w: World): string[] => [...w.sys.files.keys()].filter(name => name.includes('checked')).map(basename).sort()

describe('a change that passes', () => {
  test('every step in its order, on the version it is about, and nothing is left behind', async () => {
    const w = world()

    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.started()).toEqual([`validate ${N}`, `open ${B}`, `launcher ${B}`, `open ${N}`, `launcher ${N}`, `open ${B}`, `status ${N}`, `test ${N}`, `test ${B}`])
    expect(w.progress).toEqual(['validate', 'trial 1 of 4', 'trial 2 of 4', 'trial 3 of 4', 'trial 4 of 4', 'tests', 'tests of the version before'])
    expect(inTrial(w)).toEqual([])
    expect(keptFiles(w)).toEqual(['tree-base.json', 'tree-next.json'])
  })

  test('the starts have a home of their own, reach no model and carry no seat; the last one is a run of crew-dev', async () => {
    const w = world()

    await w.checks.check(w.input)

    const [first, , , last] = w.requests.filter(one => one.argv[1] === '-p')
    const root = first?.cwd.replace(/\/office\/manager$/, '') ?? ''

    expect(root.startsWith('/home/x/.crew/trial/')).toBe(true)
    expect(first?.argv.slice(0, 3)).toEqual(['/bin/claude', '-p', '/crew open ..'])
    expect(first?.env).toMatchObject({ HOME: `${root}/home`, USERPROFILE: `${root}/home`, CLAUDE_CONFIG_DIR: `${root}/cfg`, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', CLAUDE_CODE_MAX_RETRIES: '0', CLAUDE_CODE_USE_BEDROCK: '', CLAUDE_CODE_USE_VERTEX: '', HTTPS_PROXY: '', CREW_SEAT: '', CREW_OFFICE: '', CREW_RUN: '', CREW_CHANGE: '' })

    const id = w.found[3]?.crew.members.find(one => one.name === 'crew-dev')?.sessionId ?? 'none'

    expect(last?.cwd).toBe(`${root}/office/members/crew-dev`)
    expect(last?.env).toMatchObject({ HOME: `${root}/home`, CREW_SEAT: 'crew-dev', CREW_OFFICE: `${root}/office`, CREW_RUN: id })
    expect(last?.argv[(last?.argv.indexOf('--session-id') ?? -2) + 1]).toBe(id)
    expect(id).not.toBe('33333333-1111-4111-8111-111111111111')

    for (const one of w.requests.filter(({ argv }) => argv[1] === 'plugin')) expect(one.env).toEqual({ CLAUDE_CONFIG_DIR: `${root}/cfg`, CREW_SEAT: '', CREW_OFFICE: '', CREW_RUN: '', CREW_CHANGE: '', CREW_KIT: '' })
    expect(first?.argv[first.argv.indexOf('--plugin-dir') + 1]).toBe(`${root}/office/.crew/live`)
  })

  test('the trial runs on this office’s books, with nobody at work and the outbox numbers going on', async () => {
    const w = world()
    const counters: (string | undefined)[] = []

    w.starts[1] = { after: async office => void counters.push(await w.sys.read(join(office, '.crew', 'outbox', 'office', 'seq.json')), await w.sys.read(join(office, '.crew', 'sync.json'))) }
    await w.checks.check(w.input)

    expect(w.found[0]?.crew.members.map(one => [one.name, one.kind, one.paused])).toEqual([['orders', 'custom', true], ['crew-dev', 'custom', true]])
    expect(w.found[0]?.host.inflight).toEqual({})
    expect(w.found[0]?.host.ledger.seq).toEqual({ office: 50 })
    expect(counters[0]).toBe('{"n":50}\n')
    expect(JSON.parse(counters[1] ?? '{}')).toMatchObject({ fetch: false })
    // Each start goes on with what the one before it wrote.
    expect(w.found.map(one => one.crew.manager.sessionId).slice(1)).toEqual(['session-1', 'session-2', 'session-3'])
  })

  test('an office that never had books of its own is tried without them', async () => {
    const w = world()

    w.input.books = { crew: w.input.books.crew }
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
  })

  test('tests that are gone are counted', async () => {
    const w = world()

    w.suites[N] = [{ pass: ['two', 'three'] }]
    expect(await w.checks.check(w.input)).toEqual({ removed: 1, known: 0 })
  })
})

describe('what cannot be loaded', () => {
  test('a version that cannot be written out', async () => {
    const w = world()

    w.input.fill = async commit => (commit === NEXT.commit ? 'no such commit' : undefined)
    expect(await refusal(w)).toBe('The files of the changed Crew could not be written out: no such commit')

    w.input.fill = async () => Promise.reject(new Error('the disk is full'))
    expect(await refusal(w)).toBe('The checks could not be made: the disk is full')
    expect(inTrial(w)).toEqual([])
  })

  test('validate that had no time for its look at the types is run once more; when that is too short again it is said', async () => {
    const w = world()
    const spawn = w.sys.spawn
    let late = 1

    w.invalid[N] = 'modules../register.tsx: not type-checked: the check ran past its limit of 60 s'
    w.sys.spawn = req => {
      if (req.argv[2] === 'validate' && req.cwd.endsWith(N) && late-- === 0) delete w.invalid[N]

      return spawn(req)
    }
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.started().filter(one => one === `validate ${N}`)).toHaveLength(2)

    const other = world()

    other.invalid[N] = 'modules../register.tsx: not type-checked: the check ran past its limit of 60 s'
    expect(await refusal(other)).toContain('ran past its limit of 60 s')
    expect(other.started().filter(one => one === `validate ${N}`)).toHaveLength(2)
  })

  test('validate: refused with its complaint, before anything is started', async () => {
    const w = world()

    w.invalid[N] = 'line 3: no such name'
    expect(await refusal(w)).toBe('`claude plugin validate --strict` fails on the changed Crew. Mend this and call release again:\nsrc/a.ts\n  ❯ line 3: no such name')
    expect(w.started()).toEqual([`validate ${N}`, `validate ${B}`])
    expect(inTrial(w)).toEqual([])
  })

  test('validate fails on the version before too: passed over, and counted', async () => {
    const w = world()

    w.invalid = Object.assign(w.invalid, { [N]: 'a new rule', [B]: 'a new rule' })
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
  })

  test('validate has no look at the types since Crew has too many files: no fault of the change, passed over and counted', async () => {
    const w = world()

    w.invalid[N] = 'modules../register.tsx: not type-checked: crew: its TypeScript files come to more than 8388608 bytes'
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
    // Nothing is asked of the version before for that.
    expect(w.started().filter(one => one.startsWith('validate'))).toEqual([`validate ${N}`])
  })
})

describe('the trial', () => {
  test('who stands under which submanager is in the books each start finds; a crew without one gets no such file', async () => {
    const plain = world()

    await plain.checks.check(plain.input)
    expect(plain.found.map(one => one.crew.modules)).toEqual(plain.found.map(() => undefined))

    const w = world()
    const { crew } = w.input.books
    const billing: Member = { name: 'billing', kind: 'custom', root: '/office/members/billing', sessionId: '44444444-1111-4111-8111-111111111111', tag: 'bi', hiredAt: 1, started: true, paused: false, job: 'Leads the module billing', settings: {} }

    expect(await w.checks.check({ ...w.input, books: { ...w.input.books, crew: { ...crew, members: [...crew.members, billing], modules: { billing: ['orders'] } } } })).toEqual({ removed: 0, known: 0 })
    expect(w.found.length).toBeGreaterThan(1)
    for (const { crew: found } of w.found) expect(found.modules).toEqual({ billing: ['orders'] })
  })

  test('a computer on which the version before cannot do it: the other starts are not made', async () => {
    const w = world()

    w.starts[1] = { code: 1, tools: [], said: [] }
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
    expect(w.started().filter(one => one.startsWith('open') || one.startsWith('status'))).toEqual([`open ${B}`])
    expect(w.sys.logs.join('\n')).toContain('no trial on this computer: Crew did not start')
  })

  test('the changed Crew does not start: what the debug log says of it is in the answer', async () => {
    const w = world()

    w.starts[2] = { code: 1, tools: [], said: [], idle: true, errors: '2026 [ERROR] crew: session.start hook skipped: threw Error: no such field\n' }

    expect(await refusal(w)).toBe('The changed Crew does not work: in a trial start of the office, Crew did not start: none of its tools is there and it printed no line.\nWhat it said:\nsession.start hook skipped: threw Error: no such field')
    expect(w.started().some(one => one.startsWith('test'))).toBe(false)
  })

  test('the changed Crew does not start and only its command says why: that is in the answer', async () => {
    const w = world()

    w.starts[2] = { tools: [], said: [], idle: true, result: 'crew: failed: no such field' }

    expect(await refusal(w)).toBe('The changed Crew does not work: in a trial start of the office, Crew did not start: none of its tools is there.\nWhat it said:\ncrew: failed: no such field')
  })

  test('what an earlier start left in the debug log is not said of a later one', async () => {
    const w = world()

    w.starts[1] = { errors: '2026 [ERROR] crew: an old fault\n' }
    w.starts[2] = { code: 3 }

    const text = await refusal(w)

    expect(text).toContain('exit code 3')
    expect(text.includes('an old fault')).toBe(false)
  })

  test('each way in which a start of the office is not good', async () => {
    const cases: [StartSays, string][] = [
      [{ tools: ['send'] }, 'it has no tool `change`'],
      [{ tools: ['card'] }, 'it has no tool `send`, `change`'],
      [{ code: 3 }, 'it ended with exit code 3'],
      [{ said: ['crew: the office could not finish a look at its files: x is undefined'] }, 'it says: crew: the office could not finish a look at its files: x is undefined'],
      [{ idle: true }, 'it did not write host.json anew'],
      [{ after: async office => saveCrew(w.sys, office, { ...crewOf(office), members: [] }) }, 'crew.json, as the present Crew reads it, no longer holds orders, crew-dev'],
      [{ after: async office => saveHost(w.sys, office, newHost()) }, 'host.json, as the present Crew reads it, no longer holds the figures of orders'],
      [{ after: async office => void (await w.sys.write(join(office, '.crew', 'host.json'), '{"v":2}'), await w.sys.write(join(office, '.crew', 'host.bak.json'), '{"v":2}')) }, 'it left a host.json that the present Crew cannot read'],
      [{ after: async office => void (await w.sys.write(join(office, 'crew.json'), '{}'), await w.sys.write(join(office, 'crew.bak.json'), '{}')) }, 'it left a crew.json that the present Crew cannot read'],
      [{ hang: true }, 'it did not end within 60 seconds'],
    ]
    let w = world()

    for (const [says, what] of cases) {
      w = world()
      w.starts[2] = says
      expect(await refusal(w)).toContain(`The changed Crew does not work: in a trial start of the office, ${what}.`)
    }
  })

  test('the version before cannot read what the changed one wrote', async () => {
    const w = world()

    w.starts[3] = { said: ['/t/office/crew.json cannot be read'], idle: true }

    const text = await refusal(w)

    expect(text).toContain('The version before cannot read what the changed one wrote: started again on the same office, it says: /t/office/crew.json cannot be read.')
    expect(text).toContain("Keep the office's files readable for it")
  })

  test('the session of crew-dev has to have the tool `release`', async () => {
    const w = world()

    w.starts[4] = { tools: ['send', 'card'] }
    expect(await refusal(w)).toContain('The changed Crew does not work for crew-dev: in a trial start of its session, it has no tool `release`.')
  })

  test('a hook that throws refuses, when it does not throw in the version before', async () => {
    const threw = '2026 [ERROR] crew: session.start hook skipped: threw Error: no such field\n'
    const w = world()

    w.starts[2] = { errors: threw }
    expect(await refusal(w)).toContain('The changed Crew does not work: in a trial start of the office, its hook on session.start threw.')

    const run = world()

    run.starts[4] = { errors: threw }
    expect(await refusal(run)).toContain('The changed Crew does not work for crew-dev: in a trial start of its session, its hook on session.start threw.')
    // Asked of the version before as well, and only then.
    expect(run.started().slice(-1)).toEqual([`status ${B}`])

    const both = world()

    for (const n of [1, 2, 3, 4, 5]) both.starts[n] = { errors: threw.replace('no such field', `fault ${n}`) }
    expect(await both.checks.check(both.input)).toEqual({ removed: 0, known: 0 })
  })

  test('the launcher the changed Crew writes: where, with what and for whom it starts `claude`', async () => {
    const cases: [World['launchers'][string], string][] = [
      ['none', 'the office did not write open-shop.sh, the file that opens the crew'],
      [() => undefined, 'open-shop.sh, the file that opens the crew: it does not start `claude`.'],
      ['hang', 'it did not end within 20 seconds'],
      [office => `${office}\n--resume\nx\n--plugin-dir\n${office}/.crew/live\n`, '/office, not in '],
      [(office, id) => `${office}/manager\n--resume\n${id}\n`, 'it does not load the Crew of '],
      [(office, id) => `${office}/manager\n--resume\n${id}\n--plugin-dir\n/code/crew\n`, 'it does not load the Crew of '],
      [office => `${office}/manager\n--resume\nanother\n--plugin-dir\n../.crew/live\n`, "it does not open the manager's conversation session-"],
    ]

    for (const [launcher, what] of cases) {
      const w = world()

      if (launcher !== undefined) w.launchers[N] = launcher

      const text = await refusal(w)

      expect(text.startsWith('The changed Crew does not work: ')).toBe(true)
      expect(text).toContain(what)
      // Nothing is started on the books after it.
      expect(w.started().slice(-1)).toEqual([launcher === 'none' ? `open ${N}` : `launcher ${N}`])
      expect(inTrial(w)).toEqual([])
    }
  })

  test('the launcher is run from another folder than the office, with nothing of his in reach; one that names the live folder from where it stands is good', async () => {
    const w = world()

    w.launchers[N] = (office, id) => `${office}/manager\n--resume\n${id}\n--plugin-dir\n../.crew/live\n`
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })

    const [one] = w.requests.filter(({ argv }) => argv[0]?.endsWith('open-shop.sh') === true)
    const root = one?.cwd.replace(/\/home$/, '') ?? ''

    expect(one?.argv).toEqual([`${root}/office/open-shop.sh`])
    expect(one?.env).toMatchObject({ HOME: `${root}/home`, CLAUDE_CONFIG_DIR: `${root}/cfg`, CREW_SEAT: '' })
    // In the books both the program and the terminal are the stand-in: no window opens, whatever a changed Crew does.
    expect([w.found[0]?.crew.claudePath, w.found[0]?.crew.terminal]).toEqual([`${root}/stand-in/claude`, [`${root}/stand-in/claude`]])
  })

  test('the launcher of the version before does not pass here either: passed over, and counted', async () => {
    const w = world()

    w.launchers = Object.assign(w.launchers, { [B]: () => undefined, [N]: () => undefined })
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
    expect(w.sys.logs.join('\n')).toContain('no judgement of the launcher on this computer: open-shop.sh')
  })

  test('a computer that does not start the stand-in: the office gets the real program, the launcher is not run', async () => {
    const w = world()

    w.sys.onExec(argv => (argv[0]?.includes('/stand-in/') === true ? { code: -1, stdout: '', stderr: 'EINVAL' } : command(argv)))
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
    expect([w.found[0]?.crew.claudePath, w.found[0]?.crew.terminal]).toEqual(['/bin/claude', undefined])
    expect(w.started().some(one => one.startsWith('launcher'))).toBe(false)
  })

  test('Windows: the launcher is started by cmd in the office folder, and its words are read as cmd hands them on', async () => {
    const w = world('C:\\Users\\A & B')

    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })

    const [one] = w.requests.filter(({ argv }) => argv[0] === 'cmd.exe')

    expect(one?.argv).toEqual(['cmd.exe', '/d', '/c', '.\\open-shop.cmd'])
    expect(one?.cwd.endsWith('\\office')).toBe(true)
  })

  test('a version before that is older than the tools is not asked for them', async () => {
    const w = world()

    w.starts[1] = { tools: ['send', 'card'] }
    w.starts[3] = { tools: ['send', 'card'] }
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
  })

  test('a roster without the member: its start is left out, and that is counted', async () => {
    const w = world()

    w.input.dev = 'nobody'
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })
    expect(w.started().some(one => one.startsWith('status'))).toBe(false)
  })
})

describe('the tests', () => {
  test('a failing test refuses, with its detail; so does a file that does not load', async () => {
    const w = world()

    w.suites[N] = [{ pass: ['one'], fail: ['two', NOT_LOADED] }]
    expect(await refusal(w)).toBe(`2 tests fail in the changed Crew. Mend the code, or a test that no longer says what is wanted, and call release again:\ntests/a.test.ts > two\nAssertionError: two is wrong\n\ntests/a.test.ts > ${NOT_LOADED}\nAssertionError: ${NOT_LOADED} is wrong`)
  })

  test('one that fails in the version before too is passed over; a new one beside it is not', async () => {
    const w = world()

    w.suites[B] = [{ pass: ['one'], fail: ['two'] }]
    w.suites[N] = [{ pass: ['one'], fail: ['two'] }]
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })

    const other = world()

    other.suites[B] = [{ pass: ['one'], fail: ['two'] }]
    other.suites[N] = [{ fail: ['one', 'two'] }]

    const text = await refusal(other)

    expect(text.startsWith('1 test fails')).toBe(true)
    expect(text).toContain('tests/a.test.ts > one')
    expect(text.includes('two is wrong')).toBe(false)
  })

  test('only late tests: once more, and what fails twice counts', async () => {
    const w = world()

    w.suites[N] = [{ pass: ['one'], late: ['two'] }, { pass: ['one', 'two'] }]
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.started().filter(one => one === `test ${N}`).length).toBe(2)
    expect(w.progress).toContain('tests again')

    const twice = world()

    twice.suites[N] = [{ pass: ['one'], late: ['two'] }]

    const text = await refusal(twice)

    // Not a word that sends the model to a test that is good: a busy computer does this too.
    expect(text.startsWith('1 test ran out of time in the changed Crew, twice.')).toBe(true)
    expect(text).toContain('leave the test as it is and call release again')
    expect(text).toContain('tests/a.test.ts > two\nError: timed out after 5000 ms')
  })

  test('a late test beside one that is known to fail is run again too; beside a new failure it is not', async () => {
    const w = world()

    w.suites[B] = [{ pass: ['one', 'three'], fail: ['two'] }]
    w.suites[N] = [{ pass: ['one'], fail: ['two'], late: ['three'] }, { pass: ['one', 'three'], fail: ['two'] }]
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 1 })

    const other = world()

    other.suites[N] = [{ fail: ['one'], late: ['two'] }]

    const text = await refusal(other)

    // The late one is counted and not listed: nobody is to mend a test because the computer was busy.
    expect(text.startsWith('1 test fails in the changed Crew.')).toBe(true)
    expect(text.endsWith('one is wrong\n1 more ran out of time. That is looked at when the others pass.')).toBe(true)
    expect(text.includes('timed out')).toBe(false)
    expect(other.started().filter(one => one === `test ${N}`).length).toBe(1)
  })

  test('the version before: a test that was only late there is no known failure, whatever else fails beside it', async () => {
    const w = world()

    // Its suite has a failure of its own, and a busy computer made `three` late in it. The change breaks `three`.
    w.suites[B] = [{ pass: ['one'], fail: ['two'], late: ['three'] }, { pass: ['one', 'three'], fail: ['two'] }]
    w.suites[N] = [{ pass: ['one'], fail: ['two', 'three'] }]

    const text = await refusal(w)

    expect(text.startsWith('1 test fails')).toBe(true)
    expect(text).toContain('three is wrong')
  })

  test('a suite that breaks off refuses, and names the file', async () => {
    const w = world()

    w.suites[N] = ['cut']

    const text = await refusal(w)

    expect(text).toContain('The tests did not come to their end (exit code 134); the last file that was printed is tests/a.test.ts')
    expect(text).toContain('out of memory')
  })

  test('a suite that hangs is stopped after ten minutes, and so is what it left running', async () => {
    const w = world()

    w.suites[N] = ['hang']

    w.sys.onExec(argv => {
      const running = [...w.sys.files.keys()].map(name => /trial\/([^/]+)\//.exec(name)?.[1]).find(name => name !== undefined)

      return argv[0] === 'ps' ? { code: 0, stdout: `  1 /sbin/launchd\n 77 claude plugin test --file /home/x/.crew/trial/${running}/live/v/x\n 78 claude plugin test --file /home/x/shop\n`, stderr: '' } : command(argv)
    })

    expect(await refusal(w)).toContain('The tests were stopped after 10 minutes; the last file that was printed is tests/a.test.ts')

    const took = w.sys.clock.now - w.hung.at

    expect([took, took >= 600_000 && took < 620_000]).toEqual([took, true])
    expect(w.sys.execs.filter(one => one.argv[0] === 'kill').map(one => one.argv)).toEqual([['kill', '77']])
    expect(inTrial(w)).toEqual([])
  })

  test('the version before cannot finish its suite: every failure counts and no test counts as removed', async () => {
    const w = world()

    w.suites[B] = ['cut']
    w.suites[N] = [{ pass: ['three'] }]
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })

    const other = world()

    other.suites[B] = ['cut']
    other.suites[N] = [{ pass: ['one'], fail: ['two'] }]
    expect(await refusal(other)).toContain('1 test fails')
  })
})

describe('results that are kept', () => {
  test('a baseline that is on its way is waited for, not made a second time', async () => {
    const w = world()
    const early = w.checks.baseline(w.input)

    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    await early
    expect(w.started().filter(one => one === `test ${B}`).length).toBe(1)
    expect(w.started().indexOf(`test ${B}`) < w.started().indexOf(`test ${N}`)).toBe(true)
    expect(inTrial(w)).toEqual([])
  })

  test('two suites never run at once: the changed Crew’s waits for the baseline', async () => {
    const w = world()
    let go = (): void => undefined

    // No time passes by itself: the baseline is not to run into its limit here.
    w.sys.sleep = async () => undefined
    w.suites[B] = [{ pass: ['one', 'two'], until: new Promise(resolve => (go = resolve)) }]

    let early: string[] = []

    w.input.progress = line => {
      if (line !== 'trial 4 of 4') return

      void (async () => {
        for (let n = 0; n < 2000; n++) await Promise.resolve()

        early = [...w.started()]
        go()
      })()
    }

    void w.checks.baseline(w.input)
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(early.includes(`status ${N}`)).toBe(true)
    expect(early.includes(`test ${N}`)).toBe(false)
  })

  test('both suites run in a plain folder, never in a live one: a test about where Crew was loaded from ends the same for both', async () => {
    const w = world()

    await w.checks.check(w.input)
    // Without a kept result for the version before too, as after a baseline that broke off.
    expect(w.requests.filter(one => one.argv[2] === 'test').map(one => one.cwd.slice(one.cwd.lastIndexOf('/v/')))).toEqual([`/v/${N}`, `/v/${B}`])
    expect(w.requests.filter(one => one.argv[2] === 'test' && one.cwd.includes('.crew/live/'))).toEqual([])
  })

  test('while it waits for the baseline a command is always running: the engine ends a tool’s code that only waits', async () => {
    const w = world()
    const exec = w.sys.exec
    let go = (): void => undefined
    let naps = 0

    w.sys.sleep = async () => undefined
    w.suites[B] = [{ pass: ['one', 'two'], until: new Promise(resolve => (go = resolve)) }]
    w.sys.exec = async (argv, opts) => {
      if (argv[0] !== 'sleep') return exec(argv, opts)

      w.sys.clock.now += 5000
      if (++naps === 3) go()

      return { code: 0, stdout: '', stderr: '' }
    }

    void w.checks.baseline(w.input)
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(naps >= 3).toBe(true)

    // With no baseline on its way nothing sleeps.
    const before = naps

    await w.checks.check(w.input)
    expect(naps).toBe(before)
  })

  test('a baseline that is kept is not made again, by a later session either', async () => {
    const w = world()

    await w.checks.baseline(w.input)
    await w.checks.baseline(w.input)
    await checksOf(w.sys, ['/bin/claude']).baseline(w.input)
    expect(w.started()).toEqual([`test ${B}`])
    expect(inTrial(w)).toEqual([])
  })

  test('another Claude Code: the kept result says nothing any more', async () => {
    const w = world()

    await w.checks.baseline(w.input)
    // It is updated on the disk while the session goes on: the same pair notices it.
    w.sys.onExec(() => ({ code: 0, stdout: '2.2.0 (Claude Code)\n', stderr: '' }))
    await w.checks.baseline(w.input)
    expect(w.started()).toEqual([`test ${B}`, `test ${B}`])
  })

  test('a baseline that ran into its limit is not tried again in this session; one that broke off is', async () => {
    const w = world()

    w.suites[B] = ['hang']
    await w.checks.baseline(w.input)
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.started().filter(one => one === `test ${B}`).length).toBe(1)

    const other = world()

    other.suites[B] = ['cut', { pass: ['one', 'two', 'four'] }]
    await other.checks.baseline(other.input)
    expect(await other.checks.check(other.input)).toEqual({ removed: 1, known: 0 })
  })

  test('the same files that passed before are not tested again; files that failed are', async () => {
    const w = world()

    await w.checks.check(w.input)
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.started().filter(one => one.startsWith('test')).length).toBe(2)

    const other = world()

    other.suites[N] = [{ pass: ['one'], fail: ['two'] }, { pass: ['one', 'two'] }]
    expect(await refusal(other)).toContain('1 test fails')
    expect(await other.checks.check(other.input)).toEqual({ removed: 0, known: 0 })
  })

  test('six results stay: the newest, and always the one of the version before', async () => {
    const w = world()

    await w.checks.baseline(w.input)

    for (let n = 1; n <= 8; n++) {
      w.sys.clock.now += 1000
      await w.checks.check({ ...w.input, next: { ...NEXT, tree: `tree-${n}` } })
    }

    expect(keptFiles(w)).toEqual(['tree-4.json', 'tree-5.json', 'tree-6.json', 'tree-7.json', 'tree-8.json', 'tree-base.json'])
    expect(w.started().filter(one => one === `test ${B}`).length).toBe(1)
  })
})

describe('throwaway folders', () => {
  test('what an earlier check left goes after an hour; a younger one and a folder of another name stay', async () => {
    const w = world()
    const old = trialName(w.sys.clock.now - 3_700_000, 'aaaa')
    const young = trialName(w.sys.clock.now - 3_000_000, 'bbbb')

    for (const name of [old, young, 'notes']) await w.sys.write(join(w.home, 'trial', name, 'live', 'a'), 'x')

    await w.checks.check(w.input)
    expect(inTrial(w)).toEqual([join(w.home, 'trial', young, 'live', 'a'), join(w.home, 'trial', 'notes', 'live', 'a')])
  })

  test('nothing outside is ever removed, and a link is removed without being followed', async () => {
    const w = world()

    await w.sys.write('/home/x/.crew/code.git/HEAD', 'x')
    await w.sys.write('/home/x/.crew/trial/abc/a', 'x')

    for (const path of ['/home/x/.crew', '/home/x/.crew/trial', '/home/x/.crew/trial/..', '/home/x/.crew/trial/../code.git', '/home/x/.crew/trial/abc/a', '/']) expect(await dropTrial(w.sys, w.home, path)).toBe(false)

    expect(w.sys.files.size).toBe(2)

    // The listing of a real disk names a link; the one in memory shows none, so it is put into it here.
    const list = w.sys.list

    w.sys.list = async path => [...(await list(path)), ...(path.endsWith('/abc') ? [{ name: 'link', kind: 'other' as const, size: 0, mtimeMs: 0 }] : [])]
    w.sys.links.set('/home/x/.crew/trial/abc/link', '/home/x/.crew/code.git')
    expect(await dropTrial(w.sys, w.home, '/home/x/.crew/trial/abc')).toBe(true)
    expect([...w.sys.files.keys()]).toEqual(['/home/x/.crew/code.git/HEAD'])
    expect(w.sys.links.size).toBe(0)
  })

  test('Windows: a folder that does not go away is removed by the system’s own command, named by its bare name', async () => {
    const w = world('C:\\Users\\A & B')
    const { remove } = w.sys

    // Everything of the written versions is read-only.
    w.sys.remove = async path => (path.includes('\\v\\') ? false : remove(path))
    w.sys.onExec((argv, opts) => {
      if (argv[0] === 'cmd') for (const name of [...w.sys.files.keys()]) if (name.startsWith(join(opts?.cwd ?? '', argv[6] ?? 'none'))) w.sys.files.delete(name)

      return command(argv)
    })

    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })

    const [cmd] = w.sys.execs.filter(one => one.argv[0] === 'cmd')

    expect(cmd?.argv.slice(0, 6)).toEqual(['cmd', '/d', '/c', 'rmdir', '/s', '/q'])
    expect(/^[a-z0-9]+-[a-z0-9]+$/.test(cmd?.argv[6] ?? '')).toBe(true)
    expect(cmd?.opts.cwd).toBe('C:\\Users\\A & B\\.crew\\trial')
    expect(inTrial(w)).toEqual([])
  })

  test('a folder that stays refuses no change', async () => {
    const w = world()
    const { remove } = w.sys

    w.sys.remove = async path => (path.includes('/v/') ? false : remove(path))
    expect(await w.checks.check(w.input)).toEqual({ removed: 0, known: 0 })
    expect(w.sys.logs.some(line => line.includes('is left'))).toBe(true)
  })
})
