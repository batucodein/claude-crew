import { describe, expect, test } from 'claude-code/testing'

import { newCrew } from '../src/core/config'
import type { CrewFile } from '../src/core/types'
import { liveSessions, resolveClaude } from '../src/io/claude'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// The two questions asked of the `claude` program, on a machine whose commands the test scripts. No program is run.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const HOME = '/Users/b'
const INSTALLED = '/Users/b/.local/bin/claude'
const CONFIGURED = '/opt/tools/claude'
/** What the CLI prints for `--version` (Claude Code 2.1.321). */
const VERSION = '2.1.321 (Claude Code)\n'

type Answer = { code: number; stdout: string; stderr: string }
type Call = { argv: string[]; timeoutMs: number | undefined }

function crewWith(claudePath: string | null): CrewFile {
  return { ...newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON), claudePath }
}

/**
 * A machine on which the programs of `programs` exist, each under the exact path it is started with: a text is what it
 * prints with exit code 0. Any other command cannot start. `calls` is every command that was tried, in order.
 */
function machine(home: string | undefined, programs: Record<string, Answer | string> = {}): { sys: FakeSys; calls: Call[] } {
  const sys = fakeSys(home === undefined ? {} : { home })
  const calls: Call[] = []

  sys.onExec((argv, opts) => {
    const name = argv[0] ?? ''
    const answer = Object.hasOwn(programs, name) ? programs[name] : undefined

    calls.push({ argv, timeoutMs: opts?.timeoutMs })

    if (answer === undefined) throw new Error(`spawn ${name} ENOENT`)

    return typeof answer === 'string' ? { code: 0, stdout: answer, stderr: '' } : answer
  })

  return { sys, calls }
}

const tried = (calls: Call[]): string[] => calls.map(call => call.argv.join(' '))

