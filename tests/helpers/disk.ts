// The programs that move and delete folders, on the fake machine (src/io/remove.ts): `mv`, `rm -rf` and `find … chmod` on macOS
// and Linux; `move`, `rmdir` and `mklink` of cmd on Windows. What they do was watched on macOS. The Windows ones could not be
// run: they are played as their manuals say, and where nobody knows it for sure the worst is played (`disk.follows`).

import { isUnder, join, key, norm, resolve } from '../../src/core/paths'
import type { ExecEnd, ExecOpts } from '../../src/core/types'
import type { FakeSys } from './fakesys'

export type Disk = {
  /** Paths some program has open. On Windows a folder that holds one can neither be moved nor deleted, and neither can the path itself. */
  busy: Set<string>
  /** Folders nobody may write in: `rm` leaves what lies in one until they were given the right. */
  closed: Set<string>
  /** `rmdir /s` goes through a junction and empties the folder it leads to. */
  follows: boolean
  exec: (argv: readonly string[], opts?: ExecOpts) => ExecEnd | undefined
}

const OK: ExecEnd = { code: 0, stdout: '', stderr: '' }
const NO: ExecEnd = { code: 1, stdout: '', stderr: 'Access is denied.\n' }

export function diskOf(fake: FakeSys): Disk {
  const inside = (folder: string): string[] => [...fake.files.keys(), ...fake.links.keys()].filter(path => isUnder(folder, path))
  const there = (path: string): boolean => inside(path).length > 0
  const held = (folder: string): boolean => [...self.busy].some(path => isUnder(folder, path) || key(path) === key(folder))

  // The path below a folder in the spelling it was written in (`key` compares without case on Windows).
  const rest = (folder: string, path: string): string[] => {
    const parts = (one: string): string[] => norm(one).split(/[\\/]+/).filter(part => part !== '')

    return parts(path).slice(parts(folder).length)
  }

  const move = (from: string, to: string): ExecEnd => {
    if (!there(from) || there(to) || held(from)) return NO

    for (const paths of [fake.files, fake.links]) {
      for (const [path, value] of [...paths]) {
        if (!isUnder(from, path)) continue

        paths.delete(path)
        paths.set(join(to, ...rest(from, path)), value)
      }
    }

    return OK
  }

  const drop = (folder: string, follow: boolean): ExecEnd => {
    let left = false

    for (const path of inside(folder)) {
      const target = fake.links.get(path)

      if (target !== undefined && follow) for (const file of [...fake.files.keys()]) if (isUnder(target, file)) fake.files.delete(file)

      if ([...self.busy].some(one => key(one) === key(path)) || [...self.closed].some(one => isUnder(one, path))) left = true
      else if (!fake.links.delete(path)) fake.files.delete(path)
    }

    return left ? NO : OK
  }

  const self: Disk = {
    busy: new Set(),
    closed: new Set(),
    follows: false,
    exec: (argv, opts) => {
      const [program = '', ...args] = argv
      const at = (name: string): string => resolve(opts?.cwd ?? '/', name)

      if (program === 'mv') return move(at(args[0] ?? ''), at(args[1] ?? ''))
      if (program === 'rm' && args[0] === '-rf') return drop(at(args[2] ?? ''), false)

      if (program === 'find' && args.includes('chmod')) {
        self.closed.clear()

        return OK
      }

      if (program === 'cmd' && args[2] === 'move') return move(at(args[3] ?? ''), at(args[4] ?? ''))
      if (program === 'cmd' && args[2] === 'mklink') {
        fake.links.set(at(args[4] ?? ''), at(args[5] ?? ''))

        return OK
      }
      if (program === 'cmd' && args[2] === 'rmdir' && args[3] === '/s') return drop(at(args[5] ?? ''), self.follows)
      if (program === 'cmd' && args[2] === 'rmdir') return [...fake.links.keys()].some(path => key(path) === key(at(args[3] ?? '')) && fake.links.delete(path)) ? OK : NO

      return undefined
    },
  }

  return self
}
