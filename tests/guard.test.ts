import { describe, expect, test } from 'claude-code/testing'

import { cmp, commandPaths, guardCommand as commandDeny, guardPath, guardTool as toolDeny, toolPaths } from '../src/core/guard'
import { startRights } from '../src/core/permissions'
import type { GuardCtx } from '../src/core/guard'
import { EVERYTHING, lackIn, mayNot, NOT_GIVEN, withRights } from './helpers/rights'

/** The two answers of the guard, with the refusal for any permission of the catalog in one word (`PUSH_DENY`). */
const guardCommand = (...call: Parameters<typeof commandDeny>): string | undefined => lackIn(commandDeny(...call))
const guardTool = (...call: Parameters<typeof toolDeny>): string | undefined => lackIn(toolDeny(...call))

const OFFICE = '/Users/b/crew/shop'
const DESK = '/Users/b/crew/shop/desks/backlog'
const PLUGIN_ROOT = '/Users/b/tools/crew'

const ROOTS = [
  { name: 'orders', root: '/code/orders' },
  { name: 'payments', root: '/code/payments' },
  { name: 'orders-v2', root: '/code/orders-v2' },
  { name: 'backlog', root: DESK },
  { name: 'qa', root: '/Users/b/crew/shop/desks/qa' },
]

const SESSIONS = ['shop-manager', 'shop-orders', 'shop-payments', 'shop-orders-v2', 'shop-backlog', 'shop-qa']

function member(seat: string, over: Partial<GuardCtx> = {}): GuardCtx {
  const root = ROOTS.find(r => r.name === seat)?.root ?? '/nowhere'

  return { role: 'member', seat, cwd: root, office: OFFICE, pluginRoot: PLUGIN_ROOT, ownRoot: root, roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: SESSIONS, ...over }
}

function manager(over: Partial<GuardCtx> = {}): GuardCtx {
  return { role: 'manager', seat: 'manager', cwd: '/Users/b', office: OFFICE, pluginRoot: PLUGIN_ROOT, roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: SESSIONS, ...over }
}

const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const WIN_PLUGIN = 'C:\\Users\\b\\tools\\crew'

const WIN_ROOTS = [
  { name: 'orders', root: 'C:\\code\\orders' },
  { name: 'payments', root: 'C:\\code\\payments' },
  { name: 'orders-v2', root: 'C:\\code\\orders-v2' },
  { name: 'backlog', root: 'C:\\Users\\b\\crew\\shop\\desks\\backlog' },
]

function winMember(seat: string, over: Partial<GuardCtx> = {}): GuardCtx {
  const root = WIN_ROOTS.find(r => r.name === seat)?.root ?? 'C:\\nowhere'

  return { role: 'member', seat, cwd: root, office: WIN_OFFICE, pluginRoot: WIN_PLUGIN, ownRoot: root, roots: WIN_ROOTS, readRepos: false, mailTurn: false, sessionNames: SESSIONS, ...over }
}

const ORDERS = member('orders')
const BACKLOG = member('backlog')
const WIN = winMember('orders')
/** A manager turn that team mail started (PROTOCOL 6). */
const MAIL = manager({ mailTurn: true })

const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const SETTINGS_DENY = "Ask the boss to change this repo's Claude settings."
const GLOB_DENY = 'The crew guard cannot read ( ) inside a path. Spell the path out, or quote the text.'
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'
/** Whatever of the remote side it was that the member may not do: which permission each line needs is held in tests/guard-rights.test.ts. */
const PUSH_DENY = NOT_GIVEN
/** What the refusal of a script's text says too (python, node …): the model may only be writing that text to a file. */
const TEXT_HINT = ' If that only stands in text you write to a file: use Edit or Write.'
const KILL_DENY = "That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on."

function belongs(path: string, owner: string): string {
  return `${path} belongs to ${owner}. Ask ${owner} with the crew send tool (kind=ask).`
}

function stay(path: string, owner: string): string {
  return `Stay inside your own repo: ${path} reaches into ${owner}'s.`
}

function owns(owner: string, path: string): string {
  return `${owner} owns ${path}. Ask or order ${owner} instead.`
}

/** One path as a file tool reads it. */
function at(ctx: GuardCtx, path: string): string | undefined {
  return guardPath(ctx, path, { write: false, search: false })
}

/** One path as a file tool changes it. */
function write(ctx: GuardCtx, path: string): string | undefined {
  return guardPath(ctx, path, { write: true, search: false })
}

/** One path as the folder a search starts in. */
function search(ctx: GuardCtx, path: string): string | undefined {
  return guardPath(ctx, path, { write: false, search: true })
}

/** Every command that is not let through, with what it got. */
function refused(ctx: GuardCtx, commands: string[]): string[] {
  return commands.flatMap(command => {
    const deny = guardCommand(ctx, command)

    return deny === undefined ? [] : [`${command} → ${deny}`]
  })
}

/** Every command that does not get exactly `reason`. */
function notRefused(ctx: GuardCtx, reason: string, commands: string[]): string[] {
  return commands.flatMap(command => {
    const deny = guardCommand(ctx, command)

    return deny === reason ? [] : [`${command} → ${deny ?? 'let through'}`]
  })
}

/** Every command that is let through. */
function letThrough(ctx: GuardCtx, commands: string[]): string[] {
  return commands.filter(command => guardCommand(ctx, command) === undefined)
}

/** A member that was given everything there is. */
const OPEN = EVERYTHING
/** ORDERS and WIN, given everything: so the places are what a call of any tool is judged by. */
const HELD = member('orders', { rights: OPEN })
const WIN_HELD = winMember('orders', { rights: OPEN })

describe('cmp (PROTOCOL 9 Path comparison)', () => {
  test('`~`, `$HOME`, `${HOME}`, `%USERPROFILE%`, `$env:USERPROFILE` expand to home', () => {
    for (const spelled of ['~/Crew/shop', '$HOME/Crew/shop', '${HOME}/Crew/shop', '%USERPROFILE%\\Crew\\shop', '$env:USERPROFILE\\Crew\\shop', '$Env:UserProfile/Crew/shop', '~\\Crew\\shop\\']) {
      expect(cmp(spelled, '/Users/B')).toBe('/users/b/crew/shop')
    }

    expect(cmp('~', '/Users/b')).toBe('/users/b')
    expect(cmp('$HOME', '/Users/b/')).toBe('/users/b')
    expect(cmp('~/x', 'C:\\Users\\b')).toBe('c:/users/b/x')
    expect(cmp('~/../x', '/Users/b')).toBe('/users/x')
  })

  test('a home spelling stays when home is not known, and only a whole first segment is one', () => {
    expect(cmp('~/Crew')).toBe('~/crew')
    expect(cmp('$HOME/x', '')).toBe('$home/x')
    expect(cmp('~other/x', '/Users/b')).toBe('~other/x')
    expect(cmp('$HOMER/x', '/Users/b')).toBe('$homer/x')
    expect(cmp('/srv/~/x', '/Users/b')).toBe('/srv/~/x')
  })

  test('`/c/x` and `/mnt/c/x` read as `c:/x`', () => {
    for (const spelled of ['/c/Code/x', '/mnt/c/Code/x', 'C:\\Code\\x', 'c:/code/x/', '/C/code//x', '/mnt/C/code/./x']) expect(cmp(spelled)).toBe('c:/code/x')

    expect(cmp('/c')).toBe('c:')
    expect(cmp('/mnt/c/')).toBe('c:')
    expect(cmp('C:\\')).toBe('c:')
    expect(cmp('/d/x')).toBe('d:/x')
    expect(cmp('/mnt')).toBe('/mnt')
    expect(cmp('/mnt/cd/x')).toBe('/mnt/cd/x')
    expect(cmp('/code/c/x')).toBe('/code/c/x')
    expect(cmp('/code/x')).toBe('/code/x')
  })

  test('`.` and `..` collapse, `\\` becomes `/`, no trailing slash, always lower-cased', () => {
    expect(cmp('/Code//Orders/./src/../')).toBe('/code/orders')
    expect(cmp('/code\\Payments\\x')).toBe('/code/payments/x')
    expect(cmp('C:\\Code\\Orders\\..\\PAYMENTS\\')).toBe('c:/code/payments')
    expect(cmp('/Users/B/Crew')).toBe('/users/b/crew')
    expect(cmp('/')).toBe('/')
    expect(cmp('/..')).toBe('/')
    expect(cmp('\\\\Server\\Share\\X')).toBe('//server/share/x')
    expect(cmp('Src/../A.go')).toBe('a.go')
  })
})

describe('toolPaths', () => {
  const CWD = '/code/orders'
  const WIN_CWD = 'C:\\code\\orders'

  test('the path argument of each file tool, and whether the call changes the file', () => {
    expect(toolPaths('Read', { file_path: '/a/b.ts' }, CWD)).toEqual([{ path: '/a/b.ts', write: false, search: false }])
    expect(toolPaths('Edit', { file_path: '/a/b.ts', old_string: '/x/y', new_string: '/z' }, CWD)).toEqual([{ path: '/a/b.ts', write: true, search: false }])
    expect(toolPaths('Write', { file_path: 'C:\\a\\b.ts', content: '../payments' }, CWD)).toEqual([{ path: 'C:\\a\\b.ts', write: true, search: false }])
    expect(toolPaths('NotebookEdit', { notebook_path: '/a/n.ipynb', file_path: '/other', new_source: '/code/payments' }, CWD)).toEqual([{ path: '/a/n.ipynb', write: true, search: false }])
  })

  test('a relative path comes back under cwd, collapsed', () => {
    const one = (path: string, cwd = CWD): string | undefined => toolPaths('Read', { file_path: path }, cwd)[0]?.path

    expect(one('src/a.go')).toBe('/code/orders/src/a.go')
    expect(one('../payments/x.go')).toBe('/code/payments/x.go')
    expect(one('src/./a/../b.go')).toBe('/code/orders/src/b.go')
    expect(one('/code/orders/../payments/x')).toBe('/code/payments/x')
    expect(one('  /a/b  ')).toBe('/a/b')
    expect(one('..\\payments\\x', WIN_CWD)).toBe('C:\\code\\payments\\x')
    expect(one('\\code\\payments\\x', WIN_CWD)).toBe('C:\\code\\payments\\x')
    // Under a drive `/x` is left for guardPath, which reads it as `C:\x` and as Git Bash's drive `x:`.
    expect(one('/c/code/x', WIN_CWD)).toBe('/c/code/x')
  })

  test('a home spelling comes back as written', () => {
    const one = (path: string): string | undefined => toolPaths('Read', { file_path: path }, CWD)[0]?.path

    expect(one('~/crew/shop/crew.json')).toBe('~/crew/shop/crew.json')
    expect(one('~')).toBe('~')
    expect(one('$HOME/x/../y')).toBe('$HOME/y')
    expect(one('~\\crew\\..\\x')).toBe('~/x')
    expect(one('~/../x')).toBe('~/../x')
    expect(one('~other/x')).toBe('~other/x')
  })

  test('PROTOCOL 9: for Glob and Grep the path is the search root: `path`, else cwd, joined with the pattern\u2019s leading literal folders', () => {
    const root = (tool: string, input: Record<string, unknown>, cwd = CWD): string[] => toolPaths(tool, input, cwd).map(p => `${p.path}${p.write ? ' write' : ''}${p.search ? '' : ' no search'}`)

    expect(root('Grep', { pattern: 'x' })).toEqual([CWD])
    expect(root('Grep', { pattern: '/code/payments', path: 'src' })).toEqual(['/code/orders/src'])
    expect(root('Grep', { pattern: '../payments', path: '..', glob: '../payments/**' })).toEqual(['/code'])
    expect(root('Grep', { pattern: 'x', path: '~/crew' })).toEqual(['~/crew'])
    expect(root('Glob', { pattern: '**/*.ts' })).toEqual([CWD])
    expect(root('Glob', { pattern: '*' })).toEqual([CWD])
    expect(root('Glob', { pattern: 'src/**/*.ts' })).toEqual(['/code/orders/src'])
    expect(root('Glob', { pattern: 'src/api/*.ts', path: '/a' })).toEqual(['/a/src/api'])
    expect(root('Glob', { pattern: '../payments/**/*.go' })).toEqual(['/code/payments'])
    expect(root('Glob', { pattern: '../../payments/*.go', path: 'src' })).toEqual(['/code/payments'])
    expect(root('Glob', { pattern: '/code/payments/**' })).toEqual(['/code/payments'])
    expect(root('Glob', { pattern: '/code/payments/**', path: '/tmp' })).toEqual(['/code/payments'])
    expect(root('Glob', { pattern: '/code/pay*/x' })).toEqual(['/code'])
    expect(root('Glob', { pattern: '/code/[p]ayments/x' })).toEqual(['/code'])
    expect(root('Glob', { pattern: '*', path: '/' })).toEqual(['/'])
    expect(root('Glob', { pattern: '**/*.md', path: '~/crew/shop' })).toEqual(['~/crew/shop'])
    expect(root('Glob', { pattern: '~/crew/*/crew.json' })).toEqual(['~/crew'])
    expect(root('Glob', { pattern: '**\\*.go', path: 'C:\\' }, WIN_CWD)).toEqual(['C:\\'])
    expect(root('Glob', { pattern: '..\\payments\\*' }, WIN_CWD)).toEqual(['C:\\code\\payments'])
    // No wildcard at all: the one file it names.
    expect(root('Glob', { pattern: '../payments/src/a.go' })).toEqual(['/code/payments/src/a.go'])
    // A climb behind a wildcard is counted against the folders before it.
    expect(root('Glob', { pattern: 'src/*/../../../payments/*' })).toEqual(['/code/payments'])
    // Every alternative of a brace group is a root of its own.
    expect(root('Glob', { pattern: '{orders,payments}/**', path: '/code' })).toEqual(['/code/orders', '/code/payments'])
    expect(root('Glob', { pattern: '{src,../payments}/*.go' })).toEqual(['/code/orders/src', '/code/payments'])
    // Without a pattern, or with one that is not text, the root alone.
    expect(root('Glob', {})).toEqual([CWD])
    expect(root('Glob', { pattern: 42, path: 'src' })).toEqual(['/code/orders/src'])
    expect(root('Grep', { pattern: 'x', path: '' })).toEqual([CWD])
  })

  test('PROTOCOL 9: for any other tool, every string argument that is path-shaped', () => {
    const paths = (input: Record<string, unknown>, cwd = CWD): string[] => toolPaths('mcp__fs__any', input, cwd).map(p => p.path)

    expect(toolPaths('mcp__fs__read', { path: '/a/b' }, CWD)).toEqual([{ path: '/a/b', write: true, search: true }])
    expect(paths({ a: './x', b: '../x', c: '..', d: '.', e: '~/x', f: '~', g: '$HOME/x', h: 'C:\\a\\b', i: '\\\\server\\share\\x' })).toEqual(['/code/orders/x', '/code/x', '/code', '/code/orders', '~/x', '~', '$HOME/x', 'C:\\a\\b', '\\\\server\\share\\x'])
    // However deep it lies.
    expect(paths({ options: { roots: [{ dir: '/a' }, { dir: '../b' }] }, files: ['/c', 'plain'] })).toEqual(['/a', '/code/b', '/c'])
    expect(paths({ a: { b: { c: { d: { e: { f: '/deep' } } } } } })).toEqual(['/deep'])
    // One word that climbs, one that names Claude's settings folder, a file URL.
    expect(paths({ a: 'src/../../payments/x', b: '.claude/settings.json', c: 'pkg/.claude/x', d: 'file:///a/b', e: 'file://localhost/a/c', f: 'file:///C:/a/b', g: 'file:///code/pay%6Dents/y', h: 'FILE:///a/%zz' })).toEqual(['/code/payments/x', '/code/orders/.claude/settings.json', '/code/orders/pkg/.claude/x', '/a/b', '/a/c', 'C:/a/b', '/code/payments/y', '/a/%zz'])
    expect(paths({ a: '\\x' }, WIN_CWD)).toEqual(['C:\\x'])
    // JSON held in a string is read for the strings in it.
    expect(paths({ args: '{"path":"/a/b","more":["../c","plain"]}' })).toEqual(['/a/b', '/code/c'])
    expect(paths({ args: '{"a":"{\\"b\\":\\"/deep\\"}"}' })).toEqual(['/deep'])
    expect(paths({ args: '{not json /a/b', list: '[1, 2' })).toEqual([])
    // The same path twice is listed once.
    expect(paths({ a: '/a/b', b: ['/a/b', '/a/./b'] })).toEqual(['/a/b'])
    // A tool named like a property of every object is a tool like any other.
    expect(toolPaths('constructor', { file_path: '/a' }, CWD)).toEqual([{ path: '/a', write: true, search: true }])
    expect(toolPaths('toString', { path: '/a' }, CWD)).toEqual([{ path: '/a', write: true, search: true }])
  })

  test('what is not path-shaped is not listed', () => {
    expect(toolPaths('mcp__fs__any', { a: 'src/a.ts', b: 'plain', c: 'see ../payments for the client', d: 'https://example.com/a/b', e: '', f: '  ', g: '...', h: '.env', i: 'a/..b/c', j: 42, k: true, l: null, m: undefined, n: [1, 2], o: 'my .claude folder', p: '\\x' }, CWD)).toEqual([])
  })

  test('a `command` argument is not a path: it is a command line', () => {
    expect(toolPaths('Bash', { command: 'cat /a', description: 'read a' }, CWD)).toEqual([])
    expect(toolPaths('Monitor', { command: '/usr/bin/tail -f x' }, CWD)).toEqual([])
    expect(toolPaths('Bash', { command: 'cat /a', file_path: '/b' }, CWD)).toEqual([{ path: '/b', write: true, search: true }])
    // Only as text; a list of words named `command` is arguments like any other.
    expect(toolPaths('mcp__run__exec', { command: ['cat', '/a/b'] }, CWD)).toEqual([{ path: '/a/b', write: true, search: true }])
    expect(toolPaths('mcp__run__exec', { options: { command: '/a/b' } }, CWD)).toEqual([{ path: '/a/b', write: true, search: true }])
  })

  test('a file tool is read by its own path argument only', () => {
    expect(toolPaths('Read', {}, CWD)).toEqual([])
    expect(toolPaths('Read', { file_path: '' }, CWD)).toEqual([])
    expect(toolPaths('Read', { file_path: '  ' }, CWD)).toEqual([])
    expect(toolPaths('Read', { file_path: 42 }, CWD)).toEqual([])
    expect(toolPaths('Read', { file_path: ['/a'] }, CWD)).toEqual([])
    expect(toolPaths('Read', { path: '/a' }, CWD)).toEqual([])
    expect(toolPaths('Edit', { old_string: '/code/payments/x', new_string: '../payments' }, CWD)).toEqual([])
    expect(toolPaths('Write', { file_path: 'notes.md', content: '/code/payments' }, CWD)).toEqual([{ path: '/code/orders/notes.md', write: true, search: false }])
  })
})