describe('resolveClaude (PROTOCOL 8 Executable: configured path → <home>/.local/bin/claude(.exe) → claude)', () => {
  test('the configured path is tried first, and nothing after the first candidate that counts', async () => {
    const { sys, calls } = machine(HOME, { [CONFIGURED]: VERSION, [INSTALLED]: VERSION, claude: VERSION })

    expect(await resolveClaude(sys, crewWith(CONFIGURED))).toEqual([CONFIGURED])
    expect(calls).toEqual([{ argv: [CONFIGURED, '--version'], timeoutMs: 5000 }])
  })

  test('then the native installer’s place under home', async () => {
    const { sys, calls } = machine(HOME, { [INSTALLED]: VERSION, claude: VERSION })

    expect(await resolveClaude(sys, crewWith(CONFIGURED))).toEqual([INSTALLED])
    expect(tried(calls)).toEqual([`${CONFIGURED} --version`, `${INSTALLED} --version`])
  })

  test('then whatever claude is on the PATH', async () => {
    const { sys, calls } = machine(HOME, { claude: VERSION })

    expect(await resolveClaude(sys, crewWith(CONFIGURED))).toEqual(['claude'])
    expect(tried(calls)).toEqual([`${CONFIGURED} --version`, `${INSTALLED} --version`, 'claude --version'])
  })

  test('none found is undefined, after every candidate was asked once', async () => {
    const { sys, calls } = machine(HOME)

    expect(await resolveClaude(sys, crewWith(CONFIGURED))).toBeUndefined()
    expect(tried(calls)).toEqual([`${CONFIGURED} --version`, `${INSTALLED} --version`, 'claude --version'])
  })

  test('every candidate gets 5 s to answer', async () => {
    const { sys, calls } = machine(HOME)

    await resolveClaude(sys, crewWith(CONFIGURED))

    expect(calls.map(call => call.timeoutMs)).toEqual([5000, 5000, 5000])
  })

  test('no configured path: home, then the PATH', async () => {
    for (const claudePath of [null, '']) {
      const { sys, calls } = machine(HOME, { claude: VERSION })

      expect(await resolveClaude(sys, crewWith(claudePath))).toEqual(['claude'])
      expect(tried(calls)).toEqual([`${INSTALLED} --version`, 'claude --version'])
    }
  })

  test('no home folder known: the configured path, then the PATH', async () => {
    const { sys, calls } = machine(undefined, { claude: VERSION })

    expect(await resolveClaude(sys, crewWith(CONFIGURED))).toEqual(['claude'])
    expect(tried(calls)).toEqual([`${CONFIGURED} --version`, 'claude --version'])

    const bare = machine(undefined)

    expect(await resolveClaude(bare.sys, crewWith(null))).toBeUndefined()
    expect(tried(bare.calls)).toEqual(['claude --version'])
  })

  test('under a Windows home the installer’s file is claude.exe, written with the home’s own separator', async () => {
    const under = async (home: string): Promise<string | undefined> => {
      const { sys, calls } = machine(home)

      await resolveClaude(sys, crewWith(null))

      return calls[0]?.argv[0]
    }

    expect(await under('C:\\Users\\b')).toBe('C:\\Users\\b\\.local\\bin\\claude.exe')
    expect(await under('C:\\Users\\b\\')).toBe('C:\\Users\\b\\.local\\bin\\claude.exe')
    expect(await under('d:\\home\\b')).toBe('d:\\home\\b\\.local\\bin\\claude.exe')
    // A drive path typed with forward slashes (a HOME set by hand, with USERPROFILE unset) is still Windows.
    expect(await under('C:/Users/b')).toBe('C:/Users/b/.local/bin/claude.exe')
    expect(await under('\\\\files\\homes\\b')).toBe('\\\\files\\homes\\b\\.local\\bin\\claude.exe')
    expect(await under('/Users/b')).toBe('/Users/b/.local/bin/claude')
    expect(await under('/home/b/')).toBe('/home/b/.local/bin/claude')
    expect(await under('/root')).toBe('/root/.local/bin/claude')
  })

  test('on Windows the .exe on the PATH is asked before a bare `claude` (an npm .cmd shim runs through cmd.exe: ending it would end only the wrapper)', async () => {
    const win = machine('C:\\Users\\b', { 'claude.exe': '2.1.321 (Claude Code)\r\n', claude: '2.1.321 (Claude Code)\r\n' })

    expect(await resolveClaude(win.sys, crewWith(null))).toEqual(['claude.exe'])
    expect(tried(win.calls)).toEqual(['C:\\Users\\b\\.local\\bin\\claude.exe --version', 'claude.exe --version'])

    // Only the shim answers: it is used, as before.
    const shim = machine('C:\\Users\\b', { claude: '2.1.321 (Claude Code)\r\n' })

    expect(await resolveClaude(shim.sys, crewWith(null))).toEqual(['claude'])
    // Elsewhere nothing is asked that is not there to ask.
    const mac = machine('/Users/b', { claude: '2.1.321 (Claude Code)\n' })

    expect(await resolveClaude(mac.sys, crewWith(null))).toEqual(['claude'])
    expect(tried(mac.calls)).toEqual(['/Users/b/.local/bin/claude --version', 'claude --version'])
  })

  test('the Windows installer’s claude.exe is taken when it answers', async () => {
    const exe = 'C:\\Users\\b\\.local\\bin\\claude.exe'
    const { sys } = machine('C:\\Users\\b', { [exe]: '2.1.321 (Claude Code)\r\n' })

    expect(await resolveClaude(sys, crewWith(null))).toEqual([exe])
  })

  test('a configured path typed with ~ is read under home, as the boss’s typed paths are', async () => {
    const { sys, calls } = machine(HOME, { '/Users/b/tools/claude': VERSION })

    expect(await resolveClaude(sys, crewWith('~/tools/claude'))).toEqual(['/Users/b/tools/claude'])
    expect(tried(calls)).toEqual(['/Users/b/tools/claude --version'])

    // With no home folder known there is nothing to read it under: it is tried as written.
    const homeless = machine(undefined)

    await resolveClaude(homeless.sys, crewWith('~/tools/claude'))
    expect(tried(homeless.calls)).toEqual(['~/tools/claude --version', 'claude --version'])
  })

  test('a program that answers --version but is not the CLI is skipped', async () => {
    const others = [
      'Claude 1.2.3\n',
      '1.2.3\n',
      '2.1.321\n',
      'claude 2.1.321 (Claude Code)\n',
      'v2.1.321 (Claude Code)\n',
      '2.1 (Claude Code)\n',
      '(Claude Code) 2.1.321\n',
      '2.1.321 (Claude Desktop)\n',
      'usage: claude [options]\n',
      '',
    ]

    for (const stdout of others) {
      const { sys, calls } = machine(HOME, { [CONFIGURED]: stdout, [INSTALLED]: VERSION })

      expect(await resolveClaude(sys, crewWith(CONFIGURED)), `answer ${JSON.stringify(stdout)}`).toEqual([INSTALLED])
      expect(tried(calls)).toEqual([`${CONFIGURED} --version`, `${INSTALLED} --version`])
    }
  })

  test('the CLI’s line counts only with exit code 0, and only on stdout', async () => {
    const failing = machine(HOME, { [CONFIGURED]: { code: 1, stdout: VERSION, stderr: '' }, claude: VERSION })

    expect(await resolveClaude(failing.sys, crewWith(CONFIGURED))).toEqual(['claude'])

    const onStderr = machine(HOME, { [CONFIGURED]: { code: 0, stdout: '', stderr: VERSION }, claude: VERSION })

    expect(await resolveClaude(onStderr.sys, crewWith(CONFIGURED))).toEqual(['claude'])

    // A candidate that outlasts its 5 s is answered by the machine like one that cannot start.
    const slow = machine(HOME, { [CONFIGURED]: { code: -1, stdout: '', stderr: 'timed out after 5000 ms' }, claude: VERSION })

    expect(await resolveClaude(slow.sys, crewWith(CONFIGURED))).toEqual(['claude'])
  })

  test('the version is not compared: any CLI counts, whatever this session runs', async () => {
    for (const stdout of ['3.0.0 (Claude Code)\n', '2.1.257 (Claude Code)', '2.1.321-beta.4 (Claude Code)\n', '\n  2.1.321 (Claude Code)  \r\n', '2.1.321 (Claude Code)\nA newer version is available.\n']) {
      const { sys } = machine(HOME, { [CONFIGURED]: stdout })

      expect(await resolveClaude(sys, crewWith(CONFIGURED)), `answer ${JSON.stringify(stdout)}`).toEqual([CONFIGURED])
    }
  })
})

