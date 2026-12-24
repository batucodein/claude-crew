// The lines of a shell that a member may run without Claude Code's own check, because the boss gave it exactly that
// (PROTOCOL 19): a positive list of shapes. Pure. Asked only for a line in which src/core/guard.ts found nothing, but
// safe by itself as far as words can tell: whatever is not on the list is no yes, and the engine judges it as before.
//
// Why so narrow: a line that begins with a harmless command can run a program (`git -c diff.external=…`, `PATH=./bin
// gh …`), send a file (`--body-file ~/.ssh/id_rsa`, `--body "$(cat …)"`, `az … --description @file`) or write to
// somebody else's repository (`-R`). So a line passes only when every character of it is one of these:
// - commands one after another (`&&`, `;`, a new line), each one a `cd` to the top of the member's own repository, plain
//   local work with git there, or a command of the tables below, at least one of them of the remote side. Only there: a
//   folder below it may hold a repository of its own, whose settings name programs for git to start;
// - words of plain letters, quoted text without anything a shell expands, and the one way to hand over a long text:
//   `"$(cat <<'EOF' … EOF)"`, in PowerShell `@' … '@`;
// - flags that stand in the table of that command. None of them reads a file: a link in the repository may lead anywhere.
// No variable is set or read, no wrapper, no file is written. Behind a command may stand `2>&1` alone, and the one pipe
// that only shortens what is printed: `| tail -5`.

import { flagTable, needsOf, PUSH_WIDE, readFlags, remoteName } from './remote'
import type { FlagsRead, FlagTable } from './remote'

/** Where a line is typed. `top`: the place `path` stands for from the folder `base`, when it is the top of the member's own repository. `inside`: it lies in it. */
export type Place = { cwd: string; own: string; top: (base: string, path: string) => string | undefined; inside: (base: string, path: string) => boolean }

// ---------------------------------------------------------------------------------------------------------------
// The words of a line
// ---------------------------------------------------------------------------------------------------------------

/** What an unquoted word may hold: nothing a shell expands or cuts at. */
const BARE = { sh: /[\w.,:/@%+=-]/, ps: /[\w.,:/\\+=-]/ }
/**
 * An unquoted word that PowerShell hands on as it stands. It cuts one with a single dash at its first dot
 * (`-fversion=1.2`). A comma is a list to it, which it writes out again: `title,body` arrives as typed, `010,1` or `1kb,x`
 * does not everywhere.
 */
