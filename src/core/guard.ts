// What a seat may touch (PROTOCOL 9). Pure: a tool call in, a deny reason or undefined out. Undefined means "no
// objection from Crew", never "allowed": the hooks that call this only ever tighten.
//
// File tools are checked exactly, because their path arguments are data; when the caller hands in the link-resolved
// form of a path, both spellings are judged. Every other tool is checked by what it is given: a `command` argument by
// the command rules, every string argument that has the shape of a path by the path rule.
//
// A shell command is checked best effort: it is cut into commands and words the way its shell would (POSIX for the Bash
// tool, PowerShell for the PowerShell tool; the two differ on `\` and on the backtick), every word that can be a path is
// resolved against the folder the command is in at that point (`cd`, `pushd`, `Set-Location`, `git -C`, a subshell),
// and a quoted string or heredoc that holds a command line of its own (`bash -c "…"`, `"$(…)"`, `python -c "…"`,
// `bash <<EOF`) is read the same way, three levels deep. For a member every such word is a search: a folder above a
// colleague's root, the office or the crew tool is refused like the place itself.
//
// What the command check cannot catch:
// - variables and computed text: `$DIR/x` where DIR is a colleague's root, `cat ../pay${X}ments/y`, `cd "$X" && cat y`.
//   Only the home spellings (`~`, `$HOME`, `${HOME}`, `$env:USERPROFILE`, `%USERPROFILE%`) are resolved, and only when
//   the home folder is known or can be read off the crew's own paths; any other variable or substitution at the
//   start of a path is taken to hold the folder the line is in (`$PWD/../payments`, `"$(pwd)/.."`), which is a guess;
// - scripts that build or hold paths: a script file, a heredoc piped on to a shell (`cat <<EOF | sh`), names that reach
//   `xargs` or `find -exec` at run time, aliases and shell functions (`alias gp='git push'`), encoded or printf-built text;
// - links: a command's words are judged as written. Only the file tools get the link-resolved form of their path, so
//   `cat link/x` passes where `link` is a symlink or junction in the member's own repo that leads into a colleague's;
// - a command that reaches a place without naming it or a folder above it: a tool that reads its targets from a config
//   file, `docker` volumes named in a compose file, a server asked over a socket, `ls` typed where an unreadable `cd`
//   has left the shell;
// - a whole filesystem root or the home folder itself (`/`, `C:\`, `/c`, `~`, `$HOME`) is read as a place only where it
//   can be nothing else: after a redirection, for `cd` and `-C`, for the search commands and the common file commands
//   (`ls`, `du`, `cp`, `tar`, `Get-ChildItem` …). Elsewhere it is as often a separator or a switch (`tr / _`, `cut -d/`,
//   `cmd /c`, `x.split('/')`), so `mytool --root=/` and `backup ~` pass;
// - a bare name (`payments`, no slash) is read as a path only after a redirection, for `cd` and `-C`, for the common
//   file commands, and for every command once the line has left the session's folder;
// - the manager's commands are searches only when the command walks down (`rg`, `grep -r`, `find`, `fd`, `tree`,
//   `Get-ChildItem -Recurse`): its `ls ~/code` passes, its `cp -r ~/code /tmp/x` passes too;
// - whether a command changes a file is a guess from its name: only the listed reading commands (`cat`, `ls`, `grep` …)
//   and input redirections may name a path under the member's own `.claude/`; a reader that can also write (`sort -o`,
//   `awk -i inplace`, `find -delete`) is not on the list, so `git diff -- .claude/x` and `sort .claude/x` are refused
//   as writes;
// - the office's own files (`crew.json`, `crew.bak.json`, `harness.json`, `.crew/`, `cards/`, and what
//   `GuardCtx.sealed` lists) are closed to every manager command that names them, reading ones included (the Read tool
//   reads them, but for the boss's harness and the office's copy of it); a command that changes them without naming
//   them (`cp x/crew.json <office>/`, `rm -rf <office>`, a script that builds the path) is not caught;
// - the boss's harness is closed to the manager's file tools by its own path only: a search that starts in a folder
//   above it (`Grep path=<office>`) is judged as it always was, and may show a line of it;
// - a member that works in a copy of the boss's repo writes into that repo's `.git` with every git command it runs,
//   without naming it; and a command that names the boss's repo or a folder above it is refused though it may be
//   harmless (`git -C <source> log`). Inside one repo, a colleague's path in the member's own copy is refused where it
//   is named, and so is a file tool's search that starts above it; a command that starts above it in the copy passes
//   (`cd ../.. && make`, `rg x ../..`);
// - a group glued to a word (`pay(ments)`, a zsh name pattern) is refused for a member rather than expanded; one in
//   the manager's command is read as a POSIX shell reads it;
// - other spellings of one place: Windows short names (`PAYMEN~1`), `subst` and mapped drives, network names of this
//   machine other than `\\localhost\c$`, a WSL distribution's own files seen from Windows (`\\wsl$\…`), a second name
//   of the boot volume (`/Volumes/Macintosh HD/…`), `/proc/self/cwd/…`. Letter case, `/c/x` and `/mnt/c/x` are not
//   among them: every comparison goes through `cmp` (PROTOCOL 9);
// - prose is not read as paths: what `echo` and `printf` print, a grep/sed/awk pattern, a commit message, and a heredoc
//   body unless it feeds a shell or an interpreter;
// - other ways to end processes by name than `pkill`, `killall`, `taskkill /IM`, `Stop-Process -Name` and
//   `kill $(pgrep …)`: `pgrep node | xargs kill`, `Get-Process node | Stop-Process`, a script. Ending one by its port
//   (`lsof -ti tcp:4003 | xargs kill`) passes, though the port may be a colleague's;
// - other ways to publish than the ones read here (`git push`, `git send-pack`, `git subtree push`, `gh pr create`,
//   `gh pr merge`, `gh api`, `gh release`, `gh repo`) and other ways to take the push block off than naming one of its
//   variables or a url/credential key of git: an alias, a script that builds the words, another tool that pushes. The
//   block is a seat belt (PROTOCOL 8): the wall is the credentials a member's run can reach.
// - other ways to change what the office's fetch runs by than a `git config` command that names the key and a `git
//   remote` command (`fetchSettings`): an editor or a script on the repository's `config` file, a key held in a
//   variable, `git branch --set-upstream-to` (which points a base at another branch and starts no program). That
//   rule is a seat belt too. What holds behind it is the office's fetch itself (src/core/fetch.ts): a word of its
//   command switches off the repository's hooks, `core.fsmonitor`, `core.alternateRefsCommand`, the `ext`
//   transport, a remote's `uploadpack` and the saving of cookies, and no fetch is made where a helper program
//   reaches the remote (by its address, by its `vcs` setting, or by a proxy program of the repository's own config
//   for a `git://` address, which no word switches off), where the repository's own config names a credential
//   helper, and where the repository's own config names an ssh command that is not a plain one (an ssh command
//   of the boss's own config is his, like the one of his environment, and is kept as it is). It does not close a
//   setting that sends the fetch somewhere else or through something else (`url.<base>.insteadOf`, `http.proxy`,
//   `remote.<name>.proxy`, `http.sslVerify`, `http.sslCAInfo`, `fetch.bundleURI`, and `HostName` or `Port` in a
//   plain ssh command): that starts no program, but it can make the number wrong or show a password to another
//   machine. Nor does it close a setting that is written between the fetch's questions and the fetch. The boss's
//   own files outside the repository (his global git config with its ssh command among them) are his and are
//   trusted, and whoever can write files as the boss needs no fetch for any of this.

import { basename, isAbs, join, key, norm, resolve } from './paths'
import { clean, parseJson } from './text'
import { MANAGER, PLUGIN } from './types'

export type GuardCtx = {
  role: 'member' | 'manager'
  seat: string
  cwd: string
  office: string
  /** The user's home folder (`Sys.home`). Without it home is read off the office, cwd, plugin folder and roots when they have a home's shape; a `~` path is ignored when that fails too. */
  home?: string
  pluginRoot: string
  /**
   * A member's own root (a custom member's desk lies inside the office and is still its own). For a service that
   * works in a copy of the boss's repo it is the member's folder in the office, `<office>/members/<name>`.
   */
  ownRoot?: string
  /**
   * Member only, one that works in a copy: the places inside `ownRoot` it may change (its worktree, its service
   * document); the rest of its folder it only reads. Absent: all of `ownRoot` is its to change.
   */
  writes?: string[]
  /**
   * Each seat's folder: a repo, a desk, or a member's folder in the office. A member's context also lists, under a
   * colleague's name, that colleague's path inside the member's own copy when both work in one repo.
   */
  roots: { name: string; root: string }[]
  /**
   * The boss's own repos that the members' copies are worktrees of. Closed to every member and to the manager's
   * model, whatever `readRepos` says.
   */
  sources?: string[]
  /**
   * Manager only: may read and write member repos that lie outside the office, and read (never change) the members'
   * folders inside it, in a turn the boss started.
   */
  readRepos: boolean
  /** Manager only: the running turn was started by team mail. */
  mailTurn: boolean
  /** Session names of crew seats (`<product>-<name>`), for the native SendMessage rule. */
  sessionNames: string[]
  /** Member only: the boss lets this member push and open pull requests (its `push` setting), so that rule is not applied. */
  push?: boolean
  /**
   * Manager only: what else in the office only the boss may change, as full paths: the launchers, and `CLAUDE.md`,
   * `CLAUDE.local.md`, `.claude` and `.mcp.json` where a session started in the office would load them.
   */
  sealed?: string[]
}

// The deny texts are read and acted on by a model: exact, as in docs/MODULES.md.
const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const SETTINGS_DENY = "Ask the boss to change this repo's Claude settings."
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'
const PUSH_DENY = 'Local commits only; the boss pushes and opens pull requests.'
const KILL_DENY = "That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on."
const SESSION_DENY = "Starting a session is the office's job."
const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
const SOURCE_DENY = "That folder is the owner's own copy."
const SOURCE_HINT = 'Work in your worktree.'
const STASH_DENY = 'Commit to your branch instead.'
const FETCH_DENY = "These git settings are the boss's: remotes, and what a fetch runs by."
const GLOB_DENY = 'The crew guard cannot read ( ) inside a path. Spell the path out, or quote the text.'

/**
 * PROTOCOL 9: what the manager's model may read and never change, in any turn: the roster and settings, the office's
 * state and every outbox, and the members' cards. Otherwise a model could give itself `readRepos`, raise a budget or
 * write mail in another seat's name. Relative to the office folder.
 */
const OWN_FILES = ['crew.json', 'crew.bak.json', 'harness.json', '.crew', 'cards']
/**
 * A bare word that names one of them (`jq . crew.json` typed in the office folder), the office's launcher, or the
 * instructions a session started there would load (`sed -i … CLAUDE.md`).
 */
