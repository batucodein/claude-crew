// src/io/code.ts on the stand-in machine: what the store and a clone hold after each step, and what is refused. Git's
// side is tests/helpers/fakestore.ts, which works its answers out; that the real git does the same was run apart.

import { describe, expect, test } from 'claude-code/testing'

import { cloneConfig, noteText, ownConfig, storeConfig } from '../src/core/change'
import type { Candidate } from '../src/core/change'
import { codeOf, deliveredAt } from '../src/io/code'
import type { Code } from '../src/io/code'
import { LINK, fakeStore } from './helpers/fakestore'
import type { FakeStore } from './helpers/fakestore'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'
import { SLOW } from './helpers/slow'

const SRC = '/code/crew'
const HOME = '/Users/b'
const STORE = `${HOME}/.crew/code.git`
const LIVE = '/Users/b/crew/shop/.crew/live'
const CLONE = '/Users/b/crew/shop/members/crew-dev/code'
const CLAUDE = ['/bin/claude']

const crew = (version: string): Record<string, string> => ({
  '.claude-plugin/plugin.json': `{"name":"crew","version":"${version}"}`,
  'hooks/hooks.json': '{"modules":["./register.tsx"]}',
  'hooks/register.tsx': 'one\nif (guardTool(x)) stop()\ntwo\n',
  'src/a.ts': 'a\n',
  'src/core/guard.ts': 'guard\n',
  '.gitignore': 'node_modules/\n',
})

type Lab = { sys: FakeSys; git: FakeStore; code: Code; plugins: { text: string } }

function put(sys: FakeSys, folder: string, files: Record<string, string | null>): void {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) sys.files.delete(`${folder}/${name}`)
    else sys.files.set(`${folder}/${name}`, text)
  }
}

function lab(files: Record<string, string> = crew('0.1.0')): Lab {
  const sys = fakeSys({ home: HOME })
  const git = fakeStore(sys)
  const plugins = { text: '[]' }

  put(sys, SRC, files)
  git.commit(SRC, 'one')
  sys.onExec((argv, opts) => git.exec(argv, opts) ?? (argv.join(' ') === '/bin/claude plugin list --json' ? { code: 0, stdout: plugins.text, stderr: '' } : { code: -1, stdout: '', stderr: 'no such command' }))

  const code = codeOf(sys)

  if (code === undefined) throw new Error('no home')

  return { sys, git, code, plugins }
}

const from = (root = SRC): { root: string; live: string; claude: string[] } => ({ root, live: LIVE, claude: CLAUDE })

/** A new delivery: the folder's files change, and somebody commits them. */
function deliver(l: Lab, version: string, files: Record<string, string | null> = {}): void {
  put(l.sys, SRC, { '.claude-plugin/plugin.json': `{"name":"crew","version":"${version}"}`, ...files })
  l.git.commit(SRC, version)
}

async function prepared(l: Lab, root?: string): Promise<{ live: string; upstream: string; version: string; waiting?: { version: string } }> {
  const got = await l.code.prepare(from(root))

  if ('error' in got) throw new Error(got.error)

  return got
}

async function ready(l: Lab, note = 'a change', folder = CLONE): Promise<Candidate> {
  const got = await l.code.candidate(folder, note)

  if (got === 'same' || 'refused' in got) throw new Error(JSON.stringify(got))

  return got
}

/** Changes files in the clone and releases them. */
async function released(l: Lab, note: string, files: Record<string, string | null>, wish?: string): Promise<string> {
  put(l.sys, CLONE, files)

  const got = await l.code.release(await ready(l, note), { removed: 0, ...(wish === undefined ? {} : { wish }) })

  if ('refused' in got) throw new Error(got.refused)

  return got.commit
}

async function refusal(l: Lab, note = 'a change'): Promise<string> {
  const got = await l.code.candidate(CLONE, note)

  return got !== 'same' && 'refused' in got ? got.refused : 'not refused'
}

/** The lines he reads, without the commit a delivered version of a repository names at its end. */
const plain = (line: string): string => line.replace(/ · [0-9a-f]{7}$/, '')
const notes = async (l: Lab): Promise<string[]> => (await l.code.changes()).map(change => plain(noteText(change)))

/** Gets the clone ready and answers the branches with work of other wishes. */
async function cloned(l: Lab, wish: string, folder = CLONE): Promise<string[]> {
  const got = await l.code.clone(folder, { wish })

  if ('error' in got) throw new Error(got.error)

  return got.left
}

/** What a model's own git does in the clone. */
const byHand = (l: Lab, ...words: string[]): unknown => l.git.exec(['git', `--git-dir=${CLONE}/.git`, `--work-tree=${CLONE}`, ...words], { env: { GIT_INDEX_FILE: `${CLONE}/.git/index` } })

