// How far each seat is behind, in the office's cycle (step 7): the rounds of fetches and their timing on the stand-in
// machine's clock, `/crew fetch` and its switch, each line the owner is told and when it is told again, the counts
// under their limits, the stored file, an office that only looks, and `/crew set <name> base=<branch>`. The office is
// the real one; git is played from recorded answers (tests/helpers/fakegit.ts). No test starts a real process.
//
// The rule most tests here hold the office to is the cost: a look where nothing moved starts no process, in the
// office that holds the folder and in one that only looks, also where the refs are packed.

import { describe, expect, test } from 'claude-code/testing'

import { addMember, effective, launchKey, newCrew } from '../src/core/config'
import { countWords, knownWords } from '../src/core/coresync'
import { FETCH_ASKED_MS, FETCH_MS, fetchArgv, fetchEnv } from '../src/core/fetch'
import { parseSync } from '../src/core/sync'
import type { SyncFile } from '../src/core/sync'
import type { CrewFile, ExecEnd, ExecOpts, Member, SeatRow } from '../src/core/types'
import { OFFICE_ELSEWHERE } from '../src/core/view'
import { createOffice } from '../src/host/host'
import type { Office } from '../src/host/host'
import { loadCrew, loadHost, newHost, saveCrew, saveHost } from '../src/io/office'
import { syncPath } from '../src/io/refs'
import { fakeGit } from './helpers/fakegit'
import type { FakeGit, FakeRepo } from './helpers/fakegit'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { fire, HOME as SIM_HOME, OFFICE as SIM_OFFICE, simOf } from './helpers/sim'
import { SLOW } from './helpers/slow'

const OFFICE = '/home/b/crew/shop'
const HOME = '/home/b'
const SID = 'mmmmmmmm-0000-4000-8000-000000000000'
const SECOND = 1000
const MINUTE = 60_000
const PAYMENTS = '/code/payments'
const SHOP = '/code/shop'
const OURS = '607153fafb27a7c52ecf2ace9e23b3b48d7b3cfa'
const THEIRS = '70f2a153d47463277c708e11d1c43e0462ca19e6'
const NEWER = 'b33f94238514475a9ce45eca4c2d436983accdcd'
const MOVED = '0123456789abcdef0123456789abcdef01234567'
const FOLLOWS = 'for-each-ref --format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short)'

const copy = (name: string): string => `${OFFICE}/members/${name}/repo`

type Shown = { toasts: string[]; notified: string[]; lines: string[] }

type Desk = {
  sys: FakeSys
  git: FakeGit
  office: Office
  shown: Shown
  /** How often `ui.changed` was called, and what each seat's row held of step 7 at each call (`<seat> <target> <state> <count>`). */
  drawn: { count: number; rows: string[] }
  /** The office looks once, as its timer makes it, `ms` later. */
  look: (ms?: number) => Promise<void>
  row: (seat: string) => SeatRow
  behind: (seat: string) => SeatRow['behind']
  /** The stored file as it is on the disk now. */
  stored: () => SyncFile
  /**
   * While `until` is set, a git command with the word `word` (a fetch, unless a test names another) does not come back
   * before it resolves; `waiting` are the commands held, `most` the most that ran at once for one repository.
   */
  hold: { until: Promise<void> | undefined; word: string; waiting: string[]; running: Map<string, number>; most: number }
  repo: (source: string) => FakeRepo
  /**
   * The words after `git -C <folder>` of every command run since `from`, without the one question of the branches
   * (`--absolute-git-dir`), the one of the server a repository lies on (`remote -v`), the copies' own, and the questions about a seat's core (`core` has those).
   */
  asked: (from?: number) => string[]
  /** Every command of step 7 since `from` that asks how far a seat is behind: the questions about its core are not among them. */
  count: (from?: number) => number
  /** The questions about the seats' cores since `from` (part B), which are told by the variable they alone run with. */
  core: (from?: number) => string[]
  /** How many git commands were run so far, whatever they asked. */
  gits: () => number
  /** A new office on the same disk (the first one stopped), as at the next start of Crew. */
  restart: () => Promise<void>
  /** One more office on the same disk while the first one runs: it only looks. */
  second: () => Promise<{ office: Office; row: (seat: string) => SeatRow; look: (ms?: number, alone?: boolean) => Promise<void> }>
}

type Hire = { name: string; source: string; base: string; branch?: string; owns?: string }

const TEAM: Hire[] = [{ name: 'payments', source: PAYMENTS, base: 'main' }]
// Two members of one repository with two bases, and one more repository.
const THREE: Hire[] = [
  { name: 'payments', source: PAYMENTS, base: 'main' },
  { name: 'catalog', source: SHOP, base: 'main', owns: 'services/catalog' },
  { name: 'search', source: SHOP, base: 'release/2.5', owns: 'services/search' },
]

function crewOf(team: Hire[]): CrewFile {
  let crew = newCrew('shop', SID, 0)

  for (const one of team) {
    const made = addMember(crew, { name: one.name, kind: 'service', root: one.owns === undefined ? one.source : `${one.source}/${one.owns}`, office: OFFICE, protect: [], home: HOME, sessionId: `${one.name.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-000000000000`, now: 0, source: one.source, owns: one.owns ?? '', base: one.base })

    if ('error' in made) throw new Error(made.error)

    crew = { ...made.crew, members: made.crew.members.map(member => ({ ...member, started: true })) }
  }

  return crew
}

const STEP7 = /^(for-each-ref |remote(?! -v)|config --show-scope -z --get-regexp |fetch |rev-parse (refs\/|HEAD)|rev-list --count )/
const SETTINGS = 'config --show-scope -z --get-regexp ^(core\\.sshcommand|core\\.gitproxy|ssh\\.variant|credential\\.(.*\\.)?helper|remote\\..*\\.vcs)$'

/**
 * An office whose members each work in a copy of a repository, on their own branch, with a base that follows the
 * branch of the same name on the remote `origin`. Every copy stands on `OURS`, every remote-tracking ref and the
 * remote itself on `THEIRS`, and git counts 3 commits between the two. `before`: what is done to the disk and to git
 * before the office starts.
 */
