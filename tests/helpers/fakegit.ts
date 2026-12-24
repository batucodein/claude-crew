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
// The two questions asked where a run is settled (`stateOf`) were recorded from the same git on 2026-11-25: `status
// --porcelain -z --branch` starts with `## <branch>` and a NUL, `log -1 --format=%h` prints the commit's first seven
// characters. Their answers on a commit that is no branch's (`## HEAD (no branch)`) and in a repo without a commit
// (`## No commits yet on <branch>`, and `log` refusing with exit 128) could not be recorded: they are as git's own
// source writes them.
//
// Where a working tree's git folder lies (`rev-parse --absolute-git-dir`, G11) was recorded from the same git on
// 2026-12-03: `<top>/.git` for the main working tree, asked in a folder below its top too, `<top>/.git/worktrees/<name>`
// for a linked one, a space in the path written as it is, and exit 128 outside a repository. What a `HEAD` file there
// holds was recorded with it: `ref: refs/heads/<branch>` and a line feed, the commit's 40 hex characters on no
// branch, `ref: refs/heads/.invalid` in a repository of the reftable format. The fake writes no `HEAD` file by
// itself: a test that wants a branch read puts the file on the disk. That Git for Windows answers with `/` is as its
// other answers here are played; it was not recorded.
//
// How git names the git folder of a linked working tree was recorded from the same git on 2026-12-04, with three
// working trees whose paths all end in `repo` (every member's copy does): after the last part of the tree's path, and
// where that name is taken, with the first free number behind it (`repo`, `repo1`, `repo2`). A name is free again
// once its tree is removed, and the next tree made takes it: two copies that were removed and made again in the other
// order have swapped their git folders, and a third tree made in between takes the folder the first one had. A tree
// whose folder was deleted by hand holds its name until `worktree prune` or `worktree remove` forgets the tree.
//
// What the office's own fetch asks and does was recorded from the same git on 2026-12-04, in a lab folder
// outside the project, with a remote that was a bare repository on the same disk. `for-each-ref` with the format of
// five fields set apart by NULs: one line for the branch that is asked for, and for every branch below that name
// too (`refs/heads/release` also answers for `release/2.5`); empty fields for a branch that follows nothing; `.` as
// the remote of a branch that follows a local one; no line and exit 0 for a name that is no branch. `remote get-url`:
// the address and a line feed, `error: No such remote '<name>'` and exit 2. `config --get-regexp`: `<key in lower
// case> <value>` a line, exit 1 and nothing when no key matches. The fetch of one branch with `--porcelain`: nothing
// when nothing moved; ` <old> <new> <ref>` for a ref that moved (`*` and forty zeros for one that is new); the ref's
// own file is written, 40 hex characters and a line feed, also where the ref was a line of `packed-refs` before;
// `fatal: couldn't find remote ref <ref>` and exit 128 for a branch the remote has not; two `fatal:` lines for a
// remote that is no repository. The fake cannot tell a forced update (`+` in front): a test scripts that answer, as
// it does a fetch that lost against another git, one that met a lock file, and one that would have asked.
// `rev-parse <ref>…`: a commit for each ref in its order; at the first ref git does not know, the word itself on
// stdout, `fatal: ambiguous argument` and exit 128, nothing for the words behind it; `--symbolic-full-name HEAD`
// answers `refs/heads/<branch>`, and `HEAD` on no branch. `rev-list --count <a>..<b> --`: the number and a line feed,
// `fatal: Invalid revision range` and exit 128 for a commit git does not know. The fake counts nothing itself: a test
// declares the number of a pair (`behind`), and the refs that are packed (`refs`); a ref's own file on the fake disk
// is read before those.
//
// The questions about a member's core (step 7, part B) were recorded from the same git on 2026-12-07, in a lab folder
// outside the project, each with `GIT_NO_LAZY_FETCH=1` and `GIT_NO_REPLACE_OBJECTS=1` set, in the owner's repository
// and in a linked working tree whose path holds a blank. `rev-list --no-walk --ignore-missing <commit>…`: a line for
// each commit git knows, exit 0, nothing for one it does not. `rev-list --count --no-merges [--full-history] <tip>…
// --not <commit>… -- <part>` (`:/` or `:(top,literal)<path>`): the number; `fatal: bad object` and 128 for a commit
// it does not know. `rev-parse <commit>^{tree}` and `<commit>:<path>`: 40 hex characters; the word itself, a `fatal:`
// line and 128 for a path that is not in the commit. `rev-list --count <commit> --not <commit>… --`: the number.
// `merge-base --independent <commit>…`: the commits none of the others holds, a line each. `merge-base <a> <b>`:
// one commit. `rev-list --left-right --count <a>...<b>`: two numbers with a tab between them. `merge-base
// --is-ancestor <a> <b>`: exit 0 for yes, 1 for no, nothing printed; `fatal: Not a valid commit name` (a commit)
// or `fatal: Not a valid object name` (a ref) and 128 for a name it does not know. `rev-parse --verify --quiet
// refs/heads/<branch>`: the commit and exit 0, nothing and exit 1 for a branch that is not there. The fake works out
// none of these: a test declares each answer by the command's words (`core`), and one that is not declared ends as
// any command the fake does not know.
//
// What the fetch command does in a repository that borrows objects from another one (its file
// `objects/info/alternates` names that one's `objects` folder) was recorded from the same git on 2026-12-04, in a
// third lab folder outside the project. With `core.alternateRefsCommand` set in the repository's config and no word
// for it in the command, git started that command with the other repository's folder behind it: twice by a fetch
// that moved the ref, once by one that found nothing new, never by one whose branch is not on the remote. With
// `-c core.alternateRefsCommand=` in the command it started nothing: a fetch that moved the ref ended with exit 0
// and two lines `error: cannot run : No such file or directory` on stderr, one that found nothing new with exit 0
// and no line, one whose branch is not on the remote with its `fatal:` line alone. A repository that borrows
// nothing wrote no such line and started nothing, whatever its config named. The fake starts no program: it writes
// each one a real git would have started into the repo's `started`. A fetch that brings a ref that is new was not
// recorded in such a repository: the fake plays it as one that moved the ref.
//
// What the fetch command does with the repository's hooks, and how git answers the question about its settings
// with the place of each value, was recorded from the same git on 2026-12-04, in a fourth lab folder outside the
// project. An executable file `reference-transaction` in the repository's `hooks` folder (or in the folder
// `core.hooksPath` names) was started twice by a fetch that moved the ref, with the word `prepared` and then with
// `committed`, in the repository's folder; never by a fetch that found nothing new; and never with `-c
// core.hooksPath=/dev/null` in the command, whatever the repository's config named. The fake starts no hook: it
// writes each start into the repo's `started`. `config --show-scope -z --get-regexp <pattern>`: one record for
// each value, in the order git reads them (system, global, local, worktree, command; inside one file the order of
// its lines, a file pulled in by `include.path` at the place of that line and with the scope `local`), as
// `<scope>` NUL `<key>` LF `<value>` NUL; the key's section and name in lower case, a remote's name or a url
// between them as it was written; an empty value is the key, LF and nothing; a key written with no value at all is
// the key with no LF; exit 1 and nothing when no key matches. Such a record was, byte for byte,
// `local\0core.sshcommand\nssh -i ~/.ssh/id_work -o IdentitiesOnly=yes\0`.
//
// Which remote has a branch (`/crew set <name> base=`) was recorded from the same git on 2026-12-04, in another lab
// folder outside the project: `git remote` prints the remotes' names, a line each, sorted, and nothing (exit 0) in a
// repository without one; `for-each-ref --format=%(refname) <ref> <ref>` prints the full name of each ref that is
// there, sorted, also a ref below a word (`refs/remotes/origin/release` answers `refs/remotes/origin/release/2.5`),
// and nothing (exit 0) when none is.
//
// Which commands ask the program `core.fsmonitor` names what changed in a folder was recorded from the same git on
// 2026-12-23, in a lab folder outside the project, with a script that wrote down each start. Once each: `status`,
// `ls-files` (with `--others` and with a file's name) and `worktree add`, asked in a linked working tree while the
// setting stood in the file the main one shares with it. Never: `log`, `rev-parse`, `symbolic-ref`, `cat-file`,
// `rev-list`, `merge-base`, `for-each-ref`, `branch -D`, `worktree list`, `worktree remove`, `worktree repair`; and
// none of the first three with `-c core.fsmonitor=false` in the command. The fake starts no program: it writes each
// start into the repo's `started`.
//
// A working tree's tracked files are the files below its folder on the fake disk, less what the repo lists as
// untracked there. `worktree add -B … HEAD` writes them below the new folder (a folder exists on the fake disk once a
// file lies in it) and remembers them as what the new branch holds; `worktree add <path> <branch>` writes what that
// branch holds; `worktree remove` takes the files away again.