const OWN_WORD = /^(?:crew(?:\.bak)?\.json|harness\.json|cards|open-[^\\/]*\.(?:cmd|command|sh)|CLAUDE(?:\.local)?\.md)$/i
/**
 * G7: the boss's own instructions and hooks for the seats, `harness.json`, and the office's checked copy of it. The
 * manager's model reads the rest of the office; these two it does not read either. An instruction is the boss's
 * voice to a seat, and a hook is a command of his that runs around a seat's tool calls: neither is a model's to
 * look up or to change. (A member is kept out of both by the office zone.) Each as path segments below the office.
 * The third is the folder of the lines his hooks left in the members' runs (G8), `.crew/harness/`: what a command of
 * his wrote stands in them.
 */
const CLOSED_FILES = [['harness.json'], ['.crew', 'harness.json'], ['.crew', 'harness']]

/** Crew's own tools: they take no paths and check what they are given themselves. */
const CREW_TOOLS = `mcp__${PLUGIN}__`
/** PROTOCOL 6: what a turn started by team mail may use besides the crew tools, and only inside the office. */
const MAIL_TOOLS = new Set(['Read', 'Glob', 'Grep', 'Edit', 'Write'])

// ---------------------------------------------------------------------------------------------------------------
// Compared forms
// ---------------------------------------------------------------------------------------------------------------

const HOME_WORD = /^(?:~|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME)|%(?:USERPROFILE|HOME)%)(?=[\\/]|$)/i

/** A home spelling at the start of a path replaced by `home`; the path itself when it has none or home is not known. */
function expand(p: string, home: string | undefined): string {
  const word = HOME_WORD.exec(p)?.[0]

  return word === undefined || home === undefined || home === '' ? p : join(home, p.slice(word.length))
}

/** The form paths are compared in (PROTOCOL 9 Path comparison): home expansions, `/c/x` and `/mnt/c/x` → `c:/x`, `key`, lower-cased. */
export function cmp(path: string, home?: string): string {
  // Lower-cased on every OS, not only under a drive letter as `key` does: a macOS volume does not tell `Payments` from
  // `payments` either. On a volume that does, the other spelling is refused too: the guard only ever tightens.
  const flat = key(expand(path, home)).toLowerCase()
  // Git Bash writes `C:\x` as `/c/x`, WSL as `/mnt/c/x`.
  const drive = /^\/(?:mnt\/)?([a-z])(?:\/(.*))?$/.exec(flat)

  if (drive === null) return flat

  return drive[2] === undefined || drive[2] === '' ? `${drive[1] ?? ''}:` : `${drive[1] ?? ''}:/${drive[2]}`
}

/** `child` is `parent` or lies below it, both in compared form. The POSIX root is above everything, `/mnt` above every drive. */
function above(parent: string, child: string): boolean {
  if (child === parent || parent === '/') return true
  if (parent === '/mnt' && /^[a-z]:/.test(child)) return true

  return child.startsWith(parent.endsWith('/') ? parent : parent + '/')
}

/** The segments of a path in its compared form; an absolute POSIX path starts with an empty one. */
function segsOf(p: string): string[] {
  return cmp(p)
    .split('/')
    .filter((seg, i) => i === 0 || seg !== '')
}

// ---------------------------------------------------------------------------------------------------------------
// The paths of a tool call
// ---------------------------------------------------------------------------------------------------------------

const FILE_ARGS = new Map([
  ['Read', { arg: 'file_path', write: false }],
  ['Edit', { arg: 'file_path', write: true }],
  ['Write', { arg: 'file_path', write: true }],
  ['NotebookEdit', { arg: 'notebook_path', write: true }],
])

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** Every string in a value, however deep it lies (six levels at most). A string that is JSON is read for the strings it holds too. */
function strings(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') {
    const held = depth < 6 && /^\s*[[{]/.test(value) ? parseJson<unknown>(value) : undefined

    return typeof held === 'object' && held !== null ? [value, ...strings(held, depth + 1)] : [value]
  }

  if (depth > 5 || typeof value !== 'object' || value === null) return []

  return Object.values(value).flatMap(inner => strings(inner, depth + 1))
}

/** `a/{b,c}/d` → `a/b/d`, `a/c/d`. A group without a comma is ordinary text. At most 64 results. */
function braces(text: string): string[] {
  let depth = 0
  let open = -1
  let commas: number[] = []

  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i)

    if (c === '{') {
      if (depth === 0) {
        open = i
        commas = []
      }

      depth++
    } else if (c === ',' && depth === 1) {
      commas.push(i)
    } else if (c === '}' && depth > 0) {
      depth--

      if (depth > 0 || commas.length === 0) continue

      const cuts = [open, ...commas, i]
      const out: string[] = []

      for (let k = 0; k + 1 < cuts.length && out.length < 64; k++) {
        out.push(...braces(text.slice(0, open) + text.slice((cuts[k] ?? 0) + 1, cuts[k + 1]) + text.slice(i + 1)))
      }

      return out.slice(0, 64)
    }
  }

  return [text]
}

/** A path that does not depend on the folder it is typed in: absolute, a home spelling, or `\x` under a drive. */
function rooted(cwd: string, p: string): boolean {
  return isAbs(p) || HOME_WORD.test(p) || (/^[A-Za-z]:/.test(cwd) && p.startsWith('\\'))
}

// A path argument as one place: a relative one under `cwd`, `.` and `..` collapsed. A home spelling stays (this module
// is told the home folder only through GuardCtx), and so does `/x` under a drive, which `guardPath` reads both as
// `C:\x` and as Git Bash's drive `x:`.
function placed(cwd: string, p: string): string {
  const home = HOME_WORD.exec(p)?.[0]

  if (home !== undefined) {
    // Put together by hand: `join` would take the home word for a folder and let a `..` cancel it.
    const rest = norm(p.slice(home.length).replace(/^[\\/]+/, ''))

    return rest === '.' ? home : `${home}/${rest}`
  }

  if (p.startsWith('~')) return p
  if (isAbs(p)) return norm(p)
  if (/^[A-Za-z]:/.test(cwd) && p.startsWith('\\')) return norm(cwd.slice(0, 2) + p)

  return join(cwd, p)
}

