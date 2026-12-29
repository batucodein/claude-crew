import { describe, expect, test } from 'claude-code/testing'

import { DEFAULT_POLICY, newCrew, normalizeCrew } from '../src/core/config'
import { NOT_LOADED, complaints, errorsOf, failedTwice, failuresText, keptOf, keptText, lastFile, newFailures, readStart, readSuite, removedTests, standInText, startedOf, threwIn, tooMany, trialBooks, trialCounters, trialName, trialText, trialTime, troubleOf } from '../src/core/suite'
import type { CrewFile, Member } from '../src/core/types'

// Printed by `claude plugin test` 2.1.355 on macOS, for a mod made to fail in each way; only the folder is another.
const RUN = `Testing the mod in /mods/mini

tests/a.test.ts:
(pass) g > ok one [1.58ms]
(pass) g > ok one [0.25ms]
(fail) g > bad > one [0.95ms]
  AssertionError: expect(received).toEqual()
  
  Expected: { a: 2 }
  Received: { a: 1 }
(fail) g > never [5002.66ms]
  Error: timed out after 5000 ms
(pass) g > multi\\u000aline [0.31ms]
(fail) top [0.16ms]
  Error: boom
  (pass) fake > name [1.00ms]

tests/b.test.ts:
(fail) the file did not load
  tests/b.test.ts: cannot import "./nothere" (from tests/b.test.ts): no such file under /mods/mini

 3 pass
 4 fail
Ran 7 tests across 2 files. [5.10s]
`

const PASS = `Testing the mod in /mods/mini

tests/a.test.ts:
(pass) one [1.58ms]
(pass) two

 2 pass
 0 fail
Ran 2 tests across 1 file. [0.10s]
`

describe('the output of the suite', () => {
  test('every test with its file, and each failure with its detail', () => {
    const suite = readSuite(RUN)

    expect(suite?.tests.map(one => `${one.file}|${one.name}`)).toEqual(['tests/a.test.ts|g > ok one', 'tests/a.test.ts|g > ok one', 'tests/a.test.ts|g > bad > one', 'tests/a.test.ts|g > never', 'tests/a.test.ts|g > multi\\u000aline', 'tests/a.test.ts|top', `tests/b.test.ts|${NOT_LOADED}`])
    expect(suite?.failures).toEqual([
      { file: 'tests/a.test.ts', name: 'g > bad > one', detail: 'AssertionError: expect(received).toEqual()\n\nExpected: { a: 2 }\nReceived: { a: 1 }', late: false },
      { file: 'tests/a.test.ts', name: 'g > never', detail: 'Error: timed out after 5000 ms', late: true },
      { file: 'tests/a.test.ts', name: 'top', detail: 'Error: boom\n(pass) fake > name [1.00ms]', late: false },
      { file: 'tests/b.test.ts', name: NOT_LOADED, detail: 'tests/b.test.ts: cannot import "./nothere" (from tests/b.test.ts): no such file under /mods/mini', late: false },
    ])
  })

  test('a run that passed, also with colours, Windows line ends and Windows paths', () => {
    expect(readSuite(PASS)).toEqual({ tests: [{ file: 'tests/a.test.ts', name: 'one' }, { file: 'tests/a.test.ts', name: 'two' }], failures: [] })
    expect(readSuite(PASS.replace('(pass)', '\u001b[32m(pass)\u001b[0m').replace('tests/a', 'tests\\a').replace(/\n/g, '\r\n'))).toEqual(readSuite(PASS))
  })

  test('an output without its end, or whose counts are not those of its lines, is no result', () => {
    expect(readSuite('')).toBeUndefined()
    expect(readSuite(RUN.slice(0, RUN.indexOf('Ran 7')))).toBeUndefined()
    // Killed after a file that a test printed: something came after the last line.
    expect(readSuite(`${PASS}\ntests/z.test.ts:\n`)).toBeUndefined()
    expect(readSuite(PASS.replace('0 fail', '1 fail'))).toBeUndefined()
    expect(readSuite(PASS.replace('2 pass', '3 pass'))).toBeUndefined()
  })

  test('the last file that was printed', () => {
    expect(lastFile(RUN.slice(0, RUN.indexOf('(fail) the file')))).toBe('tests/b.test.ts')
    expect(lastFile('Testing the mod in /mods/mini\n')).toBeUndefined()
  })
})

