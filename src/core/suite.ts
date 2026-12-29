// The checks a changed Crew goes through before it goes live, as text and data: what the two commands of Claude Code
// (`claude plugin validate`, `claude plugin test`) and a headless start print, what of it speaks against the change,
// the books of the throwaway office the trial runs on, and the words of a refusal. Pure: running the commands,
// writing the folders and keeping the results is src/io/checks.ts.
//
// Two versions stand in every sentence here: `base`, the Crew that is live now, and `next`, the changed one. A fault
// of `next` counts only when `base` does not have it on the same computer: a computer on which the present Crew
// fails a test must not make every change impossible.

import { memberDir } from './config'
import { clean, clip, parseJson } from './text'
import type { CrewFile, Member, Platform } from './types'
import { OFFICE_ELSEWHERE } from './view'

// ---------------------------------------------------------------------------------------------------------------
// The test suite (`claude plugin test`)
// ---------------------------------------------------------------------------------------------------------------

/** One test by its place: the file as the runner names it, with `/` on every system, and the name with its groups (`group > name`). */
export type TestName = { file: string; name: string }

/** A test that failed. `detail`: the lines the runner put under it. `late`: it ran out of its time, which a busy computer can do to a good test. */
export type TestFailure = TestName & { detail: string; late: boolean }

/** A run of the suite that came to its end. A name stands in `tests` as often as it was run: two tests may share one. */
export type Suite = { tests: TestName[]; failures: TestFailure[] }

/** The name under which a file that could not be loaded stands among the failures (the runner's own words). */
export const NOT_LOADED = 'the file did not load'

