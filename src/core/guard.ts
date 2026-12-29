// What a seat may touch (PROTOCOL 9). Pure: a tool call in, a deny reason or undefined out. Undefined means "no
// objection from Crew", never "allowed": the hooks that call this only ever tighten. The one exception has a function of
// its own, `granted`: a call that is exactly what the boss gave this member (PROTOCOL 19).
//
// What a member may do on the remote side, and which skills, MCP servers and tools are its own, comes with the context
// (`GuardCtx.rights`). Which command needs which permission is src/core/remote.ts; here every command that is found in a
// line, however deep it stands, is held against what the member has. No permission opens anything else in this file.
//
// File tools are checked exactly, because their path arguments are data; when the caller hands in the link-resolved
// form of a path, both spellings are judged. Every other tool is checked by what it is given: a `command` argument by
// the command rules, every string argument that has the shape of a path by the path rule.
//
// A shell command is checked best effort: it is cut into commands and words the way its shell would (POSIX for the Bash
// tool, src/core/lines.ts; PowerShell for the PowerShell tool, src/core/windows.ts), every word that can be a path is
// resolved against the folder the command is in at that point (`cd`, `pushd`, `Set-Location`, `git -C`, a subshell),
// and a quoted string or heredoc that holds a command line of its own (`bash -c "…"`, `eval "…"`, `python -c "…"`,
// `cmd /c "…"`, `bash <<EOF`, `cat <<EOF | sh`, `echo "…" | sh`, `bash <(…)`, the `system("…")` of an awk program) is
// read the same way, three levels deep. A command that goes on behind a `$(…)` is judged as a whole: `git -C $(pwd) push`. For a member every such word
// is a search: a folder above a colleague's root, the office or the crew tool is refused like the place itself.
//
// A command also carries text: a commit message, a search pattern, a file's content in a heredoc or in a here-string of
// PowerShell's, a script for Python. Three kinds, judged apart:
// - what the shell itself runs in it (`$(…)` and backticks between double quotes or in a heredoc whose mark is not
//   quoted) is a command like any other, wherever it stands;
// - what no shell and no interpreter gets is text (`proseOf`, a heredoc that feeds neither): it is not read at all;
// - a script for an interpreter, and any other string with more than one word in it, is only maybe a command line. It is
//   judged for the places and the commands it names. What only looks like a path there (`loose`), a place in the office
//   that no office has (`officeHolds`) and a write beside the member's own copy pass, and the refusal of an
//   interpreter's script says what to do when the words only stand in text (`TEXT_HINT`).
//
// What a line puts into its own variables is read where a command or its verb stands (src/core/held.ts): `G=git; $G push`.
// It counts alone only where it surely ran before the command, in the same shell; else the command is judged without it too.
//
// What the command check cannot catch:
// - other variables and computed text: `$DIR/x` where DIR is a colleague's root, `cat ../pay${X}ments/y`, `cd "$X" && cat y`.
//   Only the home spellings (`~`, `$HOME`, `${HOME}`, `$env:USERPROFILE`, `%USERPROFILE%`) are resolved, and only when
//   the home folder is known or can be read off the crew's own paths; any other variable or substitution at the
//   start of a path is taken to hold the folder the line is in (`$PWD/../payments`, `"$(pwd)/.."`), which is a guess;
// - scripts that build or hold paths: a script file, a text that reaches a shell by another way than the ones named
//   above (`(bash) <<E`, `{ bash; } <<E`, the `e` of GNU sed), a text more than three deep, a quote in a `${…}` or a
//   figure of more than 300 characters, names that reach `xargs` or `find -exec` at run time, aliases and shell functions
//   (`alias gp='git push'`, `sal g git`), encoded or printf-built text, a text put together of pieces (`'git pu' + 'sh'`,
//   `bash -c $x'git push'`);
// - a heredoc in a `$(…)` whose mark no line repeats: bash ends it with the brackets, and here it may reach further; and
//   `$'…'` in `dash`, which does not know it;
// - PowerShell before version 7 where it cuts a line in another way than 7.7.1, which was watched. Nothing is known but
//   `` `e ``, which is a letter there;
// - in a script for an interpreter: a folder above it by its dots alone (`os.listdir('../..')`), a whole root (`'/'`),
//   a pattern that starts at the root (`glob('/*/x')`);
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
// - prose is not read: what `echo` and `printf` print, a grep/sed pattern (`git grep` too), an awk program but for the
//   strings it can hand to a shell, a commit message, and a heredoc or here-string unless it feeds a shell or an
//   interpreter. So a file that such a text names is not seen: the `r` and `w` of a sed script, the `import` of jq;
// - other ways to end processes by name than `pkill`, `killall`, `taskkill /IM`, `Stop-Process -Name` and
//   `kill $(pgrep …)`: `pgrep node | xargs kill`, `Get-Process node | Stop-Process`, a script. Ending one by its port
//   (`lsof -ti tcp:4003 | xargs kill`) passes, though the port may be a colleague's;
// - other ways to the remote side than the ones read (src/core/remote.ts: git, gh, az, the package tools), and other ways
//   to take the push block off than naming one of its variables or a url/credential key of git: an alias of the shell, a
//   script that builds the words, another tool that pushes, a login a program finds by itself, `env -i`. The block is a
//   seat belt (PROTOCOL 8): the wall is the credentials a member's run can reach. With one permission of the remote side
//   on, those are within reach, and this guard alone keeps the others apart;
// - what a file sends that a command names, where the command does not say of what kind it is: the need is read from the
//   resource, not from the file (`--in-file` of `az devops invoke`, `--input` of `gh api`);
// - the text of a heredoc in `"$(cat <<'E' … E)"` that the bash of macOS (3.2) ends at a `)` of its own, running what
//   stands behind: every newer shell takes it as the text it is, and so does this file. `granted` says yes to none of
//   those (src/core/shapes.ts);
// - other ways to write git's settings than a `git config` command and a `git remote` command (`writesSettings`): an
//   editor or a script on the repository's `config` file, a key that a variable or another command holds, `git branch
//   --set-upstream-to` (which points a base at another branch and starts no program), an alias made for one command
//   (`git -c alias.x=config x …`), a tool that sets some for its own work (`git lfs install`), and a member at a desk of its own
//   that goes into a repository of the boss's that is no part of this crew. That rule is a seat belt too: a
//   program that such a setting names for the files (`filter.<name>.clean`) is started by any `git status`, the
//   office's own among them, and nobody can switch the filters off without breaking the repositories that need them
//   (Git LFS). What the office does close is the program that watches a folder for git: every command of its own that
//   looks through a working tree says `core.fsmonitor=false` (src/io/git.ts).
// - other ways to change what the office's fetch runs by: the same ones. What holds behind the rule there is the
//   office's fetch itself (src/core/fetch.ts): a word of its command switches off the repository's hooks,
//   `core.fsmonitor`, `core.alternateRefsCommand`, the `ext` transport, a remote's `uploadpack` and the saving of
//   cookies, and no fetch is made where a helper program reaches the remote (by its address, by its `vcs` setting, or
//   by a proxy program of the repository's own config for a `git://` address, which no word switches off), where the
//   repository's own config names a credential helper, and where the repository's own config names an ssh command
//   that is not a plain one (an ssh command of the boss's own config is his, like the one of his environment, and is
//   kept as it is). It does not close a
//   setting that sends the fetch somewhere else or through something else (`url.<base>.insteadOf`, `http.proxy`,
//   `remote.<name>.proxy`, `http.sslVerify`, `http.sslCAInfo`, `fetch.bundleURI`, and `HostName` or `Port` in a
//   plain ssh command): that starts no program, but it can make the number wrong or show a password to another
//   machine. Nor does it close a setting that is written between the fetch's questions and the fetch. The boss's
//   own files outside the repository (his global git config with its ssh command among them) are his and are
//   trusted, and whoever can write files as the boss needs no fetch for any of this.

import { NO_VARS, fillings, heldIn, lookedUp } from './held'
import { cutSh } from './lines'
import { basename, isAbs, join, key, norm, resolve } from './paths'
import { REMOTE_IDS, TOOL_IDS, mayUseServer, mayUseSkill, permissionOf, reachesRemote, serverInTool, serverOfTool, startRights } from './permissions'
import type { Asks } from './held'
import type { Item, Word } from './lines'
import type { Need, PermissionId, RemoteHost, Rights } from './permissions'
import { GH_VALUED, GIT_VALUED, REMOTE_PROGRAMS, commandName, needsOf, toolNeeds } from './remote'
import { knownLine } from './shapes'
import { clean, oneLine, parseJson } from './text'
import { MANAGER, PLUGIN } from './types'
import { cutCmd, cutPs } from './windows'

export type GuardCtx = {
  role: 'member' | 'manager'
  seat: string
  cwd: string
  office: string
  /** The user's home folder (`Sys.home`). Without it home is read off the office, cwd, plugin folder and roots when they have a home's shape; a `~` path is ignored when that fails too. */
  home?: string
  /** Where Claude Code keeps what is the boss's own, in every spelling (`claudePlaces`, src/io/real.ts): closed as `<home>/.claude` is, which stays closed without it. */
  claude?: readonly string[]
  pluginRoot: string
  /**
   * The folder of somebody's own that Crew is delivered from, when it is known: what is written there comes in as a new
   * version of Crew. `pluginRoot` names another one in a session that runs from the office's live folder.
   */
  delivered?: string
  /** The member that changes Crew itself: its clone of Crew's code. In it the three commands that check a version pass, though they start Claude. */
  clone?: string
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
   * A submanager only (`leadPlaces` in src/core/config.ts): what it may read beside its own folder, the folders of its
   * members and of whoever works for it and the work items it has a part in, and the few places in there it may change.
   * Full paths. The rest of the office and of the team is closed to it as to any member.
   */
  lead?: { reads: readonly string[]; writes: readonly string[] }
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
  /** Member only: what it may do and what is assigned to it (PROTOCOL 19). Absent: nothing beyond the start of a member with a repository. */
  rights?: Rights
  /** Member only: what the names of its own branches start with (`crew/orders/`). Absent: `crew/<seat>/`. */
  own?: string
  /** Member only: the kind whose start it has: what it had from the start is Claude Code's own check to judge, as before (`granted`). Absent: `service`. */
  start?: 'service' | 'custom'
  /** Member only: the assigned servers that are GitHub's or Azure DevOps' own, by the name in their tools: only there are tools told apart by what they publish. */
  hosts?: Readonly<Record<string, RemoteHost>>
  /**
   * Manager only: what else in the office only the boss may change, as full paths: the launchers and the rescue
   * script, and `CLAUDE.md`, `CLAUDE.local.md`, `.claude` and `.mcp.json` where a session started in the office would load them.
   */
  sealed?: string[]
}

// The deny texts are read and acted on by a model: exact, as in docs/MODULES.md.
const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
/** Beside its copy, in the member's own folder: many a model puts a helper script there. */
const BESIDE_DENY = "In your folder of the office you change repo/ and SERVICE.md, nothing else. A scratch file belongs in the system's temp folder."
const SETTINGS_DENY = "Ask the boss to change this repo's Claude settings."
const MAIL_DENY = 'This turn was started by team mail. In it only the crew tools work, and Read, Glob, Grep, Edit and Write inside the office (writes: work/ and ARCHITECTURE.md). Anything else only the boss can ask for: say so in your last line.'
const KILL_DENY = "That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on."
const SESSION_DENY = "Starting a session is the office's job."
/**
 * What the member that changes Crew reads when a check of its clone has something beside it. It was run with a real
 * model: the output of all tests is long, so it wanted the end of it (`… | tail`) or a file, and `SESSION_DENY` told it
 * nothing it could do.
 */
const CHECK_DENY = 'release runs these checks and names what fails. By hand each is a command of its own, nothing beside it: claude plugin validate --strict . or claude plugin test .'
const OWN_DENY = "That file is the office's own; the boss changes the team with /crew."
const SOURCE_DENY = "That folder is the owner's own copy."
const SOURCE_HINT = 'Work in your worktree.'
const STASH_DENY = 'Commit to your branch instead.'
const FETCH_DENY = "These git settings are the boss's: remotes, and what a fetch runs by."
const CONFIG_DENY = "Git's settings are the boss's: their own folder reads these too. For one command: git -c <key>=<value> <command>."
const GLOB_DENY = 'The crew guard cannot read ( ) inside a path. Spell the path out, or quote the text.'
const QUOTE_DENY = "The crew guard cannot tell where a ${…} or a ((…)) with a ' in it ends. Put that text into a variable first."

/**
 * PROTOCOL 9: what the manager's model may read and never change, in any turn: the roster and settings, the office's
 * state and every outbox, and the members' cards. Otherwise a model could give itself `readRepos`, raise a budget or
 * write mail in another seat's name. Relative to the office folder.
 */
const OWN_FILES = ['crew.json', 'crew.bak.json', 'harness.json', '.crew', 'cards']
/**
 * A bare word that names one of them (`jq . crew.json` typed in the office folder), one of the two scripts the boss
 * starts there (the launcher, `crew-back`), or the instructions a session started there would load (`sed -i …
 * CLAUDE.md`).
 */
const OWN_WORD = /^(?:crew(?:\.bak)?\.json|harness\.json|cards|(?:open-[^\\/]*|crew-back)\.(?:cmd|command|sh)|CLAUDE(?:\.local)?\.md)$/i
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

