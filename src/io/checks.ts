// The checks a changed Crew goes through before it goes live, run on this computer: it loads (`claude plugin
// validate --strict`), it takes hold of a throwaway office made from this office's own books, the version before can
// still read those books afterwards, and its tests pass. What the outputs mean and every word of a refusal's list is
// src/core/suite.ts.
//
// Everything happens in a folder of its own below `<home>/.crew/trial/`, on versions written out from the store and in
// the arrangement in which they go live. Crew's own folder, the office and the member's copy are not touched. A
// throwaway start has its own home folder and its own settings folder, reaches no model and costs nothing.
//
// Run on macOS with Claude Code 2.1.355, against the real program: from a command of a mod, through the engine's own
// calls, and through a `Sys` written for Node. A change that is good, one that is broken in each of the steps, and
// a test that never ends.
//
// not run: nothing of this file ever ran on Windows. That holds for the starts (that `USERPROFILE` and `HOME` alone
// give Claude Code another home folder there), for the run of the launcher with its stand-in `claude.cmd`, for the way
// out for a folder that does not go away (`rmdir`), for the end of a process that a stopped suite left running, and for
// the form in which the runner names a test file there.

import { launchArgv } from '../core/config'
import { basename, isUnder, join, key, resolve } from '../core/paths'
import { complaints, errorsOf, failedTwice, failuresText, keptOf, keptText, lastFile, newFailures, readStart, readSuite, removedTests, standInText, startedOf, threwIn, tooMany, trialBooks, trialCounters, trialName, trialText, trialTime, troubleOf } from '../core/suite'
import type { Suite } from '../core/suite'
import { emptySync } from '../core/sync'
import { clean, clip, firstLine, uuid } from '../core/text'
import type { CrewFile, Platform, Sys } from '../core/types'
import { launcherFile } from '../core/window'
import { isWindowsHome } from './claude'
import { loadCrew, loadHost, officePaths, saveCrew, saveModules } from './office'
import { end as endAll } from './procs'
import { writeSync } from './refs'
import { platformOf, writeScript } from './window'

/** One version: its commit in the store, and the id of its tree (two commits with the same files have the same one). */
export type Version = { commit: string; tree: string }

/** Writes a version's files into a folder; undefined when done, else the reason (`fill` of the store's code). */
export type Fill = (commit: string, folder: string) => Promise<string | undefined>

export type BaselineInput = {
  /** `<home>/.crew`. */
  home: string
  fill: Fill
  /** The version that is live now. */
  base: Version
  /** Which step begins, as a short label (`tests`, `trial 2 of 4`): what a pane or a status line shows. */
  progress?: (line: string) => void
}

export type CheckInput = BaselineInput & {
  /** The changed version. */
  next: Version
  /** This office's own books: its crew file as the office holds it, and the texts of host.json and ledger.json as they are on disk. */
  books: { crew: CrewFile; host?: string; ledger?: string }
  /** The name of the member that changes Crew, in that crew file. */
  dev: string
}

/**
 * `removed`: how many tests of the version before the changed one no longer has. `known`: how many faults were passed
 * over because the version before has them on this computer too (each failing test, the load check, the trial).
 */
export type CheckEnd = { removed: number; known: number } | { refused: string }

export type Checks = {
  check: (input: CheckInput) => Promise<CheckEnd>
  baseline: (input: BaselineInput) => Promise<void>
}

const VALIDATE_MS = 120_000
const START_MS = 60_000
/** The launcher starts a program that ends at once. */
const LAUNCHER_MS = 20_000
/** The longest the engine lets a command run that is waited for; the suite takes a minute or two. */
const SUITE_MS = 600_000
/** How often a running command's time is looked at. */
const LOOK_MS = 1000
/** How long a command that was stopped is waited for: a process of its own that lives on may hold its output open for good. */
const STOPPED_MS = 5000

/** A throwaway folder this old was left behind: a check that takes every step twice and to its limit is done before. */
const LEFT_MS = 3_600_000
/** How many results are kept, the one of the version before among them. */
const KEPT = 6
/** The deepest a folder is followed down when it is removed; nothing Crew or Claude Code writes comes near. */
const DEEPEST = 64

/** No seat: what is started here is nobody's run, whoever started the check (a member's session carries its own mark). */
const NO_SEAT = { CREW_SEAT: '', CREW_OFFICE: '', CREW_RUN: '', CREW_CHANGE: '', CREW_KIT: '' }

/**
 * The environment of the two commands that read a version (`plugin validate`, `plugin test`). They need nobody's settings,
 * and every start of Claude Code writes into its settings folder: that one is in the throwaway folder too.
 */
function toolEnv(root: string): Record<string, string> {
  return { ...NO_SEAT, CLAUDE_CONFIG_DIR: join(root, 'cfg') }
}