describe('two results side by side', () => {
  const a = (name: string, file = 'a.test.ts'): { file: string; name: string } => ({ file, name })
  const failed = (name: string, file = 'a.test.ts'): { file: string; name: string; detail: string; late: boolean } => ({ file, name, detail: '', late: false })

  test('only what the other one does not have is new: the file and the name together', () => {
    const suite = { tests: [], failures: [failed('x'), failed('y'), failed('x', 'b.test.ts')] }

    expect(newFailures(suite, [a('x')]).map(one => `${one.file} ${one.name}`)).toEqual(['a.test.ts y', 'b.test.ts x'])
  })

  test('what failed in both runs', () => {
    const second = { tests: [a('x'), a('y')], failures: [failed('y'), failed('z')] }

    expect(failedTwice({ tests: [], failures: [failed('x'), failed('y')] }, second)).toEqual({ tests: second.tests, failures: [failed('y')] })
  })

  test('removed tests: a moved one is not, one with another name is, a second one of the same name is', () => {
    expect(removedTests([a('x'), a('y')], [a('y', 'b.test.ts'), a('x')])).toBe(0)
    expect(removedTests([a('x'), a('y')], [a('x'), a('z')])).toBe(1)
    expect(removedTests([a('x'), a('x')], [a('x'), a('new')])).toBe(1)
    expect(removedTests([a('constructor')], [])).toBe(1)
  })

  test('a test that was only renamed is not removed: the same file, and two thirds of the words of its own name', () => {
    const was = [
      'tabs > team, work, mail and harness are keyed `tab:<name>` and a press asks for that tab',
      'the stored tags > where the boss is in the pane is kept under the tag pane-5: a fourth tab, and the instruction whose row is open',
      'the harness tab > which hook is open is kept with the tab, under the tag pane-5; opening a hook closes an open instruction, and the other way round',
    ].map(name => a(name))
    const now = [
      'tabs > team, work, mail, harness and spend are keyed `tab:<name>` and a press asks for that tab',
      'the stored tags > where the boss is in the pane is kept under the tag pane-6: a fourth tab, and the instruction whose row is open',
      'the harness tab > which hook is open is kept with the tab, under the tag pane-6; opening a hook closes an open instruction, and the other way round',
      'the spend tab > one row for each day',
    ].map(name => a(name))

    expect(removedTests(was, now)).toBe(0)
    // One of them is really gone, and what is new beside it has nothing of its name but the group.
    expect(removedTests(was, now.slice(1))).toBe(1)
    expect(removedTests(was, now.map(one => ({ ...one, file: 'b.test.ts' })))).toBe(3)
    // A group that was renamed takes its tests along.
    expect(removedTests([a('old group > one row for each day')], [a('new group > one row for each day')])).toBe(0)
    // One new test stands for one that is gone, the likest, not for two.
    expect(removedTests([a('a limit stops a member at once'), a('a limit stops a member at noon')], [a('a limit stops a member at once again')])).toBe(1)
    expect(removedTests([a('a limit stops a member')], [a('a limit warns nobody')])).toBe(1)
  })

  test('the list of a refusal stays within its room and says how many there are beyond it', () => {
    const many = Array.from({ length: 60 }, (_, n) => ({ file: 'tests/a.test.ts', name: `test ${n}`, detail: 'x'.repeat(5000), late: false }))
    const text = failuresText(many)
    const shown = text.split('\n').filter(line => line.startsWith('tests/a.test.ts > ')).length

    expect(text.length <= 4000).toBe(true)
    expect(shown > 5).toBe(true)
    expect(text.endsWith(`\n… and ${60 - shown} more`)).toBe(true)
    expect(failuresText([{ ...failed('x'), detail: 'Error: no\n\nat y' }])).toBe('a.test.ts > x\nError: no\n\nat y')
    // One failure has the room for its whole detail, up to a bound.
    expect(failuresText(many.slice(0, 1)).length > 1000).toBe(true)
  })

  test('a kept result is read back, but not under another Claude Code and not when it is damaged', () => {
    const suite = readSuite(RUN)

    if (suite === undefined) throw new Error('no suite')

    const text = keptText(suite, '2.1.355 (Claude Code)', 7)
    const back = keptOf(text, '2.1.355 (Claude Code)')

    expect(back?.tests).toEqual(suite.tests)
    expect(back?.failures.map(one => one.name)).toEqual(suite.failures.map(one => one.name))
    expect(JSON.parse(text)).toMatchObject({ v: 1, at: 7, pass: 3, fail: 4 })
    expect(keptOf(text, '2.1.400 (Claude Code)')).toBeUndefined()
    expect(keptOf(text.slice(0, 200), '2.1.355 (Claude Code)')).toBeUndefined()
    expect(keptOf('null', '')).toBeUndefined()
    expect(keptOf('{"v":1,"claude":"","tests":{"a":[1]},"failed":{}}', '')).toBeUndefined()
    expect(keptOf(undefined, '')).toBeUndefined()
  })
})