describe('the store', () => {
  test('without a home folder there is none', () => {
    expect(codeOf(fakeSys())).toBe(undefined)
  })

  test('the first version: the last commit of the folder, not what lies there now', async () => {
    const l = lab()

    put(l.sys, SRC, { 'src/a.ts': 'not committed\n', '.env': 'KEY=1\n' })

    expect(await l.code.live()).toBe(undefined)
    expect(await l.code.changes()).toEqual([])

    const got = await prepared(l)

    expect(got).toEqual({ live: got.upstream, upstream: got.live, version: '0.1.0' })
    expect([await l.code.live(), await l.code.upstream()]).toEqual([got.live, got.live])
    expect(l.git.files(got.live)).toEqual(crew('0.1.0'))
    expect(await l.code.change(got.live)).toMatchObject({ note: `Crew 0.1.0 · ${l.git.ref(`${SRC}/.git`, 'refs/heads/main')?.slice(0, 7)}`, update: '0.1.0', removed: 0, safety: false })
    expect(await l.code.change('0'.repeat(40))).toBe(undefined)
  })

  test('every command names its repository and its folder, runs without a shell, and reads none of his settings', async () => {
    const l = lab()

    await prepared(l)

    // One question to the program itself, once: whether the folder is an installed plugin's.
    expect(l.sys.execs.filter(one => one.argv[0] !== 'git').map(one => one.argv)).toEqual([[...CLAUDE, 'plugin', 'list', '--json']])

    for (const one of l.sys.execs.filter(other => other.argv[0] === 'git')) {
      expect(one.argv.some(word => word.startsWith('--git-dir='))).toBe(true)
      expect(one.argv).toContain(`--work-tree=${one.opts.cwd}`)
      expect(one.opts.env).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: `${HOME}/.crew/git-config`, GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0' })
      expect(typeof one.opts.env?.GIT_INDEX_FILE).toBe('string')
    }

    expect(l.sys.files.get(`${STORE}/crew.config`)).toBe(storeConfig(STORE))
    expect(l.sys.files.get(`${STORE}/config`)).toContain('bare = true')
    expect([...l.sys.files.keys()].filter(name => /index-/.test(name))).toEqual([])
  })

  test('his repository is only read: no command there writes, and its index is never named', async () => {
    const l = lab()

    await prepared(l)

    const there = l.sys.execs.filter(one => one.argv.includes(`--git-dir=${SRC}/.git`))

    expect(there.length).toBeGreaterThan(0)

    for (const one of there) {
      const verb = one.argv.find((word, at) => at > 6 && !word.startsWith('--')) ?? ''

      expect(['rev-parse', 'cat-file', 'ls-tree', 'read-tree', 'check-attr']).toContain(verb)
      if (verb === 'read-tree') expect(one.opts.env?.GIT_INDEX_FILE).toContain(STORE)
    }
  })

  test('nothing new: the same answer, and no file is written', async () => {
    const l = lab()
    const got = await prepared(l)
    const before = new Map(l.sys.files)
    const ran = l.sys.execs.length

    expect(await prepared(l)).toEqual(got)
    expect(new Map(l.sys.files)).toEqual(before)
    expect(l.sys.execs.slice(ran).some(one => one.argv.includes('plugin'))).toBe(false)
  })

  test('files marked export-ignore, dot names, declarations and node_modules stay out', async () => {
    const l = lab({ ...crew('0.1.0'), '.gitattributes': 'docs/private export-ignore\n', '.claude/x.md': 'x', 'docs/private/a.md': 'p', 'docs/ok.md': 'ok', 'docs/node_modules/a.js': 'x' })

    l.git.marked.add('docs/private/')

    expect(Object.keys(l.git.files((await prepared(l)).live)).sort()).toEqual([...Object.keys(crew('')), 'docs/ok.md'].sort())
  })

  test('no git, no Crew in the folder, a folder that cannot be written: one line each, and no store', async () => {
    const l = lab()

    l.sys.onExec(() => ({ code: -1, stdout: '', stderr: 'spawn git ENOENT', failed: 'start' }))
    expect(await l.code.prepare(from())).toEqual({ error: 'git was not found: install Git for Windows or put it on PATH' })

    const none = lab({ 'README.md': 'x' })

    expect(await none.code.prepare(from())).toEqual({ error: `there is no Crew in ${SRC}` })
    expect(await none.code.live()).toBe(undefined)

    const full = lab()
    const code = codeOf({ ...full.sys, write: async () => Promise.reject(new Error('ENOSPC: no space left on device')) })

    expect(await code?.prepare(from())).toEqual({ error: 'ENOSPC: no space left on device' })
  })

  test('a lock file that was left behind goes after two minutes, a fresh one stays', async () => {
    const l = lab()

    await prepared(l)
    await l.sys.write(`${STORE}/refs/heads/live.lock`, '')
    l.sys.clock.now += 100_000
    await l.sys.write(`${STORE}/config.lock`, '')
    l.sys.clock.now += 30_000
    await prepared(l)

    expect(l.sys.files.has(`${STORE}/refs/heads/live.lock`)).toBe(false)
    expect(l.sys.files.has(`${STORE}/config.lock`)).toBe(true)
  })

  test('a branch whose file is empty or names a lost commit comes back from its log', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })

    const mine = await released(l, 'mine', { 'src/b.ts': 'b\n' })

    expect(await l.code.version(mine)).toEqual({ commit: mine, tree: expect.stringMatching(/^[0-9a-f]{40}$/) })
    expect([await l.code.version('1'.repeat(40)), await l.code.version('live'), await l.code.version(mine.slice(0, 12))]).toEqual([undefined, undefined, undefined])

    for (const text of ['', `${'1'.repeat(40)}\n`]) {
      l.sys.files.set(`${STORE}/refs/heads/live`, text)
      expect((await prepared(l)).live).toBe(mine)
    }

    // Without its log the delivered version is found through what `live` holds.
    l.sys.files.delete(`${STORE}/refs/heads/upstream`)
    l.sys.files.delete(`${STORE}/logs/refs/heads/upstream`)
    expect(await prepared(l)).toMatchObject({ live: mine, version: '0.1.0' })
  })

  test('a git that gives no answer for a moment moves nothing', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')

    const mine = await released(l, 'mine', { 'src/b.ts': 'b\n' })

    l.sys.onExec((argv, opts) => (argv.includes('--batch-check=%(objecttype)') ? { code: -1, stdout: '', stderr: 'still running', failed: 'time' } : (l.git.exec(argv, opts) ?? { code: 1, stdout: '', stderr: '' })))
    expect(await l.code.prepare(from())).toMatchObject({ error: expect.stringContaining('git took too long') })
    expect(await l.code.live()).toBe(mine)
  })

  test('a lost `upstream` is made anew, and the version that was delivered comes in again', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    await released(l, 'mine', { 'src/b.ts': 'b\n' })
    deliver(l, '0.1.1', { 'src/c.ts': 'c\n' })
    await prepared(l)
    l.sys.files.set(`${STORE}/refs/heads/upstream`, '')
    l.sys.files.delete(`${STORE}/logs/refs/heads/upstream`)

    expect(await prepared(l)).toMatchObject({ version: '0.1.1', waiting: { version: '0.1.1' } })
  })

  test('a branch in packed-refs is read there', async () => {
    const l = lab()
    const got = await prepared(l)

    l.sys.files.delete(`${STORE}/refs/heads/live`)
    l.sys.files.set(`${STORE}/packed-refs`, `# pack-refs with: peeled\n${'1'.repeat(40)} refs/heads/lively\n${got.live} refs/heads/live\n`)

    expect(await l.code.live()).toBe(got.live)

    // A file that is there and broken: the packed line is an older version then.
    l.sys.files.set(`${STORE}/refs/heads/live`, '')
    expect(await l.code.live()).toBe(undefined)
  })

  test('fill writes every file and says why it could not', async () => {
    const l = lab()
    const got = await prepared(l)

    expect(await l.code.fill(got.live, `${LIVE}/v/x`)).toBe(undefined)
    expect(l.sys.files.get(`${LIVE}/v/x/src/a.ts`)).toBe('a\n')
    expect(l.sys.files.has(`${LIVE}/v/x/.filling`)).toBe(false)
    expect(await l.code.fill('0'.repeat(40), `${LIVE}/v/y`)).toContain('Not a valid object name')
  })
})

describe('where the delivered Crew comes from', () => {
  const CACHE = `${HOME}/.claude/plugins/cache/claude-crew/crew`
  const row = (version: string, more: Record<string, unknown> = {}): string => JSON.stringify([{ id: 'crew@claude-crew', enabled: true, installPath: `${CACHE}/${version}`, ...more }])

  test('an installed plugin: known by its folder, then followed by its id from the live folder', async () => {
    const l = lab()

    put(l.sys, `${CACHE}/0.1.0`, { ...crew('0.1.0'), '.in_use': 'x' })
    l.plugins.text = row('0.1.0')

    const first = await prepared(l, `${CACHE}/0.1.0`)

    expect(l.git.files(first.live)).toEqual(crew('0.1.0'))
    expect(l.sys.files.get(`${HOME}/.crew/source.json`)).toContain('"kind":"installed","id":"crew@claude-crew"')

    put(l.sys, `${CACHE}/0.1.1`, { ...crew('0.1.1'), 'src/a.ts': 'a2\n' })
    l.plugins.text = row('0.1.1')

    const second = await prepared(l, LIVE)

    expect(second).toMatchObject({ version: '0.1.1', live: second.upstream })
    expect(second.live === first.live).toBe(false)

    // A session that still runs the older copy brings nothing back.
    expect(await prepared(l, `${CACHE}/0.1.0`)).toEqual(second)

    // Files the program leaves beside the copy are nothing new; the same number installed anew with other files is.
    put(l.sys, `${CACHE}/0.1.1`, { '.in_use/77': 'x', '.orphaned_at': '1' })
    expect(await prepared(l, LIVE)).toEqual(second)
    l.sys.clock.now += 60_000
    for (const [name, text] of Object.entries({ ...crew('0.1.1'), 'src/a.ts': 'a3\n' })) await l.sys.write(`${CACHE}/0.1.1/${name}`, text)
    expect((await prepared(l, LIVE)).live === second.live).toBe(false)
  })

  test('a repository whose last commit git cannot read is an error, never its files as they lie there; one with no commit yet is read like a folder', async () => {
    const l = lab()
    const { upstream } = await prepared(l)
    const answers = (end: { code: number; stdout: string; stderr: string }): void =>
      l.sys.onExec((argv, opts) => (argv.includes('HEAD^{commit}') ? end : (l.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })))

    put(l.sys, SRC, { 'src/a.ts': 'half written\n' })
    for (const end of [
      { code: 128, stdout: '', stderr: 'fatal: detected dubious ownership in repository' },
      { code: -1, stdout: '', stderr: 'timed out' },
      { code: 1, stdout: '', stderr: '' },
    ]) {
      answers(end)
      expect(await l.code.prepare(from())).toMatchObject({ upstream, missed: expect.any(String) as unknown as string })
      expect(await l.code.upstream()).toBe(upstream)
    }

    // Nothing was ever delivered from it, and git says that there is no commit.
    const fresh = lab()

    fresh.sys.onExec((argv, opts) => (argv.includes('HEAD^{commit}') ? { code: 1, stdout: '', stderr: '' } : (fresh.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })))
    expect(await prepared(fresh)).toMatchObject({ version: '0.1.0' })
  })

  test('from a live folder without a source: the installed Crew, else an error that says what to do', async () => {
    const l = lab()
    const lost = { error: 'where Crew comes from is not known: start Crew once from its own folder' }

    expect(await l.code.prepare(from(LIVE))).toEqual(lost)

    put(l.sys, `${CACHE}/0.1.0`, crew('0.1.0'))
    l.plugins.text = row('0.1.0', { enabled: false })
    expect(await l.code.prepare(from(LIVE))).toEqual(lost)

    // A plugin that was installed from a live folder is no delivery.
    l.plugins.text = row('0.1.0', { readFromFolder: '/Users/b/crew/other/.crew/live' })
    expect(await l.code.prepare(from(LIVE))).toEqual(lost)

    l.plugins.text = row('0.1.0')
    expect(await prepared(l, LIVE)).toMatchObject({ version: '0.1.0' })
  })

  test('a plugin that is read from a repository: its last commit', async () => {
    const l = lab()

    l.plugins.text = row('0.1.0', { readFromFolder: SRC })
    put(l.sys, SRC, { 'src/a.ts': 'not committed\n' })

    expect(l.git.files((await prepared(l, LIVE)).live)).toEqual(crew('0.1.0'))
  })

  test('where it lies: nothing before the first wish; a folder is named, an installed one loads by itself, and somebody\u2019s own folder is told', async () => {
    const l = lab()

    expect(await deliveredAt(l.sys)).toBe(undefined)
    expect(await deliveredAt({ ...l.sys, home: undefined })).toBe(undefined)
    await prepared(l)
    expect(await deliveredAt(l.sys)).toEqual({ source: SRC, folder: SRC })

    const other = lab()

    other.plugins.text = row('0.1.0', { readFromFolder: SRC })
    await prepared(other, LIVE)
    expect(await deliveredAt(other.sys)).toEqual({ source: '', folder: SRC })

    // Installed anew as a copy: the folder is his alone again.
    put(other.sys, `${CACHE}/0.1.1`, crew('0.1.1'))
    other.plugins.text = row('0.1.1')
    await prepared(other, LIVE)
    expect(await deliveredAt(other.sys)).toEqual({ source: '' })
  })

  test('a delivery that cannot be read does not stop a store that is there', async () => {
    const l = lab()
    const got = await prepared(l)

    for (const name of [...l.sys.files.keys()]) if (name.startsWith(`${SRC}/`)) l.sys.files.delete(name)

    l.plugins.text = 'nonsense'
    expect(await prepared(l, LIVE)).toEqual({ ...got, missed: 'the list of installed plugins could not be read: nonsense' })
  })

  test('a folder that moved: the one this session was started from takes its place', async () => {
    const l = lab()
    const got = await prepared(l)

    for (const [name, text] of [...l.sys.files]) {
      if (!name.startsWith(`${SRC}/`)) continue

      l.sys.files.delete(name)
      l.sys.files.set(`/moved${name.slice(SRC.length)}`, text)
    }

    expect(await prepared(l, '/moved')).toEqual(got)
    expect(l.sys.files.get(`${HOME}/.crew/source.json`)).toContain('"path":"/moved"')
  })
})