/**
 * Waits for work that something else in this session began. The engine gives the code behind a tool call a few seconds
 * of its own (measured: 40; its declarations say 10 for other builds) and ends the call when they are used up. Its
 * clock stands still while a command of that code runs, not while the code only waits, and a timer counts as waiting.
 * The tests of the version before take longer than that, so a command that sleeps runs beside the wait.
 *
 * not run: the command for Windows.
 */
async function waited(sys: Sys, home: string, work: Promise<unknown>): Promise<void> {
  const sleep = isWindowsHome(home) ? ['powershell', '-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Seconds 5'] : ['sleep', '5']
  let over = false
  const end = work.then(() => {
    over = true
  })

  while (!over) {
    const from = await sys.now()
    const slept = await Promise.race([end, sys.exec(sleep, { timeoutMs: 20_000 })])

    // Without such a command there is only the plain wait.
    if (!over && (slept?.code !== 0 || (await sys.now()) - from < LOOK_MS)) return end
  }
}

/** How a command ended. `late`: it was stopped at its limit; what it had printed by then is there. `code` is -1 for one that could not start. */
type Ran = { code: number | null; stdout: string; stderr: string; late: boolean }

/** A suite that came to its end, or why there is none (`late`: it ran into its limit). */
type SuiteEnd = { suite: Suite } | { why: string; late: boolean }

/**
 * The trial office. `live`: its live folder, which the starts load and the launcher looks for. `standIn`: the program
 * that takes the place of `claude` when the launcher is run; undefined where none can be started.
 */
type Trial = { root: string; office: string; live: string; crew: CrewFile; dev: string; standIn: { platform: Platform; started: string } | undefined }

/** What a start of the office showed that the next ones are held against. */
type Opened = { tools: string[]; seats: string[]; threw: string[] }

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The folder name of a version, as in the live folder: the first 12 digits of its commit. */
function idOf(version: Version): string {
  return version.commit.slice(0, 12)
}

/**
 * Removes a throwaway folder with everything in it: `path` lies below `<home>/trial/`, and any other path is refused.
 * False when something of it is left. Links are removed and never followed. Never rejects.
 *
 * Exported for whoever puts another throwaway folder there (`trialFolder`).
 */
export async function dropTrial(sys: Sys, home: string, path: string): Promise<boolean> {
  const trial = join(home, 'trial')

  // One step below it, by whole names: not the folder itself, and no path that climbs out of it.
  if (key(path) !== key(join(trial, basename(path))) || key(path) === key(trial) || !isUnder(trial, path)) return false

  // A listing names a link `other`, whatever it leads to, so only real folders are gone into.
  const drop = async (at: string, depth: number): Promise<void> => {
    for (const entry of depth < DEEPEST ? await sys.list(at) : []) {
      if (entry.kind === 'dir') await drop(join(at, entry.name), depth + 1)
      else await sys.remove(join(at, entry.name))
    }

    await sys.remove(at)
  }

  try {
    await drop(path, 0)

    if ((await sys.real(path)) === undefined) return true

    // Windows refuses to remove a read-only file (git writes its objects like that); its own command does not. It is
    // started in the folder above, so that all it is told is a name of letters and digits: cmd would read a `&` or a
    // `%` of the home folder's path as something else.
    //
    // not run: never on Windows.
    if (isWindowsHome(home) && /^[A-Za-z0-9-]+$/.test(basename(path))) await sys.exec(['cmd', '/d', '/c', 'rmdir', '/s', '/q', basename(path)], { cwd: trial, timeoutMs: 60_000 })

    return (await sys.real(path)) === undefined
  } catch (error) {
    sys.log(`checks: ${path} was not removed: ${reason(error)}`)

    return false
  }
}

/** The path of a new throwaway folder, `<home>/trial/<time and chance>`; nothing is made. Only a folder with such a name is found again and removed when it was left behind. */
export async function trialFolder(sys: Sys, home: string): Promise<string> {
  return join(home, 'trial', trialName(await sys.now(), uuid()))
}

/**
 * Ends every process that has the name of this throwaway folder in its command line or its environment. The runner
 * starts a process of its own for the test files, and stopping the runner does not stop it: seen on macOS, a test
 * that never gives the processor back ran on at full load with nobody left to end it. Never rejects.
 */
