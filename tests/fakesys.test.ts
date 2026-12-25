import type { EngineInterface } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import type { Child, Chunk } from '../src/core/types'
import { sysOf, takeSeatEnv } from '../src/io/sys'
import { fakeSys } from './helpers/fakesys'
import type { SpawnReq, SpawnRequest } from './helpers/fakesys'
import { withoutDrive } from './helpers/kit'

async function drain(child: Child): Promise<Chunk[]> {
  const chunks: Chunk[] = []

  for await (const chunk of child.chunks) chunks.push(chunk)

  return chunks
}

const REQ = { argv: ['claude', '-p'], cwd: '/repo/orders', env: { CREW_SEAT: 'orders' }, input: '{"type":"user"}\n' }

describe('fakeSys files', () => {
  test('reads what was put in, cleaned, and undefined for what is missing', async () => {
    const sys = fakeSys({ files: { '/office/a.json': '\uFEFF{"a":1}\r\n' } })

    expect(await sys.read('/office/a.json')).toBe('{"a":1}\n')
    expect(await sys.read('/office/missing.json')).toBeUndefined()
    expect(await sys.read('/office')).toBeUndefined()
    // What is stored stays as it was written; only the reader sees it cleaned.
    expect(sys.files.get('/office/a.json')).toBe('\uFEFF{"a":1}\r\n')
  })

  test('write replaces the whole file and makes folders by itself', async () => {
    const sys = fakeSys()

    await sys.write('/office/.crew/outbox/orders/seq.json', '{"n":1}')
    await sys.write('/office/.crew/outbox/orders/seq.json', '{"n":2}')

    expect(await sys.read('/office/.crew/outbox/orders/seq.json')).toBe('{"n":2}')
    expect([...sys.files.keys()]).toEqual(['/office/.crew/outbox/orders/seq.json'])
    expect((await sys.list('/office/.crew')).map(entry => entry.name)).toEqual(['outbox'])
  })

  test('a path is found under any spelling of it', async () => {
    const sys = fakeSys({ files: { 'C:\\Office\\crew.json': 'one' } })

    expect(await sys.read('c:/office/CREW.json')).toBe('one')
    expect(await sys.read('C:\\Office\\sub\\..\\crew.json')).toBe('one')

    await sys.write('c:/office/crew.json', 'two')

    // The file keeps the spelling it was first stored under: there is still one of it.
    expect([...sys.files.entries()]).toEqual([['C:\\Office\\crew.json', 'two']])

    await sys.write('/office//a/./b.txt', 'x')

    expect(sys.files.get('/office/a/b.txt')).toBe('x')
    // POSIX names tell case apart.
    expect(await sys.read('/Office/a/b.txt')).toBeUndefined()
  })

  test('remove takes one file away and answers whether it did; a folder that holds something stays', async () => {
    const sys = fakeSys({ files: { '/office/a.json': '{}', '/office/b.json': '{}' } })

    expect(await sys.remove('/office/a.json')).toBe(true)
    expect(await sys.remove('/office/a.json')).toBe(false)
    expect(await sys.remove('/office')).toBe(false)
    expect([...sys.files.keys()]).toEqual(['/office/b.json'])
  })

  test('rename puts a file in the place of another in one step, and rejects when there is nothing to move or a folder is in the way', async () => {
    const sys = fakeSys({ files: { '/office/a.tmp': 'new', '/office/a.json': 'old', '/office/cards/x.md': 'x' } })

    await sys.rename('/office/a.tmp', '/office/a.json')
    expect([...sys.files]).toEqual([['/office/a.json', 'new'], ['/office/cards/x.md', 'x']])
    await expect(sys.rename('/office/a.tmp', '/office/a.json')).rejects.toThrow('ENOENT')
    await expect(sys.rename('/office/a.json', '/office/cards')).rejects.toThrow()
    expect(await sys.read('/office/a.json')).toBe('new')
  })

  test('files a test changes directly are seen by the next read', async () => {
    const sys = fakeSys()

    sys.files.set('/office/x.txt', 'direct')
    expect(await sys.read('/office/x.txt')).toBe('direct')

    sys.files.delete('/office/x.txt')
    expect(await sys.read('/office/x.txt')).toBeUndefined()
  })

  test('list answers direct children only, with kind, size and write time', async () => {
    const sys = fakeSys({
      files: {
        '/office/crew.json': '12345',
        '/office/cards/orders.json': '{}',
        '/office/cards/orders.md': 'orders',
        '/office/.crew/outbox/orders/2026-11-10.jsonl': 'line\n',
        '/officemate/x.txt': 'not ours',
      },
      now: 1000,
    })

    expect(await sys.list('/office')).toEqual([
      { name: '.crew', kind: 'dir', size: 0, mtimeMs: 0 },
      { name: 'cards', kind: 'dir', size: 0, mtimeMs: 0 },
      { name: 'crew.json', kind: 'file', size: 5, mtimeMs: 0 },
    ])
    expect((await sys.list('/office/cards/')).map(entry => entry.name)).toEqual(['orders.json', 'orders.md'])
    expect(await sys.list('/office/nope')).toEqual([])
    // A file is not a folder.
    expect(await sys.list('/office/crew.json')).toEqual([])
    expect((await sys.list('/')).map(entry => entry.name)).toEqual(['office', 'officemate'])

    sys.clock.now = 2500
    await sys.write('/office/crew.json', '1234567')

    expect(await sys.list('/office')).toContainEqual({ name: 'crew.json', kind: 'file', size: 7, mtimeMs: 2500 })
  })

  test('list on Windows-shaped paths', async () => {
    const sys = fakeSys({
      files: {
        'C:\\Users\\b\\crew\\shop\\crew.json': '{}',
        'C:\\Users\\b\\crew\\shop\\Cards\\orders.json': '{}',
        'c:/users/b/crew/shop/cards/payments.json': '{}',
        'D:\\other\\x.txt': 'x',
      },
    })

    expect(await sys.list('c:/Users/B/crew/shop')).toEqual([
      { name: 'Cards', kind: 'dir', size: 0, mtimeMs: 0 },
      { name: 'crew.json', kind: 'file', size: 2, mtimeMs: 0 },
    ])
    expect((await sys.list('C:\\Users\\b\\crew\\shop\\cards')).map(entry => entry.name)).toEqual(['orders.json', 'payments.json'])
    expect((await sys.list('C:\\')).map(entry => entry.name)).toEqual(['Users'])
    expect(await sys.list('E:\\')).toEqual([])
  })

  test('onRead scripts what a reader sees', async () => {
    const sys = fakeSys({ files: { '/office/crew.json': '{"v":1}', '/office/other.json': '{}' } })
    const asked: string[] = []
    let reads = 0

    sys.onRead((path, stored) => {
      asked.push(path)

      if (path !== '/office/crew.json') return stored

      reads++

      // Half-written twice, then whole; a BOM the script adds is cleaned like any other.
      return reads <= 2 ? '{"v":' : '\uFEFF' + (stored ?? '')
    })

    expect(await sys.read('/office/crew.json')).toBe('{"v":')
    expect(await sys.read('/office/crew.json')).toBe('{"v":')
    expect(await sys.read('/office/crew.json')).toBe('{"v":1}')
    expect(await sys.read('/office/other.json')).toBe('{}')
    expect(await sys.read('/office/missing.json')).toBeUndefined()
    expect(asked).toHaveLength(5)

    // A file that is there and cannot be read.
    sys.onRead(() => undefined)
    expect(await sys.read('/office/other.json')).toBeUndefined()
    expect((await sys.list('/office')).map(entry => entry.name)).toEqual(['crew.json', 'other.json'])
  })
})