describe('an update', () => {
  test('without changes of his, `live` moves along', async () => {
    const l = lab()

    await prepared(l)
    deliver(l, '0.1.1', { 'src/a.ts': null })

    const got = await prepared(l)

    expect(got).toEqual({ live: got.upstream, upstream: got.live, version: '0.1.1' })
    expect(await notes(l)).toEqual(['Crew 0.1.1', 'Crew 0.1.0'])
    expect(Object.keys(l.git.files(got.live))).not.toContain('src/a.ts')
    expect(await l.code.merged('/tmp/m')).toBe('nothing')
  })

  test('with a change of his it waits, is merged apart, and goes live as one commit', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })

    const mine = await released(l, 'mine', { 'src/b.ts': 'b\n' })

    deliver(l, '0.1.1', { 'src/a.ts': 'a2\n', 'src/core/guard.ts': 'guard 2\n' })

    const got = await prepared(l)

    expect(got).toMatchObject({ live: mine, version: '0.1.1', waiting: { version: '0.1.1' } })

    const merged = await l.code.merged('/tmp/m')

    if (merged === 'nothing' || !('commit' in merged)) throw new Error(JSON.stringify(merged))

    expect(merged).toMatchObject({ base: mine, update: got.upstream, note: (await l.code.change(got.upstream))?.note, safety: false, clean: true })
    expect(await l.code.live()).toBe(mine)

    // The tests it takes out went with the delivered version: the line stays an update's.
    const done = await l.code.release(merged, { removed: 4 })

    if ('refused' in done) throw new Error(done.refused)

    expect(plain(noteText(done.change))).toBe('Crew 0.1.1')
    expect(l.git.files(done.commit)).toMatchObject({ 'src/a.ts': 'a2\n', 'src/b.ts': 'b\n' })
    expect((await prepared(l)).waiting).toBe(undefined)
  })

  test('conflicts are named, and a folder that is there is not used', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    await released(l, 'mine', { 'src/a.ts': 'mine\n' })
    deliver(l, '0.1.1', { 'src/a.ts': 'theirs\n' })
    await prepared(l)

    expect(await l.code.merged('/tmp/m')).toEqual({ conflicts: ['src/a.ts'] })
    expect(await l.code.merged('/tmp/m')).toEqual({ error: '/tmp/m is there already' })
  })

  test('one he took back is not offered again; a newer one is, and may bring it', async () => {
    const l = lab()
    const { live } = await prepared(l)

    deliver(l, '0.1.1', { 'src/a.ts': 'a2\n' })
    await prepared(l)

    // `/crew back` leaves the Crew he has installed alone; the rescue script goes below it.
    expect(await l.code.back()).toBe('original')
    expect(await l.code.backTo(live)).toMatchObject({ removed: [{ update: '0.1.1' }] })
    expect(await l.code.back()).toBe('original')
    expect(await l.code.stands()).toMatchObject({ on: { update: '0.1.0' }, waits: { version: '0.1.1', back: true } })
    expect((await prepared(l)).waiting).toBe(undefined)
    expect(await l.code.merged('/tmp/m')).toBe('nothing')

    deliver(l, '0.1.2', { 'src/c.ts': 'c\n' })
    expect((await prepared(l)).waiting).toEqual({ version: '0.1.2' })
    expect(await l.code.merged('/tmp/n')).toMatchObject({ clean: true })
  })

  test('taken in by a wish: the model\u2019s own note, the version beside it, and no mark for what the update changed', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    await released(l, 'mine', { 'src/a.ts': 'mine\n' })
    deliver(l, '0.1.1', { 'src/a.ts': 'theirs\n', 'src/core/guard.ts': 'guard 2\n' })

    const { upstream } = await prepared(l)

    await l.code.clone(CLONE, { wish: 'W-2' })
    byHand(l, 'merge', '-m', 'x', 'refs/remotes/origin/upstream')
    expect(await refusal(l)).toBe('conflict marks are left in: src/a.ts. Solve them, then call release again.')

    put(l.sys, CLONE, { 'src/a.ts': 'both\n' })

    const next = await ready(l, 'takes in Crew 0.1.1')

    expect(next).toMatchObject({ update: upstream, safety: false })
    expect(await l.code.release(next, { removed: 0 })).toMatchObject({ change: { note: 'takes in Crew 0.1.1', update: '0.1.1' } })
  })
})

describe('sessions at one moment', () => {
  test('the one that loses the first version finds the other\u2019s', async () => {
    const l = lab()
    const other = codeOf(l.sys)
    let done = false

    l.git.before.run = words => {
      if (done || words[0] !== 'update-ref') return

      done = true
      // Another session was faster: the two branches are there when this one wants to make them.
      l.sys.files.set(`${STORE}/refs/heads/upstream`, `${l.git.ref(`${SRC}/.git`, 'refs/heads/main')}\n`)
      l.sys.files.set(`${STORE}/refs/heads/live`, `${l.git.ref(`${SRC}/.git`, 'refs/heads/main')}\n`)
    }

    const got = await prepared(l)

    expect(done).toBe(true)
    expect(got.live).toBe(l.git.ref(`${SRC}/.git`, 'refs/heads/main') ?? '')
    expect(await other?.live()).toBe(got.live)
  })

  test('two releases on one version: the second is told to call again, and then both are in', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    await l.code.clone('/two', { wish: 'W-1' })
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })
    put(l.sys, '/two', { 'src/c.ts': 'c\n' })

    const [mine, theirs] = [await ready(l, 'mine'), await ready(l, 'theirs', '/two')]

    expect(await l.code.release(theirs, { removed: 0 })).toMatchObject({ change: { note: 'theirs' } })
    expect(await l.code.release(mine, { removed: 0 })).toEqual({ refused: 'Crew\u2019s code moved on meanwhile: call release again.' })

    const again = await ready(l, 'mine')

    expect(again.base).toBe((await l.code.live()) ?? '')
    await l.code.release(again, { removed: 0 })
    expect(await notes(l)).toEqual(['mine', 'theirs', 'Crew 0.1.0'])
    expect(Object.keys(l.git.files((await l.code.live()) ?? ''))).toContain('src/c.ts')
  })
})