const PS_BARE = /^(?!-[A-Za-z_][^:.]*\.)[^,]*$|^(?:--[a-z][a-z-]*=)?(?:[A-Za-z][\w-]*|0|[1-9]\d{0,8})(?:,(?:[A-Za-z][\w-]*|0|[1-9]\d{0,8}))+$/
/** The one pipe, up to where the next command begins. */
const SHORTENS = {
  sh: /^\|[ \t]*(?:head|tail)(?:[ \t]+-(?:n[ \t]*)?\d{1,4})?[ \t]*(?=;|\n|&&|$)/,
  ps: /^\|[ \t]*Select-Object[ \t]+-(?:First|Last)[ \t]+\d{1,4}[ \t]*(?=;|\r?\n|&&|$)/i,
}
/** The one substitution: `cat` with a text whose mark is quoted, so nothing in it is run. The mark stands alone in its line: with the bracket right behind it, it ends the text for bash and not for zsh. */
const TEXT_DOC = /^\$\(cat <<(['"])([A-Za-z_]\w*)\1\n([\s\S]*?)\n\2\n[ \t]*\)/

/**
 * The commands of a line as lists of words, quotes taken off. Undefined for a line that holds anything else than plain
 * words, quoted text and what stands between commands: not a judgement, only "not known here".
 */
function commandsOf(line: string, shell: 'sh' | 'ps'): string[][] | undefined {
  // No white space but blanks, tabs and line ends: a no-break space is part of a word for one shell and a blank for the
  // other. A carriage return is an ordinary character for a POSIX shell, so a line with one runs something else than it
  // looks like. In PowerShell it ends a line together with the line feed, and stays in a text.
  const src = line
  const commands: string[][] = [[]]
  let word: string | undefined
  // The part of the word that stands in no quotes, and whether the word began with one.
  let bare = ''
  let whole = false
  let i = 0

  if (shell === 'sh' ? src.includes('\r') : /\r(?!\n)/.test(src)) return undefined

  const flush = (): boolean => {
    const typed = word

    // Expanded where it begins a word: `~` is not in the list at all, `=name` is a program's path in zsh, `@name` a
    // variable in PowerShell.
    if (bare.startsWith('=') || (shell === 'ps' && (!PS_BARE.test(bare) || typed === ''))) return false
    if (typed !== undefined) commands.at(-1)?.push(typed)

    word = undefined
    bare = ''
    whole = false

    return true
  }

  /** Before a quote. To PowerShell a dot in front of one is a word of its own (`.'number'`). */
  const quotes = (): boolean => {
    whole ||= word === undefined

    return shell === 'sh' || word !== '.'
  }

  while (i < src.length) {
    const c = src.charAt(i)

    if (shell === 'sh' && c === '\\' && src.charAt(i + 1) === '\n') {
      i += 2
    } else if (shell === 'ps' && c === '`' && /^\r?\n/.test(src.slice(i + 1, i + 3)) && word === undefined) {
      // Behind a blank only: right behind a word it puts the line end into the word.
      i += src.charAt(i + 1) === '\r' ? 3 : 2
    } else if (c === ' ' || c === '\t' || c === '\r') {
      if (!flush()) return undefined

      i++
    } else if (c === ';' || c === '\n' || src.startsWith('&&', i)) {
      if (!flush()) return undefined

      commands.push([])
      i += c === '&' ? 2 : 1
    } else if (word === undefined && commands.at(-1)?.length !== 0 && /^2>&1(?=[ \t\r\n;]|&&|$)/.test(src.slice(i, i + 6))) {
      i += 4
    } else if (c === '|') {
      const end = SHORTENS[shell].exec(src.slice(i))

      // Not behind a `cd`: that one moves a shell of its own, and what follows stays where it was.
      if (end === null || !flush() || !['git', 'gh', 'az'].includes(commands.at(-1)?.[0] ?? '')) return undefined

      i += end[0].length
    } else if (shell === 'ps' && word === undefined && src.startsWith("@'", i)) {
      const found = /^@'[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?'@/.exec(src.slice(i))

      if (found === null || !plainText(found[1] ?? '', shell)) return undefined

      word = found[1] ?? ''
      whole = true
      i += found[0].length
    } else if (shell === 'ps' && word === undefined && src.startsWith('@"', i)) {
      // With nothing in it that PowerShell expands it is the same text.
      const found = /^@"[ \t]*\r?\n(?:([^$`]*?)\r?\n)?"@/.exec(src.slice(i))

      if (found === null || !plainText(found[1] ?? '', shell)) return undefined

      word = found[1] ?? ''
      whole = true
      i += found[0].length
    } else if (whole && shell === 'ps') {
      // A word that begins with a quote ends with it: what is glued behind is a new one (`'x'--approve`).
      return undefined
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1)
      const text = src.slice(i + 1, end)

      // Two quotes are one to PowerShell, and two words glued to one for the others: neither is needed.
      if (end < 0 || src.charAt(end + 1) === "'" || !plainText(text, shell)) return undefined

      if (!quotes()) return undefined

      word = (word ?? '') + text
      i = end + 1
    } else if (c === '"') {
      const doc = shell === 'sh' ? TEXT_DOC.exec(src.slice(i + 1)) : null

      if (doc !== null && word === undefined && src.charAt(i + 1 + doc[0].length) === '"') {
        const end = i + doc[0].length

        // A line of the text that is its mark ends it there: what follows is commands. That bash also takes a `\` at the
        // end of a line for one that goes on, the mark with it.
        if (doc[3]?.split('\n').some(one => one === doc[2] || one.endsWith('\\')) === true || spreads(doc[3] ?? '') || ![true, false].every(comments => [end, -1].includes(oldEnd(src, i + 3, comments)))) return undefined

        word = doc[3] ?? ''
        i += doc[0].length + 2
        continue
      }

      const found = (shell === 'sh' ? /^"((?:[^"\\$`]|\\["\\$`])*)"(?!")/ : /^"([^"$`]*)"(?!")/).exec(src.slice(i))

      if (found === null || !plainText(found[1] ?? '', shell)) return undefined

      if (!quotes()) return undefined

      word = (word ?? '') + (found[1] ?? '').replace(/\\(["\\$`])/g, shell === 'sh' ? '$1' : '\\$1')
      i += found[0].length
    } else if (BARE[shell].test(c) || (shell === 'ps' && c === '@' && /\w$/.test(bare))) {
      // Inside a word PowerShell takes `@` as it is: `--reviewers ada@example.com`.
      word = (word ?? '') + c
      bare += c
      i++
    } else if (shell === 'sh' && /^\{(?:owner|repo)\}/.test(src.slice(i, i + 7))) {
      // `gh api repos/{owner}/{repo}/…`: `gh` itself puts the repository in, and no shell reads one word in braces.
      const name = src.startsWith('{owner}', i) ? '{owner}' : '{repo}'

      word = (word ?? '') + name
      bare += name
      i += name.length
    } else {
      return undefined
    }
  }

  return flush() ? commands.filter(words => words.length > 0) : undefined
}