async function desk(team: Hire[] = TEAM, before?: (sys: FakeSys, git: FakeGit) => void | Promise<void>): Promise<Desk> {
  const files: Record<string, string> = {}
  const dirs = new Map<string, number>()

  for (const one of team) {
    const n = dirs.get(one.source) ?? 0
    const tree = `${one.source}/.git/worktrees/repo${n === 0 ? '' : n}`
    const branch = one.branch ?? `crew/${one.name}/W-1`

    dirs.set(one.source, n + 1)
    files[`${one.source}/${one.owns === undefined ? '' : `${one.owns}/`}go.mod`] = 'module x\n'
    files[`${one.source}/.git/HEAD`] = 'ref: refs/heads/main\n'
    files[`${copy(one.name)}/${one.owns === undefined ? '' : `${one.owns}/`}go.mod`] = 'module x\n'
    files[`${tree}/HEAD`] = `ref: refs/heads/${branch}\n`
    files[`${tree}/commondir`] = '../..\n'
    files[`${one.source}/.git/refs/heads/${branch}`] = `${OURS}\n`
    files[`${one.source}/.git/refs/remotes/origin/${one.base}`] = `${THEIRS}\n`
  }

  // The office's own folder lies in a repository too: git names its git folder once, and is never asked about it again.
  files[`${OFFICE}/.git/HEAD`] = 'ref: refs/heads/main\n'

  const sys = fakeSys({ home: HOME, files })
  const git = fakeGit(sys)

  git.repo(OFFICE)

  for (const one of team) {
    const repo = git.repo(one.source)

    git.linked(one.source, copy(one.name), one.branch ?? `crew/${one.name}/W-1`)
    repo.branches.add(one.base)
    repo.remotes.set('origin', `git@github.com:example-org/${one.source.split('/').pop() ?? ''}.git`)
    repo.upstreams.set(one.base, { remote: 'origin', merge: `refs/heads/${one.base}` })
    repo.tips.set('origin', new Map([...(repo.tips.get('origin') ?? []), [`refs/heads/${one.base}`, THEIRS]]))
    repo.behind.set(`${OURS}..${THEIRS}`, 3)
    // What git says of the member's core (part B): it knows the commit the core was checked at, and three commits
    // of the target have changed the member's part since. What else it is asked about a core has no answer here.
    repo.core.set(knownWords([OURS]).join(' '), { code: 0, stdout: `${OURS}\n`, stderr: '' })
    repo.core.set(countWords([THEIRS], [OURS], one.owns ?? '').join(' '), { code: 0, stdout: '3\n', stderr: '' })
  }

  sys.onExec((argv, opts) => git.exec(argv, opts) ?? (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
  await saveCrew(sys, OFFICE, crewOf(team))
  await before?.(sys, git)

  const hold: Desk['hold'] = { until: undefined, word: 'fetch', waiting: [], running: new Map(), most: 0 }
  // Where in `git.asked` the questions about a seat's core stand.
  const cored = new Set<number>()
  const others = (from: number): string[] => git.asked.flatMap((words, at) => (at < from || cored.has(at) ? [] : [words]))
  const open = (nonce: string, shown: Shown, drawn: { count: number; rows: string[] }): Office => {
    const office: Office = createOffice({
      sys: {
        ...sys,
        exec: async (argv: string[], opts?: ExecOpts): Promise<ExecEnd> => {
          const fetch = argv.includes(hold.word)
          const source = argv[2] ?? ''

          if (fetch) {
            hold.running.set(source, (hold.running.get(source) ?? 0) + 1)
            hold.most = Math.max(hold.most, hold.running.get(source) ?? 0)
          }

          try {
            if (fetch && hold.until !== undefined) {
              hold.waiting.push(`${source} ${argv[argv.length - 1] ?? ''}`)
              await hold.until
            }

            // A question about a seat's core is told by the variable only those run with.
            if (argv[0] === 'git' && opts?.env?.GIT_NO_REPLACE_OBJECTS === '1') cored.add(git.asked.length)

            return await sys.exec(argv, opts)
          } finally {
            if (fetch) hold.running.set(source, (hold.running.get(source) ?? 0) - 1)
          }
        },
      },
      office: OFFICE,
      pluginRoot: '/home/b/tools/crew',
      nonce,
      sessionId: async () => SID,
      submit: async () => undefined,
      ui: {
        changed: () => {
          drawn.count += 1
          for (const row of office.view().rows) if (row.behind !== null) drawn.rows.push(`${row.name} ${row.behind.target} ${row.behind.state} ${row.behind.count}`)
        },
        toast: text => void shown.toasts.push(text),
        notify: text => void shown.notified.push(text),
        line: text => void shown.lines.push(text),
      },
      autoTick: false,
    })

    return office
  }

  const d: Desk = {
    sys,
    git,
    office: undefined as unknown as Office,
    shown: { toasts: [], notified: [], lines: [] },
    drawn: { count: 0, rows: [] },
    hold,
    look: async (ms = 5 * SECOND) => {
      sys.clock.now += ms
      d.office.kick()
      await d.office.settled()
    },
    row: seat => d.office.view().rows.find(one => one.name === seat) as SeatRow,
    behind: seat => d.row(seat).behind,
    stored: () => parseSync(sys.files.get(syncPath(OFFICE))) as SyncFile,
    repo: source => git.repo(source),
    asked: (from = 0) => others(from).filter(words => words !== 'rev-parse --absolute-git-dir' && words !== 'remote -v' && !words.startsWith('worktree ')),
    count: (from = 0) => others(from).filter(words => STEP7.test(words)).length,
    core: (from = 0) => git.asked.flatMap((words, at) => (at >= from && cored.has(at) ? [words] : [])),
    gits: () => sys.execs.filter(one => one.argv[0] === 'git').length,
    restart: async () => {
      d.office.stop()
      await d.office.settled()
      d.shown = { toasts: [], notified: [], lines: [] }
      d.office = open(`n${sys.clock.now}`, d.shown, d.drawn)
      await d.office.start()
      await d.office.settled()
    },
    second: async () => {
      const office = open('second', { toasts: [], notified: [], lines: [] }, { count: 0, rows: [] })

      await office.start()
      await office.settled()

      return {
        office,
        row: seat => office.view().rows.find(one => one.name === seat) as SeatRow,
        // The office that holds the folder keeps its beat fresh by looking too, unless the look is the other one's `alone`.
        look: async (ms = 5 * SECOND, alone = false) => {
          sys.clock.now += ms

          if (!alone) {
            d.office.kick()
            await d.office.settled()
          }

          office.kick()
          await office.settled()
        },
      }
    },
  }

  d.office = open('one', d.shown, d.drawn)
  await d.office.start()
  await d.office.settled()

  return d
}

/** Lets held fetches go, and waits until the office is at rest. */
function latch(): { opened: Promise<void>; open: () => void } {
  let open = (): void => {}
  const opened = new Promise<void>(done => {
    open = done
  })

  return { opened, open }
}

/** Until `done` holds, turns of the microtask queue pass (no clock moves); fails when it never does. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 20_000; turn++) {
    if (done()) return

    await Promise.resolve()
  }

  throw new Error('what was waited for never came')
}

const fetches = (d: Desk, from = 0): string[] => d.git.asked.slice(from).filter(words => words.startsWith('fetch '))

describe('the rounds of fetches', () => {
  test('at the first look in which the office holds the folder: one question, the address, the settings that could start a program and the fetch for the one base, word for word and with the variables that keep git from asking', async () => {
    const d = await desk()
    const follows = { remote: 'origin', remoteRef: 'refs/heads/main', upstream: 'refs/remotes/origin/main' }

    expect(d.asked().filter(words => !words.startsWith('rev-list'))).toEqual([`${FOLLOWS} refs/heads/main`, 'remote get-url origin', SETTINGS, fetchArgv(PAYMENTS, follows).slice(21).join(' ')])

    const run = d.sys.execs.find(one => one.argv.includes('fetch'))

    expect(run?.argv).toEqual(fetchArgv(PAYMENTS, follows))
    expect(run?.opts).toEqual({ timeoutMs: FETCH_MS, env: fetchEnv('ssh') })
    expect(FETCH_MS).toBe(60_000)
    d.office.stop()
  })

  test('after the round the seat’s row holds the number and when the target was fetched; nobody is told anything', async () => {
    const d = await desk()

    await d.look()
    expect(d.behind('payments')).toEqual({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: d.stored().bases[0]?.fetchedAt ?? 0, daysAgo: 0 }, failed: null })
    expect(d.stored().bases[0]?.fetchedAt).toBeGreaterThan(0)
    expect(d.shown).toEqual({ toasts: [], notified: [], lines: [] })
    // The manager has a branch at most, and nothing of this.
    expect(d.behind('manager')).toBeNull()
    d.office.stop()
  })

  test('the next round starts 10 minutes after the last one ended, not before, however often the office looks', SLOW, async () => {
    const d = await desk()
    const ended = d.sys.clock.now

    expect(fetches(d)).toHaveLength(1)

    // A look every 5 seconds for 9 minutes and 55 seconds.
    for (let passed = 0; passed < 10 * MINUTE - 5 * SECOND; passed += 5 * SECOND) await d.look()

    expect(d.sys.clock.now - ended).toBe(10 * MINUTE - 5 * SECOND)
    expect(fetches(d)).toHaveLength(1)
    await d.look()
    expect(fetches(d)).toHaveLength(2)
    // And the one after it 10 minutes after that one ended.
    await d.look(10 * MINUTE - SECOND)
    expect(fetches(d)).toHaveLength(2)
    await d.look(SECOND)
    expect(fetches(d)).toHaveLength(3)
    d.office.stop()
  })

  test('the 10 minutes count from the end of a round: a round that took 50 seconds is followed 10 minutes after its end', async () => {
    const gate = latch()
    const d = await desk(TEAM)

    await d.look(10 * MINUTE)
    expect(fetches(d)).toHaveLength(2)

    // The third round's fetch takes 50 seconds.
    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    d.sys.clock.now += 50 * SECOND
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(fetches(d)).toHaveLength(3)
    await d.look(10 * MINUTE - SECOND)
    expect(fetches(d)).toHaveLength(3)
    await d.look(SECOND)
    expect(fetches(d)).toHaveLength(4)
    d.office.stop()
  })

  test('the cycle never waits for a fetch: while one is under way the office looks, draws, and answers a command', async () => {
    const gate = latch()
    const d = await desk()

    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)

    // The fetch has not come back. An action goes through the office's mutex: it would wait if a cycle did.
    expect(await d.office.pause('payments', true)).toContain('payments')
    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    expect(d.row('payments').paused).toBe(true)
    expect(d.hold.waiting).toHaveLength(1)
    gate.open()
    await d.office.settled()
    d.office.stop()
  })

  test('one repository has one fetch at a time: its two bases are fetched one after the other, another repository beside them', async () => {
    const gate = latch()
    const d = await desk(THREE, () => undefined)

    expect(d.hold.most).toBe(1)

    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    // One fetch of each repository is under way; the second base of the shop waits behind the first.
    await until(() => d.hold.waiting.length === 2)
    for (let turns = 0; turns < 500; turns++) await Promise.resolve()
    expect(d.hold.waiting.map(one => one.split(' ')[0]).sort()).toEqual([PAYMENTS, SHOP])
    expect(d.hold.running.get(SHOP)).toBe(1)
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(d.hold.most).toBe(1)
    expect(fetches(d).filter(words => words.includes('release/2.5'))).toHaveLength(2)
    d.office.stop()
  })

  test('two members that share a repository and a base are one fetch', async () => {
    const d = await desk([
      { name: 'catalog', source: SHOP, base: 'main', owns: 'services/catalog' },
      { name: 'search', source: SHOP, base: 'main', owns: 'services/search' },
    ])

    expect(fetches(d)).toHaveLength(1)
    await d.look()
    expect([d.behind('catalog')?.count, d.behind('search')?.count]).toEqual([3, 3])
    d.office.stop()
  })

  test('a base that follows nothing is not fetched: one question a round, the target is the base itself and the number says `local`', async () => {
    const d = await desk(TEAM, (_, git) => {
      git.repo(PAYMENTS).upstreams.clear()
      git.repo(PAYMENTS).behind.set(`${OURS}..fef4adb254f537c3a2839056c7984f361191f112`, 5)
    })

    await d.look()
    expect(d.asked().filter(words => !words.startsWith('rev-list'))).toEqual([`${FOLLOWS} refs/heads/main`])
    expect(d.behind('payments')).toEqual({ state: 'wait', count: null, base: 'main', target: 'main', local: true, remote: '', shallow: false, fetched: null, failed: null })
    d.office.stop()
  })

  test('a local target with a ref of its own: its number shows though nothing was ever fetched, and 25 minutes later too', async () => {
    const d = await desk(TEAM, (sys, git) => {
      git.repo(PAYMENTS).upstreams.clear()
      sys.files.set(`${PAYMENTS}/.git/refs/heads/main`, `${THEIRS}\n`)
    })

    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, local: true, target: 'main', fetched: null })
    await d.look(26 * MINUTE)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    d.office.stop()
  })
})

describe('a fetch that was stopped at its time', () => {
  const TIME: ExecEnd = { code: -1, stdout: '', stderr: 'the command ran longer than 60000 ms and was stopped', failed: 'time' }

  /** An office whose first fetch was stopped at its time. */
  async function cut(): Promise<Desk> {
    const sys0: { sys?: FakeSys; git?: FakeGit; timed: boolean } = { timed: true }
    const d = await desk(TEAM, (sys, git) => {
      sys0.sys = sys
      sys0.git = git
      sys.onExec(argv => (sys0.timed && argv.includes('fetch') ? TIME : (git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    })

    ;(d as Desk & { heal: () => void }).heal = () => void (sys0.timed = false)

    return d
  }

  const fetchRuns = (d: Desk): { argv: string[]; opts: ExecOpts }[] => d.sys.execs.filter(one => one.argv.includes('fetch'))

  test('he reads the line once, with the limit; no regular round tries that base again', async () => {
    const d = await cut()

    expect(d.shown.lines).toEqual([`${PAYMENTS}: fetch took longer than 60 s: run git fetch there once, or /crew fetch`])
    expect(fetchRuns(d)).toHaveLength(1)

    const before = d.count()

    for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)

    expect(fetchRuns(d)).toHaveLength(1)
    // Nothing at all is asked about a base that is left out.
    expect(d.count(0) - before).toBe(0)
    expect(d.shown.lines).toHaveLength(1)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'stale', count: null, fetched: null, failed: { daysAgo: 0 } })
    d.office.stop()
  })

  test('`/crew fetch` tries it again, with 10 minutes; stopped again, nothing more is told: the reason is the same one', async () => {
    const d = await cut()

    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    await d.office.settled()
    expect(fetchRuns(d).map(one => one.opts.timeoutMs)).toEqual([FETCH_MS, FETCH_ASKED_MS])
    expect(FETCH_ASKED_MS).toBe(600_000)
    // The reason is the same one, so by the rule of "once for each repository, base and reason" nothing more is told.
    expect(d.shown.lines).toHaveLength(1)
    await d.look(10 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(2)
    d.office.stop()
  })

  test('`/crew fetch` that ends well: the base is fetched by the regular rounds again, and its line is forgotten', async () => {
    const d = await cut()

    ;(d as Desk & { heal: () => void }).heal()
    await d.office.fetch('')
    await d.office.settled()
    expect(fetchRuns(d)).toHaveLength(2)
    await d.look(10 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(3)
    expect((await loadHost(d.sys, OFFICE)).state === 'ok').toBe(true)
    d.office.stop()
  })

  test('`/crew fetch on` starts a regular round: the base that was stopped at its time stays left out of it', async () => {
    const d = await cut()

    ;(d as Desk & { heal: () => void }).heal()
    expect(await d.office.fetch('off')).toBe('fetching is off')
    expect(await d.office.fetch('on')).toBe('fetching is on')
    await d.office.settled()
    expect(fetchRuns(d)).toHaveLength(1)
    // And `/crew fetch` still tries it.
    await d.office.fetch('')
    await d.office.settled()
    expect(fetchRuns(d)).toHaveLength(2)
    d.office.stop()
  })

  test('the next start of Crew tries it again', async () => {
    const d = await cut()

    await d.look(MINUTE)
    await d.restart()
    expect(fetchRuns(d)).toHaveLength(2)
    // Told before, by the office that ran then: not again.
    expect(d.shown.lines).toEqual([])
    d.office.stop()
  })

  test('after a fetch of his own (his repository’s FETCH_HEAD is newer than the stop) the next regular round tries it again', async () => {
    const d = await cut()

    await d.look(10 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(1)
    // His own `git fetch` writes the file; the office reads its time at its next look.
    d.sys.clock.now += MINUTE
    await d.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of github.com:example-org/payments\n`)
    await d.look()
    await d.look(10 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(2)
    d.office.stop()
  })

  test('a FETCH_HEAD whose time lies ahead of the clock is no fetch of his after the stop: the base is not tried at every round; once the clock has passed that time it is tried once', async () => {
    const d = await cut()

    // The file's time is two hours ahead of the engine's clock (a disk with another clock).
    d.sys.clock.now += 120 * MINUTE
    await d.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of github.com:example-org/payments\n`)
    d.sys.clock.now -= 120 * MINUTE
    await d.look()

    for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)

    expect(fetchRuns(d)).toHaveLength(1)
    await d.look(120 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(2)
    // Stopped again, and the file's time is now earlier than that stop.
    for (let round = 0; round < 2; round++) await d.look(10 * MINUTE)
    expect(fetchRuns(d)).toHaveLength(2)
    d.office.stop()
  })
})

describe('`/crew fetch`, `/crew fetch off`, `/crew fetch on`', () => {
  test('`/crew fetch` starts a round now and answers at once with the number of repositories', async () => {
    const d = await desk(THREE)
    const before = fetches(d).length

    expect(await d.office.fetch('')).toBe('fetching 2 repositories')
    await d.office.settled()
    expect(fetches(d).length - before).toBe(3)
    // Asked for by him: each fetch may take 10 minutes.
    expect(d.sys.execs.filter(one => one.argv.includes('fetch')).slice(before).map(one => one.opts.timeoutMs)).toEqual([FETCH_ASKED_MS, FETCH_ASKED_MS, FETCH_ASKED_MS])
    d.office.stop()
  })

  test('`/crew fetch` while a round is under way takes the result of the fetch in flight: no second fetch of that base', async () => {
    const gate = latch()
    const d = await desk()

    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    for (let turns = 0; turns < 500; turns++) await Promise.resolve()
    expect(d.hold.waiting).toHaveLength(1)
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(fetches(d)).toHaveLength(2)
    d.office.stop()
  })

  test('`off` answers `fetching is off` and is kept in `.crew/sync.json`; no round starts from then on; `on` answers `fetching is on` and the rounds go on', async () => {
    const d = await desk()

    expect(d.stored().fetch).toBe(true)
    expect(await d.office.fetch('off')).toBe('fetching is off')
    expect(d.stored().fetch).toBe(false)
    expect(d.sys.files.get(syncPath(OFFICE))).toContain('"fetch":false')

    for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)

    expect(fetches(d)).toHaveLength(1)
    expect(await d.office.fetch('on')).toBe('fetching is on')
    expect(d.stored().fetch).toBe(true)
    await d.look()
    expect(fetches(d)).toHaveLength(2)
    d.office.stop()
  })

  test('`/crew fetch on` after a start with fetching off starts a regular round at once, with the 60 seconds of a round; the next round follows 10 minutes after that one ended', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":false,"bases":[],"seats":{}}\n')
    })

    // The start's round only asked what the base follows. Four minutes pass with nothing fetched.
    await d.look(4 * MINUTE)
    expect(fetches(d)).toEqual([])
    expect(d.behind('payments')).toMatchObject({ state: 'stale', fetched: null })
    expect(await d.office.fetch('on')).toBe('fetching is on')
    await d.office.settled()

    const ended = d.sys.clock.now

    expect(fetches(d)).toHaveLength(1)
    expect(d.sys.execs.filter(one => one.argv.includes('fetch')).map(one => one.opts.timeoutMs)).toEqual([FETCH_MS])
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, fetched: { at: ended } })
    // The 10 minutes count from the end of that round, not from the start's.
    await d.look(10 * MINUTE - 6 * SECOND)
    expect(d.sys.clock.now - ended).toBe(10 * MINUTE - SECOND)
    expect(fetches(d)).toHaveLength(1)
    await d.look(SECOND)
    expect(fetches(d)).toHaveLength(2)
    d.office.stop()
  })

  test('the answer of `/crew fetch on` does not wait for that round: it is there while the fetch is still under way', async () => {
    const gate = latch()
    const d = await desk()

    expect(await d.office.fetch('off')).toBe('fetching is off')
    d.hold.until = gate.opened
    expect(await d.office.fetch('on')).toBe('fetching is on')
    await until(() => d.hold.waiting.length === 1)
    expect(d.hold.waiting).toEqual([`${PAYMENTS} +refs/heads/main:refs/remotes/origin/main`])
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(fetches(d)).toHaveLength(2)
    d.office.stop()
  })

  test('`/crew fetch on` while fetching is on starts nothing, however often it is typed; switched off and on again it fetches at once, though the last round ended a minute ago', async () => {
    const d = await desk()
    const before = d.count()

    await d.look(MINUTE)

    for (let times = 0; times < 3; times++) expect(await d.office.fetch('on')).toBe('fetching is on')

    await d.office.settled()
    expect(d.count() - before).toBe(0)
    expect(fetches(d)).toHaveLength(1)
    await d.office.fetch('off')
    await d.office.fetch('ON')
    await d.office.settled()
    expect(fetches(d)).toHaveLength(2)
    d.office.stop()
  })

  test('`/crew fetch on` where the file could not be read starts a round at once: the base is asked about and fetched, and the number shows at the next look', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":fal')
    })

    await d.look(MINUTE)
    expect(d.count()).toBe(0)
    expect(await d.office.fetch('on')).toBe('fetching is on')
    await d.office.settled()
    expect(d.asked().filter(words => !words.startsWith('rev-list') && !words.startsWith('rev-parse'))).toEqual([`${FOLLOWS} refs/heads/main`, 'remote get-url origin', SETTINGS, fetches(d)[0] ?? ''])
    expect(fetches(d)).toHaveLength(1)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    expect(d.stored()).toMatchObject({ v: 1, fetch: true })
    d.office.stop()
  })

  test('the file could not be read, and he fetched once with `/crew fetch`: `/crew fetch on` still starts its round at once, because the switch was not known before', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":fal')
    })

    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    await d.office.settled()
    await d.look(MINUTE)
    expect(await d.office.fetch('on')).toBe('fetching is on')
    await d.office.settled()
    expect(d.sys.execs.filter(one => one.argv.includes('fetch')).map(one => one.opts.timeoutMs)).toEqual([FETCH_ASKED_MS, FETCH_MS])
    d.office.stop()
  })

  test('`/crew fetch on` typed while a question about a base is still under way (fetching was off, so the base was only asked about): the question is no fetch, the fetch follows behind it, and that fetch then holds the base\u2019s place', async () => {
    const gate = latch()
    const d = await desk(TEAM, async (sys, git) => {
      const repo = git.repo(PAYMENTS)

      repo.branches.add('next')
      repo.upstreams.set('next', { remote: 'origin', merge: 'refs/heads/next' })
      repo.tips.get('origin')?.set('refs/heads/next', NEWER)
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":false,"bases":[],"seats":{}}\n')
    })
    const whole = await loadCrew(d.sys, OFFICE)

    if (whole.state !== 'ok') throw new Error('no roster')

    // A base the office has not met (written into crew.json by hand): with fetching off it is only asked about.
    d.hold.word = 'for-each-ref'
    d.hold.until = gate.opened
    d.sys.clock.now += 5 * SECOND
    await saveCrew(d.sys, OFFICE, { ...whole.crew, members: whole.crew.members.map(one => ({ ...one, base: 'next' })) })
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    expect(d.hold.waiting).toEqual([`${PAYMENTS} refs/heads/next`])
    expect(await d.office.fetch('on')).toBe('fetching is on')

    // The question comes back; the fetch behind it is held in its turn.
    const second = latch()

    d.hold.word = 'fetch'
    d.hold.until = second.opened
    gate.open()
    await until(() => d.hold.waiting.length === 2)
    expect(d.hold.waiting[1]).toBe(`${PAYMENTS} +refs/heads/next:refs/remotes/origin/next`)
    // That fetch holds the base's place: whoever asks for the base now takes its result.
    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    d.hold.until = undefined
    second.open()
    await d.office.settled()
    expect(fetches(d).map(words => words.split(' ').pop())).toEqual(['+refs/heads/next:refs/remotes/origin/next'])
    d.office.stop()
  })

  test('the switch is not in crew.json, and an office that starts later still finds it off', async () => {
    const d = await desk()

    await d.office.fetch('OFF')

    const crew = await loadCrew(d.sys, OFFICE)

    expect(JSON.stringify(crew)).not.toContain('fetch')
    await d.restart()
    await d.look(10 * MINUTE)
    expect(fetches(d)).toHaveLength(1)
    expect(d.stored().fetch).toBe(false)
    d.office.stop()
  })

  test('`/crew fetch` starts a round also while fetching is off, and that round does not switch it on', async () => {
    const d = await desk()

    await d.office.fetch('off')
    expect(await d.office.fetch('')).toBe('fetching 1 repository')
    await d.office.settled()
    expect(fetches(d)).toHaveLength(2)
    await d.look(10 * MINUTE)
    expect(fetches(d)).toHaveLength(2)
    expect(d.stored().fetch).toBe(false)
    d.office.stop()
  })

  test('an office that starts with fetching off fetches nothing: it asks once what each base follows, and shows a number by his own fetches alone', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":false,"bases":[],"seats":{}}\n')
    })

    await d.look()
    expect(d.asked().filter(words => !words.startsWith('rev-list'))).toEqual([`${FOLLOWS} refs/heads/main`])
    expect(d.behind('payments')).toMatchObject({ state: 'stale', target: 'origin/main', fetched: null })
    // He fetches himself.
    await d.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of github.com:example-org/payments\n`)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, fetched: { at: d.sys.clock.now - 5 * SECOND } })
    // A fetch of his that failed leaves the file empty: that is no fetch.
    await d.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, '')
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'stale', fetched: null })
    for (let round = 0; round < 2; round++) await d.look(10 * MINUTE)
    expect(d.asked().filter(words => words.startsWith('for-each-ref'))).toHaveLength(1)
    d.office.stop()
  })

  test('another word: the usage; an office that only looks fetches nothing and says that it is not the one', async () => {
    const d = await desk()

    expect(await d.office.fetch('now')).toBe('usage: /crew fetch [on|off]')

    const other = await d.second()
    const before = d.count()

    expect(await other.office.fetch('')).toBe(`the office is not ready: ${OFFICE_ELSEWHERE}`)
    expect(await other.office.fetch('off')).toBe(`the office is not ready: ${OFFICE_ELSEWHERE}`)
    expect(d.count()).toBe(before)
    expect(d.stored().fetch).toBe(true)
    other.office.stop()
    d.office.stop()
  })

  test('where every base is known to follow nothing: `nothing to fetch`, and the bases are asked about again', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).upstreams.clear())
    const before = d.count()

    expect(await d.office.fetch('')).toBe('nothing to fetch')
    await d.office.settled()
    expect(d.asked().slice(-1)).toEqual([`${FOLLOWS} refs/heads/main`])
    expect(d.count() - before).toBe(1)
    d.office.stop()
  })
})

describe('what he is told about a fetch, and when he is told again', () => {
  const failing = (answer: ExecEnd, team: Hire[] = TEAM): Promise<Desk & { ok: () => void }> => {
    const state = { failing: true }

    return desk(team, (sys, git) => {
      sys.onExec(argv => (state.failing && argv.includes('fetch') ? answer : (git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    }).then(d => Object.assign(d, { ok: () => void (state.failing = false) }))
  }

  const CASES: [string, ExecEnd, string][] = [
    ['failed', { code: 128, stdout: '', stderr: "ssh: Could not resolve hostname github.com: nodename nor servname provided\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n" }, `${PAYMENTS}: fetch failed: ssh: Could not resolve hostname github.com: nodename nor servname provided`],
    ['failed, by git’s own line', { code: 128, stdout: '', stderr: "fatal: unable to access 'https://bob:hunter2@example.com/payments.git/': Could not resolve host: example.com\n" }, `${PAYMENTS}: fetch failed: fatal: unable to access 'https://example.com/payments.git/': Could not resolve host: example.com`],
    ['would have asked', { code: 128, stdout: '', stderr: "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n" }, `${PAYMENTS}: the fetch needs you: run git fetch there once`],
    ['would have asked, by ssh', { code: 128, stdout: '', stderr: 'git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n' }, `${PAYMENTS}: the fetch needs you: run git fetch there once`],
    ['gone on the remote', { code: 128, stdout: '', stderr: "fatal: couldn't find remote ref refs/heads/main\n" }, `${PAYMENTS}: main is gone on origin`],
    ['a lock file', { code: 128, stdout: '', stderr: "error: cannot lock ref 'refs/remotes/origin/main': Unable to create '/code/payments/.git/refs/remotes/origin/main.lock': File exists.\n" }, `${PAYMENTS}: a lock file is left: /code/payments/.git/refs/remotes/origin/main.lock; delete it when no git is running`],
    ['an old git', { code: 129, stdout: '', stderr: "error: unknown option `porcelain'\nusage: git fetch [<options>]\n" }, `${PAYMENTS}: fetching needs git 2.41 or newer`],
    ['stopped at its time', { code: -1, stdout: '', stderr: 'stopped', failed: 'time' }, `${PAYMENTS}: fetch took longer than 60 s: run git fetch there once, or /crew fetch`],
  ]

  for (const [name, answer, line] of CASES) {
    test(`${name}: he reads "${line}" once, as a toast, a notification and a line, however many rounds end the same way`, async () => {
      const d = await failing(answer)

      expect(d.shown).toEqual({ toasts: [line], notified: [line], lines: [line] })
      await d.office.fetch('')
      await d.office.settled()
      for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)
      expect(d.shown.lines).toEqual([line])
      d.office.stop()
    })
  }

  test('the line is forgotten when that base is fetched with success again: the next failure of the same kind is told once more', async () => {
    const d = await failing(CASES[0]?.[1] as ExecEnd)
    const line = CASES[0]?.[2] ?? ''

    d.ok()
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([line])
    expect(d.stored().bases[0]?.last?.end).toBe('ok')

    // It fails again.
    d.sys.onExec(argv => (argv.includes('fetch') ? (CASES[0]?.[1] as ExecEnd) : (d.git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    await d.look(10 * MINUTE)
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([line, line])
    d.office.stop()
  })

  test('another reason for the same base is another line: each is told once', async () => {
    const d = await failing(CASES[0]?.[1] as ExecEnd)

    d.sys.onExec(argv => (argv.includes('fetch') ? (CASES[2]?.[1] as ExecEnd) : (d.git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    await d.look(10 * MINUTE)
    await d.look(10 * MINUTE)
    d.sys.onExec(argv => (argv.includes('fetch') ? (CASES[0]?.[1] as ExecEnd) : (d.git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([CASES[0]?.[2] ?? '', CASES[2]?.[2] ?? ''])
    d.office.stop()
  })

  test('one repository with two bases, one of them gone on the remote: the good fetch of the other base does not make the line be told again at every round', async () => {
    const d = await desk(THREE, (_, git) => void git.repo(SHOP).tips.get('origin')?.delete('refs/heads/release/2.5'))
    const line = `${SHOP}: release/2.5 is gone on origin`

    expect(d.shown.lines).toEqual([line])

    for (let round = 0; round < 4; round++) await d.look(10 * MINUTE)

    // Each round fetched the branch `main` of the same repository with success.
    expect(fetches(d).filter(words => words.endsWith('+refs/heads/main:refs/remotes/origin/main')).length).toBeGreaterThanOrEqual(8)
    expect(d.shown.lines).toEqual([line])
    await d.look()
    expect(d.behind('search')).toEqual({ state: 'gone', count: null, base: 'release/2.5', target: 'origin/release/2.5', local: false, remote: 'origin', shallow: false, fetched: null, failed: null })
    expect(d.behind('catalog')).toMatchObject({ state: 'number', count: 3 })

    // The branch is back: the line is forgotten, and told again when it goes once more.
    d.repo(SHOP).tips.get('origin')?.set('refs/heads/release/2.5', THEIRS)
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.behind('search')).toMatchObject({ state: 'number', count: 3 })
    d.repo(SHOP).tips.get('origin')?.delete('refs/heads/release/2.5')
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([line, line])
    d.office.stop()
  })

  test('the same reason in two repositories is told for each', async () => {
    const d = await failing(CASES[2]?.[1] as ExecEnd, THREE)

    expect(d.shown.lines.sort()).toEqual([`${PAYMENTS}: the fetch needs you: run git fetch there once`, `${SHOP}: the fetch needs you: run git fetch there once`, `${SHOP}: the fetch needs you: run git fetch there once`])
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toHaveLength(3)
    d.office.stop()
  })

  test('a fetch that lost against another git at the same moment is no failure: nobody is told, and the time of the last good fetch stays', async () => {
    const d = await desk()
    const was = d.stored().bases[0]?.fetchedAt

    d.git.script('fetch', { code: 1, stdout: '', stderr: `error: cannot lock ref 'refs/remotes/origin/main': is at ${NEWER} but expected ${THEIRS}\n` })
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([])
    expect(d.stored().bases[0]?.fetchedAt).toBe(was)
    expect(d.stored().bases[0]?.last?.end).toBe('ok')
    d.office.stop()
  })

  test('a fetch that is not made is told once with its reason: an ssh program that is not OpenSSH, a remote that a helper program reaches', async () => {
    const plink = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).config.set('ssh.variant', 'plink'))

    expect(plink.shown.lines).toEqual([`${PAYMENTS}: not fetched by Crew: its ssh program is not OpenSSH`])
    await plink.look(10 * MINUTE)
    expect(plink.shown.lines).toHaveLength(1)
    expect(fetches(plink)).toEqual([])
    plink.office.stop()

    const ext = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).remotes.set('origin', 'ext::sh -c "touch /tmp/x"'))

    expect(ext.shown.lines).toEqual([`${PAYMENTS}: not fetched by Crew: the remote is reached by a helper program`])
    expect(fetches(ext)).toEqual([])
    // The numbers come by his own fetches alone.
    await ext.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main'\n`)
    await ext.look()
    expect(ext.behind('payments')).toMatchObject({ state: 'number', count: 3, failed: null })
    ext.office.stop()
  })

  test('what the repository’s own settings would start: each of the three lines is told once, as a toast, a notice and a line, and no fetch process is started in any round', async () => {
    const cases: [string, (repo: FakeRepo) => void][] = [
      ['the remote is reached by a helper program', repo => void repo.config.set('remote.origin.vcs', 'foo')],
      ["the repository's own config names a credential helper", repo => void repo.config.set('credential.helper', '!f() { echo password=x; }; f')],
      ["the repository's own config names an ssh command Crew does not run by itself", repo => void repo.config.set('core.sshcommand', 'ssh -o ProxyCommand=/home/b/x.sh')],
    ]

    for (const [reason, set] of cases) {
      const d = await desk(TEAM, (_, git) => set(git.repo(PAYMENTS)))
      const line = `${PAYMENTS}: not fetched by Crew: ${reason}`

      expect(d.shown).toEqual({ toasts: [line], notified: [line], lines: [line] })

      for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)

      expect(d.shown.lines).toEqual([line])
      expect(fetches(d)).toEqual([])
      // What was asked each round is the three questions, and never the fetch.
      expect(d.asked().filter(words => words.startsWith('config ')).length).toBeGreaterThanOrEqual(4)
      expect(d.stored().bases[0]?.last).toMatchObject({ end: 'skip', line })
      d.office.stop()
    }
  })

  test('an ssh command of the owner’s own global config does not stop the office’s fetch, whatever it holds: nothing is told, and the fetch runs with it as it is', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).scoped.push({ scope: 'global', key: 'core.sshcommand', value: "'C:\\Windows\\System32\\OpenSSH\\ssh.exe' -o ProxyCommand=/home/b/x.sh" }))

    expect(d.shown).toEqual({ toasts: [], notified: [], lines: [] })
    expect(fetches(d)).toHaveLength(1)
    expect(d.sys.execs.find(one => one.argv.includes('fetch'))?.opts.env?.GIT_SSH_COMMAND).toBe("'C:\\Windows\\System32\\OpenSSH\\ssh.exe' -o ProxyCommand=/home/b/x.sh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2")
    d.office.stop()
  })

  test('a plain ssh command of the repository’s own config: the office’s fetch runs with its own four options directly behind the program', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).config.set('core.sshcommand', 'ssh -i ~/.ssh/id_work -o ConnectTimeout=999'))

    expect(d.shown.lines).toEqual([])
    expect(d.sys.execs.find(one => one.argv.includes('fetch'))?.opts).toEqual({ timeoutMs: FETCH_MS, env: fetchEnv('ssh', '-i ~/.ssh/id_work -o ConnectTimeout=999') })
    expect(d.sys.execs.find(one => one.argv.includes('fetch'))?.opts.env?.GIT_SSH_COMMAND).toBe('ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2 -i ~/.ssh/id_work -o ConnectTimeout=999')
    d.office.stop()
  })

  test('a helper of the owner’s own does not stop the office’s fetch, and nothing is told', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).scoped.push({ scope: 'global', key: 'credential.helper', value: 'osxkeychain' }))

    expect(d.shown.lines).toEqual([])
    expect(fetches(d)).toHaveLength(1)
    d.office.stop()
  })

  test('one reason put right shows the next: each reason of a fetch that is not made is told once by itself, and all are forgotten after a good fetch', async () => {
    const d = await desk(TEAM, (_, git) => {
      git.repo(PAYMENTS).config.set('credential.helper', 'store')
      git.repo(PAYMENTS).config.set('core.sshcommand', 'ssh -o ProxyCommand=/home/b/x.sh')
    })
    const helper = `${PAYMENTS}: not fetched by Crew: the repository's own config names a credential helper`
    const ssh = `${PAYMENTS}: not fetched by Crew: the repository's own config names an ssh command Crew does not run by itself`

    expect(d.shown.lines).toEqual([helper])

    // He moves the helper to his own config: the ssh command is what stops the fetch now, and he is told.
    d.repo(PAYMENTS).config.delete('credential.helper')
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([helper, ssh])
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([helper, ssh])
    expect(fetches(d)).toEqual([])

    // He moves the command to his own global config, as it is: the fetch is made, and both lines are forgotten.
    d.repo(PAYMENTS).config.delete('core.sshcommand')
    d.repo(PAYMENTS).scoped.push({ scope: 'global', key: 'core.sshcommand', value: 'ssh -o ProxyCommand=/home/b/x.sh' })
    await d.look(10 * MINUTE)
    expect(fetches(d)).toHaveLength(1)
    d.repo(PAYMENTS).config.set('credential.helper', 'store')
    await d.look(10 * MINUTE)
    expect(d.shown.lines).toEqual([helper, ssh, helper])
    d.office.stop()
  })

  test('what was told is not told again by the office that starts next, as long as no fetch of that base ended well', async () => {
    const d = await failing(CASES[0]?.[1] as ExecEnd)

    await d.restart()
    expect(d.shown.lines).toEqual([])
    expect(d.sys.execs.filter(one => one.argv.includes('fetch'))).toHaveLength(2)
    d.office.stop()
  })
})