async function endIn(sys: Sys, root: string): Promise<void> {
  const name = basename(root)

  if (trialTime(name) === undefined) return

  if (isWindowsHome(root)) {
    // Windows shows the command line alone, and that is where the runner names the file.
    //
    // not run: never on Windows.
    await sys.exec(['powershell', '-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${name}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`], { timeoutMs: 20_000 })

    return
  }

  const out = await sys.exec(['ps', 'axeww', '-o', 'pid=,command='], { timeoutMs: 5000 })
  const pids = out.stdout.split('\n').flatMap(line => (line.includes(name) ? [Number(/^\s*(\d+)\s/.exec(line)?.[1])] : []))

  await endAll(sys, pids)
}

/** Removes the throwaway folders that a check left behind more than an hour ago (its session was closed, the computer went down). */
async function dropLeft(sys: Sys, home: string): Promise<void> {
  const now = await sys.now()

  for (const entry of await sys.list(join(home, 'trial'))) {
    const at = entry.kind === 'dir' ? trialTime(entry.name) : undefined

    if (at === undefined || now - at <= LEFT_MS) continue

    await endIn(sys, join(home, 'trial', entry.name))
    await dropTrial(sys, home, join(home, 'trial', entry.name))
  }
}

/**
 * The checks. `claude`: the program as argv prefix (`resolveClaude`).
 *
 * `check` answers whether `next` may go live. Refused, with a text for the model that made the change (what is wrong,
 * and what was seen), when: a version cannot be written out; `next` does not pass `claude plugin validate --strict`;
 * the office does not work on the changed Crew, or no longer on the present one after it; the file that opens the crew,
 * as the changed Crew writes it, does not open it; the suite does not come to its end; a test fails. A fault that
 * `base` has on this computer too is passed over and counted in `known`; so is the whole trial where `base` itself
 * cannot do one, the run of the launcher where that of `base` fails or no stand-in for `claude` can be started, and the
 * last start where the crew file has no member `dev`. Never rejects. Measured on macOS: 40 s, and 70 s when the tests
 * of `base` have to be run too.
 *
 * `baseline` makes the result `check` compares with, ahead of time: it runs the suite of `base` unless its result is
 * kept already. Meant to be started, not awaited, when work on a change begins. A `check` that comes meanwhile waits
 * for it. Resolves when the result is there or cannot be had (then `check` tries again itself, unless the suite ran
 * into its limit). Never rejects.
 *
 * One pair of these for one session: a baseline that is on its way is known to the `check` of the same pair only.
 */
export function checksOf(sys: Sys, claude: string[]): Checks {
  // The suites of `base` that are running or could not finish in this session, by tree.
  const baselines = new Map<string, Promise<SuiteEnd>>()

  /**
   * Runs a command to its end or its limit. Through `spawn` and not `exec`: a command `exec` stops at its limit
   * answers nothing of what it had printed, and which file a suite hangs in is all there is to say then. `root`: the
   * throwaway folder it works in.
   */
  async function ran(root: string, argv: string[], cwd: string, env: Record<string, string>, limit: number): Promise<Ran> {
    const child = sys.spawn({ argv, cwd, env, input: '' })
    const from = await sys.now()
    let stdout = ''
    let stderr = ''
    let ended: number | null | undefined
    let late = false

    const read = (async () => {
      for await (const chunk of child.chunks) {
        if (chunk.stream === 'stdout') stdout += chunk.text
        else stderr += chunk.text
      }
    })()
    const exit = child.exit.then(({ code }) => {
      ended = code
    })

    // In short waits: one wait over the whole limit would still stand in the engine when the command is long over.
    while (ended === undefined && !late) {
      await Promise.race([exit, sys.sleep(LOOK_MS)])

      if (ended === undefined && (await sys.now()) - from >= limit) {
        late = true
        child.stop()
        await endIn(sys, root)
      }
    }

    const over = Promise.all([exit, read])

    if (late) await Promise.race([over, sys.sleep(STOPPED_MS)])
    else await over

    return { code: ended ?? null, stdout, stderr, late }
  }

  /** What Claude Code calls itself; '' when it does not say. Asked each time: it is updated on the disk while an office is open. */
  async function claudeVersion(): Promise<string> {
    const end = await sys.exec([...claude, '--version'], { timeoutMs: 10_000 })

    return end.code === 0 ? firstLine(end.stdout) : ''
  }

  function resultFile(home: string, tree: string): string {
    return join(home, 'checked', `${tree}.json`)
  }

  async function kept(home: string, version: Version): Promise<Suite | undefined> {
    return keptOf(await sys.read(resultFile(home, version.tree)), await claudeVersion())
  }

  /** Keeps a result, and the six newest in all; `stays`: a tree whose result is not removed however old it is. A disk that refuses costs a run of the suite later, no more. */
  async function keep(home: string, of: Version, suite: Suite, stays: string): Promise<void> {
    try {
      await sys.write(resultFile(home, of.tree), keptText(suite, await claudeVersion(), await sys.now()))

      const spared = [`${of.tree}.json`, `${stays}.json`]
      const files = (await sys.list(join(home, 'checked'))).filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
      const others = files.filter(entry => !spared.includes(entry.name)).sort((a, b) => b.mtimeMs - a.mtimeMs)

      for (const entry of others.slice(Math.max(0, KEPT - (files.length - others.length)))) await sys.remove(join(home, 'checked', entry.name))
    } catch (error) {
      sys.log(`checks: the result was not kept: ${reason(error)}`)
    }
  }

  /** One run of the suite in a version's folder. */
  async function suiteOnce(root: string, folder: string): Promise<SuiteEnd> {
    const end = await ran(root, [...claude, 'plugin', 'test', '.'], folder, toolEnv(root), SUITE_MS)
    const suite = end.late ? undefined : readSuite(end.stdout)

    // The runner ends with 0 exactly when every test passed. Where its end and its text do not agree, neither is believed.
    if (suite !== undefined && (end.code === 0) === (suite.failures.length === 0)) return { suite }

    const file = lastFile(end.stdout)
    const how = end.late ? `were stopped after ${SUITE_MS / 60_000} minutes` : end.code === -1 ? 'could not be started' : `did not come to their end (exit code ${end.code ?? 'none'})`
    const said = clip(end.stderr.trim(), 600)

    return { why: `The tests ${how}${file === undefined ? '' : `; the last file that was printed is ${file}: look there and in the file after it`}.${said === '' ? '' : `\n${said}`}`, late: end.late }
  }

  /**
   * The suite of a version, as it counts: a test that ran out of its time (a computer with other work to do makes good
   * tests late) gets a second run of the whole suite, and what failed in both stays. For the changed version `known`
   * answers what the version before fails in, asked only when something failed; the second run is made when every new
   * failure is a late one, since any other refuses the change at once. For the version before (no `known`) it is made
   * as soon as one is late: a failure put on its list by mistake would let every later change break that test.
   */
  async function suiteOf(root: string, folder: string, again: () => void, known?: () => Promise<Suite['failures']>): Promise<SuiteEnd> {
    const first = await suiteOnce(root, folder)

    if (!('suite' in first) || first.suite.failures.length === 0) return first

    const fresh = known === undefined ? first.suite.failures : newFailures(first.suite, await known())
    const late = fresh.filter(one => one.late)

    if (late.length === 0 || (known !== undefined && late.length < fresh.length)) return first

    again()

    const second = await suiteOnce(root, folder)

    return 'suite' in second ? { suite: failedTwice(first.suite, second.suite) } : second
  }

  /**
   * The suite of a version, run in a folder of its own that lies in no live folder. Crew asks where it was loaded from
   * (its launcher names that folder), so a test may end differently there: the two versions are compared at the same
   * kind of place, the one the member's clone is too. `root`: the throwaway folder.
   */
  async function suiteAt(root: string, fill: Fill, of: Version, again: () => void, known?: () => Promise<Suite['failures']>): Promise<SuiteEnd> {
    const folder = join(root, 'v', idOf(of))
    const unfilled = await fill(of.commit, folder)

    return unfilled === undefined ? suiteOf(root, folder, again, known) : { why: `The files could not be written out: ${unfilled}`, late: false }
  }

  /** The result of `base`: the kept one, the one that is being made, or a new one. `there`: a throwaway folder that is there already; without it one is made for this. */
  function baseSuite(input: BaselineInput, there?: string): Promise<SuiteEnd> {
    const { home, base, progress } = input
    const running = baselines.get(base.tree)

    if (running !== undefined) return running

    const made = (async (): Promise<SuiteEnd> => {
      const had = await kept(home, base)

      if (had !== undefined) return { suite: had }

      const run = async (root: string): Promise<SuiteEnd> => {
        progress?.('tests of the version before')

        const end = await suiteAt(root, input.fill, base, () => progress?.('tests of the version before, again'))

        if ('suite' in end) await keep(home, base, end.suite, base.tree)

        return end
      }

      if (there !== undefined) return run(there)

      const root = await trialFolder(sys, home)

      try {
        return await run(root)
      } finally {
        await dropTrial(sys, home, root)
      }
    })().catch((error): SuiteEnd => ({ why: reason(error), late: false }))

    baselines.set(base.tree, made)
    // Kept on disk, it is read from there. A suite that ran into its limit would do so again: that one is remembered.
    void made.then(end => {
      if ('suite' in end || !end.late) baselines.delete(base.tree)
    })

    return made
  }

  /**
   * `claude plugin validate --strict` in a version's folder: undefined when it passes, else what it complains about. It
   * gives its look at the types a minute and warns when that was too short, which a busy computer does to good code
   * (measured: eight of them at once): that one gets a second run.
   */
  async function invalid(root: string, folder: string, again = false): Promise<string | undefined> {
    const end = await ran(root, [...claude, 'plugin', 'validate', '--strict', '.'], folder, toolEnv(root), VALIDATE_MS)

    if (end.code === 0) return undefined
    if (end.late) return `It did not answer within ${VALIDATE_MS / 60_000} minutes.`
    if (!again && /not type-checked: .*ran past its limit/.test(`${end.stdout}\n${end.stderr}`)) return invalid(root, folder, true)

    return complaints(`${end.stdout}\n${end.stderr}`, folder)
  }

  /** The environment of a start in the trial: a home and settings of its own, no way to a model, none of Crew's variables. */
  function trialEnv(root: string): Record<string, string> {
    return {
      ...NO_SEAT,
      HOME: join(root, 'home'),
      USERPROFILE: join(root, 'home'),
      CLAUDE_CONFIG_DIR: join(root, 'cfg'),
      // A port nothing listens on: should a start ever ask a model, it fails at once and costs nothing.
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
      CLAUDE_CODE_MAX_RETRIES: '0',
      CLAUDE_CODE_USE_BEDROCK: '',
      CLAUDE_CODE_USE_VERTEX: '',
      CLAUDE_CODE_USE_FOUNDRY: '',
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      ALL_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      all_proxy: '',
    }
  }

  /**
   * The program that takes the place of `claude` in the trial office: it answers `--version` as the real one does (by
   * that an office knows it), and at any other start it writes down where and with what it was started, and ends.
   * Undefined where it cannot be made or started: the office then gets the real program, and its launcher is not run.
   */
  async function makeStandIn(folder: string): Promise<{ program: string; platform: Platform; started: string } | undefined> {
    const platform = await platformOf(sys)

    if (platform === undefined) return undefined

    const program = join(folder, platform === 'windows' ? 'claude.cmd' : 'claude')
    const said = await claudeVersion()

    try {
      await writeScript(sys, program, standInText(platform, said), platform)
    } catch (error) {
      sys.log(`checks: no stand-in for the launcher: ${reason(error)}`)

      return undefined
    }

    // Asked as the office will ask it (`resolveClaude`). A system that does not start such a file directly answers here.
    const end = await sys.exec([program, '--version'], { timeoutMs: 5000 })

    return end.code === 0 && said !== '' && firstLine(end.stdout) === said ? { program, platform, started: join(folder, 'started.txt') } : undefined
  }

  /** The throwaway office: this office's books, made harmless, and the folders the sessions start in. */
  async function makeOffice(root: string, input: CheckInput): Promise<Trial> {
    // The office finds its own folder by its real path; the desks in its books are spelled the same way from the start.
    const real = (await sys.real(root))?.path ?? root
    const office = join(real, 'office')
    const paths = officePaths(office)
    const standIn = await makeStandIn(join(real, 'stand-in'))
    const { crew, renamed } = trialBooks(input.books.crew, { office, claude: standIn?.program ?? (claude.length === 1 ? (claude[0] ?? null) : null), terminal: standIn === undefined ? null : [standIn.program], next: uuid })
    const { host, ledger } = input.books

    // Who stands under which submanager is a file of its own, and part of what the changed Crew has to work on.
    if (crew.modules !== undefined) await saveModules(sys, office, crew.modules)
    await saveCrew(sys, office, crew)
    if (host !== undefined) await sys.write(paths.hostFile, trialText(host, renamed))
    if (ledger !== undefined) await sys.write(paths.ledger, trialText(ledger, renamed))
    for (const [owner, n] of Object.entries(trialCounters(host ?? ledger ?? ''))) await sys.write(paths.seq(owner), `${JSON.stringify({ n })}\n`)
    // The office's own fetches are off: there is nothing to fetch, and a start asks nothing of the network.
    await writeSync(sys, office, { ...emptySync(), fetch: false })

    // There is no call that makes a folder; one is there once it holds a file.
    for (const folder of [join(office, 'manager'), join(root, 'home'), join(root, 'cfg'), ...crew.members.map(member => paths.member(member.name))]) await sys.write(join(folder, '.keep'), '')

    return { root, office, live: join(office, '.crew', 'live'), crew, dev: input.dev, standIn }
  }

  /**
   * The sign of life of the office that ran last is taken away, or the next start would hold itself for a second
   * terminal. An office that ends in good order does it itself; one that was stopped does not.
   */
  async function forgetOffice(root: string): Promise<void> {
    const registry = join(root, 'home', '.crew', 'registry')
    // Where a Crew without the registry keeps the same rows: the engine's store of the plugin.
    const store = join(root, 'cfg', 'plugins', 'store')

    for (const entry of await sys.list(registry)) if (entry.name.startsWith('office-')) await sys.remove(join(registry, entry.name))
    for (const entry of await sys.list(store)) if (entry.name.startsWith('crew')) await sys.remove(join(store, entry.name))
  }

  /** Points the trial's live folder at a version and starts it there once. */
  async function start(trial: Trial, version: Version, prompt: string, cwd: string, flags: string[], env: Record<string, string>): Promise<Ran & { errors: string[] }> {
    const { live } = trial
    const log = join(trial.root, 'start.log')

    await forgetOffice(trial.root)
    await sys.write(join(live, 'hooks', 'hooks.json'), `${JSON.stringify({ modules: [`../v/${idOf(version)}/hooks/register.tsx`] })}\n`)

    // The log is added to, never begun anew.
    await sys.remove(log)

    const end = await ran(trial.root, [...claude, '-p', prompt, ...flags, '--output-format', 'stream-json', '--verbose', '--plugin-dir', live, '--no-session-persistence', '--debug-file', log], cwd, { ...trialEnv(trial.root), ...env }, START_MS)

    return { ...end, errors: errorsOf(await sys.read(log)) }
  }

  /** What a start showed that speaks against it: its end, a tool that is not there, a line that says the office does not work. Undefined when nothing does. */
  function faultOf(end: Ran & { errors: string[] }, needs: string[]): string | undefined {
    const { tools, said, failed } = readStart(end.stdout)
    const trouble = troubleOf(said)
    const missing = needs.filter(name => !tools.includes(name))
    const what =
      end.late ? `it did not end within ${START_MS / 1000} seconds`
      : end.code === -1 ? 'it could not be started'
      : tools.length === 0 && said.length === 0 ? `Crew did not start: none of its tools is there${failed === undefined ? ' and it printed no line' : ''}`
      : trouble !== undefined ? `it says: ${firstLine(trouble, 300)}`
      : end.code !== 0 ? `it ended with exit code ${end.code ?? 'none'}`
      : missing.length > 0 ? `it has no tool ${missing.map(name => `\`${name}\``).join(', ')}`
      : undefined

    return what === undefined ? undefined : withSeen(what, end)
  }

  /** A hook of Crew that threw in this start and is not among `known`, those that throw in the version before too. */
  function threwAnew(end: Ran & { errors: string[] }, known: string[]): string | undefined {
    const [hook] = threwIn(end.errors).filter(name => !known.includes(name))

    return hook === undefined ? undefined : withSeen(`its hook on ${hook} threw`, end)
  }

  /** A fault with what the start left to read: Crew's lines, its errors, and what the program itself complained about. */
  function withSeen(what: string, end: Ran & { errors: string[] }): string {
    const { said, failed = '' } = readStart(end.stdout)
    const seen = [...said, failed, ...end.errors, ...end.stderr.split('\n')].filter(line => line.trim() !== '').join('\n')

    return `${what}.${seen === '' ? '' : `\nWhat it said:\n${clip(clean(seen), 1200)}`}`
  }

  /** One start of the office with `/crew open`, and whether the office worked. `like`: the start of the version before it is held against: the seats the books held then, and the hooks that threw. */
  async function openOnce(trial: Trial, version: Version, needs: string[], like?: Opened): Promise<Opened & { fault?: string }> {
    const before = await loadHost(sys, trial.office)
    // By `..`, not by the folder's path: the session starts one folder below it, and no path has to be quoted for the command.
    const end = await start(trial, version, '/crew open ..', join(trial.office, 'manager'), [], {})
    const shown = readStart(end.stdout)
    const opened: Opened = { tools: shown.tools, seats: like?.seats ?? [], threw: threwIn(end.errors) }
    const said = (what: string): Opened & { fault: string } => ({ ...opened, fault: withSeen(what, end) })
    const fault = faultOf(end, needs) ?? (like === undefined ? undefined : threwAnew(end, like.threw))

    if (fault !== undefined) return { ...opened, fault }

    const crew = await loadCrew(sys, trial.office)
    const host = await loadHost(sys, trial.office)

    if (crew.state !== 'ok') return said(crew.state === 'broken' ? `it left a ${basename(crew.path)} that the present Crew cannot read` : 'crew.json is gone after it')
    if (host.state !== 'ok') return said(host.state === 'broken' ? `it left a ${basename(host.path)} that the present Crew cannot read` : 'it wrote no host.json')
    // The time stands in the books themselves: the same text written again, or a file that was touched, is no new one.
    if (before.state === 'ok' && host.host.ledger.at <= before.host.ledger.at) return said('it did not write host.json anew')

    const lost = trial.crew.members.map(member => member.name).filter(name => !crew.crew.members.some(member => member.name === name))
    const unbooked = opened.seats.filter(name => host.host.seats[name] === undefined)

    if (lost.length > 0) return said(`crew.json, as the present Crew reads it, no longer holds ${lost.join(', ')}`)
    if (unbooked.length > 0) return said(`host.json, as the present Crew reads it, no longer holds the figures of ${unbooked.join(', ')}`)

    return { ...opened, seats: Object.keys(host.host.seats) }
  }

  /**
   * Runs the launcher the last start wrote, as a double click on it does, with the stand-in in the place of `claude`:
   * undefined when it opens the manager's conversation in its folder with the live folder's Crew, else what is wrong.
   * The file is taken away afterwards, so that what the next start is judged by is its own.
   *
   * Not from the office folder where the system starts it elsewhere: Terminal on macOS begins in the home folder.
   */
  async function launcherFault(trial: Trial, by: { platform: Platform; started: string }): Promise<string | undefined> {
    const { office, live, root } = trial
    const { platform, started } = by
    const name = launcherFile(trial.crew.product, platform)
    const path = join(office, name)
    const loaded = await loadCrew(sys, office)
    const id = loaded.state === 'ok' ? loaded.crew.manager.sessionId : ''
    const real = async (at: string): Promise<string> => key((await sys.real(at))?.path ?? at)

    if ((await sys.real(path)) === undefined) return `the office did not write ${name}, the file that opens the crew`

    await sys.remove(started)

    const [argv, cwd] = platform === 'windows' ? [['cmd.exe', '/d', '/c', `.\\${name}`], office] : [[path], join(root, 'home')]
    const end = await ran(root, argv, cwd, trialEnv(root), LAUNCHER_MS)
    const got = startedOf(await sys.read(started), platform)
    const manager = join(office, 'manager')
    const loads = got === undefined ? [] : got.args.flatMap((word, at) => (word === '--plugin-dir' ? [got.args[at + 1] ?? ''] : []))
    const what =
      end.late ? `it did not end within ${LAUNCHER_MS / 1000} seconds`
      : got === undefined ? 'it does not start `claude`'
      : (await real(got.folder)) !== (await real(manager)) ? `it starts \`claude\` in ${got.folder}, not in ${manager}`
      : (await real(resolve(got.folder, loads[0] ?? ''))) !== (await real(live)) ? `it does not load the Crew of ${live}`
      : id === '' || !got.args.includes(id) ? `it does not open the manager's conversation ${id}`
      : undefined
    const text = (await sys.read(path)) ?? ''

    await sys.remove(path)

    if (what === undefined) return undefined

    const seen = [...(got === undefined ? [] : [`claude ${got.args.join(' ')}`]), end.stderr.trim(), text.trim()].filter(one => one !== '').join('\n')

    return `${name}, the file that opens the crew: ${what}.\nWhat it did, and its text:\n${clip(clean(seen), 1200)}`
  }

  /** The four starts. `known`: how much of the trial could not be judged on this computer. */
  async function trialOf(root: string, input: CheckInput): Promise<{ known: number } | { refused: string }> {
    const { base, next, dev, progress } = input
    const trial = await makeOffice(root, input)

    progress?.('trial 1 of 4')

    const first = await openOnce(trial, base, ['send'])

    if (first.fault !== undefined) {
      sys.log(`checks: no trial on this computer: ${first.fault}`)

      return { known: 1 }
    }

    // Of the version before, to have something to compare with. Taken away in any case: the changed one has to write its own.
    const before = trial.standIn === undefined ? undefined : await launcherFault(trial, trial.standIn)

    progress?.('trial 2 of 4')

    const second = await openOnce(trial, next, ['send', 'change'], first)

    if (second.fault !== undefined) return { refused: `The changed Crew does not work: in a trial start of the office, ${second.fault}` }

    if (before !== undefined) sys.log(`checks: no judgement of the launcher on this computer: ${before}`)

    // It cannot be judged here when the version before does not pass either, or when there is nothing to run it with.
    const by = before === undefined ? trial.standIn : undefined
    const known = by === undefined ? 1 : 0
    const opens = by === undefined ? undefined : await launcherFault(trial, by)

    if (opens !== undefined) return { refused: `The changed Crew does not work: ${opens}` }

    progress?.('trial 3 of 4')

    // A Crew from before the tool `change` does not have it, and does not get it here.
    const third = await openOnce(trial, base, ['send', 'change'].filter(name => first.tools.includes(name)), first)

    if (third.fault !== undefined) return { refused: `The version before cannot read what the changed one wrote: started again on the same office, ${third.fault}\nKeep the office's files readable for it: add fields, and leave the old ones as they are.` }

    progress?.('trial 4 of 4')

    // By the books as they are now, as the office would start it.
    const loaded = await loadCrew(sys, trial.office)
    const member = loaded.state === 'ok' ? loaded.crew.members.find(one => one.name === dev) : undefined

    if (loaded.state !== 'ok' || member === undefined) return { known: known + 1 }

    const { env } = launchArgv({ claude, crew: loaded.crew, member, pluginRoot: trial.live, office: trial.office, fresh: true })
    const run = (version: Version): Promise<Ran & { errors: string[] }> => start(trial, version, '/crew status', officePaths(trial.office).member(dev), ['--session-id', member.sessionId], env)
    const last = await run(next)
    // What throws in the version before as well is no fault of the change; it is asked only when something threw.
    const fault = faultOf(last, ['send', 'release']) ?? (threwIn(last.errors).length === 0 ? undefined : threwAnew(last, threwIn((await run(base)).errors)))

    return fault === undefined ? { known } : { refused: `The changed Crew does not work for ${dev}: in a trial start of its session, ${fault}` }
  }

  async function checked(root: string, input: CheckInput): Promise<CheckEnd> {
    const { home, fill, base, next, progress } = input
    const live = join(root, 'office', '.crew', 'live')
    const room = (version: Version): string => join(live, 'v', idOf(version))
    let known = 0

    await sys.write(join(live, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'crew', version: '0.0.0', description: 'Crew' })}\n`)

    for (const version of idOf(base) === idOf(next) ? [next] : [base, next]) {
      const unfilled = await fill(version.commit, room(version))

      if (unfilled !== undefined) return { refused: `The files of ${version === next ? 'the changed Crew' : 'the version before'} could not be written out: ${unfilled}` }
    }

    progress?.('validate')

    const wrong = await invalid(root, room(next))

    if (wrong !== undefined) {
      // That Crew has too many files for its look at the types is no fault of a change, and neither is what the version before has too.
      if (!tooMany(wrong) && (await invalid(root, room(base))) === undefined) return { refused: `\`claude plugin validate --strict\` fails on the changed Crew. Mend this and call release again:\n${wrong}` }

      known++
    }

    const tried = await trialOf(root, input)

    if ('refused' in tried) return tried

    known += tried.known

    // A baseline that is on its way is waited for first: two suites at once make each other late.
    const ahead = baselines.get(base.tree)

    if (ahead !== undefined) await waited(sys, home, ahead)
    progress?.('tests')

    // The same files under the same Claude Code passed before (another office took the same update in, or `live` moved
    // while they were checked). Only a clean result is taken for a run: one that failed is looked at again.
    const had = await kept(home, next)
    const passing = had !== undefined && had.failures.length === 0 ? had : undefined
    const failing = async (): Promise<Suite['failures']> => {
      const compared = await baseSuite(input, root)

      return 'suite' in compared ? compared.suite.failures : []
    }
    const end: SuiteEnd = passing === undefined ? await suiteAt(root, fill, next, () => progress?.('tests again'), failing) : { suite: passing }

    if (!('suite' in end)) return { refused: `${end.why}\nMend that and call release again: a change counts as tested only when every test has run.` }

    await keep(home, next, end.suite, base.tree)

    const compared = await baseSuite(input, root)
    const passed = 'suite' in compared ? compared.suite : undefined
    const failures = newFailures(end.suite, passed?.failures ?? [])

    if (failures.length > 0) {
      const wrong = failures.filter(one => !one.late)
      const tests = (list: Suite['failures']): string => (list.length === 1 ? '1 test' : `${list.length} tests`)

      // Late in both runs: a computer that is busy for minutes does that too, and a good test is not to be rewritten for it.
      if (wrong.length === 0) return { refused: `${tests(failures)} ran out of time in the changed Crew, twice. Where the change has nothing to do with it, the computer was busy: leave the test as it is and call release again. Else mend the code and call release again:\n${failuresText(failures)}` }

      // The late ones beside them had no second run: they are not said to be wrong.
      const late = failures.length === wrong.length ? '' : `\n${failures.length - wrong.length} more ran out of time. That is looked at when the others pass.`

      return { refused: `${tests(wrong)} ${wrong.length === 1 ? 'fails' : 'fail'} in the changed Crew. Mend the code, or a test that no longer says what is wanted, and call release again:\n${failuresText(wrong)}${late}` }
    }

    known += end.suite.failures.length

    return { removed: passed === undefined ? 0 : removedTests(passed.tests, end.suite.tests), known }
  }

  return {
    check: async input => {
      let root: string | undefined

      try {
        await dropLeft(sys, input.home)
        root = await trialFolder(sys, input.home)

        return await checked(root, input)
      } catch (error) {
        return { refused: `The checks could not be made: ${reason(error)}` }
      } finally {
        // What is left of it goes with a later check (`dropLeft`): it is no reason to refuse a change.
        if (root !== undefined && !(await dropTrial(sys, input.home, root))) sys.log(`checks: something of ${root} is left`)
      }
    },

    baseline: async input => {
      await baseSuite(input)
    },
  }
}
