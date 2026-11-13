// `git` on the fake machine, for every test that goes through a real hire: the handful of commands the office runs
// (src/io/git.ts), answered from repos a test declares and from the files of the fake disk. With it the three programs
// that copy one file for `/crew bring` (`mkdir -p`, `cp -p`, and `robocopy` on Windows).
//
// The answers (texts, exit codes, what a failed command leaves behind) were recorded from git 2.50.1 on macOS,
// 2026-11-11, in a scratch repo: do not invent an answer here, record it. That goes for a checkout that is killed
// midway too (`cutOff`): the worktree stays locked, one `--force` does not remove it, two make git forget it and
// leave its files. And for a working tree whose folder was moved by hand (`moved`): git still names the old folder
// and calls it prunable, git asked inside the moved folder still answers, and `worktree repair` relinks it. `robocopy`
// could not be run: its exit codes are the ones its manual gives (0 nothing copied, 1 copied, 8 and up a failure).
//
// A working tree's tracked files are the files below its folder on the fake disk, less what the repo lists as
// untracked there. `worktree add -B … HEAD` writes them below the new folder (a folder exists on the fake disk once a
// file lies in it) and remembers them as what the new branch holds; `worktree add <path> <branch>` writes what that
// branch holds; `worktree remove` takes the files away again.

import { basename, dirname, isUnder, join, key, norm } from '../../src/core/paths'
import type { FakeSys } from './fakesys'

export type GitAnswer = { code: number; stdout: string; stderr: string }

export type FakeRepo = {
  /** The main working tree's folder. */
  top: string
  /** Every working tree by the folder git knows it by, with the branch it has checked out (`''` = on no branch). The first is the main one. */
  trees: Map<string, string>
  branches: Set<string>
  /** `git init` and nothing committed. */
  empty: boolean
  /** What git does not track in the main working tree, ignored or not, relative to its top; a folder ends in `/`. */
  untracked: string[]
  /** The same for any other working tree, by `key` of its folder. A tree that is not named here has nothing untracked. */
  others: Map<string, string[]>
  /** Entries of `git status --porcelain -z` for tracked files of the main working tree: ` M src/a.go`; a rename is two, `R  new` and then `old`. */
  changed: string[]
  /** Working trees whose checkout was cut off: git keeps them locked ("initializing") and never prunes them. */
  locked: Set<string>
  /** Working trees whose folder was moved by hand: the folder git still names → where the files lie now. */
  moved: Map<string, string>
  /** What a branch made by `worktree add -B … HEAD` held when it was made: path below the top → text. */
  held: Map<string, Map<string, string>>
}

export type FakeGit = {
  /**
   * Declares a repo at `top` (one commit, on `main`, nothing untracked or changed, unless `init` says otherwise) and
   * answers it. A repo that is declared there already is answered as it is, with what `init` names put in its place.
   */
  repo: (top: string, init?: { branch?: string; empty?: boolean; untracked?: string[]; changed?: string[] }) => FakeRepo
  /** One more working tree of the boss's own, as `git worktree add <folder>` in his repo leaves it; `untracked`: what git does not track there. */
  linked: (top: string, folder: string, branch: string, init?: { untracked?: string[] }) => void
  /**
   * A working tree's folder was moved by hand, as when the whole office folder is: its files lie at `now`, and his
   * repo still names `was`. (Files still below `was` are moved; a tree that already lies at `now` only gets its old
   * name back, as if it had come from there.)
   */
  moved: (was: string, now: string) => void
  /** The answer to a command, or undefined when it is none of the programs played here. */
  exec: (argv: string[]) => GitAnswer | undefined
  /** Every command answered here, as it was run. */
  ran: string[][]
  /** The words after `git [-C <folder>] [-c <setting>]` of every git command, joined by spaces: `worktree list --porcelain -z`. */
  asked: string[]
  /** The next git command whose words start with `words` (`worktree add`) answers this instead, once; nothing is changed. */
  script: (words: string, answer: GitAnswer) => void
  /** Git is not installed: the command cannot start. */
  missing: boolean
  /**
   * The next `worktree add` is killed midway (the engine's time limit): the branch and the worktree are made, a part
   * of the files is written, the worktree stays locked, and the command answers as one the engine ended.
   */
  cutOff: boolean
}

