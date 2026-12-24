// `git` on the fake machine as src/io/code.ts uses it: a store, clones of it and the repository a delivered Crew comes
// from. Unlike tests/helpers/fakegit.ts, whose answers a test declares, this one keeps commits and trees and works the
// answers out, because the tests here are about what several steps leave behind: who moved a branch, what was put
// away, what a version holds.
//
// The shapes of the answers (the words, the exit codes, the line of a refused branch) were recorded from git 2.50.1 on
// macOS, 2026-12-22, in scratch repositories. What it plays more simply than git: a merge compares whole files, so two
// changes in one file are always a conflict; line ends stay; nothing is ignored except what a clone's `info/exclude`
// names here (`.claude-plugin/types/`). A command it does not know fails the test by its answer, `fake git: …`. That
// real git does with these commands what the module needs is no matter of this file: it was run apart from the suite.

import { isDelivered } from '../../src/core/change'
import { isUnder, join, key } from '../../src/core/paths'
import type { ExecEnd, ExecOpts } from '../../src/core/types'
import type { FakeSys } from './fakesys'

type Tree = Map<string, string>
type Commit = { tree: string; parents: string[]; message: string; at: number }

export type FakeStore = {
  /** Answers one command; undefined for a program that is not git. */
  exec: (argv: string[], opts?: ExecOpts) => ExecEnd | undefined
  /** Commits what lies in a folder of the fake disk, as somebody's own git would, and makes the folder a repository. */
  commit: (folder: string, message: string) => string
  /** The files of a commit. */
  files: (commit: string) => Record<string, string>
  /** The commit a ref of a git folder names. */
  ref: (dir: string, name: string) => string | undefined
  refs: (dir: string, prefix: string) => string[]
  /** Called in front of every command with its words behind the repository's, and the git folder it works in: a test lets another session act there. */
  before: { run: ((words: string[], dir: string) => void) | undefined }
  /** Paths a folder's `.gitattributes` marks `export-ignore`; a folder ends in `/`. */
  marked: Set<string>
  /** Tells git to pass a file of a clone over, by the letter it then has in `ls-files -v`: `h` for `--assume-unchanged`, `S` for `--skip-worktree`. */
  pass: (folder: string, path: string, flag: 'h' | 'S') => void
}

const OK: ExecEnd = { code: 0, stdout: '', stderr: '' }

/** Forty hex digits that are the same for the same text. No hash of git's. */
function idOf(text: string): string {
  let out = ''

  for (let part = 0; part < 5; part++) {
    let sum = 2166136261 ^ part

    for (let at = 0; at < text.length; at++) sum = Math.imul(sum ^ (text.charCodeAt(at) + part), 16777619) >>> 0

    out += sum.toString(16).padStart(8, '0')
  }

  return out
}

/** The text of a file that stands for a repository inside a repository. */
export const LINK = 'a repository'

