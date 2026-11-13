import { describe, expect, test } from 'claude-code/testing'

import { guardTool, toolPaths } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import { realOf, realPaths } from '../src/io/real'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// PROTOCOL 9: "For file tools the path is first resolved through links (the real path of its deepest existing
// ancestor)." The machine here is in memory: two repos, a home folder, and the links each test puts in.

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'

const FILES: Record<string, string> = {
  '/code/orders/go.mod': 'module orders\n',
  '/code/orders/src/main.go': 'package main\n',
  '/code/payments/go.mod': 'module payments\n',
  '/code/payments/internal/ledger.go': 'package internal\n',
  '/Users/b/notes/todo.md': '- ship\n',
  [`${OFFICE}/crew.json`]: '{}\n',
}

/** The machine of the tests; `home: null` is one whose environment names no home folder. */
function machine(home: string | null = HOME, files: Record<string, string> = FILES): FakeSys {
  return fakeSys(home === null ? { files } : { files, home })
}

/** `orders` in its own repo, with `payments` as the colleague. */
const ORDERS: GuardCtx = {
  role: 'member',
  seat: 'orders',
  cwd: '/code/orders',
  office: OFFICE,
  home: HOME,
  pluginRoot: '/Users/b/tools/crew',
  ownRoot: '/code/orders',
  roots: [{ name: 'payments', root: '/code/payments' }],
  readRepos: false,
  mailTurn: false,
  sessionNames: ['shop-orders', 'shop-payments'],
}