describe('fakeSys failRead', () => {
  test('the next reads of one path answer the given text, then the stored file again', async () => {
    const sys = fakeSys({ files: { '/office/crew.json': '{"v":1}', '/office/other.json': '{}' } })

    sys.failRead('/office/crew.json', '{"v":', 2)

    expect(await sys.read('/office/other.json')).toBe('{}')
    expect(await sys.read('/office/crew.json')).toBe('{"v":')
    expect(await sys.read('/office/crew.json')).toBe('{"v":')
    expect(await sys.read('/office/crew.json')).toBe('{"v":1}')
    // The stored file was never touched.
    expect(sys.files.get('/office/crew.json')).toBe('{"v":1}')
  })

  test('the text is cleaned like any read, and a file that is not there can be made to appear', async () => {
    const sys = fakeSys()

    sys.failRead('/office/host.json', '\uFEFFhalf\r\n', 1)

    expect(await sys.read('/office/host.json')).toBe('half\n')
    expect(await sys.read('/office/host.json')).toBeUndefined()
  })

  test('the path is found under any spelling; a later call replaces the earlier one; a count of 0 ends it', async () => {
    const sys = fakeSys({ files: { 'C:\\Office\\crew.json': 'whole' } })

    sys.failRead('c:/office/crew.json', 'one', 5)
    expect(await sys.read('C:\\Office\\crew.json')).toBe('one')

    sys.failRead('C:\\Office\\crew.json', 'two', 1)
    expect(await sys.read('C:\\Office\\sub\\..\\crew.json')).toBe('two')
    expect(await sys.read('C:\\Office\\crew.json')).toBe('whole')

    sys.failRead('C:\\Office\\crew.json', 'three', 3)
    sys.failRead('C:\\Office\\crew.json', 'never', 0)
    expect(await sys.read('C:\\Office\\crew.json')).toBe('whole')
  })

  test('scripted reads do not reach the onRead handler', async () => {
    const sys = fakeSys({ files: { '/office/crew.json': 'whole' } })
    const asked: string[] = []

    sys.onRead((path, stored) => {
      asked.push(path)

      return stored
    })
    sys.failRead('/office/crew.json', 'half', 1)

    expect(await sys.read('/office/crew.json')).toBe('half')
    expect(asked).toEqual([])
    expect(await sys.read('/office/crew.json')).toBe('whole')
    expect(asked).toEqual(['/office/crew.json'])
  })
})