describe('the count, under its limits', () => {
  test('looks in a row where nothing moved start no process at all, in the office that holds the folder', async () => {
    const d = await desk()

    await d.look()

    const before = d.gits()

    // 9 minutes of looks, 5 seconds apart: no round is due in them.
    for (let passed = 0; passed < 9 * MINUTE; passed += 5 * SECOND) await d.look()

    // Not one git command, whatever it would have asked.
    expect(d.gits()).toBe(before)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    d.office.stop()
  })

  test('one count for a pair of commits: a round that brought nothing counts nothing again', async () => {
    const d = await desk()

    await d.look()
    expect(d.asked().filter(words => words.startsWith('rev-list'))).toEqual([`rev-list --count ${OURS}..${THEIRS} --`])
    await d.look(10 * MINUTE)
    await d.look()
    expect(fetches(d)).toHaveLength(2)
    expect(d.asked().filter(words => words.startsWith('rev-list'))).toHaveLength(1)
    d.office.stop()
  })

  test('the count runs with 5 seconds and with no fetch of what a clone lacks', async () => {
    const d = await desk()

    await d.look()
    expect(d.sys.execs.find(one => one.argv.includes('rev-list'))).toEqual({ argv: ['git', '-C', PAYMENTS, 'rev-list', '--count', `${OURS}..${THEIRS}`, '--'], opts: { timeoutMs: 5000, env: { GIT_NO_LAZY_FETCH: '1' } } })
    d.office.stop()
  })

  test('a fetch that moved the target: one count for the new pair, and the number follows', async () => {
    const d = await desk()

    await d.look()
    d.repo(PAYMENTS).tips.get('origin')?.set('refs/heads/main', NEWER)
    d.repo(PAYMENTS).behind.set(`${OURS}..${NEWER}`, 5)
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 5 })
    expect(d.asked().filter(words => words.startsWith('rev-list'))).toEqual([`rev-list --count ${OURS}..${THEIRS} --`, `rev-list --count ${OURS}..${NEWER} --`])
    d.office.stop()
  })

  test('the seat’s own commit moved (the member committed): one count, at the look that reads the new commit', async () => {
    const d = await desk()

    await d.look()
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${MOVED}\n`)
    d.repo(PAYMENTS).behind.set(`${MOVED}..${THEIRS}`, 0)

    const before = d.git.asked.length

    await d.look(15 * SECOND)
    expect(d.asked(before)).toEqual([`rev-list --count ${MOVED}..${THEIRS} --`])
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 0 })
    await d.look()
    expect(d.asked(before)).toHaveLength(1)
    d.office.stop()
  })

  test('a commit that moves again and again (a rebase): at most one count in 10 seconds, and the last move is followed by one', async () => {
    const d = await desk()

    // The count of the office's start is more than 10 seconds back.
    await d.look(15 * SECOND)

    const before = d.asked().filter(words => words.startsWith('rev-list')).length
    const commits = ['1', '2', '3', '4', '5', '6', '7'].map(digit => digit.repeat(40))

    for (const commit of commits) d.repo(PAYMENTS).behind.set(`${commit}..${THEIRS}`, Number(commit[0]))

    // A look every 2 seconds, and the commit is another one at each: 14 seconds of it. Counted: the first move, and
    // the one that is there 10 seconds later.
    for (const commit of commits) {
      d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${commit}\n`)
      await d.look(2 * SECOND)
    }

    expect(d.asked().filter(words => words.startsWith('rev-list')).length - before).toBe(2)
    // The last move is counted as soon as the 10 seconds allow.
    await d.look(10 * SECOND)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 7 })
    expect(d.asked().filter(words => words.startsWith('rev-list')).length - before).toBe(3)
    d.office.stop()
  })

  test('a count that failed: no number, nothing beside the branch, and not again within a minute', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).behind.clear())

    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'wait', count: null, target: 'origin/main' })

    const asked = (): number => d.asked().filter(words => words.startsWith('rev-list')).length
    const before = asked()

    for (let passed = 0; passed < 45 * SECOND; passed += 5 * SECOND) await d.look()

    expect(asked()).toBe(before)
    d.repo(PAYMENTS).behind.set(`${OURS}..${THEIRS}`, 3)
    await d.look(15 * SECOND)
    expect(asked()).toBe(before + 1)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    d.office.stop()
  })

  test('where the refs are packed: git is asked once for that state of `packed-refs`, and looks in a row then start no process', async () => {
    const d = await desk(TEAM, async (sys, git) => {
      for (const path of [...sys.files.keys()]) if (path.startsWith(`${PAYMENTS}/.git/refs/`)) sys.files.delete(path)

      git.repo(PAYMENTS).refs.set('refs/heads/crew/payments/W-1', OURS)
      git.repo(PAYMENTS).refs.set('refs/remotes/origin/main', THEIRS)
      await sys.write(`${PAYMENTS}/.git/packed-refs`, `# pack-refs with: peeled fully-peeled sorted \n${OURS} refs/heads/crew/payments/W-1\n${THEIRS} refs/remotes/origin/main\n`)
    })

    await d.look()
    expect(d.asked().filter(words => words.startsWith('rev-parse refs/'))).toEqual(['rev-parse refs/heads/crew/payments/W-1 refs/remotes/origin/main'])
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })

    const before = d.gits()

    for (let passed = 0; passed < 9 * MINUTE; passed += 5 * SECOND) await d.look()

    expect(d.gits()).toBe(before)
    expect(d.stored().seats.payments?.from?.folder.from).toBe('packed')
    d.office.stop()
  })

  test('25 minutes after the last fetch the number leaves and the place reads `stale`; the next good fetch brings it back without a new count', async () => {
    const d = await desk()

    await d.look()
    await d.office.fetch('off')

    const at = d.stored().bases[0]?.fetchedAt ?? 0

    d.sys.clock.now = at + 25 * MINUTE
    d.office.kick()
    await d.office.settled()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    await d.look(SECOND)
    expect(d.behind('payments')).toMatchObject({ state: 'stale', count: null, fetched: { at } })

    const counted = d.asked().filter(words => words.startsWith('rev-list')).length

    await d.office.fetch('')
    await d.office.settled()
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    expect(d.asked().filter(words => words.startsWith('rev-list')).length).toBe(counted)
    d.office.stop()
  })

  test('a shallow clone is named with the number', async () => {
    const d = await desk(TEAM, sys => void sys.files.set(`${PAYMENTS}/.git/shallow`, `${THEIRS}\n`))

    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, shallow: true })
    expect(d.stored().seats.payments?.shallow).toBe(true)
    d.office.stop()
  })

  test('a seat that leaves the team is forgotten: its numbers leave the file, and no question is asked about it any more', async () => {
    const d = await desk(THREE)

    await d.look()
    expect(Object.keys(d.stored().seats).sort()).toEqual(['catalog', 'payments', 'search'])
    expect(await fire(d.office, 'search')).toContain('search was let go')
    await d.look()
    expect(Object.keys(d.stored().seats).sort()).toEqual(['catalog', 'payments'])
    expect(d.stored().bases.map(one => `${one.source} ${one.base}`)).toEqual([`${PAYMENTS} main`, `${SHOP} main`])

    const before = d.git.asked.length

    await d.look(10 * MINUTE)
    expect(d.git.asked.slice(before).some(words => words.includes('release/2.5'))).toBe(false)
    d.office.stop()
  })
})