describe('realOf (PROTOCOL 9: the real path of the deepest existing ancestor)', () => {
  test('what is there and is no link is itself', async () => {
    const sys = machine()

    expect(await realOf(sys, '/code/orders/go.mod')).toBe('/code/orders/go.mod')
    expect(await realOf(sys, '/code/orders')).toBe('/code/orders')
    expect(await realOf(sys, '/code/orders/src/')).toBe('/code/orders/src')
  })

  test('a path through a link is the place the link leads to', async () => {
    const sys = machine()

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    expect(await realOf(sys, '/code/orders/vendor/pay')).toBe('/code/payments')
    expect(await realOf(sys, '/code/orders/vendor/pay/go.mod')).toBe('/code/payments/go.mod')
    expect(await realOf(sys, '/code/orders/vendor/pay/internal/ledger.go')).toBe('/code/payments/internal/ledger.go')
    // Beside the link nothing moves.
    expect(await realOf(sys, '/code/orders/vendor/other.go')).toBe('/code/orders/vendor/other.go')
  })

  test('a file that is not there yet keeps its tail below the deepest ancestor that is', async () => {
    const sys = machine()

    expect(await realOf(sys, '/code/orders/src/new.go')).toBe('/code/orders/src/new.go')
    expect(await realOf(sys, '/code/orders/docs/api/v2/orders.md')).toBe('/code/orders/docs/api/v2/orders.md')

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    // The write would make folders on the way: all of them land where the link leads.
    expect(await realOf(sys, '/code/orders/vendor/pay/internal/new/deep/x.go')).toBe('/code/payments/internal/new/deep/x.go')
    expect(await realOf(sys, '/code/orders/vendor/pay/NOTES.md')).toBe('/code/payments/NOTES.md')
  })

  test('links are followed wherever they sit in the path, one after another', async () => {
    const sys = machine()

    sys.links.set('/code/orders/a', '/code/orders/b')
    sys.links.set('/code/orders/b', '/code/payments/internal')
    sys.links.set('/code/payments/internal/up', '/code/orders/src')

    expect(await realOf(sys, '/code/orders/a/ledger.go')).toBe('/code/payments/internal/ledger.go')
    expect(await realOf(sys, '/code/orders/a/up/main.go')).toBe('/code/orders/src/main.go')
    expect(await realOf(sys, '/code/orders/a/up/gen/new.go')).toBe('/code/orders/src/gen/new.go')
  })

  test('a Windows path keeps the separator of the place it lands in', async () => {
    const sys = machine('C:\\Users\\b', { 'C:\\code\\orders\\go.mod': 'module orders\n', 'D:\\shared\\vendor\\lib.go': 'package vendor\n' })

    sys.links.set('C:\\code\\orders\\vendor', 'D:\\shared\\vendor')

    expect(await realOf(sys, 'C:\\code\\orders\\src\\new.go')).toBe('C:\\code\\orders\\src\\new.go')
    expect(await realOf(sys, 'C:\\code\\orders\\vendor\\lib.go')).toBe('D:\\shared\\vendor\\lib.go')
    expect(await realOf(sys, 'C:\\code\\orders\\vendor\\x\\y.go')).toBe('D:\\shared\\vendor\\x\\y.go')
    // Typed with forward slashes, the tail is written as its real ancestor is.
    expect(await realOf(sys, 'C:/code/orders/vendor/x/y.go')).toBe('D:\\shared\\vendor\\x\\y.go')
  })

  test('PROTOCOL 9 Path comparison: a home spelling is read under the home folder', async () => {
    const sys = machine()

    expect(await realOf(sys, '~')).toBe('/Users/b')
    for (const spelled of ['~/notes/todo.md', '$HOME/notes/todo.md', '${HOME}/notes/todo.md', '$env:HOME/notes/todo.md', '%HOME%/notes/todo.md', '$home/notes/todo.md']) {
      expect(await realOf(sys, spelled), spelled).toBe('/Users/b/notes/todo.md')
    }

    // Not there yet: under the home folder all the same.
    expect(await realOf(sys, '~/drafts/new.md')).toBe('/Users/b/drafts/new.md')
    // `..` after the home word climbs out of it, as the OS reads it.
    expect(await realOf(sys, '~/../shared/x.md')).toBe('/Users/shared/x.md')
  })

  test('the Windows spellings of home', async () => {
    const sys = machine('C:\\Users\\b', { 'C:\\Users\\b\\notes\\todo.md': '- ship\n' })

    for (const spelled of ['%USERPROFILE%\\notes\\todo.md', '$env:USERPROFILE\\notes\\todo.md', '~\\notes\\todo.md', '%userprofile%/notes/todo.md']) {
      expect(await realOf(sys, spelled), spelled).toBe('C:\\Users\\b\\notes\\todo.md')
    }

    expect(await realOf(sys, '%USERPROFILE%')).toBe('C:\\Users\\b')
  })

  test('a home spelling is resolved through links like any other path', async () => {
    const sys = machine()

    sys.files.set('/Volumes/disk/notes/2026.md', 'x\n')
    sys.links.set('/Users/b/archive', '/Volumes/disk/notes')
    sys.links.set('/Users/b/shortcut', '/code/payments')

    expect(await realOf(sys, '~/archive/2026.md')).toBe('/Volumes/disk/notes/2026.md')
    expect(await realOf(sys, '$HOME/shortcut/internal/new.go')).toBe('/code/payments/internal/new.go')
  })

  test('undefined when the home folder is needed and not known', async () => {
    const sys = machine(null)

    for (const spelled of ['~', '~/notes/todo.md', '$HOME/notes/todo.md', '${HOME}', '%USERPROFILE%\\notes', '$env:USERPROFILE\\notes']) expect(await realOf(sys, spelled), spelled).toBeUndefined()

    // A path that needs no home is resolved without one.
    expect(await realOf(sys, '/code/orders/go.mod')).toBe('/code/orders/go.mod')
  })

  test('a name that only starts like a home spelling is not one, and a relative name has no place', async () => {
    const sys = machine()

    // `~b` is another user's home in a shell; nothing here knows where that is.
    expect(await realOf(sys, '~b/notes/todo.md')).toBeUndefined()
    expect(await realOf(sys, '$HOMEDIR/notes/todo.md')).toBeUndefined()
    expect(await realOf(sys, 'src/main.go')).toBeUndefined()
    expect(await realOf(sys, 'go.mod')).toBeUndefined()
  })

  test('undefined when nothing on the way is there', async () => {
    const empty = fakeSys()

    expect(await realOf(empty, '/code/orders/go.mod')).toBeUndefined()
    expect(await realOf(empty, '/')).toBeUndefined()
    expect(await realOf(empty, 'C:\\code\\orders\\go.mod')).toBeUndefined()
    expect(await realOf(empty, '\\\\server\\share\\orders\\go.mod')).toBeUndefined()
  })

  test('a link that leads nowhere: where a write to it would land is not known', async () => {
    const sys = machine()

    // The link is in the member's own repo; the file it names is not there yet and would be a colleague's.
    sys.links.set('/code/orders/out.md', '/code/payments/NOTES.md')
    // The machine answers the link as it was spelled.
    expect(await sys.real('/code/orders/out.md')).toEqual({ path: '/code/orders/out.md', kind: 'other' })

    expect(await realOf(sys, '/code/orders/out.md')).toBeUndefined()

    // What a write through it does, on this machine as on a disk: the file appears where the link points.
    await sys.write('/code/orders/out.md', 'x\n')
    expect(sys.files.has('/code/payments/NOTES.md')).toBe(true)
    expect(await realOf(sys, '/code/orders/out.md')).toBe('/code/payments/NOTES.md')
  })

  test('nothing is known below a link that leads nowhere, nor of a loop of links', async () => {
    const sys = machine()

    sys.links.set('/code/orders/gone', '/mnt/unplugged')
    sys.links.set('/code/orders/ping', '/code/orders/pong')
    sys.links.set('/code/orders/pong', '/code/orders/ping')

    expect(await realOf(sys, '/code/orders/gone')).toBeUndefined()
    expect(await realOf(sys, '/code/orders/gone/x.txt')).toBeUndefined()
    expect(await realOf(sys, '/code/orders/gone/a/b/c.txt')).toBeUndefined()
    expect(await realOf(sys, '/code/orders/ping')).toBeUndefined()
    expect(await realOf(sys, '/code/orders/ping/x.txt')).toBeUndefined()
  })

  test('the walk up is bounded: a path with hundreds of folders that are not there is not known', async () => {
    const sys = machine()
    const deep = (folders: number): string => `/code/orders/${Array.from({ length: folders }, (_, at) => `d${at}`).join('/')}/x.go`

    expect(await realOf(sys, deep(30))).toBe(deep(30))
    expect(await realOf(sys, deep(300))).toBeUndefined()
  })

  test('a machine whose lookups fail is the caller’s to handle: the rejection is passed on', async () => {
    const broken: FakeSys = { ...machine(), real: async () => Promise.reject(new Error('EIO')) }

    await expect(realOf(broken, '/code/orders/go.mod')).rejects.toThrow('EIO')
  })
})