describe('what validate complains about', () => {
  // The parts of its output that decide are recorded; the lists between them are left out.
  const OUTPUT = `Validating plugin: /t/live/v/abc/.claude-plugin/plugin.json

  ❯ types ./types/index.d.ts declares state: crew.view

Validating hooks: /t/live/v/abc/src/core/text.ts

⚠ Found 1 warning:

  ❯ line 159, column 14: error TS2322: Type 'string' is not assignable to type 'number'.

Provides:

  ❯ modules: hooks/register.tsx

Plugin directory checks for /t/live/v/abc. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

✘ Found 1 problem the plugin directory refuses a submission for:

  ❯ LICENSE: License missing (LICENSE_MISSING).

⚠ Found 1 plugin directory warning:

  ❯ .claude-plugin/plugin.json icon: No icon (ICON_MISSING).

✘ Validation failed (--strict treats warnings as errors)
`

  test('the errors and warnings with the file they are about, and nothing of what decides nothing', () => {
    expect(complaints(OUTPUT, '/t/live/v/abc')).toBe("src/core/text.ts\n  ❯ line 159, column 14: error TS2322: Type 'string' is not assignable to type 'number'.")
    expect(complaints(OUTPUT.replace('⚠ Found 1 warning', '✘ Found 2 errors'), '/t/live/v/abc')).toContain('TS2322')
    expect(complaints('Validating hooks: C:\\t\\v\\abc\\src\\a.ts\r\n\r\n× Found 1 error:\r\n\r\n  > bad\r\n', 'C:\\t\\v\\abc')).toBe('src\\a.ts\n  > bad')
  })

  test('an output of another form is given as it is, and never more than 1,500 characters', () => {
    expect(complaints('claude: no such command\n', '/t')).toBe('claude: no such command')
    expect(complaints('x'.repeat(9000), '/t').length <= 1500).toBe(true)

    // Too many files for its look at the types, as Claude Code 2.1.358 says it: no fault of a change, unless there is another one beside it.
    const many = complaints('Validating hooks: /t/hooks/hooks.json\n\n⚠ Found 1 warning:\n\n  ❯ modules../register.tsx: not type-checked: crew: its TypeScript files come to more than 8388608 bytes\n\n  ❯ ./register.tsx hooks: session.start\n', '/t')

    expect(many).toStartWith('hooks/hooks.json\n  ❯ modules../register.tsx: not type-checked')
    expect([tooMany(many), tooMany(`${many}\n  ❯ line 3: no such name`), tooMany(complaints(OUTPUT, '/t/live/v/abc')), tooMany('')]).toEqual([true, false, false, false])
  })
})