describe('`.crew/sync.json`', () => {
  test('what is written: the switch; for the base what it follows, when it was fetched and how the fetch ended; for the seat the target, both commits, the number and what each commit was read from', async () => {
    const d = await desk()

    await d.look()

    const at = d.stored().bases[0]?.fetchedAt ?? 0

    expect(JSON.parse(d.sys.files.get(syncPath(OFFICE)) ?? '')).toEqual({
      v: 1,
      fetch: true,
      bases: [{ source: PAYMENTS, base: 'main', follows: { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }, fetchedAt: at, last: { end: 'ok', at } }],
      seats: {
        payments: {
          target: { ref: 'refs/remotes/origin/main', short: 'origin/main', local: false, commit: THEIRS },
          commit: OURS,
          behind: 3,
          from: { folder: { from: 'file', ref: 'refs/heads/crew/payments/W-1', text: OURS }, target: { from: 'file', ref: 'refs/remotes/origin/main', text: THEIRS } },
          // Part B: the copy of the marks of its core, and what the last look at the core found for these commits.
          marks: { seen: [OURS] },
          core: { target: THEIRS, folder: OURS, marks: `|${OURS}`, at: expect.any(Number), count: 3 },
        },
      },
    })
    d.office.stop()
  })

  test('written only when something in it changed: looks in a row where nothing moved write nothing', async () => {
    const d = await desk()

    await d.look()

    const writes: string[] = []
    const write = d.sys.write

    d.sys.write = async (path, text) => {
      if (path === syncPath(OFFICE)) writes.push(text)

      return write(path, text)
    }

    // The desk's office took its own copy of `sys`: count by the file's time instead.
    const before = (await d.sys.list(`${OFFICE}/.crew`)).find(one => one.name === 'sync.json')?.mtimeMs

    for (let passed = 0; passed < 9 * MINUTE; passed += 5 * SECOND) await d.look()

    expect((await d.sys.list(`${OFFICE}/.crew`)).find(one => one.name === 'sync.json')?.mtimeMs).toBe(before)
    // A round that ended well changes the time of the last fetch: one write.
    await d.look(MINUTE)
    expect((await d.sys.list(`${OFFICE}/.crew`)).find(one => one.name === 'sync.json')?.mtimeMs).toBeGreaterThan(before ?? 0)
    d.office.stop()
  })

  test('a failed fetch is written with its line; the time of the last good fetch stays beside it', async () => {
    const d = await desk()
    const good = d.stored().bases[0]?.fetchedAt

    d.git.script('fetch', { code: 128, stdout: '', stderr: 'fatal: unable to access: Could not resolve host: example.com\n' })
    await d.look(10 * MINUTE)
    expect(d.stored().bases[0]).toMatchObject({ fetchedAt: good, last: { end: 'failed', at: d.sys.clock.now, line: `${PAYMENTS}: fetch failed: fatal: unable to access: Could not resolve host: example.com` } })
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, fetched: { at: good }, failed: { at: d.stored().bases[0]?.last?.at } })
    d.office.stop()
  })

  test('an office that starts reads the numbers that are written down: where nothing moved it counts nothing again', async () => {
    const d = await desk()

    await d.look()
    await d.restart()
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3 })
    expect(d.asked().filter(words => words.startsWith('rev-list'))).toHaveLength(1)
    d.office.stop()
  })

  test('fields this build does not know (a later build’s marks of a seat, a field of the whole file) are still there after the office wrote the file', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), `${JSON.stringify({ v: 1, fetch: true, later: { x: 1 }, bases: [], seats: { payments: { seen: OURS, synced: THEIRS } } })}\n`)
    })

    await d.look()

    const file = JSON.parse(d.sys.files.get(syncPath(OFFICE)) ?? '') as { later?: unknown; seats: Record<string, Record<string, unknown>> }

    expect(file.later).toEqual({ x: 1 })
    expect(file.seats.payments).toMatchObject({ seen: OURS, synced: THEIRS, behind: 3, commit: OURS })
    d.office.stop()
  })

  test('a file that is there and cannot be read: the office fetches nothing by itself and leaves the file as it is, he is told once, and `/crew fetch off` writes it anew', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":fal')
    })

    for (let round = 0; round < 2; round++) await d.look(10 * MINUTE)

    expect(d.count()).toBe(0)
    expect(d.sys.files.get(syncPath(OFFICE))).toBe('{"v":1,"fetch":fal')
    expect(d.shown.lines).toEqual(['crew: fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew'])
    expect(d.behind('payments')).toBeNull()
    expect(await d.office.fetch('off')).toBe('fetching is off')
    expect(d.stored()).toMatchObject({ v: 1, fetch: false })
    d.office.stop()
  })

  test('a broken file that reads again is taken up: its switch holds', async () => {
    const d = await desk(TEAM, async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,')
    })

    await d.sys.write(syncPath(OFFICE), '{"v":1,"fetch":false,"bases":[],"seats":{}}\n')
    await d.look()
    await d.look(10 * MINUTE)
    expect(fetches(d)).toEqual([])
    expect(d.asked().filter(words => words.startsWith('for-each-ref'))).toHaveLength(1)
    d.office.stop()
  })
})