describe('liveSessions (PROTOCOL 6 Member runs: `claude agents --json`)', () => {
  /** The keys a row was seen with (recorded): an interactive session has a pid, a background record may not. */
  const row = (sessionId: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
    cwd: '/code/orders',
    id: sessionId.slice(0, 8),
    kind: 'interactive',
    name: 'shop-orders',
    sessionId,
    startedAt: NOON,
    status: 'idle',
    ...more,
  })
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'
  const C = '33333333-3333-4333-8333-333333333333'
  const listing = (rows: unknown[]): string => JSON.stringify(rows, null, 2) + '\n'

  test('asks the resolved program for its agents as JSON, within 10 s', async () => {
    const { sys, calls } = machine(HOME, { [INSTALLED]: '[]\n' })

    expect(await liveSessions(sys, [INSTALLED])).toEqual([])
    expect(calls).toEqual([{ argv: [INSTALLED, 'agents', '--json'], timeoutMs: 10_000 }])
  })

  test('the whole argv prefix is kept', async () => {
    const { sys, calls } = machine(HOME, { node: listing([row(A, { pid: 4100 })]) })

    expect(await liveSessions(sys, ['node', '/opt/claude/cli.js'])).toEqual([A])
    expect(tried(calls)).toEqual(['node /opt/claude/cli.js agents --json'])
  })

  test('only rows with a pid are live: a background row without one is a record, not a process', async () => {
    const stdout = listing([row(A, { pid: 4100 }), row(B, { kind: 'background', state: 'blocked', status: undefined }), row(C, { kind: 'background', state: 'working', pid: 4200 })])
    const { sys } = machine(HOME, { claude: stdout })

    expect(await liveSessions(sys, ['claude'])).toEqual([A, C])
  })

  test('a session with a record and a process is live once; one held by two processes is listed twice', async () => {
    // Recorded: the same id as a background row without a pid and an interactive row with one.
    const twin = machine(HOME, { claude: listing([row(A, { kind: 'background', state: 'blocked' }), row(A, { pid: 63_869 })]) })

    expect(await liveSessions(twin.sys, ['claude'])).toEqual([A])

    // PROTOCOL 1: this is how a member session opened by hand sees a run of its seat in the office.
    const twice = machine(HOME, { claude: listing([row(A, { pid: 4100 }), row(B, { pid: 4200 }), row(A, { pid: 4300 })]) })

    expect(await liveSessions(twice.sys, ['claude'])).toEqual([A, B, A])
  })

  test('a pid is a number: text or null in its place is no process', async () => {
    const { sys } = machine(HOME, { claude: listing([row(A, { pid: '4100' }), row(B, { pid: null }), row(C, { pid: 4200 })]) })

    expect(await liveSessions(sys, ['claude'])).toEqual([C])
  })

  test('nobody live is an empty list, which is not "unknown"', async () => {
    const { sys } = machine(HOME, { claude: '[]' })

    expect(await liveSessions(sys, ['claude'])).toEqual([])

    const records = machine(HOME, { claude: listing([row(A, { kind: 'background' })]) })

    expect(await liveSessions(records.sys, ['claude'])).toEqual([])
  })

  test('a failed check is undefined: the command cannot start, or ends with another exit code', async () => {
    const missing = machine(HOME)

    expect(await liveSessions(missing.sys, ['claude'])).toBeUndefined()

    // Even with a list on stdout: an answer that failed is not an answer.
    const failed = machine(HOME, { claude: { code: 1, stdout: listing([row(A, { pid: 4100 })]), stderr: 'error: daemon unreachable' } })

    expect(await liveSessions(failed.sys, ['claude'])).toBeUndefined()

    const slow = machine(HOME, { claude: { code: -1, stdout: '', stderr: 'timed out after 10000 ms' } })

    expect(await liveSessions(slow.sys, ['claude'])).toBeUndefined()
  })

  test('an unparsable answer is undefined, never an empty list', async () => {
    for (const stdout of ['', 'No active sessions.\n', '{"agents":[]}', `[${JSON.stringify(row(A, { pid: 4100 }))},`, 'error: unknown command \'agents\'']) {
      const { sys } = machine(HOME, { claude: stdout })

      expect(await liveSessions(sys, ['claude']), `answer ${JSON.stringify(stdout)}`).toBeUndefined()
    }
  })

  test('warning lines in front of the list do not hide it; rows without a session id are not rows', async () => {
    const stdout = `warning: the daemon is not running\n${listing([row(A, { pid: 4100 }), { pid: 4200, kind: 'interactive' }, 'row', null])}`
    const { sys } = machine(HOME, { claude: stdout })

    expect(await liveSessions(sys, ['claude'])).toEqual([A])
  })
})