describe('a store that is gone', () => {
  test('the version that is on in the live folder is kept on top, when its files are others', async () => {
    const l = lab()

    await prepared(l)
    put(l.sys, `${LIVE}/v/0123456789ab`, { ...crew('0.1.0'), 'src/core/guard.ts': 'mine\n', '.complete': '' })
    put(l.sys, LIVE, { 'hooks/hooks.json': '{"modules":["../v/0123456789ab/hooks/register.tsx"]}' })

    const forget = (): void => {
      for (const name of [...l.sys.files.keys()]) if (name.startsWith(`${STORE}/`)) l.sys.files.delete(name)
    }

    forget()

    const got = await prepared(l, LIVE)

    expect(await notes(l)).toEqual(['changes made before · safety rule changed', 'Crew 0.1.0'])
    expect(l.git.files(got.live)['src/core/guard.ts']).toBe('mine\n')
    expect(got.waiting).toBe(undefined)

    // A version that was never filled to its end says nothing.
    forget()
    l.sys.files.delete(`${LIVE}/v/0123456789ab/.complete`)
    expect(await prepared(l, LIVE)).toMatchObject({ version: '0.1.0' })
    expect(await notes(l)).toEqual(['Crew 0.1.0'])
  })
})

describe('the way back', () => {
  async function three(): Promise<{ l: Lab; first: string; ids: string[] }> {
    const l = lab()
    const { live } = await prepared(l)
    const ids: string[] = []

    await l.code.clone(CLONE, { wish: 'W-1' })

    for (const name of ['one', 'two', 'three']) ids.push(await released(l, name, { 'src/n.ts': `${name}\n` }))

    return { l, first: live, ids }
  }

  test('one version at a time, each kept, until the original', async () => {
    const { l, first, ids } = await three()

    expect(await l.code.back()).toMatchObject({ removed: [{ note: 'three', commit: ids[2] }], live: ids[1] })
    expect(await l.code.back()).toMatchObject({ removed: [{ note: 'two' }], live: ids[0] })
    expect(await l.code.back()).toMatchObject({ removed: [{ note: 'one' }], live: first })
    expect(await l.code.back()).toBe('original')
    expect(await l.code.live()).toBe(first)
    expect(['1', '2', '3'].map(n => l.git.ref(STORE, `refs/undone/${n}`))).toEqual([ids[2], ids[1], ids[0]])
  })

  test('two at one moment: the second answers what the first one took', async () => {
    const { l, ids } = await three()
    let first: unknown

    l.git.before.run = words => {
      if (first !== undefined || words[0] !== 'update-ref') return

      first = 'taken'
      l.sys.files.set(`${STORE}/refs/heads/live`, `${ids[1]}\n`)
      l.sys.files.set(`${STORE}/refs/undone/1`, `${ids[2]}\n`)
    }

    expect(await l.code.back()).toMatchObject({ removed: [{ note: 'three' }], live: ids[1] })
    expect(await l.code.live()).toBe(ids[1])
  })

  test('past the versions it must not lead to, and what it would take is told without moving anything', async () => {
    const { l, first, ids } = await three()
    const over = [ids[1], ids[0]].map(id => (id ?? '').slice(0, 12))

    expect(await l.code.last()).toMatchObject({ removed: [{ note: 'three' }], to: { commit: ids[1] } })
    expect(await l.code.last(over.slice(1))).toMatchObject({ removed: [{ note: 'three' }], to: { commit: ids[1] } })
    expect(await l.code.last(over)).toMatchObject({ removed: [{ note: 'three' }, { note: 'two' }, { note: 'one' }], to: { commit: first, update: '0.1.0' } })
    expect(await l.code.live()).toBe(ids[2])

    // The delivered version is where it ends, whatever is said of it.
    expect(await l.code.back([...over, first.slice(0, 12)])).toMatchObject({ removed: [{ note: 'three' }, { note: 'two' }, { note: 'one' }], live: first })
    expect((await l.code.undone())?.map(one => one.note)).toEqual(['three', 'two', 'one'])
    expect(await l.code.last(over)).toMatchObject({ removed: [], to: { commit: first } })
  })

  test('where git gives no answer, what would go and what went is not known, which is not the same as nothing', async () => {
    const { l } = await three()

    expect(await l.code.undone()).toEqual([])
    await l.code.back()
    l.sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal: no space left' }))
    expect([await l.code.last(), await l.code.undone()]).toEqual([undefined, undefined])
  })

  test('the last step ends on the Crew he has installed, also when he had taken that update out of his changes', async () => {
    const { l, first } = await three()

    deliver(l, '0.1.1', { 'src/b.ts': 'b\n' })

    const { upstream } = await prepared(l)
    const merged = await l.code.merged(`${HOME}/.crew/trial/x`)

    if (merged === 'nothing' || 'conflicts' in merged || 'error' in merged) throw new Error('the update was not joined')

    expect(await l.code.stands()).toMatchObject({ on: { commit: first }, waits: { version: '0.1.1', back: false } })
    await l.code.release(merged, { removed: 0 })
    expect(await l.code.stands()).toEqual({ on: (await l.code.change(upstream)) ?? { commit: '', at: 0, note: '', removed: 0, safety: false } })

    expect(await l.code.back()).toMatchObject({ removed: [{ update: '0.1.1' }] })
    expect(await l.code.stands()).toMatchObject({ on: { commit: first }, waits: { version: '0.1.1', back: true } })
    for (const note of ['three', 'two']) expect(await l.code.back()).toMatchObject({ removed: [{ note }] })
    expect(await l.code.back()).toMatchObject({ removed: [{ note: 'one' }], live: upstream })
    expect(await l.code.back()).toBe('original')
    expect(await l.code.stands()).toMatchObject({ on: { commit: upstream } })
    expect((await prepared(l)).waiting).toBeUndefined()
  })

  test('an update he has installed and must not go to: the last step ends on the version his change was made on, unless that is no way either', async () => {
    const { l, first } = await three()

    deliver(l, '0.1.1', { 'src/b.ts': 'b\n' })

    const { upstream } = await prepared(l)
    const over = [upstream, first].map(id => id.slice(0, 12))

    for (const note of ['three', 'two']) expect(await l.code.back()).toMatchObject({ removed: [{ note }] })
    expect(await l.code.last(over)).toMatchObject({ removed: [{ note: 'one' }], to: { commit: upstream } })
    expect(await l.code.last(over.slice(0, 1))).toMatchObject({ removed: [{ note: 'one' }], to: { commit: first } })
    expect(await l.code.back(over.slice(0, 1))).toMatchObject({ removed: [{ note: 'one' }], live: first })
    // Nothing of his is on the older one: a next step takes nothing, and moves nothing.
    expect(await l.code.back(over.slice(0, 1))).toBe('original')
    expect(await l.code.live()).toBe(first)
    expect(await l.code.stands()).toMatchObject({ on: { commit: first }, waits: { version: '0.1.1' } })
  })

  test('what a switch from one version to another brings and takes away', async () => {
    const { l, first, ids } = await three()
    const say = async (from: string, to: string): Promise<unknown> => {
      const got = await l.code.line(from, to)

      return got === undefined ? undefined : [got.added.map(one => one.note), got.removed.map(one => one.note)]
    }

    await l.code.back()
    await l.code.back()
    await cloned(l, 'W-2')
    const other = await released(l, 'other', { 'src/o.ts': 'o\n' })

    expect(await say((ids[2] ?? '').slice(0, 12), other)).toEqual([['other'], ['three', 'two']])
    expect(await say(first, other)).toEqual([['other', 'one'], []])
    expect(await say(other, other)).toEqual([[], []])
    for (const bad of ['0123456789ab', '--all', '']) expect([await say(bad, other), await say(other, bad)]).toEqual([undefined, undefined])
  })

  test('an update he took back comes in again by a merge made for it, and only so', async () => {
    const l = lab()
    const { live } = await prepared(l)

    deliver(l, '0.1.1', { 'src/b.ts': 'b\n' })

    const { upstream } = await prepared(l)

    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/w.ts': 'w\n' })
    await l.code.backTo(live)
    expect(await refusal(l)).toContain(`  git merge --no-ff ${upstream}`)

    await cloned(l, 'W-2')
    byHand(l, 'merge', '-m', `Merge commit '${upstream}' into work`, upstream)
    expect(await ready(l)).toMatchObject({ update: upstream })
  })

  test('down to a version by its id, and there a second time', async () => {
    const { l, ids } = await three()
    const id = (ids[0] ?? '').slice(0, 12)

    expect(await l.code.backTo((ids[2] ?? '').slice(0, 12))).toBe('there')

    const got = await l.code.backTo(id)

    expect(got).toMatchObject({ live: ids[0], removed: [{ note: 'three' }, { note: 'two' }] })
    expect(await l.code.backTo(id)).toBe('there')
    expect(await l.code.backTo((ids[2] ?? '').slice(0, 12))).toBe('elsewhere')
    expect(await l.code.backTo('--all')).toEqual({ error: '--all is no version' })
    expect(await l.code.live()).toBe(ids[0])
  })

  test('to the delivered version, also when an update of it was joined with the changes', async () => {
    const { l, first, ids } = await three()

    deliver(l, '0.1.1', { 'src/b.ts': 'b\n' })

    const { upstream, live } = await prepared(l)
    const merged = await l.code.merged(`${HOME}/.crew/trial/x`)

    expect(live).toBe(ids[2])

    if (merged === 'nothing' || 'conflicts' in merged || 'error' in merged) throw new Error('the update was not joined')

    const joined = await l.code.release(merged, { removed: 0 })

    if ('refused' in joined) throw new Error(joined.refused)

    // It is no version below the one that is live: it lies beside them.
    expect(await l.code.backTo(upstream)).toBe('elsewhere')
    expect(await l.code.backToDelivered()).toMatchObject({ live: upstream, removed: [{ commit: joined.commit }, { note: 'three' }, { note: 'two' }, { note: 'one' }] })
    expect([await l.code.live(), await l.code.backToDelivered()]).toEqual([upstream, 'there'])
    expect(['1', '2', '3', '4'].map(n => l.git.ref(STORE, `refs/undone/${n}`))).toEqual([ids[0], ids[1], ids[2], joined.commit])

    // Nothing waits, and the next delivery goes live by itself.
    expect((await prepared(l)).waiting).toBe(undefined)
    deliver(l, '0.1.2')
    expect(await prepared(l)).toMatchObject({ version: '0.1.2', live: await l.code.upstream() })

    // An older delivered version is live, because the rescue script took the last one back: no change of his leaves.
    await l.code.backTo(upstream)
    expect(await l.code.live()).toBe(upstream)
    expect(await l.code.backToDelivered()).toEqual({ removed: [], live: await l.code.upstream() })
    expect(first).not.toBe(upstream)
  })

  test('without a store it says so', async () => {
    const l = lab()

    expect(await l.code.backToDelivered()).toEqual({ error: 'the store of Crew\u2019s code is not there yet: start Crew once in its own terminal' })
    expect(await l.code.back()).toMatchObject({ error: 'the store of Crew\u2019s code is not there yet: start Crew once in its own terminal' })
    expect(await l.code.clone(CLONE, { wish: 'W-1' })).toMatchObject({ error: 'the store of Crew\u2019s code is not there yet: start Crew once in its own terminal' })
  })

  test('work that holds what he took back is refused with the command that takes it out', async () => {
    const { l, ids } = await three()

    await l.code.backTo(ids[0] ?? '')
    put(l.sys, CLONE, { 'src/new.ts': 'n\n' })

    expect(await refusal(l)).toContain(`your work contains a change the boss took back (three). Take it out in the clone with:\n  git rebase --onto origin/live ${ids[2]}\nThen call release again.`)

    // The next wish starts from the live version and holds nothing of it.
    await l.code.clone(CLONE, { wish: 'W-2' })
    put(l.sys, CLONE, { 'src/new.ts': 'n\n' })
    expect((await ready(l)).base).toBe(ids[0] ?? '')
  })

  test('also in a clone that never got to the released commit', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

    const next = await ready(l, 'mine')

    await l.code.release({ ...next, folder: '/gone' }, { removed: 0 })
    expect(l.sys.logs[0]).toContain('the clone was not moved to the released version')

    await l.code.back()
    put(l.sys, CLONE, { 'src/c.ts': 'c\n' })
    expect(await refusal(l)).toContain(`git rebase --onto origin/live ${next.commit}\n`)
  })
})