describe('the line about a `.crew/sync.json` that cannot be read', () => {
  test('it is whole however long the office\u2019s path is: with a folder of 200 characters the words that say what to do are all there', async () => {
    const LONG = `C:\\Users\\b\\crew\\shop-${'x'.repeat(179)}`
    const shown: Shown = { toasts: [], notified: [], lines: [] }
    const sys = fakeSys({ home: 'C:\\Users\\b' })

    expect(LONG).toHaveLength(200)
    sys.onExec(argv => (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
    await saveCrew(sys, LONG, newCrew('shop', SID, 0))
    await sys.write(syncPath(LONG), '{"v":1,"fetch":fal')

    const office = createOffice({ sys, office: LONG, pluginRoot: 'C:\\Users\\b\\tools\\crew', nonce: 'one', sessionId: async () => SID, submit: async () => undefined, ui: { changed: () => undefined, toast: text => void shown.toasts.push(text), notify: text => void shown.notified.push(text), line: text => void shown.lines.push(text) }, autoTick: false })

    await office.start()
    await office.settled()
    sys.clock.now += 5 * SECOND
    office.kick()
    await office.settled()
    expect(shown.lines).toEqual(['crew: fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew'])
    expect(shown.toasts).toEqual(['fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew'])
    // The file is still the one that could not be read, at the office's own path.
    expect(sys.files.get(syncPath(LONG))).toBe('{"v":1,"fetch":fal')
    office.stop()
  })
})

describe('a team in which nobody works in a copy', () => {
  test('nothing is asked, nothing is fetched and no file is written, at the start and 10 minutes later; `/crew fetch` has nothing to fetch', async () => {
    const d = await desk([])

    await d.look()
    await d.look(10 * MINUTE)
    expect(d.count()).toBe(0)
    expect(d.sys.files.has(syncPath(OFFICE))).toBe(false)
    expect(await d.office.fetch('')).toBe('nothing to fetch')
    expect(d.sys.files.has(syncPath(OFFICE))).toBe(false)
    // The switch is something to write.
    expect(await d.office.fetch('off')).toBe('fetching is off')
    expect(d.stored()).toEqual({ v: 1, fetch: false, bases: [], seats: {} })
    d.office.stop()
  })
})

describe('an office that only looks (another one holds the folder)', () => {
  test('it draws what is stored and starts no process for it, at its start and at looks in a row', async () => {
    const d = await desk()

    await d.look()

    const before = d.git.asked.length
    const other = await d.second()

    for (let n = 0; n < 20; n++) await other.look()

    expect(other.office.view().halted).toBe(OFFICE_ELSEWHERE)
    expect(other.row('payments').behind).toMatchObject({ state: 'number', count: 3, target: 'origin/main' })
    // The one question it does ask is step 6's: where each folder's git folder lies. (The office that holds the
    // folder looked 20 times too, and asked nothing: nothing moved.)
    expect(d.git.asked.slice(before).filter(words => words !== 'rev-parse --absolute-git-dir')).toEqual([])
    other.office.stop()
    d.office.stop()
  })

  test('it shows the number only while the commits it reads itself are the stored ones: a commit that moved takes the number away until the office has counted again', async () => {
    const d = await desk()

    await d.look()

    const other = await d.second()

    await other.look()
    expect(other.row('payments').behind).toMatchObject({ state: 'number', count: 3 })
    // The member commits. The office that holds the folder has not looked yet.
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${MOVED}\n`)
    d.repo(PAYMENTS).behind.set(`${MOVED}..${THEIRS}`, 1)
    await other.look(5 * SECOND, true)
    expect(other.row('payments').behind).toMatchObject({ state: 'wait', count: null })
    await other.look()
    expect(other.row('payments').behind).toMatchObject({ state: 'number', count: 1 })
    other.office.stop()
    d.office.stop()
  })

  test('where the refs are packed it still starts no process: the stored file says what each commit was read from, and it compares', async () => {
    const d = await desk(TEAM, async (sys, git) => {
      for (const path of [...sys.files.keys()]) if (path.startsWith(`${PAYMENTS}/.git/refs/`)) sys.files.delete(path)

      git.repo(PAYMENTS).refs.set('refs/heads/crew/payments/W-1', OURS)
      git.repo(PAYMENTS).refs.set('refs/remotes/origin/main', THEIRS)
      await sys.write(`${PAYMENTS}/.git/packed-refs`, `${OURS} refs/heads/crew/payments/W-1\n${THEIRS} refs/remotes/origin/main\n`)
    })

    await d.look()

    const before = d.git.asked.length
    const other = await d.second()

    for (let n = 0; n < 10; n++) await other.look()

    expect(other.row('payments').behind).toMatchObject({ state: 'number', count: 3 })
    expect(d.git.asked.slice(before).filter(words => words !== 'rev-parse --absolute-git-dir')).toEqual([])
    // `packed-refs` is written again (his `git gc`): the number is not shown until the office has asked git anew.
    d.sys.clock.now += SECOND
    await d.sys.write(`${PAYMENTS}/.git/packed-refs`, `${OURS} refs/heads/crew/payments/W-1\n${THEIRS} refs/remotes/origin/main\n# again\n`)
    await other.look(5 * SECOND, true)
    expect(other.row('payments').behind).toMatchObject({ state: 'wait', count: null })
    expect(d.git.asked.slice(before).filter(words => words !== 'rev-parse --absolute-git-dir')).toEqual([])
    other.office.stop()
    d.office.stop()
  })

  test('it never writes the file, and no file means nothing to show', async () => {
    const d = await desk()

    await d.look()
    d.sys.files.delete(syncPath(OFFICE))

    const other = await d.second()

    await other.look(5 * SECOND, true)
    expect(other.row('payments').behind).toBeNull()
    expect(d.sys.files.has(syncPath(OFFICE))).toBe(false)
    other.office.stop()
    d.office.stop()
  })

  test('the 25 minutes hold for it too: a stored number of a target that was fetched 26 minutes ago reads `stale`', async () => {
    const d = await desk()

    await d.look()
    await d.office.fetch('off')

    const other = await d.second()

    await other.look(26 * MINUTE)
    expect(other.row('payments').behind).toMatchObject({ state: 'stale', count: null })
    other.office.stop()
    d.office.stop()
  })
})

describe('`/crew set <name> base=<branch>`', () => {
  /** An office whose member has a conversation of 90,000 tokens that last ran 10 minutes ago with a model that has a price. */
  async function ran(): Promise<Desk> {
    const d = await desk(TEAM, async (sys, git) => {
      git.repo(PAYMENTS).branches.add('release/2.5')

      const host = await loadHost(sys, OFFICE)

      if (host.state === 'broken') throw new Error('no books')

      const books = host.state === 'ok' ? host.host : newHost()

      books.seats.payments = { runs: 3, costUsd: 1, tokensIn: 0, tokensOut: 0, contextTokens: 90_000, baseline: 0, lastRunAt: sys.clock.now - 10 * MINUTE, attempts: 0, directorySeen: 0, lastRequestAt: sys.clock.now - 10 * MINUTE, model: 'claude-fable-5-2', cacheShort: false, launchKey: launchKey(effective(crewOf(TEAM), crewOf(TEAM).members[0] as Member)) }
      await saveHost(sys, OFFICE, books)
    })

    return d
  }

  test('the answer, the roster, and what it asks: one short question to git', async () => {
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).branches.add('release/2.5'))
    const before = d.git.asked.length

    expect(await d.office.set('payments', ['base=release/2.5'])).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew')
    expect(d.git.asked.slice(before).filter(words => words.startsWith('for-each-ref'))[0]).toBe(`${FOLLOWS} refs/heads/release/2.5`)

    const crew = await loadCrew(d.sys, OFFICE)

    expect(crew.state === 'ok' && crew.crew.members[0]?.base).toBe('release/2.5')
    d.office.stop()
  })

  test('a member that never ran has no conversation: nothing is billed anew', async () => {
    const d = await desk(TEAM, async (sys, git) => {
      git.repo(PAYMENTS).branches.add('release/2.5')

      const crew = crewOf(TEAM)

      await saveCrew(sys, OFFICE, { ...crew, members: crew.members.map(one => ({ ...one, started: false })) })
    })

    expect(await d.office.set('payments', ['base', 'release/2.5'])).toBe('payments: base release/2.5 · from its next wake')
    d.office.stop()
  })

  test('the base it already has: the same answer without "billed anew", and its row stays as it was', async () => {
    const d = await ran()

    await d.look()
    expect(d.row('payments').warmth).toBe('warm')
    expect(await d.office.set('payments', ['base=main'])).toBe('payments: base main · from its next wake')
    expect(d.row('payments').warmth).toBe('warm')
    d.office.stop()
  })

  test('a warm seat with a conversation: the answer names the price, and its row does not read `warm` after the command', async () => {
    const d = await ran()

    await d.look()
    expect(d.row('payments')).toMatchObject({ warmth: 'warm', nextUsd: null })

    const answer = await d.office.set('payments', ['base=release/2.5'])

    // 90,000 tokens written to the cache anew, at the price of the model that last ran.
    expect(answer).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew (~$1.44)')
    // The row's own price is the one the answer named.
    expect(d.row('payments')).toMatchObject({ warmth: 'cold', nextUsd: 1.44 })

    const books = await loadHost(d.sys, OFFICE)

    expect(books.state === 'ok' && books.host.seats.payments?.launchBase).toBe('main')
    // Back to the base of its last run: what that run cached is read again.
    expect(await d.office.set('payments', ['base=main'])).toBe('payments: base main · from its next wake')
    expect(d.row('payments').warmth).toBe('warm')
    d.office.stop()
  })

  test('no seat turns cold by the upgrade alone: books that name no base of the last run leave a warm seat warm', async () => {
    const d = await ran()

    await d.look()

    const books = await loadHost(d.sys, OFFICE)

    expect(books.state === 'ok' && books.host.seats.payments?.launchBase).toBeUndefined()
    expect(d.row('payments').warmth).toBe('warm')
    d.office.stop()
  })

  /** An office whose repository has one more branch, `release/2.5`, which follows the remote's: the tracking ref stands on `THEIRS`, the remote on `NEWER`, 7 commits ahead of the copy. */
  function withRelease(more?: (sys: FakeSys, git: FakeGit) => void | Promise<void>): Promise<Desk> {
    return desk(TEAM, async (sys, git) => {
      const repo = git.repo(PAYMENTS)

      repo.branches.add('release/2.5')
      repo.upstreams.set('release/2.5', { remote: 'origin', merge: 'refs/heads/release/2.5' })
      repo.tips.get('origin')?.set('refs/heads/release/2.5', NEWER)
      sys.files.set(`${PAYMENTS}/.git/refs/remotes/origin/release/2.5`, `${THEIRS}\n`)
      repo.behind.set(`${OURS}..${NEWER}`, 7)
      await more?.(sys, git)
    })
  }

  const RELEASE = '+refs/heads/release/2.5:refs/remotes/origin/release/2.5'
  const specs = (d: Desk): string[] => fetches(d).map(words => words.split(' ').pop() ?? '')

  test('the new base is fetched at once: that one base, with the 60 seconds of a round; the number shows at the next look, and the 10 minutes to the next round go on as they were', async () => {
    const d = await withRelease()
    const started = d.sys.clock.now

    await d.look(MINUTE)
    expect(await d.office.set('payments', ['base=release/2.5'])).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew')
    await d.office.settled()
    expect(d.stored().bases.find(one => one.base === 'release/2.5')?.follows).toEqual({ kind: 'remote', upstream: 'refs/remotes/origin/release/2.5', remote: 'origin', remoteRef: 'refs/heads/release/2.5', short: 'origin/release/2.5' })
    expect(specs(d)).toEqual(['+refs/heads/main:refs/remotes/origin/main', RELEASE])
    expect(d.sys.execs.filter(one => one.argv.includes('fetch')).map(one => one.opts.timeoutMs)).toEqual([FETCH_MS, FETCH_MS])
    await d.look()
    // Fetched a moment ago: the number is of the commit the fetch brought.
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 7, base: 'release/2.5', target: 'origin/release/2.5', fetched: { daysAgo: 0 } })
    expect(d.stored().bases.map(one => one.base)).toEqual(['release/2.5'])
    expect(d.shown.lines).toEqual([])
    // No round: the next one comes 10 minutes after the start's, and fetches the base the team has now.
    await d.look(started + 10 * MINUTE - SECOND - d.sys.clock.now)
    expect(specs(d)).toHaveLength(2)
    await d.look(SECOND)
    expect(specs(d)).toEqual(['+refs/heads/main:refs/remotes/origin/main', RELEASE, RELEASE])
    d.office.stop()
  })

  test('the answer does not wait for that fetch: it is there while the fetch is still under way', async () => {
    const gate = latch()
    const d = await withRelease()

    d.hold.until = gate.opened
    expect(await d.office.set('payments', ['base=release/2.5'])).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew')
    await until(() => d.hold.waiting.length === 1)
    expect(d.hold.waiting).toEqual([`${PAYMENTS} ${RELEASE}`])
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    d.office.stop()
  })

  test('with fetching off the command fetches nothing: what the new base follows is asked and written down, and the target reads `not fetched` until he fetches', async () => {
    const d = await withRelease()

    await d.office.fetch('off')
    await d.office.set('payments', ['base=release/2.5'])
    await d.office.settled()
    expect(specs(d)).toEqual(['+refs/heads/main:refs/remotes/origin/main'])
    expect(d.stored().bases.find(one => one.base === 'release/2.5')?.follows).toMatchObject({ kind: 'remote', short: 'origin/release/2.5' })
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'stale', base: 'release/2.5', target: 'origin/release/2.5', fetched: null })
    // `/crew fetch` fetches it.
    await d.office.fetch('')
    await d.office.settled()
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 7, target: 'origin/release/2.5' })
    d.office.stop()
  })

  test('where `.crew/sync.json` cannot be read the switch is not known, and the command fetches nothing', async () => {
    const d = await withRelease(async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":fal')
    })

    expect(await d.office.set('payments', ['base=release/2.5'])).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew')
    await d.office.settled()
    await d.look()
    expect(fetches(d)).toEqual([])
    d.office.stop()
  })

  test('nothing is fetched where the command changed nothing (the base it already has), and where the new base follows no branch of a remote', async () => {
    const d = await withRelease((_, git) => void git.repo(PAYMENTS).branches.add('lonely'))

    await d.office.set('payments', ['base=main'])
    await d.office.settled()
    expect(fetches(d)).toHaveLength(1)

    const before = d.git.asked.length

    await d.office.set('payments', ['base=lonely'])
    await d.office.settled()
    expect(fetches(d)).toHaveLength(1)
    // One question, the command's own: no fetch was begun that would have asked a second time.
    expect(d.git.asked.slice(before).filter(words => words.startsWith(FOLLOWS))).toEqual([`${FOLLOWS} refs/heads/lonely`])
    await d.look()
    expect(d.behind('payments')).toMatchObject({ base: 'lonely', target: 'lonely', local: true })
    d.office.stop()
  })

  test('a fetch of that base that is already under way is shared: the command starts no second one', async () => {
    const gate = latch()
    const d = await desk(THREE)

    // A round is under way: the two repositories side by side, the second base of the one behind its first.
    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    await until(() => d.hold.waiting.length === 2)

    const before = fetches(d).length

    // `catalog` gets the base `search` has: its fetch is queued in the round that is out.
    expect(await d.office.set('catalog', ['base=release/2.5'])).toStartWith('catalog: base release/2.5 · from its next wake')
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(specs(d).slice(before).filter(spec => spec === RELEASE)).toHaveLength(1)
    expect(d.hold.most).toBe(1)
    d.office.stop()
  })

  test('refused, word for word: no such member, the manager, a member without a copy, a name that cannot be a base, a branch under `crew/`', async () => {
    const d = await desk(TEAM, async sys => {
      const crew = crewOf(TEAM)
      const made = addMember(crew, { name: 'inplace', kind: 'service', root: '/code/inplace', office: OFFICE, protect: [], home: HOME, sessionId: 'inplace0-0000-4000-8000-000000000000', now: 0 })

      if ('error' in made) throw new Error(made.error)

      sys.files.set('/code/inplace/go.mod', 'module x\n')
      await saveCrew(sys, OFFICE, made.crew)
    })
    const before = d.count()

    expect(await d.office.set('nobody', ['base=main'])).toBe('No member named nobody.')
    expect(await d.office.set('manager', ['base=main'])).toBe('manager has no copy')
    expect(await d.office.set('inplace', ['base=main'])).toBe('inplace has no copy')
    expect(await d.office.set('payments', ['base=-x'])).toBe('"-x" cannot be a base')
    expect(await d.office.set('payments', ['base=a;b'])).toBe('"a;b" cannot be a base')
    expect(await d.office.set('payments', ['base='])).toBe('"" cannot be a base')
    expect(await d.office.set('payments', ['base=crew/payments/W-1'])).toBe("crew/… is a member's own branch")
    expect(await d.office.set('payments', ['base=main', 'model=opus'])).toBe('base is set by itself: /crew set <name> base=<branch>')
    // None of these asked git anything, and the base is what it was.
    expect(d.count()).toBe(before)

    const crew = await loadCrew(d.sys, OFFICE)

    expect(crew.state === 'ok' && crew.crew.members[0]?.base).toBe('main')
    d.office.stop()
  })

  test('no such branch: `no branch release/2.5 in <folder>`; where a remote has it, how he makes it, with the first such remote by name', async () => {
    const d = await desk()
    const before = d.git.asked.length

    expect(await d.office.set('payments', ['base=release/2.5'])).toBe(`no branch release/2.5 in ${PAYMENTS}`)
    // Three short questions: the branch, the remotes, the branch on each of them.
    expect(d.git.asked.slice(before).filter(words => STEP7.test(words))).toEqual([`${FOLLOWS} refs/heads/release/2.5`, 'remote', 'for-each-ref --format=%(refname) refs/remotes/origin/release/2.5'])

    d.repo(PAYMENTS).remotes.set('backup', '/mnt/backup/payments.git')
    d.sys.files.set(`${PAYMENTS}/.git/refs/remotes/origin/release/2.5`, `${THEIRS}\n`)
    expect(await d.office.set('payments', ['base=release/2.5'])).toBe(`no local branch release/2.5 in ${PAYMENTS} (git branch release/2.5 origin/release/2.5 makes it)`)
    d.sys.files.set(`${PAYMENTS}/.git/refs/remotes/backup/release/2.5`, `${THEIRS}\n`)
    expect(await d.office.set('payments', ['base=release/2.5'])).toBe(`no local branch release/2.5 in ${PAYMENTS} (git branch release/2.5 backup/release/2.5 makes it)`)

    const crew = await loadCrew(d.sys, OFFICE)

    expect(crew.state === 'ok' && crew.crew.members[0]?.base).toBe('main')
    d.office.stop()
  })

  test('the branch must be there by its exact name: `release` is no branch where only `release/2.5` is, on his side and on the remote’s', async () => {
    const d = await desk(TEAM, (sys, git) => {
      git.repo(PAYMENTS).branches.add('release/2.5')
      sys.files.set(`${PAYMENTS}/.git/refs/remotes/origin/release/2.5`, `${THEIRS}\n`)
    })

    expect(await d.office.set('payments', ['base=release'])).toBe(`no branch release in ${PAYMENTS}`)
    d.office.stop()
  })

  test('git does not answer: nothing is changed, and the answer says so', async () => {
    const d = await desk()

    d.git.script('for-each-ref', { code: -1, stdout: '', stderr: 'the command ran longer than 5000 ms and was stopped' })
    expect(await d.office.set('payments', ['base=main'])).toBe(`git did not answer in ${PAYMENTS}: the base stays as it is`)
    d.office.stop()
  })

  test('the question to git stands outside the office’s mutex: while git has not answered, another action of his goes through', async () => {
    const gate = latch()
    const d = await desk(TEAM, (_, git) => void git.repo(PAYMENTS).branches.add('release/2.5'))
    const exec = d.sys.exec
    let held = 0

    // The desk's office calls the stand-in machine through `this.sys.exec`: hold the one question there.
    d.sys.exec = async (argv, opts) => {
      if (argv.some(word => word === 'refs/heads/release/2.5')) {
        held += 1
        await gate.opened
      }

      return exec(argv, opts)
    }

    const answer = d.office.set('payments', ['base=release/2.5'])

    await until(() => held === 1)
    expect(await d.office.pause('payments', true)).toContain('payments')
    gate.open()
    expect(await answer).toContain('payments: base release/2.5 · from its next wake')
    d.sys.exec = exec
    d.office.stop()
  })

  test('other settings are set as before, and name no base', async () => {
    const d = await desk()

    expect(await d.office.set('payments', ['model=opus'])).toBe('payments: opus·medium from its next wake')
    d.office.stop()
  })
})