/** `a/{b,c}/d` → `a/b/d`, `a/c/d`. A group without a comma is ordinary text. At most 64 results, and the first six groups. */
function braces(text: string, groups = 6): string[] {
  if (groups === 0) return [text]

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
        out.push(...braces(text.slice(0, open) + text.slice((cuts[k] ?? 0) + 1, cuts[k + 1]) + text.slice(i + 1), groups - 1))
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
 * seat may read there and change nothing (the manager in `<home>/.crew`, and with `readRepos` in a member's folder; a
 * submanager in what `GuardCtx.lead` names).
 */
type Zone = { kind: 'root' | 'office' | 'tool' | 'own' | 'source'; owner: string; root: string; at: string; segs: string[]; reads?: boolean }
/** `shell`: whose rules a command line is cut by; both readings when the tool is not known. */
type Guard = {
  ctx: GuardCtx
  zones: Zone[]
  homes: string[]
  shell?: Shell
  /** What this text prints goes to a shell (`bash -c "$(cat <<'E' … E)"`, `bash <(cat <<'E' … E)`): a heredoc in it is a script, whatever command it feeds. */
  handed?: boolean
  /** The command that is judged goes on behind a `$(…)`, and is judged as a whole where it ends. */
  cut?: boolean
  /** A submanager's line that does more than read (`onlyReads`): what it names may be changed by it. Asked once, of the whole line. */
  feeds?: boolean
  /** Where a refusal says what of the catalog would have opened it: the last one is the one that is answered with. */
  mark?: { need?: Need; what?: string }
}
/**
 * `named`: a command names the path, and what a command does with a file is a guess. `maybe`: it stands in a text that a
 * shell may never see (a script for Python), where a word with a slash in it is as often no path of this machine.
 * `vague`: no shell expands it, so a `.*` in it is part of a regular expression: `go test -run 'TestOrders/.*'`.
 */
type Mode = { write: boolean; search: boolean; named?: boolean; maybe?: boolean; vague?: boolean }

/** `/Users/x`, `/home/x`, `/root`, `C:\Users\x`: the start of a path that lies in somebody's home. */
const HOME_SHAPE = /^(?:\/(?:Users|home)\/[^/]+|\/root(?=\/|$)|[A-Za-z]:[\\/]Users[\\/][^\\/]+)/

function homesOf(ctx: GuardCtx): string[] {
  if (ctx.home !== undefined && ctx.home !== '') return [ctx.home]

  const homes: string[] = []

  for (const p of [ctx.office, ctx.cwd, ctx.pluginRoot, ctx.delivered ?? '', ctx.ownRoot ?? '', ...ctx.roots.map(r => r.root)]) {
    const found = HOME_SHAPE.exec(p)?.[0]

    if (found !== undefined && !homes.some(home => cmp(home) === cmp(found))) homes.push(found)
  }

  return homes
}

/**
 * What Claude Code keeps in its folder and reads from there. Closed by its name where that folder holds the office too
 * (`CLAUDE_CONFIG_DIR` set to the home folder): there it is no folder of Claude's alone, and `projects` may be a person's.
 */
export const CLAUDE_KEEPS: readonly string[] = ['.claude.json', '.credentials.json', 'settings.json', 'settings.local.json', 'CLAUDE.md', 'skills', 'plugins', 'agents', 'commands', 'hooks', 'rules', 'output-styles']

/** The places of Claude Code's own that no member may touch, and none can be hired in. */
export function claudeClosed(places: readonly string[], office: string): string[] {
  return places.flatMap(place => (above(cmp(place), cmp(office)) ? CLAUDE_KEEPS.map(name => join(place, name)) : [place]))
}

// A member's zones are every other member's root, the office, the plugin folder, `<home>/.claude` and
// `<home>/.claude.json` (settings and plugins live there; only the boss's own Markdown files directly in
// `<home>/.claude` may be read), the folder `CLAUDE_CONFIG_DIR` names in its place, where a link of these leads,
// `<home>/.crew` (Crew's registry: which session holds which seat), and its own root.
// The manager's are the service roots (unless it may read repos), `<home>/.crew` and the folder Crew is delivered from,
// which it may read, and the office as its own; a custom member's desk is part of the office and the manager's to read. The deepest zone around a path
// decides, so a desk inside the office belongs to its member and not to the office.
//
// A service's folder inside the office (`<office>/members/<name>`, with its copy of the boss's repo in it) is its
// owner's in every turn of the manager; `readRepos` only lets the manager read it, and only in a turn the boss
// started. The boss's own repos (`sources`) are a zone of their own for every seat.
//
// A submanager's zones are those of a member at a desk. What it may read beside that (`lead`) are zones it reads and
// does not change, each deeper than the office's, and in a work item one folder below that is its own.
function guardOf(ctx: GuardCtx, shell?: 'sh' | 'ps'): Guard {
  const zone = (kind: Zone['kind'], owner: string, root: string): Zone => ({ kind, owner, root: norm(root), at: cmp(root), segs: segsOf(root) })
  const homes = homesOf(ctx)
  const delivered = ctx.delivered ?? ''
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

    // Read, never changed: a search of the boss's home folder has to pass over it.
    for (const home of homes) zones.push({ ...zone('tool', 'the crew tool', join(home, '.crew')), reads: true })

    if (delivered !== '') zones.push({ ...zone('tool', 'the crew tool', delivered), reads: true })
  } else {
    const named = ctx.ownRoot ?? ctx.roots.find(r => r.name === ctx.seat)?.root
    const own = named === '' ? undefined : named
    const reads = (ctx.lead?.reads ?? []).filter(place => place !== '')

    for (const r of ctx.roots) {
      if (r.root === '' || r.name === ctx.seat || (own !== undefined && cmp(r.root) === cmp(own))) continue

      zones.push(reads.some(place => cmp(place) === cmp(r.root)) ? { ...zone('root', r.name, r.root), reads: true } : zone('root', r.name, r.root))
    }

    if (ctx.office !== '') zones.push(zone('office', 'the office', ctx.office))

    for (const place of reads) if (!zones.some(z => z.at === cmp(place))) zones.push({ ...zone('office', 'the office', place), reads: true })
    for (const place of ctx.lead?.writes ?? []) if (place !== '') zones.push(zone('own', ctx.seat, place))

    for (const root of [ctx.pluginRoot, delivered]) if (root !== '') zones.push(zone('tool', 'the crew tool', root))

    for (const home of homes) zones.push(zone('tool', 'the crew tool', join(home, '.claude')), zone('tool', 'the crew tool', join(home, '.claude.json')), zone('tool', 'the crew tool', join(home, '.crew')))
    for (const place of claudeClosed(ctx.claude ?? [], ctx.office)) zones.push(zone('tool', 'the crew tool', place))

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

  const led = g.ctx.lead === undefined ? undefined : leadText(g.ctx, g.ctx.lead, zone, shown)

  if (led !== undefined) return led
  if (zone.kind !== 'root') return OFFICE_DENY

  return g.ctx.role === 'manager'
    ? `${zone.owner} owns ${shown}. Ask or order ${zone.owner} instead.`
    : `${shown} belongs to ${zone.owner}. Ask ${zone.owner} with the crew send tool (kind=ask).`
}

/** How many of its places a submanager is told of in one refusal. */
const PLACES = 8

/** A place as a submanager reads of it: below the office without the office's own path. */
function inOfficeName(ctx: GuardCtx, place: string): string {
  return ctx.office !== '' && above(cmp(ctx.office), cmp(place)) ? norm(place).split(/[\\/]/).slice(segsOf(ctx.office).length).join('/') : place
}

/** What a submanager may read, for a refusal: a search from above meets places that are closed to it, so each is searched by itself. */
function placesText(ctx: GuardCtx, lead: NonNullable<GuardCtx['lead']>): string {
  const names = lead.reads.map(place => inOfficeName(ctx, place))

  return `Beside your own folder you read these, each by itself: ${names.slice(0, PLACES).join(', ')}${names.length > PLACES ? ` +${names.length - PLACES} more` : ''}.`
}

/** The same for a submanager, where there is something it can do instead: order the member, write into its own folder of the work item, ask the manager for a part. Undefined where the words for every member say it. */
function leadText(ctx: GuardCtx, lead: NonNullable<GuardCtx['lead']>, zone: Zone, shown: string): string | undefined {
  if (zone.kind === 'root') return zone.reads === true ? `You read ${zone.owner}'s folder and change nothing in it. Order ${zone.owner} with the crew send tool (kind=order).` : undefined
  if (zone.kind !== 'office') return undefined

  if (zone.reads === true) {
    const own = lead.writes.find(place => above(zone.at, cmp(place)))

    return own === undefined ? `${inOfficeName(ctx, zone.root)} is kept by the office. You write in your own folder, members/${ctx.seat}.` : `In ${inOfficeName(ctx, zone.root)} you write ${inOfficeName(ctx, own)}/ and nothing else.`
  }

  const [first, second] = inOfficeName(ctx, norm(shown)).split('/')

  if (first?.toLowerCase() === 'work' && second !== undefined && /^[A-Za-z0-9][\w-]*$/.test(second)) return `You have no part in ${second}. Ask the manager with the crew send tool (kind=escalate).`

  // The folders themselves, and what no member of the team has: here a search from above ends.
  return cmp(shown) === cmp(ctx.office) || /^(?:work|members|desks)$/i.test(first ?? '') ? placesText(ctx, lead) : undefined
}

/** The reason for a search or command at a folder above a zone. The manager is told whose repo lies below. */
function reachText(g: Guard, zone: Zone, shown: string): string {
  if (g.ctx.lead !== undefined && zone.kind !== 'source') return `${shown} reaches into ${zone.owner}'s. ${placesText(g.ctx, g.ctx.lead)}`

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

/** How many levels of a climb are tried one by one from this folder: above its root there is nothing more. */
function levelsOf(climb: string, from: string): number {
  return Math.min(climb.split('..').length - 2, segsOf(from).length + 1)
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

        for (let ups = levelsOf(climb, from); ups >= 1; ups--) out.push(windowsName(resolve(from, '../'.repeat(ups) + relative.slice(climb.length))))
      }
    } else if (drive !== undefined && /^[\\/](?![\\/])/.test(p)) {
      const mount = /^\/(?:mnt\/)?([A-Za-z])(?:\/(.*))?$/.exec(p)

      out.push(...(mount === null ? [drive + p] : [drive + p, `${mount[1] ?? ''}:/${mount[2] ?? ''}`]).map(abs => windowsName(norm(abs))))
    } else {
      const climb = /^(?:\.\.[\\/]+)+/.exec(p)?.[0] ?? ''

      out.push(windowsName(resolve(base, p)))

      for (let ups = levelsOf(climb, base); ups >= 1; ups--) out.push(windowsName(resolve(base, '../'.repeat(ups) + p.slice(climb.length))))
    }
  }

  return out.filter((abs, i) => out.indexOf(abs) === i)
}

/** What lies in `.claude`: behind a `.*` one of these names, or a pattern that says a part of it, tells which folder is meant. */
const SETTINGS_HOLD = ['settings.json', 'settings.local.json', 'hooks', 'skills', 'agents', 'commands', 'rules', 'output-styles']

/**
 * PROTOCOL 9: a member does not change Claude's settings for its repo. A wildcard name that starts with a dot and fits
 * `.claude` counts (a shell's `*` skips dot names). In a text that no shell expands (`vague`) a bare `.*` does only in
 * front of a name that lies in `.claude`, with `**` between them or not: it is in every other regular expression.
 */