const OK: GitAnswer = { code: 0, stdout: '', stderr: '' }
/** The commit every fake repo stands at. */
const HEAD = 'fef4adb254f537c3a2839056c7984f361191f112'

function fatal(text: string, code = 128): GitAnswer {
  return { code, stdout: '', stderr: `fatal: ${text}\n` }
}

function segments(path: string): string[] {
  return norm(path)
    .split(/[\\/]+/)
    .filter(part => part !== '')
}

/** `child` as a path below `parent`, written with `/` and in its own letter case; `''` for the folder itself. */
function below(parent: string, child: string): string {
  return segments(child).slice(segments(parent).length).join('/')
}

export function fakeGit(fake: FakeSys): FakeGit {
  const repos: FakeRepo[] = []
  const scripted: { words: string; answer: GitAnswer }[] = []

  const exists = (folder: string): boolean => [...fake.files.keys()].some(name => isUnder(folder, name))
  const textAt = (path: string): string | undefined => fake.files.get([...fake.files.keys()].find(name => key(name) === key(path)) ?? '')

  // The working tree a folder lies in: the deepest one that holds it. `tree` is where its files lie, `name` the
  // folder git knows it by: another one once the tree was moved by hand.
  const treeOf = (folder: string): { repo: FakeRepo; tree: string; name: string } | undefined => {
    let found: { repo: FakeRepo; tree: string; name: string } | undefined

    for (const repo of repos) {
      for (const name of repo.trees.keys()) {
        const tree = repo.moved.get(name) ?? name

        if (isUnder(tree, folder) && (found === undefined || key(tree).length > key(found.tree).length)) found = { repo, tree, name }
      }
    }

    return found
  }

  const othersOf = (repo: FakeRepo, name: string): string[] => (key(name) === key(repo.top) ? repo.untracked : (repo.others.get(key(name)) ?? []))

  // The files git tracks in one working tree, relative to its top: what lies below it on the disk, less the untracked
  // ones, git's own folder, and the folders of other working trees.
  const tracked = (repo: FakeRepo, tree: string, name: string): string[] =>
    [...fake.files.keys()]
      .filter(file => isUnder(tree, file) && key(treeOf(file)?.tree ?? '') === key(tree))
      .map(file => below(tree, file))
      .filter(rel => rel !== '.git' && !rel.startsWith('.git/') && !othersOf(repo, name).some(entry => (entry.endsWith('/') ? `${rel}/`.startsWith(entry) : rel === entry)))

  // Git knows a working tree by another folder from now on; its place in the list stays.
  const rename = (repo: FakeRepo, from: string, to: string): void => {
    repo.trees = new Map([...repo.trees].map(([name, branch]) => [name === from ? to : name, branch]))
    repo.moved.delete(from)

    if (repo.locked.delete(from)) repo.locked.add(to)
  }

  const forget = (repo: FakeRepo, name: string): void => {
    repo.trees.delete(name)
    repo.moved.delete(name)
    repo.locked.delete(name)
  }

  function git(dir: string, words: string[]): GitAnswer {
    const at = treeOf(dir)
    const [verb = '', ...rest] = words

    if (!exists(dir)) return fatal(`cannot change to '${dir}': No such file or directory`)

    if (at === undefined) {
      // Recorded: a folder that was a working tree and whose entry git has forgotten names that entry.
      const link = /^gitdir: (.+)$/m.exec(textAt(join(dir, '.git')) ?? '')?.[1]

      return fatal(link === undefined ? 'not a git repository (or any of the parent directories): .git' : `not a git repository: ${link}`)
    }

    const { repo, tree, name } = at
    const files = (): string[] => tracked(repo, tree, name)

    if (verb === 'rev-parse' && rest.includes('--show-toplevel')) {
      const prefix = below(tree, dir)

      return { code: 0, stdout: `${tree}\n${prefix === '' ? '' : `${prefix}/`}\n${join(repo.top, '.git')}\n`, stderr: '' }
    }

    if (verb === 'rev-parse' && rest.includes('--git-common-dir')) return { code: 0, stdout: `${join(repo.top, '.git')}\n`, stderr: '' }
    if (verb === 'rev-parse' && rest.includes('--is-inside-work-tree')) return { code: 0, stdout: 'true\n', stderr: '' }

    // Recorded: the commit when the branch is there; nothing, and exit 1, when it is not.
    if (verb === 'rev-parse' && rest.includes('--verify')) return repo.branches.has((rest[rest.length - 1] ?? '').replace(/^refs\/heads\//, '')) ? { code: 0, stdout: `${HEAD}\n`, stderr: '' } : { code: 1, stdout: '', stderr: '' }

    // The short name of the commit a working tree stands on.
    if (verb === 'rev-parse' && rest.includes('--short')) return repo.empty ? fatal('Needed a single revision') : { code: 0, stdout: `${HEAD.slice(0, 7)}\n`, stderr: '' }

    if (verb === 'symbolic-ref') {
      const branch = repo.trees.get(name) ?? ''

      return branch === '' ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: `${branch}\n`, stderr: '' }
    }

    if (verb === 'cat-file') {
      const spec = rest[rest.length - 1] ?? ''

      if (repo.empty) return fatal(`Not a valid object name ${spec}`)
      if (spec === 'HEAD^{tree}') return OK

      const path = spec.replace(/^HEAD:/, '')

      if (files().some(rel => rel === path || rel.startsWith(`${path}/`))) return OK

      return fatal(exists(join(tree, path)) ? `path '${path}' exists on disk, but not in 'HEAD'` : `path '${path}' does not exist in 'HEAD'`)
    }

    if (verb === 'worktree' && rest[0] === 'prune') {
      for (const folder of [...repo.trees.keys()]) if (key(folder) !== key(repo.top) && !exists(folder) && !repo.locked.has(folder)) forget(repo, folder)

      return OK
    }

    if (verb === 'worktree' && rest[0] === 'unlock') {
      const path = norm(rest[rest.length - 1] ?? '')
      const folder = [...repo.trees.keys()].find(one => key(one) === key(path))

      if (folder === undefined) return fatal(`'${path}' is not a working tree`)
      if (!repo.locked.delete(folder)) return fatal(`'${path}' is not locked`)

      return OK
    }

    if (verb === 'worktree' && rest[0] === 'add') {
      // `add -B <branch> <path> HEAD` makes or resets the branch; `add <path> <branch>` checks an existing one out.
      const made = rest.includes('-B')
      const [first = '', second = ''] = rest.slice(1).filter(word => word !== '-B')
      const branch = made ? first : second
      const path = norm(made ? second : first)
      const holder = [...repo.trees].find(([, held]) => held === branch)?.[0]

      if (made && repo.empty) return fatal('invalid reference: HEAD')
      if (!made && !repo.branches.has(branch)) return fatal(`invalid reference: ${branch}`)

      const preparing = made ? `Preparing worktree (${repo.branches.has(branch) ? `resetting branch '${branch}'; was at ${HEAD.slice(0, 7)}` : `new branch '${branch}'`})\n` : `Preparing worktree (checking out '${branch}')\n`

      // Recorded: a branch is checked out in one working tree, and one whose folder is gone holds it all the same,
      // at this very path too. With `-B` git says so at once, without it after its line of progress.
      if (holder !== undefined) return { code: 128, stdout: '', stderr: `${made ? '' : preparing}fatal: '${branch}' is already used by worktree at '${holder}'\n` }

      // Recorded: the branch is made before git finds the folder taken, or the path still known to it.
      repo.branches.add(branch)

      if (exists(path)) return { code: 128, stdout: '', stderr: `${preparing}fatal: '${path}' already exists\n` }
      if ([...repo.trees.keys()].some(one => key(one) === key(path))) return { code: 128, stdout: '', stderr: `${preparing}fatal: '${path}' is a missing but already registered worktree;\nuse 'add -f' to override, or 'prune' or 'remove' to clear\n` }

      // What the branch holds: the commit of the folder the command runs in when the branch is made there, else what
      // it held when it was made (a branch nobody made here holds what the main working tree does).
      const commit = made || !repo.held.has(branch) ? new Map((made ? files() : tracked(repo, repo.top, repo.top)).map(rel => [rel, textAt(join(made ? tree : repo.top, rel)) ?? ''])) : (repo.held.get(branch) ?? new Map<string, string>())

      if (made) repo.held.set(branch, commit)

      if (self.cutOff) {
        // Recorded with a repo of 20,000 files and `kill -9` a quarter of a second into the checkout.
        self.cutOff = false
        fake.files.set(join(path, '.git'), `gitdir: ${join(repo.top, '.git', 'worktrees', basename(path))}\n`)
        fake.files.set(join(path, [...commit.keys()][0] ?? 'half'), '')
        repo.trees.set(path, branch)
        repo.locked.add(path)

        return { code: -1, stdout: '', stderr: 'the command was still running after 600000 ms' }
      }

      for (const [rel, text] of commit) fake.files.set(join(path, rel), text)

      fake.files.set(join(path, '.git'), `gitdir: ${join(repo.top, '.git', 'worktrees', basename(path))}\n`)
      repo.trees.set(path, branch)

      return { code: 0, stdout: `HEAD is now at ${HEAD.slice(0, 7)} first\n`, stderr: preparing }
    }

    if (verb === 'worktree' && rest[0] === 'list') {
      const end = rest.includes('-z') ? '\0' : '\n'
      // Git for Windows writes every path with forward slashes, however the folder was named to it.
      const shown = (folder: string): string => (/^[A-Za-z]:/.test(folder) ? folder.replace(/\\/g, '/') : folder)
      const records = [...repo.trees].map(([folder, branch]) => [
        `worktree ${shown(folder)}`,
        `HEAD ${HEAD}`,
        branch === '' ? 'detached' : `branch refs/heads/${branch}`,
        ...(repo.locked.has(folder) ? ['locked initializing'] : []),
        ...(key(folder) !== key(repo.top) && !exists(folder) && !repo.locked.has(folder) ? ['prunable gitdir file points to non-existent location'] : []),
        '',
      ])

      return { code: 0, stdout: records.flat().map(line => line + end).join(''), stderr: '' }
    }

    if (verb === 'worktree' && rest[0] === 'remove') {
      const path = norm(rest[rest.length - 1] ?? '')
      const folder = [...repo.trees.keys()].find(one => key(one) === key(path))

      if (folder !== undefined && key(folder) === key(repo.top)) return fatal(`'${path}' is a main working tree`)
      if (folder === undefined) return fatal(`'${path}' is not a working tree`)
      // Recorded: one `--force` is refused for a locked worktree.
      if (repo.locked.has(folder) && rest.filter(word => word === '--force').length < 2) return { code: 128, stdout: '', stderr: "fatal: cannot remove a locked working tree, lock reason: initializing\nuse 'remove -f -f' to override or unlock first\n" }
      // Recorded: a folder that is there without its `.git` is not removed, locked or not; one that is gone
      // altogether is forgotten without a word.
      if (exists(folder) && !exists(join(folder, '.git'))) return fatal(`validation failed, cannot remove working tree: '${join(folder, '.git')}' does not exist`)

      if (repo.locked.has(folder)) {
        const left = exists(folder)

        forget(repo, folder)

        // Recorded: git forgets the worktree and leaves what the cut-off checkout had written.
        return left ? { code: 255, stdout: '', stderr: `error: failed to delete '${path}': Directory not empty\n` } : OK
      }

      for (const file of [...fake.files.keys()]) if (isUnder(folder, file)) fake.files.delete(file)

      forget(repo, folder)

      return OK
    }

    if (verb === 'worktree' && rest[0] === 'repair') {
      const path = norm(rest[rest.length - 1] ?? '')
      const was = [...repo.moved].find(([, now]) => key(now) === key(path))?.[0]

      if (was !== undefined) {
        rename(repo, was, path)

        // Recorded: git names the entry it corrected, and lists the tree under its new folder from then on.
        return { code: 0, stdout: '', stderr: `repair: gitdir incorrect: ${join(repo.top, '.git', 'worktrees', basename(path), 'gitdir')}\n` }
      }

      if ([...repo.trees.keys()].some(one => key(one) === key(path))) return OK
      if (!exists(dirname(path))) return fatal(`Invalid path '${dirname(path)}': No such file or directory`)

      // Recorded for a plain folder, and for a copy whose entry this repo has forgotten. (A working tree of ANOTHER
      // repo is not played: real git hands it an entry of this repo that has the same name, which the office never
      // asks for.)
      const link = /^gitdir: (.+)$/m.exec(textAt(join(path, '.git')) ?? '')?.[1]

      if (exists(path) && link === undefined) return { code: 1, stdout: '', stderr: `error: unable to locate repository; .git file broken: ${join(path, '.git')}\n` }
      if (exists(path) && link !== undefined && isUnder(join(repo.top, '.git'), link)) return { code: 1, stdout: '', stderr: `error: unable to locate repository; .git file does not reference a repository: ${join(path, '.git')}\n` }
    }

    if (verb === 'branch' && rest[0] === '-D') {
      const branch = rest[1] ?? ''
      const holder = [...repo.trees].find(([, held]) => held === branch)?.[0]

      if (holder !== undefined) return { code: 1, stdout: '', stderr: `error: cannot delete branch '${branch}' used by worktree at '${holder}'\n` }
      if (!repo.branches.delete(branch)) return { code: 1, stdout: '', stderr: `error: branch '${branch}' not found\n` }

      repo.held.delete(branch)

      return { code: 0, stdout: `Deleted branch ${branch} (was ${HEAD.slice(0, 7)}).\n`, stderr: '' }
    }

    if (verb === 'for-each-ref') {
      const under = rest[rest.length - 1] ?? ''

      return { code: 0, stdout: [...repo.branches].filter(branch => `refs/heads/${branch}`.startsWith(under)).sort().map(branch => `${HEAD} commit\trefs/heads/${branch}\n`).join(''), stderr: '' }
    }

    if (verb === 'ls-files' && rest.includes('--others')) {
      const prefix = below(tree, dir)
      const names = othersOf(repo, name).filter(entry => prefix === '' || entry.startsWith(`${prefix}/`)).map(entry => (prefix === '' ? entry : entry.slice(prefix.length + 1)))

      return { code: 0, stdout: names.map(one => `${one}\0`).join(''), stderr: '' }
    }

    if (verb === 'ls-files') {
      const file = rest[rest.length - 1] ?? ''
      const prefix = below(tree, dir)

      return { code: 0, stdout: files().includes(prefix === '' ? file : `${prefix}/${file}`) ? `${file}\0` : '', stderr: '' }
    }

    if (verb === 'status') return { code: 0, stdout: [...(key(name) === key(repo.top) ? repo.changed : []), ...othersOf(repo, name).map(entry => `?? ${entry}`)].map(entry => `${entry}\0`).join(''), stderr: '' }

    return { code: 129, stdout: '', stderr: `fake git: no answer recorded for: ${words.join(' ')}\n` }
  }

  const ran: string[][] = []
  const asked: string[] = []
  const note = (argv: string[], answer: GitAnswer): GitAnswer => {
    ran.push([...argv])

    return answer
  }

  const self: FakeGit = {
    repo: (top, init = {}) => {
      const known = repos.find(one => key(one.top) === key(top))

      if (known !== undefined) {
        if (init.branch !== undefined) known.trees.set(known.top, init.branch)
        if (init.empty !== undefined) known.empty = init.empty
        if (init.untracked !== undefined) known.untracked = init.untracked
        if (init.changed !== undefined) known.changed = init.changed

        return known
      }

      const repo: FakeRepo = {
        top: norm(top),
        trees: new Map([[norm(top), init.branch ?? 'main']]),
        branches: new Set(init.branch === '' ? [] : [init.branch ?? 'main']),
        empty: init.empty === true,
        untracked: init.untracked ?? [],
        others: new Map(),
        changed: init.changed ?? [],
        locked: new Set(),
        moved: new Map(),
        held: new Map(),
      }

      repos.push(repo)

      return repo
    },

    linked: (top, folder, branch, init = {}) => {
      const repo = repos.find(one => key(one.top) === key(top))

      if (repo === undefined) throw new Error(`fake git: no repo at ${top}`)

      repo.trees.set(norm(folder), branch)

      if (branch !== '') repo.branches.add(branch)
      if (init.untracked !== undefined) repo.others.set(key(folder), init.untracked)
    },

    moved: (was, now) => {
      const from = norm(was)
      const to = norm(now)

      for (const repo of repos) {
        const name = [...repo.trees.keys()].find(one => key(one) === key(to) || key(one) === key(from))

        if (name === undefined) continue

        for (const file of [...fake.files.keys()]) {
          if (!isUnder(from, file)) continue

          fake.files.set(join(to, below(from, file)), fake.files.get(file) ?? '')
          fake.files.delete(file)
        }

        rename(repo, name, from)
        repo.moved.set(from, to)

        return
      }

      throw new Error(`fake git: no working tree at ${now} or ${was}`)
    },

    exec: argv => {
      const [program = '', ...args] = argv

      if (program === 'mkdir' && args[0] === '-p') return note(argv, OK)

      if (program === 'cp' && args[0] === '-p') {
        const [from = '', to = ''] = args.slice(1)
        const stored = [...fake.files.keys()].find(name => key(name) === key(from))

        if (stored === undefined) return note(argv, { code: 1, stdout: '', stderr: `cp: ${from}: No such file or directory\n` })

        fake.files.set(to, fake.files.get(stored) ?? '')

        return note(argv, OK)
      }

      if (program === 'robocopy') {
        const [fromDir = '', toDir = '', file = ''] = args
        const stored = [...fake.files.keys()].find(name => key(name) === key(join(fromDir, file)))

        if (stored !== undefined) fake.files.set(join(toDir, file), fake.files.get(stored) ?? '')

        return note(argv, { code: stored === undefined ? 0 : 1, stdout: '', stderr: '' })
      }

      if (program !== 'git') return undefined
      // A program that is not there cannot start, whatever it is asked: its version too.
      if (self.missing) return { code: -1, stdout: '', stderr: 'spawn git ENOENT' }

      // `git [-C <folder>] [-c <setting>] [--literal-pathspecs] [--no-optional-locks] <verb> …`
      let dir = ''
      let at = 0

      for (; at < args.length; at++) {
        if (args[at] === '-C') dir = args[++at] ?? ''
        else if (args[at] === '-c') at++
        else if (args[at] !== '--literal-pathspecs' && args[at] !== '--no-optional-locks') break
      }

      const words = args.slice(at)
      const said = words.join(' ')

      asked.push(said)

      const planned = scripted.findIndex(one => said === one.words || said.startsWith(`${one.words} `))

      if (planned >= 0) return note(argv, scripted.splice(planned, 1)[0]?.answer ?? OK)
      if (said === '--version') return note(argv, { code: 0, stdout: 'git version 2.50.1 (Apple Git-155)\n', stderr: '' })

      return note(argv, git(norm(dir), words))
    },

    ran,
    asked,
    script: (words, answer) => void scripted.push({ words, answer }),
    missing: false,
    cutOff: false,
  }

  return self
}