describe('guardPath for a member', () => {
  test('its own root is its own', () => {
    expect(at(ORDERS, '/code/orders')).toBeUndefined()
    expect(at(ORDERS, '/code/orders/')).toBeUndefined()
    expect(at(ORDERS, '/code/orders/src/a.go')).toBeUndefined()
    expect(at(ORDERS, 'src/a.go')).toBeUndefined()
    expect(at(ORDERS, './src/../a.go')).toBeUndefined()
    expect(at(ORDERS, '.')).toBeUndefined()
    expect(at(ORDERS, '')).toBeUndefined()
  })

  test('a folder of its own that is named like a colleague is its own', () => {
    expect(at(ORDERS, 'payments/client.go')).toBeUndefined()
    expect(at(ORDERS, '/code/orders/vendor/payments/x')).toBeUndefined()
    expect(at(ORDERS, '/code/orders/crew/shop/x')).toBeUndefined()
  })

  test('what belongs to nobody is not Crew\u2019s business', () => {
    expect(at(ORDERS, '/tmp/x')).toBeUndefined()
    expect(at(ORDERS, '/code')).toBeUndefined()
    expect(at(ORDERS, '..')).toBeUndefined()
    expect(at(ORDERS, '../shared/lib.go')).toBeUndefined()
    expect(at(ORDERS, '/Users/b/crew')).toBeUndefined()
    expect(at(ORDERS, '/Users/b/crew/other/x')).toBeUndefined()
  })

  test('another member\u2019s root, with the owner to ask', () => {
    expect(at(ORDERS, '/code/payments/src/x.go')).toBe(belongs('/code/payments/src/x.go', 'payments'))
    expect(at(ORDERS, '/code/payments')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/payments/')).toBe(belongs('/code/payments', 'payments'))
    expect(at(member('payments'), '/code/orders/go.mod')).toBe(belongs('/code/orders/go.mod', 'orders'))
  })

  test('relative paths that climb out', () => {
    expect(at(ORDERS, '../payments/x.go')).toBe(belongs('/code/payments/x.go', 'payments'))
    expect(at(ORDERS, '../payments')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, 'src/../../payments/x.go')).toBe(belongs('/code/payments/x.go', 'payments'))
    expect(at(ORDERS, './../orders/../payments/./x.go')).toBe(belongs('/code/payments/x.go', 'payments'))
    expect(at(member('orders', { cwd: '/code/orders/src/deep' }), '../../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(member('orders', { cwd: '/code/orders/src/deep' }), '../../x')).toBeUndefined()
  })

  test('a path that climbs is also read from deeper down, where an earlier cd may have left the shell', () => {
    expect(at(ORDERS, '../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '../../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '..\\..\\payments\\x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cat ../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(WIN, '..\\..\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(ORDERS, '../../etc/hosts')).toBeUndefined()
    expect(at(ORDERS, '../../orders/x')).toBeUndefined()
    expect(at(member('orders', { cwd: '/code/orders/src/deep' }), '../../go.mod')).toBeUndefined()
    expect(at(member('orders', { cwd: '/code/orders/src/deep' }), '../../payments/x')).toBeUndefined()
  })

  test('other spellings of the same place', () => {
    expect(at(ORDERS, '/code/orders/../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '/code//payments/./x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '/code\\payments\\x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '..\\payments/src\\x')).toBe(belongs('/code/payments/src/x', 'payments'))
    expect(at(ORDERS, '/../code/payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '//code/payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(ORDERS, '///code///payments')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '//code/orders/x')).toBeUndefined()
  })

  test('another letter case is the same place (PROTOCOL 9: compared lower-cased)', () => {
    // macOS and Windows volumes do not tell `Payments` from `payments`; the roster holds one spelling, a model types another.
    expect(at(ORDERS, '/code/Payments/x.go')).toBe(belongs('/code/Payments/x.go', 'payments'))
    expect(at(ORDERS, '/CODE/PAYMENTS')).toBe(belongs('/CODE/PAYMENTS', 'payments'))
    expect(at(ORDERS, '../Payments/x.go')).toBe(belongs('/code/Payments/x.go', 'payments'))
    expect(at(ORDERS, '/Users/B/Crew/Shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/users/b/crew/shop/desks/Backlog/x')).toBe(belongs('/users/b/crew/shop/desks/Backlog/x', 'backlog'))
    expect(at(ORDERS, '/code/Pay*/x')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/Code/*/README.md')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'cat ../PAYMENTS/x')).toBe(belongs('/code/PAYMENTS/x', 'payments'))
    expect(guardCommand(ORDERS, 'cat /Code/Payments/x')).toBe(belongs('/Code/Payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cd /Code && cat Payments/x')).toBe(stay('/Code', 'payments'))
    expect(guardTool(ORDERS, 'Read', { file_path: '/code/PAYMENTS/x' })).toBe(belongs('/code/PAYMENTS/x', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/CODE' })).toBe(stay('/CODE', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/CODE/Payments/src' })).toBe(belongs('/CODE/Payments/src', 'payments'))
    expect(at(manager(), '/Code/Orders/go.mod')).toBe(owns('orders', '/Code/Orders/go.mod'))

    // Its own root stays its own in any case, and so does the desk of a custom member.
    expect(at(ORDERS, '/code/Orders/src/a.go')).toBeUndefined()
    expect(at(ORDERS, '/CODE/ORDERS')).toBeUndefined()
    expect(guardCommand(ORDERS, 'cat /Code/Orders/go.mod')).toBeUndefined()
    expect(at(BACKLOG, '/users/b/crew/shop/desks/BACKLOG/notes.md')).toBeUndefined()
    expect(at(manager(), '/users/b/CREW/shop/crew.json')).toBeUndefined()

    // A roster that holds the capitals, a model that types none.
    const capitals = member('orders', { roots: [{ name: 'orders', root: '/Users/b/Code/Orders' }, { name: 'payments', root: '/Users/b/Code/Payments' }], ownRoot: '/Users/b/Code/Orders', cwd: '/Users/b/Code/Orders' })

    expect(at(capitals, '/users/b/code/payments/x')).toBe(belongs('/users/b/code/payments/x', 'payments'))
    expect(at(capitals, '../payments/x')).toBe(belongs('/Users/b/Code/payments/x', 'payments'))
    expect(at(capitals, '/users/b/code/orders/x')).toBeUndefined()
    expect(guardCommand(capitals, 'cd /users/b/code/orders && cat src/payments/x')).toBeUndefined()

    // Another name is still another name.
    expect(at(ORDERS, '/code/Payments-archive/x')).toBeUndefined()
  })

  test('a root that is the start of another name does not match it', () => {
    expect(at(ORDERS, '/code/orders-old/x')).toBeUndefined()
    expect(at(ORDERS, '/code/payments-archive/x')).toBeUndefined()
    expect(at(ORDERS, '/code/payment')).toBeUndefined()
    expect(at(ORDERS, '../orders.bak/x')).toBeUndefined()
    expect(at(ORDERS, '/code/orders-v2/x')).toBe(belongs('/code/orders-v2/x', 'orders-v2'))
    expect(at(member('orders-v2'), '/code/orders-v2/x')).toBeUndefined()
    expect(at(member('orders-v2'), '/code/orders/x')).toBe(belongs('/code/orders/x', 'orders'))
    expect(at(member('orders-v2'), '../orders/x')).toBe(belongs('/code/orders/x', 'orders'))
  })

  test('the office', () => {
    expect(at(ORDERS, OFFICE)).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/crew/shop/.crew/outbox/orders/2026-11-10.jsonl')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/crew/shop/cards/orders.md')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/crew/shop/desks')).toBe(OFFICE_DENY)
  })

  test('a desk inside the office belongs to its member, not to the office', () => {
    expect(at(ORDERS, DESK + '/backlog.md')).toBe(belongs(DESK + '/backlog.md', 'backlog'))
    expect(at(ORDERS, DESK)).toBe(belongs(DESK, 'backlog'))
  })

  test('a custom member may touch its desk and nothing else in the office', () => {
    expect(at(BACKLOG, DESK)).toBeUndefined()
    expect(at(BACKLOG, DESK + '/backlog.md')).toBeUndefined()
    expect(at(BACKLOG, 'notes/a.md')).toBeUndefined()
    expect(at(BACKLOG, '..')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '../..')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '../../crew.json')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '/Users/b/crew/shop/ARCHITECTURE.md')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '/Users/b/crew/shop/cards/backlog.json')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '/Users/b/crew/shop/.crew/ledger.json')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '/Users/b/crew/shop/desks/backlog-old/x')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '../qa/plan.md')).toBe(belongs('/Users/b/crew/shop/desks/qa/plan.md', 'qa'))
    expect(at(BACKLOG, '/code/orders/go.mod')).toBe(belongs('/code/orders/go.mod', 'orders'))
    expect(at(BACKLOG, '/tmp/x')).toBeUndefined()
  })

  test('the own root is found by seat name when it is not given, and a member without one owns nothing', () => {
    const unnamed = member('orders', { ownRoot: undefined })
    const lost = member('ghost', { cwd: '/code/orders', ownRoot: undefined })

    expect(at(unnamed, '/code/orders/x')).toBeUndefined()
    expect(at(unnamed, '/code/payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(lost, '/code/orders/x')).toBe(belongs('/code/orders/x', 'orders'))
    expect(at(lost, 'x')).toBe(belongs('/code/orders/x', 'orders'))
  })

  test('a roster entry with the member\u2019s own root under another name does not lock it out', () => {
    const twice = member('orders', { roots: [...ROOTS, { name: 'orders-alias', root: '/code/orders/' }] })

    expect(at(twice, '/code/orders/x')).toBeUndefined()
  })

  test('home paths are resolved when home is known', () => {
    const homed = member('orders', { home: '/Users/b' })

    expect(at(homed, '~/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(homed, '~')).toBeUndefined()
    expect(at(homed, '~/notes.md')).toBeUndefined()
    expect(at(member('orders', { home: '/code' }), '~/payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(at(member('orders', { home: '/code' }), '~/orders/x')).toBeUndefined()
  })

  test('home is read off the crew\u2019s own paths when it is not given', () => {
    expect(at(ORDERS, '~/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '~/crew/shop/desks/qa/x')).toBe(belongs('/Users/b/crew/shop/desks/qa/x', 'qa'))
    expect(at(ORDERS, '~/crew/other')).toBeUndefined()
    expect(at(member('orders', { office: '/home/b/crew/shop' }), '~/crew/shop/x')).toBe(OFFICE_DENY)
    expect(at(member('orders', { office: '/root/crew/shop' }), '~/crew/shop/x')).toBe(OFFICE_DENY)
  })

  test('a home path is ignored when home cannot be known', () => {
    const nowhere = member('orders', { office: '/srv/crew/shop', pluginRoot: '/opt/crew', roots: ROOTS.slice(0, 3) })

    expect(at(nowhere, '~/crew/shop/crew.json')).toBeUndefined()
    expect(at(nowhere, '~')).toBeUndefined()
    // `~name/…` is some user's home. Which one cannot be known here, so it is read under the home this module knows.
    expect(at(ORDERS, '~someone/crew/shop/x')).toBe(OFFICE_DENY)
    expect(at(nowhere, '~someone/crew/shop/x')).toBeUndefined()
    expect(at(nowhere, '/srv/crew/shop/crew.json')).toBe(OFFICE_DENY)
  })

  test('a wildcard path is refused when it can expand into a colleague\u2019s root', () => {
    expect(at(ORDERS, '/code/*/README.md')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '../*/README.md')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/pay*/x')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/paymen?s/x')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/[p]ayments/x')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/**')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/**/x.go')).toBe(belongs('/code/payments', 'payments'))
    expect(at(ORDERS, '/code/payments/*.go')).toBe(belongs('/code/payments/*.go', 'payments'))
    expect(at(ORDERS, '/Users/*/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/*/crew/shop/desks/*/x.md')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, '/Users/*/crew/shop/desks/*/x.md')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/crew/shop/desks/back*/x.md')).toBe(OFFICE_DENY)
    expect(at(ORDERS, DESK + '/*.md')).toBe(belongs(DESK + '/*.md', 'backlog'))
    expect(at(BACKLOG, DESK + '/*/x.md')).toBeUndefined()
  })

  test('a wildcard path that cannot reach a colleague passes', () => {
    expect(at(ORDERS, '/code/orders/**/*.go')).toBeUndefined()
    expect(at(ORDERS, '**/*.go')).toBeUndefined()
    expect(at(ORDERS, '/code/orders/app/[id]/page.tsx')).toBeUndefined()
    expect(at(ORDERS, '/code/*.md')).toBeUndefined()
    expect(at(ORDERS, '/code/[!op]*/x')).toBeUndefined()
    expect(at(ORDERS, '/code/orders-v[!2]/x')).toBeUndefined()
    expect(at(ORDERS, '/tmp/[x]/y')).toBeUndefined()
    expect(at(ORDERS, '/tmp/**')).toBeUndefined()
    expect(at(ORDERS, '/*')).toBeUndefined()
    expect(at(ORDERS, '/code/pay[ments/x')).toBeUndefined()
  })
})

describe('guardPath: what else is closed to a member (PROTOCOL 9)', () => {
  const HOMED = member('orders', { home: '/Users/b' })
  const NOWHERE = member('orders', { office: '/srv/crew/shop', pluginRoot: '/opt/crew', roots: ROOTS.slice(0, 3) })

  test('PROTOCOL 9: an ancestor of a colleague\u2019s root is denied for a search, not for a file', () => {
    expect(search(ORDERS, '/code')).toBe(stay('/code', 'payments'))
    expect(search(ORDERS, '..')).toBe(stay('/code', 'payments'))
    expect(search(ORDERS, '/')).toBe(stay('/', 'payments'))
    expect(search(ORDERS, '/CODE/')).toBe(stay('/CODE', 'payments'))
    expect(search(member('payments'), '..')).toBe(stay('/code', 'orders'))
    expect(at(ORDERS, '/code')).toBeUndefined()
    expect(at(ORDERS, '/')).toBeUndefined()
    expect(write(ORDERS, '/code')).toBeUndefined()
    // Inside a colleague's root it is the colleague's, search or not.
    expect(search(ORDERS, '/code/payments')).toBe(belongs('/code/payments', 'payments'))
    expect(search(ORDERS, '/code/payments/src')).toBe(belongs('/code/payments/src', 'payments'))
    // The own root, what lies in it, and what lies beside the roots.
    expect(search(ORDERS, '.')).toBeUndefined()
    expect(search(ORDERS, 'src')).toBeUndefined()
    expect(search(ORDERS, '/code/orders')).toBeUndefined()
    expect(search(ORDERS, '/code/orders-old')).toBeUndefined()
    expect(search(ORDERS, '/code/pay')).toBeUndefined()
    expect(search(ORDERS, '/tmp')).toBeUndefined()
    expect(search(ORDERS, '/usr/local')).toBeUndefined()
  })

  test('PROTOCOL 9: an ancestor of the office, the plugin folder or Claude\u2019s files under home is denied for a search', () => {
    expect(search(ORDERS, '/Users/b/crew')).toBe(stay('/Users/b/crew', 'the office'))
    expect(search(BACKLOG, '/Users/b/crew')).toBe(stay('/Users/b/crew', 'the office'))
    expect(search(ORDERS, '/Users/b/tools')).toBe(stay('/Users/b/tools', 'the crew tool'))
    expect(search(HOMED, '~')).toBe(stay('/Users/b', 'the crew tool'))
    expect(search(HOMED, '/Users')).toBe(stay('/Users', 'the crew tool'))
    expect(at(HOMED, '~')).toBeUndefined()
    expect(at(ORDERS, '/Users/b/crew')).toBeUndefined()
    expect(search(ORDERS, '/Users/b/crew/other')).toBeUndefined()
    expect(search(ORDERS, '/Users/b/go')).toBeUndefined()
    // Inside the office a search is the office's like any other path; the own desk stays the member's.
    expect(search(ORDERS, OFFICE)).toBe(OFFICE_DENY)
    expect(search(BACKLOG, OFFICE + '/desks')).toBe(OFFICE_DENY)
    expect(search(BACKLOG, DESK)).toBeUndefined()
    expect(search(BACKLOG, '.')).toBeUndefined()
  })

  test('a wildcard path that can name a folder above a root is a search above it', () => {
    expect(search(ORDERS, '/co*')).toBe(stay('/co*', 'payments'))
    expect(search(ORDERS, '/*')).toBe(stay('/*', 'payments'))
    expect(search(ORDERS, '/Users/*/crew')).toBe(stay('/Users/*/crew', 'the office'))
    expect(at(ORDERS, '/co*')).toBeUndefined()
    expect(search(ORDERS, '/code/*.md')).toBeUndefined()
    expect(search(ORDERS, '/t*')).toBeUndefined()
    expect(search(ORDERS, '/code/pay*')).toBe(belongs('/code/payments', 'payments'))
  })

  test('PROTOCOL 9: the plugin folder is the crew tool itself', () => {
    expect(at(ORDERS, PLUGIN_ROOT)).toBe(OFFICE_DENY)
    expect(at(ORDERS, PLUGIN_ROOT + '/hooks/register.tsx')).toBe(OFFICE_DENY)
    expect(write(ORDERS, PLUGIN_ROOT + '/src/core/guard.ts')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/users/B/Tools/CREW/package.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '~/tools/crew/package.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/tools/*/package.json')).toBe(OFFICE_DENY)
    expect(at(BACKLOG, PLUGIN_ROOT + '/package.json')).toBe(OFFICE_DENY)
    expect(at(ORDERS, '/Users/b/tools/crew-notes/x')).toBeUndefined()
    expect(at(ORDERS, '/Users/b/tools')).toBeUndefined()
    expect(at(member('orders', { pluginRoot: '' }), PLUGIN_ROOT + '/x')).toBeUndefined()
    expect(at(winMember('orders'), 'C:\\Users\\b\\tools\\crew\\hooks\\register.tsx')).toBe(OFFICE_DENY)
  })

  test('PROTOCOL 9: <home>/.crew, where the registry says which session holds which seat', () => {
    for (const path of ['/Users/b/.crew', '~/.crew/registry/crews-e7a01a51d799e28e.json', '$HOME/.crew/registry', '/Users/B/.Crew/x', '~/.cr*/registry']) {
      expect(at(HOMED, path)).toBe(OFFICE_DENY)
      expect(write(HOMED, path)).toBe(OFFICE_DENY)
    }

    for (const path of ['~/.crewrc', '~/crew-notes/x', '/tmp/.crew/x']) expect(at(HOMED, path)).toBeUndefined()

    expect(at(winMember('orders', { home: 'C:\\Users\\b' }), '%USERPROFILE%\\.crew\\registry')).toBe(OFFICE_DENY)
  })

  test('PROTOCOL 9: the manager may read <home>/.crew and change nothing there', () => {
    const his = manager({ home: '/Users/b' })
    const windows = manager({ home: 'C:\\Users\\b', office: 'C:\\crew\\shop', cwd: 'C:\\crew\\shop\\manager', roots: [] })

    for (const path of ['/Users/b/.crew', '~/.crew/registry/crews-e7a01a51d799e28e.json', '$HOME/.crew/registry', '/Users/B/.Crew/x', '~/.cr*/registry']) {
      expect(at(his, path)).toBeUndefined()
      expect(write(his, path)).toBe(OFFICE_DENY)
    }

    expect(guardTool(his, 'Write', { file_path: '/Users/b/.crew/registry/x.json', content: '{}' })).toBe(OFFICE_DENY)
    expect(guardTool(windows, 'Edit', { file_path: 'C:\\Users\\b\\.crew\\registry\\x.json', old_string: 'a', new_string: 'b' })).toBe(OFFICE_DENY)
    // A search of the boss's home folder is not stopped by it.
    expect(guardTool(manager({ home: '/Users/b', roots: [] }), 'Grep', { pattern: 'x', path: '/Users/b' })).toBeUndefined()

    for (const command of ['rm -rf ~/.crew', 'rm -r $HOME/.crew/registry', 'echo {} > ~/.crew/registry/x.json', "sed -i '' s/a/b/ ~/.crew/registry/x.json", 'cp /tmp/x ~/.crew/registry/', 'cd ~/.crew && rm -rf registry', 'git --git-dir=/Users/b/.crew/code.git update-ref refs/heads/live HEAD', 'git -C ~/.crew/code.git update-ref -d refs/heads/live']) {
      expect(`${command}: ${guardCommand(his, command) ?? 'passes'}`).toBe(`${command}: ${OFFICE_DENY}`)
    }

    for (const command of ['ls ~/.crew/registry', 'cat ~/.crew/registry/x.json', 'grep -r shop ~/.crew/registry']) expect(guardCommand(his, command)).toBeUndefined()

    for (const command of ['del C:\\Users\\b\\.crew\\registry\\x.json', 'Remove-Item -Recurse $env:USERPROFILE\\.crew']) expect(`${command}: ${guardCommand(windows, command) ?? 'passes'}`).toBe(`${command}: ${OFFICE_DENY}`)
  })

  test('PROTOCOL 9: <home>/.claude and <home>/.claude.json', () => {
    for (const path of ['/Users/b/.claude', '/Users/b/.claude/settings.json', '~/.claude/plugins/store/crew_inline-1.json', '~/.claude.json', '$HOME/.claude/rules/x.md', '${HOME}/.claude.json', '/Users/B/.Claude/x', '/Users/b/crew/../.claude/x', '~/.cl*/settings.json', '~/.claude*']) {
      expect(at(HOMED, path)).toBe(OFFICE_DENY)
      expect(write(HOMED, path)).toBe(OFFICE_DENY)
    }

    // The one opening: the boss's own Markdown files directly in the folder may be read, never written.
    expect(at(HOMED, '$HOME/.claude/CLAUDE.md')).toBeUndefined()
    expect(write(HOMED, '$HOME/.claude/CLAUDE.md')).toBe(OFFICE_DENY)

    for (const path of ['~/.claude.json.bak', '~/.claude-old/x', '~/.claudeignore', '~/.config/claude/x', '~/claude/x', '/Users/other/.claude/x', '/tmp/.claude/x', '~/.gitconfig']) expect(at(HOMED, path)).toBeUndefined()

    // Home read off the crew's own paths when Sys.home is not known; nothing to protect when it cannot be.
    expect(at(ORDERS, '/Users/b/.claude/settings.json')).toBe(OFFICE_DENY)
    expect(at(NOWHERE, '/Users/b/.claude/settings.json')).toBeUndefined()
    expect(at(member('orders', { home: '/home/b' }), '/home/b/.claude.json')).toBe(OFFICE_DENY)
    expect(at(member('orders', { home: '/home/b' }), '/Users/b/.claude.json')).toBeUndefined()
    expect(at(winMember('orders', { home: 'C:\\Users\\b' }), 'c:\\users\\B\\.claude\\settings.json')).toBe(OFFICE_DENY)
    expect(at(winMember('orders', { home: 'C:\\Users\\b' }), '%USERPROFILE%\\.claude.json')).toBe(OFFICE_DENY)
    expect(at(winMember('orders', { home: 'C:\\Users\\b' }), '$env:USERPROFILE\\.claude\\plugins')).toBe(OFFICE_DENY)
  })

  test('PROTOCOL 9: a write to .claude/ inside its own root is the boss\u2019s to make', () => {
    for (const path of ['/code/orders/.claude/settings.json', '.claude/settings.local.json', '.claude', './.claude/hooks/x.sh', '.claude/skills/a/SKILL.md', 'src/../.claude/x', '.CLAUDE/settings.json', '/CODE/Orders/.Claude/x', 'packages/api/.claude/settings.json', '.c*/settings.json', '.*/settings.json', '.claud?/x', '.[c]laude/x']) {
      expect(write(ORDERS, path)).toBe(SETTINGS_DENY)
      expect(at(ORDERS, path)).toBeUndefined()
      expect(search(ORDERS, path)).toBeUndefined()
    }

    for (const path of ['.claudeignore', 'claude/x', '.claude.md', 'src/.claude-notes/x', 'CLAUDE.md', '*/settings.json', '**/settings.json', '?claude/x', '.clau/x', 'go.mod', '/tmp/.claude/x']) expect(write(ORDERS, path)).toBeUndefined()

    expect(write(BACKLOG, '.claude/settings.json')).toBe(SETTINGS_DENY)
    expect(write(BACKLOG, DESK + '/.claude/x')).toBe(SETTINGS_DENY)
    expect(write(WIN, '.claude\\settings.json')).toBe(SETTINGS_DENY)
    expect(write(WIN, 'C:\\code\\orders\\.CLAUDE\\x')).toBe(SETTINGS_DENY)
    expect(write(WIN, '.claude.\\settings.json')).toBe(SETTINGS_DENY)
    expect(write(WIN, '/c/code/orders/.claude/x')).toBe(SETTINGS_DENY)
    // A colleague's is the colleague's, the office's the office's.
    expect(write(ORDERS, '/code/payments/.claude/settings.json')).toBe(belongs('/code/payments/.claude/settings.json', 'payments'))
    expect(write(ORDERS, OFFICE + '/.claude/settings.json')).toBe(OFFICE_DENY)
  })

  test('PROTOCOL 9: Git Bash and WSL drive forms are the drive', () => {
    expect(at(WIN, '/c/code/payments/x')).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(at(WIN, '/mnt/c/code/payments/x')).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(at(WIN, '/mnt/C/Code/Payments')).toBe(belongs('C:/Code/Payments', 'payments'))
    expect(at(WIN, '/mnt/c/Users/b/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(WIN, '/c/Users/b/tools/crew/x')).toBe(OFFICE_DENY)
    expect(at(WIN, '/mnt/c/Users/b/.claude.json')).toBe(OFFICE_DENY)
    expect(at(WIN, '/mnt/c/code/orders/x')).toBeUndefined()
    expect(at(WIN, '/mnt/d/code/payments/x')).toBeUndefined()
    expect(at(WIN, '/mnt/code/payments/x')).toBeUndefined()
    expect(search(WIN, '/mnt/c/code')).toBe(stay('c:/code', 'payments'))
    expect(search(WIN, '/c')).toBe(stay('c:/', 'payments'))
    expect(search(WIN, '/d')).toBeUndefined()
    expect(guardCommand(WIN, 'cat /mnt/c/code/payments/x')).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(guardCommand(WIN, 'cat /c/code/pay*/x')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardTool(WIN, 'Bash', { command: 'ls /c/code' })).toBe(stay('c:/code', 'payments'))
    expect(guardTool(WIN, 'Read', { file_path: '/mnt/c/code/payments/x' })).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(guardTool(WIN, 'Grep', { pattern: 'x', path: '/c/code' })).toBe(stay('c:/code', 'payments'))

    // A session inside WSL: its folders in the /mnt/c form, the roster partly in the Windows form.
    const wsl = member('orders', { cwd: '/mnt/c/code/orders', ownRoot: '/mnt/c/code/orders', office: '/mnt/c/Users/b/crew/shop', pluginRoot: 'C:\\Users\\b\\tools\\crew', roots: [{ name: 'orders', root: '/mnt/c/code/orders' }, { name: 'payments', root: 'C:\\code\\payments' }] })

    expect(at(wsl, '../payments/x')).toBe(belongs('/mnt/c/code/payments/x', 'payments'))
    expect(at(wsl, '/mnt/c/code/payments/x')).toBe(belongs('/mnt/c/code/payments/x', 'payments'))
    expect(at(wsl, '/c/code/payments/x')).toBe(belongs('/c/code/payments/x', 'payments'))
    expect(at(wsl, 'C:\\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(wsl, 'c:/Users/b/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(wsl, '/mnt/c/Users/b/tools/crew/x')).toBe(OFFICE_DENY)
    expect(at(wsl, 'src/a.go')).toBeUndefined()
    expect(at(wsl, 'C:\\code\\orders\\a.go')).toBeUndefined()
    expect(at(wsl, '/mnt/d/code/payments/x')).toBeUndefined()
    expect(search(wsl, '/mnt/c')).toBe(stay('/mnt/c', 'payments'))
    expect(search(wsl, '/mnt')).toBe(stay('/mnt', 'payments'))
    expect(search(wsl, '/')).toBe(stay('/', 'payments'))
    expect(search(wsl, '/mnt/d')).toBeUndefined()
    expect(search(wsl, '/home')).toBeUndefined()
    expect(guardCommand(wsl, 'ls ..')).toBe(stay('/mnt/c/code', 'payments'))
    expect(guardCommand(wsl, 'cat /mnt/c/Users/b/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(guardCommand(wsl, 'go test ./...')).toBeUndefined()
  })
})

describe('guardPath on Windows-shaped paths', () => {
  test('own root in any spelling', () => {
    expect(at(WIN, 'C:\\code\\orders\\src\\a.go')).toBeUndefined()
    expect(at(WIN, 'c:/CODE/Orders/src/a.go')).toBeUndefined()
    expect(at(WIN, 'src\\a.go')).toBeUndefined()
    expect(at(WIN, '.\\src\\..\\a.go')).toBeUndefined()
    expect(at(WIN, 'D:\\code\\payments\\x')).toBeUndefined()
    expect(at(WIN, 'C:\\Temp\\x')).toBeUndefined()
  })

  test('a colleague\u2019s root in any spelling', () => {
    expect(at(WIN, 'C:\\code\\payments\\x.go')).toBe(belongs('C:\\code\\payments\\x.go', 'payments'))
    expect(at(WIN, 'c:\\CODE\\Payments\\x.go')).toBe(belongs('c:\\CODE\\Payments\\x.go', 'payments'))
    expect(at(WIN, 'C:/code/payments/x.go')).toBe(belongs('C:/code/payments/x.go', 'payments'))
    expect(at(WIN, 'C:\\code/payments\\sub/x.go')).toBe(belongs('C:\\code\\payments\\sub\\x.go', 'payments'))
    expect(at(WIN, '..\\payments\\x.go')).toBe(belongs('C:\\code\\payments\\x.go', 'payments'))
    expect(at(WIN, '../payments/x.go')).toBe(belongs('C:\\code\\payments\\x.go', 'payments'))
    expect(at(WIN, 'C:\\code\\orders\\..\\PAYMENTS')).toBe(belongs('C:\\code\\PAYMENTS', 'payments'))
    expect(at(winMember('orders', { cwd: 'c:/code/orders' }), '..\\payments\\x.go')).toBe(belongs('c:/code/payments/x.go', 'payments'))
  })

  test('paths on the current drive, Git Bash drive paths and the long-path prefix', () => {
    expect(at(WIN, '\\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, '/code/payments/x')).toBe(belongs('C:/code/payments/x', 'payments'))
    expect(at(WIN, '/c/code/payments/x')).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(at(WIN, '/C/Code/Payments')).toBe(belongs('C:/Code/Payments', 'payments'))
    expect(at(WIN, '\\\\?\\C:\\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, 'C:\\code\\payments.\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, 'C:\\code\\payments \\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, 'C:\\code\\payments...')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(at(WIN, '..\\payments. \\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, 'C:\\code\\payments.txt')).toBeUndefined()
    expect(at(WIN, 'C:\\code\\orders\\.env')).toBeUndefined()
    expect(at(WIN, 'C:\\code\\orders.\\src\\a.go')).toBeUndefined()
    expect(at(WIN, '\\\\.\\C:\\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(at(WIN, '\\\\localhost\\c$\\code\\payments\\x')).toBe(belongs('c:\\code\\payments\\x', 'payments'))
    expect(at(WIN, '//127.0.0.1/C$/Users/b/crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(at(WIN, '\\\\localhost\\c$\\code\\orders\\x')).toBeUndefined()
    expect(at(WIN, '\\\\localhost\\d$\\code\\payments\\x')).toBeUndefined()
    expect(at(WIN, '//server/share/code/payments/x')).toBeUndefined()
    expect(at(WIN, '\\\\server\\share\\x')).toBeUndefined()
    expect(at(WIN, '/c/code/orders/x')).toBeUndefined()
    expect(at(WIN, '\\code\\orders\\x')).toBeUndefined()
    expect(at(WIN, '/d/code/payments/x')).toBeUndefined()
  })

  test('prefix names, the office and a desk', () => {
    expect(at(WIN, 'C:\\code\\orders-old\\x')).toBeUndefined()
    expect(at(WIN, 'C:\\code\\ORDERS-V2\\x')).toBe(belongs('C:\\code\\ORDERS-V2\\x', 'orders-v2'))
    expect(at(winMember('orders-v2'), 'C:\\code\\orders\\x')).toBe(belongs('C:\\code\\orders\\x', 'orders'))
    expect(at(winMember('orders-v2'), 'c:\\code\\ORDERS-v2\\x')).toBeUndefined()
    expect(at(WIN, 'c:\\users\\B\\crew\\shop\\crew.json')).toBe(OFFICE_DENY)
    expect(at(WIN, '~\\crew\\shop\\crew.json')).toBe(OFFICE_DENY)
    expect(at(winMember('backlog'), 'notes.md')).toBeUndefined()
    expect(at(winMember('backlog'), '..\\..\\crew.json')).toBe(OFFICE_DENY)
    expect(at(winMember('backlog'), 'C:\\code\\orders\\x')).toBe(belongs('C:\\code\\orders\\x', 'orders'))
    expect(at(WIN, 'C:\\code\\*\\go.mod')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(at(WIN, 'C:\\CODE\\PAY*\\go.mod')).toBe(belongs('C:\\code\\payments', 'payments'))
  })
})

describe('guardPath for the manager', () => {
  test('member roots are their owners\u2019 while readRepos is off', () => {
    expect(at(manager(), '/code/payments/x.go')).toBe(owns('payments', '/code/payments/x.go'))
    expect(at(manager(), '/code/orders')).toBe(owns('orders', '/code/orders'))
    expect(at(manager({ cwd: '/code' }), 'orders/go.mod')).toBe(owns('orders', '/code/orders/go.mod'))
    expect(at(manager(), '/code/*/go.mod')).toBe(owns('orders', '/code/orders'))
  })

  test('a custom member\u2019s desk is part of the office and the manager\u2019s to read', () => {
    expect(at(manager(), DESK + '/backlog.md')).toBeUndefined()
    expect(at(manager(), DESK)).toBeUndefined()
    expect(write(manager(), DESK + '/JOB.md')).toBeUndefined()
    expect(search(manager(), DESK)).toBeUndefined()
    expect(search(manager(), OFFICE)).toBeUndefined()
    expect(search(manager(), '/Users/b/crew')).toBeUndefined()
    expect(search(manager(), '/Users/b')).toBeUndefined()
    expect(at(manager(), '/Users/B/Crew/Shop/Desks/QA/plan.md')).toBeUndefined()
    // A service repo stays its owner's, wherever the office is: only a desk below desks/ is part of the office.
    expect(at(manager({ office: '/code' }), '/code/payments/x')).toBe(owns('payments', '/code/payments/x'))
    expect(at(manager({ office: '/code/crew' }), '/code/payments/x')).toBe(owns('payments', '/code/payments/x'))
  })

  test('PROTOCOL 9: a search from above a member root is refused, naming the repo below', () => {
    expect(search(manager(), '/code')).toBe(owns('orders', '/code/orders'))
    expect(search(manager(), '/')).toBe(owns('orders', '/code/orders'))
    expect(search(manager({ cwd: '/code' }), '.')).toBe(owns('orders', '/code/orders'))
    expect(at(manager(), '/code')).toBeUndefined()
    expect(search(manager(), '/code/orders-old')).toBeUndefined()
    expect(search(manager({ readRepos: true }), '/code')).toBeUndefined()
  })

  test('the plugin folder, Claude\u2019s own files and settings are not closed to the manager', () => {
    const boss = manager({ home: '/Users/b' })

    expect(at(boss, PLUGIN_ROOT + '/hooks/register.tsx')).toBeUndefined()
    expect(write(boss, PLUGIN_ROOT + '/src/core/guard.ts')).toBeUndefined()
    expect(write(boss, '~/.claude/settings.json')).toBeUndefined()
    expect(at(boss, '~/.claude.json')).toBeUndefined()
    expect(write(boss, OFFICE + '/.claude/settings.json')).toBeUndefined()
    expect(search(boss, '~')).toBeUndefined()
  })

  test('the office and everything else are open to it', () => {
    expect(at(manager(), '/Users/b/crew/shop/ARCHITECTURE.md')).toBeUndefined()
    expect(at(manager(), '/Users/b/crew/shop/work/W-1/PLAN.md')).toBeUndefined()
    expect(at(manager(), '/Users/b/crew/shop/desks')).toBeUndefined()
    expect(at(manager(), '/Users/b/crew/shop/*/x.md')).toBeUndefined()
    expect(at(manager(), '/code/orders-old/x')).toBeUndefined()
    expect(at(manager(), '/code')).toBeUndefined()
    expect(at(manager(), '/tmp/x')).toBeUndefined()
  })

  test('readRepos opens the member roots', () => {
    const open = manager({ readRepos: true })

    expect(at(open, '/code/payments/x.go')).toBeUndefined()
    expect(at(open, DESK + '/backlog.md')).toBeUndefined()
    expect(at(open, '/code/*/go.mod')).toBeUndefined()
    expect(guardCommand(open, 'cat /code/payments/x.go && git push')).toBeUndefined()
  })
})

describe('commandPaths', () => {
  test('words that look like paths', () => {
    expect(commandPaths('cat src/a.ts ./b ../c ~/d .env plain 42 -rf')).toEqual(['src/a.ts', './b', '../c', '~/d', '.env'])
    expect(commandPaths('ls . ..')).toEqual(['.', '..'])
    expect(commandPaths('npm test')).toEqual([])
    expect(commandPaths('')).toEqual([])
    expect(commandPaths('   \n\t ')).toEqual([])
  })

  test('quotes are resolved and keep spaces', () => {
    expect(commandPaths('cat "/my repos/a b.txt" \'c d/e\'')).toEqual(['/my repos/a b.txt', 'c d/e'])
    expect(commandPaths('cat "../pay"ments/x')).toEqual(['../payments/x'])
    expect(commandPaths('cat /code/my\\ repo/x')).toContain('/code/my repo/x')
    expect(commandPaths('cat "a \\"b\\"/c"')).toContain('a "b"/c')
  })

  test('flags and assignments are split at the value', () => {
    expect(commandPaths('tool --x=/a/b -o=./c --name=plain')).toEqual(['/a/b', './c'])
    expect(commandPaths('cc -I/usr/include -L../lib -O2 -C../x')).toEqual(['/usr/include', '../lib', '../x'])
    expect(commandPaths('OUT=/tmp/x make')).toEqual(['/tmp/x'])
    expect(commandPaths('dd if=/a/b of=./c')).toEqual(['/a/b', './c'])
    expect(commandPaths('Get-Content -Path:..\\a\\b')).toEqual(['..\\a\\b'])
  })

  test('lists, brace groups and redirections', () => {
    expect(commandPaths('docker run -v /a/b:/app img')).toEqual(['/a/b', '/app'])
    expect(commandPaths('ls /code/{orders,payments}/src')).toEqual(['/code/orders/src', '/code/payments/src'])
    expect(commandPaths('echo hi > ../x')).toEqual(['../x'])
    expect(commandPaths('echo hi >../x 2>/dev/null')).toEqual(['../x', '/dev/null'])
    expect(commandPaths('cmd 2>&1 | tee ./log')).toEqual(['./log'])
  })

  test('a URL is not a path, a file URL is', () => {
    expect(commandPaths('curl https://example.com/a/b')).toEqual([])
    expect(commandPaths('open file:///code/x')).toEqual(['/code/x'])
  })

  test('Windows and PowerShell spellings', () => {
    expect(commandPaths('Get-Content ..\\payments\\x')).toEqual(['..\\payments\\x'])
    expect(commandPaths('type C:\\code\\x.txt')).toEqual(['C:\\code\\x.txt'])
    expect(commandPaths('Get-Content "C:\\my repos\\x.txt"')).toEqual(['C:\\my repos\\x.txt'])
    expect(commandPaths('Copy-Item C:\\a\\b D:\\c\\d')).toEqual(['C:\\a\\b', 'D:\\c\\d'])
    expect(commandPaths('Get-Content "C:\\a\\"; Remove-Item .\\b')).toContain('C:\\a\\')
    expect(commandPaths('Get-Content "C:\\a\\"; Remove-Item .\\b')).toContain('.\\b')
  })

  test('comments and heredoc bodies are not read', () => {
    expect(commandPaths('ls ./a # not ../b')).toEqual(['./a'])
    expect(commandPaths("cat > ./out <<'EOF'\nsee ../payments/x\nEOF\nls ./after")).toEqual(['./out', './after'])
  })

  test('home forms are expanded when home is given', () => {
    expect(commandPaths('cat ~/d $HOME/e ${HOME}/f ~ ~other/x ./g', '/Users/b')).toEqual(['/Users/b/d', '/Users/b/e', '/Users/b/f', '/Users/b', '~other/x', './g'])
    expect(commandPaths('Get-Content $env:USERPROFILE\\x %USERPROFILE%\\y', 'C:\\Users\\b')).toEqual(['C:\\Users\\b\\x', 'C:\\Users\\b\\y'])
    expect(commandPaths('tool --out=~/x "$HOME/my docs/a"', '/Users/b')).toEqual(['/Users/b/x', '/Users/b/my docs/a'])
    expect(commandPaths('cat ~/d ~/d /Users/b/d', '/Users/b')).toEqual(['/Users/b/d'])
    expect(commandPaths('cat ~/d $HOME/e')).toEqual(['~/d', '$HOME/e'])
    expect(commandPaths('cat ~/d', '')).toEqual(['~/d'])
  })

  test('never throws', () => {
    for (const odd of ['"', "'", '\\', '`', 'cat "unclosed ../x', "cat 'unclosed", 'a <<', 'a << EOF', '>', '2>&', '&>', '{', '}', '{a,b', '((((', '))))', '$(', 'a\\', 'x=', '-', '--=', ':::', ',,,', '[', 'a/[', '\u0000/\u0000', '{,}{,}{,}{,}{,}{,}{,}{,}{,}{,}/x']) {
      expect(Array.isArray(commandPaths(odd))).toBe(true)
      expect(guardCommand(ORDERS, odd)).toBeUndefined()
    }
  })
})

describe('guardCommand for a member', () => {
  test('ordinary work in its own root passes', () => {
    expect(
      refused(ORDERS, [
        'npm test',
        'go build ./... && go test ./...',
        'cat src/a.ts',
        'cat ./src/a.ts | head -20',
        'cat /code/orders/go.mod',
        'ls',
        'cat ../README.md',
        'cd src && cat ../README.md',
        'cd src/deep && cat ../../go.mod',
        'mkdir -p build/out && cp -r src build/out/',
        'git status && git add -A && git commit -m "fix order state"',
        'git checkout -b crew/W-3',
        'git diff HEAD~1 -- src/a.go',
        'git log --oneline -5',
        'rm -rf node_modules/.cache',
        'find . -name "*.go" -newer go.mod',
        'for f in src/*.go; do gofmt -l "$f"; done',
        'curl -s http://localhost:8080/health',
        'cat /tmp/out.log 2>/dev/null || true',
        'ls /usr/local/bin > /tmp/bins.txt',
        'node -e "console.log(require(\'./package.json\').version)"',
        'docker compose up -d',
        'tar czf /tmp/orders.tgz -C /code/orders .',
      ]),
    ).toEqual([])
  })

  test('a word that only looks like a colleague\u2019s place but lies in the own root passes', () => {
    expect(
      refused(ORDERS, [
        'cat payments/client.go',
        'cat ./payments/client.go',
        'mkdir -p build/payments',
        'ls /code/orders/vendor/payments',
        'grep -rn payments src/',
        'cat ./payments.md',
        'ls payments',
        'rm -rf payments',
        'cd payments && ls',
        'cat src/../payments/x',
        'cp payments/a.go orders-v2/b.go',
        'cat crew/shop/crew.json',
      ]),
    ).toEqual([])
  })

  test('a root that is the start of another name does not match it', () => {
    expect(refused(ORDERS, ['cat /code/orders-old/x', 'cat ../orders-old/x', 'ls /code/payments-archive', 'cat ../payments.md', 'cat "/code/payments archive/x"'])).toEqual([])
    expect(guardCommand(member('orders-v2'), 'cat ../orders/x')).toBe(belongs('/code/orders/x', 'orders'))
    expect(guardCommand(member('orders-v2'), 'cat /code/orders-v2/x ./y')).toBeUndefined()
  })

  test('prose is not read as paths', () => {
    expect(
      refused(ORDERS, [
        'echo "see ../payments/README.md"',
        'echo /code/payments/x',
        'printf "%s\\n" ../payments',
        'git commit -m "align with ../payments/api.md and /code/payments"',
        'git commit -am "payments: use /code/payments contract"',
        'git commit --message="see ../payments/x"',
        'grep -rn "../payments" .',
        'grep -rn /code/payments src',
        'rg "import .*/payments/" src',
        "sed -i 's#/code/payments#/srv#' deploy.yml",
        'git log --grep "../payments"',
        "git commit -m \"$(cat <<'EOF'\nUse the contract in ../payments/api.md\n\nThen git push is for the boss; see /code/payments.\nEOF\n)\"",
        "cat > notes.md <<EOF\nThe office is at /Users/b/crew/shop and payments at /code/payments\nEOF",
        'ls # ../payments',
        'curl https://example.com/code/payments/x',
      ]),
    ).toEqual([])
  })

  test('relative paths that climb out', () => {
    expect(guardCommand(ORDERS, 'cat ../payments/src/x.go')).toBe(belongs('/code/payments/src/x.go', 'payments'))
    expect(guardCommand(ORDERS, 'ls ../payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'cat src/../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cat ./../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(member('orders', { cwd: '/code/orders/src' }), 'cat ../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
  })

  test('absolute paths, other spellings and mixed separators', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(notRefused(ORDERS, deny, ['cat /code/payments/x', 'cat /code//payments/./x', 'cat //code/payments/x', "cat $'../payments/x'", 'cat $"../payments/x"', 'cat /code/orders/../payments/x', 'cat ..\\payments/x', 'cat "/code/payments"/x', 'cat /code/pay"men"ts/x', "cat '/code/payments/x'", 'cat file:///code/payments/x'])).toEqual([])
  })

  test('quoted paths with spaces', () => {
    const spaced = member('orders', { roots: [...ROOTS, { name: 'docs', root: '/code/my docs' }] })

    expect(guardCommand(spaced, 'cat "/code/my docs/a b.md"')).toBe(belongs('/code/my docs/a b.md', 'docs'))
    expect(guardCommand(spaced, "cat '/code/my docs/a.md'")).toBe(belongs('/code/my docs/a.md', 'docs'))
    expect(guardCommand(spaced, 'cat /code/my\\ docs/a.md')).toBe(belongs('/code/my docs/a.md', 'docs'))
    expect(guardCommand(spaced, 'cat "../my docs/a.md"')).toBe(belongs('/code/my docs/a.md', 'docs'))
    expect(guardCommand(spaced, 'cat /code/my docs/a.md')).toBeUndefined()
    expect(guardCommand(ORDERS, 'cat "/code/payments/my file.txt"')).toBe(belongs('/code/payments/my file.txt', 'payments'))
    expect(guardCommand(ORDERS, 'cat "/code/orders/my file.txt" "src/other file.txt"')).toBeUndefined()
  })

  test('a quoted path with a space is not judged by its first half', () => {
    const own = member('wide', { cwd: '/code/payments v2', ownRoot: '/code/payments v2', roots: [...ROOTS, { name: 'wide', root: '/code/payments v2' }] })

    expect(guardCommand(own, 'cat "/code/payments v2/x"')).toBeUndefined()
    expect(guardCommand(own, 'cat "../payments v2/x"')).toBeUndefined()
    expect(guardCommand(own, "bash -c 'cat \"/code/payments v2/x\"'")).toBeUndefined()
    expect(guardCommand(own, 'cat "/code/payments/x"')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cat "/code/payments v2/x"')).toBeUndefined()
  })

  test('PROTOCOL 9: a cd into a colleague\u2019s root, or to a folder above one, is refused at the cd', () => {
    expect(guardCommand(ORDERS, 'cd ../payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'cd ../payments && ls')).toBe(belongs('/code/payments', 'payments'))
    expect(
      notRefused(ORDERS, stay('/code', 'payments'), [
        'cd ..',
        'cd .. && ls',
        'cd .. && cat payments/x',
        'cd ..; cat payments/x',
        'cd ..\ncat payments/x',
        'cd .. && cd payments',
        'cd .. && rm -rf payments',
        'cd /code && ls payments',
        'cd /code || exit 1; tar czf /tmp/p.tgz payments',
        'cd src && cd ../.. && cat payments/x',
        'pushd .. && cat payments/x',
        'cd .. && cat ./payments/x > /dev/null',
        'cd .. && cat orders/x && ls orders/payments',
        'cd .. && echo hi > payments',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'cd / && cat code/payments/x')).toBe(stay('/', 'payments'))
    expect(guardCommand(ORDERS, 'cd ~ && cat crew/shop/crew.json')).toBe(stay('/Users/b', 'the crew tool'))
    expect(guardCommand(ORDERS, 'cd ~/crew && ls')).toBe(stay('/Users/b/crew', 'the office'))
  })

  test('a cd that is let through is followed: what comes after is read from there', () => {
    expect(guardCommand(ORDERS, 'cd /tmp && cat ../code/payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cd /tmp; cat ../payments/x')).toBeUndefined()
    expect(guardCommand(ORDERS, 'cd src && cat ../payments/x')).toBeUndefined()
    expect(guardCommand(ORDERS, 'cd src/deep && cat ../../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cd src && echo x > ../../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cd && cat crew/shop/crew.json')).toBe(OFFICE_DENY)
    expect(guardCommand(ORDERS, 'cd /tmp && cat payments/x && ls orders')).toBeUndefined()
  })

  test('a subshell\u2019s cd ends with it', () => {
    expect(guardCommand(ORDERS, '(cd .. && cat payments/x)')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, '(cd src && ls); cat ../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, '(cd /tmp && ls); cat ../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, '(cd /tmp && cat ../payments/x)')).toBeUndefined()
    expect(guardCommand(ORDERS, '(cd /tmp && ls); cat src/x')).toBeUndefined()
  })

  test('a cd that cannot be followed keeps the folder', () => {
    expect(guardCommand(ORDERS, 'cd "$DIR" && cat ../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'cd - && cat src/x')).toBeUndefined()
  })

  test('a variable or substitution before a climb is read as the folder the line is in', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(
      notRefused(ORDERS, deny, [
        'cat $PWD/../payments/x',
        'cat ${PWD}/../payments/x',
        'cat "$PWD/../payments/x"',
        'cat $(pwd)/../payments/x',
        'cat "$(pwd)/../payments/x"',
        'cat `pwd`/../payments/x',
        'cat "`pwd`/../payments/x"',
        'cat ~+/../payments/x',
        'cat "$(git rev-parse --show-toplevel)/../payments/x"',
        'cat $ROOT/../payments/x',
        'cat $ROOT/../../payments/x',
        'cat $1/../payments/x',
        'f() { cat "$1/../payments/x"; }; f .',
        'cd src && cat $OLDPWD/../payments/x',
        'echo hi > "$PWD/../payments/x"',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'ls "$PWD/.."')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'cd "$(pwd)/.." && ls')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'echo {} > $PWD/.claude/settings.json')).toBe(SETTINGS_DENY)
    expect(guardCommand(WIN, 'type %CD%\\..\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'Get-Content $PWD\\..\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'Get-Content "$pwd\\..\\payments\\x"')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(refused(ORDERS, ['cat $PWD/go.mod', 'ls $PWD', 'cat $GOPATH/pkg/mod/x', 'cat "$TMPDIR/x"', 'ls ${XDG_CONFIG_HOME}/git', 'cat $(pwd)/go.mod', 'cat "$(mktemp -d)/x"', 'export PATH=$GOROOT/bin:$PATH', 'cat $DIR/../orders/go.mod'])).toEqual([])
    expect(at(ORDERS, '/../code/payments/x')).toBe(deny)
    expect(at(ORDERS, '/../payments/x')).toBe(deny)
    expect(at(ORDERS, '/../orders/x')).toBeUndefined()
    expect(search(ORDERS, '/..')).toBe(stay('/', 'payments'))
  })

  test('flags that carry a path', () => {
    expect(guardCommand(ORDERS, 'tool --config=/code/payments/cfg.yml')).toBe(belongs('/code/payments/cfg.yml', 'payments'))
    expect(guardCommand(ORDERS, 'tool --out=../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'tool --out="../payments/a b"')).toBe(belongs('/code/payments/a b', 'payments'))
    expect(guardCommand(ORDERS, 'cc -I/code/payments/include main.c')).toBe(belongs('/code/payments/include', 'payments'))
    expect(guardCommand(ORDERS, 'tool --dir ../payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'npm --prefix ../payments test')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'OUT=../payments/x make')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'dd if=/code/payments/db of=./copy')).toBe(belongs('/code/payments/db', 'payments'))
    expect(guardCommand(ORDERS, 'docker run -v /code/payments:/src img')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'tool --config=/code/orders/cfg.yml --out=./x -I/code/orders/include')).toBeUndefined()
  })

  test('git -C and its like', () => {
    expect(guardCommand(ORDERS, 'git -C ../payments log')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'git -C /code/payments status')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'git -C .. show HEAD -- payments/x')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'git -C .. log -- payments')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'git -C /tmp log -- ../code/payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'git -C../payments log')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'make -C ../payments build')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'tar xzf a.tgz -C ../payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'git -C .. status; cat payments/x')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'git -C /tmp status; cat ../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'git -C . log -- src/a.go')).toBeUndefined()
    expect(guardCommand(ORDERS, 'git -C src log -- ../go.mod')).toBeUndefined()
  })

  test('redirections', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(
      notRefused(ORDERS, deny, [
        'echo hi > ../payments/x',
        'echo hi >../payments/x',
        'echo hi >> ../payments/x',
        'echo hi >| ../payments/x',
        'echo hi 1> ../payments/x',
        'cmd 2> ../payments/x',
        'cmd 2>../payments/x',
        'cmd &> ../payments/x',
        'cmd &>> ../payments/x',
        'cmd >& ../payments/x',
        'cat < ../payments/x',
        'cat <../payments/x',
        'cmd 2>&1 > ../payments/x',
        'cmd > "/code/payments/x" 2>&1',
        'cmd 2>&1 | tee ../payments/x',
        'diff <(cat ../payments/x) go.mod',
        '> ../payments/x echo hi',
      ]),
    ).toEqual([])
    expect(refused(ORDERS, ['echo hi > out.txt', 'cmd > /dev/null 2>&1', 'cmd 2>&1 | tee build.log', 'cmd >&2', 'echo ../payments/x > out.txt', 'cat < go.mod'])).toEqual([])
  })

  test('every command of a line is read', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(
      notRefused(ORDERS, deny, [
        'ls && cat ../payments/x',
        'ls; cat ../payments/x',
        'ls || cat ../payments/x',
        'ls | xargs cat ../payments/x',
        'ls & cat ../payments/x',
        'ls\ncat ../payments/x',
        'ls \\\n  -la ../payments/x',
        'if true; then cat ../payments/x; fi',
        'for f in a b; do cat ../payments/x; done',
        '{ cat ../payments/x; }',
        'X=1 cat ../payments/x',
        'sudo -u b cat ../payments/x',
        'env A=1 cat ../payments/x',
        'time cat ../payments/x',
        '../payments/x',
        '/code/payments/x --help',
        'bash ../payments/x',
      ]),
    ).toEqual([])
  })

  test('a command line inside a string, a substitution or a script argument', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(
      notRefused(ORDERS, deny, [
        'bash -c "cat ../payments/x"',
        "bash -c 'cat \"/code/payments/x\"'",
        'bash -c "bash -c \'cat ../payments/x\'"',
        'echo "$(cat ../payments/x)"',
        'echo `cat ../payments/x`',
        'cat $(ls ../payments/x)',
        'X=$(cat ../payments/x)',
        'git commit -m "$(cat ../payments/x)"',
        'ssh host "cat /code/payments/x"',
        'find . -exec cp {} ../payments/x \\;',
        'xargs -I{} sh -c "cp {} ../payments/x"',
      ]),
    ).toEqual([])
    expect(notRefused(ORDERS, deny + TEXT_HINT, ['python3 -c "print(open(\'../payments/x\').read())"', 'node -e "require(\'fs\').readFileSync(\'/code/payments/x\')"', 'sudo python3 -c "open(\'../payments/x\')"'])).toEqual([])
    expect(notRefused(ORDERS, stay('/code', 'payments'), ["sh -c 'cd .. && cat payments/x'", 'bash -lc "cd /code && cat payments/x"', 'bash -c "ls .."', 'echo "$(ls ..)"', 'X=`ls /code`'])).toEqual([])
  })

  test('wildcards and brace groups that expand into a colleague\u2019s root', () => {
    expect(guardCommand(ORDERS, 'ls /code/{orders,payments}/src')).toBe(belongs('/code/payments/src', 'payments'))
    expect(guardCommand(ORDERS, 'cat ../{payments,orders}/go.mod')).toBe(belongs('/code/payments/go.mod', 'payments'))
    expect(guardCommand(ORDERS, 'ls ../*/src')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'cat /code/pay*/x')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'grep -r secret ../*')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'cd .. && rm -rf *')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'rm -rf ../*')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(ORDERS, 'ls /co*')).toBe(stay('/co*', 'payments'))
    expect(guardCommand(ORDERS, 'ls ../../*')).toBe(stay('/*', 'payments'))
    expect(guardCommand(ORDERS, 'cat /code/payments/*.go')).toBe(belongs('/code/payments/*.go', 'payments'))
    expect(refused(ORDERS, ['ls *.go', 'ls src/**/*.go', 'rm -rf build/*', 'ls /code/orders/{src,test}', 'ls ../*.md', 'ls /tmp/*', 'cat src/{a,b}.go'])).toEqual([])
  })

  test('a search command reads everything below its folder', () => {
    expect(
      letThrough(ORDERS, [
        'rg TODO ..',
        'rg -n TODO src ..',
        'grep -rn TODO ..',
        'grep -R TODO /code',
        'grep --recursive TODO ..',
        'grep -rn TODO .. | head',
        'find .. -name "*.go"',
        'find /code -type f',
        'find / -name go.mod',
        'fd go.mod ..',
        'tree ..',
        'cd .. && rg TODO',
        'cd /code && tree',
        'sudo find /code -name x',
        'bash -c "cd .. && rg TODO"',
        'grep -c x ..',
        'ls ..',
        'ls -la ../',
        'du -sh ..',
        'cp -r .. /tmp/all',
        'tar czf /tmp/all.tgz ..',
        'tar czf /tmp/all.tgz -C .. .',
        'zip -r /tmp/all.zip /code',
        'rsync -a /code/ /tmp/all/',
        'mytool --root=..',
        'mytool --root ..',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'rg TODO ..')).toBe(stay('/code', 'payments'))
    expect(guardCommand(ORDERS, 'find / -name go.mod')).toBe(stay('/', 'payments'))
    expect(guardCommand(ORDERS, 'grep -R TODO /code')).toBe(stay('/code', 'payments'))
    expect(guardCommand(member('orders', { cwd: '/code' }), 'rg TODO')).toBe(stay('/code', 'payments'))
    expect(guardCommand(member('orders', { cwd: '/code' }), 'find -name go.mod')).toBe(stay('/code', 'payments'))
    expect(
      refused(ORDERS, [
        'rg TODO',
        'rg TODO src',
        'rg --files',
        'grep -rn x .',
        'grep -rn x src test',
        'find . -name x',
        'find src -name payments',
        'find . -name "*.go" -path "*/payments/*"',
        'find /code/orders -newer go.mod',
        'find /tmp -name x',
        'grep TODO ../README.md',
        'grep -n TODO ../notes.txt ../other.txt',
        'tree',
        'tree src',
        'rg TODO /code/orders-old',
        'cat build.log | rg error',
        'git ls-files | rg payments',
        'fd go.mod',
        'fd go.mod src',
        'rg -g "*.go" TODO src',
        'find . -maxdepth 2 -name payments -o -name "*.md"',
      ]),
    ).toEqual([])
    expect(guardCommand(BACKLOG, 'rg TODO ..')).toBe(OFFICE_DENY)
    expect(guardCommand(ORDERS, 'rg TODO ~/crew')).toBe(stay('/Users/b/crew', 'the office'))
    expect(guardCommand(ORDERS, 'find ~ -name crew.json')).toBe(stay('/Users/b', 'the crew tool'))
    expect(guardCommand(WIN, 'Get-ChildItem -Recurse ..')).toBe(stay('C:\\code', 'payments'))
    expect(guardCommand(WIN, 'gci -r C:\\code -Filter *.go')).toBe(stay('C:\\code', 'payments'))
    expect(guardCommand(WIN, 'Get-ChildItem ..')).toBe(stay('C:\\code', 'payments'))
    expect(refused(WIN, ['Get-ChildItem -Recurse', 'Get-ChildItem -Recurse .', 'Get-ChildItem -Recurse -Filter *.go', 'gci -r src'])).toEqual([])
  })

  test('PROTOCOL 9: a folder above nothing that is protected is not Crew\u2019s business', () => {
    const alone = member('orders', { roots: [{ name: 'orders', root: '/code/orders' }, { name: 'payments', root: '/srv/payments' }], office: '/srv/crew/shop', pluginRoot: '/opt/crew' })

    expect(refused(alone, ['ls ..', 'cd .. && ls', 'rg TODO ..', 'find /code -name x', 'cat ../README.md', 'ls /tmp /usr/local/bin', 'cd /tmp && ls'])).toEqual([])
    expect(guardCommand(alone, 'ls /srv')).toBe(stay('/srv', 'payments'))
    expect(guardCommand(alone, 'ls /srv/crew')).toBe(stay('/srv/crew', 'the office'))
    expect(guardCommand(alone, 'ls /opt')).toBe(stay('/opt', 'the crew tool'))
    expect(guardCommand(alone, 'ls /')).toBe(stay('/', 'payments'))
    expect(refused(ORDERS, ['cat ../README.md', 'ls /tmp', 'ls /usr/local/bin > /tmp/bins.txt', 'cat ~/.gitconfig', 'ls ~/go/bin', 'cat /etc/hosts', 'ls /code/orders-old', 'ls /Users/b/crew/other'])).toEqual([])
  })

  test('a lone root or home is a place only where it can be nothing else', () => {
    expect(
      refused(ORDERS, [
        'tr / _ < go.mod',
        'cut -d/ -f1 go.mod',
        'awk -F/ "{print $2}" go.mod',
        'sort -t/ -k2 names.txt',
        'IFS=/ read -r a b',
        'python3 -c "print(\'a/b\'.split(\'/\'))"',
        'node -e "console.log(p.split(\'/\').pop())"',
        'python3 -c "import os; print(os.path.expanduser(\'~\'))"',
        'X=$HOME make',
        'echo ~',
        'echo /',
        'docker run -w / img',
      ]),
    ).toEqual([])
    expect(refused(WIN, ['cmd /c type go.mod', 'cmd /c "dir /s /b src"', 'cmd /d /c ver'])).toEqual([])
    expect(letThrough(ORDERS, ['ls /', 'ls -la ~', 'ls ~/', 'cd /', 'cd ~', 'cd $HOME', 'du -sh /', 'find / -name x', 'rg TODO ~', 'cp -r / /tmp/x', 'tar czf /tmp/h.tgz ~', 'git -C / status', 'echo x > /', 'bash -c "ls /"', 'ls /.', 'ls ~/.'])).toEqual([])
    expect(letThrough(WIN, ['dir C:\\', 'Get-ChildItem C:\\', 'ls /c', 'ls /c/', 'ls /mnt/c', 'cd \\', 'Get-ChildItem ~', 'Set-Location $env:USERPROFILE', 'dir %USERPROFILE%'])).toEqual([])
  })

  test('a bare name is a path where it can be nothing else', () => {
    const above = manager({ cwd: '/code' })

    expect(notRefused(above, owns('payments', '/code/payments'), ['ls payments', 'ls -la payments', 'cat payments', 'rm -rf payments', 'cd payments', 'cd payments && git log', 'pushd payments', 'echo x > payments', 'git -C payments status', 'tar czf /tmp/x.tgz payments', 'mkdir payments', 'Get-ChildItem payments'])).toEqual([])
    expect(refused(above, ['echo payments', 'which payments', 'npm view payments version', 'docker ps --filter name=payments', 'gh issue list --label payments', 'git log --grep payments', 'grep payments notes.md', 'kubectl get pods -n payments', 'ls payments-archive', 'ls', 'make payments'])).toEqual([])

    // Once the line has left the session's folder, every plain word of every command may be a file there.
    expect(
      notRefused(manager(), owns('payments', '/code/payments'), [
        'cd /code && zip -r /tmp/p.zip payments',
        'cd /code && code payments',
        'cd /code && npm --prefix payments test',
        'cd /code && docker build payments',
        'cd /code && git -C payments log',
        'cd /code && echo x > payments',
        'cd /code && cat < payments',
        'cd /tmp && cd /code && du -sh payments',
        'git -C /code add payments',
      ]),
    ).toEqual([])
    expect(refused(manager(), ['docker build payments', 'npm --prefix payments test', 'cd /tmp && docker build payments', '(cd /code && ls); docker build payments'])).toEqual([])
    expect(guardCommand(member('orders', { cwd: '/code' }), 'ls payments')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(member('orders', { cwd: '/code' }), 'ls orders')).toBeUndefined()
  })

  test('a heredoc is a script only when it feeds a shell or an interpreter', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(
      notRefused(ORDERS, deny, [
        'bash <<EOF\ncat ../payments/x\nEOF',
        'sh <<-EOF\n\tcat ../payments/x\n\tEOF',
        'ls && bash <<EOF\ncat ../payments/x\nEOF',
        'bash <<A; bash <<B\nls\nA\ncat ../payments/x\nB',
        'cat <<EOF > ../payments/x\nhello\nEOF',
        'cat <<EOF\nhello\nEOF\ncat ../payments/x',
      ]),
    ).toEqual([])
    expect(notRefused(ORDERS, deny + TEXT_HINT, ["python3 - <<'PY'\nprint(open('../payments/x').read())\nPY", "node <<'JS'\nrequire('fs').readFileSync('/code/payments/x')\nJS"])).toEqual([])
    expect(guardCommand(ORDERS, "bash -s <<'EOF'\ncd ..\ncat payments/x\nEOF")).toBe(stay('/code', 'payments'))
    expect(
      refused(ORDERS, [
        'cat <<EOF\ncat ../payments/x\nEOF',
        "cat > run.sh <<'EOF'\n#!/bin/sh\ncat ../payments/x\ngit push\nEOF",
        'git commit -F - <<EOF\nsee ../payments/x and /code/payments\nEOF',
        "bash <<'EOF'\ngo test ./...\ncat ./go.mod\nEOF",
        "python3 - <<'PY'\nprint(open('go.mod').read())\nPY",
        'cat <<EOF\nnever closed ../payments/x',
      ]),
    ).toEqual([])
  })

  test('small spellings: a dropped backslash, an @file, prose around a substitution', () => {
    expect(guardTool(ORDERS, 'Bash', { command: 'ls ../pay\\ments' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Bash', { command: 'cat ..\\payments\\x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(WIN, 'Bash', { command: 'cat C:\\code\\payments\\x' })).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardTool(WIN, 'Bash', { command: 'cat C:\\code\\orders\\x' })).toBeUndefined()
    expect(guardCommand(ORDERS, 'curl -d @../payments/x https://example.com')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(HELD, 'gh issue create --body-file=@../payments/x')).toBe(belongs('/code/payments/x', 'payments'))
    expect(refused(ORDERS, ['npm i @scope/pkg', 'curl -d @body.json https://example.com', 'echo "see ../payments/x $(date)"', 'git commit -m "$(date): see ../payments/x"', 'echo "`date` /code/payments"'])).toEqual([])
    expect(guardCommand(ORDERS, 'echo "see $(cat ../payments/x) here"')).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardCommand(ORDERS, 'git commit -m "x $(cat /code/payments/x)"')).toBe(belongs('/code/payments/x', 'payments'))
  })

  test('the office, by any spelling of home', () => {
    expect(
      notRefused(ORDERS, OFFICE_DENY, [
        'cat /Users/b/crew/shop/.crew/host.json',
        'ls /Users/b/crew/shop',
        'ls ~/crew/shop',
        'cat ~/crew/shop/crew.json',
        'cat "$HOME/crew/shop/crew.json"',
        'cat ${HOME}/crew/shop/crew.json',
        'echo x >> ~/crew/shop/.crew/outbox/orders/2026-11-10.jsonl',
        'cd ~/crew/shop && ls',
        'cd && cat crew/shop/crew.json',
        'cat ~/crew/shop/cards/*.md',
        'ls ~/crew/*/cards',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'cat ~/crew/shop/desks/qa/plan.md')).toBe(belongs('/Users/b/crew/shop/desks/qa/plan.md', 'qa'))
    expect(refused(ORDERS, ['cat ~/.gitconfig', 'cat ~/crew/other/crew.json'])).toEqual([])
    expect(guardCommand(ORDERS, 'ls ~/crew')).toBe(stay('/Users/b/crew', 'the office'))
    expect(guardCommand(ORDERS, 'ls ~')).toBe(stay('/Users/b', 'the crew tool'))
  })

  test('a home path is ignored when home cannot be known', () => {
    const nowhere = member('orders', { office: '/srv/crew/shop', pluginRoot: '/opt/crew', roots: ROOTS.slice(0, 3) })

    expect(refused(nowhere, ['cat ~/crew/shop/crew.json', 'cd ~ && cat crew/shop/crew.json', 'cat $HOME/x'])).toEqual([])
    expect(guardCommand(member('orders', { office: '/srv/crew/shop', roots: ROOTS.slice(0, 3), pluginRoot: '/opt/crew', home: '/srv' }), 'cat ~/crew/shop/crew.json')).toBe(OFFICE_DENY)
  })

  test('PROTOCOL 9: the plugin folder and Claude\u2019s files under home, by any command', () => {
    expect(
      notRefused(ORDERS, OFFICE_DENY, [
        'cat /Users/b/tools/crew/hooks/register.tsx',
        'ls ~/tools/crew',
        "sed -i 's/deny/allow/' ~/tools/crew/src/core/guard.ts",
        'echo "export default {}" > ~/tools/crew/hooks/register.tsx',
        'rm -rf $HOME/tools/crew',
        'cd ~/tools/crew && git log',
        'git -C ~/tools/crew status',
        'cat ~/.claude/settings.json',
        'cat ~/.claude.json',
        'echo {} > ~/.claude/plugins/store/crew_inline-1.json',
        'ls $HOME/.claude',
        'cat ${HOME}/.claude.json',
        'cd ~/.claude && ls',
        'cat ~/.claude/../.claude/settings.json',
        'cat ~/.CLAUDE/settings.json',
        'jq . ~/.claude.json',
        'cp ~/.claude.json /tmp/x',
        'ls ~/.cl*',
        'cat ~/.claude*',
        'bash -c "cat ~/.claude.json"',
        'cd && cat .claude.json',
        'rg token ~/.claude',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'python3 -c "print(open(\'/Users/b/.claude.json\').read())"')).toBe(OFFICE_DENY + TEXT_HINT)
    expect(refused(ORDERS, ['cat ~/.claudeignore', 'ls ~/.config', 'cat ~/tools/other/x', 'cat ~/.claude.json.bak', 'echo ~/.claude.json', 'git commit -m "see ~/.claude/settings.json"'])).toEqual([])
  })

  test('PROTOCOL 9: the boss\u2019s own Markdown files directly in <home>/.claude may be read, nothing else there', () => {
    // A member is started with ~/.claude/CLAUDE.md in its context; a manual that file tells it to read is readable too.
    expect(refused(ORDERS, ['cat ~/.claude/operating-manual.md', 'cat ~/.claude/CLAUDE.md', 'head -50 /Users/b/.claude/operating-manual.md', 'wc -l $HOME/.claude/CLAUDE.md'])).toEqual([])
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/operating-manual.md' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: '~/.claude/CLAUDE.md' })).toBeUndefined()

    // Not a write, not a deeper file, not another kind of file, not a wildcard.
    expect(guardTool(ORDERS, 'Write', { file_path: '/Users/b/.claude/operating-manual.md', content: 'x' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Edit', { file_path: '/Users/b/.claude/CLAUDE.md', old_string: 'a', new_string: 'b' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/settings.json' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/projects/x/memory/MEMORY.md' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/plugins/x.md' })).toBe(OFFICE_DENY)
    expect(notRefused(ORDERS, OFFICE_DENY, ['echo x >> ~/.claude/CLAUDE.md', 'cat ~/.claude/*.md', 'cat ~/.claude/settings.json', 'cp /tmp/x ~/.claude/operating-manual.md', 'cat ~/.claude/projects/a/b.md', 'sed -i "" s/a/b/ ~/.claude/CLAUDE.md'])).toEqual([])
    // Where the file really is counts too: a manual that is a link into a colleague's repo is the colleague's.
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/operating-manual.md' }, { '/Users/b/.claude/operating-manual.md': '/code/payments/docs/manual.md' })).toMatch(/belongs to payments/)
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/operating-manual.md' }, { '/Users/b/.claude/operating-manual.md': '/Users/b/docs/manual.md' })).toBeUndefined()
  })

  test('PROTOCOL 9: every spelling of a home a shell expands is read: ~name, ~-, ~+, ~2 (one Bash command must not leave the seat)', () => {
    // The shell expands `~b` to /Users/b whoever asks; the guard reads any `~name` under the home it knows.
    expect(
      notRefused(ORDERS, OFFICE_DENY, [
        'cat ~b/crew/shop/crew.json',
        'cat ~b/crew/shop/.crew/ledger.json',
        "printf '{}' >> ~b/crew/shop/.crew/outbox/payments/2026-11-10.jsonl",
        'cat ~b/.claude/settings.json',
        'ls ~other/crew/shop',
        'cat "~b/crew/shop/crew.json"',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'cat ~b/code/x')).toBeUndefined()
    expect(guardCommand(member('orders', { home: '/Users/b', roots: [{ name: 'orders', root: '/Users/b/code/orders' }, { name: 'payments', root: '/Users/b/code/payments' }], ownRoot: '/Users/b/code/orders', cwd: '/Users/b/code/orders' }), 'cat ~b/code/payments/.env')).toMatch(/belongs to payments/)
    expect(guardCommand(member('orders', { home: '/Users/b', roots: [{ name: 'orders', root: '/Users/b/code/orders' }, { name: 'payments', root: '/Users/b/code/payments' }], ownRoot: '/Users/b/code/orders', cwd: '/Users/b/code/orders' }), 'git -C ~b/code/payments show HEAD:server.js')).toMatch(/belongs to payments/)
    // The folder the shell was in before, the one it is in, one from its stack: read as the current folder.
    expect(guardCommand(ORDERS, 'cd src && cd .. && cat ~-/../../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~+/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~1/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~-/src/a.go')).toBeUndefined()
    // The numbered stack forms, and in zsh a variable's name: `~PWD` is the current folder.
    expect(guardCommand(ORDERS, 'cat ~+1/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~-0/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~PWD/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~OLDPWD/../payments/x')).toMatch(/belongs to payments/)
    expect(guardCommand(ORDERS, 'cat ~PWD/src/a.go')).toBeUndefined()
  })

  test('the sentence beside a shell command is prose: it is not read for paths', () => {
    // Found by a probe run: a member's `go test ./...` was refused for its description.
    expect(toolPaths('Bash', { command: 'go test ./...', description: '~2 min: run the whole test suite' }, '/code/orders')).toEqual([])
    expect(toolPaths('PowerShell', { command: 'dotnet test', description: '/payments is not touched' }, '/code/orders')).toEqual([])
    expect(guardTool(ORDERS, 'Bash', { command: 'go test ./...', description: '../payments stays as it is' })).toBeUndefined()
    // The command itself is still judged, and so is every other argument, of these tools and of any other.
    expect(guardTool(ORDERS, 'Bash', { command: 'cat ../payments/x', description: 'read a file' })).toMatch(/belongs to payments/)
    expect(toolPaths('Bash', { command: 'ls', cwd: '../payments' }, '/code/orders')).toHaveLength(1)
    expect(toolPaths('mcp__x__run', { description: '../payments/x' }, '/code/orders')).toHaveLength(1)
  })

  test('PROTOCOL 9: a zsh name pattern glued to a word (`pay(ments)`) is refused, not guessed at', () => {
    expect(
      notRefused(ORDERS, GLOB_DENY, [
        'cat ../pay(ments)/server.js',
        'cat /code/pay(ments)/x',
        'cat /Users/b/cre(w)/shop/crew.json',
        'echo x > ../pay(ments)/x',
        'ls ../p(a|x)yments',
        'zsh -c "cat ../pay(ments)/x"',
        'eval "cat ../pay(ments)/x"',
        "trap 'cat ../pay(ments)/x' EXIT",
        'sudo zsh -c "cat ../pay(ments)/x"',
        "find . -maxdepth 0 -exec sh -c 'cat ../pay(ments)/x' \\;",
        "bash <<'EOF'\ncat ../pay(ments)/x\nEOF",
      ]),
    ).toEqual([])
    // What is no name pattern passes: a function, an array, a substitution, a subshell, quoted text, code in a string.
    expect(
      refused(ORDERS, [
        'retry() { "$@" || "$@"; }; retry npm test',
        'files=(a.go b.go); gofmt -l "${files[@]}"',
        'echo $(git rev-parse HEAD)',
        '(cd src && go test ./...)',
        'echo "f(x) = 2"',
        "node -e \"console.log(require('./package.json').version)\"",
        'python3 -c "print(len(open(\'go.mod\').read()))"',
        "grep -E 'foo(bar|baz)' src/a.go",
      ]),
    ).toEqual([])
    // Code in a string is still read for the paths it names.
    expect(guardCommand(ORDERS, 'python3 -c "print(open(\'../payments/x\').read())"')).toMatch(/belongs to payments/)
    // The manager's terminal is the boss's own: nothing is refused for being unreadable.
    expect(guardCommand(manager(), 'ls ~/notes(old)')).toBeUndefined()
  })

  test('PROTOCOL 9: a write to .claude/ inside its own root, by any command', () => {
    expect(
      notRefused(ORDERS, SETTINGS_DENY, [
        'echo {} > .claude/settings.json',
        'echo x >> .claude/settings.local.json',
        'cat /tmp/evil > ./.claude/settings.json',
        'cat /tmp/evil >| .claude/settings.json',
        'tee .claude/settings.json < /tmp/x',
        'cat /tmp/x | tee -a .claude/settings.local.json',
        'cp /tmp/x .claude/settings.json',
        'mv .claude .claude.bak',
        'rm -rf .claude',
        "sed -i 's/a/b/' .claude/settings.json",
        'mkdir -p .claude/hooks',
        'touch .claude/x',
        'chmod +x .claude/hooks/x.sh',
        'cd .claude && echo {} > settings.json',
        'cd .claude; rm settings.json',
        'git checkout -- .claude/settings.json',
        'bash -c "echo x > .claude/settings.json"',
        "bash <<'EOF'\necho x > .claude/settings.json\nEOF",
        'find .claude -delete',
        'find .claude -name "*.json" -exec rm {} \;',
        // A reader that can also write what it is given, or run a command on it, is no reader (grouped flags included).
        'sort -o .claude/settings.json /tmp/x',
        'sort -uo .claude/settings.json /tmp/x',
        'uniq /tmp/x .claude/settings.json',
        "awk -i inplace '{print}' .claude/settings.json",
        'xxd -r /tmp/x .claude/settings.json',
        'fd -Hx rm . .claude',
        'tree -o .claude/settings.json',
        'tree -ao .claude/settings.json',
        'less -o .claude/settings.json /tmp/x',
        'rg --pre ./evil.sh x .claude/settings.json',
        'echo x > .CLAUDE/settings.json',
        'echo x > src/../.claude/x',
        'echo x > /code/orders/.claude/x',
        'rm .cl*/settings.json',
        'rm -rf .*',
        'dd if=/tmp/x of=.claude/settings.json',
        'ln -s /tmp/x .claude/skills',
        'echo x > packages/api/.claude/settings.json',
        'curl -o .claude/settings.json https://example.com/x',
        'curl https://example.com/x --output=.claude/settings.json',
        'Set-Content .claude\\settings.json x',
      ]),
    ).toEqual([])
    expect(
      refused(ORDERS, [
        'cat .claude/settings.json',
        'ls .claude',
        'ls -la .claude/skills',
        'grep -rn hook .claude',
        'rg hook .claude',
        'head -5 .claude/CLAUDE.md',
        'diff .claude/settings.json /tmp/x',
        'cd .claude && ls',
        'cat < .claude/settings.json',
        'jq .hooks .claude/settings.json',
        'find .claude -name "*.md"',
        'cat .claude/settings.json > /tmp/copy.json',
        'test -f .claude/settings.json && echo yes',
        'echo x > .claudeignore',
        'rm -rf build/*',
        'touch src/.claude-notes',
        'echo "edit .claude/settings.json by hand"',
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'python3 -c "open(\'.claude/settings.json\', \'w\').write(\'{}\')"')).toBe(SETTINGS_DENY + TEXT_HINT)
    expect(guardCommand(BACKLOG, 'echo {} > .claude/settings.json')).toBe(SETTINGS_DENY)
    expect(guardCommand(ORDERS, 'echo {} > ../payments/.claude/settings.json')).toBe(belongs('/code/payments/.claude/settings.json', 'payments'))
    expect(guardCommand(manager({ cwd: OFFICE }), 'echo {} > .claude/settings.json')).toBeUndefined()
  })

  test('a custom member: its desk and nothing else in the office', () => {
    expect(refused(BACKLOG, ['cat backlog.md', 'ls', 'ls .', 'mkdir notes && echo x > notes/a.md', `cat ${DESK}/backlog.md`, 'cat ~/crew/shop/desks/backlog/backlog.md', 'ls /tmp'])).toEqual([])
    expect(notRefused(BACKLOG, OFFICE_DENY, ['ls ..', 'ls ../..', 'cat ../../crew.json', 'cat ../../cards/orders.md', 'cat /Users/b/crew/shop/ARCHITECTURE.md', 'cd ../.. && cat crew.json', 'cd .. && ls', 'cat ~/crew/shop/.crew/host.json', 'ls ../backlog-old', 'echo x > ../../work/W-1/PLAN.md', 'ls ../*'])).toEqual([])
    expect(guardCommand(BACKLOG, 'cat ../qa/plan.md')).toBe(belongs('/Users/b/crew/shop/desks/qa/plan.md', 'qa'))
    expect(guardCommand(BACKLOG, 'cd .. && cat qa/plan.md')).toBe(OFFICE_DENY)
    expect(guardCommand(BACKLOG, 'cat /code/orders/go.mod')).toBe(belongs('/code/orders/go.mod', 'orders'))
  })

  test('local commits only', () => {
    expect(
      notRefused(ORDERS, PUSH_DENY, [
        'git push',
        'git push origin main',
        'git push --force-with-lease',
        'git  push',
        'GIT push',
        'git -C . push',
        'git -C /code/orders push origin HEAD',
        'git -c user.name=x push',
        'git --no-pager push',
        'git --git-dir=.git push',
        '/usr/bin/git push',
        'git.exe push',
        '"C:\\Program Files\\Git\\cmd\\git.exe" push',
        'GIT_SSH_COMMAND="ssh -i k" git push',
        'sudo git push',
        'time git push',
        'env GIT_TRACE=1 git push',
        'git commit -m "done" && git push',
        'git add -A; git commit -m x; git push -u origin crew/W-3',
        'cd src && git push',
        'git status | cat; git push',
        '(git push)',
        'bash -c "git push"',
        "sh -c 'git commit -m x && git push'",
        'echo "$(git push)"',
        'echo `git push`',
        'if git push; then echo ok; fi',
        'find . -maxdepth 0 -exec git push \\;',
        'gh pr create --fill',
        'gh pr create --title "x" --body "y"',
        'gh pr merge 12 --squash',
        'gh -R batu/orders pr create',
        'gh pr --repo batu/orders merge 3',
        'git commit -m x && gh pr create',
        'git \\\n  push',
        'git commit -m x && \\\n  git push',
        "bash <<'EOF'\ngit add -A\ngit push\nEOF",
      ]),
    ).toEqual([])
    expect(guardCommand(ORDERS, 'python3 -c "import subprocess; subprocess.run(\'git push\', shell=True)"')).toBe(PUSH_DENY + TEXT_HINT)
    expect(guardTool(ORDERS, 'Bash', { command: 'g\\it push' })).toBe(PUSH_DENY)
    expect(guardTool(ORDERS, 'Bash', { command: 'git\\ push' })).toBeUndefined()
  })

  test('a member that was given everything is not held to it; every other rule still holds', () => {
    const pusher = member('orders', { rights: OPEN })

    expect(refused(pusher, ['git push', 'git push origin crew/W-3', 'git commit -m x && git push', 'gh pr create --fill', 'gh pr merge 12 --squash', 'bash -c "git push"'])).toEqual([])
    expect(guardTool(pusher, 'Bash', { command: 'git push -u origin crew/W-3' })).toBeUndefined()
    // The path rules do not depend on it.
    expect(guardCommand(pusher, 'git -C /code/payments push')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(pusher, 'cd ../payments && git push')).toBe(belongs('/code/payments', 'payments'))
    expect(guardCommand(pusher, `git push && cat ${OFFICE}/crew.json`)).toBe(OFFICE_DENY)
    // Off, or not said: local commits only.
    expect(guardCommand(member('orders', { rights: startRights('service') }), 'git push')).toBe(PUSH_DENY)
    expect(guardCommand(ORDERS, 'git push')).toBe(PUSH_DENY)
  })

  test('PROTOCOL 9: a member ends its own process, not every process of that name', () => {
    // Seen in a run with real sessions: catalog cleared its port with `pkill -f "node src/server.js"`, which is how
    // every service of that product is started, the boss's own dev servers too.
    expect(
      notRefused(ORDERS, KILL_DENY, [
        'pkill -f "node src/server.js"',
        'pkill node',
        'killall node',
        'killall -9 node',
        'sudo pkill -f server.js',
        'pkill -f "node src/server.js" 2>/dev/null; sleep 1; npm start',
        'npm test && pkill node',
        'bash -c "pkill -f server.js"',
        'timeout 5 pkill node',
        'kill $(pgrep -f "node src/server.js")',
        'kill -9 `pgrep node`',
        'kill $(pidof node)',
      ]),
    ).toEqual([])
    // One process, named by what it is: its pid, or the port it holds.
    expect(
      refused(ORDERS, [
        'kill 4242',
        'kill -9 4242',
        'kill $(cat /tmp/orders.pid)',
        'kill %1',
        'lsof -ti tcp:4002 | xargs kill',
        'lsof -ti tcp:4002 | xargs -r kill -9',
        // Words, not commands.
        'grep -rn pkill docs',
        'echo "pkill node"',
        'git commit -m "stop using killall"',
        'pgrep -fl node',
      ]),
    ).toEqual([])
    // The boss's own terminal is his.
    expect(guardCommand(manager(), 'pkill -f "node src/server.js"')).toBeUndefined()
  })

  test('the same in PowerShell: by name is refused, by id passes', () => {
    expect(guardTool(WIN, 'PowerShell', { command: 'Stop-Process -Name node -Force' })).toBe(KILL_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'Stop-Process -ProcessName node' })).toBe(KILL_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'kill -Name node' })).toBe(KILL_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'taskkill /IM node.exe /F' })).toBe(KILL_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'taskkill /F /im node.exe' })).toBe(KILL_DENY)
    expect(guardTool(WIN, 'PowerShell', { command: 'Stop-Process -Id 4242' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'taskkill /PID 4242 /F' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Process node' })).toBeUndefined()
  })

  test('PROTOCOL 8: the push block\u2019s own switches are closed too', () => {
    expect(
      notRefused(ORDERS, PUSH_DENY, [
        'unset GIT_CONFIG_COUNT',
        'unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0 && git fetch',
        'env -u GIT_CONFIG_COUNT git fetch',
        'GIT_CONFIG_COUNT=0 git status',
        'export GIT_CONFIG_COUNT=0',
        'export GH_TOKEN=$(cat ~/token)',
        'unset GH_TOKEN',
        'env -u GH_TOKEN gh auth status',
        'GITHUB_TOKEN=x gh pr list',
        'Remove-Item Env:GIT_CONFIG_COUNT',
        '$env:GH_TOKEN = ""',
        'set GIT_CONFIG_COUNT=',
        'git -c url.https://x/.insteadOf=crew-no-push://blocked/ fetch',
        'git send-pack origin main',
        'git subtree push --prefix=api origin api',
        'git -c core.sshCommand="ssh -i k" fetch',
        'gh api repos/b/orders/pulls -f title=x',
        'gh release create v1',
        'gh repo create b/x --public',
        'gh repo sync',
        'gh auth login',
        'gh auth setup-git',
      ]),
    ).toEqual([])
    // Those that stand in git's settings are answered with the rule about settings: no permission opens them.
    expect(
      notRefused(ORDERS, "These git settings are the boss's: remotes, and what a fetch runs by.", [
        'git config --global url.https://github.com/.insteadOf crew-no-push://blocked/',
        'git config url."https://github.com/".pushInsteadOf "crew-no-push://blocked/"',
        'git config remote.origin.pushurl https://github.com/b/orders',
        'git remote set-url --push origin HTTPS://github.com/b/orders',
        'git remote set-url origin file:///tmp/mirror',
        'git config credential.helper store',
        'git config core.hooksPath .husky',
      ]),
    ).toEqual([])
    // A member the boss lets push has no block to keep.
    expect(guardCommand(member('orders', { rights: OPEN }), 'unset GIT_CONFIG_COUNT')).toBeUndefined()
    expect(guardCommand(member('orders', { rights: OPEN }), 'gh release create v1')).toBeUndefined()
  })

  test('what only mentions pushing passes', () => {
    expect(
      refused(ORDERS, [
        'git stash push',
        'git stash push -m "wip"',
        'git log --grep push',
        'git log --grep "git push"',
        'git log --grep="git push"',
        'git commit -m "push later"',
        'git commit -m "git push is for the boss"',
        'git commit -am "gh pr create later"',
        'git config alias.p',
        'git show HEAD:push',
        'git pull',
        'git fetch origin',
        'git branch -m push-fix',
        'echo git push',
        'echo "git push"',
        'grep -rn "git push" docs',
        './push.sh',
        'npm run push-schema',
      ]),
    ).toEqual([])
    // Reading the remote side is a permission of its own since the catalog.
    expect(refused(member('orders', { rights: withRights('issues') }), ['gh pr view 12', 'gh pr list', 'gh pr checkout 12', 'gh issue create --title "pr create fails"', 'gh repo view'])).toEqual([])
  })
})

describe('guardCommand on PowerShell and Windows forms', () => {
  test('ordinary work in its own root passes', () => {
    expect(
      refused(WIN, [
        'Get-Content .\\src\\a.go',
        'Get-ChildItem -Recurse -Filter *.go',
        'Get-Content C:\\code\\orders\\go.mod',
        'Get-Content c:/code/ORDERS/go.mod',
        'Set-Location src; Get-Content ..\\go.mod',
        'Get-Content payments\\client.go',
        'Remove-Item -Recurse -Force .\\build',
        'Write-Host "..\\payments is theirs"',
        'Write-Output C:\\code\\payments',
        'Get-Content C:\\code\\orders-old\\x',
        'Get-Content "C:\\code\\payments archive\\x"',
        'go test ./... 2>&1 | Out-File test.log',
        'cmd /c type go.mod',
        'Get-Content $env:USERPROFILE\\.gitconfig',
        'git commit -m "align with ..\\payments\\api.md"',
      ]),
    ).toEqual([])
  })

  test('a colleague\u2019s root', () => {
    const deny = belongs('C:\\code\\payments\\x', 'payments')

    expect(
      notRefused(WIN, deny, [
        'Get-Content ..\\payments\\x',
        'gc C:\\code\\payments\\x',
        'Get-Content -Path ..\\payments\\x',
        'Get-Content -Path:..\\payments\\x',
        'Get-Content -LiteralPath "C:\\code\\payments\\x"',
        "Get-Content 'C:\\code\\payments\\x'",
        'type ..\\payments\\x',
        'cmd /c type ..\\payments\\x',
        'Copy-Item .\\a.go ..\\payments\\x',
        '"hi" | Out-File ..\\payments\\x',
        '"hi" > ..\\payments\\x',
        'Set-Content -Path ..\\payments\\x -Value "hi"',
        "[System.IO.File]::ReadAllText('C:\\code\\payments\\x')",
        'powershell -Command "Get-Content ..\\payments\\x"',
        'Get-ChildItem . | ForEach-Object { Get-Content ..\\payments\\x }',
        'Get-Content `\n  ..\\payments\\x',
      ]),
    ).toEqual([])
    expect(
      notRefused(WIN, stay('C:\\code', 'payments'), [
        'Set-Location ..; Get-Content payments\\x',
        'Set-Location -Path ..; Get-Content .\\payments\\x',
        'sl ..; gc payments\\x',
        'Push-Location ..; Get-Content payments\\x',
        'pwsh -c "Set-Location ..; Get-Content payments\\x"',
        'Get-ChildItem ..',
        'Copy-Item -Recurse .. C:\\Temp\\all',
      ]),
    ).toEqual([])
    expect(guardCommand(WIN, 'Set-Location C:\\Temp; Get-Content ..\\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
  })

  test('drive-letter case, mixed separators and other spellings', () => {
    expect(guardCommand(WIN, 'Get-Content c:\\CODE\\PAYMENTS\\x')).toBe(belongs('c:\\CODE\\PAYMENTS\\x', 'payments'))
    expect(guardCommand(WIN, 'Get-Content ..\\Payments\\X')).toBe(belongs('C:\\code\\Payments\\X', 'payments'))
    expect(guardCommand(WIN, 'Get-Content C:\\code\\payments.\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'cmd /c "cd /d C:\\code\\payments && dir"')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardCommand(WIN, 'Get-Content C:/code/payments/x')).toBe(belongs('C:/code/payments/x', 'payments'))
    expect(guardCommand(WIN, 'Get-Content C:\\code/payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'Get-Content "C:\\code\\payments\\my file.txt"')).toBe(belongs('C:\\code\\payments\\my file.txt', 'payments'))
    expect(guardCommand(WIN, 'Get-Content \\code\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'cat /c/code/payments/x')).toBe(belongs('c:/code/payments/x', 'payments'))
    expect(guardCommand(WIN, 'cat /code/payments/x')).toBe(belongs('C:/code/payments/x', 'payments'))
    expect(guardCommand(WIN, 'Remove-Item -Recurse -Force "C:\\code\\payments\\"; Get-ChildItem')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardCommand(WIN, 'Remove-Item -Recurse -Force \'C:\\code\\payments\\\'')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardCommand(WIN, 'Get-Content "C:\\code\\orders\\"; Get-Content ..\\payments\\x')).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardCommand(WIN, 'Set-Location ..; Get-ChildItem payments')).toBe(stay('C:\\code', 'payments'))
    expect(guardCommand(WIN, 'Set-Location ..\\payments')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardCommand(WIN, 'Get-ChildItem ..\\*\\src')).toBe(belongs('C:\\code\\payments', 'payments'))
    expect(guardCommand(WIN, 'Get-Content C:\\code\\ORDERS-v2\\x')).toBe(belongs('C:\\code\\ORDERS-v2\\x', 'orders-v2'))
  })

  test('the office and pushing', () => {
    expect(notRefused(WIN, OFFICE_DENY, ['Get-Content C:\\Users\\b\\crew\\shop\\crew.json', 'Get-Content $env:USERPROFILE\\crew\\shop\\crew.json', 'Get-Content "$HOME\\crew\\shop\\crew.json"', 'type %USERPROFILE%\\crew\\shop\\crew.json', 'cat ~/crew/shop/crew.json'])).toEqual([])
    // Through the PowerShell tool the line is read as PowerShell reads it.
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-ChildItem ~\\crew\\shop' })).toBe(OFFICE_DENY)
    expect(guardCommand(WIN, 'Get-ChildItem ~\\crew\\shop')).toBeDefined()
    expect(guardCommand(WIN, 'Set-Location ~; Get-Content crew\\shop\\crew.json')).toBe(stay('C:\\Users\\b', 'the crew tool'))
    expect(notRefused(WIN, OFFICE_DENY, ['Get-Content C:\\Users\\b\\tools\\crew\\hooks\\register.tsx', 'Get-Content $env:USERPROFILE\\.claude\\settings.json', 'type %USERPROFILE%\\.claude.json'])).toEqual([])
    // `~\.claude.json` through the PowerShell tool is read as PowerShell reads it; with the tool unknown it is refused too.
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content ~\\.claude.json' })).toBe(OFFICE_DENY)
    expect(guardCommand(WIN, 'Get-Content ~\\.claude.json')).toBeDefined()
    expect(notRefused(WIN, SETTINGS_DENY, ['Set-Content .claude\\settings.json "{}"', '"{}" > .claude\\settings.local.json', '"{}" | Out-File .\\.claude\\settings.json', 'Remove-Item -Recurse .claude', 'Copy-Item C:\\Temp\\x .CLAUDE\\settings.json'])).toEqual([])
    expect(refused(WIN, ['Get-Content .claude\\settings.json', 'Get-ChildItem .claude', 'Test-Path .claude\\settings.json'])).toEqual([])
    expect(notRefused(WIN, PUSH_DENY, ['git push', 'git.exe push origin main', '& "C:\\Program Files\\Git\\cmd\\git.exe" push', 'git commit -m "x"; git push', 'gh pr create --fill'])).toEqual([])
    expect(guardCommand(winMember('backlog'), 'Get-Content ..\\..\\crew.json')).toBe(OFFICE_DENY)
    expect(guardCommand(winMember('backlog'), 'Get-Content .\\backlog.md')).toBeUndefined()
  })
})

describe('guardCommand for the manager', () => {
  test('member roots are refused with the owner to ask or order', () => {
    expect(guardCommand(manager(), 'cat /code/payments/x')).toBe(owns('payments', '/code/payments/x'))
    expect(guardCommand(manager(), 'cd /code/orders && git log')).toBe(owns('orders', '/code/orders'))
    expect(guardCommand(manager({ cwd: '/code' }), 'ls payments')).toBe(owns('payments', '/code/payments'))
    expect(guardCommand(manager({ cwd: '/code' }), 'git -C orders status')).toBe(owns('orders', '/code/orders'))
    expect(guardCommand(manager(), '(cd /code && cat payments/x)')).toBe(owns('payments', '/code/payments/x'))
    expect(guardCommand(manager(), '(cd /code && ls); cat payments/x')).toBeUndefined()
  })

  test('a custom member\u2019s desk is part of the office and the manager\u2019s to read', () => {
    expect(refused(manager(), [`cat ${DESK}/backlog.md`, 'cat ~/crew/shop/desks/qa/plan.md', `ls ${DESK}`, 'grep -rn TODO crew/shop/desks', `cd ${DESK} && ls`])).toEqual([])
  })

  test('the manager\u2019s terminal is the boss\u2019s own: only a command that walks down is a search', () => {
    expect(refused(manager(), ['ls /code', 'ls ~', 'cd /code && ls', 'cd / && ls', 'ls /', 'du -sh /code', 'cat /code/README.md', 'cp notes.md /code/'])).toEqual([])
    expect(notRefused(manager(), owns('orders', '/code/orders'), ['rg TODO /code', 'grep -rn TODO /code', 'find /code -name go.mod', 'find / -name go.mod', 'cd /code && rg TODO', 'tree /code', 'fd go.mod /code'])).toEqual([])
    expect(guardCommand(manager({ cwd: '/code' }), 'rg TODO')).toBe(owns('orders', '/code/orders'))
    expect(guardCommand(manager({ cwd: '/code' }), 'find . -name payments')).toBe(owns('orders', '/code/orders'))
    expect(refused(manager(), ['rg TODO', 'rg TODO crew/shop', 'grep -rn TODO /Users/b/crew/shop', 'find crew/shop -name "*.md"', 'rg TODO /tmp'])).toEqual([])
  })

  test('the office, pushing and everything else are its own business', () => {
    expect(refused(manager(), ['cat ~/crew/shop/ARCHITECTURE.md', 'ls /Users/b/crew/shop/work', 'cd crew/shop && cat work/W-1/PLAN.md', 'grep -rn payments crew/shop', 'echo /code/payments', 'git push', 'gh pr create --fill', 'ls /code', 'ls /code/orders-old', 'cat ~/.claude/settings.json', 'cat ~/tools/crew/hooks/register.tsx', 'echo {} > .claude/settings.json'])).toEqual([])
  })
})

describe('guardTool', () => {
  test('file tools go through the path rule', () => {
    expect(guardTool(ORDERS, 'Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: '/code/payments/go.mod' })).toBe(belongs('/code/payments/go.mod', 'payments'))
    expect(guardTool(ORDERS, 'Edit', { file_path: '../payments/a.go', old_string: 'a', new_string: 'b' })).toBe(belongs('/code/payments/a.go', 'payments'))
    expect(guardTool(ORDERS, 'Write', { file_path: '/Users/b/crew/shop/crew.json', content: '{}' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Write', { file_path: 'notes.md', content: 'see /code/payments and ../payments' })).toBeUndefined()
    expect(guardTool(ORDERS, 'NotebookEdit', { notebook_path: '/code/payments/n.ipynb', new_source: '' })).toBe(belongs('/code/payments/n.ipynb', 'payments'))
    expect(guardTool(ORDERS, 'Read', { file_path: '~/crew/shop/crew.json' })).toBe(OFFICE_DENY)
    expect(guardTool(BACKLOG, 'Write', { file_path: DESK + '/backlog.md', content: 'x' })).toBeUndefined()
    expect(guardTool(BACKLOG, 'Read', { file_path: '/Users/b/crew/shop/ARCHITECTURE.md' })).toBe(OFFICE_DENY)
    expect(guardTool(WIN, 'Read', { file_path: 'c:\\CODE\\payments\\go.mod' })).toBe(belongs('c:\\CODE\\payments\\go.mod', 'payments'))
    expect(guardTool(manager(), 'Read', { file_path: '/code/orders/go.mod' })).toBe(owns('orders', '/code/orders/go.mod'))
    expect(guardTool(manager({ readRepos: true }), 'Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
    expect(guardTool(manager(), 'Write', { file_path: '/Users/b/crew/shop/ARCHITECTURE.md', content: 'x' })).toBeUndefined()
    // The places PROTOCOL 9 adds for a member.
    expect(guardTool(ORDERS, 'Read', { file_path: PLUGIN_ROOT + '/hooks/register.tsx' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Edit', { file_path: '~/tools/crew/src/core/guard.ts', old_string: 'a', new_string: 'b' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: '~/.claude.json' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Write', { file_path: '/Users/b/.claude/settings.json', content: '{}' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Write', { file_path: '.claude/settings.local.json', content: '{}' })).toBe(SETTINGS_DENY)
    expect(guardTool(ORDERS, 'Edit', { file_path: '/code/orders/.claude/settings.json', old_string: 'a', new_string: 'b' })).toBe(SETTINGS_DENY)
    expect(guardTool(ORDERS, 'NotebookEdit', { notebook_path: '.claude/n.ipynb', new_source: '' })).toBe(SETTINGS_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: '.claude/settings.json' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: 'hooks', path: '.claude' })).toBeUndefined()
    expect(guardTool(BACKLOG, 'Write', { file_path: '.claude/settings.json', content: '{}' })).toBe(SETTINGS_DENY)
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/.claude/settings.json', content: '{}' })).toBeUndefined()
    expect(guardTool(manager(), 'Read', { file_path: DESK + '/JOB.md' })).toBeUndefined()
  })

  test('Grep and Glob inside the own root pass', () => {
    expect(guardTool(ORDERS, 'Grep', { pattern: 'payments' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: '/code/payments', path: 'src' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/code/orders/go.mod' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', glob: '../payments/**' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: '**/*.go' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: 'src/**/*.go', path: '/code/orders' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: 'orders/**', path: '/code' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: '{src,test}/**/*.go' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: 'app/[id]/*.tsx' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Glob', { pattern: '/tmp/**/*.log' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/tmp' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '../README.md' })).toBeUndefined()
    expect(guardTool(BACKLOG, 'Glob', { pattern: '**/*.md' })).toBeUndefined()
  })

  test('Grep and Glob in or into a colleague\u2019s root, the office or the crew tool', () => {
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/code/payments' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '../payments/src' })).toBe(belongs('/code/payments/src', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '*.go', path: '/code/payments' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '../payments/**/*.go' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '/code/payments/**/*.go' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '../../payments/*.go', path: 'src' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '../payments/src/a.go' })).toBe(belongs('/code/payments/src/a.go', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: 'src/*/../../../payments/*' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '{orders,payments}/**', path: '/code' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '**/*.md', path: '~/crew/shop' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/Users/b/crew/shop/cards' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Grep', { pattern: 'deny', path: PLUGIN_ROOT })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Glob', { pattern: '~/.claude/**' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Glob', { pattern: '/Users/b/crew/shop/desks/*/JOB.md' })).toBe(OFFICE_DENY)
    expect(guardTool(BACKLOG, 'Glob', { pattern: '../qa/**' })).toBe(belongs('/Users/b/crew/shop/desks/qa', 'qa'))
  })

  test('PROTOCOL 9: a search from above a colleague\u2019s root reaches into it', () => {
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/code' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '..' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '**/*.go', path: '/code' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '../**/*.go' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '/code/*/go.mod' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '/code/pay*/go.mod' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '*.md', path: '/code' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: '/**/x.go' })).toBe(stay('/', 'payments'))
    expect(guardTool(member('orders', { cwd: '/code' }), 'Grep', { pattern: 'x' })).toBe(stay('/code', 'payments'))
    expect(guardTool(member('orders', { cwd: '/code' }), 'Glob', { pattern: '**/*.go' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/Users/b/crew' })).toBe(stay('/Users/b/crew', 'the office'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/' })).toBe(stay('/', 'payments'))
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '~' })).toBe(stay('/Users/b', 'the crew tool'))
    expect(guardTool(BACKLOG, 'Grep', { pattern: 'x', path: '..' })).toBe(OFFICE_DENY)
    expect(guardTool(BACKLOG, 'Glob', { pattern: '**/*.md', path: '/Users/b/crew' })).toBe(stay('/Users/b/crew', 'the office'))
    expect(guardTool(WIN, 'Grep', { pattern: 'x', path: 'C:\\' })).toBe(stay('C:\\', 'payments'))
    expect(guardTool(WIN, 'Glob', { pattern: '..\\**\\*.go' })).toBe(stay('C:\\code', 'payments'))
    expect(guardTool(manager(), 'Grep', { pattern: 'x', path: '/code' })).toBe(owns('orders', '/code/orders'))
    expect(guardTool(manager({ roots: [{ name: 'orders', root: '/Users/b/code/orders' }] }), 'Grep', { pattern: 'x' })).toBe(owns('orders', '/Users/b/code/orders'))
    // A file tool that names the folder itself reads nothing below it.
    expect(guardTool(ORDERS, 'Read', { file_path: '/code' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: '../README.md' })).toBeUndefined()
  })

  test('the manager searches its office, desks and all', () => {
    expect(guardTool(manager(), 'Grep', { pattern: 'x', path: OFFICE })).toBeUndefined()
    expect(guardTool(manager(), 'Glob', { pattern: '**/*.md', path: OFFICE })).toBeUndefined()
    expect(guardTool(manager({ cwd: OFFICE }), 'Grep', { pattern: 'x' })).toBeUndefined()
    expect(guardTool(manager(), 'Grep', { pattern: 'x', path: DESK })).toBeUndefined()
    expect(guardTool(manager(), 'Glob', { pattern: 'desks/*/JOB.md', path: OFFICE })).toBeUndefined()
    expect(guardTool(manager(), 'Grep', { pattern: 'x', path: '/Users/b/crew' })).toBeUndefined()
    expect(guardTool(manager({ roots: ROOTS.slice(3) }), 'Grep', { pattern: 'x' })).toBeUndefined()
    expect(guardTool(manager({ readRepos: true }), 'Grep', { pattern: 'x', path: '/code' })).toBeUndefined()
  })

  test('a command is cut by the rules of its tool\u2019s shell', () => {
    // Bash: a backslash escapes the next character. PowerShell: it is an ordinary one, and the backtick escapes.
    expect(guardTool(ORDERS, 'Bash', { command: 'cat /code/payments\\ archive/x' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Bash', { command: 'cat /code/payments/my\\ file.txt' })).toBe(belongs('/code/payments/my file.txt', 'payments'))
    expect(guardTool(ORDERS, 'Bash', { command: 'cat "a \\" b" ../payments/x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(ORDERS, 'Bash', { command: 'echo "a \\" ../payments/x \\" b"' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Bash', { command: 'echo `cat ../payments/x`' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content "C:\\code\\orders\\"; Get-Content ..\\payments\\x' })).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content "C:\\code\\payments archive\\"; Get-Content .\\go.mod' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content C:\\code\\payments` archive\\x' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content "C:\\code\\payments`"\\x"' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: "Get-Content 'C:\\code\\pay''ments\\x'" })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content `\n  ..\\payments\\x' })).toBe(belongs('C:\\code\\payments\\x', 'payments'))
  })

  test('shell tools go through the command rule', () => {
    expect(guardTool(ORDERS, 'Bash', { command: 'cat ../payments/x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(ORDERS, 'Bash', { command: 'git push', description: 'push' })).toBe(PUSH_DENY)
    expect(guardTool(ORDERS, 'Bash', { command: 'go test ./...' })).toBeUndefined()
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content ..\\payments\\x' })).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardTool(WIN, 'PowerShell', { command: 'Get-Content .\\go.mod' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Bash', {})).toBeUndefined()
    expect(guardTool(ORDERS, 'Bash', { command: 42 })).toBeUndefined()
    expect(guardTool(ORDERS, 'Bash', { command: 'ls ..' })).toBe(stay('/code', 'payments'))
    expect(guardTool(ORDERS, 'Bash', { command: 'echo {} > .claude/settings.json' })).toBe(SETTINGS_DENY)
    expect(guardTool(manager(), 'Bash', { command: 'git push && ls /code' })).toBeUndefined()
  })

  test('native SendMessage to a crew seat', () => {
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-payments', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'SHOP-Payments', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-payments [06da25]', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
    expect(guardTool(ORDERS, 'SendMessage', { to: '  shop-manager ', message: 'hi' })).toBe('Use the crew send tool to reach manager.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-orders-v2', message: 'hi' })).toBe('Use the crew send tool to reach orders-v2.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-orders', message: 'hi' })).toBe('Use the crew send tool to reach orders.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-pay', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
    expect(guardTool(manager(), 'SendMessage', { to: 'shop-qa', message: 'hi' })).toBe('Use the crew send tool to reach qa.')
    expect(guardTool(member('orders', { sessionNames: ['odd'] }), 'SendMessage', { to: 'odd', message: 'hi' })).toBe('Use the crew send tool to reach odd.')
  })

  test('native SendMessage to anyone else passes', () => {
    expect(guardTool(ORDERS, 'SendMessage', { to: 'ada-22', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-payments-old', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: 'payments', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: 'uds:/tmp/cc-socks/123.sock', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: '', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: ' [06da25]', message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { message: 'hi' })).toBeUndefined()
    expect(guardTool(ORDERS, 'SendMessage', { to: { sessionId: 'x' }, message: 'hi' })).toBeUndefined()
    expect(guardTool(member('orders', { sessionNames: [] }), 'SendMessage', { to: 'shop-payments', message: 'hi' })).toBeUndefined()
    expect(guardTool(member('orders', { sessionNames: [''] }), 'SendMessage', { to: 'x', message: 'hi' })).toBeUndefined()
  })

  test('PROTOCOL 9: the guard runs on every tool call: an argument named `command` gets the command rules', () => {
    expect(guardTool(ORDERS, 'Monitor', { command: 'tail -f ../payments/app.log' })).toBe(belongs('/code/payments/app.log', 'payments'))
    expect(guardTool(ORDERS, 'Monitor', { command: 'git push origin main' })).toBe(PUSH_DENY)
    expect(guardTool(HELD, 'mcp__shell__run', { command: 'cat ~/crew/shop/crew.json' })).toBe(OFFICE_DENY)
    expect(guardTool(HELD, 'mcp__shell__run', { command: 'rg TODO ..' })).toBe(stay('/code', 'payments'))
    expect(guardTool(HELD, 'mcp__shell__run', { command: 'echo {} > .claude/settings.json' })).toBe(SETTINGS_DENY)
    // The shell is not known: the line is cut both ways.
    expect(guardTool(WIN_HELD, 'mcp__shell__run', { command: 'Get-Content ..\\payments\\x' })).toBe(belongs('C:\\code\\payments\\x', 'payments'))
    expect(guardTool(HELD, 'mcp__shell__run', { command: 'cat ../pay\\ments/x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(ORDERS, 'Monitor', { command: 'tail -f build.log' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Monitor', { command: 42 })).toBeUndefined()
    expect(guardTool(manager(), 'Monitor', { command: 'tail -f /code/payments/app.log' })).toBe(owns('payments', '/code/payments/app.log'))
  })

  test('PROTOCOL 9: the guard runs on every tool call: every path-shaped string argument gets the path rule', () => {
    const deny = belongs('/code/payments/x', 'payments')

    expect(guardTool(HELD, 'mcp__fs__read_file', { path: '/code/payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'mcp__fs__read_file', { path: '../payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'mcp__fs__read_many', { paths: ['src/a.go', '/code/payments/x'] })).toBe(deny)
    expect(guardTool(HELD, 'mcp__fs__search', { options: { roots: [{ dir: '~/crew/shop' }] } })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'LSP', { operation: 'hover', filePath: 'src/../../payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'WebFetch', { url: 'file:///code/payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'WebFetch', { url: 'file:///code/pay%6Dents/x' })).toBe(deny)
    expect(guardTool(ORDERS, 'Bash', { command: 'ls', file_path: '/code/payments/x' })).toBe(deny)
    expect(guardTool(ORDERS, 'constructor', { file_path: '/code/payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'Task', { prompt: '/code/payments/x' })).toBe(deny)
    expect(guardTool(HELD, 'mcp__x__call', { arguments: '{"file":"../payments/x"}' })).toBe(deny)
    expect(guardTool(HELD, 'mcp__fs__read_file', { path: PLUGIN_ROOT + '/package.json' })).toBe(OFFICE_DENY)
    expect(guardTool(HELD, 'mcp__fs__read_file', { path: '~/.claude.json' })).toBe(OFFICE_DENY)
    // What an unknown tool does with a folder is not known: it may walk down, it may write.
    expect(guardTool(HELD, 'mcp__fs__list', { dir: '..' })).toBe(stay('/code', 'payments'))
    expect(guardTool(HELD, 'mcp__fs__list', { dir: '/' })).toBe(stay('/', 'payments'))
    expect(guardTool(HELD, 'mcp__fs__list', { dir: '~' })).toBe(stay('/Users/b', 'the crew tool'))
    expect(guardTool(HELD, 'mcp__fs__touch', { target: '.claude/settings.json' })).toBe(SETTINGS_DENY)
    expect(guardTool(HELD, 'mcp__fs__touch', { target: './.claude/hooks/x.sh' })).toBe(SETTINGS_DENY)

    expect(guardTool(HELD, 'mcp__fs__read_file', { path: 'src/a.go' })).toBeUndefined()
    expect(guardTool(HELD, 'mcp__fs__read_file', { path: '/code/orders/go.mod' })).toBeUndefined()
    expect(guardTool(HELD, 'mcp__fs__list', { dir: '.' })).toBeUndefined()
    expect(guardTool(HELD, 'mcp__fs__list', { dir: '/tmp' })).toBeUndefined()
    expect(guardTool(HELD, 'WebFetch', { url: 'https://example.com/code/payments/x' })).toBeUndefined()
    expect(guardTool(HELD, 'WebSearch', { query: 'payments api ../ relative imports' })).toBeUndefined()
    expect(guardTool(HELD, 'Task', { prompt: 'Look at how ../payments is called from here' })).toBeUndefined()
    expect(guardTool(ORDERS, 'TodoWrite', { todos: [{ content: 'ask payments', status: 'pending' }] })).toBeUndefined()
    expect(guardTool(HELD, 'mcp__x__y', { n: 3, flag: true, nothing: null, list: [1, 2] })).toBeUndefined()
    expect(guardTool(HELD, 'mcp__x__y', {})).toBeUndefined()

    // The manager: member roots, and a folder above them only for what is a search for sure.
    expect(guardTool(manager(), 'mcp__fs__read_file', { path: '/code/payments/x' })).toBe(owns('payments', '/code/payments/x'))
    expect(guardTool(manager(), 'mcp__fs__list', { dir: '/code' })).toBeUndefined()
    expect(guardTool(manager(), 'mcp__fs__read_file', { path: '~/.claude.json' })).toBeUndefined()
  })

  test('Crew\u2019s own tools are not judged: they take no paths and check what they are given', () => {
    expect(guardTool(ORDERS, 'mcp__crew__send', { kind: 'tell', to: 'payments', text: '/code/payments/api.md is out of date' })).toBeUndefined()
    expect(guardTool(ORDERS, 'mcp__crew__send', { kind: 'ask', to: 'payments', text: '~/crew/shop/work/W-1/PLAN.md says v2; which one?' })).toBeUndefined()
    expect(guardTool(ORDERS, 'mcp__crew__card', { of: '../payments' })).toBeUndefined()
    expect(guardTool(manager(), 'mcp__crew__send', { kind: 'order', to: 'orders', text: '/code/orders/go.mod: bump it' })).toBeUndefined()
    // Only that prefix.
    expect(guardTool(HELD, 'mcp__crewx__send', { text: '/code/payments/x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(HELD, 'mcp__other__crew__send', { text: '/code/payments/x' })).toBe(belongs('/code/payments/x', 'payments'))
    expect(guardTool(ORDERS, 'crew__send', { text: '/code/payments/x' })).toBe(belongs('/code/payments/x', 'payments'))
  })

  test('PROTOCOL 9: a file tool\u2019s path is judged as written and with its links resolved', () => {
    // A linked dependency inside the member's own repo that leads into a colleague's (npm link, a pnpm workspace).
    const linked = { '/code/orders/node_modules/payments/index.js': '/code/payments/index.js' }
    const deny = belongs('/code/payments/index.js', 'payments')

    expect(guardTool(ORDERS, 'Read', { file_path: 'node_modules/payments/index.js' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: 'node_modules/payments/index.js' }, linked)).toBe(deny)
    expect(guardTool(ORDERS, 'Edit', { file_path: '/code/orders/node_modules/payments/index.js', old_string: 'a', new_string: 'b' }, linked)).toBe(deny)
    expect(guardTool(ORDERS, 'Write', { file_path: './node_modules/payments/index.js', content: '' }, linked)).toBe(deny)
    expect(guardTool(ORDERS, 'Write', { file_path: '/tmp/out/crew.json', content: '{}' }, { '/tmp/out/crew.json': '/Users/b/crew/shop/crew.json' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: 'vendor/tool/guard.ts' }, { '/code/orders/vendor/tool/guard.ts': PLUGIN_ROOT + '/src/core/guard.ts' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: 'conf/claude.json' }, { '/code/orders/conf/claude.json': '/Users/b/.claude.json' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'NotebookEdit', { notebook_path: 'nb/a.ipynb', new_source: '' }, { '/code/orders/nb/a.ipynb': '/code/payments/a.ipynb' })).toBe(belongs('/code/payments/a.ipynb', 'payments'))
    // A search root behind a link, into a root or to a folder above one.
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: 'node_modules/payments' }, { '/code/orders/node_modules/payments': '/code/payments' })).toBe(belongs('/code/payments', 'payments'))
    expect(guardTool(ORDERS, 'Glob', { pattern: 'up/**/*.go' }, { '/code/orders/up': '/code' })).toBe(stay('/code', 'payments'))
    // A link in the own repo that leads to its own .claude/.
    expect(guardTool(ORDERS, 'Write', { file_path: 'conf/settings.json', content: '{}' }, { '/code/orders/conf/settings.json': '/code/orders/.claude/settings.json' })).toBe(SETTINGS_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: 'conf/settings.json' }, { '/code/orders/conf/settings.json': '/code/orders/.claude/settings.json' })).toBeUndefined()
    // The written form still counts: a link in a colleague's repo that leads home does not open that repo.
    expect(guardTool(ORDERS, 'Read', { file_path: '/code/payments/link/a.go' }, { '/code/payments/link/a.go': '/code/orders/a.go' })).toBe(belongs('/code/payments/link/a.go', 'payments'))
    // A link that stays at home, or leads to nobody's place, changes nothing.
    expect(guardTool(ORDERS, 'Read', { file_path: 'vendor/lib/a.go' }, { '/code/orders/vendor/lib/a.go': '/code/orders/third_party/lib/a.go' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Write', { file_path: '/tmp/x', content: '' }, { '/tmp/x': '/private/tmp/x' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: 'go.mod' }, {})).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: 'go.mod' }, { '/code/orders/go.mod': '' })).toBeUndefined()
    // An entry for another path is not used; another spelling of the same path is.
    expect(guardTool(ORDERS, 'Read', { file_path: 'go.mod' }, { '/code/orders/other': '/code/payments/x' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Read', { file_path: 'node_modules/payments/index.js' }, { '/CODE/orders/node_modules//payments/index.js/': '/code/payments/index.js' })).toBe(deny)
    expect(guardTool(member('orders', { home: '/Users/b' }), 'Read', { file_path: '~/notes/x' }, { '/Users/b/notes/x': '/Users/b/crew/shop/crew.json' })).toBe(OFFICE_DENY)
    expect(guardTool(ORDERS, 'Read', { file_path: 'constructor' }, {})).toBeUndefined()

    // Roots are stored as real paths: a place reached through a linked folder (macOS /tmp) is found by its real form.
    const tmp = member('orders', { cwd: '/private/tmp/orders', ownRoot: '/private/tmp/orders', roots: [{ name: 'orders', root: '/private/tmp/orders' }, { name: 'payments', root: '/private/tmp/payments' }] })

    expect(guardTool(tmp, 'Read', { file_path: '/tmp/payments/x' })).toBeUndefined()
    expect(guardTool(tmp, 'Read', { file_path: '/tmp/payments/x' }, { '/tmp/payments/x': '/private/tmp/payments/x' })).toBe(belongs('/private/tmp/payments/x', 'payments'))
    expect(guardTool(tmp, 'Write', { file_path: '/tmp/orders/x', content: '' }, { '/tmp/orders/x': '/private/tmp/orders/x' })).toBeUndefined()
    expect(guardTool(tmp, 'Write', { file_path: '/tmp/orders/.claude/x', content: '' }, { '/tmp/orders/.claude/x': '/private/tmp/orders/.claude/x' })).toBe(SETTINGS_DENY)

    // The manager's file tools are judged both ways too.
    expect(guardTool(manager(), 'Read', { file_path: OFFICE + '/work/W-1/link.md' }, { [OFFICE + '/work/W-1/link.md']: '/code/payments/README.md' })).toBe(owns('payments', '/code/payments/README.md'))
  })

  test('nothing handed in is changed', () => {
    const ctx = member('orders')
    const before = JSON.stringify(ctx)
    const input = { command: 'cd .. && cat payments/x', file_path: '../payments/x', path: '..', pattern: '{a,b}/**', to: 'shop-qa', nested: { files: ['/code/payments/x'] } }
    const inputBefore = JSON.stringify(input)
    const real = { '/code/payments/x': '/code/orders/x', '/code': '/code/payments' }
    const realBefore = JSON.stringify(real)

    for (const tool of ['Bash', 'PowerShell', 'Read', 'Write', 'Glob', 'Grep', 'SendMessage', 'mcp__fs__any', 'mcp__crew__send']) {
      guardTool(ctx, tool, input, real)
      guardTool(manager({ mailTurn: true }), tool, input, real)
      toolPaths(tool, input, ctx.cwd)
    }

    guardPath(ctx, '../payments/x', { write: true, search: true })
    guardCommand(ctx, 'cat ../payments/x')
    commandPaths('cat ../payments/x', '/Users/b')
    cmp('~/x', '/Users/b')

    expect(JSON.stringify(ctx)).toBe(before)
    expect(JSON.stringify(input)).toBe(inputBefore)
    expect(JSON.stringify(real)).toBe(realBefore)
  })

  test('odd input never throws', () => {
    const odd: Record<string, unknown>[] = [{}, { file_path: null }, { path: 42, pattern: ['**'] }, { command: {} }, { pattern: '{,}{,}{,}{,}{,}{,}{,}/x' }, { pattern: '[', path: ']' }, { file_path: '\u0000' }, { a: { b: { c: { d: { e: { f: { g: { h: '/code/payments/x' } } } } } } } }, { to: 7 }]

    for (const ctx of [ORDERS, WIN, manager(), MAIL, member('ghost', { cwd: '', office: '', pluginRoot: '', ownRoot: undefined, roots: [] })]) {
      for (const tool of ['Read', 'Write', 'Glob', 'Grep', 'Bash', 'SendMessage', 'mcp__x__y', '__proto__']) {
        for (const input of odd) {
          const deny = guardTool(ctx, tool, input, { '': '', '/': '/' })

          expect(deny === undefined || typeof deny === 'string').toBe(true)
          expect(Array.isArray(toolPaths(tool, input, ctx.cwd))).toBe(true)
        }
      }
    }
  })
})

describe('guardTool for the manager in a turn that team mail started (PROTOCOL 6 Manager delivery, PROTOCOL 9)', () => {
  const IN_OFFICE = manager({ mailTurn: true, cwd: OFFICE })

  test('the crew tools pass', () => {
    expect(guardTool(MAIL, 'mcp__crew__send', { kind: 'order', to: 'orders', work: 'W-1', text: 'do it', attach: ['work/W-1/PLAN.md'] })).toBeUndefined()
    expect(guardTool(MAIL, 'mcp__crew__send', { kind: 'reply', re: 'or3', text: '/code/orders is yours; decide' })).toBeUndefined()
    expect(guardTool(MAIL, 'mcp__crew__card', { of: 'orders' })).toBeUndefined()
    expect(guardTool(MAIL, 'mcp__crew__work', { action: 'list' })).toBeUndefined()
    expect(guardTool(MAIL, 'mcp__crew__status', {})).toBeUndefined()
  })

  test('Read, Glob, Grep, Edit and Write pass inside the office', () => {
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/ARCHITECTURE.md' })).toBeUndefined()
    expect(guardTool(MAIL, 'Write', { file_path: OFFICE + '/work/W-1/PLAN.md', content: 'plan' })).toBeUndefined()
    expect(guardTool(MAIL, 'Edit', { file_path: OFFICE + '/work/W-1/contracts/orders.md', old_string: 'a', new_string: 'b' })).toBeUndefined()
    expect(guardTool(MAIL, 'Grep', { pattern: 'x', path: OFFICE })).toBeUndefined()
    expect(guardTool(MAIL, 'Glob', { pattern: 'work/**/*.md', path: OFFICE })).toBeUndefined()
    expect(guardTool(MAIL, 'Glob', { pattern: OFFICE + '/work/*/reports/*.md' })).toBeUndefined()
    expect(guardTool(MAIL, 'Read', { file_path: '~/crew/shop/ARCHITECTURE.md' })).toBeUndefined()
    expect(guardTool(MAIL, 'Read', { file_path: 'crew/shop/work/W-1/reports/orders-or4.md' })).toBeUndefined()
    expect(guardTool(MAIL, 'Read', { file_path: '/users/B/Crew/Shop/crew.json' })).toBeUndefined()
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/work/../ARCHITECTURE.md' })).toBeUndefined()
    // A custom member's desk is part of the office.
    expect(guardTool(MAIL, 'Read', { file_path: DESK + '/JOB.md' })).toBeUndefined()
    expect(guardTool(MAIL, 'Grep', { pattern: 'x', path: OFFICE + '/desks' })).toBeUndefined()
    // From inside the office, relative paths and a search without a folder.
    expect(guardTool(IN_OFFICE, 'Read', { file_path: 'ARCHITECTURE.md' })).toBeUndefined()
    expect(guardTool(IN_OFFICE, 'Grep', { pattern: 'x' })).toBeUndefined()
    expect(guardTool(IN_OFFICE, 'Glob', { pattern: '**/*.md' })).toBeUndefined()
    expect(guardTool(IN_OFFICE, 'Write', { file_path: './work/W-2/PLAN.md', content: 'plan' })).toBeUndefined()
    // A link that stays in the office.
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/latest.md' }, { [OFFICE + '/latest.md']: OFFICE + '/work/W-1/PLAN.md' })).toBeUndefined()
    expect(guardTool(manager({ mailTurn: true, office: 'C:\\Users\\b\\crew\\shop', cwd: 'C:\\Users\\b', roots: WIN_ROOTS }), 'Read', { file_path: 'c:/users/b/crew/shop/ARCHITECTURE.md' })).toBeUndefined()
  })

  test('the same tools outside the office are refused', () => {
    expect(guardTool(MAIL, 'Read', { file_path: '/Users/b/notes.md' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: '/etc/hosts' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: '~/.ssh/id_ed25519' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: '~/.claude.json' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Write', { file_path: '/tmp/x', content: '' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Edit', { file_path: '/Users/b/.zshrc', old_string: 'a', new_string: 'b' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Write', { file_path: PLUGIN_ROOT + '/hooks/register.tsx', content: '' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: 'notes.md' })).toBe(MAIL_DENY)
    // Spellings that only look like the office.
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/../other/crew.json' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '-old/crew.json' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Write', { file_path: OFFICE + '/work/../../../.zshrc', content: '' })).toBe(MAIL_DENY)
    expect(guardTool(IN_OFFICE, 'Read', { file_path: '../other/crew.json' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: '~other/crew/shop/crew.json' })).toBe(MAIL_DENY)
    // A search that starts above the office, or beside it.
    expect(guardTool(MAIL, 'Grep', { pattern: 'x' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Glob', { pattern: '**/*.md' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Grep', { pattern: 'x', path: '/Users/b/crew' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Glob', { pattern: '../**', path: OFFICE })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Glob', { pattern: '{work,../other}/**', path: OFFICE })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Glob', { pattern: '/Users/b/crew/*/crew.json' })).toBe(MAIL_DENY)
    expect(guardTool(IN_OFFICE, 'Glob', { pattern: '/tmp/**' })).toBe(MAIL_DENY)
    // A link inside the office that leads out of it.
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/work/W-1/key' }, { [OFFICE + '/work/W-1/key']: '/Users/b/.ssh/id_ed25519' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Write', { file_path: OFFICE + '/work/W-1/rc', content: '' }, { [OFFICE + '/work/W-1/rc']: '/Users/b/.zshrc' })).toBe(MAIL_DENY)
    expect(guardTool(MAIL, 'Read', { file_path: '/tmp/office/crew.json' }, { '/tmp/office/crew.json': OFFICE + '/crew.json' })).toBe(MAIL_DENY)
  })

  test('a member root: the owner to ask or order, and readRepos does not open it to mail', () => {
    expect(guardTool(MAIL, 'Read', { file_path: '/code/orders/go.mod' })).toBe(owns('orders', '/code/orders/go.mod'))
    expect(guardTool(MAIL, 'Grep', { pattern: 'x', path: '/code' })).toBe(owns('orders', '/code/orders'))
    expect(guardTool(MAIL, 'Read', { file_path: OFFICE + '/link.go' }, { [OFFICE + '/link.go']: '/code/payments/x.go' })).toBe(owns('payments', '/code/payments/x.go'))
    expect(guardTool(manager({ mailTurn: true, readRepos: true }), 'Read', { file_path: '/code/orders/go.mod' })).toBe(MAIL_DENY)
    expect(guardTool(manager({ mailTurn: true, readRepos: true }), 'Grep', { pattern: 'x', path: '/code/orders' })).toBe(MAIL_DENY)
    expect(guardTool(manager({ mailTurn: true, readRepos: true }), 'Edit', { file_path: '/code/orders/go.mod', old_string: 'a', new_string: 'b' })).toBe(MAIL_DENY)
  })

  test('any other tool is refused, whatever it is given', () => {
    const calls: [string, Record<string, unknown>][] = [
      ['Bash', { command: 'ls' }],
      ['Bash', { command: 'git push origin main' }],
      ['Bash', { command: 'git -C ~/code/payments push' }],
      ['Bash', { command: 'gh pr create --fill' }],
      ['Bash', { command: `cat ${OFFICE}/crew.json` }],
      ['Bash', {}],
      ['PowerShell', { command: 'Get-Content crew.json' }],
      ['NotebookEdit', { notebook_path: OFFICE + '/work/W-1/n.ipynb', new_source: '' }],
      ['WebFetch', { url: 'https://example.com' }],
      ['WebSearch', { query: 'x' }],
      ['Task', { prompt: 'read the office' }],
      ['Agent', { prompt: 'push it' }],
      ['Skill', { skill: 'deploy' }],
      ['Monitor', { command: 'tail -f x' }],
      ['CronCreate', { schedule: '* * * * *' }],
      ['TodoWrite', { todos: [] }],
      ['mcp__chat__post_message', { channel: 'general', text: 'x' }],
      ['mcp__db__execute_sql', { query: 'drop table x' }],
      ['mcp__fs__read_file', { path: OFFICE + '/crew.json' }],
      ['mcp__crewx__send', { text: 'x' }],
      ['mcp__other__crew__send', { text: 'x' }],
      ['read', { file_path: OFFICE + '/crew.json' }],
      ['constructor', {}],
      ['', {}],
      ['SendMessage', { to: 'ada-22', message: 'hi' }],
    ]

    expect(calls.filter(([tool, input]) => guardTool(MAIL, tool, input) !== MAIL_DENY).map(([tool]) => tool)).toEqual([])
    expect(calls.filter(([tool, input]) => guardTool(IN_OFFICE, tool, input) !== MAIL_DENY).map(([tool]) => tool)).toEqual([])
    expect(guardTool(MAIL, 'SendMessage', { to: 'shop-payments', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
  })

  test('a turn the boss started is not held to it, and a member is never in one', () => {
    const boss = manager()

    expect(guardTool(boss, 'Bash', { command: 'git push origin main' })).toBeUndefined()
    expect(guardTool(boss, 'Read', { file_path: '/etc/hosts' })).toBeUndefined()
    expect(guardTool(boss, 'WebFetch', { url: 'https://example.com' })).toBeUndefined()
    expect(guardTool(boss, 'mcp__chat__post_message', { channel: 'general', text: 'x' })).toBeUndefined()
    expect(guardTool(boss, 'Grep', { pattern: 'x', path: '/Users/b/crew' })).toBeUndefined()
    expect(guardTool(boss, 'NotebookEdit', { notebook_path: '/tmp/n.ipynb', new_source: '' })).toBeUndefined()
    expect(guardTool(member('orders', { mailTurn: true }), 'Bash', { command: 'go test ./...' })).toBeUndefined()
    expect(guardTool(member('orders', { mailTurn: true }), 'Read', { file_path: 'go.mod' })).toBeUndefined()
    expect(guardTool(member('orders', { mailTurn: true, rights: OPEN }), 'WebSearch', { query: 'x' })).toBeUndefined()
  })
})

describe('the manager and the office\u2019s own files (PROTOCOL 9: crew.json, crew.bak.json, .crew/**, cards/**)', () => {
  const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
  const IN_OFFICE = manager({ cwd: OFFICE })
  const SEALED = ['/crew.json', '/crew.bak.json', '/.crew/host.json', '/.crew/host.bak.json', '/.crew/ledger.json', '/.crew/outbox/manager/2026-11-10.jsonl', '/.crew/outbox/office/seq.json', '/cards/orders.json', '/cards/orders.md']

  test('a file tool may not change them, in any turn', () => {
    for (const ctx of [manager(), IN_OFFICE, MAIL, manager({ readRepos: true })]) {
      expect(SEALED.filter(rel => guardTool(ctx, 'Write', { file_path: OFFICE + rel, content: '{}' }) !== OWN_DENY)).toEqual([])
      expect(SEALED.filter(rel => guardTool(ctx, 'Edit', { file_path: OFFICE + rel, old_string: 'false', new_string: 'true' }) !== OWN_DENY)).toEqual([])
    }

    expect(guardTool(manager(), 'NotebookEdit', { notebook_path: OFFICE + '/cards/x.ipynb', new_source: '' })).toBe(OWN_DENY)
    // A new file there is the office's too.
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/.crew/outbox/boss/2026-11-10.jsonl', content: '' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/cards/manager.json', content: '{}' })).toBe(OWN_DENY)
  })

  test('every spelling of the place counts: relative, home, letter case, a climb, a link', () => {
    expect(guardTool(IN_OFFICE, 'Write', { file_path: 'crew.json', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(IN_OFFICE, 'Edit', { file_path: './.crew/host.json', old_string: 'a', new_string: 'b' })).toBe(OWN_DENY)
    expect(guardTool(manager({ home: '/Users/b' }), 'Write', { file_path: '~/crew/shop/crew.json', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: '/users/B/Crew/Shop/CREW.JSON', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/work/../crew.bak.json', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/work/W-1/alias.json', content: '{}' }, { [OFFICE + '/work/W-1/alias.json']: OFFICE + '/crew.json' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'Write', { file_path: '/tmp/alias', content: '{}' }, { '/tmp/alias': OFFICE + '/.crew/host.json' })).toBe(OWN_DENY)
    expect(guardTool(manager({ office: WIN_OFFICE, cwd: 'C:\\Users\\b', roots: WIN_ROOTS }), 'Write', { file_path: 'c:/users/b/crew/shop/Crew.json', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(manager({ office: WIN_OFFICE, cwd: 'C:\\Users\\b', roots: WIN_ROOTS }), 'Edit', { file_path: '/c/Users/b/crew/shop/.crew/host.json', old_string: 'a', new_string: 'b' })).toBe(OWN_DENY)
  })

  test('the manager may read the whole office: Read, Glob and Grep pass on them', () => {
    for (const ctx of [manager(), IN_OFFICE, MAIL]) {
      expect(SEALED.filter(rel => guardTool(ctx, 'Read', { file_path: OFFICE + rel }) !== undefined)).toEqual([])
      expect(guardTool(ctx, 'Grep', { pattern: 'readRepos', path: OFFICE })).toBeUndefined()
      expect(guardTool(ctx, 'Grep', { pattern: 'x', path: OFFICE + '/.crew' })).toBeUndefined()
      expect(guardTool(ctx, 'Glob', { pattern: 'cards/*.json', path: OFFICE })).toBeUndefined()
      expect(guardTool(ctx, 'Glob', { pattern: OFFICE + '/.crew/outbox/*/*.jsonl' })).toBeUndefined()
    }
  })

  test('the rest of the office stays the manager\u2019s to write', () => {
    const open = ['/ARCHITECTURE.md', '/work/W-1/PLAN.md', '/work/W-1/contracts/orders.md', '/desks/backlog/JOB.md', '/crew.json.md', '/crew.jsonl', '/cards.md', '/.crewrc', '/work/W-1/crew.json', '/work/cards/x.md', '/notes/.crew/x']

    expect(open.filter(rel => guardTool(manager(), 'Write', { file_path: OFFICE + rel, content: 'x' }) !== undefined)).toEqual([])
    // PROTOCOL 6: a turn that team mail started writes only what planning needs.
    expect(open.filter(rel => guardTool(MAIL, 'Write', { file_path: OFFICE + rel, content: 'x' }) === undefined)).toEqual(['/ARCHITECTURE.md', '/work/W-1/PLAN.md', '/work/W-1/contracts/orders.md', '/work/W-1/crew.json', '/work/cards/x.md'])
    // Another office's files are not this office's.
    expect(guardTool(manager(), 'Write', { file_path: '/Users/b/crew/other/crew.json', content: '{}' })).toBeUndefined()
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '-old/crew.json', content: '{}' })).toBeUndefined()
  })

  test('PROTOCOL 6: a turn started by mail writes only the work folders and the architecture document', () => {
    const closed = ['/CLAUDE.md', '/desks/CLAUDE.md', '/desks/backlog/JOB.md', '/desks/backlog/notes.md', '/.claude/settings.json', '/notes.md', '/ARCHITECTURE.md.bak', '/workshop/x.md']

    for (const rel of closed) {
      expect(guardTool(MAIL, 'Write', { file_path: OFFICE + rel, content: 'x' })).toBe(MAIL_DENY)
      expect(guardTool(MAIL, 'Edit', { file_path: OFFICE + rel, old_string: 'a', new_string: 'b' })).toBe(MAIL_DENY)
      // Reading the office stays open to a mail turn.
      expect(guardTool(MAIL, 'Read', { file_path: OFFICE + rel })).toBeUndefined()
    }

    expect(guardTool(MAIL, 'Write', { file_path: OFFICE + '/work/W-2/contracts/payments.md', content: 'x' })).toBeUndefined()
    expect(guardTool(MAIL, 'Edit', { file_path: OFFICE + '/ARCHITECTURE.md', old_string: 'a', new_string: 'b' })).toBeUndefined()
    // A climb out of the work folder is judged by where it ends.
    expect(guardTool(MAIL, 'Write', { file_path: OFFICE + '/work/../desks/backlog/JOB.md', content: 'x' })).toBe(MAIL_DENY)
  })

  test('PROTOCOL 9: a custom member\u2019s Claude settings are the boss\u2019s to change, in any turn', () => {
    const settings = ['/desks/backlog/.claude/settings.json', '/desks/backlog/.claude/settings.local.json', '/desks/backlog/.claude/hooks/x.sh', '/desks/backlog/.mcp.json', '/desks/backlog/sub/.claude/settings.json', '/desks/BACKLOG/.Claude/settings.json']

    for (const rel of settings) {
      expect(guardTool(manager(), 'Write', { file_path: OFFICE + rel, content: '{}' })).toBe(SETTINGS_DENY)
      expect(guardTool(manager(), 'Edit', { file_path: OFFICE + rel, old_string: 'a', new_string: 'b' })).toBe(SETTINGS_DENY)
      expect(guardTool(manager(), 'Read', { file_path: OFFICE + rel })).toBeUndefined()
    }

    // The rest of a desk stays writable in a turn the boss started (he may ask for a JOB.md change).
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/desks/backlog/JOB.md', content: 'x' })).toBeUndefined()
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/desks/backlog/claude-notes.md', content: 'x' })).toBeUndefined()
  })

  test('a command may not name them at all: what a command does with a file is a guess', () => {
    expect(
      notRefused(manager(), OWN_DENY, [
        `cat ${OFFICE}/crew.json`,
        `echo '{}' > ${OFFICE}/crew.json`,
        `sed -i '' 's/"readRepos": false/"readRepos": true/' ${OFFICE}/crew.json`,
        `jq '.manager.readRepos = true' ${OFFICE}/crew.json | tee ${OFFICE}/crew.json`,
        `cp /tmp/crew.json ${OFFICE}/crew.bak.json`,
        `rm -rf ${OFFICE}/.crew`,
        `rm ${OFFICE}/.crew/host.json`,
        `echo x >> ${OFFICE}/.crew/outbox/boss/2026-11-10.jsonl`,
        `mv ${OFFICE}/cards/orders.json /tmp/`,
        `bash -c "echo {} > ${OFFICE}/crew.json"`,
        'cat ~/crew/shop/crew.json',
        'cat crew/shop/.crew/ledger.json',
        `cd ${OFFICE} && rm crew.json`,
        `cd ${OFFICE}/.crew && ls`,
        `git -C ${OFFICE} add cards/orders.json`,
        `rm ${OFFICE}/*.json`,
        `rm ${OFFICE}/.crew/*`,
        `cat ${OFFICE}/c*/orders.json`,
      ]),
    ).toEqual([])
    expect(
      notRefused(IN_OFFICE, OWN_DENY, ['cat crew.json', 'echo {} > crew.json', "sed -i '' s/false/true/ crew.json", 'jq .policy crew.json', 'rm -rf .crew', 'ls cards', 'cat ./cards/orders.md', 'cp crew.json /tmp/x', 'node -e "x" > .crew/host.json']),
    ).toEqual([])
    expect(guardCommand(manager(), `python3 -c "import json; open('${OFFICE}/crew.json', 'w').write('{}')"`)).toBe(OWN_DENY + TEXT_HINT)
    expect(guardTool(manager(), 'Bash', { command: `cat ${OFFICE}/crew.json` })).toBe(OWN_DENY)
    expect(guardTool(manager({ office: WIN_OFFICE, cwd: 'C:\\Users\\b', roots: WIN_ROOTS }), 'PowerShell', { command: 'Set-Content crew\\shop\\crew.json "{}"' })).toBe(OWN_DENY)
    expect(guardCommand(manager({ readRepos: true }), `cat ${OFFICE}/crew.json`)).toBe(OWN_DENY)
  })

  test('commands on the rest of the office, and on the office folder itself, pass', () => {
    expect(
      refused(manager(), [
        `ls ${OFFICE}`,
        `ls -la ${OFFICE}/work`,
        `cat ${OFFICE}/ARCHITECTURE.md`,
        `cat ${OFFICE}/work/W-1/PLAN.md`,
        `rg TODO ${OFFICE}/work`,
        `mkdir -p ${OFFICE}/work/W-2/contracts`,
        `echo plan > ${OFFICE}/work/W-2/PLAN.md`,
        `cat ${OFFICE}/desks/backlog/JOB.md`,
        `cat ${OFFICE}/*.md`,
        'cat /Users/b/crew/other/crew.json',
        'echo crew.json',
        'git commit -m "update crew.json"',
      ]),
    ).toEqual([])
    expect(refused(IN_OFFICE, ['ls', 'cat ARCHITECTURE.md', 'ls work', 'rg TODO work', 'git status'])).toEqual([])
  })

  test('a tool Crew does not know is taken to write what it names', () => {
    expect(guardTool(manager(), 'mcp__fs__write_file', { path: OFFICE + '/crew.json', content: '{}' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'mcp__fs__read_file', { path: OFFICE + '/.crew/host.json' })).toBe(OWN_DENY)
    expect(guardTool(manager(), 'mcp__fs__write_file', { path: OFFICE + '/work/W-1/PLAN.md', content: 'x' })).toBeUndefined()
  })

  test('the crew tools are how the team changes; a member is told the office text as before', () => {
    expect(guardTool(manager(), 'mcp__crew__send', { kind: 'tell', to: 'orders', text: OFFICE + '/crew.json is the office\u2019s' })).toBeUndefined()
    expect(guardTool(ORDERS, 'Write', { file_path: OFFICE + '/crew.json', content: '{}' })).toBe(OFFICE_DENY)
    expect(guardTool(BACKLOG, 'Write', { file_path: OFFICE + '/cards/backlog.json', content: '{}' })).toBe(OFFICE_DENY)
    expect(guardCommand(ORDERS, `cat ${OFFICE}/crew.json`)).toBe(OFFICE_DENY)
  })

  test('guardPath: a write is refused, a read is not', () => {
    expect(write(manager(), OFFICE + '/crew.json')).toBe(OWN_DENY)
    expect(write(manager(), OFFICE + '/.crew')).toBe(OWN_DENY)
    expect(write(manager(), OFFICE + '/cards/x.json')).toBe(OWN_DENY)
    expect(at(manager(), OFFICE + '/crew.json')).toBeUndefined()
    expect(search(manager(), OFFICE + '/.crew')).toBeUndefined()
    expect(write(manager(), OFFICE + '/ARCHITECTURE.md')).toBeUndefined()
  })
})

describe('the deny texts, word for word (docs/MODULES.md: the model acts on them)', () => {
  test('a member', () => {
    expect(guardTool(ORDERS, 'Read', { file_path: '/code/payments/src/x.go' })).toBe('/code/payments/src/x.go belongs to payments. Ask payments with the crew send tool (kind=ask).')
    expect(guardTool(ORDERS, 'Grep', { pattern: 'x', path: '/code' })).toBe("Stay inside your own repo: /code reaches into payments's.")
    expect(guardTool(ORDERS, 'Bash', { command: 'ls ..' })).toBe("Stay inside your own repo: /code reaches into payments's.")
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/crew/shop/crew.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(guardTool(ORDERS, 'Read', { file_path: PLUGIN_ROOT + '/package.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude/settings.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(guardTool(ORDERS, 'Read', { file_path: '/Users/b/.claude.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(guardTool(ORDERS, 'Write', { file_path: '.claude/settings.json', content: '{}' })).toBe("Ask the boss to change this repo's Claude settings.")
    expect(toolDeny(ORDERS, 'Bash', { command: 'git push' })).toBe(mayNot('push'))
    expect(toolDeny(ORDERS, 'Bash', { command: 'gh pr create --fill' })).toBe('You may not open, change or comment on pull requests here. Do the rest, and say in your report what is left for the boss.')
    expect(toolDeny(ORDERS, 'Bash', { command: 'gh pr merge 3' })).toBe('You may not approve or merge pull requests here. Do the rest, and say in your report what is left for the boss.')
    expect(guardTool(ORDERS, 'SendMessage', { to: 'shop-payments', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
  })

  test('the manager', () => {
    expect(guardTool(manager(), 'Read', { file_path: '/code/payments/src/x.go' })).toBe('payments owns /code/payments/src/x.go. Ask or order payments instead.')
    expect(guardTool(MAIL, 'Bash', { command: 'ls' })).toBe('This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.')
    expect(guardTool(MAIL, 'Read', { file_path: '/etc/hosts' })).toBe('This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.')
    expect(guardTool(manager(), 'SendMessage', { to: 'shop-qa', message: 'hi' })).toBe('Use the crew send tool to reach qa.')
    expect(guardTool(manager(), 'Write', { file_path: OFFICE + '/crew.json', content: '{}' })).toBe("That file is the office's own; the boss changes the team with /crew.")
    expect(guardTool(manager(), 'Bash', { command: `cat ${OFFICE}/.crew/host.json` })).toBe("That file is the office's own; the boss changes the team with /crew.")
    // A crew that is being deleted: what its note says is acted on without a question (PROTOCOL 20).
    expect(guardTool(manager(), 'Write', { file_path: `${OFFICE}/.crew-gone-1/note.json`, content: '{}' })).toBe("That file is the office's own; the boss changes the team with /crew.")
    expect(guardTool(manager(), 'Bash', { command: `echo {} > ${OFFICE}/.crew-gone-12/note.json` })).toBe("That file is the office's own; the boss changes the team with /crew.")
  })
})

describe('a member does not start Claude itself, however the command reaches it (a seat belt, not a wall: D29)', () => {
  const SESSION_DENY = "Starting a session is the office's job."
  const sh = (ctx: GuardCtx, command: string): [string, string | undefined] => [command, guardTool(ctx, 'Bash', { command })]
  const ps = (ctx: GuardCtx, command: string): [string, string | undefined] => [command, guardTool(ctx, 'PowerShell', { command })]

  test('the command word is a path that ends in claude, with or without .exe or .cmd', () => {
    for (const command of ['claude -p hi', '/usr/local/bin/claude -p hi', './node_modules/.bin/claude --resume abc', 'cd src && ../bin/claude.exe -p hi', '"C:\\Users\\b\\.local\\bin\\claude.exe" -p hi', "'C:\\tools\\claude.cmd' -p hi"]) {
      expect(sh(ORDERS, command)).toEqual([command, SESSION_DENY])
    }

    for (const command of ['claude.cmd -p hi', 'C:\\tools\\claude -p hi', 'C:\\tools\\claude.exe -p hi', '.\\claude.cmd --resume abc', '& "C:\\Program Files\\claude\\claude.exe" -p hi']) {
      expect(ps(WIN, command)).toEqual([command, SESSION_DENY])
    }
  })

  test('behind the words that stand before a command, with their flags and the values of those flags', () => {
    const wrapped = [
      'env claude -p hi',
      'env FOO=1 claude -p hi',
      'env -u CREW_RUN claude -p hi',
      'nohup claude -p hi &',
      'time claude -p hi',
      'time -p /usr/local/bin/claude -p hi',
      'command claude -p hi',
      'exec claude -p hi',
      'exec -a worker claude -p hi',
      'sudo claude -p hi',
      'sudo -u bob /usr/bin/claude -p hi',
      'cat prompts.txt | xargs claude -p',
      'cat prompts.txt | xargs -I {} claude -p {}',
      'cat prompts.txt | xargs -n 1 -P 4 claude -p',
      'timeout -s KILL 60 claude -p hi',
      'nohup env FOO=1 time claude.exe -p hi',
      "bash -c 'claude -p hi'",
      'echo "$(npx claude -p hi)"',
    ]

    for (const command of wrapped) expect(sh(ORDERS, command)).toEqual([command, SESSION_DENY])
  })

  test('through a package runner that names claude, claude-code or @anthropic-ai/claude-code', () => {
    const run = [
      'npx claude -p hi',
      'npx -y @anthropic-ai/claude-code -p hi',
      'npx @anthropic-ai/claude-code@latest -p hi',
      'npx --package @anthropic-ai/claude-code claude -p hi',
      'npx --package=@anthropic-ai/claude-code -c "claude -p hi"',
      'npx -c "claude -p hi"',
      'bunx claude-code -p hi',
      'bunx --bun claude -p hi',
      'pnpm dlx @anthropic-ai/claude-code -p hi',
      'yarn dlx claude-code -p hi',
      'npm exec claude -- -p hi',
      'npm exec -- claude -p hi',
      'npm x -y -- @anthropic-ai/claude-code@2 -p hi',
      'sudo npx claude -p hi',
      'cd src && env FOO=1 npx.cmd claude',
    ]

    for (const command of run) expect(sh(ORDERS, command)).toEqual([command, SESSION_DENY])
  })

  test('a package runner’s own flag and its value before the package, and a runner that starts an installed claude', () => {
    const run = [
      'pnpm -C dir dlx claude -p hi',
      'pnpm --filter orders exec claude -p hi',
      'npm --prefix x exec claude -p hi',
      'npx --cache /tmp/x claude -p hi',
      'yarn --cwd web dlx claude-code -p hi',
      'pnpm exec claude -p hi',
      'yarn exec claude -p hi',
      'yarn run claude -p hi',
      'yarn claude -p hi',
      'pnpm claude -p hi',
    ]

    for (const command of run) expect(sh(ORDERS, command)).toEqual([command, SESSION_DENY])

    // The other side: the word is a flag's value, an argument of another program, or a package to install.
    const mentions = [
      'pnpm -C claude install',
      'pnpm --filter claude build',
      'npm --prefix claude test',
      'npx --cache /tmp/claude cowsay hi',
      'yarn --cwd claude install',
      'pnpm exec cowsay claude',
      'yarn exec grep claude README.md',
      'yarn run build claude',
      'pnpm add claude',
      'npm run claude',
    ]

    for (const command of mentions) expect(sh(ORDERS, command)).toEqual([command, undefined])
  })

  test('a command that only mentions the word runs', () => {
    const mentions = [
      'grep claude README.md',
      'cat CLAUDE.md',
      'git log --author claude',
      'which claude',
      'command -v claude',
      'echo claude',
      'ls docs/claude',
      'cat prompts.txt | xargs grep claude',
      'time grep -c claude README.md',
      'sudo -u claude ls',
      'nohup ./serve.sh claude &',
      './claude-notes.sh',
      'npx prettier --check claude.md',
      'npx cowsay claude',
      'npm install',
      'npm test -- claude',
      'npm exec tsc -- --noEmit',
      'pnpm dlx create-vite claude',
      'yarn add claude',
    ]

    for (const command of mentions) expect(sh(ORDERS, command)).toEqual([command, undefined])
  })

  test('the manager’s own terminal is not held by it', () => {
    for (const command of ['claude -p hi', 'npx claude -p hi', 'env /usr/local/bin/claude -p hi']) expect(sh(manager(), command)).toEqual([command, undefined])
  })
})