export function fakeStore(sys: FakeSys): FakeStore {
  const commits = new Map<string, Commit>()
  const trees = new Map<string, Tree>()
  const blobs = new Map<string, string>()
  /** Indexes by the path of their file. `unmerged`: names a stopped merge left. */
  const indexes = new Map<string, Tree>()
  const unmerged = new Map<string, Set<string>>()
  const passed = new Map<string, Map<string, string>>()
  const before: FakeStore['before'] = { run: undefined }
  const marked = new Set<string>()

  const say = (stdout: string): ExecEnd => ({ ...OK, stdout })
  const lines = (list: string[]): ExecEnd => say(list.map(one => `${one}\n`).join(''))
  const no = (code: number, stderr = ''): ExecEnd => ({ code, stdout: '', stderr })

  function treeId(tree: Tree): string {
    const id = idOf(`tree ${JSON.stringify([...tree].sort((a, b) => (a[0] < b[0] ? -1 : 1)))}`)

    trees.set(id, new Map(tree))

    for (const text of tree.values()) blobs.set(idOf(`blob ${text}`), text)

    return id
  }

  function make(commit: Commit): string {
    const id = idOf(`commit ${JSON.stringify(commit)}`)

    commits.set(id, commit)

    return id
  }

  const file = (dir: string, name: string): string => join(dir, ...name.split('/'))
  const readFile = (path: string): string | undefined => {
    for (const [name, text] of sys.files) if (key(name) === key(path)) return text

    return undefined
  }

  function ref(dir: string, name: string): string | undefined {
    const text = readFile(file(dir, name))?.trim()

    return text !== undefined && /^[0-9a-f]{40}$/.test(text) ? text : undefined
  }

  function setRef(dir: string, name: string, to: string): void {
    const log = file(dir, `logs/${name}`)

    sys.files.set(log, `${readFile(log) ?? ''}${ref(dir, name) ?? '0'.repeat(40)} ${to} Crew <crew@localhost> 0 +0000\n`)
    sys.files.set(file(dir, name), `${to}\n`)
  }

  function refs(dir: string, prefix: string): string[] {
    const base = `${key(dir)}/`

    return [...sys.files.keys()]
      .map(name => key(name))
      .filter(name => name.startsWith(base))
      .map(name => name.slice(base.length))
      .filter(name => (prefix.endsWith('/') ? name.startsWith(prefix) : name === prefix) && ref(dir, name) !== undefined)
      .sort()
  }

  function headName(dir: string): string | undefined {
    return /^ref: (\S+)/.exec(readFile(join(dir, 'HEAD')) ?? '')?.[1]
  }

  function find(dir: string, name: string): string | undefined {
    const bare = name.replace(/\^\{(commit|tree)\}$/, '')

    if (bare === 'HEAD') {
      const on = headName(dir)

      return on === undefined ? readFile(join(dir, 'HEAD'))?.trim() : ref(dir, on)
    }

    if (/^[0-9a-f]{7,39}$/.test(bare)) return [...commits.keys()].find(id => id.startsWith(bare))

    return commits.has(bare) || trees.has(bare) || blobs.has(bare) ? bare : ref(dir, bare)
  }

  function treeOf(dir: string, name: string): string | undefined {
    const id = find(dir, name)

    return id === undefined ? undefined : trees.has(id) ? id : commits.get(id)?.tree
  }

  /** The commit and everything it was made from, itself first. */
  function history(id: string | undefined): string[] {
    const seen: string[] = []
    const queue = id === undefined ? [] : [id]

    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      if (seen.includes(at)) continue

      seen.push(at)
      queue.push(...(commits.get(at)?.parents ?? []))
    }

    return seen
  }

  const record = (id: string): string => {
    const one = commits.get(id)

    return `\x1e${id}\x1f${one?.parents.join(' ')}\x1f${Math.floor((one?.at ?? 0) / 1000)}\x1f${one?.message}\n`
  }

  const filesOf = (id: string | undefined): Tree => trees.get(id ?? '') ?? new Map()

  function disk(work: string): Tree {
    const found: Tree = new Map()

    for (const [name, text] of sys.files) {
      if (!isUnder(work, name)) continue

      const path = name.replace(/\\/g, '/').slice(work.length + 1)

      if (!path.startsWith('.git/') && !path.startsWith('.claude-plugin/types/')) found.set(path, text)
    }

    return found
  }

  function writeTree(work: string, from: Tree, to: Tree): void {
    for (const path of from.keys()) if (!to.has(path)) sys.files.delete(join(work, path))
    for (const [path, text] of to) sys.files.set(join(work, path), text)
  }

  function base(a: string, b: string): string | undefined {
    const mine = new Set(history(a))

    return history(b).find(one => mine.has(one))
  }

  function commit(folder: string, message: string): string {
    const dir = join(folder, '.git')

    if (readFile(join(dir, 'HEAD')) === undefined) sys.files.set(join(dir, 'HEAD'), 'ref: refs/heads/main\n')

    const on = headName(dir) ?? 'refs/heads/main'
    const last = ref(dir, on)
    const id = make({ tree: treeId(disk(folder)), parents: last === undefined ? [] : [last], message, at: sys.clock.now })

    setRef(dir, on, id)

    return id
  }

  function run(dir: string, work: string, indexFile: string, words: string[], input: string, env: Record<string, string>): ExecEnd {
    const [verb = '', ...rest] = words
    const args = rest.filter(word => !word.startsWith('-'))
    const has = (word: string): boolean => rest.includes(word)
    const index = indexes.get(indexFile) ?? new Map<string, string>()
    const at = Number((env.GIT_COMMITTER_DATE ?? '').slice(1).split(' ')[0]) * 1000
    const stuck = unmerged.get(dir) ?? new Set<string>()
    const over = passed.get(indexFile) ?? new Map<string, string>()
    const stdin = input.split('\n').filter(line => line !== '')

    if (verb === 'init') {
      if (readFile(join(dir, 'HEAD')) === undefined) sys.files.set(join(dir, 'HEAD'), `ref: refs/heads/${rest[rest.indexOf('-b') + 1] ?? ''}\n`)
      if (readFile(join(dir, 'config')) === undefined) sys.files.set(join(dir, 'config'), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = ${work}\n`)

      return OK
    }

    if (readFile(join(dir, 'HEAD')) === undefined) return no(128, `fatal: not a git repository: '${dir}'`)

    if (verb === 'for-each-ref') {
      const patterns = args
      const option = (name: string): string | undefined => rest.find(word => word.startsWith(`--${name}=`))?.slice(name.length + 3)
      const holds = option('contains')
      const not = option('no-merged')
      const names = patterns.flatMap(pattern => refs(dir, pattern))
      const kept = names.filter(name => {
        const id = ref(dir, name)

        return (holds === undefined || history(id).includes(holds)) && (not === undefined || !history(find(dir, not)).includes(id ?? ''))
      })

      const at = (name: string): number => commits.get(ref(dir, name) ?? '')?.at ?? 0

      if (has('--sort=-committerdate')) kept.sort((a, b) => at(b) - at(a))

      return lines(kept.map(name => `${name} ${ref(dir, name)}`))
    }

    if (verb === 'cat-file' && args[0] === 'blob') {
      const [head = '', path = ''] = (args[1] ?? '').split(':')
      const text = filesOf(treeOf(dir, head)).get(path)

      return text === undefined ? no(128, `fatal: path '${path}' does not exist in '${head}'`) : say(text)
    }

    if (verb === 'cat-file') return lines(stdin.map(name => (name.endsWith('^{tree}') ? (treeOf(dir, name) === undefined ? `${name} missing` : 'tree') : commits.has(name) ? 'commit' : blobs.has(name) ? 'blob' : `${name} missing`)))

    if (verb === 'update-ref') {
      const steps = stdin.map(line => line.split(' '))

      for (const [step, name = '', , old = ''] of steps) {
        const now = ref(dir, name)

        if (step === 'create' && now !== undefined) return no(128, `fatal: cannot lock ref '${name}': reference already exists`)
        if (step === 'update' && now !== old) return no(128, `fatal: cannot lock ref '${name}': is at ${now} but expected ${old}`)
      }

      for (const [step, name = '', to = ''] of steps) {
        if (step === 'delete') sys.files.delete(file(dir, name))
        else setRef(dir, name, to)
      }

      return OK
    }

    if (verb === 'commit-tree') {
      const parents = rest.flatMap((word, n) => (word === '-p' ? [rest[n + 1] ?? ''] : []))

      return say(`${make({ tree: rest[0] ?? '', parents, message: input, at })}\n`)
    }

    if (verb === 'rev-parse' && has('--git-common-dir')) return say(`${dir}\n`)

    if (verb === 'rev-parse') {
      const name = args[0] ?? ''
      const id = name.endsWith('^{tree}') ? treeOf(dir, name) : find(dir, name)

      return id !== undefined ? say(`${id}\n`) : has('--quiet') ? no(1) : no(128, `fatal: Needed a single revision`)
    }

    if (verb === 'merge-base' && has('--is-ancestor')) {
      const [a, b] = args.map(name => find(dir, name))

      return a === undefined || b === undefined ? no(128, 'fatal: Not a valid commit name') : history(b).includes(a) ? OK : no(1)
    }

    if (verb === 'merge-base' && has('--independent')) return lines(args.filter(one => !args.some(other => other !== one && history(other).includes(one))))

    if (verb === 'merge-base') {
      const found = base(find(dir, args[0] ?? '') ?? '', find(dir, args[1] ?? '') ?? '')

      return found === undefined ? no(1) : say(`${found}\n`)
    }

    if (verb === 'log' && has('--not')) {
      // The commits of a clone's own: with the files a merge has otherwise than each of its parents, or the merges whose words match.
      const cut = rest.indexOf('--not')
      const out = new Set(rest.slice(cut + 1, -1).flatMap(name => history(find(dir, name))))
      const own = history(find(dir, rest[cut - 1] ?? '')).filter(id => !out.has(id))
      const words = rest.flatMap(word => (word.startsWith('--grep=') ? [new RegExp(word.slice(7), 'm')] : []))

      return say(
        own
          .map(id => {
            const { parents, message, tree } = commits.get(id) ?? { parents: [], message: '', tree: '' }

            if (has('--merges')) return parents.length > 1 && words.some(word => word.test(message)) ? `${parents.join(' ')}\n` : ''

            const names = [...filesOf(tree)].filter(([path, text]) => parents.every(parent => filesOf(treeOf(dir, parent)).get(path) !== text)).map(([path]) => path)

            return `\x1e${id}\x1f${parents.join(' ')}\x1f${message}\x1f\n\n${names.join('\n')}\n`
          })
          .join(''),
      )
    }

    if (verb === 'log' && rest.some(word => word.startsWith('--glob='))) {
      const all = rest.slice(1, -1).flatMap(name => (name.startsWith('--glob=') ? refs(dir, name.slice(7).replace('*', '')) : [name]))

      return say([...new Set(all.flatMap(name => history(find(dir, name))))].map(record).join(''))
    }

    if (verb === 'log') {
      const tips = args.filter(name => !name.startsWith('^')).map(name => find(dir, name))
      const without = new Set(args.filter(name => name.startsWith('^')).flatMap(name => history(find(dir, name.slice(1)))))
      const walked = has('--no-walk') ? tips : has('--first-parent') ? [] : history(tips[0])

      if (has('--first-parent')) for (let id = tips[0]; id !== undefined; id = commits.get(id)?.parents[0]) walked.push(id)

      if (tips.some(id => id === undefined || !commits.has(id))) return no(128, 'fatal: bad object')

      return say(
        walked
          .filter(id => id !== undefined && !without.has(id))
          .slice(0, has('-1') ? 1 : undefined)
          .map(id => record(id ?? ''))
          .join(''),
      )
    }

    if (verb === 'rev-list' && has('--stdin')) {
      const out = new Set(stdin.filter(name => name.startsWith('^')).flatMap(name => history(find(dir, name.slice(1)))))

      return lines([...new Set(stdin.filter(name => !name.startsWith('^')).flatMap(name => history(find(dir, name))))].filter(id => !out.has(id)))
    }

    if (verb === 'rev-list') {
      const cut = rest.indexOf('--not')
      const out = new Set(rest.slice(cut + 1).flatMap(name => (name.startsWith('--glob=') ? refs(dir, name.slice(7).replace('*', '')) : [name])).flatMap(name => history(find(dir, name))))
      const start = rest[0] === '-n' ? rest[2] : rest[0]
      const found = history(find(dir, start ?? '')).filter(id => !out.has(id))

      return lines(rest[0] === '-n' ? found.slice(0, 1) : found)
    }

    if (verb === 'read-tree') {
      const id = treeOf(dir, args[0] ?? '')

      if (id === undefined) return no(128, `fatal: Not a valid object name ${args[0]}`)

      indexes.set(indexFile, new Map(filesOf(id)))

      return OK
    }

    if (verb === 'ls-tree' && has('--name-only')) return say([...new Set([...filesOf(treeOf(dir, args[0] ?? '')).keys()].map(path => path.split('/')[0]))].map(name => `${name}\0`).join(''))
    if (verb === 'ls-tree') return lines([...filesOf(treeOf(dir, args[0] ?? ''))].map(([path, text]) => `100644 blob ${idOf(`blob ${text}`)}\t${path}`))
    if (verb === 'ls-files' && has('--unmerged')) return say([...stuck].flatMap(path => [1, 2, 3].map(stage => `M 100644 ${'0'.repeat(40)} ${stage}\t${path}\0`)).join(''))
    if (verb === 'ls-files' && has('--stage')) return say([...index].map(([path, text]) => `${over.get(path) ?? 'H'} ${text === LINK ? `160000 ${'0'.repeat(40)}` : `100644 ${idOf(`blob ${text}`)}`} 0\t${path}\0`).join(''))
    if (verb === 'ls-files') return lines([...index.keys()])

    if (verb === 'add') {
      // With paths behind `--` it is the taking in of a delivered folder, whose words are the module's own.
      const all = disk(work)

      for (const path of over.keys()) {
        const text = index.get(path)

        if (text !== undefined) all.set(path, text)
      }

      indexes.set(indexFile, has('--') ? new Map([...all].filter(([path]) => isDelivered(path) && rest.includes(`:(top,literal)${path.split('/')[0]}`))) : all)
      unmerged.delete(dir)

      return OK
    }

    if (verb === 'write-tree') return say(`${treeId(index)}\n`)
    if (verb === 'pack-objects') return OK
    if (verb === 'check-attr') return lines(stdin.map(path => `${path}: export-ignore: ${marked.has(path) ? 'set' : 'unspecified'}`))

    if (verb === 'update-index' && has('-z')) {
      for (const line of input.split('\0')) {
        const [head = '', path = ''] = line.split('\t')

        over.delete(path)

        if (head.startsWith('0 ')) index.delete(path)
      }

      return OK
    }

    if (verb === 'update-index') {
      const taken: Tree = new Map()

      for (const line of stdin) {
        const [head = '', path = ''] = line.split('\t')

        taken.set(path, blobs.get(head.split(' ')[2] ?? '') ?? '')
      }

      indexes.set(indexFile, taken)

      return OK
    }

    if (verb === 'checkout-index') {
      writeTree(work, new Map(), index)

      return OK
    }

    if (verb === 'diff-files') return lines([...index].filter(([path, text]) => readFile(join(work, path)) !== text).map(([path]) => path))

    if (verb === 'diff-tree') {
      const cut = rest.indexOf('--')
      const [a, b] = rest.slice(0, cut).filter(word => !word.startsWith('-')).map(name => filesOf(treeOf(dir, name)))
      const only = rest.find(word => word.startsWith('-G'))?.slice(2)
      const under = rest.slice(cut + 1)
      const names = [...new Set([...(a ?? new Map<string, string>()).keys(), ...(b ?? new Map<string, string>()).keys()])].sort()

      return lines(
        names.filter(path => {
          const [left, right] = [a?.get(path), b?.get(path)]
          const [was, is] = [left?.split('\n') ?? [], right?.split('\n') ?? []]
          const moved = [...was.filter(line => !is.includes(line)), ...is.filter(line => !was.includes(line))]

          return left !== right && under.some(one => path === one || path.startsWith(`${one}/`)) && (only === undefined || moved.some(line => new RegExp(only).test(line)))
        }),
      )
    }

    if (verb === 'status') {
      if (readFile(join(dir, 'index'))?.startsWith('broken') === true) return no(128, 'fatal: index file corrupt')
      if (!has('-z')) return OK

      // With `-z` what differs is asked for: the files against the last commit, new ones with `??`.
      const [is, was] = [disk(work), filesOf(treeOf(dir, 'HEAD')) ?? new Map<string, string>()]
      const entries = [...new Set([...was.keys(), ...is.keys()])].sort().flatMap(path => (was.get(path) === is.get(path) ? [] : [`${!was.has(path) ? '??' : !is.has(path) ? ' D' : ' M'} ${path}\0`]))

      return say(entries.join(''))
    }
    if (verb === 'diff') return treeId(index) === treeOf(dir, 'HEAD') ? OK : no(1)

    if (verb === 'fetch') {
      const cut = rest.findIndex(word => !word.startsWith('-'))
      const from = rest[cut] ?? ''

      if (readFile(join(from, 'HEAD')) === undefined) return no(128, `fatal: '${from}' does not appear to be a git repository`)

      for (const spec of rest.slice(cut + 1)) {
        const [source = '', to = ''] = spec.replace(/^\+/, '').split(':')
        const id = find(from, source)

        // A commit alone: its objects come, and no branch names them.
        if (to === '') continue
        if (!source.endsWith('*') && id !== undefined) setRef(dir, to, id)
        if (!source.endsWith('*')) continue

        const [left, right] = [source.slice(0, -1), to.slice(0, -1)]

        if (has('--prune')) for (const name of refs(dir, right)) if (ref(from, left + name.slice(right.length)) === undefined) sys.files.delete(file(dir, name))
        for (const name of refs(from, left)) setRef(dir, right + name.slice(left.length), ref(from, name) ?? '')
      }

      return OK
    }

    // What is left moves HEAD of a clone.
    const on = headName(dir)
    const put = (id: string): void => (on === undefined ? void sys.files.set(join(dir, 'HEAD'), `${id}\n`) : setRef(dir, on, id))
    const head = find(dir, 'HEAD')

    if (verb === 'commit') {
      const other = readFile(join(dir, 'MERGE_HEAD'))?.trim()

      put(make({ tree: treeId(index), parents: [head, other].filter(one => one !== undefined), message: input, at }))
      sys.files.delete(join(dir, 'MERGE_HEAD'))

      return OK
    }

    if (verb === 'checkout') {
      const to = find(dir, args.at(-1) ?? '')

      if (to === undefined) return no(128, `fatal: '${args.at(-1)}' is not a commit and a branch 'work' cannot be created from it`)

      const tree = filesOf(treeOf(dir, to))

      writeTree(work, new Map([...index].filter(([path]) => !over.has(path))), new Map([...tree].filter(([path]) => !over.has(path))))
      indexes.set(indexFile, new Map(tree))
      unmerged.delete(dir)
      sys.files.delete(join(dir, 'MERGE_HEAD'))
      sys.files.set(join(dir, 'HEAD'), 'ref: refs/heads/work\n')
      setRef(dir, 'refs/heads/work', to)

      return OK
    }

    if (verb === 'merge') {
      const other = find(dir, args.at(-1) ?? '')

      if (head === undefined || other === undefined) return no(1, 'merge: not something we can merge')
      if (history(head).includes(other)) return OK

      const [old, mine, theirs] = [filesOf(treeOf(dir, base(head, other) ?? '')), filesOf(treeOf(dir, head)), filesOf(treeOf(dir, other))]
      const next: Tree = new Map()
      const clash = new Set<string>()

      for (const path of new Set([...mine.keys(), ...theirs.keys()])) {
        const [was, a, b] = [old.get(path), mine.get(path), theirs.get(path)]
        const text = a === b || b === was ? a : a === was ? b : `<<<<<<< HEAD\n${a}=======\n${b}>>>>>>> ${args.at(-1)}\n`

        if (a !== b && b !== was && a !== was) clash.add(path)
        if (text !== undefined) next.set(path, text)
      }

      writeTree(work, mine, next)
      indexes.set(indexFile, next)

      if (clash.size > 0) {
        unmerged.set(dir, clash)
        sys.files.set(join(dir, 'MERGE_HEAD'), `${other}\n`)
        sys.files.set(join(dir, 'MERGE_MSG'), `Merge\n\n# Conflicts:\n${[...clash].map(name => `#\t${name}\n`).join('')}`)

        return { code: 1, stdout: [...clash].map(name => `CONFLICT (content): Merge conflict in ${name}\n`).join(''), stderr: '' }
      }

      put(make({ tree: treeId(next), parents: [head, other], message: rest[rest.indexOf('-m') + 1] ?? '', at }))

      return OK
    }

    return no(1, `fake git: ${words.join(' ')}`)
  }

  return {
    before,
    marked,
    pass: (folder, path, flag) => {
      const index = join(folder, '.git', 'index')

      passed.set(index, (passed.get(index) ?? new Map<string, string>()).set(path, flag))
    },
    ref,
    refs,
    commit,
    files: id => Object.fromEntries(filesOf(commits.get(id)?.tree)),
    exec: (argv, opts) => {
      if (argv[0] === 'mv') {
        const [from, to] = [join(opts?.cwd ?? '', argv[1] ?? ''), join(opts?.cwd ?? '', argv[2] ?? '')]

        for (const [name, text] of [...sys.files]) {
          if (!isUnder(from, name)) continue

          sys.files.delete(name)
          sys.files.set(to + name.slice(from.length), text)
        }

        for (const [name, leads] of [...sys.links]) {
          if (!isUnder(from, name)) continue

          sys.links.delete(name)
          sys.links.set(to + name.slice(from.length), leads)
        }

        indexes.delete(join(from, '.git', 'index'))

        return OK
      }

      if (argv[0] !== 'git') return undefined

      let at = 1
      let dir = ''
      let work = ''

      for (; at < argv.length; at++) {
        const word = argv[at] ?? ''

        if (word === '-c') at++
        else if (word.startsWith('--git-dir=')) dir = word.slice(10)
        else if (word.startsWith('--work-tree=')) work = word.slice(12)
        else if (!word.startsWith('--')) break
      }

      const words = argv.slice(at)

      before.run?.(words, dir)

      return run(dir, work, opts?.env?.GIT_INDEX_FILE ?? '', words, opts?.stdin ?? '', opts?.env ?? {})
    },
  }
}