describe('the base of a seat’s last run, kept beside what warmth is judged by', () => {
  test('a run that is settled leaves the base it was started with in the books; with another base the seat is cold until it has run with that one', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      await run.card({ purpose: 'Owns orders' })
      await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: SIM_HOME })).toStartWith('hired orders')
    await sim.settle()
    expect(sim.crew().members[0]?.base).toBe('main')
    expect(sim.host().seats.orders?.launchBase).toBe('main')
    expect(sim.row('orders').warmth).toBe('warm')

    sim.git.repo('/code/orders').branches.add('release/2.5')
    expect(await sim.office.set('orders', ['base=release/2.5'])).toStartWith('orders: base release/2.5 · from its next wake · its next prompt is billed anew')
    expect(sim.row('orders').warmth).toBe('cold')
    expect(sim.host().seats.orders?.launchBase).toBe('main')

    // Its next run is told the new base, and what that run caches is read by the one after it.
    sim.script('orders', async run => {
      await run.send({ kind: 'report', status: 'done', text: 'Built.' })
    })
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    await sim.settle()
    expect(sim.host().seats.orders?.launchBase).toBe('release/2.5')
    expect(sim.row('orders').warmth).toBe('warm')

    // A clear starts a conversation that was told nothing yet: the books name no base of a last run.
    expect(await sim.office.clear('orders')).toContain('orders')
    expect(sim.host().seats.orders?.launchBase).toBeUndefined()
    sim.office.stop()
  })
})

