// Path text for POSIX and Windows. Pure: no engine, no filesystem, no working directory. A path keeps the separator it
// came with; two spellings of one place are compared through `key`.

/** `C:\x` or `C:/x`. */
const DRIVE = /^[A-Za-z]:[\\/]/

/** A network path: `\\server\share` or `//server/share`. Crew refuses these as roots (R11). */
export function isUnc(p: string): boolean {
  return p.startsWith('\\\\') || p.startsWith('//')
}

/** True for `/x`, `C:\x`, `C:/x` and network paths. */
export function isAbs(p: string): boolean {
  return p.startsWith('/') || DRIVE.test(p) || isUnc(p)
}

/** The separator a path is written with: `\` for a drive or backslash network path, `/` otherwise. */
export function sepOf(p: string): '/' | '\\' {
  return DRIVE.test(p) ? (p.charAt(2) === '/' ? '/' : '\\') : p.startsWith('\\\\') ? '\\' : '/'
}

// The part that `..` never climbs above, and the segments after it.
function split(p: string): { root: string; parts: string[] } {
  let root = ''
  let rest = p

  if (DRIVE.test(p)) {
    root = p.slice(0, 2) + sepOf(p)
    rest = p.slice(3)
  } else if (isUnc(p)) {
    const sep = sepOf(p)
    const [server = '', share = '', ...more] = p.slice(2).split(/[\\/]+/)

    root = sep + sep + server + sep + share + sep
    rest = more.join('/')
  } else if (p.startsWith('/')) {
    root = '/'
    rest = p.slice(1)
  }

  const parts: string[] = []

  for (const segment of rest.split(/[\\/]+/)) {
    if (segment === '' || segment === '.') continue

    if (segment !== '..') {
      parts.push(segment)
    } else if (parts.length > 0 && parts[parts.length - 1] !== '..') {
      parts.pop()
    } else if (root === '') {
      parts.push('..')
    }
  }

  return { root, parts }
}

/**
 * Resolves `.`, `..` and doubled separators. The result has no trailing separator except a root itself, and a relative
 * path that resolves to nothing is `.`.
 */
export function norm(p: string): string {
  const { root, parts } = split(p)
  const sep = sepOf(p)

  if (root === '') return parts.length > 0 ? parts.join(sep) : '.'
  if (parts.length === 0) return root.length > 1 && !DRIVE.test(root) ? root.slice(0, -1) : root

  return root + parts.join(sep)
}

/** `base` followed by `parts`, written with `base`'s separator and normalised. A part never resets the path. */
export function join(base: string, ...parts: string[]): string {
  const sep = sepOf(base)
  const tail = parts.filter(part => part !== '').join(sep)

  if (tail === '') return norm(base)
  if (base === '') return norm(tail)

  return norm(base.endsWith('/') || base.endsWith('\\') ? base + tail : base + sep + tail)
}

/**
 * `p` as an absolute path: itself when it already is one, else under `cwd`. Where `cwd` stands under a drive letter,
 * a path that starts with one slash is the root of that drive (`\code\x` typed in `C:\Users\b` is `C:\code\x`), as
 * Windows itself reads it.
 */
export function resolve(cwd: string, p: string): string {
  if (DRIVE.test(cwd) && /^[\\/](?![\\/])/.test(p)) return norm(cwd.slice(0, 2) + p.replace(/[\\/]/g, () => sepOf(cwd)))

  return isAbs(p) ? norm(p) : join(cwd, p)
}

/** `/c/x` as Git Bash writes `C:\x`, `/mnt/c/x` as WSL does. */
const POSIX_DRIVE = /^\/(?:mnt\/)?([A-Za-z])(?:\/(.*))?$/

/**
 * `~` and `~/x` under `home`; anything else unchanged. Under a Windows home (a drive letter) a path typed the way
 * Git Bash prints it is the Windows folder it names: `/c/code/x` is `C:\code\x`, not `C:\c\code\x`.
 */
export function expandHome(p: string, home: string | undefined): string {
  if (home === undefined || home === '') return p
  if (p === '~') return home
  if (p.startsWith('~/') || p.startsWith('~\\')) return join(home, p.slice(2))

  const drive = DRIVE.test(home) || /^[A-Za-z]:$/.test(home) ? POSIX_DRIVE.exec(p) : null

  return drive === null ? p : norm(`${(drive[1] ?? '').toUpperCase()}:\\${(drive[2] ?? '').replace(/\//g, '\\')}`)
}

/**
 * The form two paths are compared in: normalised, `/` as the separator, no trailing slash, and lower-cased when it
 * starts with a drive letter (Windows file names do not tell case apart).
 */
export function key(p: string): string {
  const flat = norm(p).replace(/\\/g, '/')
  const cut = flat.length > 1 && flat.endsWith('/') ? flat.slice(0, -1) : flat

  return /^[A-Za-z]:/.test(cut) ? cut.toLowerCase() : cut
}

/** True when `child` is `parent` or lies below it. Whole segments: `/a/bc` is not under `/a/b`. */
export function isUnder(parent: string, child: string): boolean {
  const base = key(parent)
  const target = key(child)

  if (target === base) return true

  return target.startsWith(base.endsWith('/') ? base : base + '/')
}

/** Everything before the last segment; a root stays itself; a bare name gives `.`. */
export function dirname(p: string): string {
  const { root, parts } = split(p)
  const sep = sepOf(p)

  if (parts.length <= 1) return root === '' ? '.' : norm(root)

  return root + parts.slice(0, -1).join(sep)
}

/** The last segment; empty for a root. */
export function basename(p: string): string {
  const { parts } = split(p)

  return parts[parts.length - 1] ?? ''
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * A name that is safe as a file or folder name on every OS: lower-case letters, digits and `-`, never empty, never a
 * Windows device name, at most 24 chars.
 */
export function safeName(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
  const named = base === '' ? 'x' : base

  return RESERVED.test(named) ? named + '-x' : named
}