/**
 * bash 3.2 takes a `"` in such a text for the end of the quotes around it, and then makes several words of a `{a,b}` or a
 * `{1..3}`: of `"{a,b}"`, where the group stands outside for it, and not of `{"id": 1, "state": "open"}`.
 */
function spreads(text: string): boolean {
  // Whether this place stands between quotes for bash 3.2, as the first one does.
  let inside = true
  // The groups that are open outside them, and whether each has a comma or two dots of its own.
  const open: boolean[] = []

  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i)

    if (c === '\\') i++
    else if (c === '"') inside = !inside
    else if (inside) continue
    else if (c === "'") {
      const end = text.indexOf("'", i + 1)

      if (end < 0) return true

      i = end
    } else if (c === '{') open.push(false)
    else if (open.length > 0 && (c === ',' || text.startsWith('..', i))) open[open.length - 1] = true
    else if (c === '}' && open.pop() === true) return true
  }

  return false
}

/**
 * Where bash 3.2, which macOS still brings, ends the `$(…)` whose text begins at `from`; -1 when it finds no end and so
 * runs nothing of the line. It does not know that a heredoc stands in it: watched, the text `see b ) $(git push)` ended
 * at its bracket, and the push was run. `comments`: a `#` hides the rest of its line.
 */
function oldEnd(src: string, from: number, comments: boolean, nest = 0): number {
  let open = 1

  for (let i = from; i < src.length; i++) {
    const c = src.charAt(i)

    if (c === '\\') {
      i++
    } else if (comments && c === '#' && /\s/.test(src.charAt(i - 1))) {
      const end = src.indexOf('\n', i)

      if (end < 0) return -1

      i = end
    } else if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src.charAt(i) !== c; i++) {
        if (c !== "'" && src.charAt(i) === '\\') i++
        else if (c === '"' && src.startsWith('$(', i)) {
          // Deeper than anybody types: no end that is known here.
          const end = nest > 8 ? -2 : oldEnd(src, i + 2, comments, nest + 1)

          if (end < 0) return end

          i = end
        }
      }

      if (i >= src.length) return -1
    } else if (c === '(') {
      open++
    } else if (c === ')' && --open === 0) {
      return i
    }
  }

  return -1
}

/**
 * Quoted text that reaches the program as it stands. PowerShell takes the curly quotes of a text editor for quotes, and
 * hands a `"` inside a word to a program without marking it, so that the rest of the text becomes words of its own.
 */