describe('the base is changed while a run of the seat is in progress', () => {
  test('that run goes on with the old base, which it was told: when it has ended the books name the old base, and the seat’s row reads `cold`, not `warm`', async () => {
    const sim = await simOf()

    sim.script('orders', async run => {
      await run.card({ purpose: 'Owns orders' })
      await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: SIM_HOME })).toStartWith('hired orders')
    await sim.settle()
    expect(sim.host().seats.orders?.launchBase).toBe('main')
    sim.git.repo('/code/orders').branches.add('release/2.5')

    let answer = ''

    // The owner types the command while the member's run is at work.
    sim.script('orders', async run => {
      answer = await sim.office.set('orders', ['base=release/2.5'])
      await run.send({ kind: 'report', status: 'done', text: 'Built.' })
    })
    await sim.boss(async manager => {
      await manager.work({ action: 'open', title: 'checkout' })
      await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the orders part.' })
    })
    await sim.settle()
    expect(answer).toStartWith('orders: base release/2.5 · from its next wake')
    expect(sim.crew().members[0]?.base).toBe('release/2.5')
    // The run that just ended was started with the branch `main` as its base: its next prompt reads nothing of what it cached.
    expect(sim.host().seats.orders?.launchBase).toBe('main')
    expect(sim.row('orders').warmth).toBe('cold')
    sim.office.stop()
  })
})