function inSettings(zone: Zone, abs: string, vague: boolean): boolean {
  return segsOf(abs)
    .slice(zone.segs.length)
    .some((seg, i, all) => {
      if (seg === '.claude') return true
      if (!seg.startsWith('.') || !/[*?[]/.test(seg) || !segMatch(seg, '.claude')) return false

      const inside = all.slice(i + 1, i + 9).find(one => one !== '**') ?? ''

      return !vague || !/^[.*?+]+$/.test(seg) || (/\p{L}/u.test(inside) && SETTINGS_HOLD.some(name => segMatch(inside, name)))
    })
}

/** The path is one of the office's own files or lies under one; a wildcard path counts when it can expand into one. */
function officeOwn(g: Guard, abs: string, fixed: string, wild: boolean): boolean {
  if (g.ctx.office === '') return false

  const at = cmp(fixed)
  const segs = segsOf(abs)

  // Where a crew that is being deleted lies, with the note by which the deletion goes on (PROTOCOL 20).
  if (above(cmp(g.ctx.office), at) && /^\.crew-gone-/.test(segsOf(fixed)[segsOf(g.ctx.office).length] ?? '')) return true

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

/** What lies directly in an office folder (PROTOCOL 2), in compared form. */
const OFFICE_HOLDS = /^(?:crew(?:\.bak)?\.json|harness\.json|architecture\.md|claude(?:\.local)?\.md|\.mcp\.json|\.claude|\.crew(?:-gone-\d+)?|cards|work|manager|open-.*|crew-back\..*)$/

/**
 * A path in the office zone that names something an office has. `../src/core/text`, an import in a script that a member
 * runs from its desk, comes out at `<office>/members/src/core/text`: a member's folder has a zone of its own, so what is
 * left below `members` is nobody's.
 */
function officeHolds(zone: Zone, fixed: string): boolean {
  const [first, second] = segsOf(fixed).slice(zone.segs.length)

  return first === undefined || (first === 'members' || first === 'desks' ? second === undefined : OFFICE_HOLDS.test(first))
}

/** A member that works in a copy changes its worktree and its service document, and nothing else of its folder in the office. */
function unwritable(g: Guard, fixed: string): boolean {
  const at = cmp(fixed)

  return g.ctx.writes !== undefined && !g.ctx.writes.some(place => place !== '' && above(cmp(place), at))
}

/**
 * A Markdown file directly in Claude's own folder (`CLAUDE.md`, a manual it tells every session to read): the boss's own
 * instructions, which a member is started with anyway. It may read them; everything else there stays closed (settings,
 * plugins and their stores, other sessions' transcripts).
 */
function userManual(g: Guard, abs: string): boolean {
  const segs = segsOf(abs)

  return [...g.homes.map(home => join(home, '.claude')), ...(g.ctx.claude ?? [])].some(at => {
    const folder = segsOf(at)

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
    // `cat ../../work/W-3/PLAN.md` from a submanager's folder is read as climbing one level less too (`meanings`), and
    // comes out at `members/work/…`, where nobody is.
    const guessed = mode.maybe === true || (g.ctx.lead !== undefined && mode.named === true && !mode.write)

    if (zone.kind === 'office' && guessed && !officeHolds(zone, fixed)) return undefined
    // What a submanager may read may hold a place that is closed to it: its search goes on to what lies below.
    const goesOn = g.ctx.lead !== undefined && mode.search && mode.named !== true

    if (zone.kind !== 'own' && !(zone.reads === true && !mode.write && goesOn)) return zone.reads === true && !mode.write ? undefined : insideText(g, zone, abs)

    if (g.ctx.role === 'member' && zone.kind === 'own') {
      const deny = !mode.write ? undefined : inSettings(zone, abs, mode.vague === true) ? SETTINGS_DENY : mode.maybe !== true && unwritable(g, fixed) ? BESIDE_DENY : undefined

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

/** Nothing in it says a name or a place: `.*?`, `/.`, `/[^,;]+`, `**`. A class of one character is that character: `.[c]laude`. */
function nameless(piece: string): boolean {
  return !/[\p{L}\p{N}_~]/u.test(piece.replace(/\[[^\]]{2,}(?:\]|$)/g, ''))
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a command line
// ---------------------------------------------------------------------------------------------------------------

/** Whose rules a text is cut by. */
type Shell = 'sh' | 'ps' | 'cmd'

/**
 * The command line as `shell` cuts it, or as each shell would where that is not known. `sure`: a shell runs it, it is no
 * text of another language. A carriage return ends a line in PowerShell. To a POSIX shell it is an ordinary character,
 * which then ends no heredoc at the line of its mark; whether something in front of the shell took it off is not known, so
 * such a line is read both ways.
 */
function readings(command: string, shell: Shell | undefined, sure: boolean): { items: Item[]; as: Shell }[] {
  const text = clean(command)
  const out: { items: Item[]; as: Shell }[] = []

  if (shell === 'cmd') out.push({ items: cutCmd(text), as: shell })
  if (shell === 'sh' || shell === undefined) out.push({ items: cutSh(text, sure), as: 'sh' })
  if ((shell === 'sh' || shell === undefined) && command.includes('\r')) out.push({ items: cutSh(command, sure), as: 'sh' })
  if (shell === 'ps' || shell === undefined) out.push({ items: cutPs(command.replace(/^\ufeff/, ''), sure), as: 'ps' })

  return out
}

/** The commands a shell runs inside a text: the bodies of `$(…)` and, for a POSIX shell, of backticks. */
function substitutions(text: string, shell?: Shell): string[] {
  const out: string[] = []

  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('$(', i)) {
      let depth = 1
      let j = i + 2

      for (; j < text.length && depth > 0; j++) depth += text.charAt(j) === '(' ? 1 : text.charAt(j) === ')' ? -1 : 0

      out.push(text.slice(i + 2, depth === 0 ? j - 1 : j))
      i = j - 1
    } else if (text.charAt(i) === '`' && (shell === undefined || shell === 'sh')) {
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

/** `X=1`, `x+=1` and `x[1]=2` of a POSIX shell. */
const ASSIGNMENT = /^[A-Za-z_]\w*(?:\[[^\]=]*\])?\+?=/
/** The same, and those of PowerShell: `$x=1`, `$env:X=1`, `[string]$x=1`. */
const SETS = /^(?:[A-Za-z_]\w*(?:\[[^\]=]*\])?\+?|(?:\[[\w.[\]]+\])?\$[^=\s]*)=/

/** The longest word whose brace groups are worked out: no path is longer. */
const MAX_WORD = 4000

// The parts of one word that can each be a path: the value of a flag (`--x=/a`, `-Path:..\a`, `-I/a`) or of an
// assignment (`OUT=/a`, `if=/a`), else the word; then each brace alternative, each entry of a list (`/a:/b`), and the
// file behind an `@` (`curl -d @file`).
function pieces(word: string): string[] {
  let value = word

  if (word.startsWith('-')) {
    const eq = word.indexOf('=')

    value = eq > 0 ? word.slice(eq + 1) : (/^-[A-Za-z]+:(.+)$/.exec(word)?.[1] ?? /^-[A-Za-z]([\\/.~].*|[A-Za-z]:[\\/].*)$/.exec(word)?.[1] ?? '')
  } else if (SETS.test(word)) {
    value = word.slice(word.indexOf('=') + 1)
  }

  return (value.length > MAX_WORD ? value.split(/[{},]/) : braces(value))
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

  // PowerShell cuts a path otherwise where one of these stands.
  for (const { items } of readings(command, /[`\\(]|''|""|@['"]/.test(command) ? undefined : 'sh', true)) {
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
const WRAPPERS = new Set([
  ...['sudo', 'doas', 'command', 'builtin', 'exec', 'time', 'nohup', 'env', 'nice', 'timeout', 'xargs', 'call', 'start', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!'],
  // zsh's own, and the one of bash and zsh that starts a command beside the line. Its `-` is taken off in `judge`.
  ...['noglob', 'nocorrect', 'repeat', 'coproc'],
])
const MOVES = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location'])
/** Commands whose words are text to print; `throw` hands one on. */
const PRINTS = new Set(['echo', 'printf', 'write-host', 'write-output', 'write-error', 'write-warning', 'write-verbose', 'throw'])
/**
 * How a command whose first plain word is a pattern or a script reads its flags, letter by letter: `alone` take no value;
 * that of `valued` is no pattern; that of `text`, and of the long flag `long`, is the pattern; with one of `none` the
 * patterns stand in a file, or there are none, and every plain word is a file; `copy` is the `-i` of `sed`. A value is
 * the rest of the word, else the next word. A letter in none of them is not known here, or not the same in every build.
 */
type Flags = { alone?: string; valued?: string; text?: string; none?: string; copy?: string; long?: string }
const GREP: Flags = { alone: '0123456789EFGHILPRSTUVZabchilnopqrsuvwxyz', valued: 'ABCDdm', text: 'e', none: 'f', long: '--regexp' }
const AWK: Flags = { valued: 'Fv', text: 'e', none: 'f', long: '--source' }
const PATTERN_FIRST = new Map<string, Flags>([
  ...['grep', 'egrep', 'fgrep'].map((name): [string, Flags] => [name, GREP]),
  ['rg', { alone: '.0FHILNPSUVabchilnopqsuvwxz', valued: 'ABCEMTdgjmrt', text: 'e', none: 'f', long: '--regexp' }],
  ['ag', { alone: '0DFHLQRSUVacfhilnorstuvwz', valued: 'GWmp', text: 'g' }],
  ['ack', { alone: '1HILQRSchilnoqrsvw', valued: 'ABTmt', none: 'f', long: '--match' }],
  ['fd', { alone: '01FHILVaghilpqsu', valued: 'CEScdejot' }],
  ['sed', { alone: 'Eabnrsuz', text: 'e', none: 'f', copy: 'i', long: '--expression' }],
  ...['awk', 'gawk', 'mawk', 'nawk'].map((name): [string, Flags] => [name, AWK]),
  ['jq', { alone: 'CMRSVabcehjnrs', valued: 'L', none: 'f' }],
])
/** The ones among them whose pattern is a program that can start commands (`awkRuns`). */
const AWKS = new Set(['awk', 'gawk', 'mawk', 'nawk'])
/** Long flags that bring none of these commands (but `awk`) a pattern or a file. The value of one (`--type ts`) is then taken for the pattern, and the pattern for a word like any other. */
const LONG_PLAIN = new Set([
  ...['--after-context', '--arg', '--argjson', '--args', '--before-context', '--binary-files', '--byte-offset', '--cached', '--case-sensitive', '--color', '--colour', '--column'],
  ...['--compact-output', '--context', '--count', '--count-matches', '--exclude', '--exclude-dir', '--exit-status', '--extended-regexp', '--extension', '--files-with-matches'],
  ...['--files-without-match', '--fixed-strings', '--follow', '--glob', '--heading', '--hidden', '--iglob', '--ignore-case', '--in-place', '--include', '--indent', '--invert-match'],
  ...['--join-output', '--json', '--jsonargs', '--line-buffered', '--line-number', '--line-regexp', '--max-columns', '--max-count', '--max-depth', '--multiline', '--multiline-dotall'],
  ...['--name-only', '--no-filename', '--no-heading', '--no-ignore', '--no-ignore-vcs', '--no-index', '--no-line-number', '--no-messages', '--null', '--null-data', '--null-input'],
  ...['--only-matching', '--pcre2', '--perl-regexp', '--quiet', '--raw-input', '--raw-output', '--recursive', '--regexp-extended', '--replace', '--silent', '--slurp', '--smart-case'],
  ...['--sort', '--sort-keys', '--stats', '--stream', '--tab', '--text', '--trim', '--type', '--type-not', '--unrestricted', '--untracked', '--vimgrep', '--with-filename', '--word-regexp'],
])
/** The ones among them whose value is any text, so that it can look like a flag: `--include -D`. */
const LONG_TEXT = new Set(['--arg', '--argjson', '--exclude', '--exclude-dir', '--extension', '--glob', '--iglob', '--include', '--replace'])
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
  ...['sed', 'awk', 'gawk', 'mawk', 'nawk'],
  ...['get-content', 'gc', 'get-childitem', 'gci', 'get-item', 'gi', 'test-path', 'resolve-path', 'select-string', 'sls', 'set-location', 'sl', 'push-location'],
])
/** What of git only shows files, for a member in its own copy: `git diff -- .claude`. */
const GIT_READS = new Set(['diff', 'log', 'show', 'status', 'blame', 'annotate', 'grep', 'ls-files', 'ls-tree', 'cat-file', 'rev-parse', 'shortlog', 'describe', 'check-ignore'])
/**
 * Flags that make a listed reader write, delete or run something on what it is given. Only readers whose such flags
 * are whole words are listed at all: one whose flag can hide in a group of short ones (`fd -Hx`, `tree -ao`, `less -o`)
 * is not a reader here.
 */
const WRITING_FLAG: Partial<Record<string, RegExp>> = {
  find: /^-(?:delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/,
  rg: /^--pre(?:=|$)/,
  // Every one but those that are known to read: `-i`, `-I`, `--in-place` and its short forms, and whatever comes.
  sed: /^-(?!(?:[nErsuz]+|[nErsuz]*e|-(?:quiet|silent|regexp-extended|expression|separate|unbuffered|null-data|posix)(?:=.*)?)$)/s,
  ...Object.fromEntries(['awk', 'gawk', 'mawk', 'nawk'].map(name => [name, /^-(?![Fv])/])),
}
/** What an awk program may write with, or start: `print > "x"`. A comparison looks the same, and counts too. */
const AWK_WRITES = />|\||@|system|getline/
/** Switches of git's reading commands that write a file or start a program. */
const GIT_WRITES = /^(?:--output(?:$|=)|--op|-[A-Za-z0-9]*O|--ext-|--textc|-c$|--config)/
/** Commands that read everything below the folders they are given (the current one when none is). */
const SEARCHES = new Set(['rg', 'ag', 'ack', 'find', 'fd', 'tree'])
/** The same, when told to go down: `grep -r`, `Get-ChildItem -Recurse`. */
const GREPS = new Set(['grep', 'egrep', 'fgrep'])
const LISTS = new Set(['get-childitem', 'gci'])
/** Shells: what they are fed is a command line for sure. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
/** PowerShell, and its word that runs a text. `cmd` is one more, but only as the command itself: folders are called so. */
const POWERSHELLS = new Set(['pwsh', 'powershell', 'iex', 'invoke-expression'])
/** Commands that run a string in the shell they are typed in, or in one like it; and the ones that run a file there, which `<(…)` stands for too. */
const EVALS = new Set(['eval', 'trap', 'watch'])
const SOURCES = new Set(['source', '.'])
/** Programs that run a text of a language of their own. */
const INTERPRETERS = new Set(['python', 'python3', 'node', 'deno', 'bun', 'ruby', 'perl', 'php'])
/** The one-letter flags of an interpreter: those with which its program stands in the line, those that take a value, and those that only take one glued to them. */
const PROGRAM_FLAGS: Readonly<Record<string, { own: string; valued: string; glued: string; alone: string }>> = {
  python: { own: 'cm', valued: 'WXQ', glued: '', alone: 'bBdEhiIOPqRsSuvVx' },
  node: { own: 'ep', valued: 'rC', glued: '', alone: 'ichv' },
  perl: { own: 'eE', valued: 'I', glued: 'MmixFCD', alone: 'acfnpsStTuUvVwWl' },
  ruby: { own: 'e', valued: 'rICE', glued: 'KWFTxi', alone: 'acdhlnpsSUvwy' },
  php: { own: 'rfBRFE', valued: 'cdz', glued: '', alone: 'aChHimnqsvw' },
}

/**
 * Whether an interpreter runs what a pipe hands it: `python3`, `node -`, `python3 -W ignore -`. It does not only where its
 * program surely stands in the line: behind a flag for it, or in a file. A word behind a flag that is not known here may be
 * that flag's value.
 */
function runsPiped(words: Word[], at: number, verb: string): boolean {
  if (!INTERPRETERS.has(verb)) return false

  const args = words.slice(at + 1).filter(w => !w.redirect && w.heredoc !== true).map(w => w.text)
  const flags = PROGRAM_FLAGS[verb.replace(/\d+$/, '')] ?? { own: '', valued: '', glued: '', alone: '' }
  let value = false

  if (args.some(text => text === '-' || /^\/(?:dev\/(?:stdin|fd\/0)|proc\/self\/fd\/0)$/.test(text))) return true
  // `python3 -i x.py` goes on with what the pipe hands it.
  if (/^(?:python|node)/.test(verb) && args.some(text => /^-[bBdEhIOPqRsSuvVx]*i/.test(text) || text === '--interactive')) return true

  for (const text of args) {
    if (!text.startsWith('-')) {
      if (!value) return false

      value = false
    } else if (text.startsWith('--')) {
      if (/^--(?:eval|print|test|run|file)(?:=|$)/.test(text)) return false

      value = !text.includes('=')
    } else {
      const end = [...text].findIndex((letter, i) => i > 0 && !/\d/.test(letter) && !flags.alone.includes(letter))
      const letter = end < 0 ? '' : text.charAt(end)

      if (letter !== '' && flags.own.includes(letter)) return false

      value = letter !== '' && !flags.glued.includes(letter) && end === text.length - 1
    }
  }

  return true
}
/** Shells and interpreters: a heredoc they are fed is a script. */
const RUNNERS = new Set([...SHELLS, ...POWERSHELLS, 'cmd', ...INTERPRETERS])
/** git and gh flags whose value is prose. */
const PROSE_FLAGS = new Set(['-m', '--message', '--body', '--title', '--notes', '--grep', '--author', '--format', '--pretty', '-S', '-G'])
/**
 * The git and gh commands to which these flags bring text, and which open no file that a plain word names. With any other
 * the word behind such a flag may be a file: `git diff --no-index -m x`, `git am -m x`, `gh gist create -d -m x`.
 */
const GIT_PROSE = new Set([
  ...['branch', 'cherry-pick', 'commit', 'commit-tree', 'for-each-ref', 'log', 'merge', 'notes', 'reflog', 'rev-list', 'revert', 'shortlog', 'show', 'stash', 'tag', 'whatchanged'],
])
const GH_PROSE = new Set(['issue', 'pr'])
const MAX_DEPTH = 3

/** The names of the words that were asked for last: a line is asked for each of its words many times over. */
const remembered = new Map<string, string>()

/** `commandName`, remembered. */
function nameOf(word: string): string {
  const known = remembered.get(word)

  if (known !== undefined) return known
  if (remembered.size > 500) remembered.clear()

  const name = commandName(word)

  remembered.set(word, name)

  return name
}

/** A word without what a variable or a substitution puts into it, which may be nothing: `git${x}` is `git`. One that is all variable stays. */
function withoutHeld(text: string): string {
  return /[$`]/.test(text) && !/^\$\w*$/.test(text) ? text.replace(/\$\([^()]*\)|\$\{[^{}]*\}|`[^`]*`|\$\w*/g, '') : text
}

/** The program a word names, where it is one. */
function programOf(w: Word | undefined): string {
  return nameOf(withoutHeld(w?.text ?? ''))
}

/**
 * Where the command itself stands: after assignments (`X=1 cmd`), redirections and wrappers with their flags (`sudo -u x cmd`).
 * `valued`: per wrapper, the flags that take the next word as their value; that word is then no command either.
 * `dashes` takes the words `-` that stand before the command, for `undashed`.
 */
function verbAt(words: Word[], valued?: Readonly<Record<string, ReadonlySet<string>>>, dashes?: Set<Word>): number {
  // Behind what PowerShell fills with the answer: `$x = git push`.
  let i = words.findLastIndex(w => w.sets !== undefined) + 1

  while (i < words.length) {
    const w = words[i]

    if (w === undefined) break

    if (w.redirect || ASSIGNMENT.test(w.text)) {
      i++
    } else if (dashes !== undefined && w.text === '-') {
      dashes.add(w)
      i++
    } else if (w.text.startsWith('$') && words[i + 1]?.text.toLowerCase() === 'in') {
      // `foreach ($x in npm publish)`.
      i += 2
    } else if (w.text === '[[' && !w.quoted && words.findIndex(one => one.text === ']]') > i) {
      // zsh: `if [[ … ]] git push`.
      const end = words.findIndex(one => one.text === ']]') + 1

      if (end === words.length) break

      i = end
    } else if (WRAPPERS.has(nameOf(w.text))) {
      const takes = valued?.[nameOf(w.text)]

      i++
      while (/^(-|\d)/.test(words[i]?.text ?? '')) i += takes?.has(words[i]?.text ?? '') === true ? 2 : 1
    } else {
      break
    }
  }

  return i
}

/** Without zsh's `-` before a command, in quotes or not: `X=1 - npm publish` runs npm. */
function undashed(words: Word[]): Word[] {
  const dashes = new Set<Word>()

  verbAt(words, undefined, dashes)

  return dashes.size === 0 ? words : words.filter(w => !dashes.has(w))
}

/** The plain words after `from`: flags and the values of `valued` flags left out, lower-cased. */
function subcommands(words: Word[], from: number, valued: ReadonlySet<string>): string[] {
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

/** Where the subcommand of the `git` at `at` stands: the first plain word behind git's own switches. */
function gitVerbAt(words: Word[], at: number): number {
  let i = at + 1

  while (i < words.length && (words[i]?.redirect === true || (words[i]?.text ?? '').startsWith('-'))) i += GIT_VALUED.has(words[i]?.text ?? '') ? 2 : 1

  return i
}

/**
 * The shell that runs the texts a command is given: `bash -c "…"`, also behind other words (`sudo zsh -c "…"`, `find .
 * -exec sh -c '…' \;`), `powershell -Command "…"`, `cmd /c "…"`; `own`: the one it is typed in (`eval "…"`, `trap '…'
 * EXIT`). Undefined: no shell runs them for sure. The names that are ordinary words too count only as the command itself:
 * a sentence says `watch`, a folder is called `cmd`.
 */
function givenTo(words: Word[]): Shell | 'own' | undefined {
  const names = words.map(w => (w.redirect ? '' : programOf(w)))
  const verb = names[verbAt(words)] ?? ''

  if (names.some(name => SHELLS.has(name))) return 'sh'
  // `source /dev/stdin <<< '…'`.
  if (SOURCES.has(words[verbAt(words)]?.text ?? '') && words.some(w => /^\/dev\/(?:stdin|fd\/\d+)$/.test(w.text))) return 'own'
  if (names.some(name => POWERSHELLS.has(name))) return 'ps'
  if (verb === 'cmd') return 'cmd'

  return EVALS.has(verb) ? 'own' : undefined
}

/** The commands that an awk program starts: its strings, when it says `system(`, `getline` or a pipe, each alone and with the ones that stand right behind it, which awk makes one of. */
function awkRuns(program: string): string[] {
  return /\bsystem\s*\(|\bgetline\b|(?<!\|)\|(?!\|)/.test(program) ? [...`${program}\n${program.replace(/(?<=[^\\])"[ \t]*"/g, '')}`.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(found => (found[1] ?? '').replace(/\\(.)/g, '$1')) : []
}

/** What a flag does (see `Flags`), and whether its value is the next word. Undefined: not known here. */
function flagOf(word: string, flags: Flags): { kind: 'alone' | 'valued' | 'text' | 'none' | 'copy'; next: boolean } | undefined {
  if (word.startsWith('--')) {
    const name = /^[^=]*/.exec(word)?.[0] ?? ''

    if (name === flags.long) return { kind: 'text', next: name === word }
    if (name === '--files' && flags.long === '--regexp') return { kind: 'none', next: false }

    return flags.alone !== undefined && LONG_PLAIN.has(name) ? { kind: 'alone', next: false } : undefined
  }

  for (let i = 1; i < word.length; i++) {
    const c = word.charAt(i)
    const kind = (['alone', 'valued', 'text', 'none', 'copy'] as const).find(k => flags[k]?.includes(c) === true)

    if (kind !== 'alone') return kind === undefined ? undefined : { kind, next: i === word.length - 1 }
  }

  return { kind: 'alone', next: false }
}

/** The text is a substitution of `sed`'s (`s#a#b#`, `2,5s/a/b/`), and taken for a file it is one below the folder the command is in. */
function substitutes(text: string): boolean {
  let depth = 0

  for (const part of text.split(/[\\/]/)) {
    depth += part === '..' ? -1 : part === '' || part === '.' ? 0 : 1
    if (depth < 0) return false
  }

  return /^[\d,$]*s[^\w\s\\:]/.test(text)
}

/**
 * The words of the search command at `at` that are its pattern or script: what a flag brings, else the first plain word.
 * Where a flag brings one, every plain word is a file, the ones in front of it too: `grep -r src -e foo`. Undefined: one of
 * the flags is not known here. It may bring the pattern or take a file as its value, so any word can be a file.
 */
function patternsOf(words: Word[], at: number, verb: string): Word[] | undefined {
  const flags = PATTERN_FIRST.get(verb)
  const rest = words.slice(at + 1).filter(w => !w.redirect)
  let first: Word | undefined
  let brought: Word[] | undefined
  let doubt = false

  if (flags === undefined) return undefined

  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]

    if (w === undefined) break

    if (w.text === '--') {
      first ??= rest[i + 1]
      break
    }

    // A lone `-` is a plain word.
    if (!/^-./s.test(w.text)) {
      first ??= w
      // Behind its program awk reads no flag any more.
      if (AWKS.has(verb)) break
      continue
    }

    const flag = flagOf(w.text, flags)

    if (flag === undefined || (LONG_TEXT.has(w.text) && rest[i + 1]?.text.startsWith('-') === true)) return undefined
    // Behind its script one sed reads no flag any more, and another does.
    if (flag.kind === 'none' || (flag.kind === 'text' && first !== undefined && verb === 'sed')) return []

    const value = flag.next ? rest[i + 1] : w

    if (flag.kind === 'text') brought = [...(brought ?? []), ...(value === undefined ? [] : [value])]

    // `sed -i '' …` and `sed -i .bak …`: a Mac's sed takes that word as the ending of a copy. To another sed the empty
    // one is the script, and what follows a file it changes.
    if (flag.kind === 'copy' && !/^(?:\.[\w~-]*)?$/.test(value?.text ?? '-')) continue
    if (flag.kind === 'copy' && value?.text === '') doubt = true
    if (flag.next) i++
  }

  if (brought !== undefined) return brought

  return first === undefined || (doubt && !substitutes(first.text)) ? [] : [first]
}

/** The search of PowerShell, whose pattern a flag brings, before or behind the files. */
const PS_SEARCH = new Set(['select-string', 'sls'])
/** What writes a text of its own words into a file. */
const PS_WRITERS = new Set(['set-content', 'add-content', 'sc', 'ac'])
/** What runs tests, itself or through a script of the package, and the flags that name the ones to run. */
const TESTERS = new Set([
  ...['npm', 'pnpm', 'yarn', 'bun', 'npx', 'bunx', 'pnpx', 'node', 'deno', 'jest', 'vitest', 'mocha', 'ava', 'playwright', 'cypress'],
  ...['pytest', 'py.test', 'python', 'python3', 'py', 'go', 'cargo', 'dotnet', 'rspec', 'phpunit'],
])
const TEST_NAME = /^(?:--grep|-g|--title|-t|--testNamePattern|--test-name-pattern|--match|-k|-run|--run|--filter)(?:=|$)/
/** The flags of az that take text, as many words as follow. */
const AZ_PROSE = /^(?:--title|--description|-d|--discussion|--reason|--merge-commit-message)$/
/** What stands between two values that are compared: in `[ … ]`, and in PowerShell. */
const SH_TESTS = new Set(['test', '[', '[['])
const SH_COMPARES = /^(?:==?|!=|=~|<|>)$/
const PS_COMPARES = /^-[ci]?(?:eq|ne|like|notlike|match|notmatch|contains|notcontains|in|notin)$/i

/** What a text is only written with: `'…' | Set-Content notes.md`. */
const PS_TAKES = new Set([...PS_WRITERS, 'out-file', 'out-null'])

/** The command that ends at the pipe `items[i]` hands its text to one that only writes it down. */
function writtenDown(items: Item[], i: number): boolean {
  const [pipe, next] = items.slice(i, i + 2)

  return pipe !== undefined && 'op' in pipe && pipe.op === '|' && next !== undefined && !('op' in next) && PS_TAKES.has(nameOf(next.text))
}

/** The switches of `Set-Content` and its like that take no value. */
const PS_ALONE = /^-(?:nonewline|force|passthru|whatif|wi|confirm|cf|asbytestream)$/i

/** The word is the text a command of `PS_WRITERS` writes, by its place: the second that no switch takes, the first where the file is named by a switch. */
function isWritten(words: Word[], at: number, i: number): boolean {
  let nth = 0
  let named = false

  for (let j = at + 1; j <= i; j++) {
    const text = words[j]?.text ?? ''

    if (words[j]?.quoted === true || !text.startsWith('-')) nth++
    else {
      named ||= /^-(?:pa|l)/i.test(text)
      if (!PS_ALONE.test(text) && !text.includes(':')) j++
      if (j >= i) return false
    }
  }

  return nth === (named ? 1 : 2)
}

/**
 * A text of several words that a command only looks at or puts away: the name of a test, what a file is to hold, one side
 * of a comparison. One word may be a path, and is read as any other.
 */
function putAway(words: Word[], i: number, at: number, verb: string): boolean {
  const w = words[i]
  const before = words[i - 1]?.text ?? ''
  const behind = words[i + 1]?.text ?? ''

  if (w === undefined || !/\s/.test(w.text)) return false
  if (TESTERS.has(verb) && TEST_NAME.test(w.text.startsWith('-') ? w.text : before)) return true
  if (PS_WRITERS.has(verb)) return /^-v(?:alue?)?$/i.test(before) || isWritten(words, at, i)
  if (verb === 'az') return !w.text.startsWith('@') && AZ_PROSE.test(words.slice(at, i).findLast(one => one.text.startsWith('-'))?.text ?? '')
  if (verb === 'jq') return /^--arg$/.test(words[i - 2]?.text ?? '')
  if (SH_TESTS.has(verb)) return SH_COMPARES.test(before) || SH_COMPARES.test(behind)

  // An expression, no command: it begins with a variable, a value or the sign itself. `& "bash" -c 'git push' -eq x` is a command.
  return (/^[$[-]/.test(words[at]?.text ?? '') || words[at]?.quoted === true) && (PS_COMPARES.test(before) || PS_COMPARES.test(behind)) && givenTo(words) === undefined && !RUNNERS.has(verb) && !WRAPPERS.has(verb)
}

/**
 * The words of a command that are text to it and no path, command or setting: what `echo` prints, a commit message, the
 * title of an issue, the pattern of a search (undefined as in `patternsOf`). `at`: where the command itself stands,
 * `verb`: its name.
 */
function proseOf(words: Word[], at: number, verb: string): Set<Word> | undefined {
  const away = words.filter((w, i) => w.quoted && putAway(words, i, at, verb))

  if (PATTERN_FIRST.has(verb)) {
    const patterns = patternsOf(words, at, verb)

    return patterns === undefined ? undefined : new Set([...patterns, ...away])
  }

  const sub = verb === 'git' ? gitVerbAt(words, at) : at
  const name = verb === 'git' ? (words[sub]?.text ?? '') : ''
  const prosy = GIT_PROSE.has(name) || (verb === 'gh' && GH_PROSE.has(subcommands(words, at + 1, GH_VALUED)[0] ?? ''))
  const prose = new Set<Word>([...((name === 'grep' ? patternsOf(words, sub, 'grep') : undefined) ?? []), ...away])

  for (let i = at + 1; i < words.length; i++) {
    const w = words[i]
    const before = words[i - 1]?.text ?? ''

    if (w === undefined || w.redirect) continue
    if (prosy && w.text === '--') break
    if (PS_SEARCH.has(verb) && /^-pat[tern]*$/i.test(before)) prose.add(w)

    const eq = w.text.indexOf('=')

    if (PRINTS.has(verb)) prose.add(w)
    // A word that reads as a flag is none's text: the `-m` of `git log -m --output=x` is a switch.
    if (prosy && (/^-[-A-Za-z]/.test(w.text) ? eq > 0 && PROSE_FLAGS.has(w.text.slice(0, eq)) : PROSE_FLAGS.has(before) || /^-[A-Za-z]*m$/.test(before))) prose.add(w)
  }

  return prose
}

/**
 * The variables of the launch environment that keep a member from the remote side (PROTOCOL 8), and those that would
 * bring a login or an address back: git's own, then the logins of `gh` and `az`.
 */
const BLOCK_GIT = /(?:^|[^A-Za-z0-9_])(GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+|GLOBAL|SYSTEM|NOSYSTEM|PARAMETERS)|GIT_SSH(?:_COMMAND)?|GIT_ASKPASS|GIT_TERMINAL_PROMPT|GCM_INTERACTIVE)(?![A-Za-z0-9_])/
const BLOCK_LOGIN = /(?:^|[^A-Za-z0-9_])(GH_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_HOST|AZURE_DEVOPS_EXT_PAT)(?![A-Za-z0-9_])/
/** Commands that only ask about a variable, or print it. */
const ASKS = new Set(['[', '[[', 'test', 'printenv', 'test-path'])
/** What stands in front of the variable in PowerShell, where the question is the command: `if (-not $env:GH_TOKEN)`. */
const ASKS_PS = /^(?:-not|!|!?\$env:\w+|\$null|\[string\]::isnullor(?:empty|whitespace)|-(?:eq|ne))$/i
/** The two that hold a word of the office's while nothing of the remote side is on (`remoteEnv`). Another one may hold the boss's own login: whether it is set may be asked, what it holds is not shown. */
const ASKED_HELD = /(?:^|[^A-Za-z0-9_])(?:GH_TOKEN|AZURE_DEVOPS_EXT_PAT)(?![A-Za-z0-9_])/i
/** The variable as such a command names it, whole: what sets it on the way (`${GH_TOKEN:=x}`) or hands it to another command is none. */
const ASKED = /^[!x]?(?:\$?\{?(?:env:)?[\\/]?|\$\{#)(?:GH_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_HOST|AZURE_DEVOPS_EXT_PAT)(?::?[-+][\w .-]*)?\}?$/i
/** What a member's run has anyway, typed once more: many a model writes `GIT_TERMINAL_PROMPT=0 git fetch`. */
const BLOCK_SAME = /^(?:\$env:)?(?:GIT_TERMINAL_PROMPT=0|GCM_INTERACTIVE=never)$/i
/** git settings that send a push somewhere else or past the block. */
const BLOCK_KEY = /insteadof|pushurl|credential\.|core\.sshcommand|core\.hookspath/i
/**
 * The variables by which a session knows whose it is and what it was started with, and where Claude Code finds its
 * settings: no permission opens them. Only where one is set or taken away, and only in a line that a shell runs: the
 * member that changes Crew writes about them all day.
 */
const CREW_VAR = '(?:CREW_(?:SEAT|OFFICE|RUN|KIT)|CLAUDE_CONFIG_DIR)'
const CREW_SET = new RegExp(`^(?:-u|--unset=|\\$\\{?env:)?${CREW_VAR}\\}?(?:\\+?=|,)|^(?:-u|--unset=)${CREW_VAR}$`, 'i')
const CREW_NAMED = new RegExp(`^(?:\\$?\\{?env:[\\\\/]?)?${CREW_VAR}\\}?$`, 'i')
const VAR_SETTERS = new Set(['export', 'unset', 'set', 'setx', 'readonly', 'declare', 'typeset', 'local', 'remove-item', 'ri', 'rm', 'del', 'set-item', 'si', 'new-item', 'ni', 'clear-item', 'cli', 'set-content', 'sc', 'read'])

function setsOwn(words: Word[], at: number, prose: ReadonlySet<Word>): boolean {
  const verb = nameOf(words[at]?.text ?? '')

  return words.some((w, i) => {
    if (prose.has(w) || w.redirect) return false
    if (CREW_SET.test(w.text)) return true
    if (!CREW_NAMED.test(w.text)) return false

    return VAR_SETTERS.has(verb) || /^(?:-u|--unset)$/.test(words[i - 1]?.text ?? '') || (/^\$/.test(w.text) && /^\+?=/.test(words[i + 1]?.text ?? ''))
  })
}

/** Words behind which another command begins, though it is not the command itself: `find -exec`, `fd -x`, `cmd /c`. */
const BEGINS: ReadonlyMap<string, RegExp> = new Map([
  ['find', /^-(?:exec|execdir|ok|okdir)$/],
  ['fd', /^(?:-x|-X|--exec|--exec-batch)$/],
  ['cmd', /^\/\/?[ckr]$/i],
  ['eval', /^eval$/],
  ['return', /^return$/i],
  ...['powershell', 'pwsh'].map((name): [string, RegExp] => [name, /^-c(?:ommand)?$/i]),
  ['watch', /^watch$/i],
  ['parallel', /^parallel$/i],
  ['wsl', /^(?:wsl|-e|--exec|--)$/i],
  ['setsid', /^setsid$/i],
])
/** What may stand in front of the one shape of `git push` that `push` covers: it changes nothing of what the words do. A variable does (`HOME=x git push`), and `xargs` adds words. */
const PUSH_BEFORE = /^(?:if|then|else|elif|do|while|until|!|time|command|builtin|exec|nohup|timeout|\d+[smh]?)$/
/** What takes its program and the words for it apart: `Start-Process gh -ArgumentList 'pr','merge','3'`. */
const STARTERS = new Set(['start-process', 'saps', 'start'])

/** Why a member may not: the text, what would have opened it, and whether the words are one of git's settings, which no permission opens where `writesSettings` refuses it too. */
type Lack = Refusal & { setting?: boolean }

function lackOf(id: PermissionId, what: string): Lack {
  return { deny: `You may not ${permissionOf(id).not} here. Do the rest, and say in your report what is left for the boss.`, need: id, what }
}

/** What the member may do: a caller that does not say so has a member that was given nothing. */
function rightsIn(ctx: GuardCtx): Rights {
  return ctx.rights ?? startRights('service')
}

/** What the names of a member's own branches start with. */
function ownBranches(ctx: GuardCtx): string {
  return ctx.own ?? `crew/${ctx.seat}/`
}

/** Every reading of the path lies in the member's own folder. True where that folder is not known. */
function isOwn(g: Guard, base: string, path: string): boolean {
  const all = meanings(g, base, path)

  return !g.zones.some(zone => zone.kind === 'own') || (all.length > 0 && all.every(abs => zoneOf(g, abs)?.kind === 'own'))
}

/** Switches of `Start-Process` that take a value and say nothing of the program, by their short names too, and the ones every command of PowerShell's has. */
const STARTER_VALUED = /^-(?:windowstyle|verb|workingdirectory|credential|runas|environment|redirectstandard\w+|rs[eio]|erroraction|ea|warningaction|wa|informationaction|infa|errorvariable|ev|outvariable|ov)$/i

/**
 * The words of a `Start-Process` in one order: the program and its words, then the switches with a value of its own. A
 * value may be glued to its switch (`-FilePath:gh`); a switch that is only on or off keeps none (`-Wait:$true`).
 */
function asStarted(words: Word[]): Word[] {
  const split = words.flatMap(w => {
    const [, name = '', value = ''] = (w.quoted ? null : /^(-[a-z]+):(.*)$/is.exec(w.text)) ?? []

    // Two more names of the switch that says which program.
    if (/^-(?:ps)?path$/i.test(name || w.text) && !w.quoted) return [{ ...w, text: '-FilePath' }, ...(value === '' ? [] : [{ ...w, text: value }])]

    return name === '' ? [w] : [{ ...w, text: name }, ...(/^(?:|\$(?:true|false))$/i.test(value) ? [] : [{ ...w, text: value }])]
  })
  const own = (i: number): boolean => STARTER_VALUED.test(split[i]?.text ?? '')

  return [...split.filter((_, i) => !own(i) && !own(i - 1)), ...split.filter((_, i) => own(i) || own(i - 1))]
}

/** The words that `Start-Process` hands to the program `named`: they may stand in front of its name, in one word or in several. Its own switches are left out, some with a value. */
function startedWith(words: Word[], starter: number, named: Word): string[] {
  const own = (w: Word | undefined, form: RegExp): boolean => w !== undefined && form.test(w.text)

  return words
    .slice(starter + 1)
    .filter((w, i, all) => w !== named && !w.redirect && !own(w, /^-(?:argumentlist|args|filepath|pspath|path|nonewwindow|nnw|wait|passthru|usenewenvironment|loaduserprofile|lup)$/i) && ![w, all[i - 1]].some(one => own(one, STARTER_VALUED)))
    .flatMap(w => w.text.split(/[\s,"']+/))
    .filter(text => text !== '')
}

/** Behind the refusal of a comment on an issue, for a member that may comment on pull requests: to GitHub one is an issue too. */
const PULL_COMMENT = ' A comment on a pull request: gh pr comment <number> --body <text>.'
/** Behind the refusal of a `git` whose verb only the run knows. */
const VERB_HINT = 'Crew cannot see what a variable will run: type the word behind git out.'

/** What `git` is asked to do, only the run knows: its verb is a variable or a substitution, holds one (`push${x}`), or is put there by `xargs -I` (`place`). */
function hiddenVerb(args: string[], place: string | undefined): boolean {
  let i = 0

  while (args[i]?.startsWith('-') === true) i += GIT_VALUED.has(args[i] ?? '') ? 2 : 1

  const verb = args[i] ?? ''

  return /[$`]|\{\}|%\w+%/.test(verb) || (place !== undefined && place !== '' && verb.includes(place))
}

/**
 * What a command needs of the catalog and the member does not have (PROTOCOL 19): every `git`, `gh` and `az` in it,
 * wherever it stands, and the program itself where it is one that publishes packages (`needsOf`); then the variables and
 * the keys that would take the push block off. A name that only stands in a word that is text (`prose`) touches nothing:
 * `git commit -m "read GITHUB_TOKEN"`. `at`: where the command itself stands.
 */
function lacking(g: Guard, cwd: string, words: Word[], at: number, prose: ReadonlySet<Word>, ran: boolean): Lack | undefined {
  const { may } = rightsIn(g.ctx)
  const own = ownBranches(g.ctx)
  const has = (id: PermissionId): boolean => may[id] || (id === 'push' && may['push-any'])
  const names = words.map(programOf)
  const verb = names[at] ?? ''
  const behind = at === 0 ? at : verbAt(words, WRAPPER_VALUED)
  // `$SUDO npm publish`: a variable that may hold nothing.
  const empty = words.findIndex((w, i) => i >= at && (w.quoted || !/^\$(?:\w+|\{\w+\})$/.test(w.text)))
  const looksUp = names.slice(0, at).some((name, i) => name === 'command' && /^-[vV]$/.test(words[i + 1]?.text ?? ''))
  const piped = names.findIndex(name => name === 'xargs' || name === 'parallel')
  // `xargs -I {}` puts a word where it says, and adds none.
  const places = piped < 0 ? -1 : words.findIndex((w, i) => i > piped && /^(?:-I|-J|-i|--replace)/.test(w.text))
  const fills = piped >= 0 && places < 0
  const place = /^(?:-I|-J|-i|--replace=)(.+)$/.exec(words[places]?.text ?? '')?.[1] ?? words[places + 1]?.text ?? ''
  // What only the run knows. `@args` is a variable of PowerShell's, whose words become words of the command; `@scope/name` is a word.
  const typed = (w: Word): string => (g.shell === 'ps' && !w.quoted && /^@[\w:?]+(?:=|$)/.test(w.text) ? `$${w.text.slice(1)}` : w.text)
  let asks = 0
  const starter = STARTERS.has(verb) ? at : STARTERS.has(names[at - 1] ?? '') ? at - 1 : -1

  for (let i = 0; i < words.length; i++) {
    const w = words[i]

    if (w === undefined || w.redirect || w.here === true) continue

    const name = names[i] ?? ''
    const itself = (i === at || i === behind || i === empty) && !looksUp
    // `cmd /c npm publish`, `find -exec npm publish`.
    const begins = BEGINS.get(verb)?.test(words[i - 1]?.text ?? '') === true || (starter >= 0 && (/^-filepath$/i.test(words[i - 1]?.text ?? '') || i === starter + 1))

    if (!itself && !(ran && begins) && !REMOTE_PROGRAMS.has(name)) continue

    if (++asks > MAX_PROGRAMS) return { deny: LONG_DENY }

    const sure = ran && (itself || begins || starter >= 0)
    const rest = starter >= 0 ? startedWith(words, starter, w) : words.slice(i + 1).flatMap(one => (one.redirect ? [] : [REMOTE_PROGRAMS.has(name) ? typed(one) : withoutHeld(typed(one))]))

    if (sure && name === 'git' && hiddenVerb(rest, places < 0 ? undefined : place)) {
      if (has('push-any')) continue

      const lack = lackOf('push-any', 'git')

      return { ...lack, deny: `${lack.deny} ${VERB_HINT}` }
    }

    // `az repos$x pr …`: a word in front of the flags that only the run knows whole.
    const flag = rest.findIndex(text => text.startsWith('-'))
    const args = name === 'az' ? rest.map((text, k) => (/[$`]/.test(text) && (flag < 0 || k < flag) ? `$${text}` : text)) : rest

    const asked = needsOf([name, ...args], {
      own,
      sure: name === 'git' ? sure && itself && starter < 0 && words.slice(0, i).every(one => PUSH_BEFORE.test(one.text)) && isOwn(g, cwd, '.') : sure,
      more: fills && piped < i,
      cut: g.cut === true,
      mine: folder => isOwn(g, cwd, folder),
    })
    const missing = asked?.needs.find(id => !has(id))

    if (asked === undefined || missing === undefined) continue
    // A push that only shows what it would do: whoever may push may look.
    if (missing === 'read-remote' && asked.what === 'git push' && (has('push') || has('push-any'))) continue
    // In a text that only may be a command, one that reads counts where a command begins, and not in the middle of a
    // sentence: `Look at it with gh pr view`. It changes nothing, and a guide or a test says it often.
    if (!ran && !itself && asked.needs.every(id => id === 'read-remote')) continue
    // A push in another form is no wish for force: the text says how it is written, and nothing is kept of it.
    if (asked.push !== undefined && has('push')) return { deny: `You may push only branches of your own, each by its name and without force: git push -u origin ${own}<work>.` }

    const lack = lackOf(asked.push?.wish ?? missing, asked.what)

    // `az` reads such a word from a file before it reads the command, so it may be `--status=completed`.
    if (missing === 'merge' && name === 'az' && rest.some(word => /^(?:[^=]*=)?@/.test(word))) return { ...lack, deny: `${lack.deny} az puts the text of a file in the place of a word that begins with @: type the text itself.` }

    // To GitHub a pull request is an issue too, so a comment on one is often sent to that address; whose the number is, the words do not tell.
    return missing === 'issues' && /^gh (?:api$|issue comment)/.test(asked.what) && has('pr') ? { ...lack, deny: lack.deny + PULL_COMMENT } : lack
  }

  // To ask whether a login is set gives nothing away. `$env:NAME` alone shows what it holds, as `printenv` does.
  const onlyAsks = ASKS.has(verb) || (g.shell === 'ps' && words.every(w => ASKS_PS.test(w.text)))
  const shows = verb === 'printenv' || words.length === 1

  for (const w of words) {
    if (prose.has(w) || BLOCK_SAME.test(w.text)) continue

    const git = has('push-any') ? undefined : BLOCK_GIT.exec(w.text)?.[1]
    // With one permission of the remote side on, the login is the member's own (`remoteEnv`): nothing is kept from it.
    const login = reachesRemote({ may }) || (onlyAsks && ASKED.test(w.text) && (!shows || ASKED_HELD.test(w.text))) ? undefined : BLOCK_LOGIN.exec(w.text)?.[1]

    if (git !== undefined) return lackOf('push-any', git)
    if (login !== undefined) return { ...lackOf('admin', login), deny: `${login} belongs to the boss's login on the server, where you may do nothing. Do the rest, and say in your report what is left for the boss.` }
  }

  if (has('push-any')) return undefined

  for (let i = 0; i < words.length; i++) {
    if (names[i] !== 'git') continue

    const [first, second] = subcommands(words, i + 1, GIT_VALUED)
    // A look at the settings takes nothing off: a member that wonders why it cannot push asks for them by these names.
    const looks = first === 'config' && configAt(words, i).sure

    if (first === 'remote' && second === 'set-url') return { ...lackOf('push-any', 'git remote set-url'), setting: true }
    if (words.slice(i + 1, looks ? gitVerbAt(words, i) : undefined).some(w => !prose.has(w) && BLOCK_KEY.test(w.text))) return { ...lackOf('push-any', first === 'config' ? 'git config' : 'git'), setting: true }
  }

  return undefined
}

/**
 * The keys of git's settings that decide what a fetch runs: where a remote lies and what is started to reach it, what
 * stands between git and the remote, the command a repository that borrows objects from another one asks that one's
 * refs with (`core.alternateRefsCommand`), and the files a config pulls in (which may hold any of these).
 */
const FETCH_KEY = /^(?:remote|protocol|http|credential|include|includeif|ssh)\.|^core\.(?:gitproxy|sshcommand|hookspath|alternaterefscommand)$|insteadof$/i
/** The sections those keys live in, for a command that renames or removes a whole section. */
const FETCH_SECTION = /^(?:remote|protocol|http|credential|include|includeif|ssh|url|core)(?:\.|$)/i
/** Every long switch of `git config` (git 2.50 and before): git takes a beginning that fits one of them alone for the whole. */
const CONFIG_SWITCHES = [
  ...['global', 'system', 'local', 'worktree', 'file', 'blob'],
  ...['get', 'get-all', 'get-regexp', 'get-urlmatch', 'get-color', 'get-colorbool', 'list'],
  ...['add', 'replace-all', 'unset', 'unset-all', 'rename-section', 'remove-section', 'edit'],
  ...['type', 'bool', 'int', 'bool-or-int', 'bool-or-str', 'path', 'expiry-date'],
  ...['null', 'name-only', 'show-names', 'show-origin', 'show-scope', 'includes', 'default', 'comment', 'fixed-value'],
  ...['all', 'append', 'regexp', 'value', 'url'],
]
/** Those that take a value: behind a `=`, or the next word, which is then no key. */
const CONFIG_VALUED = new Set(['file', 'blob', 'type', 'default', 'comment', 'value', 'url'])
/** The subcommands of `git config` (git 2.46 and newer); a key always holds a dot, and none of these does. */
const CONFIG_VERBS = new Set(['list', 'get', 'set', 'unset', 'rename-section', 'remove-section', 'edit'])
/** The files with settings in git's form that belong to the project: tracked like any other file, and git runs nothing they name. */
const CONFIG_TRACKED = new Set(['.gitmodules', '.lfsconfig'])
/**
 * An assignment of the old variable `GIT_CONFIG`, in a POSIX shell or in PowerShell: every `git config` command behind it
 * writes the file it names, as with `--file`. The variables of its family (`GIT_CONFIG_GLOBAL` and the rest) are no part
 * of it: they matter to `--global` and `--system` alone, which are refused anyway.
 */
const CONFIG_VAR = /^(?:\$env:)?GIT_CONFIG=|^\$env:GIT_CONFIG$/i
/** `git remote` subcommands that change where a remote lies or what is fetched from it. */
const REMOTE_WRITES = new Set(['add', 'set-url', 'rename', 'remove', 'rm', 'set-branches'])

/** A member at a desk of its own in the office: a repository there, if it makes one, is nobody else's. */
function atDesk(ctx: GuardCtx): boolean {
  return ctx.writes === undefined && ctx.ownRoot !== undefined && ctx.office !== '' && above(cmp(ctx.office), cmp(ctx.ownRoot))
}

/**
 * What one `git config` command was asked, its words read as git reads them (watched with git 2.50.1). Switches stand
 * before the first plain word, and once more between a subcommand and the plain word behind it; from there on every
 * word is a key or a value, whatever it looks like: `git config core.fsmonitor x --get` sets. A long switch may be cut
 * short (`--fil=x`, `--glob`), short ones may stand in one word (`-zf x`), and `--no-file` takes a named file back. A
 * beginning that fits several switches is an error to git; here it counts for each of them.
 */
function readConfig(args: string[]): { verb?: string; flags: Set<string>; plain: string[]; file?: string } {
  const flags = new Set<string>()
  let file: string | undefined
  let at = 0

  const switches = (): void => {
    for (let word = args[at]; word !== undefined && word.startsWith('-') && word !== '-'; word = args[at]) {
      at++

      if (word === '--') return

      if (word.startsWith('--')) {
        const cut = word.indexOf('=')
        const name = word.slice(2, cut < 0 ? undefined : cut)

        // `--no-<switch>` takes one back and has no value: behind `--file x --no-file` (or `--no-fil`) no file is named.
        // Of the others none makes a writing command a reading one, so nothing else is taken back here.
        if (name.startsWith('no-')) {
          if ('file'.startsWith(name.slice(3))) file = undefined
          continue
        }

        const fits = CONFIG_SWITCHES.includes(name) ? [name] : CONFIG_SWITCHES.filter(one => one.startsWith(name))
        const value = !fits.some(one => CONFIG_VALUED.has(one)) ? undefined : cut < 0 ? (args[at++] ?? '') : word.slice(cut + 1)

        for (const one of fits) flags.add(one)

        if (fits.includes('file')) file = value
        continue
      }

      for (let i = 1; i < word.length; i++) {
        if (word[i] === 'e') flags.add('edit')
        if (word[i] === 'l') flags.add('list')
        if (word[i] !== 'f' && word[i] !== 't') continue

        // The rest of the word is the value, or the next word when nothing is left of it.
        const value = i + 1 < word.length ? word.slice(i + 1) : (args[at++] ?? '')

        if (word[i] === 'f') file = value
        break
      }
    }
  }

  switches()

  const verb = CONFIG_VERBS.has(args[at] ?? '') ? args[at++] : undefined

  if (verb !== undefined) switches()

  return { ...(verb === undefined ? {} : { verb }), flags, plain: args.slice(at), ...(file === undefined ? {} : { file }) }
}

/** What a `git config` command writes: a key, the names of sections, or everything (an editor has every key before it). Undefined: it only reads. */
function configWrote(asked: ReturnType<typeof readConfig>): 'all' | { key: string } | { sections: string[] } | undefined {
  const does = (...names: string[]): boolean => names.some(name => asked.flags.has(name) || asked.verb === name)

  if (does('edit')) return 'all'
  if (does('rename-section', 'remove-section')) return { sections: asked.plain }
  if (does('add', 'replace-all', 'unset', 'unset-all', 'set')) return { key: asked.plain[0] ?? '' }

  // `git config <key>` reads; `git config <key> <value>` sets.
  return asked.verb !== undefined || saysRead(asked) || asked.plain.length < 2 ? undefined : { key: asked.plain[0] ?? '' }
}

/** It names an action that reads (`--get`, `--list`, `get`): git then writes nothing, whatever stands behind it. */
function saysRead(asked: ReturnType<typeof readConfig>): boolean {
  return asked.verb === 'get' || asked.verb === 'list' || [...asked.flags].some(name => /^(?:get|list)/.test(name))
}

/** A word that may become several, or another one, before git gets it: a variable, what a command prints, a pattern, a brace. */
const MAY_GROW = /[$`%*?{[]/
/** What starts a program with more words than stand in the line. */
const ADDS_WORDS = /^(?:g?xargs|parallel|fd|fdfind)$/

/**
 * The `git config` whose `git` stands at `git`: what it was asked, and what it writes or may write. A look at one whole key
 * is a change of it where a word that only the run knows could be its value: `git config <key>$IFS'x'` and `echo x | xargs
 * git config <key>` both set the key (git 2.50.1). `sure`: it reads, and nothing the run brings can make it write.
 */
function configAt(words: Word[], git: number): { asked: ReturnType<typeof readConfig>; wrote: ReturnType<typeof configWrote>; sure: boolean } {
  const rest = words.slice(gitVerbAt(words, git) + 1).flatMap(w => (w.redirect ? [] : [w.text]))
  const asked = readConfig(rest)
  const reads = saysRead(asked)
  const grows = (reads ? rest.slice(0, rest.length - asked.plain.length) : rest).some(text => MAY_GROW.test(text))
  const added = !reads && words.slice(0, git).some(w => ADDS_WORDS.test(nameOf(w.text)))
  const key = (asked.plain[0] ?? '').split(MAY_GROW)[0] ?? ''
  const wrote = configWrote(asked) ?? ((grows || added) && /\.[^.]+$/.test(key) ? { key } : undefined)

  return { asked, wrote, sure: wrote === undefined && !grows && words.slice(0, git).every(w => PUSH_BEFORE.test(w.text)) }
}

/**
 * Why a command that writes git's settings is refused; undefined when none of its words does. Two rules:
 * - a `git config` command that sets, adds, unsets or edits one of the settings a fetch runs by, and a `git remote`
 *   command that changes a remote, for every member. A member's copy shares its repository's config with the boss's own
 *   folder, and the office fetches there unattended, as the boss: a program such a setting names would be started by
 *   that fetch;
 * - every other setting that the boss's own git reads: any setting of a member that works in a copy of his repo or in
 *   his folder itself (`shared`), and what a command writes with `--global` or `--system`. Measured with a real git: a
 *   program that a member's copy had named in `core.fsmonitor` or `filter.<name>.clean` ran with the boss's next `git
 *   status` in his own folder; and a name set in the copy (`user.name`) signs his commits too. A member at a desk of its
 *   own in the office sets what it likes in a repository it made there. With `--file` only the two files pass that
 *   belong to the project (`CONFIG_TRACKED`): git's own settings lie under many names (`.git/config`, `~/.gitconfig`,
 *   `~/.config/git/config`), so the ones that are not are named here. The variable that stands for `--file`
 *   (`CONFIG_VAR`) is refused where it is set, whatever it names: nothing needs it.
 *
 * Judged on the key of the `git config` command, never on every word after `git`: `git commit -m "use http.Client"`,
 * `git add remote.go` and `grep "GIT_CONFIG=" src` (`prose`) are no settings. Reading passes (`git config --get remote.origin.url`, `git config
 * remote.origin.url`, `git remote -v`), and so does a setting for one command alone (`git -c http.proxy=… fetch`),
 * which is written nowhere. `git config --edit` is refused whole: the editor has every key before it. For the first
 * rule the file the command names (`--global`, `--file`) makes no difference: the boss's own config is read by the same
 * fetch. A look that a word of the run could turn into a change counts as one (`configAt`); with `--get` it never does.
 *
 * A seat belt, like the push block: a key that a variable or another command holds, a script, or an editor on
 * `.git/config` gets past.
 * What holds behind it is the office's fetch itself: its command names the program on the other side and switches
 * off the hooks and the settings a word can switch off, and no fetch is made where the config names a helper
 * program for the remote (a proxy program of the repository's own for a `git://` address among them), a
 * credential helper of the repository's own, or an ssh command of the repository's own that is not a plain one.
 * The header of this file says what that does not close.
 */
function writesSettings(words: Word[], prose: ReadonlySet<Word>, shared: boolean): string | undefined {
  if (words.some(w => !prose.has(w) && CONFIG_VAR.test(w.text))) return CONFIG_DENY

  for (let i = 0; i < words.length; i++) {
    if (nameOf(words[i]?.text ?? '') !== 'git') continue

    const at = gitVerbAt(words, i)
    const verb = (words[at]?.text ?? '').toLowerCase()
    // Git is handed its words with the quotes taken off: `"--add"` is the switch `--add` to it.
    const rest = words.slice(at + 1).flatMap(w => (w.redirect ? [] : [w.text]))

    if (verb === 'remote' && REMOTE_WRITES.has((rest.find(text => !text.startsWith('-')) ?? '').toLowerCase())) return FETCH_DENY
    if (verb !== 'config') continue

    const { asked, wrote } = configAt(words, i)

    if (wrote === undefined) continue
    if (wrote === 'all' || ('key' in wrote ? FETCH_KEY.test(wrote.key) : wrote.sections.some(name => FETCH_SECTION.test(name)))) return FETCH_DENY
    // In the settings of the repository it runs in, in the boss's own, or in the file the command names.
    if (asked.file === undefined ? shared || asked.flags.has('global') || asked.flags.has('system') : !CONFIG_TRACKED.has(basename(asked.file).toLowerCase())) return CONFIG_DENY
  }

  return undefined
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
      if (calls && isSessionPackage(nameOf(value.trim().split(/\s+/)[0] ?? ''))) return true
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
  const verb = nameOf(words[at]?.text ?? '')

  if (verb !== 'claude') return fetchesSession(verb, words.slice(at + 1))

  return !words.slice(0, at).some((w, i) => nameOf(w.text) === 'command' && /^-[vV]$/.test(words[i + 1]?.text ?? ''))
}

/** The commands the member that changes Crew checks its clone with, alone or after one `cd`. Every character of them is named: nothing can stand beside them. */
const CHECKS = /^(?:cd (?:"(?!-)([^"'`$%!\n]+)"|([^\s"'`$\\%!;&|<>()*?~{}[\]#=-][^\s"'`$\\%!;&|<>()*?~{}[\]#=]*)) && )?claude plugin (?:validate --strict|validate|test) \.$/

/** A command that runs a check of a plugin (`claude plugin validate …`, `claude plugin test …`), whatever else it says. */
function runsCheck(words: Word[]): boolean {
  const [program, noun, verb] = words.slice(verbAt(words, WRAPPER_VALUED)).flatMap(w => (w.redirect ? [] : [w.text]))

  return nameOf(program ?? '') === 'claude' && noun === 'plugin' && (verb === 'validate' || verb === 'test')
}

/** The line is one of these checks, in the member's clone. */
function checksClone(g: Guard, command: string): boolean {
  const { clone, cwd } = g.ctx

  if (clone === undefined) return false

  const found = CHECKS.exec(command.trim())

  if (found === null) return false

  const folder = found[1] ?? found[2]

  // Alone, it runs where the shell stands. The session may only be told of the folder it started in, the desk.
  if (folder === undefined) return g.zones.some(zone => zone.kind === 'own' && above(zone.at, cmp(cwd)))

  const places = meanings(g, cwd, folder)

  return places.length > 0 && places.every(abs => above(cmp(clone), cmp(abs)))
}

/**
 * `git stash` in any form but `git stash list` and `git stash show`. A copy shares the stash with the boss's repo and
 * with every colleague's copy of it (one stack, `refs/stash`): a `pop` takes whatever lies on top, his work included.
 */
function stashes(words: Word[]): boolean {
  for (let i = 0; i < words.length; i++) {
    if (nameOf(words[i]?.text ?? '') !== 'git') continue

    const [first, second] = subcommands(words, i + 1, GIT_VALUED)

    if (first === 'stash' && second !== 'list' && second !== 'show') return true
  }

  return false
}

/** The folder after moving to `target` from `base`; `base` when the target cannot be known (a variable, `-`). */
function moved(g: Guard, base: string, target: string): string {
  return /[$%`*?]/.test(target.replace(HOME_WORD, '')) ? base : (meanings(g, base, target)[0] ?? base)
}

/** The text of a word that may be a command line: behind the name it fills (`X='git push'`), and for a shell behind the switch it is glued to (`iex -Command:'git push'`). */
function scriptIn(w: Word, shelly: boolean): string {
  if (w.sets !== undefined) return w.text.slice(w.sets)

  return w.text.replace(shelly ? /^--?[A-Za-z][\w-]*[:=]/ : ASSIGNMENT, '')
}

/**
 * The scripts that a command puts together of its words: those of `eval`, all that stands behind `cmd /c`, what `env -S`
 * cuts into words, and what `echo`, or a text alone in PowerShell, prints where that goes to a shell (`prints`): `eval
 * "$(echo git push)"`.
 */
function wholeScripts(words: Word[], at: number, verb: string, prints: boolean): string[] {
  const args = words.slice(at + 1).filter(w => !w.redirect)

  if (prints) {
    const all = (PRINTS.has(verb) ? args : words.slice(at)).map(w => w.text)
    const from = all.findIndex(text => !text.startsWith('-'))

    // With the switches of the command that prints, and without them: `echo -n npm publish | sh`.
    return [all.join(' '), ...(from > 0 ? [all.slice(from).join(' ')] : []), ...args.flatMap(w => (/\s/.test(w.text) && args.length > 1 ? [w.text] : []))]
  }

  // `eval` puts its words together before it reads them.
  if (verb === 'eval') return args.length > 1 ? [args.map(w => w.text).join(' ')] : []

  if (verb === 'cmd') {
    // `cmd /cgit push`: the command may begin right behind the letter.
    const from = args.findIndex(w => /^\/\/?[ckr]/i.test(w.text))
    const texts = from < 0 ? [] : [(args[from]?.text ?? '').replace(/^\/\/?[ckr]/i, ''), ...args.slice(from + 1).map(w => w.text)].filter(text => text !== '')

    return texts.length === 0 ? [] : [texts.map(text => (texts.length > 1 && /\s/.test(text) ? `"${text}"` : text)).join(' ')]
  }

  return words.slice(0, at + 1).some(w => nameOf(w.text) === 'env')
    ? words.flatMap((w, i) => {
        const glued = /^(?:-[a-zA-Z]*S|--split-string=)(.+)$/s.exec(w.text)?.[1]

        return glued !== undefined ? [glued] : /^(?:-[a-zA-Z]*S|--split-string)$/.test(words[i - 1]?.text ?? '') ? [w.text] : []
      })
    : []
}

/** What a refusal says too when it comes from the text of a script: that text may only be on its way into a file, and the file tools take it as it is. */
const TEXT_HINT = ' If that only stands in text you write to a file: use Edit or Write.'

/**
 * A piece of a text that a shell may never see (a script for Python, code in a string) and that looks like a path there
 * without being one: the start of a comment (`/**`), a figure (`~$3.68`), a whole root (`crew/<name>/<work>`), the home
 * folder itself (`HOME = '/Users/b'`), and whatever says no name: a climb with nothing behind it (`join(here, '..')`), the
 * pieces of a regular expression (`/\.(ts|js)$/`, `<b>(.*?)</b>`).
 */
function loose(g: Guard, piece: string): boolean {
  // `C:\Users\b` is cut behind the colon, where a list of folders would be.
  const place = (path: string): string => cmp(path).replace(/^(?:[a-z]:)?\//, '')

  return piece.startsWith('/*') || /^~[^\\/]+$/.test(piece) || /^(?:\.\.[\\/]*)+$/.test(piece) || (nameless(piece) && !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(piece)) || lone(piece) || g.homes.some(home => place(home) === place(piece))
}

// One command (the words between two operators) in the folder `cwd`. Answers a deny, or the folder the next command
// runs in. `fed`: the heredocs that reach it through a pipe (`cat <<E | sh`). `lead`: this is the start of a quoted
// string, whose first word was already judged as part of the whole string (a path with a space in it must not be judged
// by its first half). `piped`: it reads another command's output. `ran`: a shell runs this text for sure. `told`: the
// words that fill a variable which the rest of the line only uses as text.
function judge(g: Guard, cwd: string, all: Word[], fed: Word[], depth: number, lead: boolean, piped: boolean, ran: boolean, told: ReadonlySet<Word>): { deny: string } | { cwd: string } {
  // The words as the shell makes them: `git config {user.name,x}` has four. A here-string of PowerShell's is one of them
  // for the command alone (`lacking`); what it says is read where it is a script.
  const made = all.flatMap(w => (w.heredoc === true && w.here !== true ? [] : w.quoted || w.alt !== undefined || !w.text.includes('{') || w.text.length > MAX_WORD ? [w] : braces(w.text).map(text => ({ ...w, text }))))
  // In a text of another language `- ` begins a line of a list, and is no dash of zsh.
  const typed = ran ? undashed(made) : made
  const words = typed.slice(0, verbAt(typed) + 1).some(w => STARTERS.has(programOf(w))) ? asStarted(typed) : typed
  const at = verbAt(words)
  const verb = programOf(words[at])
  const prints = PRINTS.has(verb)
  const known = proseOf(words, at, verb)
  const prose = known ?? new Set<Word>()

  for (const w of words) if (w.here === true) prose.add(w)
  const flags = words.slice(at + 1).flatMap(w => (!w.redirect && w.text.startsWith('-') ? [w.text] : []))
  const down = (GREPS.has(verb) && flags.some(f => /^-[A-Za-z]*[rR]/.test(f) || f === '--recursive')) || (LISTS.has(verb) && flags.some(f => /^-r[ecurs]*$/i.test(f)))
  const searches = SEARCHES.has(verb) || down
  const member = g.ctx.role === 'member'
  const reads =
    (READS.has(verb) && !flags.some(f => WRITING_FLAG[verb]?.test(f) === true) && !(AWKS.has(verb) && words.some(w => AWK_WRITES.test(w.text)))) ||
    (member && verb === 'git' && GIT_READS.has(words[gitVerbAt(words, at)]?.text ?? '') && !flags.some(f => GIT_WRITES.test(f)))
  // A string of this command is run by a shell for sure (`shelly`), and read as that shell reads it (`inner`).
  const given = givenTo(words)
  const shelly = given !== undefined
  const inner: Guard = given === undefined || given === 'own' ? { ...g, handed: false } : { ...g, handed: false, shell: given }
  let local = cwd
  let roots = 0
  let flagged = false
  let target: string | undefined

  // A refusal that comes from the text of a script.
  const hinted = (deny: string | undefined): string | undefined => (deny === undefined || shelly || !INTERPRETERS.has(verb) || deny.endsWith(TEXT_HINT) ? deny : deny + TEXT_HINT)

  const lack = member && !prints ? lacking(g, cwd, words, at, prose, ran) : undefined

  if (lack?.deny === LONG_DENY) return { deny: LONG_DENY }

  // For every member, whatever it may do: these settings are not about pushing.
  const settings = member && !prints ? writesSettings(words, prose, !atDesk(g.ctx)) : undefined

  if (lack !== undefined) {
    // No permission opens a setting that is refused anyway, so nothing is kept as a wish.
    if (lack.setting === true && settings !== undefined) return { deny: settings }
    if (g.mark !== undefined) Object.assign(g.mark, { need: lack.need, what: lack.what })

    return { deny: lack.deny }
  }

  if (settings !== undefined) return { deny: settings }
  if (member && endsByName(verb, words.slice(at + 1))) return { deny: KILL_DENY }
  if (member && g.ctx.writes !== undefined && !prints && stashes(words)) return { deny: STASH_DENY }
  // A session a member starts is nobody's seat: no guard, no limit, and its spend is in nobody's books.
  // The two checks of a plugin start none; for the member that changes Crew they have one form (`checksClone`).
  if (member && startsSession(words) && (g.ctx.clone !== undefined || !runsCheck(words))) return { deny: runsCheck(words) ? CHECK_DENY : SESSION_DENY }
  if (member && ran && !prints && setsOwn(words, at, prose)) return { deny: OFFICE_DENY }

  if (depth < MAX_DEPTH) {
    // What the shell itself runs in a text it hands over here.
    for (const run of all.flatMap(w => (w.heredoc === true ? (w.runs ?? []) : []))) {
      const deny = denyScript({ ...g, handed: false }, cwd, run, depth + 1, false, ran)

      if (deny !== undefined) return { deny }
    }

    // What only some shell runs, or no shell where this text is of another language.
    for (const text of all.flatMap(w => w.maybe ?? [])) {
      const deny = denyScript({ ...g, handed: false }, cwd, text, depth + 1, false, false)

      if (deny !== undefined) return { deny }
    }

    // The text itself, and one that comes through a pipe, where it is a script.
    for (const doc of shelly || RUNNERS.has(verb) || g.handed === true ? [...fed, ...all].filter(w => w.heredoc === true || (fed.includes(w) && (shelly || runsPiped(words, at, verb)))) : []) {
      const deny = hinted(denyScript(inner, cwd, doc.text, depth + 1, false, shelly || g.handed === true))

      if (deny !== undefined) return { deny }
    }

    for (const script of ran ? wholeScripts(words, at, verb, g.handed === true && (prints || words[at]?.quoted === true)) : []) {
      const deny = denyScript(inner, cwd, script, depth + 1, false, true)

      if (deny !== undefined) return { deny }
    }
  }

  for (let i = 0; i < words.length; i++) {
    const w = words[i]

    if (w === undefined || w.here === true) continue

    const before = words[i - 1]?.text ?? ''
    const flag = w.text.startsWith('-')
    const arg = i > at && !w.redirect

    // What the shell runs inside a word is judged wherever the word stands. In a text that a shell may never see, which
    // of its quotes are a shell's is a guess: there everything between backticks counts.
    if (depth < MAX_DEPTH) {
      for (const run of ran || shelly ? (w.runs ?? []) : prose.has(w) ? substitutions(w.text, g.shell) : []) {
        const deny = denyScript({ ...g, handed: shelly }, local, run, depth + 1, false, ran || shelly)

        if (deny !== undefined) return { deny }
      }

      for (const run of AWKS.has(verb) ? awkRuns(w.text) : []) {
        const deny = denyScript({ ...g, handed: false, shell: 'sh' }, local, run, depth + 1, false, true)

        if (deny !== undefined) return { deny }
      }
    }

    // Prose is read for nothing else.
    if (prose.has(w)) continue

    // `find` takes its folders before its first flag; what follows are tests and their values.
    const named = arg && !(verb === 'find' && flagged)
    // A folder a search command is given: everything below it is read.
    const root = searches && named && !flag
    // Where a word is a path for sure: after a redirection, as the folder to move to, and for a command that takes
    // files. There a bare name is a path too, and so it is for any command once the line has moved out of the
    // session's folder.
    const sure = w.redirect || root || (arg && (before === '-C' || MOVES.has(verb))) || (named && FILES.has(verb))
    const bare = sure || (arg && cmp(local) !== cmp(g.ctx.cwd))
    // A submanager reads folders of others by their path. A line that stands in one changes it without naming it.
    const enters = g.ctx.lead !== undefined && arg && (before === '-C' || MOVES.has(verb))
    const write = g.feeds === true || (w.redirect ? w.out : !reads || enters)

    // A quoted text with blanks or brackets in it is no single name. No shell expands what stands in quotes; a command of
    // PowerShell's own does, and so may a program that is given nothing but wildcards (`rimraf '.*'`).
    const phrase = w.quoted && /[\s;|&()'"`]/.test(w.text)
    const kept = w.quoted && w.wild !== true && (g.shell !== 'ps' || INTERPRETERS.has(verb))

    if (!(lead && i === 0)) {
      for (const text of w.alt === undefined ? [w.text] : [w.text, w.alt]) {
        for (const piece of pieces(text)) {
          // The command word and what stands before it are found on PATH, not in this folder, unless written as a path.
          // For the manager a bare `crew.json` is the office's own file when the line stands in the office.
          if (!bare && !looksLikePath(piece) && !(!member && arg && OWN_WORD.test(piece))) continue
          // `$s=~s/a/b/`: the sign of a match in Perl, and no home folder of somebody called `s`.
          if ((!ran || phrase) && !(sure && !w.redirect) && (loose(g, piece) || (/^~(?:s|m|y|tr|qr)\//.test(piece) && text.includes(`=${piece}`)))) continue

          // PROTOCOL 9: a member's command that names a folder above a colleague's root would reach into it. A lone
          // root or home is such a folder only where it is a path for sure. The manager's terminal is the boss's
          // own: there only a command that walks down is a search.
          const deny = denyWritten(g, local, piece, { write, search: root || (member && (sure || !lone(piece))), named: true, maybe: !ran, vague: !ran || (kept && (phrase || !nameless(piece))) })

          if (deny !== undefined) return { deny }
        }
      }
    }

    // A quoted string that holds more than one word may be a command line of its own (`bash -c "…"`, `python -c "…"`).
    if (phrase && depth < MAX_DEPTH && !told.has(w)) {
      const deny = hinted(denyScript(inner, local, scriptIn(w, shelly), depth + 1, true, shelly))

      if (deny !== undefined) return { deny }
    }

    if (root) roots++
    if (arg && flag) flagged = true
    if (arg && before === '-C') local = moved(g, local, w.text)
    if (arg && !flag && target === undefined && MOVES.has(verb)) target = w.text
  }

  // A search that is given no folder reads the one it is in (unless it reads another command's output). So may one whose
  // pattern is not known for sure: the word that was judged as its folder may be the pattern.
  if (searches && (roots === 0 || known === undefined) && !piped) {
    const deny = denyWritten(g, local, '.', { write: false, search: true, named: true })

    if (deny !== undefined) return { deny }
  }

  // A bare `cd` goes home.
  if (target === undefined) return { cwd: verb === 'cd' && words.length === at + 1 ? (g.homes[0] ?? cwd) : cwd }

  return { cwd: moved(g, cwd, target) }
}

/** What a bracket interrupts: where the line stood, and the command that goes on behind it, if one does. */
type Scope = { cwd: string; handed: boolean; before: Word[]; fed: Word[]; lead: boolean; piped: boolean }

/** The most words of a command that is still followed behind a `$(…)`: a longer one is no command line anybody typed. */
const MAX_JOINED = 200
/** The longest word that is put together of what stands around several `$(…)`. */
const MAX_GLUED = 400
/** The most programs of the catalog in one command: each of them is asked with all the words behind it. */
const MAX_PROGRAMS = 60
const LONG_DENY = 'The crew guard cannot read a command that long. Put that text into a file first.'

/** Two halves of one word, `$` and `/src`: it holds all that one of them holds. */
function oneWord(last: Word, first: Word): Word {
  const runs = [...(last.runs ?? []), ...(first.runs ?? [])]
  const maybe = [...(last.maybe ?? []), ...(first.maybe ?? [])]
  const mark = (key: 'glob' | 'wild' | 'torn'): Partial<Word> => (last[key] === true || first[key] === true ? { [key]: true } : {})

  return {
    ...last,
    text: `${last.text}()${first.text}`,
    ...(last.alt === undefined && first.alt === undefined ? {} : { alt: `${last.alt ?? last.text}()${first.alt ?? first.text}` }),
    quoted: last.quoted || first.quoted,
    ...mark('glob'),
    ...mark('wild'),
    ...mark('torn'),
    ...(runs.length > 0 ? { runs } : {}),
    ...(maybe.length > 0 ? { maybe } : {}),
    ...(first.rest === undefined ? {} : { rest: first.rest }),
  }
}

/** The words in front of a `$(…)` and those behind it. `glued`: the last of the one and the first of the other are one word: `$` and `/src` are `$()/src`. */
function joined(before: Word[], words: Word[], glued: boolean): Word[] {
  const last = before.at(-1)
  const [first, ...rest] = words

  // A place behind a redirection is no part of the word in front of it: `echo $(date)2>x`.
  if (!glued || last === undefined || first === undefined || first.redirect || first.heredoc === true) return [...before, ...words]

  return [...before.slice(0, -1), oneWord(last, first), ...rest]
}

/**
 * Whether the words behind this command decide what it does to the catalog, so that what a variable holds is put there:
 * `git $V`, `eval "$X"`, `npm $X`. For any other a variable holds a place or a text, judged where it was filled.
 */
function decides(words: Word[]): boolean {
  const verb = programOf(words[verbAt(words)])

  return REMOTE_PROGRAMS.has(verb) || STARTERS.has(verb) || givenTo(words) !== undefined || ['publish', 'push', 'upload', 'deploy'].some(word => needsOf([verb, word], { own: '', sure: true }) !== undefined)
}

/** The command that stands for a program started in brackets: `[Diagnostics.Process]::Start('git', 'push')`. */
const START: Word = { text: 'Start-Process', quoted: false, redirect: false, out: false }

/** Variables whose text a shell, git or a program it starts runs by itself, whoever else prints them. */
const RUN_BY_ITSELF = /^(?:PS[0-4]|R?PROMPT\w*|precmd\w*|BASH_ENV|ENV|\w*EDITOR|\w*PAGER|GIT_\w+|SHELL)$/i

/**
 * The words that fill a variable which the rest of the line uses as text, and as nothing else: `MSG='say why git push is
 * refused'; git commit -m "$MSG"`.
 */
function toldIn(items: Item[], ps: boolean): ReadonlySet<Word> {
  const texts: { name: string; word: Word }[] = []
  const used = new Set<string>()
  const seen = new Set<string>()
  let words: Word[] = []

  if (!items.some(item => !('op' in item) && item.quoted && SETS.test(item.text) && /\s/.test(item.text))) return new Set()

  for (const [k, item] of [...items, { op: ';' }].entries()) {
    if (!('op' in item)) {
      words.push(item)
      continue
    }

    const at = verbAt(words)
    const verb = nameOf(words[at]?.text ?? '')
    // The program that `awk` is given can start others.
    const prose = PRINTS.has(verb) || (words.length === 1 && writtenDown(items, k)) ? new Set(words) : at < words.length && !AWKS.has(verb) ? (proseOf(words, at, verb) ?? new Set<Word>()) : new Set<Word>()

    words.forEach((w, i) => {
      const name = at < words.length ? undefined : (ps ? /^(?:\[[\w.[\]]+\])?\$(\w+)=/ : /^([A-Za-z_]\w*)=/).exec(w.text)?.[1]

      if (name !== undefined && w.quoted && !RUN_BY_ITSELF.test(name)) texts.push({ name: ps ? name.toLowerCase() : name, word: w })

      const read = prose.has(w) ? (w.runs ?? []) : [name === undefined ? w.text : scriptIn(w, false)]

      if (prose.has(w)) for (const [, one = ''] of w.text.matchAll(/\$\{?([A-Za-z_]\w*)/g)) seen.add(ps ? one.toLowerCase() : one)

      // Outside a text any place where the name stands may read it: `${!MSG}`, `${(z)MSG}`, `declare -n x=MSG`.
      for (const text of read) for (const [one] of text.matchAll(/[A-Za-z_]\w*/g)) used.add(ps ? one.toLowerCase() : one)
    })

    words = []
  }

  return new Set(texts.flatMap(({ name, word }) => (seen.has(name) && !used.has(name) ? [word] : [])))
}

/** Commands that read what they are given and can do nothing else, whatever flag they get; `find` and `rg` but for what `DOES_MORE` names. */
const PLAIN = new Set(['cat', 'cmp', 'diff', 'echo', 'egrep', 'fgrep', 'find', 'get-childitem', 'get-content', 'grep', 'head', 'ls', 'pwd', 'rg', 'select-string', 'stat', 'tail', 'wc'])
/** What makes `find` run, delete or write something, and `rg` start a program. */
const DOES_MORE = /-(?:exec|ok|delete|fprint|fls|-pre|-hostname-bin)/i

/**
 * Whether a line does nothing but read, and is so plain that there is no second way to read it: known commands, one after
 * the other or one into the next. Asked of a submanager, which reads folders of others by their path: in any other line a
 * path that is only named may be changed by what another command makes of it (`find … | xargs rm`, `rm $(ls …)`). What is
 * refused by this it reads with Claude's own tools.
 */
function onlyReads(text: string): boolean {
  const line = text.replace(/ 2>(?:\/dev\/null|&1)(?=\s|$)/g, '')
  const parts = line.split(line.includes('"') ? '"' : "'")
  // A quoted text is a word of its own: glued to another one it is half of a word (`--ex"ec"`). Two kinds of quotes, or one
  // that is not closed, can be read in more than one way; PowerShell takes curly ones for quotes too.
  // A wildcard outside of quotes can become any name that lies in the folder, a flag too.
  const whole = parts.every((part, at) => at % 2 === 1 || (!/[*?[]/.test(part) && (at === 0 || part === '' || /^[\s|&;]/.test(part)) && (at === parts.length - 1 || /\s$/.test(part))))

  if (!whole || parts.length % 2 === 0 || (line.includes('"') && line.includes("'")) || /[$`<>(){}\\#!\r\n\u2018-\u201f]/.test(line) || DOES_MORE.test(line)) return false

  return parts
    .map((part, at) => (at % 2 === 0 ? part : 'x'))
    .join('')
    .split(/&&|\|\||[|&;]/)
    .every(part => PLAIN.has((part.trim().split(/\s/)[0] ?? '').toLowerCase()))
}

// `ran`: the text is run by a shell for sure (the command itself, a script fed to a shell), so every word in it that
// can be a path is one, and a name pattern the guard cannot expand is refused. A text that is only maybe a command line
// (`python -c "print(open(x))"`) is full of brackets that are no pattern, and of slashes that are no path (`loose`).
function denyScript(guard: Guard, base: string, text: string, depth: number, quoted: boolean, ran: boolean): string | undefined {
  const g: Guard = guard.feeds === undefined && guard.ctx.lead !== undefined ? { ...guard, feeds: !onlyReads(text) } : guard
  let pattern = false
  let torn = false
  let rest: string | undefined

  const spent = { chars: 0 }

  for (const { items: typed, as } of readings(text, g.shell, ran)) {
    const ps = as === 'ps'
    // What a line fills and looks up itself matters for what a member may do, and only where a shell runs it.
    const fills = ran && as !== 'cmd' && g.ctx.role === 'member'
    const items = fills ? lookedUp(typed, ps, run => cutSh(run, true)) : typed
    const held = fills ? heldIn(items, ps, run => cutSh(run, true)) : NO_VARS
    // What is printed matters where something else gets it: `echo "$CMD" | sh`.
    const hands = items.some(item => 'op' in item && (item.op === '|' || item.op === '('))
    const asks: Asks = {
      rest: line => decides(line) || (hands && PRINTS.has(programOf(line[verbAt(line)]))),
      // Of the remote programs the words as they stand need the most already.
      unset: line => decides(line) && !REMOTE_PROGRAMS.has(programOf(line[verbAt(line)])),
    }
    const told = fills ? toldIn(items, ps) : new Set<Word>()

    for (const item of items) {
      if ('op' in item) continue
      if (item.glob === true) pattern = true
      if (item.torn === true) torn = true

      rest ??= item.rest
    }

    // PowerShell runs a here-string from a variable or out of brackets just as well (`$s = @'…'@; iex $s`,
    // `[scriptblock]::Create(@'…'@)`): where such a word stands in the line, every one of them is a script.
    const scripts = items.some(item => !('op' in item) && item.heredoc !== true && /^(?:iex|invoke-expression)$|scriptblock/i.test(item.text)) && items.some(item => !('op' in item) && item.here === true)
    const scopes: Scope[] = []
    let handed = g.handed === true || scripts
    let cwd = base
    let words: Word[] = []
    let fed: Word[] = []
    let lead = quoted
    let piped = false
    // The words of a command that goes on behind a `$(…)`: `git -C $(pwd) push`. `glued`: so does the last of them.
    let before: Word[] = []
    let glued = false
    // The command before this one was `kill … $` and a `(` followed: this one is what it looks the pids up with.
    let lookup = false
    // The command before this one hands its texts to a shell, and the last of them stands in the brackets that follow.
    let gives = false
    // `[Diagnostics.Process]::Start(…)`: what stands in the brackets are the program and its words.
    let starts = false
    // What the commands so far have printed, for a block whose output goes on: `{ echo npm publish; } | sh`.
    const said: string[] = []

    for (const [k, item] of [...items, { op: ';' }].entries()) {
      if (!('op' in item)) {
        words.push(item)
        continue
      }

      const whole = joined(before, starts ? [START, ...words.flatMap(w => w.parts?.map(text => ({ ...w, text })) ?? [w])] : words, glued)
      const line = ran && !ps ? undashed(whole) : whole
      const cut = item.op === '(' && (line.at(-1)?.text ?? '').endsWith('$')
      const goesOn = cut && line.length < MAX_JOINED && (line.at(-1)?.text.length ?? 0) < MAX_GLUED

      starts = false

      if (cut && !goesOn && ran && g.ctx.role === 'member' && line.some(w => REMOTE_PROGRAMS.has(nameOf(w.text)))) return LONG_DENY

      const left = goesOn ? { before: line, fed, lead, piped } : { before: [], fed: [], lead: false, piped: false }

      if (line.length > 0) {
        const verb = nameOf(line[verbAt(line)]?.text ?? '')

        // `kill $(pgrep node)` is pkill in two words (see `endsByName`).
        if (lookup && g.ctx.role === 'member' && (verb === 'pgrep' || verb === 'pidof')) return KILL_DENY

        const ways = fillings(line, verbAt(line), held, ps, spent, asks, k - 1)

        if (ways === undefined) return LONG_DENY

        let to = cwd

        // One that goes on is judged where it is first cut, and as a whole where it ends.
        for (const way of goesOn && before.length > 0 ? [] : ways) {
          const result = judge({ ...g, handed, cut: goesOn }, cwd, way, fed, depth, lead, piped, ran, ran && way.length === 1 && writtenDown(items, k) ? new Set(way) : told)

          if ('deny' in result) return result.deny
          if (way === ways[0]) to = result.cwd
        }

        const front = line[verbAt(line)]
        const says = PRINTS.has(verb) || (ps && front?.quoted === true && front.here !== true)

        const prints = says && hands ? ways.flatMap(way => wholeScripts(way, verbAt(way), verb, true)).join('\n') : ''

        // What a pipe hands on: the text that is printed in front of it, or the heredocs of all the commands there. Behind
        // a block that is what any command so far has printed: `if true; then echo npm publish; fi | sh`.
        if (says && item.op !== '|') said.push(prints)

        fed = item.op !== '|' ? [] : says ? [{ ...START, text: prints }] : /^(?:fi|done|esac)$/.test(verb) ? [{ ...START, text: said.join('\n') }] : [...fed, ...line.filter(w => w.heredoc === true)]
        lookup = goesOn && verb === 'kill'
        gives = goesOn && (givenTo(line) !== undefined || SOURCES.has(line[verbAt(line)]?.text ?? '') || /(?:scriptblock\]::create|\.invokescript|\.newscriptblock)\$$/i.test(line.at(-1)?.text ?? ''))
        cwd = to
        words = []
        lead = false
      } else if (item.op === '|' && said.length > 0) {
        fed = [{ ...START, text: said.join('\n') }]
      }

      piped = item.op === '|'
      before = []

      // A subshell's `cd` ends with it. What it prints goes to a shell in `bash <(…)` and `iex (…)`.
      if (item.op === '(') {
        scopes.push({ ...left, cwd, handed })
        handed ||= gives
        starts = /process\]::start\$$/i.test(line.at(-1)?.text ?? '')
      }

      if (item.op === ')') ({ cwd, handed, before, fed, lead, piped } = scopes.pop() ?? { cwd, handed, before, fed, lead, piped })

      glued = 'glued' in item
      gives = false
    }
  }

  // Asked last, after every reading, so a command that is refused for a plainer reason says that one.
  if (!ran || g.ctx.role !== 'member') return undefined

  // No shell runs a line with a quote that nothing closes, so it does not matter or was misread here: what stands behind
  // the quote is judged as commands.
  const deny = rest === undefined || depth >= MAX_DEPTH ? undefined : denyScript({ ...g, handed: false }, base, rest, depth + 1, false, true)

  // Behind a quote that two shells read in two ways, one of them may run what the other prints. And a name pattern the
  // guard cannot expand could name anything: a member spells its paths out.
  return deny ?? (torn ? QUOTE_DENY : pattern ? GLOB_DENY : undefined)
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

  for (const item of readings(text, shell, true).flatMap(({ items }) => [...items, { op: ';' }])) {
    if (!('op' in item)) {
      words.push(item)
      continue
    }

    const plain = words.filter(w => w.heredoc !== true)
    // What the shell runs inside a word or a heredoc is a command of its own.
    const inside = words.flatMap(w => w.runs ?? [])

    words = []

    if (inside.some(run => depth >= MAX_DEPTH || scriptChanges(run, shell, depth + 1))) return true
    if (plain.length === 0) continue

    const at = verbAt(plain)
    const verb = nameOf(plain[at]?.text ?? '')
    const flags = plain.slice(at + 1).flatMap(w => (!w.redirect && w.text.startsWith('-') ? [w.text] : []))

    if (!READS.has(verb) || flags.some(f => WRITING_FLAG[verb]?.test(f) === true)) return true
    // A reader whose output is written to a file made that file. A stream sent nowhere or into another stream is none.
    if (plain.some(w => w.redirect && w.out && w.text !== '/dev/null' && !/^&\d*-?$/.test(w.text))) return true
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
 * Why a call is refused: the text its model reads, and what of the catalog would have opened it (PROTOCOL 19), where
 * anything would. `what`: the call as it is told and kept (`gh pr create`), never a word that can hold a secret.
 */
export type Refusal = { deny: string; need?: Need; what?: string }

/** The tools that read what an MCP server offers besides its tools; the server stands in an argument. */
const RESOURCE_TOOLS = /^(?:Read|List)McpResources?(?:Dir)?(?:Tool)?$/

/** A name another session's model typed, as it is shown and kept. */
function shownName(name: string): string {
  return oneLine(name, 80).replace(/"/g, "'")
}

function notAssigned(kind: 'skill' | 'mcp', name: string): Refusal {
  const shown = shownName(name)

  return { deny: `The ${kind === 'skill' ? 'skill' : 'MCP server'} "${shown}" is not assigned to you. Go on without it, and say in your report that you need it.`, need: `${kind}:${shown}`, what: shown }
}

/**
 * A member's call of something that was not given to it (PROTOCOL 19): a tool that belongs to a permission, a skill, a
 * server's tool. The engine is not offered most of them either (`toolsOf`, the kit); this holds in a window, for what was
 * taken away while a session runs, and for a server that a repository's own file starts. Of the two servers whose tools
 * publish what `gh` and `az` do, each tool is held to the same permissions (`GuardCtx.hosts`).
 */
function unassigned(ctx: GuardCtx, tool: string, input: Record<string, unknown>): Refusal | undefined {
  const rights = rightsIn(ctx)
  const held = TOOL_IDS.find(id => permissionOf(id).tools.includes(tool))

  if (held !== undefined && !rights.may[held]) return lackOf(held, tool)

  if (tool === 'Skill') {
    const name = (textOf(input.skill) ?? textOf(input.command) ?? textOf(input.name) ?? '').replace(/^\//, '')

    return mayUseSkill(rights, name) ? undefined : notAssigned('skill', name)
  }

  if (RESOURCE_TOOLS.test(tool)) {
    const server = textOf(input.server)

    return server === undefined || mayUseServer(rights, server) ? undefined : notAssigned('mcp', server)
  }

  if (!tool.startsWith('mcp__')) return undefined
  if (serverOfTool(rights, tool) === undefined) return notAssigned('mcp', serverInTool(tool) ?? tool.slice('mcp__'.length))

  const rest = tool.slice('mcp__'.length)
  const host = Object.keys(ctx.hosts ?? {})
    .filter(key => rest.startsWith(`${key}__`))
    .sort((a, b) => b.length - a.length)[0]
  const missing = host === undefined ? undefined : toolNeeds(rest.slice(host.length + 2), input).find(id => !rights.may[id] && !(id === 'push' && rights.may['push-any']))

  if (missing === undefined) return undefined

  const lack = lackOf(missing, shownName(tool))

  return missing === 'issues' && rights.may.pr && ctx.hosts?.[host ?? ''] === 'GitHub' && /comment/i.test(tool) ? { ...lack, deny: lack.deny + PULL_COMMENT } : lack
}

/**
 * The boss gave this member exactly this (PROTOCOL 19), so Claude Code's own check need not be asked: nobody sits at a
 * member's run to say yes. False for whatever is more than what was given, and whenever in doubt: then the engine judges,
 * as it always did. Safe by itself: what this guard refuses is never granted.
 *
 * An assigned skill; a tool of an assigned server; the web tools of a member that did not have them from the start (what
 * it had stays the engine's to judge); a line of a known shape that does something on the remote side (src/core/shapes.ts).
 */
export function granted(ctx: GuardCtx, tool: string, input: Record<string, unknown>): boolean {
  if (ctx.role !== 'member' || ctx.rights === undefined || tool.startsWith(CREW_TOOLS) || judgeTool(ctx, tool, input) !== undefined) return false
  if (tool === 'Skill' || tool.startsWith('mcp__')) return true
  if (tool === 'WebSearch' || tool === 'WebFetch') return !startRights(ctx.lead === undefined ? (ctx.start ?? 'service') : 'sub').may.web
  if ((tool !== 'Bash' && tool !== 'PowerShell') || typeof input.command !== 'string' || !REMOTE_IDS.some(id => ctx.rights?.may[id])) return false

  // At a desk of its own a member sets what it likes in a repository it made there, also what git starts.
  const home = atDesk(ctx) ? undefined : (ctx.writes?.[0] ?? ctx.ownRoot)

  if (ctx.cwd === '' || home === undefined) return false

  const g = guardOf(ctx)
  const top = (base: string, path: string): string | undefined => {
    const all = meanings(g, base, path)

    return all.length > 0 && all.every(abs => cmp(abs) === cmp(home)) ? home : undefined
  }

  return knownLine(input.command, tool === 'Bash' ? 'sh' : 'ps', { cwd: ctx.cwd, own: ownBranches(ctx), top, inside: (base, path) => g.zones.some(zone => zone.kind === 'own') && isOwn(g, base, path) })
}

/**
 * One entry point for the `tool.call` hook. `real` maps a path (as `toolPaths` gives it) to its link-resolved form when
 * the caller resolved it (file tools): both forms are then judged. Member: every tool, a `command` argument by the
 * command rules and every path argument by the path rule. Manager: member roots unless readRepos, no write to the
 * office's own files in any turn, and in a mail turn only the crew tools (`mcp__crew__*`) and Read/Glob/Grep/Edit/Write
 * inside the office pass. `SendMessage` whose `to` is a crew session name → deny.
 */
export function guardTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): string | undefined {
  return judgeTool(ctx, tool, input, real)?.deny
}

/** `guardTool` with what the refusal was for. */
export function judgeTool(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real?: Record<string, string>): Refusal | undefined {
  const lack = tool === 'SendMessage' || tool.startsWith(CREW_TOOLS) || ctx.role !== 'member' ? undefined : unassigned(ctx, tool, input)

  if (lack !== undefined) return lack

  const mark: NonNullable<Guard['mark']> = {}
  const deny = denyCall(ctx, tool, input, real, mark)

  return deny === undefined ? undefined : { deny, ...(mark.need === undefined ? {} : { need: mark.need }), ...(mark.what === undefined ? {} : { what: mark.what }) }
}

/** The places and the commands of one call: everything of the guard that is not a matter of what is assigned. */
function denyCall(ctx: GuardCtx, tool: string, input: Record<string, unknown>, real: Record<string, string> | undefined, mark: NonNullable<Guard['mark']>): string | undefined {
  const send = tool === 'SendMessage' ? denySend(ctx, input.to) : undefined

  if (send !== undefined) return send
  if (tool.startsWith(CREW_TOOLS)) return undefined

  // PROTOCOL 6: mail may not borrow the boss's authority; a turn it started has the crew tools and the office.
  const mail = ctx.role === 'manager' && ctx.mailTurn

  if (mail && !MAIL_TOOLS.has(tool)) return MAIL_DENY

  const g: Guard = { ...guardOf(ctx, tool === 'Bash' ? 'sh' : tool === 'PowerShell' ? 'ps' : undefined), mark }

  if ((tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string' && checksClone(g, input.command)) return undefined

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