describe('a headless start', () => {
  const rows = (...all: object[]): string => all.map(row => `${JSON.stringify(row)}\n`).join('')

  test('Crew’s tools by their names, and the lines and the status Crew showed', () => {
    const out = rows(
      { type: 'system', subtype: 'ui_log', plugin: 'crew', text: "shop: this is the manager's terminal" },
      { type: 'system', subtype: 'ui_log', plugin: 'other', text: 'not Crew' },
      { type: 'system', subtype: 'ui_toast', plugin: 'crew', text: 'the same again' },
      { type: 'system', subtype: 'ui_status', plugin: 'crew', text: '2 paused' },
      { type: 'system', subtype: 'init', tools: ['Bash', 'mcp__crew__send', 'mcp__crew__change', 'mcp__crewmate__send2', 7] },
      { type: 'result', is_error: false },
    )

    expect(readStart(`a warning\nnull\n${out}{"type":"sys`)).toEqual({ tools: ['send', 'change'], said: ["shop: this is the manager's terminal", '2 paused'] })
    expect(readStart('')).toEqual({ tools: [], said: [] })
    // A command that throws answers for the whole start; what it says when it works is no fault.
    expect(readStart(rows({ type: 'result', subtype: 'success', result: 'crew: failed: no such field' }))).toEqual({ tools: [], said: [], failed: 'crew: failed: no such field' })
    expect(readStart(rows({ type: 'result', subtype: 'success', result: "crew: shop: this is the manager's terminal" }))).toEqual({ tools: [], said: [] })
  })

  test('the lines of an office that does not work', () => {
    for (const line of [
      'crew: the office could not finish a look at its files: no such thing',
      'crew: fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew',
      'the office is running in another terminal',
      'claude not found — set claudePath in crew.json',
      'stopped: /office/crew.json cannot be read',
      '/office/crew.json cannot be read',
      'C:\\office\\.crew\\host.json cannot be read',
      'no crew at /office',
    ]) expect(troubleOf(['2 paused', line])).toBe(line)
  })

  test('a word of the boss’s own is no such line', () => {
    expect(troubleOf(["shop: this is the manager's terminal", 'orders is paused: order #m9 (W-1) waits', 'W-3 the file cannot be read · 0/1 reported', 'W-4 stopped: another terminal', '1 needs you · 2 paused'])).toBeUndefined()
  })

  test('what the debug log says of Crew’s own code', () => {
    const log = [
      '2026-12-22T09:55:04.592Z [ERROR] hook failed: crew: errorKind=Error errorChars=27 (session.start; skipped)',
      '2026-12-22T09:55:04.592Z [ERROR] crew: session.start hook skipped: threw Error: no',
      '2026-12-22T09:55:04.592Z [ERROR] crew: session.start hook skipped: threw Error: no',
      '2026-12-22T09:55:04.615Z [ERROR] API error (attempt 1/1): none',
      '2026-12-22T09:55:11.816Z [DEBUG] [crew] $.ui.log (to debug): crew: halted: /office/.crew/host.json cannot be read',
    ].join('\n')

    expect(errorsOf(log)).toEqual(['session.start hook skipped: threw Error: no', 'halted: /office/.crew/host.json cannot be read'])
    expect(errorsOf(undefined)).toEqual([])
  })

  test('the hooks that threw, by name; what else went wrong is no hook', () => {
    expect(threwIn(['session.start hook skipped: threw Error: no', 'session.start hook skipped: threw Error: another', 'tool.call hook skipped: threw x', 'halted: hook skipped: threw y', 'hooks module did not load: Error: no'])).toEqual(['session.start', 'tool.call'])
  })
})