import { basename, dirname, isUnder, join, key, norm } from '../../src/core/paths'
import type { ExecOpts } from '../../src/core/types'
import { diskOf } from './disk'
import type { Disk } from './disk'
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
  /** What git is told to ignore in a working tree, by `key` of its folder: what `status --ignored` lists besides. */
  ignored: Map<string, string[]>
  /** Entries of `git status --porcelain -z` for tracked files of the main working tree: ` M src/a.go`; a rename is two, `R  new` and then `old`. */
  changed: string[]
  /** Working trees whose checkout was cut off: git keeps them locked ("initializing") and never prunes them. */
  locked: Set<string>
  /** Working trees whose folder was moved by hand: the folder git still names → where the files lie now. */
  moved: Map<string, string>
  /** What a branch made by `worktree add -B … HEAD` held when it was made: path below the top → text. */
  held: Map<string, Map<string, string>>
  /** The name of each linked working tree's git folder below `.git/worktrees`, by the folder git knows the tree by. */
  dirs: Map<string, string>
  /** The remotes by name, each with its address as `git remote get-url` answers it. None unless a test names one. */
  remotes: Map<string, string>
  /** What a branch follows: the remote's name (`.` for a local branch) and the ref there (`refs/heads/main`). A branch that is not named follows nothing. */
  upstreams: Map<string, { remote: string; merge: string }>
  /** The settings of the repository's own config file (scope `local`), by their key as `git config --get-regexp` lists it: section and name in lower case (`core.sshcommand`), a remote's name or a url between them as it was written. */
  config: Map<string, string>
  /**
   * Every other value git reads, as a test names them: a value from another place (`system`, `global`, `worktree`,
   * `command`), or one more `local` value (a second value of a key, a value from a file the config pulls in). They
   * are listed by place in git's order, a `local` one behind those of `config`. `value: null`: the key was written
   * with no value at all.
   */
  scoped: { scope: 'system' | 'global' | 'local' | 'worktree' | 'command'; key: string; value: string | null }[]
  /** Refs that have no file of their own (they are packed), by full name, each with its commit. */
  refs: Map<string, string>
  /** Names that only stand for another ref (`git symbolic-ref`), by full name. */
  symrefs: Map<string, string>
  /** What each remote holds: the remote's name → a ref there (`refs/heads/main`) → its commit. */
  tips: Map<string, Map<string, string>>
  /** The answer of `rev-list --count <a>..<b> --`, by `<a>..<b>`. */
  behind: Map<string, number>
  /**
   * The answers to the questions about a member's core (step 7, part B), by the words of the command joined by
   * blanks, whichever working tree of the repository it is asked in. The fake works none of them out: a test
   * declares what git said. A question with no answer here ends as every command the fake does not know.
   */
  core: Map<string, GitAnswer>
  /** Every program git would have started because the repository names it, as a real git ran it: the command of `core.alternaterefscommand`, a blank, the folder it was handed; the hook `reference-transaction` by its path, a blank, the word it was handed (`prepared`, `committed`); the program of `core.fsmonitor`, a blank, the working tree git asked it about. */
  started: string[]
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
  exec: (argv: string[], opts?: ExecOpts) => GitAnswer | undefined
  /** The programs that move and delete folders, and what stands in their way. */
  disk: Disk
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
    repo.dirs = new Map([...repo.dirs].map(([name, dir]) => [name === from ? to : name, dir]))

    if (repo.locked.delete(from)) repo.locked.add(to)
  }

  const forget = (repo: FakeRepo, name: string): void => {
    repo.trees.delete(name)
    repo.moved.delete(name)
    repo.locked.delete(name)
    repo.dirs.delete(name)
  }

  // Recorded: the last part of the tree's path, and where a tree of this repo holds that name, the first free number
  // behind it. A tree whose folder is gone holds its name until git forgets the tree.
  const dirFor = (repo: FakeRepo, path: string): string => {
    const taken = new Set(repo.dirs.values())
    const base = basename(path)
    let name = base

    for (let n = 1; taken.has(name); n++) name = `${base}${n}`

    return name
  }

  function git(dir: string, words: string[], settings: Map<string, string> = new Map()): GitAnswer {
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
    const declared = repo.core.get(words.join(' '))
    // A command that looks through a working tree, or writes one, asks the program its settings name.
    const watcher = settings.get('core.fsmonitor') ?? repo.config.get('core.fsmonitor') ?? ''

    if (watcher !== '' && watcher !== 'false' && (verb === 'status' || verb === 'ls-files' || (verb === 'worktree' && rest[0] === 'add'))) repo.started.push(`${watcher} ${tree}`)

    if (declared !== undefined) return declared

    // A linked working tree's `.git` is a file that names its git folder; without one here, git's own naming.
    const gitDir = (): string => {
      const link = /^gitdir: (.+)$/m.exec(textAt(join(tree, '.git')) ?? '')?.[1]
      const dir = link ?? (key(name) === key(repo.top) ? join(repo.top, '.git') : join(repo.top, '.git', 'worktrees', repo.dirs.get(name) ?? basename(name)))

      return /^[A-Za-z]:/.test(dir) ? dir.replace(/\\/g, '/') : dir
    }

    if (verb === 'rev-parse' && rest.includes('--show-toplevel') && rest.includes('--absolute-git-dir')) return { code: 0, stdout: `${tree}\n${gitDir()}\n${rest.includes('--git-common-dir') ? `${/^[A-Za-z]:/.test(repo.top) ? join(repo.top, '.git').replace(/\\/g, '/') : join(repo.top, '.git')}\n` : ''}`, stderr: '' }

    if (verb === 'rev-parse' && rest.includes('--show-toplevel')) {
      const prefix = below(tree, dir)

      return { code: 0, stdout: `${tree}\n${prefix === '' ? '' : `${prefix}/`}\n${join(repo.top, '.git')}\n`, stderr: '' }
    }

    if (verb === 'rev-parse' && rest.includes('--git-common-dir')) return { code: 0, stdout: `${join(repo.top, '.git')}\n`, stderr: '' }
    if (verb === 'rev-parse' && rest.includes('--is-inside-work-tree')) return { code: 0, stdout: 'true\n', stderr: '' }

    if (verb === 'rev-parse' && rest.includes('--absolute-git-dir')) return { code: 0, stdout: `${gitDir()}\n`, stderr: '' }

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

      const dir = dirFor(repo, path)

      repo.dirs.set(path, dir)

      if (self.cutOff) {
        // Recorded with a repo of 20,000 files and `kill -9` a quarter of a second into the checkout.
        self.cutOff = false
        fake.files.set(join(path, '.git'), `gitdir: ${join(repo.top, '.git', 'worktrees', dir)}\n`)
        fake.files.set(join(path, [...commit.keys()][0] ?? 'half'), '')
        repo.trees.set(path, branch)
        repo.locked.add(path)

        return { code: -1, stdout: '', stderr: 'the command was still running after 600000 ms' }
      }

      for (const [rel, text] of commit) fake.files.set(join(path, rel), text)

      fake.files.set(join(path, '.git'), `gitdir: ${join(repo.top, '.git', 'worktrees', dir)}\n`)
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

    // The commit a ref stands on: its own file in the repository's git folder, else what is declared as packed, else
    // (a branch the repo has and nobody gave a commit) the commit every fake repo stands at.
    const commitAt = (ref: string): string | undefined => {
      const own = /^[0-9a-f]{40}$/.exec((textAt(join(repo.top, '.git', ...ref.split('/'))) ?? '').trim())?.[0]

      return own ?? repo.refs.get(ref) ?? (!repo.empty && ref.startsWith('refs/heads/') && repo.branches.has(ref.slice('refs/heads/'.length)) ? HEAD : undefined)
    }

    if (verb === 'for-each-ref' && rest.some(word => word.startsWith('--format=%(refname)%00%(upstream)'))) {
      const pattern = rest[rest.length - 1] ?? ''
      const lines = [...repo.branches]
        .sort()
        .filter(branch => `refs/heads/${branch}` === pattern || `refs/heads/${branch}`.startsWith(pattern.endsWith('/') ? pattern : `${pattern}/`))
        .map(branch => {
          const up = repo.upstreams.get(branch)
          const name = up?.merge.replace(/^refs\/heads\//, '') ?? ''
          const fields = up === undefined ? ['', '', '', ''] : up.remote === '.' ? [up.merge, '.', up.merge, name] : [`refs/remotes/${up.remote}/${name}`, up.remote, up.merge, `${up.remote}/${name}`]

          return `${[`refs/heads/${branch}`, ...fields].join('\0')}\n`
        })

      return { code: 0, stdout: lines.join(''), stderr: '' }
    }

    // `git remote`: the remotes' names, a line each, in the order of their names; nothing without a remote.
    if (verb === 'remote' && rest.length === 0) return { code: 0, stdout: [...repo.remotes.keys()].sort().map(one => `${one}\n`).join(''), stderr: '' }

    // `git remote -v`: two lines for each, what it is fetched from and what it is pushed to.
    if (verb === 'remote' && rest.join(' ') === '-v') return { code: 0, stdout: [...repo.remotes].sort().map(([name, address]) => `${name}\t${address} (fetch)\n${name}\t${address} (push)\n`).join(''), stderr: '' }

    // `for-each-ref --format=%(refname) <ref>…`: the name of each ref that is one of the words or lies below one, in
    // the order of their names. Exit 0 with nothing when none is there.
    if (verb === 'for-each-ref' && rest[0] === '--format=%(refname)') {
      const top = join(repo.top, '.git')
      const files = [...fake.files.keys()].filter(file => isUnder(join(top, 'refs'), file)).map(file => below(top, file))
      const names = [...new Set([...repo.refs.keys(), ...files, ...[...repo.branches].map(branch => `refs/heads/${branch}`)])].sort()

      return { code: 0, stdout: names.filter(ref => rest.slice(1).some(word => ref === word || ref.startsWith(`${word}/`))).map(ref => `${ref}\n`).join(''), stderr: '' }
    }

    if (verb === 'remote' && rest[0] === 'get-url') {
      const address = repo.remotes.get(rest[1] ?? '')

      return address === undefined ? { code: 2, stdout: '', stderr: `error: No such remote '${rest[1] ?? ''}'\n` } : { code: 0, stdout: `${address}\n`, stderr: '' }
    }

    if (verb === 'config' && rest[0] === '--show-scope' && rest[1] === '-z' && rest[2] === '--get-regexp') {
      const pattern = new RegExp(rest[3] ?? '')
      const all = [...[...repo.config].map(([name, value]) => ({ scope: 'local' as const, key: name, value: value as string | null })), ...repo.scoped]
      const records = (['system', 'global', 'local', 'worktree', 'command'] as const).flatMap(scope => all.filter(one => one.scope === scope && pattern.test(one.key))).map(one => `${one.scope}\0${one.key}${one.value === null ? '' : `\n${one.value}`}\0`)

      return records.length === 0 ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: records.join(''), stderr: '' }
    }

    if (verb === 'config' && rest[0] === '--get-regexp') {
      const pattern = new RegExp(rest[1] ?? '')
      const lines = [...repo.config].filter(([name]) => pattern.test(name)).map(([name, value]) => `${name} ${value}\n`)

      return lines.length === 0 ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: lines.join(''), stderr: '' }
    }

    if (verb === 'fetch') {
      const [remote = '', spec = ''] = rest.filter(word => !word.startsWith('-'))
      const [from = '', to = ''] = spec.replace(/^\+/, '').split(':')

      if (!repo.remotes.has(remote)) return { code: 128, stdout: '', stderr: `fatal: '${remote}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n` }

      const tip = repo.tips.get(remote)?.get(from)

      if (tip === undefined) return fatal(`couldn't find remote ref ${from}`)

      const old = commitAt(to)
      // The repository borrows objects from another one: git asks that one for its refs with the command a setting
      // names, a word of this command before the repository's config. The empty value starts nothing and is told.
      const lent = (textAt(join(repo.top, '.git', 'objects', 'info', 'alternates')) ?? '').split(/\r?\n/).find(line => line.trim() !== '')
      const named = settings.get('core.alternaterefscommand') ?? repo.config.get('core.alternaterefscommand')
      const asks = (times: number): string => {
        if (lent === undefined || named === undefined) return ''
        if (named === '') return times > 1 ? 'error: cannot run : No such file or directory\n'.repeat(times) : ''

        for (let n = 0; n < times; n++) repo.started.push(`${named} ${dirname(lent.trim())}`)

        return ''
      }

      if (old === tip) return { code: 0, stdout: '', stderr: asks(1) }

      // The ref moves: git starts the hook `reference-transaction` of the folder its hooks lie in, twice. A word of
      // this command names that folder before the repository's config does, and `/dev/null` holds no hook.
      const hook = join(settings.get('core.hookspath') ?? repo.config.get('core.hookspath') ?? join(repo.top, '.git', 'hooks'), 'reference-transaction')

      if (textAt(hook) !== undefined) repo.started.push(`${hook} prepared`, `${hook} committed`)

      fake.files.set(join(repo.top, '.git', ...to.split('/')), `${tip}\n`)

      return { code: 0, stdout: `${old === undefined ? '*' : ' '} ${old ?? '0'.repeat(40)} ${tip} ${to}\n`, stderr: asks(2) }
    }

    // Of a member that is let go: its branches with their commits, and every ref that holds a commit. (A commit of the fake
    // has no parents: a ref holds the one it stands on.) Recorded from git 2.50.1 on 2026-12-24, both forms.
    if (verb === 'for-each-ref' && rest[0] === '--format=%(objectname) %(refname)') {
      return { code: 0, stdout: [...repo.branches].sort().filter(branch => `refs/heads/${branch}`.startsWith(rest[1] ?? '')).map(branch => `${commitAt(`refs/heads/${branch}`) ?? HEAD} refs/heads/${branch}\n`).join(''), stderr: '' }
    }

    if (verb === 'for-each-ref' && rest[0] === '--contains') {
      const top = join(repo.top, '.git')
      const files = [...fake.files.keys()].filter(file => isUnder(join(top, 'refs'), file)).map(file => below(top, file))
      const names = [...new Set([...repo.refs.keys(), ...files, ...[...repo.branches].map(branch => `refs/heads/${branch}`)])].sort()

      // With `%09%(symref)`: a tab, and what the ref stands for where it is only a name for another one (recorded on 2026-12-24).
      const line = (ref: string): string => (rest.some(word => word.includes('%(symref)')) ? `${ref}\t${repo.symrefs.get(ref) ?? ''}\n` : `${ref}\n`)

      return { code: 0, stdout: [...names.filter(ref => commitAt(ref) === rest[1]), ...[...repo.symrefs].filter(([, target]) => commitAt(target) === rest[1]).map(([ref]) => ref)].map(line).join(''), stderr: '' }
    }

    // The commits of a branch that are nowhere else, and those of a repository that no remote has (`--all`): one, unless a
    // test declares another number. The commits of a working tree that are on no branch: none, unless it does.
    if (verb === 'rev-list' && rest[0] === '--count' && rest[2] === '--not') return { code: 0, stdout: rest[1] === 'HEAD' ? '0\n' : '1\n', stderr: '' }

    // Git's own watcher of a working tree. None runs here.
    if (verb === 'fsmonitor--daemon') return { code: 128, stdout: '', stderr: 'fatal: fsmonitor--daemon is not running\n' }

    if (verb === 'rev-list' && rest[0] === '--count') {
      const range = rest[1] ?? ''
      const [from = '', to = ''] = range.split('..')
      const count = from === to ? 0 : repo.behind.get(range)

      return count === undefined ? fatal(`Invalid revision range ${range}`) : { code: 0, stdout: `${count}\n`, stderr: '' }
    }

    // `rev-parse <ref>… [--symbolic-full-name HEAD]`: every word is `HEAD` or a ref's full name.
    if (verb === 'rev-parse' && rest.length > 0 && rest.every(word => word === 'HEAD' || word === '--symbolic-full-name' || word.startsWith('refs/'))) {
      const branch = repo.trees.get(name) ?? ''
      // A tree on no branch stands on a commit its `HEAD` file names, or on the one every fake repo stands at.
      const head = branch === '' ? (repo.empty ? undefined : HEAD) : commitAt(`refs/heads/${branch}`)
      const lines: string[] = []
      let symbolic = false

      for (const word of rest) {
        if (word === '--symbolic-full-name') {
          symbolic = true
          continue
        }

        const commit = word === 'HEAD' ? head : commitAt(word)

        if (commit === undefined) return { code: 128, stdout: [...lines, word].map(line => `${line}\n`).join(''), stderr: `fatal: ambiguous argument '${word}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'\n` }

        lines.push(symbolic ? (word === 'HEAD' ? (branch === '' ? 'HEAD' : `refs/heads/${branch}`) : word) : commit)
      }

      return { code: 0, stdout: lines.map(line => `${line}\n`).join(''), stderr: '' }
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

    if (verb === 'status') {
      const branch = repo.trees.get(name) ?? ''
      const head = repo.empty ? `## No commits yet on ${branch}` : branch === '' ? '## HEAD (no branch)' : `## ${branch}`

      return { code: 0, stdout: [...(rest.includes('--branch') ? [head] : []), ...(key(name) === key(repo.top) ? repo.changed : []), ...othersOf(repo, name).map(entry => `?? ${entry}`), ...(rest.includes('--ignored') ? (repo.ignored.get(key(name)) ?? []).map(entry => `!! ${entry}`) : [])].map(entry => `${entry}\0`).join(''), stderr: '' }
    }

    // The short name of the newest commit; a repo without one has no log.
    if (verb === 'log' && rest.includes('-1') && rest.includes('--format=%h')) return repo.empty ? fatal(`your current branch '${repo.trees.get(name) ?? ''}' does not have any commits yet`) : { code: 0, stdout: `${HEAD.slice(0, 7)}\n`, stderr: '' }

    return { code: 129, stdout: '', stderr: `fake git: no answer recorded for: ${words.join(' ')}\n` }
  }

  const ran: string[][] = []
  const asked: string[] = []
  const note = (argv: string[], answer: GitAnswer): GitAnswer => {
    ran.push([...argv])

    return answer
  }

  // A copied file, with the time of the one it was made from (`cp -p`, robocopy).
  const put = (stored: string, to: string): void => {
    fake.files.set(to, fake.files.get(stored) ?? '')
    fake.written.set(key(to), fake.written.get(key(stored)) ?? 0)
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
        ignored: new Map(),
        changed: init.changed ?? [],
        locked: new Set(),
        moved: new Map(),
        held: new Map(),
        dirs: new Map(),
        remotes: new Map(),
        upstreams: new Map(),
        config: new Map(),
        scoped: [],
        refs: new Map(),
        symrefs: new Map(),
        tips: new Map(),
        behind: new Map(),
        core: new Map(),
        started: [],
      }

      repos.push(repo)

      return repo
    },

    linked: (top, folder, branch, init = {}) => {
      const repo = repos.find(one => key(one.top) === key(top))

      if (repo === undefined) throw new Error(`fake git: no repo at ${top}`)

      if (!repo.dirs.has(norm(folder))) repo.dirs.set(norm(folder), dirFor(repo, folder))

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

    disk: diskOf(fake),

    exec: (argv, opts) => {
      const [program = '', ...args] = argv
      const onDisk = self.disk.exec(argv, opts)

      if (onDisk !== undefined) return note(argv, onDisk)

      if (program === 'mkdir' && args[0] === '-p') return note(argv, OK)

      if (program === 'cp' && args[0] === '-p') {
        // One file to a name, or several into a folder. The copy keeps the time of what it was made from.
        const froms = args.slice(1, -1)
        const to = args[args.length - 1] ?? ''

        for (const from of froms) {
          const stored = [...fake.files.keys()].find(name => key(name) === key(from))

          if (stored === undefined) return note(argv, { code: 1, stdout: '', stderr: `cp: ${from}: No such file or directory\n` })

          put(stored, froms.length > 1 || to.endsWith('/') ? join(to, basename(from)) : to)
        }

        return note(argv, OK)
      }

      if (program === 'robocopy') {
        const [fromDir = '', toDir = '', ...rest] = args
        let some = false

        for (const file of rest.filter(word => !word.startsWith('/'))) {
          const stored = [...fake.files.keys()].find(name => key(name) === key(join(fromDir, file)))

          if (stored === undefined) continue

          put(stored, join(toDir, file))
          some = true
        }

        return note(argv, { code: some ? 1 : 0, stdout: '', stderr: '' })
      }

      if (program !== 'git') return undefined
      // A program that is not there cannot start, whatever it is asked: its version too.
      if (self.missing) return { code: -1, stdout: '', stderr: 'spawn git ENOENT' }

      // `git [-C <folder>] [-c <setting>] [--literal-pathspecs] [--no-optional-locks] <verb> …`
      let dir = ''
      let at = 0
      // The settings of this one command, by their key in lower case; of two words for one key the last counts.
      const settings = new Map<string, string>()

      for (; at < args.length; at++) {
        if (args[at] === '-C') {
          dir = args[++at] ?? ''
        } else if (args[at] === '-c') {
          const word = args[++at] ?? ''
          const cut = word.indexOf('=')

          settings.set((cut < 0 ? word : word.slice(0, cut)).toLowerCase(), cut < 0 ? 'true' : word.slice(cut + 1))
        } else if (args[at] !== '--literal-pathspecs' && args[at] !== '--no-optional-locks') {
          break
        }
      }

      const words = args.slice(at)
      const said = words.join(' ')

      asked.push(said)

      const planned = scripted.findIndex(one => said === one.words || said.startsWith(`${one.words} `))

      if (planned >= 0) return note(argv, scripted.splice(planned, 1)[0]?.answer ?? OK)
      if (said === '--version') return note(argv, { code: 0, stdout: 'git version 2.50.1 (Apple Git-155)\n', stderr: '' })

      return note(argv, git(norm(dir), words, settings))
    },

    ran,
    asked,
    script: (words, answer) => void scripted.push({ words, answer }),
    missing: false,
    cutOff: false,
  }

  return self
}