describe('the clone', () => {
  test('made from the live version, with the engine\u2019s declarations beside it', async () => {
    const l = lab()
    const { live } = await prepared(l)

    put(l.sys, `${LIVE}/.claude-plugin/types`, { 'claude-code/index.d.ts': 'declare x\n' })

    expect(await l.code.clone(CLONE, { wish: 'W-1', types: `${LIVE}/.claude-plugin/types` })).toEqual({ left: [] })
    expect(l.git.ref(`${CLONE}/.git`, 'refs/heads/work')).toBe(live)
    expect(l.sys.files.get(`${CLONE}/src/a.ts`)).toBe('a\n')
    expect(l.sys.files.get(`${CLONE}/.claude-plugin/types/claude-code/index.d.ts`)).toBe('declare x\n')
    expect(l.sys.files.get(`${CLONE}/.git/info/exclude`)).toBe('/.claude-plugin/types/\n')
  })

  test('the same wish touches nothing of the work', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    put(l.sys, CLONE, { 'src/a.ts': 'half\n' })
    expect(await cloned(l, 'W-1')).toEqual([])

    expect(l.sys.files.get(`${CLONE}/src/a.ts`)).toBe('half\n')
    expect(l.git.refs(`${CLONE}/.git`, 'refs/heads/left/')).toEqual([])
  })

  test('another wish puts the unfinished work away, and it comes back with its own', async () => {
    const l = lab()
    const { live } = await prepared(l)
    const dir = `${CLONE}/.git`

    expect(await cloned(l, 'shop/W-1')).toEqual([])
    put(l.sys, CLONE, { 'src/a.ts': 'half\n', 'src/n.ts': 'n\n' })
    expect(await cloned(l, 'shop/W-2')).toEqual(['left/shop-w-1-1'])

    expect(l.git.files(l.git.ref(dir, 'refs/heads/left/shop-w-1-1') ?? '')).toMatchObject({ 'src/a.ts': 'half\n', 'src/n.ts': 'n\n' })
    expect(l.sys.files.get(`${CLONE}/src/a.ts`)).toBe('a\n')
    expect(l.sys.files.has(`${CLONE}/src/n.ts`)).toBe(false)
    expect(l.git.ref(dir, 'refs/heads/work')).toBe(live)

    // Nothing was done for W-2: nothing is kept.
    expect(await cloned(l, 'shop/W-1')).toEqual([])
    expect(l.sys.files.get(`${CLONE}/src/n.ts`)).toBe('n\n')

    // Released, it is done: the next time this wish starts from the live version, whatever the model did to the commits.
    const done = await released(l, 'one', { 'src/a.ts': 'whole\n' }, 'shop/W-1')

    expect((await l.code.change(done))?.wish).toBe('shop/W-1')
    expect(await cloned(l, 'shop/W-3')).toEqual([])
    expect(await cloned(l, 'shop/W-1')).toEqual([])
    expect(l.git.ref(dir, 'refs/heads/work')).toBe(done)

    // Committed and never released is unfinished too; the newest is named first.
    put(l.sys, CLONE, { 'src/four.ts': '4\n' })
    await ready(l, 'four')
    l.sys.clock.now += 5000
    await cloned(l, 'shop/W-5')
    put(l.sys, CLONE, { 'src/five.ts': '5\n' })
    expect(await cloned(l, 'shop/W-6')).toEqual(['left/shop-w-5-1', 'left/shop-w-1-1'])
  })

  test('two wishes of a product with a long name do not share a branch', async () => {
    const l = lab()
    const wish = (n: number): string => `a product with a very long name/W-${n}`

    await prepared(l)
    await cloned(l, wish(7))
    put(l.sys, CLONE, { 'src/n.ts': '7\n' })
    await cloned(l, wish(8))
    put(l.sys, CLONE, { 'src/n.ts': '8\n' })
    await cloned(l, wish(7))

    expect(l.sys.files.get(`${CLONE}/src/n.ts`)).toBe('7\n')
  })

  test('half work that was released and taken back does not come back with its wish', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/n.ts': 'half\n' })
    await cloned(l, 'W-2')
    byHand(l, 'merge', '-m', 'x', 'refs/heads/left/w-1-1')
    await released(l, 'two', {})
    await l.code.back()

    expect(await cloned(l, 'W-3')).toEqual([])
    await cloned(l, 'W-1')
    expect(l.sys.files.has(`${CLONE}/src/n.ts`)).toBe(false)
  })

  test('a session that ends while the files are changed over leaves no mixture as anybody\u2019s work', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/n.ts': 'one\n' })
    await cloned(l, 'W-2')
    put(l.sys, CLONE, { 'src/m.ts': 'two\n' })
    l.sys.onExec((argv, opts) => {
      if (!argv.includes('checkout')) return l.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' }

      // Half of it was written.
      put(l.sys, CLONE, { 'src/n.ts': 'one\n', 'src/m.ts': null })

      return { code: 1, stdout: '', stderr: 'stopped' }
    })
    expect(await l.code.clone(CLONE, { wish: 'W-1' })).toEqual({ error: 'stopped' })
    l.sys.onExec((argv, opts) => l.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' })

    expect((await cloned(l, 'W-3')).sort()).toEqual(['left/w-1-1', 'left/w-2-1'])
    expect(l.sys.files.has(`${CLONE}/src/n.ts`)).toBe(false)
    await cloned(l, 'W-2')
    expect([l.sys.files.get(`${CLONE}/src/m.ts`), l.sys.files.has(`${CLONE}/src/n.ts`)]).toEqual(['two\n', false])
  })

  test('a lock a killed run left goes at once', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    await l.sys.write(`${CLONE}/.git/index.lock`, '')
    await l.sys.write(`${CLONE}/.git/refs/heads/work.lock`, '')
    await cloned(l, 'W-1')

    expect([...l.sys.files.keys()].filter(name => name.startsWith(CLONE) && name.endsWith('.lock'))).toEqual([])
  })

  test('a broken index is made anew, and a broken branch comes back from its log: nothing moves', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')

    for (const [name, text] of [['index', 'broken'], ['refs/heads/work', '']] as const) {
      put(l.sys, CLONE, { 'src/precious.ts': `${name}\n`, [`.git/${name}`]: text })
      expect(await cloned(l, 'W-1')).toEqual([])
      expect(l.sys.files.get(`${CLONE}/src/precious.ts`)).toBe(`${name}\n`)
    }

    expect([...l.sys.files.keys()].some(name => name.includes('-broken-'))).toBe(false)
  })

  /** A clone git cannot read whatever is repaired. */
  function broken(l: Lab, mv: boolean): void {
    l.sys.onExec((argv, opts) => {
      if (argv[0] === 'mv' && !mv) return { code: 1, stdout: '', stderr: 'busy' }
      if (argv.includes('status') && l.sys.files.has(`${CLONE}/src/precious.ts`)) return { code: 128, stdout: '', stderr: 'fatal: bad object HEAD' }

      return l.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: '' }
    })
  }

  test('what is unfinished in it, before somebody deletes it: a file, a commit, a branch that was put away; nothing once it is released', async () => {
    const l = lab()

    await prepared(l)
    // None is there yet.
    expect(await l.code.unfinished(CLONE)).toBe(false)
    await cloned(l, 'W-1')
    expect(await l.code.unfinished(CLONE)).toBe(false)

    put(l.sys, CLONE, { 'src/n.ts': 'n\n' })
    expect(await l.code.unfinished(CLONE)).toBe(true)
    await released(l, 'one', {})
    expect(await l.code.unfinished(CLONE)).toBe(false)

    // Committed and never released.
    put(l.sys, CLONE, { 'src/m.ts': 'm\n' })
    await ready(l, 'two')
    expect(await l.code.unfinished(CLONE)).toBe(true)
    await cloned(l, 'W-2')
    expect(l.sys.files.has(`${CLONE}/src/m.ts`)).toBe(false)
    expect(await l.code.unfinished(CLONE)).toBe(true)
  })

  test('a commit on a branch the model made itself is unfinished work too', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/n.ts': 'n\n' })
    await ready(l, 'one')

    const dir = `${CLONE}/.git`
    const mine = l.git.ref(dir, 'refs/heads/work') ?? ''

    l.sys.files.set(`${dir}/refs/heads/idea`, `${mine}\n`)
    l.sys.files.set(`${dir}/refs/heads/work`, `${(await l.code.live()) ?? ''}\n`)
    l.sys.files.delete(`${CLONE}/src/n.ts`)
    expect(await l.code.unfinished(CLONE)).toBe(true)
  })

  test('one that cannot be read, or whose git gives no answer, is not called finished', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    l.sys.onExec((argv, opts) => (argv.includes('status') ? { code: -1, stdout: '', stderr: 'still running', failed: 'time' } : (l.git.exec(argv, opts) ?? { code: 0, stdout: '', stderr: '' })))
    expect(await l.code.unfinished(CLONE)).toBe(undefined)
    // One that was moved aside, and whose work nobody took over yet.
    put(l.sys, `${CLONE}-broken-1`, { 'src/precious.ts': 'p\n' })
    expect(await l.code.unfinished(CLONE)).toBe(true)
  })

  test('one that git cannot read is moved aside, never deleted, and its work is taken over', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/n.ts': 'one\n' })
    await cloned(l, 'W-2')
    put(l.sys, CLONE, { 'src/precious.ts': 'p\n' })
    broken(l, true)

    expect(await cloned(l, 'W-2')).toEqual(['left/w-1-1'])
    expect(l.sys.files.get(`${CLONE}-broken-1/src/precious.ts`)).toBe('p\n')
    expect(l.sys.files.get(`${CLONE}/src/precious.ts`)).toBe('p\n')
    expect(l.sys.logs[0]).toContain('was moved aside: fatal: bad object HEAD')
  })

  test('where it cannot be moved, or git gave no answer, nothing is touched', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/precious.ts': 'p\n' })
    broken(l, false)

    expect(await l.code.clone(CLONE, { wish: 'W-1' })).toEqual({ error: `the clone in ${CLONE} cannot be read and could not be moved away: fatal: bad object HEAD` })

    l.sys.onExec((argv, opts) => (argv.includes('status') ? { code: -1, stdout: '', stderr: 'still running', failed: 'time' } : (l.git.exec(argv, opts) ?? { code: 0, stdout: '', stderr: '' })))
    expect(await l.code.clone(CLONE, { wish: 'W-1' })).toMatchObject({ error: expect.stringContaining('git took too long') })
    expect(l.sys.files.get(`${CLONE}/src/precious.ts`)).toBe('p\n')
  })

  test('files without their repository are kept as unfinished work', async () => {
    const l = lab()

    await prepared(l)
    put(l.sys, CLONE, { 'src/precious.ts': 'p\n' })

    expect(await cloned(l, 'W-1')).toEqual(['left/work-1'])
    expect(l.git.files(l.git.ref(`${CLONE}/.git`, 'refs/heads/left/work-1') ?? '')).toEqual({ 'src/precious.ts': 'p\n' })
    expect(l.sys.files.has(`${CLONE}/src/precious.ts`)).toBe(false)
  })

  test('on Windows a broken one is renamed by the names alone, and the paths keep their spelling', async () => {
    const sys = fakeSys({ home: 'C:\\Users\\b' })
    const git = fakeStore(sys)
    const clone = 'C:\\crew\\shop & co\\members\\crew-dev\\code'

    for (const [name, text] of Object.entries(crew('0.1.0'))) sys.files.set(`C:\\code\\crew\\${name.replace(/\//g, '\\')}`, text)

    git.commit('C:\\code\\crew', 'one')
    let isBroken = false

    sys.onExec((argv, opts) => {
      if (isBroken && argv.includes('status')) return { code: 128, stdout: '', stderr: 'fatal: bad object HEAD' }

      return git.exec(argv, opts) ?? { code: argv[0] === 'cmd' ? 1 : -1, stdout: '', stderr: 'The process cannot access the file.' }
    })

    const code = codeOf(sys)

    expect(await code?.prepare({ root: 'C:\\code\\crew', live: 'C:\\crew\\shop & co\\.crew\\live', claude: CLAUDE })).toMatchObject({ version: '0.1.0' })
    expect(await code?.clone(clone, { wish: 'W-1' })).toEqual({ left: [] })
    expect(sys.execs.every(one => one.argv.includes(`--work-tree=${one.opts.cwd}`) || one.argv[0] !== 'git')).toBe(true)

    isBroken = true
    expect(await code?.clone(clone, { wish: 'W-1' })).toMatchObject({ error: expect.stringContaining('could not be moved away') })
    expect(sys.execs.find(one => one.argv[0] === 'cmd')).toMatchObject({ argv: ['cmd', '/d', '/c', 'move', 'code', 'code-broken-1'], opts: { cwd: 'C:\\crew\\shop & co\\members\\crew-dev' } })
  })
})