describe('realPaths (PROTOCOL 9: every path a tool call names, as the guard reads them)', () => {
  /** The paths `toolPaths` gives for the same call: what the map has to be keyed by. */
  const named = (tool: string, input: Record<string, unknown>, cwd: string): string[] => toolPaths(tool, input, cwd).map(one => one.path)

  test('a file tool: the key is the path as toolPaths gives it, the value where it really is', async () => {
    const sys = machine()

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    // Typed relative to the session's folder: the key is the path placed under it.
    const input = { file_path: 'vendor/pay/go.mod' }

    expect(await realPaths(sys, 'Read', input, '/code/orders')).toStrictEqual({ real: { '/code/orders/vendor/pay/go.mod': '/code/payments/go.mod' } })
    expect(Object.keys((await realPaths(sys, 'Read', input, '/code/orders')).real)).toEqual(named('Read', input, '/code/orders'))

    expect(await realPaths(sys, 'Write', { file_path: '/code/orders/vendor/pay/internal/new.go', content: 'x' }, '/code/orders')).toStrictEqual({
      real: { '/code/orders/vendor/pay/internal/new.go': '/code/payments/internal/new.go' },
    })
    expect(await realPaths(sys, 'Edit', { file_path: '/code/orders/src/main.go', old_string: 'a', new_string: 'b' }, '/code/orders')).toStrictEqual({ real: { '/code/orders/src/main.go': '/code/orders/src/main.go' } })
    expect(await realPaths(sys, 'NotebookEdit', { notebook_path: 'vendor/pay/a.ipynb', new_source: '' }, '/code/orders')).toStrictEqual({ real: { '/code/orders/vendor/pay/a.ipynb': '/code/payments/a.ipynb' } })
  })

  test('a home spelling stays the key as it was written; the value is under the home folder', async () => {
    const sys = machine()
    const input = { file_path: '~/notes/todo.md' }

    expect(named('Read', input, '/code/orders')).toEqual(['~/notes/todo.md'])
    expect(await realPaths(sys, 'Read', input, '/code/orders')).toStrictEqual({ real: { '~/notes/todo.md': '/Users/b/notes/todo.md' } })
  })

  test('Glob and Grep: the search root is what is resolved', async () => {
    const sys = machine()

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    expect(await realPaths(sys, 'Glob', { pattern: 'vendor/pay/**/*.go' }, '/code/orders')).toStrictEqual({ real: { '/code/orders/vendor/pay': '/code/payments' } })
    expect(await realPaths(sys, 'Grep', { pattern: 'func main', path: 'vendor/pay/internal' }, '/code/orders')).toStrictEqual({ real: { '/code/orders/vendor/pay/internal': '/code/payments/internal' } })
    // No path given: the session's own folder.
    expect(await realPaths(sys, 'Grep', { pattern: 'TODO' }, '/code/orders/src')).toStrictEqual({ real: { '/code/orders/src': '/code/orders/src' } })
  })

  test('any other tool: every argument that has the shape of a path', async () => {
    const sys = machine()

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    const input = { from: '/code/orders/go.mod', to: './vendor/pay/copy.mod', note: 'copies the module file', options: { backup: '~/notes/backup.mod' } }
    const got = await realPaths(sys, 'mcp__files__copy', input, '/code/orders')

    expect(got).toStrictEqual({
      real: {
        '/code/orders/go.mod': '/code/orders/go.mod',
        '/code/orders/vendor/pay/copy.mod': '/code/payments/copy.mod',
        '~/notes/backup.mod': '/Users/b/notes/backup.mod',
      },
    })
    expect(Object.keys(got.real)).toEqual(named('mcp__files__copy', input, '/code/orders'))
  })

  test('a call that names no path has nothing to resolve; a command line is not a path', async () => {
    const sys = machine()

    expect(await realPaths(sys, 'Read', {}, '/code/orders')).toStrictEqual({ real: {} })
    expect(await realPaths(sys, 'Bash', { command: 'cat /code/payments/go.mod', description: 'Print the module file' }, '/code/orders')).toStrictEqual({ real: {} })
    expect(await realPaths(sys, 'mcp__crew__send', { kind: 'tell', to: 'payments', text: 'done' }, '/code/orders')).toStrictEqual({ real: {} })
  })

  test('unresolved is the first path whose real place cannot be found; the others are resolved all the same', async () => {
    const sys = machine()

    sys.links.set('/code/orders/out.md', '/code/payments/NOTES.md')

    const got = await realPaths(sys, 'mcp__files__merge', { first: '/code/orders/go.mod', second: '/code/orders/out.md', third: '~b/notes.md', fourth: '/code/orders/src/main.go' }, '/code/orders')

    expect(got).toStrictEqual({ real: { '/code/orders/go.mod': '/code/orders/go.mod', '/code/orders/src/main.go': '/code/orders/src/main.go' }, unresolved: '/code/orders/out.md' })

    // One path, and it is not known.
    expect(await realPaths(sys, 'Write', { file_path: '/code/orders/out.md', content: 'x' }, '/code/orders')).toStrictEqual({ real: {}, unresolved: '/code/orders/out.md' })
  })

  test('no home folder known: a home spelling is unresolved, under the name it was written with', async () => {
    const sys = machine(null)

    expect(await realPaths(sys, 'Read', { file_path: '~/.claude/settings.json' }, '/code/orders')).toStrictEqual({ real: {}, unresolved: '~/.claude/settings.json' })
  })

  test('nothing handed in is changed', async () => {
    const sys = machine()
    const input = Object.freeze({ file_path: 'src/main.go' })

    await realPaths(sys, 'Read', input, '/code/orders')

    expect(input).toEqual({ file_path: 'src/main.go' })
  })

  test('the map is what guardTool takes: a path that is the member’s own as written is judged where it really leads', async () => {
    const sys = machine()

    sys.links.set('/code/orders/vendor/pay', '/code/payments')
    sys.links.set('/Users/b/shortcut', '/code/payments')

    const through = { file_path: 'vendor/pay/go.mod' }
    const viaHome = { file_path: '~/shortcut/internal/ledger.go' }

    // As written both are fine: one lies in the member's own repo, the other in the boss's home.
    expect(guardTool(ORDERS, 'Read', through)).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', viaHome)).toBeUndefined()

    expect(guardTool(ORDERS, 'Read', through, (await realPaths(sys, 'Read', through, ORDERS.cwd)).real)).toBe('/code/payments/go.mod belongs to payments. Ask payments with the crew send tool (kind=ask).')
    expect(guardTool(ORDERS, 'Read', viaHome, (await realPaths(sys, 'Read', viaHome, ORDERS.cwd)).real)).toBe(
      '/code/payments/internal/ledger.go belongs to payments. Ask payments with the crew send tool (kind=ask).',
    )

    // No link on the way: the real form says nothing new.
    const own = { file_path: 'src/main.go' }

    expect(guardTool(ORDERS, 'Read', own, (await realPaths(sys, 'Read', own, ORDERS.cwd)).real)).toBeUndefined()
  })
})