const COLOURS = /\u001b\[[0-9;]*m/g
const FILE = /^(\S.*\.test\.tsx?):$/
const TEST = /^\((pass|fail)\) (.*?)(?: \[\d+(?:\.\d+)? ?m?s\])?$/
const COUNT = /^ *(\d+) (pass|fail)$/
const LAST = /^Ran (\d+) tests? across \d+ files?\./
const LATE = /^\s*Error: timed out after /

function printed(stdout: string): string[] {
  return clean(stdout.replace(COLOURS, '')).split('\n')
}

/**
 * What `claude plugin test` printed on its standard output. Undefined when the run did not come to its end (the last
 * line, `Ran <n> tests …`, is missing) or when the tests that were read are not as many as the runner's own counts
 * say: an output that is not understood is never a pass.
 *
 * A test's own output does not stand in it (the runner sends that to the other stream) and a detail is always
 * indented, so no test can write a line that is read as a result.
 */
export function readSuite(stdout: string): Suite | undefined {
  const tests: TestName[] = []
  const failures: TestFailure[] = []
  const counts = { pass: 0, fail: 0 }
  let file = ''
  let passed = 0
  let detail: string[] | undefined
  let last = false

  for (const line of printed(stdout)) {
    if (line.trim() === '') {
      // Inside a detail an empty line is indented like the rest of it.
      if (line === '') detail = undefined
      else detail?.push('')

      continue
    }

    last = LAST.test(line)

    const test = TEST.exec(line)
    const head = FILE.exec(line)?.[1]
    const count = COUNT.exec(line)

    if (test !== null) {
      const one = { file, name: test[2] ?? '' }

      tests.push(one)
      detail = undefined

      if (test[1] === 'pass') passed++
      else failures.push({ ...one, detail: '', late: false }), (detail = [])
    } else if (head !== undefined) {
      file = head.replace(/\\/g, '/')
      detail = undefined
    } else if (detail !== undefined && line.startsWith('  ')) {
      detail.push(line.slice(2))
    } else if (count !== null) {
      counts[count[2] === 'pass' ? 'pass' : 'fail'] = Number(count[1])
    }

    const failure = failures[failures.length - 1]

    if (detail !== undefined && failure !== undefined) {
      failure.detail = detail.join('\n').trimEnd()
      failure.late = LATE.test(failure.detail)
    }
  }

  return last && counts.pass === passed && counts.fail === failures.length ? { tests, failures } : undefined
}

/** The last test file whose name was printed; undefined when none was. A suite that hangs hangs in that file, or in the one after it. */
export function lastFile(stdout: string): string | undefined {
  return printed(stdout)
    .flatMap(line => FILE.exec(line)?.[1] ?? [])
    .pop()
}

function same(a: TestName, b: TestName): boolean {
  return a.file === b.file && a.name === b.name
}

/** The failures of `suite` that `known`, another run or another version, does not have. */
export function newFailures(suite: Suite, known: TestName[]): TestFailure[] {
  return suite.failures.filter(one => !known.some(other => same(one, other)))
}

/** Two runs of one version: what failed in both. A test that failed once and passed once was late, not wrong. */
export function failedTwice(first: Suite, second: Suite): Suite {
  return { tests: second.tests, failures: second.failures.filter(one => first.failures.some(other => same(one, other))) }
}

/** The tests of `list` that have none of the same name in `other`; a name that stands there twice is there twice. */
function without(list: TestName[], other: TestName[]): TestName[] {
  const left = new Map<string, number>()

  for (const { name } of other) left.set(name, (left.get(name) ?? 0) + 1)

  return list.filter(({ name }) => {
    const n = left.get(name) ?? 0

    if (n > 0) left.set(name, n - 1)

    return n === 0
  })
}

/** Two names in one file that share this much of their words are one test that was renamed. */
const RENAMED = 2 / 3

/** How much two names share: of the words and figures of the longer one, the part that stands in both. Without the groups a test stands in, which all its neighbours share. */
function likeness(a: string, b: string): number {
  const [one, other] = [a, b].map(name => new Set((name.split(' > ').at(-1) ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []))

  return one === undefined || other === undefined ? 0 : [...one].filter(word => other.has(word)).length / Math.max(1, one.size, other.size)
}

/**
 * How many tests of `before` are not in `after`. Told by the name, so that a test that moved to another file is not
 * counted, and by how often a name stands there. A test whose name changed with what it tests ("under the tag pane-5",
 * now pane-6) is still there: each test that is gone is paired with the likest new one of its file. All six tests that
 * the first two changes of a real model "removed" were such ones.
 */
export function removedTests(before: TestName[], after: TestName[]): number {
  const [gone, added] = [without(before, after), without(after, before)]
  const pairs = gone
    .flatMap((old, i) => added.flatMap((one, j) => (one.file === old.file ? [{ i, j, share: likeness(old.name, one.name) }] : [])))
    .filter(pair => pair.share >= RENAMED)
    .sort((a, b) => b.share - a.share)
  const [renamed, taken] = [new Set<number>(), new Set<number>()]

  for (const { i, j } of pairs) {
    if (renamed.has(i) || taken.has(j)) continue

    renamed.add(i)
    taken.add(j)
  }

  return gone.length - renamed.size
}

/** The most characters of a refusal's list of failing tests, and of one test's detail in it. */
const FAILURES_CHARS = 4000
const DETAIL_CHARS = 1200

/** The failing tests with their details, at most 4,000 characters; how many are left out is its last line. A long detail is cut so that the other tests find room. */
export function failuresText(failures: TestFailure[]): string {
  const share = Math.min(DETAIL_CHARS, Math.max(200, Math.floor(FAILURES_CHARS / Math.max(1, failures.length)) - 100))
  let text = ''

  for (const [at, one] of failures.entries()) {
    const block = `${text === '' ? '' : '\n'}${clip(`${one.file} > ${one.name}`, 300)}\n${one.detail === '' ? '' : `${clip(one.detail, share)}\n`}`

    // Room for the last line is kept in any case.
    if (text.length + block.length > FAILURES_CHARS - 40) return `${text}\n… and ${failures.length - at} more`

    text += block
  }

  return text.trimEnd()
}

// ---------------------------------------------------------------------------------------------------------------
// What is kept of a run (`<home>/.crew/checked/<tree id>.json`)
// ---------------------------------------------------------------------------------------------------------------

/**
 * What the tests said about one version on this computer. `claude`: the Claude Code they ran on, as it names itself.
 * A failure that came with an update of Claude Code would otherwise be put on the next change, because the version
 * before had passed under the old one.
 */
export type Kept = { v: 1; at: number; claude: string; pass: number; fail: number; tests: Record<string, string[]>; failed: Record<string, string[]> }

function byFile(tests: TestName[]): Record<string, string[]> {
  const files = new Map<string, string[]>()

  for (const { file, name } of tests) files.set(file, [...(files.get(file) ?? []), name])

  return Object.fromEntries(files)
}

function listed(value: unknown): TestName[] | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined

  const tests: TestName[] = []

  for (const [file, names] of Object.entries(value)) {
    if (!Array.isArray(names)) return undefined

    for (const name of names) {
      if (typeof name !== 'string') return undefined

      tests.push({ file, name })
    }
  }

  return tests
}

/** The text of a kept result. The details of the failures are not in it: what is compared later is the names. */
export function keptText(suite: Suite, claude: string, at: number): string {
  const kept: Kept = { v: 1, at, claude, pass: suite.tests.length - suite.failures.length, fail: suite.failures.length, tests: byFile(suite.tests), failed: byFile(suite.failures) }

  return `${JSON.stringify(kept)}\n`
}

/** A kept result as a suite. Undefined for a missing or damaged text, and for one that was made under another Claude Code than `claude`. */
export function keptOf(text: string | undefined, claude: string): Suite | undefined {
  const raw = parseJson<Partial<Kept> | null>(text)

  if (typeof raw !== 'object' || raw === null || raw.v !== 1 || raw.claude !== claude) return undefined

  const tests = listed(raw.tests)
  const failed = listed(raw.failed)

  return tests === undefined || failed === undefined ? undefined : { tests, failures: failed.map(one => ({ ...one, detail: '', late: false })) }
}

// ---------------------------------------------------------------------------------------------------------------
// The load check (`claude plugin validate --strict`)
// ---------------------------------------------------------------------------------------------------------------

const COMPLAINT_CHARS = 1500

/**
 * The lines of a failed `claude plugin validate --strict` that say what is wrong, at most 1,500 characters: each
 * block of errors and of warnings under the file it is about, with paths below `folder` written from there. A block ends
 * with an empty line. The rest of its long output (what the code calls, and what a public plugin directory would like to
 * see) decides nothing. An output without such a block is given from its start.
 */
export function complaints(output: string, folder: string): string {
  const lines = printed(output)
  const kept: string[] = []
  let about = ''
  let inside = false
  let begun = false

  for (const line of lines) {
    const head = /^Validating [^:]+: (.*)$/.exec(line)?.[1]

    if (head !== undefined) {
      about = head
      inside = false
    } else if (/^\S+ Found \d+ (?:error|warning)s?:$/.test(line)) {
      inside = true
      begun = false
      if (about !== '') kept.push(about)
      about = ''
    } else if (/^\S/.test(line) || (begun && line.trim() === '')) {
      inside = false
    } else if (inside && line.trim() !== '') {
      begun = true
      kept.push(line)
    }
  }

  const said = kept.length > 0 ? kept : lines.filter(line => line.trim() !== '')

  // The folder is a throwaway one: named in full it would send the reader to files that are gone.
  return clip(said.map(line => line.split(`${folder}/`).join('').split(`${folder}\\`).join('')).join('\n').trim(), COMPLAINT_CHARS)
}

/**
 * Whether all of a complaint is that Crew has too many files for the validator's look at the types: it reads what the
 * hooks module imports and everything in `tests/`, 8 MB at most, and warns above that. It says nothing about a change.
 */
export function tooMany(complaint: string): boolean {
  const said = complaint.split('\n').filter(line => /^\s/.test(line))

  return said.length > 0 && said.every(line => /not type-checked: .* come to more than \d+ bytes\s*$/.test(line))
}

// ---------------------------------------------------------------------------------------------------------------
// One headless start (`claude -p … --output-format stream-json`)
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a headless start showed: Crew's own tools by their bare names, and every line and status Crew put on the screen.
 * `failed`: what the command `/crew` threw. The engine gives it as the answer of the whole start, and no log and no line of
 * Crew's holds it (seen with Claude Code 2.1.358: `crew: failed: <message>`, exit code 0).
 */
export type Start = { tools: string[]; said: string[]; failed?: string }

const PLUGIN_TOOL = 'mcp__crew__'

/** The output of a headless start, one JSON object a line. A line that is none is passed over (a warning, half a line of a program that was stopped). */
export function readStart(stdout: string): Start {
  const tools = new Set<string>()
  const said: string[] = []
  let failed: string | undefined

  for (const line of clean(stdout).split('\n')) {
    const row = parseJson<{ type?: unknown; subtype?: unknown; plugin?: unknown; text?: unknown; tools?: unknown; result?: unknown } | null>(line)

    if (typeof row !== 'object' || row === null) continue
    if (row.type === 'result' && typeof row.result === 'string' && row.result.startsWith('crew: failed: ')) failed = row.result
    if (row.type !== 'system') continue

    if (row.subtype === 'init' && Array.isArray(row.tools)) {
      for (const tool of row.tools) if (typeof tool === 'string' && tool.startsWith(PLUGIN_TOOL)) tools.add(tool.slice(PLUGIN_TOOL.length))
    } else if ((row.subtype === 'ui_log' || row.subtype === 'ui_status') && row.plugin === 'crew' && typeof row.text === 'string') {
      said.push(row.text)
    }
  }

  return { tools: [...tools], said, ...(failed === undefined ? {} : { failed }) }
}

/**
 * Why a start went wrong, from the debug log Claude Code wrote of it: what Crew's code threw (`session.start hook
 * skipped: threw Error: …`), and why its office stopped (`halted: …`, which the status line cuts after 60
 * characters). Neither is on the screen: without this a version that breaks as it starts shows only that no command
 * `/crew` is there. Each line once, at most ten.
 */
export function errorsOf(log: string | undefined): string[] {
  const found = printed(log ?? '').flatMap(line => /\[ERROR\] crew: (.+)$/.exec(line)?.[1] ?? /\[crew\] \$\.ui\.log \(to debug\): crew: (halted: .+)$/.exec(line)?.[1] ?? [])

  return [...new Set(found)].slice(0, 10)
}

/**
 * The hooks of Crew that threw and were passed over, by the name of the event (`session.start`). The engine goes on
 * without them, so a start in which one threw may look good. Only the names: they are compared with those of the version
 * before, whose own words for the same fault may differ.
 */
export function threwIn(errors: string[]): string[] {
  return [...new Set(errors.flatMap(line => /^([\w.]+) hook skipped: threw /.exec(line)?.[1] ?? []))]
}

/**
 * The first line of a start that says the office does not work; undefined when none does. Judged by how a line begins
 * or by the whole of it, never by a word somewhere in it: the title of a work item is on the screen too, and
 * may hold any words. (An office that is stopped by a file it cannot read says so in a status line that is cut after
 * 60 characters, in most folders before the reason. That one is known by the books it did not write.)
 */
export function troubleOf(said: string[]): string | undefined {
  return said.find(
    line =>
      // `trouble` in src/host/host.ts: a look that could not be finished, a file that could not be written.
      /^crew: .+: /.test(line) ||
      line.startsWith('stopped: ') ||
      line.startsWith(OFFICE_ELSEWHERE) ||
      line.startsWith('claude not found') ||
      line.startsWith('no crew at ') ||
      line.startsWith('no crew.json in ') ||
      /^(?:[A-Za-z]:|[\\/]).*(?:crew|host)(?:\.bak)?\.json cannot be read$/.test(line),
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The books of the trial
// ---------------------------------------------------------------------------------------------------------------

/** What the trial's crew is made with: the trial office's folder, the program to start, how a terminal is started, and a maker of new conversation ids. */
export type TrialIds = { office: string; claude: string | null; terminal: string[] | null; next: () => string }

/**
 * The crew file of the trial office, made from a real one: the same roster, names, tags, works and policy, and nothing
 * in it that reaches out of the trial. Every member is paused, so no run is started. Every service is a custom member
 * with its desk in the trial office: no path of his repositories is left, or the office would ask git there. No limits.
 * `claudePath` names a program that is there: under the trial's empty home folder the office would look for `claude` in
 * vain where only the home folder leads to it. `terminal` is never his: a changed Crew that wants to open a window by
 * mistake is to start something harmless and not a window on his screen.
 *
 * `renamed`: each conversation id of the real crew and the new one it has here. All of them are new, not only the two
 * that are started: an office ends processes that carry the id of one of its members, and it finds them on the whole
 * computer.
 */
export function trialBooks(crew: CrewFile, ids: TrialIds): { crew: CrewFile; renamed: Record<string, string> } {
  const renamed: Record<string, string> = {}
  const fresh = (id: string): string => {
    const made = ids.next()

    // Only an id of the engine's own form is put in place of another in the books' text: a word a hand edit left
    // there may stand in that text for something else.
    if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) renamed[id] = made

    return made
  }
  const { limit: _limit, ...manager } = crew.manager

  return {
    crew: {
      ...crew,
      manager: { ...manager, sessionId: fresh(crew.manager.sessionId) },
      defaults: { service: { ...crew.defaults.service, limit: null }, custom: { ...crew.defaults.custom, limit: null } },
      claudePath: ids.claude,
      terminal: ids.terminal,
      members: crew.members.map((member): Member => {
        const { source: _source, owns: _owns, base: _base, bring: _bring, worktree: _worktree, tree: _tree, ...rest } = member
        const { limit: _own, ...settings } = member.settings

        return { ...rest, kind: 'custom', root: memberDir(ids.office, member.name), sessionId: fresh(member.sessionId), paused: true, job: member.job ?? member.name, settings }
      }),
    },
    renamed,
  }
}

type Raw = Record<string, unknown>

function raw(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

/**
 * The text of host.json or ledger.json for the trial office: as it is on disk, every field that this version does not
 * know included, with the conversation ids of `trialBooks`. Of host.json also: no run and no compaction in progress, no
 * window, and no mail that waits for the main session (the office would hand it to the model at once, and what a
 * headless start does with a prompt that comes in while it ends is a matter of milliseconds). A text that is no JSON
 * object is given back as it is: whether the office can read it is what the trial finds out.
 */
export function trialText(text: string, renamed: Record<string, string>): string {
  const books = raw(parseJson<unknown>(text))

  if (books === undefined) return text

  if (raw(books.ledger) !== undefined) {
    const { manager: _manager, ...pending } = raw(books.pending) ?? {}

    Object.assign(books, { pending, outgoing: {}, inflight: {}, windows: {}, compacting: [] })
  }

  let made = JSON.stringify(books)

  for (const [old, id] of Object.entries(renamed)) made = made.split(old).join(id)

  return `${made}\n`
}

/**
 * The counter of each outbox, as the ledger in a host.json (or a ledger.json) names it. The trial office has no
 * outboxes of its own yet, and an office that numbers its mail from 1 again takes in none of it (its cursor stands
 * higher): it would write the same notice again and again, and say so.
 */
export function trialCounters(text: string): Record<string, number> {
  const books = raw(parseJson<unknown>(text))
  const seq = raw((raw(books?.ledger) ?? books)?.seq) ?? {}

  return Object.fromEntries(Object.entries(seq).filter((one): one is [string, number] => typeof one[1] === 'number' && Number.isSafeInteger(one[1]) && one[1] > 0))
}

// ---------------------------------------------------------------------------------------------------------------
// The run of the launcher
// ---------------------------------------------------------------------------------------------------------------

/**
 * A script that stands in for `claude` while the trial office's launcher is run: it answers `--version` with `said`, and
 * at its first other start it writes the folder it was started in and its arguments into `started.txt` beside itself.
 * It ends with 0 in any case, so that the launcher makes no second try. A cmd file has CRLF line ends.
 *
 * not run: the Windows text was never run on Windows.
 */
export function standInText(platform: Platform, said: string): string {
  // What stands in a script unquoted is a version and nothing else.
  const version = said.replace(/[^\w.() +-]/g, '')

  if (platform !== 'windows') {
    return ['#!/bin/sh', `if [ "$1" = --version ]; then echo '${version}'; exit 0; fi`, 'out="$(dirname "$0")/started.txt"', `[ -e "$out" ] || { pwd -P; printf '%s\\n' "$@"; } > "$out"`, 'exit 0'].map(line => `${line}\n`).join('')
  }

  return [
    '@echo off',
    'if "%~1"=="--version" goto version',
    'if exist "%~dp0started.txt" exit /b 0',
    // The arguments as they were typed: cmd has no way to write each on a line of its own without changing some.
    '>"%~dp0started.txt" echo "%CD%"',
    '>>"%~dp0started.txt" echo %*',
    'exit /b 0',
    ':version',
    `echo ${version}`,
    'exit /b 0',
  ].map(line => `${line}\r\n`).join('')
}

/** What the stand-in wrote down; undefined when it was not started. */
export function startedOf(text: string | undefined, platform: Platform): { folder: string; args: string[] } | undefined {
  const [folder, ...rest] = (text ?? '').replace(/\n$/, '').split('\n')

  if (folder === undefined || folder === '') return undefined
  if (platform !== 'windows') return { folder, args: rest }

  const bare = (word: string): string => word.replace(/"/g, '')

  return { folder: bare(folder), args: (rest.join(' ').match(/(?:"[^"]*"|[^\s"])+/g) ?? []).map(bare) }
}

// ---------------------------------------------------------------------------------------------------------------
// The throwaway folder
// ---------------------------------------------------------------------------------------------------------------

/**
 * The name of a new throwaway folder below `<home>/.crew/trial`: when it was made, and four letters by chance. The time
 * is in the name because a listing gives a folder none. Lower-case letters, digits and one `-` only: the name is an
 * argument of Windows' own `rmdir`, and a longer one would cost room in the paths below it.
 */
export function trialName(now: number, chance: string): string {
  return `${Math.max(0, Math.floor(now)).toString(36)}-${chance.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4).padEnd(4, '0')}`
}

/** When a throwaway folder was made, by its name; undefined for a name that `trialName` did not make. */
export function trialTime(name: string): number | undefined {
  const time = /^([0-9a-z]{8,9})-[0-9a-z]{4}$/.exec(name)?.[1]

  return time === undefined ? undefined : Number.parseInt(time, 36)
}