describe('fakeSys real and links', () => {
  test('a file and a folder are themselves; what is not there is undefined', async () => {
    const sys = fakeSys({ files: { '/code/orders/src/main.go': 'package main', '/code/orders/go.mod': 'module orders' } })

    expect(await sys.real('/code/orders/go.mod')).toEqual({ path: '/code/orders/go.mod', kind: 'file' })
    expect(await sys.real('/code/orders')).toEqual({ path: '/code/orders', kind: 'dir' })
    expect(await sys.real('/code/orders/src/')).toEqual({ path: '/code/orders/src', kind: 'dir' })
    expect(await sys.real('/')).toEqual({ path: '/', kind: 'dir' })
    expect(await sys.real('/code/payments')).toBeUndefined()
    expect(await sys.real('/code/orders/go.sum')).toBeUndefined()
    // A file is no folder, and a name that only starts like another is not it.
    expect(await sys.real('/code/orders/go.mod/x')).toBeUndefined()
    expect(await sys.real('/code/ord')).toBeUndefined()
    expect(await fakeSys().real('/')).toBeUndefined()
  })

  test('the answer is the path with `.`, `..` and doubled separators folded', async () => {
    const sys = fakeSys({ files: { '/code/orders/go.mod': 'x', 'C:\\code\\orders\\go.mod': 'x' } })

    expect(await sys.real('/code//orders/src/../go.mod')).toEqual({ path: '/code/orders/go.mod', kind: 'file' })
    expect(await sys.real('/code/./orders/')).toEqual({ path: '/code/orders', kind: 'dir' })
    // A Windows path is found under any spelling and keeps the one it was asked with.
    expect(await sys.real('c:/CODE/orders')).toEqual({ path: 'c:/CODE/orders', kind: 'dir' })
    expect(await sys.real('C:\\code\\orders\\GO.MOD')).toEqual({ path: 'C:\\code\\orders\\GO.MOD', kind: 'file' })
    expect(await sys.real('D:\\code\\orders')).toBeUndefined()
  })

  test('a link leads to its target, wherever it sits in the path', async () => {
    const sys = fakeSys({ files: { '/code/shared/lib/util.ts': 'export {}', '/code/orders/go.mod': 'x' } })

    sys.links.set('/code/orders/vendor', '/code/shared')
    sys.links.set('/tmp/util-link', '/code/shared/lib/util.ts')

    expect(await sys.real('/code/orders/vendor')).toEqual({ path: '/code/shared', kind: 'dir' })
    expect(await sys.real('/code/orders/vendor/lib/util.ts')).toEqual({ path: '/code/shared/lib/util.ts', kind: 'file' })
    expect(await sys.real('/code/orders/vendor/lib/../lib')).toEqual({ path: '/code/shared/lib', kind: 'dir' })
    expect(await sys.real('/tmp/util-link')).toEqual({ path: '/code/shared/lib/util.ts', kind: 'file' })
    expect(await sys.real('/code/orders/vendor/nope.ts')).toBeUndefined()
    // Whole segments only: `vendor2` is not below the link `vendor`.
    expect(await sys.real('/code/orders/vendor2')).toBeUndefined()
    expect(await sys.real('/code/orders/go.mod')).toEqual({ path: '/code/orders/go.mod', kind: 'file' })
  })

  test('links chain, the longest one wins, and a loop leads nowhere', async () => {
    const sys = fakeSys({ files: { '/data/real/a.txt': 'a', '/data/other/b.txt': 'b' } })

    sys.links.set('/one', '/two')
    sys.links.set('/two', '/data/real')
    sys.links.set('/data/real/sub', '/data/other')
    sys.links.set('/a', '/b')
    sys.links.set('/b', '/a')

    expect(await sys.real('/one/a.txt')).toEqual({ path: '/data/real/a.txt', kind: 'file' })
    expect(await sys.real('/one/sub/b.txt')).toEqual({ path: '/data/other/b.txt', kind: 'file' })
    // As the engine answers a loop (.scratch/io-probe): the link is there and leads nowhere; nothing is below it.
    expect(await sys.real('/a')).toEqual({ path: '/a', kind: 'other' })
    expect(await sys.real('/a/x')).toBeUndefined()
    expect(await sys.read('/a/x')).toBeUndefined()
    expect(await sys.list('/a')).toEqual([])
    await expect(sys.write('/a/x', 'text')).rejects.toThrow('ELOOP')
  })

  test('a link whose target is gone is there, and leads nowhere', async () => {
    const sys = fakeSys()

    sys.links.set('/code/orders/dangling', '/nowhere')

    expect(await sys.real('/code/orders/dangling')).toEqual({ path: '/code/orders/dangling', kind: 'other' })
    expect(await sys.real('/code/orders/dangling/')).toEqual({ path: '/code/orders/dangling', kind: 'other' })
    expect(await sys.real('/code/orders/dangling/x')).toBeUndefined()
    expect(await sys.read('/code/orders/dangling')).toBeUndefined()
  })

  test('a Windows link', async () => {
    const sys = fakeSys({ files: { 'D:\\shared\\lib\\util.ts': 'x' } })

    sys.links.set('C:\\code\\orders\\vendor', 'D:\\shared')

    expect(await sys.real('c:/code/orders/VENDOR/lib/util.ts')).toEqual({ path: 'D:\\shared\\lib\\util.ts', kind: 'file' })
    expect(await sys.real('C:\\code\\orders\\vendor')).toEqual({ path: 'D:\\shared', kind: 'dir' })
  })

  test('read, write and list go through a link like real', async () => {
    const sys = fakeSys({ files: { '/code/shared/lib/util.ts': 'old' } })

    sys.links.set('/code/orders/vendor', '/code/shared')

    expect(await sys.read('/code/orders/vendor/lib/util.ts')).toBe('old')

    await sys.write('/code/orders/vendor/lib/util.ts', 'new')
    await sys.write('/code/orders/vendor/lib/more.ts', 'more')

    // One file under one name: the link made no copy.
    expect([...sys.files.entries()]).toEqual([
      ['/code/shared/lib/util.ts', 'new'],
      ['/code/shared/lib/more.ts', 'more'],
    ])
    expect((await sys.list('/code/orders/vendor/lib')).map(entry => entry.name)).toEqual(['more.ts', 'util.ts'])
    expect((await sys.list('/code/orders/vendor')).map(entry => `${entry.name}:${entry.kind}`)).toEqual(['lib:dir'])
    expect((await sys.list('/code/orders')).map(entry => `${entry.name}:${entry.kind}`)).toEqual(['vendor:other'])
  })

  test('a listing shows a link as an entry of its own kind, wherever it leads', async () => {
    const sys = fakeSys()

    sys.files.set('/code/orders/a.ts', 'a')
    sys.files.set('/code/shared/b.ts', 'b')
    sys.links.set('/code/orders/vendor', '/code/shared')
    sys.links.set('/code/orders/lost', '/nowhere')

    expect((await sys.list('/code/orders')).map(({ name, kind }) => `${name} ${kind}`)).toEqual(['a.ts file', 'lost other', 'vendor other'])
    expect((await sys.list('/code')).map(({ name, kind }) => `${name} ${kind}`)).toEqual(['orders dir', 'shared dir'])
    expect((await sys.list('/code/orders/vendor')).map(({ name, kind }) => `${name} ${kind}`)).toEqual(['b.ts file'])

    // Taken away, it is the link that goes, also one that leads to a file.
    sys.links.set('/code/orders/b.ts', '/code/shared/b.ts')
    expect([await sys.remove('/code/orders/b.ts'), await sys.remove('/code/orders/lost'), await sys.remove('/code/orders/lost')]).toEqual([true, true, false])
    expect([[...sys.links.keys()], [...sys.files.keys()]]).toEqual([['/code/orders/vendor'], ['/code/orders/a.ts', '/code/shared/b.ts']])
  })

  test('links belong to one fake and start empty', async () => {
    const a = fakeSys({ files: { '/x/file': 'x' } })
    const b = fakeSys({ files: { '/x/file': 'x' } })

    a.links.set('/link', '/x')

    expect(a.links.size).toBe(1)
    expect(b.links.size).toBe(0)
    expect(await a.real('/link/file')).toEqual({ path: '/x/file', kind: 'file' })
    expect(await b.real('/link/file')).toBeUndefined()
  })
})

describe('fakeSys sleep', () => {
  test('resolves at once and adds the wait to the clock', async () => {
    const sys = fakeSys({ now: 1000 })
    const started = Date.now()

    await sys.sleep(50)
    expect(sys.clock.now).toBe(1050)

    await sys.sleep(2_700_000)
    expect(sys.clock.now).toBe(2_701_050)
    expect(await sys.now()).toBe(2_701_050)
    // 45 minutes of the test's time, none of ours.
    expect(Date.now() - started < 1000).toBe(true)
  })

  test('time never passes by itself, and never runs backwards', async () => {
    const sys = fakeSys({ now: 1000 })

    await sys.read('/nothing')
    await sys.write('/office/a.txt', 'a')
    await sys.exec(['claude', '--version'])
    expect(sys.clock.now).toBe(1000)

    await sys.sleep(0)
    await sys.sleep(-500)
    await sys.sleep(Number.NaN)
    expect(sys.clock.now).toBe(1000)
  })

  test('a file written after a sleep carries the later time', async () => {
    const sys = fakeSys({ now: 1000 })

    await sys.write('/office/a.txt', 'a')
    await sys.sleep(250)
    await sys.write('/office/b.txt', 'b')

    expect((await sys.list('/office')).map(entry => entry.mtimeMs)).toEqual([1000, 1250])
  })

  test('waits started together each add their own', async () => {
    const sys = fakeSys({ now: 0 })

    await Promise.all([sys.sleep(100), sys.sleep(200), sys.sleep(300)])

    expect(sys.clock.now).toBe(600)
  })
})