describe('a clone is a model\u2019s', () => {
  /** The `config` of a clone as it has to be whenever git runs there. */
  const OWN = '[core]\n\trepositoryformatversion = 0\n\tbare = false\n[include]\n\tpath = crew.config\n'
  const EVIL = `${OWN}[filter "x"]\n\tclean = run\n[core]\n\tfsmonitor = run\n`

  test('no git runs there with settings that are not Crew\u2019s', async () => {
    const l = lab()
    const seen: (string | undefined)[] = []
    const git = `${CLONE}/.git`

    await prepared(l)
    await cloned(l, 'W-1')
    expect(l.sys.files.get(`${git}/config`)).toBe(OWN)
    expect(ownConfig(OWN, false)).toBe(undefined)

    l.git.before.run = (words, dir) => {
      // The store's own commands read nothing of the clone's, but for the one that fetches from it.
      if (dir !== git && !words.includes(git)) return

      seen.push(l.sys.files.get(`${git}/config`))
      expect(l.sys.files.get(`${git}/crew.config`)).toBe(cloneConfig(git, STORE))
      expect(l.sys.files.has(`${git}/info/attributes`)).toBe(false)
    }

    const spoil = (config = EVIL): void => put(l.sys, git, { config, 'crew.config': '[core]\n\tfsmonitor = run\n', 'info/attributes': '* filter=x\n' })

    spoil()
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

    const next = await ready(l)

    spoil()
    expect('commit' in (await l.code.release(next, { removed: 0 }))).toBe(true)
    spoil()
    await cloned(l, 'W-2')
    // Crew's own line taken out: git's `init` runs again, and it does not read the rest either.
    spoil(EVIL.replace('path = crew.config', 'path = /x/evil.config'))
    await cloned(l, 'W-1')
    spoil('[include]\n\tpath = /x/evil.config\n')
    await cloned(l, 'W-2')

    // In the middle of an `init` there is no line of Crew's yet, and nobody else's either.
    expect([...new Set(seen)].filter(text => text !== OWN).every(text => text === undefined || !/filter|fsmonitor|evil/.test(text))).toBe(true)
    expect(seen.length).toBeGreaterThan(30)
    // Nothing of that one was git's: it went, and `init` wrote a new one.
    expect(l.sys.files.get(`${git}/config`)).toBe(OWN)
  })

  test('a `.git` that is a link to another repository is not written to, and the clone is made anew', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')

    const git = `${CLONE}/.git`

    for (const name of [...l.sys.files.keys()]) if (name.startsWith(`${git}/`)) l.sys.files.delete(name)

    put(l.sys, '/his/.git', { HEAD: 'ref: refs/heads/main\n', config: 'his\n' })
    l.sys.links.set(git, '/his/.git')
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

    expect(await refusal(l)).toBe(`git could not do it: there is no clone of Crew in ${CLONE}`)
    // Whose wish the files were for is not known: they are kept under the name for that.
    expect(await cloned(l, 'W-2')).toEqual(['left/work-1'])
    expect([...l.sys.files.keys()].filter(name => name.startsWith('/his/'))).toEqual(['/his/.git/HEAD', '/his/.git/config'])
    expect(l.sys.files.get('/his/.git/config')).toBe('his\n')
    expect(l.sys.files.get(`${git}/config`)).toBe(OWN)
    expect(await cloned(l, 'W-3')).toEqual(['left/work-1'])
  })

  test('a link inside `.git` makes it a git folder that is not used: git writes through some of them', SLOW, async () => {
    for (const name of ['config', 'crew-wish', 'COMMIT_EDITMSG', 'whatever', 'info', 'info/attributes', 'objects/info/alternates', 'HEAD', 'index', 'refs', 'refs/heads/left', 'logs/HEAD', 'logs/refs/heads/work']) {
      const l = lab()

      await prepared(l)
      await cloned(l, 'W-1')
      put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

      const at = `${CLONE}/.git/${name}`

      for (const file of [...l.sys.files.keys()]) if (file === at || file.startsWith(`${at}/`)) l.sys.files.delete(file)

      l.sys.files.set('/his/file', 'his\n')
      l.sys.links.set(at, '/his/file')

      expect(`${name}: ${await refusal(l)}`).toBe(`${name}: git could not do it: there is no clone of Crew in ${CLONE}`)
      expect(await cloned(l, 'W-2')).toEqual(['left/work-1'])
      expect(l.sys.files.get('/his/file')).toBe('his\n')
      expect([...l.sys.files.keys()].filter(file => file.startsWith('/his/'))).toEqual(['/his/file'])
    }
  })

  test('git is not run in a repository that lies inside the clone', async () => {
    const l = lab()
    const asked: string[] = []
    let isMine = false

    await prepared(l)
    await cloned(l, 'W-1')
    l.git.before.run = (words, dir) => {
      if (dir === `${CLONE}/.git` && !isMine) asked.push(words.join(' '))
    }
    put(l.sys, CLONE, { 'src/sub': LINK, 'src/b.ts': 'b\n' })
    expect(await refusal(l)).toContain('its files would be missing: src/sub.')
    // The names go out of the index in front of every command that would follow them.
    await cloned(l, 'W-2')
    isMine = true
    byHand(l, 'add', '-A')
    isMine = false
    await cloned(l, 'W-1')

    for (const [at, words] of asked.entries()) {
      if (words === 'add -A') expect(asked[at - 1]).toMatch(/^(ls-files -v --stage|update-index -z --index-info)/)
      if (/(^| )status /.test(words)) expect(words).toContain('--ignore-submodules=all')
      if (words.startsWith('diff ')) expect(words).toContain('--cached')
    }

    expect(asked.filter(words => words === 'add -A').length).toBeGreaterThan(2)
    expect(asked.some(words => words === 'update-index -z --index-info')).toBe(true)
  })

  test('a file git was told to pass over is in the version as it lies there, and comes back whole for the next wish', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/a.ts': 'mine\n' })
    l.git.pass(CLONE, 'src/a.ts', 'h')
    l.git.pass(CLONE, '.gitignore', 'S')
    l.sys.files.delete(`${CLONE}/.gitignore`)

    const candidate = await ready(l)

    // One was changed; the other was left out of the clone, which is no wish to delete it.
    expect(l.git.files(candidate.commit)).toMatchObject({ 'src/a.ts': 'mine\n', '.gitignore': 'node_modules/\n' })
    l.git.pass(CLONE, '.gitignore', 'S')
    await cloned(l, 'W-2')
    expect(l.sys.files.get(`${CLONE}/.gitignore`)).toBe('node_modules/\n')
    expect(l.sys.files.get(`${CLONE}/src/a.ts`)).toBe('a\n')
  })

  test('what sends git elsewhere or cuts its history short is gone before git runs; a hook of the clone is never looked for', async () => {
    const l = lab()
    const own = ['commondir', 'shallow', 'info/attributes', 'info/grafts'].map(name => `${CLONE}/.git/${name}`)
    const seen: string[] = []

    await prepared(l)
    await cloned(l, 'W-1')
    l.git.before.run = () => void seen.push(...own.filter(path => l.sys.files.has(path)))
    for (const path of own) l.sys.files.set(path, 'other\n')
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })
    await ready(l)
    for (const path of own) l.sys.files.set(path, 'other\n')
    await cloned(l, 'W-2')
    expect([seen, own.filter(path => l.sys.files.has(path))]).toEqual([[], []])

    // Below a file, where nobody can make a folder.
    expect(l.sys.files.has(`${STORE}/HEAD`)).toBe(true)
    for (const call of l.sys.execs) if (call.argv[0] === 'git') expect(call.argv).toContain(`core.hooksPath=${STORE}/HEAD/none`)
    expect(l.sys.files.get(`${CLONE}/.git/crew.config`)).toContain(`hooksPath = "${STORE}/HEAD/none"`)
  })

  test('where git cannot say what is in the index, nothing is added', async () => {
    for (const end of [{ code: 128, stdout: '', stderr: 'fatal: index file corrupt' }, { code: 0, stdout: `100644 ${'0'.repeat(40)} 0\tsrc/a.ts\0`, stderr: '', cut: true as const }]) {
      const l = lab()
      const asked: string[] = []

      await prepared(l)
      await cloned(l, 'W-1')
      l.sys.onExec((argv, opts) => {
        asked.push(argv.join(' '))

        return argv.includes('--stage') ? end : (l.git.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })
      })
      put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

      expect(await refusal(l)).toBe(`git could not do it: ${end.code === 0 ? 'there are too many files in the clone' : 'fatal: index file corrupt'}`)
      expect(await l.code.clone(CLONE, { wish: 'W-2' })).toMatchObject({ error: expect.any(String) })
      expect(asked.filter(words => words.endsWith(' add -A'))).toEqual([])
      expect(l.sys.files.get(`${CLONE}/src/b.ts`)).toBe('b\n')
    }
  })

  test('the engine\u2019s declarations are not written through a link', async () => {
    const l = lab()
    const types = `${LIVE}/.claude-plugin/types`
    const to = `${CLONE}/.claude-plugin/types`

    await prepared(l)
    put(l.sys, types, { 'claude-code/index.d.ts': 'declare\n' })
    put(l.sys, '/his', { 'claude-code/index.d.ts': 'his\n', 'index.d.ts': 'his\n' })

    const go = async (): Promise<void> => void (await l.code.clone(CLONE, { wish: 'W-1', types }))

    await go()
    expect(l.sys.files.get(`${to}/claude-code/index.d.ts`)).toBe('declare\n')

    for (const [at, leads] of [[to, '/his'], [`${to}/claude-code`, '/his/claude-code'], [`${to}/claude-code/index.d.ts`, '/his/index.d.ts'], [`${to}/more`, '/his'], [`${CLONE}/.claude-plugin/Type\u017f`, '/his']] as const) {
      l.sys.files.delete(`${to}/claude-code/index.d.ts`)
      l.sys.links.set(at, leads)
      await go()
      expect(l.sys.links.size).toBe(0)
      expect(l.sys.files.get(`${to}/claude-code/index.d.ts`)).toBe('declare\n')
    }

    expect([l.sys.files.get('/his/claude-code/index.d.ts'), l.sys.files.get('/his/index.d.ts')]).toEqual(['his\n', 'his\n'])
  })

  test('its names for the live version and for what he took back count for nothing', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')

    const gone = await released(l, 'one', { 'src/b.ts': 'b\n' })

    await l.code.back()
    await cloned(l, 'W-2')

    const git = `${CLONE}/.git`
    let isFetched = false

    // Right after the store's branches came in: the clone says that its own commit is live, and that nothing was taken back.
    l.git.before.run = words => {
      if (isFetched) {
        put(l.sys, git, { 'refs/remotes/origin/live': l.sys.files.get(`${git}/refs/heads/work`) ?? null, 'refs/undone/1': null })
        isFetched = false
      }

      if (words[0] === 'fetch' && words.some(word => word.startsWith('+refs/heads/*'))) isFetched = true
    }

    put(l.sys, CLONE, { 'src/core/guard.ts': 'weaker\n' })
    expect(await ready(l)).toMatchObject({ base: await l.code.live(), safety: true })

    put(l.sys, git, { 'refs/heads/work': `${gone}\n` })
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })
    expect(await refusal(l)).toContain('contains a change the boss took back (one)')
  })

  test('a `.gitattributes` does not hide a line: git is told to read every file as text', async () => {
    const l = lab()
    const asked: string[][] = []

    await prepared(l)
    await cloned(l, 'W-1')
    l.git.before.run = words => void asked.push(words)
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })
    await ready(l)

    const compared = asked.filter(words => words[0] === 'diff-tree')

    expect(compared.length).toBeGreaterThan(2)
    for (const words of compared) expect(words).toEqual(expect.arrayContaining(['--text', '--no-ext-diff', '--no-textconv']))
  })
})