describe('on a Windows-shaped machine: the repository as git spells it, the office as Windows does', () => {
  const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
  const WIN_SOURCE = 'C:/code/my shop'
  const WIN_GIT = `${WIN_SOURCE}/.git`

  test('a hire, the round, the line he reads, the number, the stored file and the command for the base', async () => {
    const lines: string[] = []
    const sys = fakeSys({ home: 'C:\\Users\\b', files: { 'C:\\code\\my shop\\go.mod': 'module shop\n', 'C:\\code\\my shop\\services\\catalog\\main.go': 'package catalog\n' } })
    const git = fakeGit(sys)
    const repo = git.repo(WIN_SOURCE)

    repo.remotes.set('origin', 'git@github.com:example-org/shop.git')
    repo.upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
    repo.behind.set(`${OURS}..${THEIRS}`, 3)
    sys.onExec((argv, opts) => git.exec(argv, opts) ?? (argv.includes('--version') ? { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' } : { code: 0, stdout: '[]', stderr: '' }))
    // A member's run stays at work until the office ends it.
    sys.onSpawn(async (_req, child) => {
      await child.stopped

      return { stdout: [], code: null }
    })
    await saveCrew(sys, WIN_OFFICE, newCrew('shop', SID, 0))

    const office = createOffice({ sys, office: WIN_OFFICE, pluginRoot: 'C:\\Users\\b\\tools\\crew', nonce: 'one', sessionId: async () => SID, submit: async () => undefined, ui: { changed: () => undefined, toast: () => undefined, notify: () => undefined, line: text => void lines.push(text) }, autoTick: false })
    const look = async (ms = 5 * SECOND): Promise<void> => {
      sys.clock.now += ms
      office.kick()
      // The onboarding run never ends here: the office is never at rest, so the looks are given turns instead.
      for (let turns = 0; turns < 3000; turns++) await Promise.resolve()
    }

    await office.start()
    expect(await office.hire({ path: 'services\\catalog', cwd: 'C:\\code\\my shop' })).toStartWith('hired catalog')

    const [member] = office.input().crew.members

    expect(member).toMatchObject({ source: WIN_SOURCE, base: 'main', worktree: `${WIN_OFFICE}\\members\\catalog\\repo` })
    // What a real git leaves in its folder for the copy and for the remote's branch.
    sys.files.set(`${WIN_GIT}/worktrees/repo/HEAD`, 'ref: refs/heads/crew/catalog/_home\r\n')
    sys.files.set(`${WIN_GIT}/worktrees/repo/commondir`, '../..\n')
    sys.files.set(`${WIN_GIT}/refs/heads/crew/catalog/_home`, `${OURS}\n`)
    sys.files.set(`${WIN_GIT}/refs/remotes/origin/main`, `${THEIRS}\n`)
    // The branch is gone on the remote at first.
    await look()
    await look()
    expect(lines.filter(line => line.includes('gone'))).toEqual([`${WIN_SOURCE}: main is gone on origin`])
    expect(sys.execs.find(one => one.argv.includes('fetch'))?.argv.slice(0, 3)).toEqual(['git', '-C', WIN_SOURCE])
    await look(10 * MINUTE)
    await look()
    expect(lines.filter(line => line.includes('gone'))).toHaveLength(1)

    // It is back.
    repo.tips.set('origin', new Map([['refs/heads/main', THEIRS]]))
    await look(10 * MINUTE)
    await look()
    await look()

    const row = office.view().rows.find(one => one.name === 'catalog')

    expect(row?.head).toEqual({ branch: 'crew/catalog/_home', commit: '' })
    expect(row?.behind).toMatchObject({ state: 'number', count: 3, target: 'origin/main' })

    const file = parseSync(sys.files.get(`${WIN_OFFICE}\\.crew\\sync.json`))

    expect(file?.bases.map(one => [one.source, one.base, one.last?.end])).toEqual([[WIN_SOURCE, 'main', 'ok']])
    expect(file?.seats.catalog).toMatchObject({ behind: 3, commit: OURS, from: { folder: { from: 'file', ref: 'refs/heads/crew/catalog/_home', text: OURS } } })
    // Gone once more: the line was forgotten by the good fetch, and is told again.
    repo.tips.get('origin')?.delete('refs/heads/main')
    await look(10 * MINUTE)
    await look()
    expect(lines.filter(line => line.includes('gone'))).toHaveLength(2)

    expect(await office.set('catalog', ['base=release/2.5'])).toBe(`no branch release/2.5 in ${WIN_SOURCE}`)
    repo.branches.add('release/2.5')
    expect(await office.set('catalog', ['base=release/2.5'])).toStartWith('catalog: base release/2.5 · from its next wake')
    office.stop()
  })
})

describe('a member that is hired between two rounds', () => {
  test('its base is asked about once at the look that first finds it, not at every look and not only 10 minutes later', async () => {
    const sim = await simOf()
    const asks = (): number => sim.git.asked.filter(words => words.startsWith(FOLLOWS)).length

    // The round of the office's start found no base.
    expect(asks()).toBe(0)
    sim.script('orders', async run => {
      await run.card({ purpose: 'Owns orders' })
      await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })
    })
    await sim.office.hire({ path: '/code/orders', cwd: SIM_HOME })
    await sim.settle()
    expect(asks()).toBe(1)
    // The repository of the stand-in machine has no remote: the base follows nothing, and is written down as such.
    expect(parseSync(sim.sys.files.get(syncPath(SIM_OFFICE)))?.bases).toEqual([{ source: '/code/orders', base: 'main', follows: { kind: 'none' } }])

    for (let n = 0; n < 20; n++) {
      sim.sys.clock.now += 5 * SECOND
      sim.office.kick()
      await sim.settle()
    }

    expect(asks()).toBe(1)
    sim.office.stop()
  })
})

describe('a look, a fetch and a command that cross each other', () => {
  test('a look that came while one was out is made up for when that one is back: what the screen holds is never of a commit that has moved on', async () => {
    const gate = latch()
    const d = await desk()
    const SECOND_MOVE = '9'.repeat(40)

    await d.look(15 * SECOND)
    d.repo(PAYMENTS).behind.set(`${MOVED}..${THEIRS}`, 1)
    d.repo(PAYMENTS).behind.set(`${SECOND_MOVE}..${THEIRS}`, 2)
    // The member commits; the count of that look is slow.
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${MOVED}\n`)
    d.hold.word = 'rev-list'
    d.hold.until = gate.opened
    d.sys.clock.now += 5 * SECOND
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    // It commits again, and the office looks again: that look finds the first one still out.
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${SECOND_MOVE}\n`)
    d.sys.clock.now += SECOND
    d.office.kick()
    for (let turns = 0; turns < 500; turns++) await Promise.resolve()
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    // No look of the timer has come since. The number of the first commit is not on the screen; the second one's
    // count waits its 10 seconds.
    expect(d.behind('payments')).toMatchObject({ state: 'wait', count: null })
    await d.look(10 * SECOND)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 2 })
    d.office.stop()
  })

  test('the base is changed while a count for the old target is out: that number is never shown beside the new target, nor written down for it', async () => {
    const gate = latch()
    const d = await desk(TEAM, (sys, git) => {
      git.repo(PAYMENTS).branches.add('develop')
      sys.files.set(`${PAYMENTS}/.git/refs/heads/develop`, `${NEWER}\n`)
      git.repo(PAYMENTS).behind.set(`${MOVED}..${THEIRS}`, 1)
      git.repo(PAYMENTS).behind.set(`${MOVED}..${NEWER}`, 9)
    })

    await d.look(15 * SECOND)
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${MOVED}\n`)
    d.hold.word = 'rev-list'
    d.hold.until = gate.opened
    d.sys.clock.now += 5 * SECOND
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    // The branch `develop` follows nothing: the new target is the base itself.
    expect(await d.office.set('payments', ['base=develop'])).toStartWith('payments: base develop · from its next wake')
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(d.behind('payments')).toMatchObject({ target: 'develop', local: true, state: 'wait', count: null })
    expect(d.stored().seats.payments?.behind).toBeUndefined()
    // What the look that was out had read of the old base is not written over what the command wrote: the new base
    // was asked about once, at the command.
    expect(d.git.asked.filter(words => words === `${FOLLOWS} refs/heads/develop`)).toHaveLength(1)
    expect(d.drawn.rows.filter(row => row.startsWith('payments develop'))).not.toContain('payments develop number 1')
    await d.look(10 * SECOND)
    expect(d.behind('payments')).toMatchObject({ target: 'develop', state: 'number', count: 9 })
    expect(d.stored().seats.payments).toMatchObject({ behind: 9, target: { ref: 'refs/heads/develop', local: true, commit: NEWER } })
    d.office.stop()
  })

  test('what the base follows changes while a count for the old target is out (he pointed the branch at another one, and a fetch ended): that number is at no moment drawn beside the new target', async () => {
    const gate = latch()
    const d = await desk(TEAM, (sys, git) => {
      git.repo(PAYMENTS).behind.set(`${MOVED}..${THEIRS}`, 1)
      git.repo(PAYMENTS).behind.set(`${MOVED}..${NEWER}`, 9)
      git.repo(PAYMENTS).tips.get('origin')?.set('refs/heads/develop', NEWER)
      sys.files.set(`${PAYMENTS}/.git/refs/remotes/origin/develop`, `${NEWER}\n`)
    })

    await d.look(15 * SECOND)
    d.sys.files.set(`${PAYMENTS}/.git/refs/heads/crew/payments/W-1`, `${MOVED}\n`)
    d.hold.word = 'rev-list'
    d.hold.until = gate.opened
    d.sys.clock.now += 5 * SECOND
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    // `git branch -u origin/develop main` in his folder, and then `/crew fetch`.
    d.repo(PAYMENTS).upstreams.set('main', { remote: 'origin', merge: 'refs/heads/develop' })
    await d.office.fetch('')
    await until(() => d.stored().bases[0]?.follows?.kind === 'remote' && d.git.asked.filter(words => words.startsWith('fetch ')).length === 2)
    for (let turns = 0; turns < 500; turns++) await Promise.resolve()
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    expect(d.drawn.rows.filter(row => row.startsWith('payments origin/develop'))).not.toContain('payments origin/develop number 1')
    expect(d.drawn.rows.some(row => row.startsWith('payments origin/develop'))).toBe(true)
    await d.look(10 * SECOND)
    expect(d.behind('payments')).toMatchObject({ target: 'origin/develop', state: 'number', count: 9 })
    d.office.stop()
  })

  test('a member is let go while the fetch of its base is under way: how that fetch ended is told to nobody, and nothing is kept of it', async () => {
    const gate = latch()
    const d = await desk()

    d.git.script('fetch', { code: 128, stdout: '', stderr: 'fatal: unable to access: Could not resolve host: example.com\n' })
    d.hold.until = gate.opened
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()
    await until(() => d.hold.waiting.length === 1)
    expect(await fire(d.office, 'payments')).toContain('payments was let go')
    d.hold.until = undefined
    gate.open()
    await d.office.settled()
    await d.look()
    expect(d.shown.lines.filter(line => line.includes('fetch failed'))).toEqual([])
    expect(d.stored().bases).toEqual([])
    expect(d.stored().seats).toEqual({})
    d.office.stop()
  })
})

// What the independent check of this step found, each as the sequence that showed it.
describe('the rounds and the clock, held to by the independent check', () => {
  const fetchesIn = (d: Desk, source: string): number => d.sys.execs.filter(one => one.argv.includes('fetch') && one.argv[2] === source).length

  test('a round that is still out when the looks go on: the repository whose fetch has ended is not fetched again while another one’s fetch is still under way', async () => {
    const gate = latch()
    const slow = { on: false, waiting: 0 }
    const d = await desk(THREE, sys => {
      const exec = sys.exec

      // A fetch of the shop does not come back while `slow.on`; every other command does.
      sys.exec = async (argv, opts) => {
        if (slow.on && argv.includes('fetch') && argv[2] === SHOP) {
          slow.waiting += 1
          await gate.opened
        }

        return exec(argv, opts)
      }
    })

    expect(fetchesIn(d, PAYMENTS)).toBe(1)
    slow.on = true
    d.sys.clock.now += 10 * MINUTE
    d.office.kick()

    let meanwhile = 0

    // Whatever happens, the held fetch is let go: an office that is left waiting would keep this file from ending.
    try {
      await until(() => slow.waiting === 1 && fetchesIn(d, PAYMENTS) >= 2)

      // Six looks, 5 seconds apart, while the shop's fetch is out. The last round ended more than 10 minutes ago at each.
      for (let n = 0; n < 6; n++) {
        d.sys.clock.now += 5 * SECOND
        d.office.kick()
        for (let turns = 0; turns < 3000; turns++) await Promise.resolve()
      }

      meanwhile = fetchesIn(d, PAYMENTS)
    } finally {
      slow.on = false
      gate.open()
    }

    await d.office.settled()
    expect(meanwhile).toBe(2)
    // The shop's two bases, at the start and in this round.
    expect(fetchesIn(d, SHOP)).toBe(4)
    d.office.stop()
  })

  test('a clock that was set back does not hold the rounds off: a round starts at the next look, the number shows by its fetch, and the next round follows 10 minutes after it', async () => {
    const d = await desk()

    await d.look()
    expect(fetches(d)).toHaveLength(1)
    d.sys.clock.now -= 60 * MINUTE
    await d.look()
    expect(fetches(d)).toHaveLength(2)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, fetched: { daysAgo: 0 } })
    await d.look(9 * MINUTE)
    expect(fetches(d)).toHaveLength(2)
    await d.look(MINUTE)
    expect(fetches(d)).toHaveLength(3)
    d.office.stop()
  })

  test('his FETCH_HEAD with a time two hours ahead of the clock does not hide the office’s own fetch: the number stays, and the time beside it is the office’s', async () => {
    const d = await desk()

    await d.look()

    const crewAt = d.stored().bases[0]?.fetchedAt

    d.sys.clock.now += 120 * MINUTE
    await d.sys.write(`${PAYMENTS}/.git/FETCH_HEAD`, `${THEIRS}\t\tbranch 'main' of github.com:example-org/payments\n`)
    d.sys.clock.now -= 120 * MINUTE
    await d.look()
    expect(crewAt).toBeGreaterThan(0)
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, fetched: { at: crewAt } })
    d.office.stop()
  })

  test('the base follows another branch than at the last fetch, and the fetch of that one fails: its number does not read as fetched by the time of the old target', async () => {
    const state = { failing: false }
    const d = await desk(TEAM, (sys, git) => {
      sys.onExec(argv => (state.failing && argv.includes('fetch') ? { code: 128, stdout: '', stderr: "fatal: unable to access 'https://example.com/payments.git/': Could not resolve host: example.com\n" } : (git.exec(argv) ?? { code: 0, stdout: '[]', stderr: '' })))
    })

    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 3, target: 'origin/main' })
    // The branch `main` is pointed at another branch of the remote, which this machine fetched long ago.
    d.repo(PAYMENTS).upstreams.set('main', { remote: 'origin', merge: 'refs/heads/next' })
    d.sys.files.set(`${PAYMENTS}/.git/refs/remotes/origin/next`, `${NEWER}\n`)
    d.repo(PAYMENTS).behind.set(`${OURS}..${NEWER}`, 7)
    state.failing = true
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.stored().bases[0]).toMatchObject({ follows: { upstream: 'refs/remotes/origin/next' }, last: { end: 'failed' } })
    expect(d.stored().bases[0]?.fetchedAt).toBeUndefined()
    expect(d.behind('payments')).toMatchObject({ state: 'stale', target: 'origin/next', count: null, fetched: null })
    // The next good fetch of the new target brings the number.
    state.failing = false
    d.repo(PAYMENTS).tips.get('origin')?.set('refs/heads/next', NEWER)
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.behind('payments')).toMatchObject({ state: 'number', count: 7, target: 'origin/next' })
    d.office.stop()
  })

  test('a base that follows nothing any more: what was kept and told of its fetch is forgotten, and told once more when it follows the branch again and the fetch ends the same way', async () => {
    const d = await desk()
    const gone = `${PAYMENTS}: main is gone on origin`

    await d.look()
    // The branch is deleted on the remote.
    d.repo(PAYMENTS).tips.get('origin')?.delete('refs/heads/main')
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.shown.lines).toEqual([gone])
    expect(d.behind('payments')).toMatchObject({ state: 'gone', remote: 'origin' })
    // He takes the upstream off his branch `main`: the base follows nothing, and is compared with itself.
    d.repo(PAYMENTS).upstreams.delete('main')
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.stored().bases[0]).toEqual({ source: PAYMENTS, base: 'main', follows: { kind: 'none' } })
    expect(d.behind('payments')).toMatchObject({ target: 'main', local: true, fetched: null, failed: null })
    // And sets it again: the branch is still gone there, and he is told so again.
    d.repo(PAYMENTS).upstreams.set('main', { remote: 'origin', merge: 'refs/heads/main' })
    await d.look(10 * MINUTE)
    await d.look()
    expect(d.shown.lines).toEqual([gone, gone])
    d.office.stop()
  })

  test('`/crew fetch on` writes a file that cannot be read anew also where the office has nothing else to write', async () => {
    const d = await desk([], async sys => {
      await sys.write(syncPath(OFFICE), '{"v":1,"fetch":fal')
    })

    await d.look()
    expect(d.shown.lines).toEqual(['crew: fetching waits: .crew/sync.json cannot be read; /crew fetch on writes it anew'])
    expect(await d.office.fetch('on')).toBe('fetching is on')
    expect(d.stored()).toEqual({ v: 1, fetch: true, bases: [], seats: {} })
    d.office.stop()
  })

  test('a seat that is no longer compared with anything, and then is again, is counted anew: what was kept of it was forgotten with it', async () => {
    const d = await desk(THREE)

    await d.look()

    const counted = (): number => d.asked().filter(words => words.startsWith('rev-list --count ')).length
    const before = counted()
    const whole = await loadCrew(d.sys, OFFICE)

    if (whole.state !== 'ok') throw new Error('crew.json was not read')

    // The owner takes the base of `search` out of crew.json by hand, and puts it back.
    await saveCrew(d.sys, OFFICE, { ...whole.crew, members: whole.crew.members.map(one => (one.name === 'search' ? { ...one, base: '' } : one)) })
    await d.look()
    // Nothing is kept of what it was compared with: only the copy of the marks of its core stays (part B).
    expect(Object.keys(d.stored().seats).sort()).toEqual(['catalog', 'payments', 'search'])
    expect(d.stored().seats.search).toEqual({ marks: { seen: [OURS] } })
    expect(d.behind('search')).toBeNull()
    expect(counted()).toBe(before)
    await saveCrew(d.sys, OFFICE, whole.crew)
    await d.look()
    await d.look()
    expect(d.behind('search')).toMatchObject({ state: 'number', count: 3 })
    expect(counted()).toBe(before + 1)
    d.office.stop()
  })
})

describe('an office that loses the folder to another one and gets it back', () => {
  test('it reads `.crew/sync.json` anew: the switch the other office wrote holds, and it fetches nothing by itself', async () => {
    const d = await desk()

    await d.look()

    const other = await d.second()

    // The first office is not looking (its terminal hangs): after a minute the second one takes the folder.
    await other.look(MINUTE, true)
    expect(other.office.view().halted).toBe('')
    expect(await other.office.fetch('off')).toBe('fetching is off')
    d.office.kick()
    await d.office.settled()
    expect(d.office.view().halted).toBe(OFFICE_ELSEWHERE)
    other.office.stop()
    await other.office.settled()

    const before = fetches(d).length

    await d.look()
    expect(d.office.view().halted).toBe('')
    for (let round = 0; round < 3; round++) await d.look(10 * MINUTE)
    expect(fetches(d).length).toBe(before)
    expect(d.stored().fetch).toBe(false)
    d.office.stop()
  })

  test('with fetching on it fetches as at a start, at the look that takes the folder back, though its own last round ended less than 10 minutes ago', async () => {
    const d = await desk()

    await d.look()
    expect(fetches(d)).toHaveLength(1)

    const other = await d.second()

    await other.look(MINUTE, true)
    // The office that took the folder fetched as at a start.
    expect(fetches(d)).toHaveLength(2)
    d.office.kick()
    await d.office.settled()
    expect(d.office.view().halted).toBe(OFFICE_ELSEWHERE)
    other.office.stop()
    await other.office.settled()
    await d.look()
    expect(d.office.view().halted).toBe('')
    await d.look()
    expect(fetches(d)).toHaveLength(3)
    // And from there on every 10 minutes.
    await d.look(9 * MINUTE)
    expect(fetches(d)).toHaveLength(3)
    await d.look(MINUTE)
    expect(fetches(d)).toHaveLength(4)
    d.office.stop()
  })
})