describe('the stand-in for `claude`', () => {
  const ID = '11111111-1111-4111-8111-111111111111'

  test('in sh: each argument is a line of its own, whatever stands in it', () => {
    expect(startedOf(`/of & fice/manager\n--resume\n${ID}\n--plugin-dir\n/of & fice/.crew/live\n`, 'mac')).toEqual({ folder: '/of & fice/manager', args: ['--resume', ID, '--plugin-dir', '/of & fice/.crew/live'] })
    expect(startedOf('/office/manager\n\n', 'linux')).toEqual({ folder: '/office/manager', args: [''] })
  })

  test('in cmd: the words as they were typed, with or without quotes', () => {
    expect(startedOf(`"C:\\A & B\\manager"\n--resume ${ID} --plugin-dir "..\\.crew\\li ve" --flag="a b" \n`, 'windows')).toEqual({ folder: 'C:\\A & B\\manager', args: ['--resume', ID, '--plugin-dir', '..\\.crew\\li ve', '--flag=a b'] })
  })

  test('it was not started', () => {
    expect(startedOf(undefined, 'mac')).toBeUndefined()
    expect(startedOf('', 'windows')).toBeUndefined()
  })

  test('it answers as the program it stands in for, and what it is given to say cannot become a command', () => {
    expect(standInText('linux', "2.1.355 (Claude Code)'; rm x")).toContain("echo '2.1.355 (Claude Code) rm x'")

    const text = standInText('windows', '2.1.355 (Claude Code)')

    expect(text).toContain('\r\necho 2.1.355 (Claude Code)\r\n')
    expect(text.replace(/\r\n/g, '').includes('\n')).toBe(false)
  })
})