describe('fakeSys clock, store, log, home', () => {
  test('now reads the clock the test moves', async () => {
    const sys = fakeSys()

    expect(await sys.now()).toBe(Date.UTC(2026, 10, 10, 12, 0, 0))

    sys.clock.now += 60_000
    expect(await sys.now()).toBe(Date.UTC(2026, 10, 10, 12, 1, 0))
    expect(await fakeSys({ now: 42 }).now()).toBe(42)
  })

  test('the store keeps JSON copies', async () => {
    const sys = fakeSys()
    const value = { office: '/office', seat: 'orders', extra: undefined as string | undefined, list: [1, 2] }

    expect(await sys.storeGet('seat:1')).toBeUndefined()

    await sys.storeSet('seat:1', value)
    value.list.push(3)

    const got = (await sys.storeGet('seat:1')) as { list: number[] }

    expect(got).toEqual({ office: '/office', seat: 'orders', list: [1, 2] })
    expect(Object.hasOwn(got, 'extra')).toBe(false)

    // What a reader does to its copy stays with the reader.
    got.list.push(9)
    expect(await sys.storeGet('seat:1')).toEqual({ office: '/office', seat: 'orders', list: [1, 2] })
    expect(sys.store.get('seat:1')).toEqual({ office: '/office', seat: 'orders', list: [1, 2] })

    await sys.storeSet('seat:1', null)
    expect(await sys.storeGet('seat:1')).toBeNull()
    expect(sys.store.has('seat:1')).toBe(true)

    await sys.storeSet('seat:1', undefined)
    expect(await sys.storeGet('seat:1')).toBeUndefined()
    expect(sys.store.has('seat:1')).toBe(false)

    sys.store.set('crew:shop', { office: '/office' })
    expect(await sys.storeGet('crew:shop')).toEqual({ office: '/office' })

    // storeEnsure writes only what is not there already; storeKeys lists by prefix.
    expect(await sys.storeEnsure('crew:shop', { office: '/office' })).toBe(false)
    expect(await sys.storeEnsure('crews', { shop: '/office' })).toBe(true)
    expect(await sys.storeKeys()).toEqual(['crew:shop', 'crews'])
    expect(await sys.storeKeys('crew:')).toEqual(['crew:shop'])
  })

  test('log lines are kept, home is what the test gave', () => {
    const sys = fakeSys({ home: 'C:\\Users\\b' })

    sys.log('one')
    sys.log('two')

    expect(sys.logs).toEqual(['one', 'two'])
    expect(sys.home).toBe('C:\\Users\\b')
    expect(fakeSys().home).toBeUndefined()
    expect(fakeSys({ home: '/Users/b' }).home).toBe('/Users/b')
  })

  test('two fakes share nothing', async () => {
    const a = fakeSys({ files: { '/x': 'a' } })
    const b = fakeSys()

    await a.storeSet('k', 1)
    a.log('a')

    expect(await b.read('/x')).toBeUndefined()
    expect(await b.storeGet('k')).toBeUndefined()
    expect(b.logs).toEqual([])
  })
})

describe('fakeSys: variables for one command, and the ssh environment', () => {
  test('exec records the variables a command was started with, as a copy, and hands them to the handler', async () => {
    const sys = fakeSys()
    const seen: unknown[] = []
    const env = { GIT_ASKPASS: '', GIT_TERMINAL_PROMPT: '0' }

    sys.onExec((_argv, opts) => {
      seen.push(opts?.env)

      return { code: 0, stdout: '', stderr: '' }
    })
    await sys.exec(['git', 'fetch'], { timeoutMs: 60_000, env })
    env.GIT_ASKPASS = 'changed'

    expect(seen).toEqual([{ GIT_ASKPASS: '', GIT_TERMINAL_PROMPT: '0' }])
    expect(sys.execs).toEqual([{ argv: ['git', 'fetch'], opts: { timeoutMs: 60_000, env: { GIT_ASKPASS: '', GIT_TERMINAL_PROMPT: '0' } } }])
  })

  test('`sshEnv` answers what the test set, and nothing by default', async () => {
    const sys = fakeSys()

    expect(await sys.sshEnv()).toEqual({})

    sys.ssh.command = 'ssh -i k'
    sys.ssh.program = ''
    expect(await sys.sshEnv()).toEqual({ command: 'ssh -i k' })
  })
})