function plainText(text: string, shell: 'sh' | 'ps'): boolean {
  return !/[\0\p{Cs}]/u.test(text) && (shell === 'sh' || !/["\u2018-\u201e]/.test(text))
}

/**
 * Words that `cmd` leaves as they are: on Windows `az` is a batch file, and PowerShell hands it its words through `cmd`,
 * which reads `&`, `|`, `%NAME%` and round brackets in them as its own. It puts quotes only around a word with a space in
 * it: there a round bracket is a sign like any other (`fix(orders): retry`).
 */
const BATCH = /^[\p{L}\p{N} _.,:;/\\@+=#'?*[\]{}-]*$/u
const BATCH_QUOTED = /^(?=.* )[\p{L}\p{N} _.,:;/\\@+=#'?*[\]{}()-]*$/u

/** The words reach the program as they stand here. One without a space is asked of every program: others come as batch files too, put there by a version manager. */
function reaches(program: string, args: readonly string[], shell: 'sh' | 'ps'): boolean {
  // A backslash at the end of a word with a blank in it takes the closing quote with it in an older PowerShell.
  return shell === 'sh' || args.every(word => !(word.endsWith('\\') && /\s/.test(word)) && (BATCH.test(word) || BATCH_QUOTED.test(word) || (program !== 'az' && /\s/.test(word))))
}

// ---------------------------------------------------------------------------------------------------------------
// git
// ---------------------------------------------------------------------------------------------------------------

/** The local commands a line may hold beside the remote one. No flag of theirs starts a program or writes a file. */
const LOOK = 'oneline stat shortstat numstat name-only name-status patch:p no-patch:s graph decorate all:a reverse no-merges merges first-parent abbrev-commit cached staged check max-count:n= format= pretty= since= until= author= grep= unified:U= no-color'
const GIT: Readonly<Record<string, FlagTable>> = {
  status: flagTable('short:s branch:b long untracked-files porcelain'),
  log: flagTable(LOOK),
  diff: flagTable(LOOK),
  show: flagTable(LOOK),
  add: flagTable('all:A update:u verbose:v intent-to-add:N'),
  commit: flagTable('message:m= all:a amend no-edit quiet:q signoff:s allow-empty'),
  tag: flagTable('annotate:a message:m= list:l'),
  switch: flagTable('create:c= quiet:q'),
  branch: flagTable('show-current all:a remotes:r verbose:v list'),
}
const REF = /^[A-Za-z0-9_@][\w./@^~:+-]*$/

/** A plain word of a git command: a branch, a commit, a range, or a file in the member's own folder. */
function plainRef(word: string, at: Place): boolean {
  if (/^(?:[\\/~]|[A-Za-z]:[\\/])|(?:^|[\\/:])\.\.(?:[\\/]|$)/.test(word)) return at.inside(at.cwd, word) && !word.includes(':/')

  return word === '.' || REF.test(word) || /^\.{0,2}[\w][\w. /\\@+-]*$/.test(word) || /^\.[\\/]/.test(word)
}

function gitLine(args: readonly string[], at: Place): 'local' | 'remote' | undefined {
  let from = 0

  for (; args[from]?.startsWith('-') === true; from++) {
    if (args[from] === '--no-pager') continue
    if (args[from] !== '-C' || at.top(at.cwd, args[++from] ?? '') === undefined) return undefined
  }

  const [verb = '', ...rest] = args.slice(from)

  if (verb === 'push') {
    const asked = needsOf(['git', 'push', ...rest], { own: at.own, sure: true })
    const targets = rest.filter(word => !word.startsWith('-'))

    if (asked?.needs.every(id => id === 'push') === true) return 'remote'

    // For a member that may push anywhere, which the guard has asked: the flags are the ones of the list, and it goes to
    // a remote by its name.
    return rest.every(word => !word.startsWith('-') || PUSH_WIDE.has(word) || /^(?:-u|--set-upstream|-q|--quiet|-v|--verbose|--porcelain|--progress|-n|--dry-run)$/.test(word)) && (targets.length === 0 || remoteName(targets[0])) && targets.slice(1).every(target => /^\+?(?:[\w@][\w./@^~-]*)?(?::[\w][\w./-]*)?$/.test(target)) ? 'remote' : undefined
  }

  const known = Object.hasOwn(GIT, verb) ? GIT[verb] : undefined

  if (known === undefined) return undefined

  // `git log -5`, `--porcelain=v2`, `-uno`: values that are part of the word. Behind `-m` such a word is a message.
  const read = readFlags(rest.filter(word => !/^(?:-\d+|--porcelain=v[12]|--untracked-files=\w+|-u(?:no|all|normal))$/.test(word) || verb === 'commit' || verb === 'tag'), known)

  if (read.odd || read.flags.some(flag => flag.name === 'create' && !REF.test(flag.value))) return undefined
  if (!read.plain.every(word => plainRef(word, at))) return undefined

  return 'local'
}

// ---------------------------------------------------------------------------------------------------------------
// gh
// ---------------------------------------------------------------------------------------------------------------

/** What stands behind the verb: nothing, the number of an issue, the one of a run, a pull request by its number or the branch it comes from, a name, or one call of `gh api`. */
type Plain = 'none' | 'number' | 'run' | 'pick' | 'name'

const SHOWS = 'json= jq:q%'
const LISTS = `${SHOWS} limit:L= state:s= label:l= author:A= assignee:a= search:S=`
/**
 * The commands of `gh` with every flag that may stand there. Left out on purpose: `-R`, `--web`, `--editor`, `--admin`,
 * `--template`, `--recover`, the flags that name a file, whatever deletes but the branch of a merged pull request, and
 * `pr checkout`, which puts a stranger's files into the folder. The number of a run and of a job goes into the address
 * of the call as it was typed, so nothing but digits is one.
 */
const GH: ReadonlyMap<string, { flags: FlagTable; plain: Plain }> = new Map(
  (
    [
      ['pr view', `${SHOWS} comments:c`, 'pick'],
      ['pr list', `${LISTS} base:B= head:H= draft:d app=`, 'none'],
      ['pr status', `${SHOWS} conflict-status:c`, 'none'],
      ['pr diff', 'color= name-only patch exclude:e=', 'pick'],
      ['pr checks', `${SHOWS} required watch fail-fast interval:i=`, 'pick'],
      ['pr create', 'title:t= body:b= base:B# head:H# draft:d fill:f fill-first fill-verbose label:l= reviewer:r= assignee:a= milestone:m= no-maintainer-edit dry-run', 'none'],
      ['pr edit', 'title:t= body:b= base:B# add-label= remove-label= add-reviewer= remove-reviewer= add-assignee= remove-assignee= milestone:m= remove-milestone', 'pick'],
      ['pr comment', 'body:b= edit-last create-if-none', 'pick'],
      ['pr review', 'comment:c request-changes:r approve:a body:b=', 'pick'],
      ['pr ready', 'undo', 'pick'],
      ['pr close', 'comment:c=', 'pick'],
      ['pr reopen', 'comment:c=', 'pick'],
      ['pr update-branch', 'rebase', 'pick'],
      ['pr merge', 'squash:s merge:m rebase:r auto disable-auto delete-branch:d subject:t= body:b= match-head-commit=', 'pick'],
      ['issue view', `${SHOWS} comments:c`, 'number'],
      ['issue list', `${LISTS} milestone:m= mention= app=`, 'none'],
      ['issue status', SHOWS, 'none'],
      ['issue create', 'title:t= body:b= label:l= assignee:a= milestone:m=', 'none'],
      ['issue edit', 'title:t= body:b= add-label= remove-label= add-assignee= remove-assignee= milestone:m= remove-milestone', 'number'],
      ['issue comment', 'body:b= edit-last create-if-none', 'number'],
      ['issue close', 'comment:c= reason:r= duplicate-of=', 'number'],
      ['issue reopen', 'comment:c=', 'number'],
      ['label list', `${SHOWS} limit:L= search:S= sort= order=`, 'none'],
      ['label create', 'color:c= description:d=', 'name'],
      ['run list', `${SHOWS} limit:L= status:s= workflow:w= branch:b= event:e= user:u= commit:c= created= all:a`, 'none'],
      ['run view', `${SHOWS} log log-failed job:j+ attempt:a+ exit-status verbose:v`, 'run'],
      ['run watch', 'interval:i= exit-status compact', 'run'],
      ['run rerun', 'failed job:j+ debug:d', 'run'],
      ['run cancel', '', 'run'],
      ['workflow list', `${SHOWS} limit:L= all:a`, 'none'],
      ['workflow view', 'ref:r# yaml:y', 'name'],
      ['workflow run', 'ref:r# raw-field:f=', 'name'],
      ['release list', `${SHOWS} limit:L= order:O= exclude-drafts exclude-pre-releases`, 'none'],
      ['release view', SHOWS, 'name'],
      ['release create', 'title:t= notes:n= target# draft:d prerelease:p generate-notes latest verify-tag', 'name'],
      ['repo view', `${SHOWS} branch:b#`, 'none'],
      ['auth status', 'active:a', 'none'],
      ['api', 'method:X= raw-field:f= paginate slurp jq:q%', 'name'],
    ] as const
  ).map(([name, flags, plain]) => [name, { flags: flagTable(flags), plain }]),
)
/** No branch and no tag holds two points in a row, and the tag of `release view` goes into an address as it was typed. */
const BRANCH = /^(?!.*\.\.)[A-Za-z0-9_][\w./-]*$/
/** A name that is looked up or written as it stands: `gh workflow run "CI Build"`. */
const NAME = /^(?!.*\.\.)[A-Za-z0-9_][\w ./-]*$/
/** An answer to a comment on a line of a pull request: `gh pr` has no word for it. */
const REPLY = /^\/?repos\/\{owner\}\/\{repo\}\/pulls\/\d{1,10}\/comments\/\d{1,12}\/replies$/

/** A run and a job have longer ones, and no `#` in front. */
const DIGITS = /^\d{1,20}$/

function numberOf(word: string): boolean {
  return /^#?\d{1,10}$/.test(word)
}

/** A program for `jq` that does not read the environment, where the login stands. */
function plainJq(text: string): boolean {
  return !/\benv\b|\$|\binput|\bimport\b|\binclude\b/i.test(text)
}

function flagsFit(read: FlagsRead): boolean {
  return !read.odd && read.flags.every(flag => (flag.kind === 'name' ? BRANCH.test(flag.value) : flag.kind === 'number' ? DIGITS.test(flag.value) : flag.kind === 'jq' ? plainJq(flag.value) : flag.kind !== 'file'))
}

function ghLine(args: readonly string[]): boolean {
  const name = args[0] === 'api' ? 'api' : args.slice(0, 2).join(' ')
  const shape = GH.get(name)

  if (shape === undefined) return false

  const read = readFlags(args.slice(name.split(' ').length), shape.flags)
  const [first, ...more] = read.plain

  if (!flagsFit(read) || more.length > 0) return false
  // An address with the two words `gh` fills in itself: any other may be somebody else's repository.
  if (name === 'api') {
    const fields = read.flags.filter(flag => flag.name === 'raw-field')
    const methods = read.flags.filter(flag => flag.name === 'method')

    if (first === undefined || !/^\/?repos\/\{owner\}\/\{repo\}(?:\/[\w.-]+)+$/.test(first) || first.split('/').some(part => /^\.+$/.test(part))) return false
    // `-f` sends the text as it stands, also one that begins with `@`; `-F` would read a file.
    if (REPLY.test(first)) return fields.length === 1 && fields[0]?.value.startsWith('body=') === true && methods.every(flag => flag.value === 'POST')

    return fields.length === 0 && methods.every(flag => flag.value === 'GET')
  }

  if (first === undefined) return ['none', 'run', 'pick'].includes(shape.plain) || name === 'release view'
  if (shape.plain === 'none') return false
  if (shape.plain === 'run') return DIGITS.test(first)

  return numberOf(first) || (shape.plain !== 'number' && (shape.plain === 'name' ? NAME : BRANCH).test(first))
}

// ---------------------------------------------------------------------------------------------------------------
// az
// ---------------------------------------------------------------------------------------------------------------

/** What a flag of `az` takes: nothing or `true`/`false`, one word, or several. */
type AzFlags = Readonly<Record<string, 'switch' | 'one' | 'many'>>

function azFlags(text: string): AzFlags {
  return Object.fromEntries(text.split(' ').map(word => [`--${word.replace(/[!*]$/, '')}`, word.endsWith('!') ? 'switch' : word.endsWith('*') ? 'many' : 'one']))
}

const AZ_SHORT: Readonly<Record<string, string>> = { '-o': '--output', '-d': '--description', '-s': '--source-branch', '-t': '--target-branch' }
const AZ_SHOWS = 'output query only-show-errors!'
/** Left out on purpose: `--org`, `--project`, `--repository`, which name another place than the one the folder comes from, `--detect`, which can take the place from the settings, `--open`, `--bypass-policy`, whatever deletes, and `devops invoke`, whose address no word shows whole. */
const AZ: ReadonlyMap<string, AzFlags> = new Map(
  (
    [
      ['repos pr create', 'title description* source-branch target-branch draft! work-items* reviewers* required-reviewers* optional-reviewers* labels squash! auto-complete! delete-source-branch! transition-work-items! merge-commit-message'],
      ['repos pr update', 'id title description* status draft! squash! auto-complete! delete-source-branch! transition-work-items! merge-commit-message'],
      ['repos pr show', 'id'],
      ['repos pr list', 'status creator reviewer source-branch target-branch top skip'],
      ['repos pr set-vote', 'id vote'],
      ['repos pr reviewer add', 'id reviewers*'],
      ['repos pr reviewer remove', 'id reviewers*'],
      ['repos pr reviewer list', 'id'],
      ['repos pr work-item add', 'id work-items*'],
      ['repos pr work-item remove', 'id work-items*'],
      ['repos pr work-item list', 'id'],
      ['repos pr policy list', 'id top skip'],
      ['boards work-item show', 'id expand fields'],
      ['boards work-item create', 'title type description assigned-to area iteration reason discussion fields*'],
      ['boards work-item update', 'id title state description assigned-to area iteration reason discussion fields*'],
      ['boards work-item relation add', 'id relation-type target-id'],
      ['boards work-item relation show', 'id'],
      ['boards query', 'wiql id path'],
      ['pipelines list', 'name top repository-type'],
      ['pipelines show', 'id name'],
      ['pipelines run', 'id name branch commit-id variables* parameters*'],
      ['pipelines runs list', 'pipeline-ids* branch status result reason top'],
      ['pipelines runs show', 'id'],
      ['pipelines build list', 'definition-ids* branch status result reason top'],
      ['pipelines build show', 'id'],
      ['pipelines runs artifact list', 'run-id'],
      ['pipelines build queue', 'definition-id definition-name branch commit-id variables*'],
      ['pipelines build cancel', 'build-id'],
    ] as const
  ).map(([name, flags]) => [name, azFlags(`${flags} ${AZ_SHOWS}`)]),
)

function azLine(args: readonly string[]): boolean {
  const until = args.findIndex(word => word.startsWith('-'))
  const flags = AZ.get(args.slice(0, until < 0 ? undefined : until).join(' '))

  // `az 'repos pr' list` has no word of that name.
  if (flags === undefined || args.slice(0, until < 0 ? undefined : until).some(word => word.includes(' '))) return false

  for (let i = until < 0 ? args.length : until; i < args.length; ) {
    const [typed = '', ...given] = (args[i] ?? '').split('=')
    const flag = AZ_SHORT[typed] ?? typed
    const kind = Object.hasOwn(flags, flag) ? flags[flag] : undefined
    const values = given.length > 0 ? [given.join('=')] : []

    i++

    if (kind === undefined) return false
    if (values.length === 0) for (; i < args.length && args[i]?.startsWith('-') !== true; i++) values.push(args[i] ?? '')

    // A value that begins with `@` is the name of a file whose text is sent.
    if (values.some(value => value.startsWith('@') || value.includes('=@'))) return false
    if (flag === '--only-show-errors' && values.length > 0) return false
    if (kind === 'switch' ? values.length > 1 || !values.every(value => /^(?:true|false)$/i.test(value)) : values.length === 0 || (kind === 'one' && values.length > 1)) return false
  }

  return true
}

// ---------------------------------------------------------------------------------------------------------------
// One line
// ---------------------------------------------------------------------------------------------------------------

/**
 * Every command of the line has a known shape, and at least one of them does something on the remote side. Whether the
 * member may do that is not asked here: `judgeTool` has answered it, and what it refuses never comes so far.
 */
export function knownLine(line: string, shell: 'sh' | 'ps', place: Place): boolean {
  let remote = false
  // Undefined: an earlier `cd` has left the shell in a folder below.
  let cwd = place.top(place.cwd, '.')

  for (const [program = '', ...args] of commandsOf(line, shell) ?? []) {
    if (!reaches(program, args, shell)) return false

    const moves = program === 'cd' || (shell === 'ps' && program === 'Set-Location')
    const to = args[0] ?? ''

    if (moves) cwd = args.length !== 1 || to === '' || to.startsWith('-') ? undefined : place.top(cwd ?? place.cwd, to)
    if (cwd === undefined) return false
    if (moves) continue

    const at: Place = { ...place, cwd }

    if (program === 'git') {
      const does = gitLine(args, at)

      if (does === undefined) return false

      remote ||= does === 'remote'
    } else if ((program === 'gh' && ghLine(args)) || (program === 'az' && azLine(args))) {
      remote = true
    } else {
      return false
    }
  }

  return remote
}