describe('the books of the trial', () => {
  const id = (n: number): string => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
  const OFFICE = '/home/x/.crew/trial/abc/office'

  function real(): CrewFile {
    const crew = newCrew('shop', id(1), 5)
    const member = (name: string, tag: string, n: number, more: Partial<Member>): Member => ({ name, kind: 'service', root: `/code/${name}`, sessionId: id(n), tag, hiredAt: 1, started: true, paused: false, settings: {}, ...more })

    return {
      ...crew,
      manager: { ...crew.manager, limit: 20 },
      defaults: { ...crew.defaults, service: { ...crew.defaults.service, limit: 9 } },
      policy: { ...DEFAULT_POLICY, maxChars: 999 },
      claudePath: '/his/claude',
      terminal: ['wt', '{script}'],
      members: [
        member('orders', 'or', 2, { source: '/code/shop', owns: 'orders', base: 'main', bring: ['.env'], worktree: '/o/members/orders/repo', tree: '/code/shop-2', settings: { limit: 5, model: 'opus' } }),
        member('writer', 'wr', 3, { kind: 'custom', root: '/o/members/writer', job: 'texts' }),
        // A field another version keeps on a member.
        { ...member('crew-dev', 'cd', 4, { kind: 'custom', root: '/o/members/crew-dev', job: 'Crew itself' }), ...{ mark: 'crew' } },
      ],
      retired: [{ name: 'gone', tag: 'go' }],
      works: [{ id: 'W-1', title: 'x', openedAt: 1, closedAt: null, extraBudget: 0 }],
      nextWork: 2,
    }
  }

  function made(): { crew: CrewFile; renamed: Record<string, string> } {
    let n = 0

    return trialBooks(real(), { office: OFFICE, claude: '/bin/claude', terminal: ['/bin/true'], next: () => `new-${++n}` })
  }

  test('the same team, paused, with every seat in the trial office', () => {
    const { crew } = made()

    expect(crew.members.map(one => [one.name, one.tag, one.kind, one.paused, one.root])).toEqual([
      ['orders', 'or', 'custom', true, `${OFFICE}/members/orders`],
      ['writer', 'wr', 'custom', true, `${OFFICE}/members/writer`],
      ['crew-dev', 'cd', 'custom', true, `${OFFICE}/members/crew-dev`],
    ])
    expect(crew.policy.maxChars).toBe(999)
    expect(crew.retired).toEqual(real().retired)
    expect(crew.works).toEqual(real().works)
    expect(crew.product).toBe('shop')
    expect(crew.members[0]?.settings).toEqual({ model: 'opus' })
    expect(crew.members[2]).toMatchObject({ mark: 'crew' })
    // The office's own reader takes the whole of it.
    expect(normalizeCrew(JSON.parse(JSON.stringify(crew)), OFFICE)?.members.map(one => one.name)).toEqual(['orders', 'writer', 'crew-dev'])
  })

  test('nothing of his computer is left in it: no repository, no terminal, no limit, no conversation', () => {
    const { crew, renamed } = made()
    const text = JSON.stringify(crew)

    for (const his of ['/code', '/his', '/o/', 'wt', id(1), id(2), id(3), id(4), '.env']) expect(text.includes(his)).toBe(false)

    expect(crew.manager.limit).toBeUndefined()
    expect(crew.defaults.service.limit).toBeNull()
    expect(crew.claudePath).toBe('/bin/claude')
    expect(crew.terminal).toEqual(['/bin/true'])
    expect(renamed).toEqual({ [id(1)]: 'new-1', [id(2)]: 'new-2', [id(3)]: 'new-3', [id(4)]: 'new-4' })
  })

  test('the real crew file is left as it was', () => {
    const crew = real()

    trialBooks(crew, { office: OFFICE, claude: null, terminal: null, next: () => 'x' })
    expect(crew).toEqual(real())
  })

  test('a conversation id that is no id is not looked for in the books', () => {
    const crew = real()

    crew.manager.sessionId = 'a'
    expect(Object.keys(trialBooks(crew, { office: OFFICE, claude: null, terminal: null, next: () => 'x' }).renamed).includes('a')).toBe(false)
  })

  test('host.json: nothing in progress, no mail for the main session, the rest and what is not known as it was', () => {
    const host = {
      v: 1,
      ledger: { v: 1, at: 3, seq: { office: 50, orders: 7 }, open: [], scopes: {}, doneOrders: [] },
      pending: { manager: [{ id: 'or7' }], orders: [{ id: 'm9' }] },
      outgoing: { orders: [{ id: 'or8' }] },
      inflight: { orders: ['m9'] },
      windows: { orders: 3 },
      compacting: ['writer'],
      seats: { orders: { runs: 2, arrival: { sessionId: id(2) } } },
      later: { kept: true },
    }
    const text = trialText(JSON.stringify(host), { [id(2)]: 'new-2' })

    expect(JSON.parse(text)).toEqual({ ...host, pending: { orders: [{ id: 'm9' }] }, outgoing: {}, inflight: {}, windows: {}, compacting: [], seats: { orders: { runs: 2, arrival: { sessionId: 'new-2' } } } })
    expect(trialCounters(text)).toEqual({ office: 50, orders: 7 })
  })

  test('ledger.json gets no fields of host.json, and a text that is none passes as it is', () => {
    const ledger = { v: 1, at: 3, seq: { office: 5, bad: 'x' }, open: [] }

    expect(JSON.parse(trialText(JSON.stringify(ledger), {}))).toEqual(ledger)
    expect(trialCounters(JSON.stringify(ledger))).toEqual({ office: 5 })
    expect(trialText('{"v":1', {})).toBe('{"v":1')
    expect(trialCounters('{"v":1')).toEqual({})
  })
})

test('the name of a throwaway folder says when it was made', () => {
  const at = Date.UTC(2026, 11, 22, 9)
  const name = trialName(at, '3F2-x9')

  expect(name).toBe(`${at.toString(36)}-3f2x`)
  expect(trialTime(name)).toBe(at)
  expect(trialTime(trialName(at, ''))).toBe(at)
  expect(trialTime('mine')).toBeUndefined()
  expect(trialTime('..')).toBeUndefined()
})
