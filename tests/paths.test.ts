import { expect, test } from 'claude-code/testing'

import { basename, dirname, expandHome, isAbs, isUnc, isUnder, join, key, norm, resolve, safeName, sepOf } from '../src/core/paths'

test('posix paths', () => {
  expect(isAbs('/a/b')).toBe(true)
  expect(isAbs('a/b')).toBe(false)
  expect(sepOf('/a/b')).toBe('/')
  expect(norm('/a//b/./c/../d/')).toBe('/a/b/d')
  expect(norm('/..')).toBe('/')
  expect(norm('a/../..')).toBe('..')
  expect(norm('./')).toBe('.')
  expect(join('/a', 'b', 'c.md')).toBe('/a/b/c.md')
  expect(join('/a/', '../x')).toBe('/x')
  expect(resolve('/repo', 'src/x.ts')).toBe('/repo/src/x.ts')
  expect(resolve('/repo', '../other/x.ts')).toBe('/other/x.ts')
  expect(resolve('/repo', '/abs')).toBe('/abs')
  expect(dirname('/a/b/c')).toBe('/a/b')
  expect(dirname('/a')).toBe('/')
  expect(dirname('a')).toBe('.')
  expect(basename('/a/b/c.md')).toBe('c.md')
  expect(basename('/')).toBe('')
})

test('windows paths', () => {
  expect(isAbs('C:\\code\\orders')).toBe(true)
  expect(isAbs('c:/code/orders')).toBe(true)
  expect(isAbs('code\\orders')).toBe(false)
  expect(sepOf('C:\\code')).toBe('\\')
  expect(sepOf('C:/code')).toBe('/')
  expect(norm('C:\\code\\\\orders\\.\\src\\..\\')).toBe('C:\\code\\orders')
  expect(norm('C:\\')).toBe('C:\\')
  expect(norm('C:\\..\\x')).toBe('C:\\x')
  expect(join('C:\\code', 'orders', '.crew/SERVICE.md')).toBe('C:\\code\\orders\\.crew\\SERVICE.md')
  expect(resolve('C:\\code\\orders', '..\\payments\\x.go')).toBe('C:\\code\\payments\\x.go')
  expect(dirname('C:\\code\\orders')).toBe('C:\\code')
  expect(dirname('C:\\code')).toBe('C:\\')
  expect(basename('C:\\code\\orders\\')).toBe('orders')
  expect(isUnc('\\\\server\\share\\x')).toBe(true)
  expect(isUnc('//server/share')).toBe(true)
  expect(isUnc('C:\\x')).toBe(false)
  expect(norm('\\\\server\\share\\a\\..\\b')).toBe('\\\\server\\share\\b')
})

test('key and isUnder compare spellings', () => {
  expect(key('C:\\Code\\Orders\\')).toBe('c:/code/orders')
  expect(key('c:/code/orders')).toBe('c:/code/orders')
  expect(key('/Users/B/x/')).toBe('/Users/B/x')
  expect(isUnder('C:\\Code\\orders', 'c:/code/ORDERS/src/a.go')).toBe(true)
  expect(isUnder('/a/b', '/a/b')).toBe(true)
  expect(isUnder('/a/b', '/a/b/c')).toBe(true)
  expect(isUnder('/a/b', '/a/bc')).toBe(false)
  expect(isUnder('/a/b', '/a')).toBe(false)
  expect(isUnder('/', '/x')).toBe(true)
  expect(isUnder('/a/b', '/a/b/../c')).toBe(false)
})

test('a path typed on Windows the way Git Bash or WSL writes it, or from the drive’s root', () => {
  // Under a Windows home `/c/x` and `/mnt/c/x` are `C:\x` (the guard reads them so too).
  expect(expandHome('/c/code/orders', 'C:\\Users\\b')).toBe('C:\\code\\orders')
  expect(expandHome('/mnt/d/work/shop/', 'C:/Users/b')).toBe('D:\\work\\shop')
  expect(expandHome('/c', 'C:\\Users\\b')).toBe('C:\\')
  // Not elsewhere, and not a folder whose first name is longer than a letter.
  expect(expandHome('/c/code/orders', '/Users/b')).toBe('/c/code/orders')
  expect(expandHome('/code/orders', 'C:\\Users\\b')).toBe('/code/orders')
  expect(expandHome('c/code', 'C:\\Users\\b')).toBe('c/code')
  // One slash at the start is the root of the drive the session stands on, not a folder below where it stands.
  expect(resolve('C:\\Users\\b\\crew\\shop\\manager', '\\code\\orders')).toBe('C:\\code\\orders')
  expect(resolve('D:/work/shop', '/code/orders')).toBe('D:/code/orders')
  expect(resolve('C:\\Users\\b', '\\\\server\\share\\x')).toBe('\\\\server\\share\\x')
  expect(resolve('/repo', '/abs')).toBe('/abs')
})

test('home and names', () => {
  expect(expandHome('~/code/x', '/Users/b')).toBe('/Users/b/code/x')
  expect(expandHome('~', '/Users/b')).toBe('/Users/b')
  expect(expandHome('~\\code', 'C:\\Users\\b')).toBe('C:\\Users\\b\\code')
  expect(expandHome('~/x', undefined)).toBe('~/x')
  expect(expandHome('/x/~', '/h')).toBe('/x/~')
  expect(safeName('Shop Orders_API')).toBe('shop-orders-api')
  expect(safeName('***')).toBe('x')
  expect(safeName('CON')).toBe('con-x')
  expect(safeName('a'.repeat(40)).length).toBe(24)
})