describe('fakeSys exec and classify', () => {
  test('exec says how a command that gave no exit code failed (could not start, or ran longer than its time), and records what each command was started with, its standard input too (G8)', async () => {
    const sys = fakeSys()

    sys.onExec(argv => (argv[0] === 'slow' ? { code: -1, stdout: '', stderr: 'still running', failed: 'time' } : argv[0] === 'gone' ? { code: -1, stdout: '', stderr: 'ENOENT' } : { code: 3, stdout: 'out', stderr: 'err' }))

    expect(await sys.exec(['slow'], { timeoutMs: 1000 })).toEqual({ code: -1, stdout: '', stderr: 'still running', failed: 'time' })
    expect(await sys.exec(['gone'])).toEqual({ code: -1, stdout: '', stderr: 'ENOENT', failed: 'start' })
    // A command that ended by itself has an exit code and no `failed`, whatever the code.
    expect(await sys.exec(['check', 'a b'], { cwd: '/repo', timeoutMs: 30_000, stdin: '{"x":1}\n' })).toEqual({ code: 3, stdout: 'out', stderr: 'err' })
    expect(sys.execs).toEqual([
      { argv: ['slow'], opts: { timeoutMs: 1000 } },
      { argv: ['gone'], opts: {} },
      { argv: ['check', 'a b'], opts: { cwd: '/repo', timeoutMs: 30_000, stdin: '{"x":1}\n' } },
    ])
  })

  test('exec never rejects', async () => {
    const sys = fakeSys()

    // No handler: the command cannot start.
    expect(await sys.exec(['claude', '--version'])).toEqual({ code: -1, stdout: '', stderr: 'fake: no such command: claude', failed: 'start' })
    expect((await sys.exec([])).code).toBe(-1)

    const seen: { argv: string[]; cwd: string | undefined }[] = []

    sys.onExec((argv, opts) => {
      seen.push({ argv, cwd: opts?.cwd })

      if (argv[0] !== 'claude') throw new Error('ENOENT: not found')

      return { code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' }
    })

    expect(await sys.exec(['claude', '--version'], { cwd: '/repo', timeoutMs: 500 })).toEqual({ code: 0, stdout: '2.1.321 (Claude Code)\n', stderr: '' })
    expect(await sys.exec(['nope'])).toEqual({ code: -1, stdout: '', stderr: 'ENOENT: not found', failed: 'start' })
    expect(seen).toEqual([
      { argv: ['claude', '--version'], cwd: '/repo' },
      { argv: ['nope'], cwd: undefined },
    ])
  })

  test('classify answers a label of the list or undefined', async () => {
    const sys = fakeSys()

    expect(await sys.classify('text', ['decision', 'detail'])).toBeUndefined()

    sys.onClassify((text, labels) => (text.includes('how') ? labels[1] : labels[0]))
    expect(await sys.classify('how do I call it', ['decision', 'detail'])).toBe('detail')
    expect(await sys.classify('which queue', ['decision', 'detail'])).toBe('decision')

    sys.onClassify(() => 'something else')
    expect(await sys.classify('text', ['decision', 'detail'])).toBeUndefined()

    sys.onClassify(() => {
      throw new Error('api-error')
    })
    expect(await sys.classify('text', ['decision', 'detail'])).toBeUndefined()
  })
})

describe('fakeSys spawn', () => {
  test('with no handler a child exits 1 at once and says nothing', async () => {
    const sys = fakeSys()
    const child = sys.spawn(REQ)

    expect(await drain(child)).toEqual([])
    expect(await child.exit).toEqual({ code: 1 })
    expect(sys.spawned).toEqual([REQ])
  })

  test('every request is recorded, in order, as a copy', async () => {
    const sys = fakeSys()
    // docs/MODULES.md calls the shape SpawnReq; the helper's own name for it is SpawnRequest.
    const req: SpawnReq = { argv: ['claude', '-p'], cwd: '/repo/orders', env: { CREW_SEAT: 'orders' }, input: 'one' }

    sys.spawn(req)
    req.argv.push('--changed-later')
    req.env.CREW_SEAT = 'changed'
    sys.spawn({ ...REQ, cwd: 'C:\\code\\payments', input: 'two' })

    // Recorded when `spawn` is called, not when the child gets to run.
    expect(sys.spawned).toEqual([
      { argv: ['claude', '-p'], cwd: '/repo/orders', env: { CREW_SEAT: 'orders' }, input: 'one' },
      { ...REQ, cwd: 'C:\\code\\payments', input: 'two' },
    ])
  })

  test('the handler says what the child writes and how it ends', async () => {
    const sys = fakeSys()

    sys.onSpawn(req => ({ stdout: ['{"type":"sys', 'tem"}\n', '', `{"cwd":"${req.cwd}"}\n`], stderr: 'warning\n', code: 0 }))

    const child = sys.spawn(REQ)

    expect(await drain(child)).toEqual([
      { stream: 'stdout', text: '{"type":"sys' },
      { stream: 'stdout', text: 'tem"}\n' },
      { stream: 'stdout', text: '{"cwd":"/repo/orders"}\n' },
      { stream: 'stderr', text: 'warning\n' },
    ])
    expect(await child.exit).toEqual({ code: 0 })
    // Read once: a second reader finds the stream over.
    expect(await drain(child)).toEqual([])
  })

  test('an async handler may write files before it answers, like a member writing its outbox', async () => {
    const sys = fakeSys()

    sys.onSpawn(async (req: SpawnRequest) => {
      await sys.write(`/office/.crew/outbox/${req.env.CREW_SEAT ?? 'x'}/2026-11-10.jsonl`, '{"id":"or1"}\n')

      return { stdout: ['{"type":"result"}\n'], code: 0 }
    })

    const child = sys.spawn(REQ)

    // The child runs after `spawn` has returned.
    expect(sys.files.size).toBe(0)
    expect(await child.exit).toEqual({ code: 0 })
    expect(await sys.read('/office/.crew/outbox/orders/2026-11-10.jsonl')).toBe('{"id":"or1"}\n')
    // `exit` does not wait for a reader; what was written is still there to read.
    expect(await drain(child)).toEqual([{ stream: 'stdout', text: '{"type":"result"}\n' }])
  })

  test('a handler that throws is a command that cannot start: exit -1, the reason on stderr', async () => {
    const sys = fakeSys()

    sys.onSpawn(() => {
      throw new Error('ENOENT: Executable not found in $PATH: "claude"')
    })

    const child = sys.spawn(REQ)

    expect(await drain(child)).toEqual([{ stream: 'stderr', text: 'ENOENT: Executable not found in $PATH: "claude"' }])
    expect(await child.exit).toEqual({ code: -1 })

    sys.onSpawn(async () => {
      throw 'plain text reason'
    })

    const second = sys.spawn(REQ)

    expect(await second.exit).toEqual({ code: -1 })
    expect(await drain(second)).toEqual([{ stream: 'stderr', text: 'plain text reason' }])
  })

  test('a child ended by a signal has no code', async () => {
    const sys = fakeSys()

    sys.onSpawn(() => ({ stdout: [], code: null }))

    expect(await sys.spawn(REQ).exit).toEqual({ code: null })
  })

  test('stop ends a child that hangs: no code, the stream ends', async () => {
    const sys = fakeSys()
    let sawStop = false

    sys.onSpawn(async (_req, child) => {
      child.emit('{"type":"system"}\n')
      child.emit('late warning\n', 'stderr')
      child.emit('')
      await child.stopped
      sawStop = true

      // Too late: the child is gone.
      child.emit('never seen\n')

      return { stdout: ['never seen either\n'], code: 0 }
    })

    const child = sys.spawn(REQ)
    const seen: Chunk[] = []
    let exited = false

    void child.exit.then(() => {
      exited = true
    })

    for await (const chunk of child.chunks) {
      seen.push(chunk)

      if (seen.length === 2) {
        // Both pieces are out and the child is still running.
        expect(exited).toBe(false)
        child.stop()
      }
    }

    expect(seen).toEqual([
      { stream: 'stdout', text: '{"type":"system"}\n' },
      { stream: 'stderr', text: 'late warning\n' },
    ])
    expect(await child.exit).toEqual({ code: null })

    // Let the handler finish what it does after the stop.
    await Promise.resolve()
    await Promise.resolve()
    expect(sawStop).toBe(true)
    expect(await drain(child)).toEqual([])

    // Stopping again, or a child that is already over, changes nothing.
    child.stop()
    expect(await child.exit).toEqual({ code: null })
  })

  test('stop before the child ran, and stop after it ended', async () => {
    const sys = fakeSys()

    sys.onSpawn(() => ({ stdout: ['out\n'], code: 0 }))

    const early = sys.spawn(REQ)

    early.stop()
    expect(await early.exit).toEqual({ code: null })
    expect(await drain(early)).toEqual([])

    const late = sys.spawn(REQ)

    expect(await late.exit).toEqual({ code: 0 })
    late.stop()
    expect(await late.exit).toEqual({ code: 0 })
    expect(await drain(late)).toEqual([{ stream: 'stdout', text: 'out\n' }])
  })

  test('a reader may leave early and exit still settles', async () => {
    const sys = fakeSys()

    sys.onSpawn(() => ({ stdout: ['one\n', 'two\n', 'three\n'], code: 5 }))

    const child = sys.spawn(REQ)
    const first: Chunk[] = []

    for await (const chunk of child.chunks) {
      first.push(chunk)
      break
    }

    expect(first).toEqual([{ stream: 'stdout', text: 'one\n' }])
    expect(await child.exit).toEqual({ code: 5 })
    expect(await drain(child)).toEqual([
      { stream: 'stdout', text: 'two\n' },
      { stream: 'stdout', text: 'three\n' },
    ])
  })

  test('children run side by side', async () => {
    const sys = fakeSys()
    const release = new Map<string, () => void>()

    sys.onSpawn(async req => {
      await new Promise<void>(resolve => {
        release.set(req.cwd, resolve)
      })

      return { stdout: [`${req.cwd}\n`], code: 0 }
    })

    const a = sys.spawn({ ...REQ, cwd: '/repo/a' })
    const b = sys.spawn({ ...REQ, cwd: '/repo/b' })

    await Promise.resolve()
    await Promise.resolve()
    expect([...release.keys()]).toEqual(['/repo/a', '/repo/b'])

    // The second one ends first.
    release.get('/repo/b')?.()
    expect(await b.exit).toEqual({ code: 0 })
    expect(await drain(b)).toEqual([{ stream: 'stdout', text: '/repo/b\n' }])

    release.get('/repo/a')?.()
    expect(await drain(a)).toEqual([{ stream: 'stdout', text: '/repo/a\n' }])
    expect(await a.exit).toEqual({ code: 0 })
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The real `Sys` (src/io/sys.ts), whose promises the fake copies. Its engine calls are checked for real with
// .scratch/io-probe; here the same calls run on a hand-made `$` that has only the parts they touch, so the rules of
// `takeSeatEnv`, `real` and `sleep` are held by a test as well.
// ---------------------------------------------------------------------------------------------------------------

type Stat = { kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean; realPath?: string }

function engine(init: { env?: Record<string, string>; stats?: Record<string, Stat>; deny?: string; setFails?: boolean; sleepFails?: boolean } = {}): {
  $: EngineInterface
  env: Map<string, string>
  calls: string[]
  logs: string[]
  slept: number[]
} {
  const env = new Map(Object.entries(init.env ?? {}))
  const calls: string[] = []
  const logs: string[] = []
  const slept: number[] = []
  const $ = {
    env: {
      get: async (name: string) => {
        calls.push(`get ${name}`)

        return env.get(name)
      },
      set: async (name: string, value: string | undefined) => {
        calls.push(`set ${name}=${value ?? '<unset>'}`)

        if (init.setFails === true) throw new Error('a hook refused it')
        if (init.deny !== undefined) return { deny: init.deny }

        if (value === undefined) env.delete(name)
        else env.set(name, value)

        return {}
      },
    },
    fs: {
      stat: async (path: string, options?: { resolve: boolean }) => {
        calls.push(`stat ${path} resolve=${String(options?.resolve)}`)

        const stat = init.stats?.[path]

        if (stat === undefined) throw new Error(`ENOENT: no such file or directory, stat '${path}'`)

        return stat
      },
    },
    clock: {
      sleep: async (ms: number) => {
        slept.push(ms)

        if (init.sleepFails === true) throw new Error('the wait was cancelled')
      },
    },
    ui: {
      log: (text: string, options?: { to?: string }) => {
        logs.push(`${options?.to ?? ''}: ${text}`)
      },
    },
  } as unknown as EngineInterface

  return { $, env, calls, logs, slept }
}

describe('takeSeatEnv (PROTOCOL 1 Role of a session, rule 1)', () => {
  test('CREW_SEAT and CREW_OFFICE are read, then cleared from the process environment so no child inherits them', async () => {
    const made = engine({ env: { CREW_SEAT: 'orders', CREW_OFFICE: '/Users/b/crew/shop', HOME: '/Users/b' } })

    expect(await takeSeatEnv(made.$)).toEqual({ seat: 'orders', office: '/Users/b/crew/shop' })
    expect([...made.env.keys()]).toEqual(['HOME'])
    // Both are read before either is cleared, and each is cleared by unsetting it.
    expect(made.calls).toEqual(['get CREW_SEAT', 'get CREW_OFFICE', 'get CREW_RUN', 'get CREW_CHANGE', 'set CREW_SEAT=<unset>', 'set CREW_OFFICE=<unset>'])
    expect(made.logs).toEqual([])
  })

  test('a second call finds nothing', async () => {
    const made = engine({ env: { CREW_SEAT: 'orders', CREW_OFFICE: 'C:\\Users\\b\\crew\\shop' } })

    expect(await takeSeatEnv(made.$)).toEqual({ seat: 'orders', office: 'C:\\Users\\b\\crew\\shop' })
    expect(await takeSeatEnv(made.$)).toEqual({})
    expect(made.calls.filter(call => call.startsWith('set'))).toHaveLength(2)
  })

  test('a session without them (the manager, an inert one) gets nothing and writes nothing to its environment', async () => {
    const made = engine({ env: { HOME: '/Users/b' } })
    const got = await takeSeatEnv(made.$)

    expect(got).toEqual({})
    expect(Object.hasOwn(got, 'seat')).toBe(false)
    expect(made.calls).toEqual(['get CREW_SEAT', 'get CREW_OFFICE', 'get CREW_RUN', 'get CREW_CHANGE'])
  })

  test('the mark of a run (CREW_RUN) is answered and left in place: what the session starts carries it too', async () => {
    const made = engine({ env: { CREW_SEAT: 'orders', CREW_OFFICE: '/Users/b/crew/shop', CREW_RUN: '11111111-1111-4111-8111-111111111111' } })

    expect(await takeSeatEnv(made.$)).toEqual({ seat: 'orders', office: '/Users/b/crew/shop', run: '11111111-1111-4111-8111-111111111111' })
    expect([...made.env.keys()]).toEqual(['CREW_RUN'])
    // Read again by a later look (a `/clear` raises `session.start` again): it is still there.
    expect(await takeSeatEnv(made.$)).toEqual({ run: '11111111-1111-4111-8111-111111111111' })
    expect(await takeSeatEnv(engine({ env: { CREW_RUN: '' } }).$)).toEqual({})
  })

  test('the wish a run works on (CREW_CHANGE) is answered and cleared like the seat', async () => {
    const made = engine({ env: { CREW_SEAT: 'crew-dev', CREW_OFFICE: '/Users/b/crew/shop', CREW_CHANGE: 'W-3' } })

    expect(await takeSeatEnv(made.$)).toEqual({ seat: 'crew-dev', office: '/Users/b/crew/shop', change: 'W-3' })
    expect([...made.env.keys()]).toEqual([])
  })

  test('one of the two alone is answered and cleared; an empty value is cleared and not answered', async () => {
    const seat = engine({ env: { CREW_SEAT: 'orders' } })

    expect(await takeSeatEnv(seat.$)).toEqual({ seat: 'orders' })
    expect(seat.calls).toEqual(['get CREW_SEAT', 'get CREW_OFFICE', 'get CREW_RUN', 'get CREW_CHANGE', 'set CREW_SEAT=<unset>'])

    const empty = engine({ env: { CREW_SEAT: '', CREW_OFFICE: '/Users/b/crew/shop' } })

    expect(await takeSeatEnv(empty.$)).toEqual({ office: '/Users/b/crew/shop' })
    expect(empty.env.size).toBe(0)
  })

  test('a clear the engine holds or a hook refuses: the seat is still answered, and the debug log says what is left', async () => {
    const held = engine({ env: { CREW_SEAT: 'orders', CREW_OFFICE: '/Users/b/crew/shop' }, deny: 'managed by your organization' })

    expect(await takeSeatEnv(held.$)).toEqual({ seat: 'orders', office: '/Users/b/crew/shop' })
    expect(held.logs).toEqual(['debug: crew: could not clear CREW_SEAT: managed by your organization', 'debug: crew: could not clear CREW_OFFICE: managed by your organization'])

    const refused = engine({ env: { CREW_SEAT: 'orders', CREW_OFFICE: '/Users/b/crew/shop' }, setFails: true })

    expect(await takeSeatEnv(refused.$)).toEqual({ seat: 'orders', office: '/Users/b/crew/shop' })
    expect(refused.logs).toEqual(['debug: crew: could not clear CREW_SEAT: a hook refused it', 'debug: crew: could not clear CREW_OFFICE: a hook refused it'])
  })
})

describe('sysOf: exec (G8: a hook of the boss\u2019s is started through it)', () => {
  // A hand-made `$.process.run` and clock: the command `slow` is still running at its limit (the clock has moved by
  // the limit when the call rejects), `gone` cannot start (it rejects at once), anything else ends with 3.
  function runner(clockFails = false): { $: EngineInterface; runs: { argv: readonly string[]; init: unknown }[] } {
    const runs: { argv: readonly string[]; init: unknown }[] = []
    let now = 1000
    const $ = {
      env: { get: async () => undefined },
      clock: {
        now: async () => {
          if (clockFails) throw new Error('no clock')

          return now
        },
      },
      process: {
        run: async (argv: readonly string[], init?: { timeoutMs?: number }) => {
          runs.push({ argv, init })

          if (argv[0] === 'slow') {
            now += init?.timeoutMs ?? 30_000

            throw new Error('the command was still running')
          }

          if (argv[0] === 'gone') throw new Error('ENOENT')

          return { exitCode: 3, stdout: 'out', stderr: 'err', isStdoutTruncated: false, isStderrTruncated: false }
        },
      },
    } as unknown as EngineInterface

    return { $, runs }
  }

  test('the words are started as they are, with the working folder, the time limit and the text for standard input; no shell and no environment of its own', async () => {
    const made = runner()
    const sys = await sysOf(made.$)

    expect(await sys.exec(['node', 'C:\\my tools\\check.js', '--a=b c'], { cwd: '/repo', timeoutMs: 30_000, stdin: '{"tool_name":"Bash"}\n' })).toEqual({ code: 3, stdout: 'out', stderr: 'err' })
    expect(made.runs).toEqual([{ argv: ['node', 'C:\\my tools\\check.js', '--a=b c'], init: { cwd: '/repo', timeoutMs: 30_000, stdin: '{"tool_name":"Bash"}\n' } }])
  })

  test('a command that gave no exit code: `start` when the call is refused at once, `time` when its time limit has passed by then (told by the clock; the rejection itself says nothing that is declared)', async () => {
    const sys = await sysOf(runner().$)

    expect(await sys.exec(['gone'], { timeoutMs: 30_000 })).toEqual({ code: -1, stdout: '', stderr: 'ENOENT', failed: 'start' })
    expect(await sys.exec(['slow'], { timeoutMs: 30_000 })).toEqual({ code: -1, stdout: '', stderr: 'the command was still running', failed: 'time' })
    // With no limit named the engine's own 30 s count.
    expect(await sys.exec(['slow'])).toEqual({ code: -1, stdout: '', stderr: 'the command was still running', failed: 'time' })
    expect(await sys.exec(['gone'])).toEqual({ code: -1, stdout: '', stderr: 'ENOENT', failed: 'start' })
  })

  test('an answer of which the engine handed on only the first part says so (`cut`); a whole one does not, and what stderr lost is not marked', async () => {
    const answer = (out: boolean, err: boolean): EngineInterface =>
      ({
        env: { get: async () => undefined },
        clock: { now: async () => 1000 },
        process: { run: async () => ({ exitCode: 0, stdout: 'local\0credential.helper\n\0', stderr: '', isStdoutTruncated: out, isStderrTruncated: err }) },
      }) as unknown as EngineInterface

    expect(await (await sysOf(answer(true, false))).exec(['git', 'config', '--show-scope'])).toEqual({ code: 0, stdout: 'local\0credential.helper\n\0', stderr: '', cut: true })
    expect(await (await sysOf(answer(false, false))).exec(['git', 'config', '--show-scope'])).toEqual({ code: 0, stdout: 'local\0credential.helper\n\0', stderr: '' })
    expect(await (await sysOf(answer(false, true))).exec(['git', 'config', '--show-scope'])).toEqual({ code: 0, stdout: 'local\0credential.helper\n\0', stderr: '' })
  })

  test('exec never rejects, and with a clock that cannot be asked a command that gave no exit code counts as one that could not start', async () => {
    const sys = await sysOf(runner(true).$)

    expect(await sys.exec(['slow'], { timeoutMs: 1000 })).toEqual({ code: -1, stdout: '', stderr: 'the command was still running', failed: 'start' })
    expect(await sys.exec(['ok'])).toEqual({ code: 3, stdout: 'out', stderr: 'err' })
  })
})

describe('sysOf: variables for one command, and what the environment says of ssh', () => {
  test('`env` goes to the engine\u2019s call as it is, a variable that is set and empty too; a command without it gets none', async () => {
    const runs: { argv: readonly string[]; init: unknown }[] = []
    const $ = {
      env: { get: async () => undefined },
      clock: { now: async () => 1000 },
      process: {
        run: async (argv: readonly string[], init?: unknown) => {
          runs.push({ argv, init })

          return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
        },
      },
    } as unknown as EngineInterface
    const sys = await sysOf($)
    const env = { GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }

    await sys.exec(['git', '-C', 'C:\\my code\\shop', 'fetch'], { timeoutMs: 60_000, env })
    await sys.exec(['git', '--version'])

    expect(runs).toEqual([
      { argv: ['git', '-C', 'C:\\my code\\shop', 'fetch'], init: { timeoutMs: 60_000, env: { GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' } } },
      { argv: ['git', '--version'], init: {} },
    ])
    // The engine got a copy: what the caller does with its own object later changes nothing.
    env.GIT_ASKPASS = 'changed'
    expect((runs[0]?.init as { env: Record<string, string> }).env.GIT_ASKPASS).toBe('')
  })

  test('`sshEnv` reads GIT_SSH_COMMAND and GIT_SSH at each call; one that is unset or empty is left out, and one that cannot be read counts as unset', async () => {
    const both = engine({ env: { GIT_SSH_COMMAND: 'ssh -i ~/.ssh/work', GIT_SSH: 'C:\\Program Files\\PuTTY\\plink.exe' } })
    const sys = await sysOf(both.$)

    expect(await sys.sshEnv()).toEqual({ command: 'ssh -i ~/.ssh/work', program: 'C:\\Program Files\\PuTTY\\plink.exe' })

    both.env.set('GIT_SSH_COMMAND', '')
    both.env.delete('GIT_SSH')
    expect(await sys.sshEnv()).toEqual({})
    expect(both.calls.filter(call => call.includes('GIT_SSH'))).toEqual(['get GIT_SSH_COMMAND', 'get GIT_SSH', 'get GIT_SSH_COMMAND', 'get GIT_SSH'])

    const failing = await sysOf({ env: { get: async (name: string) => (name.startsWith('GIT_') ? Promise.reject(new Error('refused')) : undefined) } } as unknown as EngineInterface)

    expect(await failing.sshEnv()).toEqual({})
  })
})

describe('sysOf: real, sleep, home', () => {
  test('home is USERPROFILE, then HOME (PROTOCOL 8)', async () => {
    expect((await sysOf(engine({ env: { USERPROFILE: 'C:\\Users\\b', HOME: '/c/Users/b' } }).$)).home).toBe('C:\\Users\\b')
    expect((await sysOf(engine({ env: { HOME: '/Users/b' } }).$)).home).toBe('/Users/b')
    expect((await sysOf(engine({ env: { USERPROFILE: '', HOME: '/Users/b' } }).$)).home).toBe('/Users/b')
    expect((await sysOf(engine().$)).home).toBeUndefined()
  })

  test('real is $.fs.stat with resolve: the real path and the kind, links followed', async () => {
    const made = engine({
      stats: {
        '/code/orders': { kind: 'dir', size: 0, mtimeMs: 1, isLink: false, realPath: '/code/orders' },
        '/tmp/link': { kind: 'file', size: 2, mtimeMs: 1, isLink: true, realPath: '/private/tmp/target.txt' },
      },
    })
    const sys = await sysOf(made.$)

    expect(await sys.real('/code/orders')).toEqual({ path: '/code/orders', kind: 'dir' })
    expect(await sys.real('/tmp/link')).toEqual({ path: '/private/tmp/target.txt', kind: 'file' })
    expect(made.calls.filter(call => call.startsWith('stat'))).toEqual(['stat /code/orders resolve=true', 'stat /tmp/link resolve=true'])
  })

  test('real answers undefined when nothing is there, and a link that leads nowhere as it was spelled', async () => {
    const sys = await sysOf(engine({ stats: { '/code/dangling': { kind: 'other', size: 0, mtimeMs: 1, isLink: true } } }).$)

    expect(await sys.real('/code/missing')).toBeUndefined()
    expect(await sys.real('/code/dangling')).toEqual({ path: '/code/dangling', kind: 'other' })
  })

  test('remove answers false for what the engine refuses, rename rejects; an engine that has no such calls is one that refuses', async () => {
    const calls: string[] = []
    const sys = await sysOf({
      env: { get: async () => undefined },
      fs: {
        remove: async (path: string) => {
          calls.push(`remove ${path}`)

          if (path === '/full') throw new Error('ENOTEMPTY')
        },
        rename: async (from: string, to: string) => {
          calls.push(`rename ${from} ${to}`)

          if (from === '/gone') throw new Error('ENOENT')
        },
      },
    } as unknown as EngineInterface)

    expect(await sys.remove('/a')).toBe(true)
    expect(await sys.remove('/full')).toBe(false)
    await sys.rename('/a', '/b')
    await expect(sys.rename('/gone', '/b')).rejects.toThrow('ENOENT')
    expect(calls).toEqual(['remove /a', 'remove /full', 'rename /a /b', 'rename /gone /b'])

    const older = await sysOf({ env: { get: async () => undefined }, fs: {} } as unknown as EngineInterface)

    expect(await older.remove('/a')).toBe(false)
    await expect(older.rename('/a', '/b')).rejects.toThrow()
  })

  test('sleep is the engine\'s own timer; a wait below zero is no wait', async () => {
    const made = engine()
    const sys = await sysOf(made.$)

    await sys.sleep(50)
    await sys.sleep(0)
    await sys.sleep(-20)
    await sys.sleep(Number.NaN)

    expect(made.slept).toEqual([50, 0, 0, 0])
  })

  test('a wait the engine ends is passed on: the loop that waited ends with it', async () => {
    const sys = await sysOf(engine({ sleepFails: true }).$)

    await expect(sys.sleep(2000)).rejects.toThrow('the wait was cancelled')
  })
})

test('sysOf: Claude Code’s own folder and file, by CLAUDE_CONFIG_DIR, else by the home folder; neither known: undefined', async () => {
  const of = async (env: Record<string, string>) => (await sysOf(engine({ env }).$)).claude

  expect(await of({ HOME: '/Users/b' })).toEqual({ folder: '/Users/b/.claude', file: '/Users/b/.claude.json' })
  expect(await of({ USERPROFILE: 'C:\\Users\\b' })).toEqual({ folder: 'C:\\Users\\b\\.claude', file: 'C:\\Users\\b\\.claude.json' })
  expect(await of({ HOME: '/Users/b', CLAUDE_CONFIG_DIR: '/cfg' })).toEqual({ folder: '/cfg', file: '/cfg/.claude.json' })
  expect(await of({ HOME: '/Users/b', CLAUDE_CONFIG_DIR: '' })).toEqual({ folder: '/Users/b/.claude', file: '/Users/b/.claude.json' })
  expect(await of({})).toBeUndefined()
})

describe('a path as the engine hands it on when the tests run on Windows', () => {
  test('the computer’s own drive comes off, in either letter case; a path with none stays', () => {
    const at = withoutDrive()

    expect(at('/home/b/crew/shop/crew.json')).toBe('/home/b/crew/shop/crew.json')
    expect(at('D:\\home\\b\\crew\\shop\\crew.json')).toBe('/home/b/crew/shop/crew.json')
    expect(at('d:/home/b/a file.md')).toBe('/home/b/a file.md')
    expect(at('D:')).toBe('D:')
  })

  test('a path on another drive stays: a file written there does not pass for the one that was meant', () => {
    const at = withoutDrive()

    at('C:\\home\\b\\x')
    expect(at('E:\\home\\b\\x')).toBe('E:\\home\\b\\x')
    expect(at('C:\\home\\b\\y')).toBe('/home/b/y')
  })
})