/** The folders a wildcard path starts with: `/a/b/*.go` → `/a/b`. A path without wildcards is itself. */
function literalRoot(p: string): string {
  const wild = p.search(/[*?[]/)
  const cut = wild < 0 ? -1 : Math.max(p.lastIndexOf('/', wild), p.lastIndexOf('\\', wild))

  return cut < 0 ? p : norm(p.slice(0, cut + 1))
}

/** The path a string argument of an unknown tool stands for, when it has the shape of one. */
function shaped(cwd: string, value: string): string | undefined {
  const text = value.trim()
  const url = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(text)?.[1]

  if (url !== undefined) {
    let path = url

    try {
      path = decodeURIComponent(url)
    } catch {
      // Not percent-encoded after all: the text as it stands.
    }

    return /^\/[A-Za-z]:[\\/]/.test(path) ? path.slice(1) : path
  }

  if (text === '') return undefined
  if (rooted(cwd, text) || text.startsWith('~') || /^\.{1,2}(?:[\\/]|$)/.test(text)) return text

  // One word that climbs somewhere along the way (`src/../../payments`), or that names Claude's settings folder.
  return !/\s/.test(text) && /(?:[\\/]\.\.|(?:^|[\\/])\.claude)(?:[\\/]|$)/i.test(text) ? text : undefined
}

/**
 * Path arguments of a tool call: the known ones of the file tools (Read/Edit/Write `file_path`, NotebookEdit
 * `notebook_path`, Glob/Grep search root = `path` else cwd, joined with the pattern's leading literal folders) and, for
 * any other tool, every string argument that is path-shaped (absolute, or starts with `./`, `../`, `~`). `write` says
 * whether the call changes the file.
 *
 * A relative path comes back under `cwd`; a home spelling comes back as written (`guardPath` expands it). What another
 * tool does with a path is not known, so its paths count as written to and searched; a `file://` URL, one word that
 * climbs (`a/../../b`) and one that names a `.claude` folder count as path-shaped too. Its `command` argument is not
 * listed: that one is a command line (`guardCommand`). An argument that only mentions a path in a sentence is not read.
 */
export function toolPaths(tool: string, input: Record<string, unknown>, cwd: string): { path: string; write: boolean; search: boolean }[] {
  const out: { path: string; write: boolean; search: boolean }[] = []
  const add = (path: string, write: boolean, search: boolean): void => {
    if (!out.some(p => p.path === path && p.write === write && p.search === search)) out.push({ path, write, search })
  }
  const file = FILE_ARGS.get(tool)

  if (file !== undefined) {
    const value = textOf(input[file.arg])

    if (value !== undefined) add(placed(cwd, value), file.write, false)
  } else if (tool === 'Glob' || tool === 'Grep') {
    const given = textOf(input.path)
    const root = given === undefined ? cwd : placed(cwd, given)
    // Grep's pattern is an expression and its `glob` only filters what lies below the root; Glob's pattern is a path.
    const pattern = tool === 'Glob' ? textOf(input.pattern) : undefined

    for (const alt of pattern === undefined ? [''] : braces(pattern)) {
      // As text, for `placed` to read: the root may still start with a home word, which `join` would not know.
      const below = root.endsWith('/') || root.endsWith('\\') ? root + alt : `${root}/${alt}`

      add(alt === '' ? root : literalRoot(placed(cwd, rooted(cwd, alt) ? alt : below)), false, true)
    }
  } else {
    // The shell tools take a command line and, beside it, a sentence about it for the person watching. The sentence
    // is prose: read as a path it refused `go test ./...` for the description "~2 min: run the whole suite".
    const shell = tool === 'Bash' || tool === 'PowerShell'

    for (const [name, value] of Object.entries(input)) {
      if (name === 'command' && typeof value === 'string') continue
      if (shell && name === 'description') continue

      for (const text of strings(value)) {
        const path = shaped(cwd, text)

        if (path !== undefined) add(placed(cwd, path), true, true)
      }
    }
  }

  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Zones: the folders with an owner, as one seat sees them
// ---------------------------------------------------------------------------------------------------------------

/**
 * `root`: a colleague's repo, desk or folder in the office. `office`, `tool`: the office; the plugin folder and Claude's
 * own files under home. `source`: a repo of the boss's own that copies are made of. `own`: the seat's. `reads`: the
 * seat may read there and change nothing (the manager with `readRepos`, in a member's folder).
 */
type Zone = { kind: 'root' | 'office' | 'tool' | 'own' | 'source'; owner: string; root: string; at: string; segs: string[]; reads?: boolean }
/** `shell`: whose rules a command line is cut by; both readings when the tool is not known. */
type Guard = { ctx: GuardCtx; zones: Zone[]; homes: string[]; shell?: 'sh' | 'ps' }
/** `named`: a command names the path, and what a command does with a file is a guess. */
type Mode = { write: boolean; search: boolean; named?: boolean }

/** `/Users/x`, `/home/x`, `/root`, `C:\Users\x`: the start of a path that lies in somebody's home. */
const HOME_SHAPE = /^(?:\/(?:Users|home)\/[^/]+|\/root(?=\/|$)|[A-Za-z]:[\\/]Users[\\/][^\\/]+)/

function homesOf(ctx: GuardCtx): string[] {
  if (ctx.home !== undefined && ctx.home !== '') return [ctx.home]

  const homes: string[] = []

  for (const p of [ctx.office, ctx.cwd, ctx.pluginRoot, ctx.ownRoot ?? '', ...ctx.roots.map(r => r.root)]) {
    const found = HOME_SHAPE.exec(p)?.[0]

    if (found !== undefined && !homes.some(home => cmp(home) === cmp(found))) homes.push(found)
  }

  return homes
}

// A member's zones are every other member's root, the office, the plugin folder, `<home>/.claude` and
// `<home>/.claude.json` (settings, plugins and the plugin's store live there; only the boss's own Markdown files
// directly in `<home>/.claude` may be read), and its own root. The manager's are the
// service roots (unless it may read repos) and the office as its own; a custom member's desk is part of the office and
// the manager's to read. The deepest zone around a path decides, so a desk inside the office belongs to its member
// and not to the office.
//
// A service's folder inside the office (`<office>/members/<name>`, with its copy of the boss's repo in it) is its
// owner's in every turn of the manager; `readRepos` only lets the manager read it, and only in a turn the boss
// started. The boss's own repos (`sources`) are a zone of their own for every seat.
function guardOf(ctx: GuardCtx, shell?: 'sh' | 'ps'): Guard {
  const zone = (kind: Zone['kind'], owner: string, root: string): Zone => ({ kind, owner, root: norm(root), at: cmp(root), segs: segsOf(root) })
  const homes = homesOf(ctx)
  const zones: Zone[] = []

  if (ctx.role === 'manager') {
    for (const r of ctx.roots) {
      if (r.root === '') continue

      const inside = ctx.office !== '' && above(cmp(ctx.office), cmp(r.root))

      // A desk of an office made before members had folders is part of the office; a repo outside the office is
      // opened whole by `readRepos`, as it always was.
      if (inside ? above(cmp(join(ctx.office, 'desks')), cmp(r.root)) : ctx.readRepos) continue

      zones.push(inside && ctx.readRepos && !ctx.mailTurn ? { ...zone('root', r.name, r.root), reads: true } : zone('root', r.name, r.root))
    }

    for (const source of ctx.sources ?? []) if (source !== '') zones.push(zone('source', 'the owner', source))

    if (ctx.office !== '') zones.push(zone('own', MANAGER, ctx.office))
  } else {
    const named = ctx.ownRoot ?? ctx.roots.find(r => r.name === ctx.seat)?.root
    const own = named === '' ? undefined : named

    for (const r of ctx.roots) {
      if (r.root === '' || r.name === ctx.seat || (own !== undefined && cmp(r.root) === cmp(own))) continue

      zones.push(zone('root', r.name, r.root))
    }

    if (ctx.office !== '') zones.push(zone('office', 'the office', ctx.office))
    if (ctx.pluginRoot !== '') zones.push(zone('tool', 'the crew tool', ctx.pluginRoot))

    for (const home of homes) zones.push(zone('tool', 'the crew tool', join(home, '.claude')), zone('tool', 'the crew tool', join(home, '.claude.json')))
    for (const source of ctx.sources ?? []) if (source !== '') zones.push(zone('source', 'the owner', source))

    if (own !== undefined) zones.push(zone('own', ctx.seat, own))
  }

  return shell === undefined ? { ctx, zones, homes } : { ctx, zones, homes, shell }
}

function zoneOf(g: Guard, p: string): Zone | undefined {
  const at = cmp(p)
  let best: Zone | undefined

  for (const z of g.zones) {
    if (!above(z.at, at)) continue
    if (best === undefined || z.segs.length > best.segs.length || (z.segs.length === best.segs.length && z.kind === 'own')) best = z
  }

  return best
}

/** The reason for a path that lies in a zone that is not the seat's. */
function insideText(g: Guard, zone: Zone, shown: string): string {
  // Only a member that works in a copy has a worktree to be sent to: not the manager's model, not a member at a desk
  // or in a repo of its own.
  if (zone.kind === 'source') return g.ctx.role === 'member' && g.ctx.writes !== undefined ? `${SOURCE_DENY} ${SOURCE_HINT}` : SOURCE_DENY
  if (zone.kind !== 'root') return OFFICE_DENY

  return g.ctx.role === 'manager'
    ? `${zone.owner} owns ${shown}. Ask or order ${zone.owner} instead.`
    : `${shown} belongs to ${zone.owner}. Ask ${zone.owner} with the crew send tool (kind=ask).`
}

/** The reason for a search or command at a folder above a zone. The manager is told whose repo lies below. */
function reachText(g: Guard, zone: Zone, shown: string): string {
  return g.ctx.role === 'manager' || zone.kind === 'source' ? insideText(g, zone, zone.root) : `Stay inside your own repo: ${shown} reaches into ${zone.owner}'s.`
}

// ---------------------------------------------------------------------------------------------------------------
// One path
// ---------------------------------------------------------------------------------------------------------------

/** One name against one glob segment (`*`, `?`, `[a-z]`, `[!x]`). A pattern that cannot be read matches. */
function segMatch(pattern: string, name: string): boolean {
  if (!/[*?[]/.test(pattern)) return pattern === name

  let re = ''

  for (let i = 0; i < pattern.length; i++) {
    const c = pattern.charAt(i)
    const end = c === '[' ? pattern.indexOf(']', i + 2) : -1

    if (c === '*') {
      re += '.*'
    } else if (c === '?') {
      re += '.'
    } else if (end > 0) {
      const body = pattern.slice(i + 1, end)
      const not = body.startsWith('!') || body.startsWith('^')

      re += '[' + (not ? '^' : '') + (not ? body.slice(1) : body).replace(/[\\\][^]/g, '\\$&') + ']'
      i = end
    } else {
      re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
  }

  try {
    return new RegExp('^' + re + '$').test(name)
  } catch {
    return true
  }
}

// How a wildcard path meets a root: `into` when it can name something at or below it (its segments match the root's
// one by one, or a `**` comes first), `above` when it ends while still matching and so names a folder over it.
function reaches(pattern: string[], root: string[]): 'into' | 'above' | undefined {
  for (let i = 0; i < root.length; i++) {
    const seg = pattern[i]

    if (seg === undefined) return 'above'
    if (seg === '**') return 'into'
    if (!segMatch(seg, root[i] ?? '')) return undefined
  }

  return 'into'
}

/** Windows drops the dots and spaces a name ends in: `C:\code\payments.\x` is `C:\code\payments\x`. */
function windowsName(abs: string): string {
  return /^[A-Za-z]:/.test(abs) ? norm(abs.replace(/[. ]+(?=[\\/]|$)/g, '')) : abs
}

/** A variable or a substitution as the first part of a path: `$PWD/x`, `${ROOT}/x`, `$1/x`, `%CD%\x`, `$(pwd)/x`, `~+/x`. */
const HELD_WORD = /^(?:~\+|\$\{?[A-Za-z0-9_]+\}?|\$env:[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_][A-Za-z0-9_]*%|\$\([^()]*\)|`[^`]*`)(?=[\\/]|$)/

// The ways one written path is read before it is placed. What a variable holds is not known, but the one that stands
// before a climb is most often the folder the line is in or the one the session is in (`$PWD/../payments`,
// `$OLDPWD/..`, `"$(git rev-parse --show-toplevel)/.."`), so it is read as each of them too. Unquoted,
// `$(pwd)/../payments` reaches us as the word `/../payments`: a path that climbs from the root means nothing by itself
// and is read from the current folder as well.
function spellings(written: string, windows: boolean, cwd: string): string[] {
  // `\\?\C:\x`, `\\.\C:\x` and the administrative share `\\localhost\c$\x` are `C:\x`.
  const p = windows ? written.replace(/^[\\/]{2}[?.][\\/](?=[A-Za-z]:)/, '').replace(/^[\\/]{2}(?:localhost|127\.0\.0\.1)[\\/]([A-Za-z])\$(?=[\\/]|$)/i, '$1:') : written.replace(/^\/{2,}/, '/')
  const held = HOME_WORD.test(p) ? undefined : HELD_WORD.exec(p)?.[0]

  if (held !== undefined) return [p, '.' + p.slice(held.length), ...(cwd === '' ? [] : [cwd + p.slice(held.length)])]

  return /^[\\/]\.\.(?=[\\/]|$)/.test(p) ? [p, p.slice(1)] : [p]
}

// The absolute paths a path as written can stand for. Usually one. A home spelling gives one per known home (none when
// home is unknown: the path is then ignored). On Windows `\x` and `/x` are on the drive of the folder we are in, and
// Git Bash writes `C:\x` as `/c/x`, WSL as `/mnt/c/x`. Elsewhere `//x` is `/x`, not a network path. A path that climbs
// two or more levels is also read as climbing fewer: a `cd` in an earlier Bash call leaves the shell deeper than the
// folder the session reports, and `../../payments` typed in `src` must not slip through as `/payments`.
function meanings(g: Guard, base: string, written: string): string[] {
  const drive = /^[A-Za-z]:/.exec(base)?.[0]
  const out: string[] = []

  for (const p of spellings(written, drive !== undefined, g.ctx.cwd)) {
    const home = HOME_WORD.exec(p)?.[0]

    if (home !== undefined) {
      out.push(...g.homes.map(h => windowsName(join(h, p.slice(home.length)))))
    } else if (p.startsWith('~')) {
      // `~name/x`: the home of the user `name`; in zsh also the folder a variable of that name holds (`~PWD`,
      // `~OLDPWD`, any `x=/path`). `~-`, `~+`, `~2`, `~+1`, `~-0`: the folder the shell was in before, is in now, or
      // has on its stack. What the word stands for cannot be known here, so it is read as each place that matters:
      // the home this module knows and the current folder (with fewer climbs too, as any relative path). A file
      // tool expands no such word: there it is a folder of that name in the current folder. Every reading is
      // judged, so the word opens nothing either way; a word this module cannot place is never just let through.
      const rest = p.replace(/^~[^\\/]*/, '')
      const relative = rest.replace(/^[\\/]+/, '')
      const climb = /^(?:\.\.[\\/]+)+/.exec(relative)?.[0] ?? ''

      out.push(...g.homes.map(h => windowsName(join(h, rest))), windowsName(resolve(base, p)))

      for (const from of g.ctx.cwd === '' || g.ctx.cwd === base ? [base] : [base, g.ctx.cwd]) {
        out.push(windowsName(resolve(from, relative === '' ? '.' : relative)))

        for (let ups = climb.split('..').length - 2; ups >= 1; ups--) out.push(windowsName(resolve(from, '../'.repeat(ups) + relative.slice(climb.length))))
      }
    } else if (drive !== undefined && /^[\\/](?![\\/])/.test(p)) {
      const mount = /^\/(?:mnt\/)?([A-Za-z])(?:\/(.*))?$/.exec(p)

      out.push(...(mount === null ? [drive + p] : [drive + p, `${mount[1] ?? ''}:/${mount[2] ?? ''}`]).map(abs => windowsName(norm(abs))))
    } else {
      const climb = /^(?:\.\.[\\/]+)+/.exec(p)?.[0] ?? ''

      out.push(windowsName(resolve(base, p)))

      for (let ups = climb.split('..').length - 2; ups >= 1; ups--) out.push(windowsName(resolve(base, '../'.repeat(ups) + p.slice(climb.length))))
    }
  }

  return out.filter((abs, i) => out.indexOf(abs) === i)
}

/** PROTOCOL 9: a member does not change Claude's settings for its repo. A wildcard name that starts with a dot and fits `.claude` counts (a shell's `*` skips dot names). */
function inSettings(zone: Zone, abs: string): boolean {
  return segsOf(abs)
    .slice(zone.segs.length)
    .some(seg => seg === '.claude' || (seg.startsWith('.') && /[*?[]/.test(seg) && segMatch(seg, '.claude')))
}

/** The path is one of the office's own files or lies under one; a wildcard path counts when it can expand into one. */
function officeOwn(g: Guard, abs: string, fixed: string, wild: boolean): boolean {
  if (g.ctx.office === '') return false

  const at = cmp(fixed)
  const segs = segsOf(abs)

  return [...OWN_FILES.map(rel => join(g.ctx.office, rel)), ...(g.ctx.sealed ?? [])].some(own => above(cmp(own), at) || (wild && reaches(segs, segsOf(own)) === 'into'))
}

/** The path is the boss's harness or the office's copy of it: closed to the manager's model, for reading too. */
function harnessFile(g: Guard, abs: string): boolean {
  if (g.ctx.office === '') return false

  const at = cmp(abs)

  return CLOSED_FILES.some(rel => above(cmp(join(g.ctx.office, ...rel)), at))
}

/**
 * The path is a custom member's Claude settings or lies under them: `.claude/**` and `.mcp.json` of a desk, which is
 * `members/<name>` (`desks/<name>` in an office made before members had folders). A desk is to its member what a repo
 * is to a service: hooks and MCP servers written there run in its next run.
 */
function deskSettings(g: Guard, abs: string): boolean {
  if (g.ctx.office === '') return false

  const segs = segsOf(abs)

  return ['members', 'desks'].some(folder => {
    const desks = segsOf(join(g.ctx.office, folder))

    if (segs.length < desks.length + 2 || !desks.every((seg, i) => segMatch(segs[i] ?? '', seg))) return false

    return segs.slice(desks.length + 1).some(seg => segMatch(seg, '.claude') || segMatch(seg, '.mcp.json'))
  })
}

/** A member that works in a copy changes its worktree and its service document, and nothing else of its folder in the office. */
function unwritable(g: Guard, fixed: string): boolean {
  const at = cmp(fixed)

  return g.ctx.writes !== undefined && !g.ctx.writes.some(place => place !== '' && above(cmp(place), at))
}

/**
 * A Markdown file directly in `<home>/.claude` (`CLAUDE.md`, a manual it tells every session to read): the boss's own
 * instructions, which a member is started with anyway. It may read them; everything else there stays closed (settings,
 * the plugin's store, other sessions' transcripts).
 */
function userManual(g: Guard, abs: string): boolean {
  const segs = segsOf(abs)

  return g.homes.some(home => {
    const folder = segsOf(join(home, '.claude'))

    return segs.length === folder.length + 1 && folder.every((seg, i) => seg === segs[i]) && (segs[segs.length - 1] ?? '').endsWith('.md')
  })
}

// A plain path is judged by the deepest zone around it; a search is also refused at a folder above a zone. A path with
// wildcards is judged by its fixed leading part when that lies in a zone; otherwise it is refused when it can expand
// into a zone that is not the seat's own, and a search also when it can name a folder above one.
//
// The manager's own zone, the office, holds the members' folders: a search or a wildcard path that reaches down into
// one is refused wherever it starts, in the office or above it (`Grep path=<office>`, `Glob <office>/**/.env`, `Grep
// path=<office>/..`). A member's own zone may hold a colleague's path (two members of one repo): a file tool's search
// that starts above it is refused the same way; a command's is not (see the top of the file).
function denyAbs(g: Guard, abs: string, mode: Mode): string | undefined {
  const wild = abs.search(/[*?[]/)
  const fixed = wild < 0 ? abs : norm(abs.slice(0, Math.max(abs.lastIndexOf('/', wild), abs.lastIndexOf('\\', wild)) + 1))

  // PROTOCOL 9: the manager reads the whole office and changes none of the office's own files. A file tool says
  // whether it writes; a command does not, so a command may not name them at all.
  if (g.ctx.role === 'manager' && (mode.write || mode.named === true) && officeOwn(g, abs, fixed, wild >= 0)) return OWN_DENY
  // G7: the boss's harness is not the manager's to read either. A plain path only: a pattern lists names, not texts.
  if (g.ctx.role === 'manager' && wild < 0 && harnessFile(g, abs)) return OWN_DENY
  if (g.ctx.role === 'manager' && mode.write && deskSettings(g, abs)) return SETTINGS_DENY

  const zone = zoneOf(g, fixed)

  if (zone !== undefined) {
    if (zone.kind === 'tool' && wild < 0 && !mode.write && userManual(g, abs)) return undefined
    if (zone.kind !== 'own') return zone.reads === true && !mode.write ? undefined : insideText(g, zone, abs)

    if (g.ctx.role === 'member') {
      const deny = !mode.write ? undefined : inSettings(zone, abs) ? SETTINGS_DENY : unwritable(g, fixed) ? OFFICE_DENY : undefined

      // A file tool's search goes on to what lies below it. Every path word of a member's command counts as a search,
      // and the tooling of a big repo is run from its top: a command stops here.
      if (deny !== undefined || !mode.search || mode.named === true) return deny
    }
  }

  // The path lies in the seat's own zone.
  const inner = zone !== undefined
  const at = cmp(abs)
  const segs = segsOf(abs)
  let hit: { zone: Zone; how: 'into' | 'above' } | undefined

  // The outermost zone it meets is named: a search from above the office meets the office before any desk in it.
  // For a member, a zone inside its own is entered through what is its own, and passes, unless the search itself
  // starts in its own zone. The manager's own zone, the office, holds every member's folder: those are met wherever
  // the search starts, or one from the folder above the office would read them all. A zone the seat may read is no
  // bar to a search.
  for (const z of g.zones) {
    if (z.kind === 'own' || (z.reads === true && !mode.write) || (hit !== undefined && z.segs.length >= hit.zone.segs.length)) continue

    const how = wild < 0 ? (above(at, z.at) ? 'above' : undefined) : reaches(segs, z.segs)

    if (how === undefined || (how === 'above' && !mode.search)) continue
    if (inner || g.ctx.role === 'manager' || !g.zones.some(own => own.kind === 'own' && above(own.at, z.at))) hit = { zone: z, how }
  }

  if (hit === undefined) return undefined

  return hit.how === 'into' ? insideText(g, hit.zone, hit.zone.root) : reachText(g, hit.zone, abs)
}

function denyWritten(g: Guard, base: string, written: string, mode: Mode): string | undefined {
  for (const abs of meanings(g, base, written)) {
    const deny = denyAbs(g, abs, mode)

    if (deny !== undefined) return deny
  }

  return undefined
}

/**
 * A deny reason, or undefined, for one resolved absolute path. `search`: an ancestor of a protected root is denied too.
 * `write`: the call changes the file, which a member may not do under its own `.claude/` and the manager may not do
 * to the office's own files (`crew.json`, `crew.bak.json`, `harness.json`, `.crew/**`, `cards/**`). A path that is still relative is
 * read under `ctx.cwd`, a home spelling under `ctx.home`.
 */
export function guardPath(ctx: GuardCtx, path: string, mode: { write: boolean; search: boolean }): string | undefined {
  return denyWritten(guardOf(ctx), ctx.cwd, path, mode)
}

/** A word that is a whole filesystem root or the home folder itself: `/`, `\`, `C:\`, `/c`, `/mnt/c`, `~`, `$HOME`. */
function lone(piece: string): boolean {
  const p = piece.replace(/[\\/]+$/, '')

  return p === '' || /^[A-Za-z]:$/.test(p) || /^[\\/](?:mnt[\\/])?[A-Za-z]$/.test(p) || HOME_WORD.exec(p)?.[0] === p
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a command line
// ---------------------------------------------------------------------------------------------------------------

type Word = {
  text: string
  /** The word with the backslashes kept that a POSIX shell drops (`..\payments` typed for Bash), when that differs. */
  alt?: string
  quoted: boolean
  /** It follows a redirection: a file, whatever it looks like. */
  redirect: boolean
  /** That redirection writes (`>`, `>>`, `<>`), as against `<`. */
  out: boolean
  /** A heredoc body: no argument; a script when it feeds a shell or an interpreter. */
  heredoc?: boolean
  /** It holds a group glued to it (`pay(ments)`): a name pattern in zsh, whose expansion is not read here. */
  glob?: boolean
}
type Item = Word | { op: string }

/** Gives each waiting heredoc its body (the lines up to its end mark) and answers the index after them. */
function afterHeredocs(src: string, start: number, waiting: { mark: string; body: Word }[]): number {
  let i = start

  for (const { mark, body } of waiting) {
    const lines: string[] = []

    while (i < src.length) {
      const end = src.indexOf('\n', i)
      const line = src.slice(i, end < 0 ? src.length : end)

      i = end < 0 ? src.length : end + 1

      if (line.trim() === mark) break

      lines.push(line)
    }

    body.text = lines.join('\n')
  }

  return i
}

// Cuts a command line into words and the operators between commands. `ps` reads it as PowerShell: the backtick is the
// escape character and `\` is an ordinary one; otherwise `\` escapes the next character and a backtick starts a
// command of its own. Redirections disappear; the word after one is marked. Comments are skipped; a heredoc body
// becomes one marked word.
function lex(command: string, ps: boolean): Item[] {
  const src = clean(command)
  const n = src.length
  const items: Item[] = []
  let waiting: { mark: string; body: Word }[] = []
  let word = ''
  let kept = ''
  let started = false
  let quoted = false
  let redirect = false
  let out = false
  let glob = false
  let i = 0

  const put = (text: string, keptText = text): void => {
    word += text
    kept += keptText
    started = true
  }

  const flush = (): void => {
    if (started) {
      items.push({ text: word, ...(kept === word ? {} : { alt: kept }), quoted, redirect, out, ...(glob ? { glob: true } : {}) })
      redirect = false
      out = false
      glob = false
    }

    word = ''
    kept = ''
    started = false
    quoted = false
  }

  const op = (text: string): void => {
    flush()
    items.push({ op: text })
    redirect = false
    out = false
  }

  while (i < n) {
    const c = src.charAt(i)
    const next = src.charAt(i + 1)

    if (c === '\n') {
      op('\n')
      i = waiting.length > 0 ? afterHeredocs(src, i + 1, waiting) : i + 1
      waiting = []
    } else if (c === ' ' || c === '\t') {
      flush()
      i++
    } else if (c === "'") {
      put('')
      quoted = true

      for (i++; i < n; i++) {
        if (src.charAt(i) !== "'") put(src.charAt(i))
        else if (ps && src.charAt(i + 1) === "'") put(src.charAt(i++))
        else break
      }

      i++
    } else if (c === '"') {
      put('')
      quoted = true

      for (i++; i < n; i++) {
        const d = src.charAt(i)
        const e = src.charAt(i + 1)

        if (d === '"') {
          if (!ps || e !== '"') break

          put('"')
          i++
        } else if (!ps && d === '\\' && e !== '' && '"\\$`\n'.includes(e)) {
          put(e === '\n' ? '' : e)
          i++
        } else if (ps && d === '`' && e !== '') {
          put(e)
          i++
        } else {
          put(d)
        }
      }

      i++
    } else if (c === '\\' && !ps && next === '\n') {
      i += 2
    } else if (c === '$' && !ps && (next === "'" || next === '"')) {
      // `$'…'` and `$"…"` are quotes with a prefix.
      i++
    } else if (c === '\\' && !ps && next !== '') {
      // A POSIX shell drops the backslash. Before white space, a quote or an operator that is all it can mean; before
      // anything else the word is also kept as typed, since it may be a Windows path.
      if (' \t\'"`;&|<>()$#'.includes(next)) put(next)
      else put(next, '\\' + next)

      i += 2
    } else if (c === '`' && ps) {
      if (next !== '' && next !== '\n') put(next)

      i += 2
    } else if (c === '`') {
      op('`')
      i++
    } else if (c === '#' && !started) {
      const end = src.indexOf('\n', i)

      i = end < 0 ? n : end
    } else if (c === '(' && !ps && started && next !== ')' && !/[$=]$/.test(word)) {
      // zsh reads a group glued to a word as part of one name pattern: `pay(ments)` is `payments`, `p(a|b)` two
      // names. A POSIX reading cuts the word here and judges `pay` alone. The word is cut as before (code in a
      // string reads the same) and marked; what the pattern stands for is not worked out (see `GLOB_DENY`).
      // Not glued: `f() {`, `a=(1 2)`, `$(cmd)`.
      glob = true
      op(c)
      i++
    } else if (c === ';' || c === '(' || c === ')') {
      op(c)
      i++
    } else if (c === '|') {
      op(next === '|' ? '||' : '|')
      i += next === '|' ? 2 : 1
    } else if (c === '&' && next === '&') {
      op('&&')
      i += 2
    } else if (c === '&' && next === '>') {
      flush()
      i++
    } else if (c === '&') {
      op('&')
      i++
    } else if ((c === '{' || c === '}') && !started && (next === '' || /\s/.test(next) || (c === '}' && ';)|&'.includes(next)))) {
      op(c)
      i++
    } else if (c === '<' || c === '>') {
      // A number glued to the operator is a file descriptor (`2>`), not a word.
      if (started && !quoted && /^(\d+|\*)$/.test(word)) {
        word = ''
        kept = ''
        started = false
      } else {
        flush()
      }

      if (c === '<' && next === '<' && src.charAt(i + 2) !== '<') {
        let mark = ''

        i += src.charAt(i + 2) === '-' ? 3 : 2
        while (src.charAt(i) === ' ' || src.charAt(i) === '\t') i++

        for (; i < n && !/[\s;&|<>()]/.test(src.charAt(i)); i++) mark += src.charAt(i)

        mark = mark.replace(/['"\\]/g, '')

        if (mark !== '') {
          const body: Word = { text: '', quoted: true, redirect: false, out: false, heredoc: true }

          items.push(body)
          waiting.push({ mark, body })
        }
      } else {
        const from = i

        while (i < n && '<>|'.includes(src.charAt(i))) i++

        const sign = src.slice(from, i)
        const fd = src.charAt(i) === '&' ? /^&(\d+|-)/.exec(src.slice(i, i + 8)) : null

        // `>&2` joins two streams and names no file; everything else is followed by its target.
        if (fd !== null) {
          i += fd[0].length
        } else {
          if (src.charAt(i) === '&') i++

          redirect = true
          out = sign.includes('>')
        }
      }
    } else {
      put(c)
      i++
    }
  }

  flush()

  return items
}

/** The command line as `shell` cuts it, or as each shell would: the two readings differ only around `\`, the backtick and doubled quotes. */
function readings(command: string, shell?: 'sh' | 'ps'): Item[][] {
  if (shell !== undefined) return [lex(command, shell === 'ps')]

  return /[`\\]|''|""/.test(command) ? [lex(command, false), lex(command, true)] : [lex(command, false)]
}

/** The commands a shell runs inside a text: the bodies of `$(…)` and, for a POSIX shell, of backticks. */
function substitutions(text: string, shell?: 'sh' | 'ps'): string[] {
  const out: string[] = []

  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('$(', i)) {
      let depth = 1
      let j = i + 2

      for (; j < text.length && depth > 0; j++) depth += text.charAt(j) === '(' ? 1 : text.charAt(j) === ')' ? -1 : 0

      out.push(text.slice(i + 2, depth === 0 ? j - 1 : j))
      i = j - 1
    } else if (text.charAt(i) === '`' && shell !== 'ps') {
      const end = text.indexOf('`', i + 1)

      out.push(text.slice(i + 1, end < 0 ? text.length : end))
      i = end < 0 ? text.length : end
    }
  }

  return out
}

/** `a:b,c` → its parts; the colon of a drive (`C:\`) and of a PowerShell scope (`$env:HOME`) is kept. A URL is not a path, except `file://`. */
function listParts(text: string): string[] {
  const url = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(.*)$/.exec(text)

  if (url !== null) return url[1]?.toLowerCase() === 'file' && url[2] !== undefined && url[2] !== '' ? [url[2]] : []

  const out: string[] = []
  let part = ''

  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i)
    const kept = c === ':' && ((/^[A-Za-z]$/.test(part) && /[\\/]/.test(text.charAt(i + 1))) || /^\$[A-Za-z]+$/.test(part))

    if (c === ',' || (c === ':' && !kept)) {
      out.push(part)
      part = ''
    } else {
      part += c
    }
  }

  out.push(part)

  return out.filter(p => p !== '')
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

// The parts of one word that can each be a path: the value of a flag (`--x=/a`, `-Path:..\a`, `-I/a`) or of an
// assignment (`OUT=/a`, `if=/a`), else the word; then each brace alternative, each entry of a list (`/a:/b`), and the
// file behind an `@` (`curl -d @file`).
function pieces(word: string): string[] {
  let value = word

  if (word.startsWith('-')) {
    const eq = word.indexOf('=')

    value = eq > 0 ? word.slice(eq + 1) : (/^-[A-Za-z]+:(.+)$/.exec(word)?.[1] ?? /^-[A-Za-z]([\\/.~].*|[A-Za-z]:[\\/].*)$/.exec(word)?.[1] ?? '')
  } else if (ASSIGNMENT.test(word)) {
    value = word.slice(word.indexOf('=') + 1)
  }

  return braces(value)
    .flatMap(listParts)
    .map(part => (part.startsWith('@') ? part.slice(1) : part))
    .filter(part => part !== '')
}

function looksLikePath(text: string): boolean {
  return /[\\/]/.test(text) || text.startsWith('~') || text.startsWith('.')
}

/** Tokens of a shell command that look like paths, quotes resolved, `--x=/a/b` split at `=`, home forms expanded when `home` is given. Best effort; never throws. */
export function commandPaths(command: string, home?: string): string[] {
  const out: string[] = []

  for (const items of readings(command)) {
    for (const item of items) {
      if ('op' in item || item.heredoc === true) continue

      // Typed with backslashes a POSIX shell drops: as typed, and as that shell reads it when that still has a separator.
      const texts = item.alt === undefined ? [item.text] : /[\\/]/.test(item.text) ? [item.text, item.alt] : [item.alt]

      for (const piece of texts.flatMap(pieces)) {
        const path = expand(piece, home)

        if (looksLikePath(piece) && !out.includes(path)) out.push(path)
      }
    }
  }

  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Judging a command line
// ---------------------------------------------------------------------------------------------------------------

/** Words that stand before the real command. */
const WRAPPERS = new Set(['sudo', 'doas', 'command', 'builtin', 'exec', 'time', 'nohup', 'env', 'nice', 'timeout', 'xargs', 'call', 'start', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!'])
const MOVES = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location'])
/** Commands whose words are text to print. */
const PRINTS = new Set(['echo', 'printf', 'write-host', 'write-output', 'write-error', 'write-warning', 'write-verbose'])
/** Commands whose first plain word is a pattern or a script. */
const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'fd', 'sed', 'awk', 'gawk', 'jq'])
/** Commands whose plain words are files and folders, so a bare name is one too. */
const FILES = new Set([
  ...['ls', 'll', 'dir', 'cat', 'bat', 'less', 'more', 'head', 'tail', 'tac', 'nl', 'wc', 'file', 'stat', 'du', 'tree', 'find', 'touch', 'mkdir', 'rmdir', 'rm', 'cp', 'mv', 'ln'],
  ...['chmod', 'chown', 'chgrp', 'tar', 'zip', 'unzip', 'diff', 'tee', 'source', 'open', 'code', 'vim', 'vi', 'nano', 'type', 'del', 'erase', 'copy', 'move', 'ren', 'rd', 'md', 'xcopy', 'robocopy'],
  ...['rsync', 'scp', 'realpath', 'readlink'],
  ...['get-content', 'gc', 'set-content', 'add-content', 'clear-content', 'remove-item', 'ri', 'copy-item', 'cpi', 'move-item', 'mi', 'rename-item', 'rni', 'get-childitem', 'gci', 'get-item', 'gi'],
  ...['new-item', 'ni', 'test-path', 'resolve-path', 'out-file', 'invoke-item', 'ii', 'select-string', 'sls'],
])
/**
 * Commands that only read the files they are given. Any other command may change them (PROTOCOL 9: no write under the
 * own `.claude/`). A verb that can write one of its operands, or run a command on them, is not listed, however it is
 * mostly used: `sort -o`, `uniq in out`, `awk -i inplace`, `xxd -r in out`, `fd -x`, `tree -o`, `less -o`.
 */
const READS = new Set([
  ...['ls', 'll', 'dir', 'cat', 'bat', 'more', 'head', 'tail', 'tac', 'nl', 'wc', 'file', 'stat', 'du', 'find', 'rg', 'ag', 'ack', 'grep', 'egrep', 'fgrep', 'diff'],
  ...['cd', 'chdir', 'pushd', 'test', '[', '[[', 'realpath', 'readlink', 'md5sum', 'shasum', 'sha256sum', 'jq', 'cut', 'od', 'strings', 'type'],
  ...['get-content', 'gc', 'get-childitem', 'gci', 'get-item', 'gi', 'test-path', 'resolve-path', 'select-string', 'sls', 'set-location', 'sl', 'push-location'],
])
/**
 * Flags that make a listed reader write, delete or run something on what it is given. Only readers whose such flags
 * are whole words are listed at all: one whose flag can hide in a group of short ones (`fd -Hx`, `tree -ao`, `less -o`)
 * is not a reader here.
 */
const WRITING_FLAG: Partial<Record<string, RegExp>> = {
  find: /^-(?:delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/,
  rg: /^--pre(?:=|$)/,
}
/** Commands that read everything below the folders they are given (the current one when none is). */
const SEARCHES = new Set(['rg', 'ag', 'ack', 'find', 'fd', 'tree'])
/** The same, when told to go down: `grep -r`, `Get-ChildItem -Recurse`. */
const GREPS = new Set(['grep', 'egrep', 'fgrep'])
const LISTS = new Set(['get-childitem', 'gci'])
/** Shells and interpreters: a heredoc they are fed is a script. */
/** The shells among them: what they are fed is a command line for sure. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
/** Words that hand a string to the shell they are typed in. */
const EVALS = new Set(['eval', 'trap', 'exec', 'command', 'builtin', 'watch'])
const RUNNERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell', 'python', 'python3', 'node', 'deno', 'bun', 'ruby', 'perl', 'php'])
/** git and gh flags whose value is prose. */
const PROSE_FLAGS = new Set(['-m', '--message', '--body', '--title', '--notes', '--grep', '--author', '--format', '--pretty', '-S', '-G'])
/** git and gh flags that take the next word as their value, so that word is not the subcommand. */
const GIT_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source'])
const GH_VALUED = new Set(['-R', '--repo', '--hostname'])
const MAX_DEPTH = 3

/** `C:\Program Files\Git\bin\git.exe` → `git`. */
function commandName(word: string): string {
  return basename(word)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat)$/, '')
}

/**
 * Where the command itself stands: after assignments (`X=1 cmd`), redirections and wrappers with their flags (`sudo -u x cmd`).
 * `valued`: per wrapper, the flags that take the next word as their value; that word is then no command either.
 */
function verbAt(words: Word[], valued?: Readonly<Record<string, ReadonlySet<string>>>): number {
  let i = 0

  while (i < words.length) {
    const w = words[i]

    if (w === undefined) break

    if (w.redirect || ASSIGNMENT.test(w.text)) {
      i++
    } else if (WRAPPERS.has(commandName(w.text))) {
      const takes = valued?.[commandName(w.text)]

      i++
      while (/^(-|\d)/.test(words[i]?.text ?? '')) i += takes?.has(words[i]?.text ?? '') === true ? 2 : 1
    } else {
      break
    }
  }

  return i
}

/** The plain words after `from`: flags and the values of `valued` flags left out, lower-cased. */
function subcommands(words: Word[], from: number, valued: Set<string>): string[] {
  const out: string[] = []

  for (let i = from; i < words.length; i++) {
    const w = words[i]

    if (w === undefined || w.redirect) continue

    if (w.text.startsWith('-')) {
      if (valued.has(w.text)) i++
    } else {
      // Inside a script the word may still carry the punctuation around it (`'git push',`).
      out.push(w.text.toLowerCase().replace(/[^a-z0-9]+$/, ''))
    }
  }

  return out
}

/** `git … push`, `gh … pr create`, `gh … pr merge`, wherever in the command the `git` or `gh` word stands. */
function publishes(words: Word[]): boolean {
  for (let i = 0; i < words.length; i++) {
    const name = commandName(words[i]?.text ?? '')

    if (name === 'git' && subcommands(words, i + 1, GIT_VALUED)[0] === 'push') return true

    if (name === 'gh') {
      const [first, second] = subcommands(words, i + 1, GH_VALUED)

      if (first === 'pr' && (second === 'create' || second === 'merge')) return true
    }
  }

  return false
}

/** The variables of the launch environment that make a push fail (PROTOCOL 8), and the tokens that would bring one back. */
const BLOCK_VAR = /(?:^|[^A-Za-z0-9_])(?:GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+|GLOBAL|SYSTEM|NOSYSTEM|PARAMETERS)|GIT_SSH(?:_COMMAND)?|GIT_ASKPASS|GH_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_TOKEN|GH_HOST)(?![A-Za-z0-9_])/
/** `gh repo` subcommands that change something on the remote side. */
const GH_REPO_WRITES = new Set(['create', 'sync', 'fork', 'edit', 'delete', 'rename', 'archive', 'unarchive', 'deploy-key', 'set-default'])
/** git settings that send a push somewhere else or past the block. */
const BLOCK_KEY = /insteadof|pushurl|credential\.|core\.sshcommand|core\.hookspath/i

/**
 * A command that would take the push block off instead of pushing: it touches one of the block's variables (`unset`,
 * `env -u`, an assignment), sets a url or credential key of git, or publishes another way (`git send-pack`,
 * `git subtree push`, `git remote set-url`, `gh api`, `gh release`, `gh repo`).
 */
function unblocks(words: Word[]): boolean {
  if (words.some(w => BLOCK_VAR.test(w.text))) return true

  for (let i = 0; i < words.length; i++) {
    const name = commandName(words[i]?.text ?? '')

    if (name === 'git') {
      const [first, second] = subcommands(words, i + 1, GIT_VALUED)

      if (first === 'send-pack' || (first === 'subtree' && second === 'push') || (first === 'remote' && second === 'set-url')) return true
      if (words.slice(i + 1).some(w => BLOCK_KEY.test(w.text))) return true
    }

    if (name === 'gh') {
      const [first, second] = subcommands(words, i + 1, GH_VALUED)

      if (first === 'api' || first === 'release' || first === 'auth' || (first === 'repo' && GH_REPO_WRITES.has(second ?? ''))) return true
    }
  }

  return false
}

/**
 * The keys of git's settings that decide what a fetch runs: where a remote lies and what is started to reach it, what
 * stands between git and the remote, the command a repository that borrows objects from another one asks that one's
 * refs with (`core.alternateRefsCommand`), and the files a config pulls in (which may hold any of these).
 */
const FETCH_KEY = /^(?:remote|protocol|http|credential|include|includeif|ssh)\.|^core\.(?:gitproxy|sshcommand|hookspath|alternaterefscommand)$|insteadof$/i
/** The sections those keys live in, for a command that renames or removes a whole section. */
const FETCH_SECTION = /^(?:remote|protocol|http|credential|include|includeif|ssh|url|core)(?:\.|$)/i
/** Switches of `git config` that take the next word as their value, so that word is no key. */
const CONFIG_VALUED = new Set(['-f', '--file', '--blob', '-t', '--type', '--default', '--comment', '--value', '--url'])
/** Switches of `git config` that only read. */
const CONFIG_READS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool', '-l', '--list'])
const CONFIG_WRITES = new Set(['--add', '--replace-all', '--unset', '--unset-all'])
const CONFIG_SECTIONS = new Set(['--rename-section', '--remove-section'])
/** The subcommands of `git config` (git 2.46 and newer); a key always holds a dot, and none of these does. */
const CONFIG_VERBS = new Set(['list', 'get', 'set', 'unset', 'rename-section', 'remove-section', 'edit'])
/** `git remote` subcommands that change where a remote lies or what is fetched from it. */
const REMOTE_WRITES = new Set(['add', 'set-url', 'rename', 'remove', 'rm', 'set-branches'])

/**
 * A `git config` command that sets, adds, unsets or edits one of the settings a fetch runs by, or a `git remote`
 * command that changes a remote. A member's copy shares its repository's config with the boss's own folder, and the
 * office fetches there unattended, as the boss: a program such a setting names would be started by that fetch.
 *
 * Judged on the key of the `git config` command, never on every word after `git`: `git commit -m "use http.Client"`
 * and `git add remote.go` are no settings. Reading passes (`git config --get remote.origin.url`, `git config
 * remote.origin.url`, `git remote -v`), and so does a setting for one command alone (`git -c http.proxy=… fetch`),
 * which is written nowhere. `git config --edit` is refused whole: the editor has every key before it. The file the
 * command names (`--global`, `--file`) makes no difference: the boss's own config is read by the same fetch.
 *
 * A seat belt, like the push block: a key that a variable holds, a script, or an editor on `.git/config` gets past.
 * What holds behind it is the office's fetch itself: its command names the program on the other side and switches
 * off the hooks and the settings a word can switch off, and no fetch is made where the config names a helper
 * program for the remote (a proxy program of the repository's own for a `git://` address among them), a
 * credential helper of the repository's own, or an ssh command of the repository's own that is not a plain one.
 * The header of this file says what that does not close.
 */
function fetchSettings(words: Word[]): boolean {
  for (let i = 0; i < words.length; i++) {
    if (commandName(words[i]?.text ?? '') !== 'git') continue

    // The subcommand: the first plain word after git's own switches.
    let at = i + 1

    while (at < words.length && (words[at]?.redirect === true || (words[at]?.text ?? '').startsWith('-'))) at += GIT_VALUED.has(words[at]?.text ?? '') ? 2 : 1

    const verb = (words[at]?.text ?? '').toLowerCase()
    const flags: string[] = []
    const plain: string[] = []

    // Git is handed its words with the quotes taken off: `"--add"` is the switch `--add` to it, so a switch counts
    // as one here whether it was typed in quotes or not. Behind a `--` every word is a plain one, as for git.
    let ended = false

    for (let j = at + 1; j < words.length; j++) {
      const w = words[j]

      if (w === undefined || w.redirect) continue

      if (!ended && w.text === '--') {
        ended = true
      } else if (!ended && w.text.startsWith('-')) {
        flags.push(w.text.toLowerCase().replace(/=.*$/, ''))
        if (verb === 'config' && CONFIG_VALUED.has(w.text)) j++
      } else {
        plain.push(w.text)
      }
    }

    if (verb === 'remote' && REMOTE_WRITES.has((plain[0] ?? '').toLowerCase())) return true
    if (verb !== 'config') continue

    const has = (set: Set<string>): boolean => flags.some(flag => set.has(flag))
    const first = (plain[0] ?? '').toLowerCase()

    if (flags.includes('--edit') || flags.includes('-e')) return true
    if (has(CONFIG_SECTIONS)) return plain.some(name => FETCH_SECTION.test(name))
    if (has(CONFIG_WRITES)) return FETCH_KEY.test(plain[0] ?? '')
    if (has(CONFIG_READS)) continue

    if (CONFIG_VERBS.has(first)) {
      if (first === 'edit') return true
      if (first === 'set' || first === 'unset') return FETCH_KEY.test(plain[1] ?? '')
      if (first === 'rename-section' || first === 'remove-section') return plain.slice(1).some(name => FETCH_SECTION.test(name))

      continue
    }

    // `git config <key>` reads; `git config <key> <value>` sets.
    if (plain.length >= 2 && FETCH_KEY.test(plain[0] ?? '')) return true
  }

  return false
}

/**
 * A command that ends processes by their name and not by what they are: `pkill`, `killall`, `taskkill /IM`,
 * `Stop-Process -Name`. A name is shared: `pkill -f "node src/server.js"` ends the server of every service that is
 * started that way, a colleague's and the boss's own with the member's (a member did exactly that in a run with real
 * sessions). `kill <pid>` and `lsof -ti tcp:4003 | xargs kill` name one process and pass.
 */
function endsByName(verb: string, rest: Word[]): boolean {
  if (verb === 'pkill' || verb === 'killall') return true
  if (verb === 'taskkill') return rest.some(w => /^[/-]im$/i.test(w.text))
  if (verb === 'stop-process' || verb === 'spps') return rest.some(w => /^-(name|processname)$/i.test(w.text))
  // `kill` is also PowerShell's name for Stop-Process; `kill $(pgrep node)` is pkill in two words.
  if (verb === 'kill') return rest.some(w => /^-(name|processname)$/i.test(w.text) || /(^|[^a-z])(pgrep|pidof)([^a-z]|$)/i.test(w.text))

  return false
}

/** Flags of the words before a command that take a value (`sudo -u bob claude`, `xargs -I {} claude`): the value is not the command. */
const WRAPPER_VALUED: Readonly<Record<string, ReadonlySet<string>>> = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U', '-r', '-t', '--user', '--group', '--host', '--prompt', '--chdir']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '--unset', '-C', '--chdir']),
  exec: new Set(['-a']),
  nice: new Set(['-n', '--adjustment']),
  time: new Set(['-o', '--output', '-f', '--format']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  xargs: new Set(['-I', '-n', '-P', '-L', '-s', '-d', '-E', '-a', '-J', '-R', '-S', '--max-args', '--max-procs', '--max-lines', '--max-chars', '--delimiter', '--arg-file']),
}
/**
 * Package runners, each with the sub-commands that run a package: one they fetch, or one that is installed
 * (`pnpm exec claude`). None: the runner does that by itself.
 */
const FETCHERS: Readonly<Record<string, readonly string[]>> = { npx: [], bunx: [], pnpx: [], pnpm: ['dlx', 'exec', 'run'], yarn: ['dlx', 'exec', 'run'], npm: ['exec', 'x'], bun: ['x', 'run'] }
/** Runners that take a word that is no sub-command of theirs as the name of an installed program (`yarn claude`). */
const BARE_RUNNERS = new Set(['pnpm', 'yarn', 'bun'])
/** A runner's own flags that take the next word as their value (`pnpm -C dir dlx claude`): the value is no package. */
const NPM_VALUED = new Set(['-C', '--prefix', '-w', '--workspace', '--cache', '--registry', '--userconfig', '--globalconfig', '--loglevel', '--script-shell', '--node-options'])
const PNPM_VALUED = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod', '--store-dir', '--virtual-store-dir', '--registry', '--loglevel', '--reporter'])
const BUN_VALUED = new Set(['--cwd', '--env-file', '-F', '--filter', '-r', '--preload', '--install', '--shell', '--config', '--tsconfig-override'])
const RUNNER_VALUED: Readonly<Record<string, ReadonlySet<string>>> = { npx: NPM_VALUED, npm: NPM_VALUED, pnpx: PNPM_VALUED, pnpm: PNPM_VALUED, yarn: new Set(['--cwd']), bunx: BUN_VALUED, bun: BUN_VALUED }
/** The names Claude Code goes by in a package runner; `@<version>` after one is left out. */
const SESSION_PACKAGES = new Set(['claude', 'claude-code', '@anthropic-ai/claude-code'])

function isSessionPackage(word: string): boolean {
  return SESSION_PACKAGES.has(word.toLowerCase().replace(/(.)@[^/]*$/, '$1'))
}

/** A package runner that names Claude Code: as the package it runs, as `-p`/`--package`, or as the command of `-c`/`--call`. */
function fetchesSession(verb: string, rest: Word[]): boolean {
  const subs = Object.hasOwn(FETCHERS, verb) ? FETCHERS[verb] : undefined

  if (subs === undefined) return false

  const takes = RUNNER_VALUED[verb]
  let sub = subs.length === 0

  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]

    if (w === undefined || w.redirect) continue

    if (w.text.startsWith('-')) {
      const eq = w.text.indexOf('=')
      const name = eq > 0 ? w.text.slice(0, eq) : w.text
      const value = eq > 0 ? w.text.slice(eq + 1) : (rest[i + 1]?.text ?? '')
      const names = name === '-p' || name === '--package'
      const calls = name === '-c' || name === '--call'

      if (names && isSessionPackage(value)) return true
      if (calls && isSessionPackage(commandName(value.trim().split(/\s+/)[0] ?? ''))) return true
      if ((names || calls || takes?.has(name) === true) && eq < 0) i++
    } else if (!sub) {
      // `npm test`, `yarn add`: not a sub-command that runs a package. `yarn claude` runs the installed program.
      if (!subs.includes(w.text.toLowerCase())) return BARE_RUNNERS.has(verb) && isSessionPackage(w.text)

      sub = true
    } else {
      // The first plain word is the package; what follows is its own arguments (`npx cowsay claude`).
      return isSessionPackage(w.text)
    }
  }

  return false
}

/**
 * A command that starts Claude: the command word is `claude` (a path to it, with `.exe` or `.cmd`), behind any of the
 * words that stand before a command, or a package runner fetches it. `command -v claude` only looks the name up. A word
 * that merely holds the name (`grep claude README.md`) is no start. A seat belt, not a wall: a script that starts
 * Claude, or a copy of it under another name, is not seen, like every command the guard cannot read.
 */
function startsSession(words: Word[]): boolean {
  const at = verbAt(words, WRAPPER_VALUED)
  const verb = commandName(words[at]?.text ?? '')

  if (verb !== 'claude') return fetchesSession(verb, words.slice(at + 1))

  return !words.slice(0, at).some((w, i) => commandName(w.text) === 'command' && /^-[vV]$/.test(words[i + 1]?.text ?? ''))
}

/**
 * `git stash` in any form but `git stash list` and `git stash show`. A copy shares the stash with the boss's repo and
 * with every colleague's copy of it (one stack, `refs/stash`): a `pop` takes whatever lies on top, his work included.
 */
function stashes(words: Word[]): boolean {
  for (let i = 0; i < words.length; i++) {
    if (commandName(words[i]?.text ?? '') !== 'git') continue

    const [first, second] = subcommands(words, i + 1, GIT_VALUED)

    if (first === 'stash' && second !== 'list' && second !== 'show') return true
  }

  return false
}

/** The folder after moving to `target` from `base`; `base` when the target cannot be known (a variable, `-`). */
function moved(g: Guard, base: string, target: string): string {
  return /[$%`*?]/.test(target.replace(HOME_WORD, '')) ? base : (meanings(g, base, target)[0] ?? base)
}

// One command (the words between two operators) in the folder `cwd`. Answers a deny, or the folder the next command
// runs in. `lead`: this is the start of a quoted string, whose first word was already judged as part of the whole
// string (a path with a space in it must not be judged by its first half). `piped`: it reads another command's output.
function judge(g: Guard, cwd: string, all: Word[], depth: number, lead: boolean, piped: boolean, globs: boolean): { deny: string } | { cwd: string } {
  const words = all.filter(w => w.heredoc !== true)
  const at = verbAt(words)
  const verb = commandName(words[at]?.text ?? '')
  const prints = PRINTS.has(verb)
  const prosy = verb === 'git' || verb === 'gh'
  const flags = words.slice(at + 1).flatMap(w => (!w.redirect && w.text.startsWith('-') ? [w.text] : []))
  const down = (GREPS.has(verb) && flags.some(f => /^-[A-Za-z]*[rR]/.test(f) || f === '--recursive')) || (LISTS.has(verb) && flags.some(f => /^-r[ecurs]*$/i.test(f)))
  const searches = SEARCHES.has(verb) || down
  const reads = READS.has(verb) && !flags.some(f => WRITING_FLAG[verb]?.test(f) === true)
  const member = g.ctx.role === 'member'
  // A string of this command is run by a shell for sure when a shell stands anywhere before it (`sudo zsh -c "…"`,
  // `find . -exec sh -c '…' \;`) or the command hands text back to the shell it runs in (`eval "…"`, `trap '…' EXIT`).
  const shelly = words.some(w => SHELLS.has(commandName(w.text)) || EVALS.has(commandName(w.text)))
  let local = cwd
  let plain = 0
  let roots = 0
  let flagged = false
  let target: string | undefined

  if (member && g.ctx.push !== true && !prints && (publishes(words) || unblocks(words))) return { deny: PUSH_DENY }
  // For every member, whatever its `push` setting says: these settings are not about pushing.
  if (member && !prints && fetchSettings(words)) return { deny: FETCH_DENY }
  if (member && endsByName(verb, words.slice(at + 1))) return { deny: KILL_DENY }
  if (member && g.ctx.writes !== undefined && !prints && stashes(words)) return { deny: STASH_DENY }
  // A session a member starts is nobody's seat: no guard, no limit, and its spend is in nobody's books.
  if (member && startsSession(words)) return { deny: SESSION_DENY }

  if (RUNNERS.has(verb) && depth < MAX_DEPTH) {
    for (const doc of all) {
      const deny = doc.heredoc === true ? denyScript(g, cwd, doc.text, depth + 1, false, shelly) : undefined

      if (deny !== undefined) return { deny }
    }
  }

  for (let i = 0; i < words.length; i++) {
    const w = words[i]

    if (w === undefined) continue

    const before = words[i - 1]?.text ?? ''
    const flag = w.text.startsWith('-')
    const arg = i > at && !w.redirect
    const eq = w.text.indexOf('=')
    let prose = false

    if (arg && !flag) plain++
    if (arg && prints) prose = true
    if (arg && prosy && (PROSE_FLAGS.has(before) || /^-[A-Za-z]*m$/.test(before) || (flag && eq > 0 && PROSE_FLAGS.has(w.text.slice(0, eq))))) prose = true
    if (arg && !flag && plain === 1 && PATTERN_FIRST.has(verb)) prose = true

    // Prose is read only where the shell would run part of it.
    if (prose) {
      for (const body of depth < MAX_DEPTH ? substitutions(w.text, g.shell) : []) {
        const deny = denyScript(g, local, body, depth + 1, false, globs)

        if (deny !== undefined) return { deny }
      }

      continue
    }

    // `find` takes its folders before its first flag; what follows are tests and their values.
    const named = arg && !(verb === 'find' && flagged)
    // A folder a search command is given: everything below it is read.
    const root = searches && named && !flag
    // Where a word is a path for sure: after a redirection, as the folder to move to, and for a command that takes
    // files. There a bare name is a path too, and so it is for any command once the line has moved out of the
    // session's folder.
    const sure = w.redirect || root || (arg && (before === '-C' || MOVES.has(verb))) || (named && FILES.has(verb))
    const bare = sure || (arg && cmp(local) !== cmp(g.ctx.cwd))
    const write = w.redirect ? w.out : !reads

    if (!(lead && i === 0)) {
      for (const text of w.alt === undefined ? [w.text] : [w.text, w.alt]) {
        for (const piece of pieces(text)) {
          // The command word and what stands before it are found on PATH, not in this folder, unless written as a path.
          // For the manager a bare `crew.json` is the office's own file when the line stands in the office.
          if (!bare && !looksLikePath(piece) && !(!member && arg && OWN_WORD.test(piece))) continue

          // PROTOCOL 9: a member's command that names a folder above a colleague's root would reach into it. A lone
          // root or home is such a folder only where it is a path for sure. The manager's terminal is the boss's
          // own: there only a command that walks down is a search.
          const deny = denyWritten(g, local, piece, { write, search: root || (member && (sure || !lone(piece))), named: true })

          if (deny !== undefined) return { deny }
        }
      }
    }

    // A quoted string that holds more than one word may be a command line of its own (`bash -c "…"`, `python -c "…"`).
    if (w.quoted && /[\s;|&()'"`]/.test(w.text) && depth < MAX_DEPTH) {
      const deny = denyScript(g, local, w.text, depth + 1, true, shelly)

      if (deny !== undefined) return { deny }
    }

    if (root) roots++
    if (arg && flag) flagged = true
    if (arg && before === '-C') local = moved(g, local, w.text)
    if (arg && !flag && target === undefined && MOVES.has(verb)) target = w.text
  }

  // A search that is given no folder reads the one it is in (unless it reads another command's output).
  if (searches && roots === 0 && !piped) {
    const deny = denyWritten(g, local, '.', { write: false, search: true, named: true })

    if (deny !== undefined) return { deny }
  }

  // A bare `cd` goes home.
  if (target === undefined) return { cwd: verb === 'cd' && words.length === at + 1 ? (g.homes[0] ?? cwd) : cwd }

  return { cwd: moved(g, cwd, target) }
}

// `globs`: the text is run by a shell for sure (the command itself, a script fed to a shell), so a name pattern the
// guard cannot expand is refused. A string that is only maybe a command line (`python -c "print(open(x))"`) is full of
// brackets that are no pattern.
function denyScript(g: Guard, base: string, text: string, depth: number, quoted: boolean, globs: boolean): string | undefined {
  let pattern = false

  for (const items of readings(text, g.shell)) {
    if (items.some(item => !('op' in item) && item.glob === true)) pattern = true

    const scopes: string[] = []
    let cwd = base
    let words: Word[] = []
    let lead = quoted
    let piped = false
    // The command before this one was `kill … $` and a `(` followed: this one is what it looks the pids up with.
    let lookup = false

    for (const item of [...items, { op: ';' }]) {
      if (!('op' in item)) {
        words.push(item)
        continue
      }

      if (words.length > 0) {
        const verb = commandName(words[verbAt(words)]?.text ?? '')

        // `kill $(pgrep node)` is pkill in two words (see `endsByName`).
        if (lookup && g.ctx.role === 'member' && (verb === 'pgrep' || verb === 'pidof')) return KILL_DENY

        const result = judge(g, cwd, words, depth, lead, piped, globs)

        if ('deny' in result) return result.deny

        lookup = item.op === '(' && verb === 'kill' && (words.at(-1)?.text ?? '').endsWith('$')
        cwd = result.cwd
        words = []
        lead = false
      }

      piped = item.op === '|'

      // A subshell's `cd` ends with it.
      if (item.op === '(') scopes.push(cwd)
      if (item.op === ')') cwd = scopes.pop() ?? cwd
    }
  }

  // A name pattern the guard cannot expand could name anything: a member spells its paths out. Asked last, after
  // every reading, so a command that is refused for a plainer reason says that one.
  return pattern && globs && g.ctx.role === 'member' ? GLOB_DENY : undefined
}

/**
 * Deny reason for a Bash or PowerShell command: a path rule (every path token is treated as a search), or `git push`,
 * `gh pr create`, `gh pr merge` (members only). The command is read both as a POSIX shell and as PowerShell would cut
 * it; `guardTool` knows the tool and reads it one way. For the manager a path token is a search only where the
 * command walks down (see the top of the file), and any path token on one of the office's own files is refused.
 */
export function guardCommand(ctx: GuardCtx, command: string): string | undefined {
  return denyScript(guardOf(ctx), ctx.cwd, command, 0, false, true)
}

/** Whether a command line, as `shell` cuts it, may change files: see `changesFiles`. */
function scriptChanges(text: string, shell: 'sh' | 'ps', depth: number): boolean {
  let words: Word[] = []

  for (const item of [...lex(text, shell === 'ps'), { op: ';' }]) {
    if (!('op' in item)) {
      words.push(item)
      continue
    }

    const plain = words.filter(w => w.heredoc !== true)

    words = []

    if (plain.length === 0) continue

    const at = verbAt(plain)
    const verb = commandName(plain[at]?.text ?? '')
    const flags = plain.slice(at + 1).flatMap(w => (!w.redirect && w.text.startsWith('-') ? [w.text] : []))

    if (!READS.has(verb) || flags.some(f => WRITING_FLAG[verb]?.test(f) === true)) return true
    // A reader whose output is written to a file made that file. A stream sent nowhere or into another stream is none.
    if (plain.some(w => w.redirect && w.out && w.text !== '/dev/null' && !/^&\d*-?$/.test(w.text))) return true
    // What a shell runs inside a word is a command of its own.
    if (plain.some(w => substitutions(w.text, shell).some(inner => depth >= MAX_DEPTH || scriptChanges(inner, shell, depth + 1)))) return true
  }

  return false
}

/**
 * Whether a tool call may have changed files: what the line of a turn in a member's own window calls `changed`
 * (design E21). `Edit`, `Write` and `NotebookEdit` do; a shell command does unless every verb of it is one this guard
 * lists as reading (`READS`). Told from the call alone and on the safe side: a command that cannot be read counts as
 * a change. Never throws.
 */
export function changesFiles(tool: string, input: Record<string, unknown>): boolean {
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') return true
  if ((tool !== 'Bash' && tool !== 'PowerShell') || typeof input.command !== 'string') return false

  try {
    return scriptChanges(input.command, tool === 'Bash' ? 'sh' : 'ps', 0)
  } catch {
    return true
  }
}

// ---------------------------------------------------------------------------------------------------------------
// One tool call
// ---------------------------------------------------------------------------------------------------------------

/** The seat behind a session name `<product>-<seat>`; the session name when no seat fits. */
function seatOf(ctx: GuardCtx, session: string): string {
  const lower = session.toLowerCase()
  const fits = [MANAGER, ...ctx.roots.map(r => r.name)].filter(seat => lower.endsWith('-' + seat.toLowerCase()))

  return fits.reduce<string | undefined>((best, seat) => (best === undefined || seat.length > best.length ? seat : best), undefined) ?? session
}

// SendMessage delivers to a session name in any letter case, to `name [ref]`, and to a prefix of a name.
function denySend(ctx: GuardCtx, to: unknown): string | undefined {
  if (typeof to !== 'string') return undefined

  const name = to
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim()
    .toLowerCase()

  if (name === '') return undefined

  const names = ctx.sessionNames.filter(session => session !== '')
  const hit = names.find(session => session.toLowerCase() === name) ?? names.find(session => session.toLowerCase().startsWith(name))

  return hit === undefined ? undefined : `Use the crew send tool to reach ${seatOf(ctx, hit)}.`
}

/** The spellings of a tool's path that are judged: as written and, when the caller resolved it, with links resolved. */
function formsOf(ctx: GuardCtx, path: string, real: Record<string, string> | undefined): string[] {
  const at = cmp(path, ctx.home)
  const resolved = Object.entries(real ?? {}).find(([from]) => from === path || cmp(from, ctx.home) === at)?.[1]

  return resolved === undefined || resolved === '' || resolved === path ? [path] : [path, resolved]
}

/** Every reading of a path lies in the office. */
function inOffice(g: Guard, path: string): boolean {
  const office = cmp(g.ctx.office)
  const all = meanings(g, g.ctx.cwd, path)

  return g.ctx.office !== '' && all.length > 0 && all.every(abs => above(office, cmp(abs)))
}

/**
 * PROTOCOL 6: what a turn started by team mail may write, relative to the office: the work folders (plans, contracts)
 * and the architecture document. Not a desk, not a CLAUDE.md: text that mail can get written there would be read by
 * other sessions as instructions or run as their settings.
 */
const MAIL_WRITES = ['work', 'ARCHITECTURE.md']

function mailWritable(g: Guard, path: string): boolean {
  const all = meanings(g, g.ctx.cwd, path)

  return g.ctx.office !== '' && all.length > 0 && all.every(abs => MAIL_WRITES.some(rel => above(cmp(join(g.ctx.office, rel)), cmp(abs))))
}

/**
 * One entry point for the `tool.call` hook. `real` maps a path (as `toolPaths` gives it) to its link-resolved form when
 * the caller resolved it (file tools): both forms are then judged. Member: every tool, a `command` argument by the
 * command rules and every path argument by the path rule. Manager: member roots unless readRepos, no write to the
 * office's own files in any turn, and in a mail turn only the crew tools (`mcp__crew__*`) and Read/Glob/Grep/Edit/Write
 * inside the office pass. `SendMessage` whose `to` is a crew session name → deny.
 */
export function guardTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): string | undefined {
  const send = tool === 'SendMessage' ? denySend(ctx, input.to) : undefined

  if (send !== undefined) return send
  if (tool.startsWith(CREW_TOOLS)) return undefined

  // PROTOCOL 6: mail may not borrow the boss's authority; a turn it started has the crew tools and the office.
  const mail = ctx.role === 'manager' && ctx.mailTurn

  if (mail && !MAIL_TOOLS.has(tool)) return MAIL_DENY

  const g = guardOf(ctx, tool === 'Bash' ? 'sh' : tool === 'PowerShell' ? 'ps' : undefined)
  const deny = typeof input.command === 'string' ? denyScript(g, ctx.cwd, input.command, 0, false, true) : undefined

  if (deny !== undefined) return deny

  const paths = toolPaths(tool, input, ctx.cwd).map(p => ({ ...p, forms: formsOf(ctx, p.path, real) }))

  for (const p of paths) {
    // What an unknown tool does with a folder is not known. A member's is taken as a search; the manager's only
    // where it is one for sure.
    const mode = { write: p.write, search: p.search && (ctx.role === 'member' || tool === 'Glob' || tool === 'Grep') }

    for (const form of p.forms) {
      const refused = denyWritten(g, ctx.cwd, form, mode)

      if (refused !== undefined) return refused
    }
  }

  return mail && !paths.every(p => p.forms.every(form => inOffice(g, form) && (!p.write || mailWritable(g, form)))) ? MAIL_DENY : undefined
}