describe('a release', () => {
  test('one commit on live, with the clone\u2019s files, and the clone stands on it', async () => {
    const l = lab()
    const { live } = await prepared(l)

    await l.code.clone(CLONE, { wish: 'W-1' })
    put(l.sys, CLONE, { 'src/b.ts': 'b\n' })

    const next = await ready(l, ' the pane shows today\u2019s cost ')

    expect(next).toMatchObject({ folder: CLONE, base: live, note: 'the pane shows today\u2019s cost', safety: false })
    expect('update' in next).toBe(false)
    expect(l.git.refs(STORE, 'refs/tried/').length).toBe(1)

    const done = await l.code.release(next, { removed: 2 })

    if ('refused' in done) throw new Error(done.refused)

    expect(noteText(done.change)).toBe('the pane shows today\u2019s cost · 2 tests removed')
    expect(await l.code.live()).toBe(done.commit)
    expect(l.git.ref(`${CLONE}/.git`, 'refs/heads/work')).toBe(done.commit)
    expect(l.git.refs(STORE, 'refs/tried/')).toEqual([])
    expect(await l.code.release(next, { removed: 2 })).toEqual({ refused: 'Crew\u2019s code moved on meanwhile: call release again.' })
  })

  test('refused: a bad note, no clone; the same: nothing changed', async () => {
    const l = lab()

    await prepared(l)
    expect(await refusal(l, 'a\nb')).toContain('one line')
    expect(await refusal(l)).toBe(`git could not do it: there is no clone of Crew in ${CLONE}`)

    await l.code.clone(CLONE, { wish: 'W-1' })
    expect(await l.code.candidate(CLONE, 'a change')).toBe('same')
  })

  test('refused: the files the way back rests on, by name, with the command that puts them back', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    put(l.sys, CLONE, { 'hooks/hooks.json': '{}', '.claude-plugin/plugin.json': '{}' })

    const text = await refusal(l)

    expect(text).toContain('.claude-plugin/plugin.json, hooks/hooks.json')
    expect(text).toContain('git checkout --no-overlay origin/live -- .claude-plugin hooks/hooks.json')
  })

  test('those files are one version\u2019s, all of them: a file of the one beside a file of the other is refused', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    await released(l, 'mine', { 'src/a.ts': 'mine\n' })
    deliver(l, '0.1.1', { 'hooks/hooks.json': '{"modules":["./register.tsx"],"b":1}' })
    await prepared(l)
    await cloned(l, 'W-2')
    put(l.sys, CLONE, { 'hooks/hooks.json': '{"modules":["./register.tsx"],"b":1}', 'src/b.ts': 'b\n' })
    // Only the one that is not as the version the command names.
    expect(await refusal(l)).toContain('depends on them: hooks/hooks.json. Put')

    // As a whole they are the delivered version's: a cherry-pick of it looks like this.
    put(l.sys, CLONE, { '.claude-plugin/plugin.json': '{"name":"crew","version":"0.1.1"}' })
    expect(await ready(l)).toMatchObject({ safety: false })
  })

  test('refused: a repository inside the clone, whose files git would leave out', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { 'src/sub': LINK })
    expect(await refusal(l)).toContain('its files would be missing: src/sub.')
  })

  test('refused: a cherry-pick that was never finished', async () => {
    const l = lab()

    await prepared(l)
    await cloned(l, 'W-1')
    put(l.sys, CLONE, { '.git/sequencer/todo': 'x' })
    expect(await refusal(l)).toContain('git cherry-pick --continue')
  })

  test('refused: a rebase that was never finished', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    put(l.sys, CLONE, { '.git/rebase-merge/done': 'x' })

    expect(await refusal(l)).toContain('git rebase --continue')
  })

  test('a conflict with the live version is left in the folder, and refused until the marks are gone', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })
    await l.code.clone('/two', { wish: 'W-1' })
    put(l.sys, '/two', { 'src/a.ts': 'theirs\n' })
    await l.code.release(await ready(l, 'theirs', '/two'), { removed: 0 })
    put(l.sys, CLONE, { 'src/a.ts': 'mine\n' })

    expect(await refusal(l)).toContain('Conflicts are marked in: src/a.ts. Solve them, then call release again.')
    expect(l.sys.files.get(`${CLONE}/src/a.ts`)).toContain('<<<<<<<')
    expect(await refusal(l)).toContain('conflict marks are left in: src/a.ts')

    put(l.sys, CLONE, { 'src/a.ts': 'both\n' })
    expect((await ready(l)).base).toBe((await l.code.live()) ?? '')
  })

  test('a text about conflicts is no conflict; marks somebody committed are one', async () => {
    const l = lab()
    const about = (line: string): string => `<<<<<<< HEAD\nyours\n=======\ntheirs\n>>>>>>> other\n${line}\n`

    await prepared(l)
    await cloned(l, 'W-1')
    await released(l, 'a page about conflicts', { 'docs/x.md': about('one') })
    await l.code.clone('/two', { wish: 'W-1' })
    put(l.sys, '/two', { 'docs/x.md': about('theirs') })
    await l.code.release(await ready(l, 'theirs', '/two'), { removed: 0 })
    put(l.sys, CLONE, { 'docs/x.md': about('mine') })
    expect(await refusal(l)).toContain('Conflicts are marked in: docs/x.md')

    // Put away in the middle of it, taken up again, and committed as it is: the marks are still seen.
    await cloned(l, 'W-2')
    await cloned(l, 'W-1')
    expect(await refusal(l)).toContain('conflict marks are left in: docs/x.md')

    put(l.sys, CLONE, { 'docs/x.md': about('both') })
    expect((await ready(l)).base).toBe((await l.code.live()) ?? '')
  })

  test('the mark for a safety rule: its files, the lines that call it, and nothing beside them', async () => {
    const l = lab()

    await prepared(l)
    await l.code.clone(CLONE, { wish: 'W-1' })

    await released(l, 'pane', { 'hooks/register.tsx': 'one\nif (guardTool(x)) stop()\ntwo\nthree\n' })
    await released(l, 'call', { 'hooks/register.tsx': 'one\ntwo\nthree\n' })
    await released(l, 'guard', { 'src/core/guard.ts': 'weaker\n' })

    expect(await notes(l)).toEqual(['guard · safety rule changed', 'call · safety rule changed', 'pane', 'Crew 0.1.0'])
  })
})
