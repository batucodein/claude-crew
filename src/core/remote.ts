// What one command, or one tool of an MCP server, does on the remote side, as permissions of the catalog (PROTOCOL 19):
// `git push` and its relatives, `gh`, `az` (its groups for Azure DevOps), and the programs that publish packages. Pure:
// the words of one command in, as src/core/guard.ts cuts them, what it needs out. What the member has, and what it reads
// when it is refused, is the guard's.
//
// Read by tables, word by word. Three things hold everywhere:
// - unknown is closed: a verb that is in no table and does not plainly read needs `admin`, and so does one that a
//   variable or another command holds (`gh pr $VERB`);
// - a flag may stand anywhere, and its value is never taken for a verb (`gh pr --repo merge create`);
// - what a file or a variable holds is not known, so where it decides (an approval, a query, whether a `--help` is one)
//   the wider need counts.
//
// Not read, as in the guard itself: a name that a variable, an alias of the shell or a script puts together, and what
// else a variable holds that stands where a number or a text belongs. An alias of `gh` that the boss made is a word no
// table has: `admin`. Of the programs that publish packages only the words that publish are a matter of the catalog.

import { basename } from './paths'
import type { PermissionId } from './permissions'

/** What one command asks of the remote side. */
export type Asked = {
  /** Every permission it needs, the one it is about first. */
  needs: PermissionId[]
  /** The command as it is told and kept: the program, its group and its verb, and a bare number. Nothing else that was typed: a secret can stand in any other word. */
  what: string
  /**
   * A `git push`, or a relative of it. `wish`: what a member asks for that has neither of the two permissions: `push` where
   * the words name no other branch and no force, though they are not the one shape that `push` covers.
   */
  push?: { wish: 'push' | 'push-any' }
}

/** How the words of a command are to be read. */
export type How = {
  /** What the names of the member's own branches start with: `crew/orders/`. */
  own: string
  /** It is a command that a shell runs for sure. False: words that only may be one (a script for Python, `find -exec`), of which only what the tables know counts. */
  sure: boolean
  /** More words come to it at run time: `… | xargs gh pr`. */
  more?: boolean
  /** The command goes on behind a `$(…)` its last word stands for, and is asked again as a whole. */
  cut?: boolean
  /** A folder named with `git -C` is the member's own. Absent: none is. */
  mine?: (folder: string) => boolean
}

const READ: PermissionId = 'read-remote'

/** `C:\Program Files\Git\bin\git.exe` → `git`. */
export function commandName(word: string): string {
  return basename(word)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat)$/, '')
}

/** The text without the characters at its end that `drops` fits. By hand: one regular expression for it walks a long run of them once from each. */
function cutEnd(text: string, drops: RegExp): string {
  let end = text.length

  while (end > 0 && drops.test(text.charAt(end - 1))) end--

  return text.slice(0, end)
}

/** A word as a verb is compared: inside a script it may still carry the punctuation around it (`'git push',`). */
function tidy(word: string | undefined): string {
  return cutEnd((word ?? '').toLowerCase(), /[^a-z0-9]/)
}

/** What the word is, only the run tells: it starts with a variable or a substitution, or `xargs -I {}` puts it in. */
function hidden(word: string | undefined): boolean {
  return word !== undefined && /^[$`]|^%\w+%|\$\(|\{\}/.test(word)
}

/** As `hidden`, wherever in the word: `3$X` may be several words. */
function loose(word: string | undefined): boolean {
  return word !== undefined && /[$`]|\{\}|%\w+%/.test(word)
}

/** A bare number that stands right behind the verb: the pull request, the issue, the run. */
function numbered(word: string | undefined): string[] {
  return word !== undefined && /^#?\d{1,10}$/.test(word) ? [word.replace('#', '')] : []
}

function asked(what: readonly string[], ...needs: PermissionId[]): Asked {
  return { needs: needs.filter((id, i) => needs.indexOf(id) === i), what: what.join(' ') }
}

/** `['pr', 'create new']` rows → `pr create` and `pr new`. */
function table(rows: readonly (readonly [PermissionId, string, string])[]): ReadonlyMap<string, PermissionId> {
  return new Map(rows.flatMap(([need, group, verbs]) => verbs.split(' ').map((verb): [string, PermissionId] => [`${group} ${verb}`, need])))
}

/** Where the next plain word stands from `from` on. A flag of `valued` takes the word behind it. `odd`: a flag came first that is not known here, so whether the next word is its value is a guess. */
function plainAt(args: readonly string[], from: number, valued: ReadonlySet<string>, alone: ReadonlySet<string>): { at: number; odd: boolean } {
  let odd = false
  let at = from

  for (; at < args.length; at++) {
    const word = args[at] ?? ''

    if (!word.startsWith('-')) break
    if (valued.has(word)) at++
    else if (!alone.has(word) && !valued.has(word.replace(/=.*$/s, '')) && !valued.has(/^-[A-Za-z](?=.)/.exec(word)?.[0] ?? '')) odd = true
  }

  return { at, odd }
}

/**
 * The command only shows its own help: `--help` stands where it is no value of another flag, and nothing takes it back
 * (`--help=false`, or a word of which only the run knows what it is). `short`: `-h` means the same there.
 */
function helps(args: readonly string[], how: How, short = true): boolean {
  if (how.more === true || args.some(word => loose(word) || /^(?:--help|-h)=/.test(word))) return false

  return args.some((word, i) => (word === '--help' || (short && word === '-h')) && !args.slice(0, i).includes('--') && args[i - 1]?.startsWith('-') !== true)
}

// ---------------------------------------------------------------------------------------------------------------
// The flags of one command
// ---------------------------------------------------------------------------------------------------------------

/** `alone` takes no value. The others do: any text, a file it reads, the name of a branch, the number of a thing, a program for `jq`. */
export type FlagKind = 'alone' | 'text' | 'file' | 'name' | 'number' | 'jq'
export type FlagTable = ReadonlyMap<string, { name: string; kind: FlagKind }>

const KINDS: Readonly<Record<string, FlagKind>> = { '=': 'text', '@': 'file', '#': 'name', '+': 'number', '%': 'jq' }

/** `title:t= body-file:F@ draft:d base:B# jq:q%` → what each flag of a command is, under its long name and its letter. */
export function flagTable(text: string): FlagTable {
  return new Map(
    text.split(/\s+/).flatMap(word => {
      const [, name = '', short, sign = ''] = /^([\w-]+)(?::(\w))?([=@#+%]?)$/.exec(word) ?? []
      const flag = { name, kind: KINDS[sign] ?? 'alone' }

      return name === '' ? [] : [[`--${name}`, flag] as const, ...(short === undefined ? [] : [[`-${short}`, flag] as const])]
    }),
  )
}

export type FlagsRead = { flags: { name: string; kind: FlagKind; value: string }[]; plain: string[]; odd: boolean }

/**
 * The flags of a command as `gh` and git read them: `--title x`, `--title=x`, `-t x`, `-tx`, and short ones in one word
 * (`-df`). `odd`: one of them is not in the table. No flag is taken for a value, and no value for a flag.
 */
export function readFlags(args: readonly string[], known: FlagTable): FlagsRead {
  const read: FlagsRead = { flags: [], plain: [], odd: false }

  for (let i = 0; i < args.length; i++) {
    const word = args[i] ?? ''

    if (word === '--') {
      read.plain.push(...args.slice(i + 1))
      break
    }

    if (word.startsWith('--')) {
      const cut = word.indexOf('=')
      const flag = known.get(cut < 0 ? word : word.slice(0, cut))

      if (flag === undefined) read.odd = true
      else read.flags.push({ ...flag, value: cut >= 0 ? word.slice(cut + 1) : flag.kind === 'alone' ? '' : (args[++i] ?? '') })
    } else if (word.length > 1 && word.startsWith('-')) {
      for (let j = 1; j < word.length; j++) {
        const flag = known.get(`-${word.charAt(j)}`)

        if (flag === undefined) {
          read.odd = true
          break
        }

        const rest = word.slice(j + 1)

        read.flags.push({ ...flag, value: flag.kind === 'alone' ? '' : rest !== '' ? rest.replace(/^=/, '') : (args[++i] ?? '') })
        if (flag.kind !== 'alone') break
      }
    } else {
      read.plain.push(word)
    }
  }

  return read
}

// ---------------------------------------------------------------------------------------------------------------
// git
// ---------------------------------------------------------------------------------------------------------------

/** git's own flags that take the next word as their value, so that word is not the subcommand. */
export const GIT_VALUED: ReadonlySet<string> = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source', '--shallow-file'])
const NONE: ReadonlySet<string> = new Set()

/** The flags that `push` covers: they change what is printed, and what the branch follows. */
const PUSH_PLAIN: ReadonlySet<string> = new Set(['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose', '--porcelain', '--progress', '-4', '-6'])
/** The ones that change what is sent, and start or name nothing: with `--dry-run` they send nothing, with `push-any` they are plain. */
export const PUSH_WIDE: ReadonlySet<string> = new Set(['-f', '--force', '--force-with-lease', '--force-if-includes', '--tags', '--follow-tags', '--all', '--branches', '--delete', '-d', '--prune', '--mirror', '--atomic'])

/** The remote as a plain name: no address and no path, either of which can lead anywhere, or start a program (`ext::…`). */
export function remoteName(word: string | undefined): boolean {
  return word !== undefined && /^[A-Za-z0-9_][\w-]*(?:\.[\w-]+)*$/.test(word)
}

/** One target of a push that is a branch of the member's own: `crew/orders/W-3`, `HEAD:crew/orders/W-3`, `W-3:refs/heads/crew/orders/W-3`. An empty source would delete it, a `+` would force it. */
function ownTarget(target: string, own: string): boolean {
  const cut = target.indexOf(':')
  const from = cut < 0 ? undefined : target.slice(0, cut)
  const to = (cut < 0 ? target : target.slice(cut + 1)).replace(/^refs\/heads\//, '')

  if (cut < 0 && target.startsWith('refs/')) return false
  if (from !== undefined && !/^[A-Za-z0-9_@][\w./@^~-]*$/.test(from)) return false

  return own !== '' && to.startsWith(own) && to.length > own.length && /^[\w./-]+$/.test(to) && !/\.\.|\/\/|\/$|\.$|\.lock$/.test(to)
}

function pushAsked(before: readonly string[], args: readonly string[], how: How): Asked | undefined {
  const what = ['git', 'push']
  const flags = args.filter(word => word.startsWith('-'))
  const targets = args.filter(word => !word.startsWith('-'))
  // `-c` and `--config-env` can send the very same words to another branch, `--receive-pack` starts a program.
  let plain = how.sure && how.more !== true

  for (let i = 0; i < before.length; i++) {
    if (before[i] === '--no-pager') continue
    if (before[i] !== '-C' || hidden(before[i + 1]) || how.mine?.(before[i + 1] ?? '') !== true) plain = false

    i++
  }

  // `-h` alone, or `--help` right behind: git answers with a text whatever follows.
  if (args[0] === '--help' || (args.length === 1 && args[0] === '-h' && how.more !== true && how.cut !== true)) return undefined

  const dry = (word: string): boolean => word === '--dry-run' || /^-[nfuqvd46]*n[nfuqvd46]*$/.test(word)

  if (plain && flags.some(dry) && flags.every(word => dry(word) || PUSH_PLAIN.has(word) || PUSH_WIDE.has(word)) && (targets.length === 0 || remoteName(targets[0])) && !targets.some(loose)) return asked(what, READ)
  if (plain && flags.every(word => PUSH_PLAIN.has(word)) && targets.length > 1 && remoteName(targets[0]) && targets.slice(1).every(target => ownTarget(target, how.own))) return { ...asked(what, 'push'), push: { wish: 'push' } }

  const unnamed = (target: string): boolean => target === 'HEAD' || target === '@' || hidden(target) || ownTarget(target, how.own)
  const wide = flags.some(word => !PUSH_PLAIN.has(word) && !dry(word)) || targets.slice(1).some(target => !unnamed(tail(target)))

  return { ...asked(what, 'push-any'), push: { wish: wide ? 'push-any' : 'push' } }
}

/** In a script the last word may still carry the punctuation around it. */
function tail(word: string): string {
  return cutEnd(word, /['"),;\]]/)
}

/** What `git repo` answers by itself since git 2.52: the other words of it are an alias of the Azure DevOps extension. */
const GIT_REPO_OWN: ReadonlySet<string> = new Set(['info', 'structure'])

function gitAsked(args: readonly string[], how: How): Asked | undefined {
  const { at } = plainAt(args, 0, GIT_VALUED, NONE)
  const before = args.slice(0, at)
  const rest = args.slice(at + 1)
  const verb = tidy(args[at])
  const second = tidy(rest[plainAt(rest, 0, NONE, NONE).at])
  const wide = (...what: string[]): Asked => ({ ...asked(['git', ...what], 'push-any'), push: { wish: 'push-any' } })

  // A name for one command alone: `git -c alias.x='push origin main' x`.
  if (before.some((word, i) => /^(?:--config-env=)?alias\./i.test(word) && (word.startsWith('--') || ['-c', '--config-env'].includes(before[i - 1] ?? '')))) return wide()
  if (verb === 'push') return pushAsked(before, rest, how)
  if (verb === 'send-pack' || verb === 'http-push') return wide(verb)
  if ((verb === 'subtree' || verb === 'lfs') && second === 'push') return wide(verb, second)
  if ((verb === 'svn' && second === 'dcommit') || (verb === 'p4' && second === 'submit')) return wide(verb, second)
  // A command that pipes its verb in: `echo push | xargs git`.
  if (args[at] === undefined) return how.more === true ? wide() : undefined

  if (verb === 'pr' || (verb === 'repo' && !GIT_REPO_OWN.has(second))) {
    const read = azAsked(verb === 'pr' ? ['repos', 'pr', ...rest] : ['repos', ...rest], how)

    return read === undefined ? undefined : { ...read, what: read.what.replace(verb === 'pr' ? /^az repos pr/ : /^az repos/, `git ${verb}`) }
  }

  return undefined
}

// ---------------------------------------------------------------------------------------------------------------
// gh
// ---------------------------------------------------------------------------------------------------------------

/** `gh`'s flags that take the next word and may stand in front of the group and of the verb. */
export const GH_VALUED: ReadonlySet<string> = new Set(['-R', '--repo', '--hostname'])
const HELP: ReadonlySet<string> = new Set(['--help', '--version'])

/** What only reads, in every group. */
const GH_READS: ReadonlySet<string> = new Set(['list', 'ls', 'view', 'status', 'diff', 'checks', 'watch', 'download'])
/** Groups that are a command by themselves and only read. `co` is the alias `gh` comes with. */
const GH_READING: ReadonlySet<string> = new Set(['browse', 'co', 'search', 'status'])
/** What says something about `gh` itself. */
const GH_SELF: ReadonlySet<string> = new Set(['help', 'version', 'completion', 'licenses'])
const GH_GROUPS: ReadonlySet<string> = new Set([
  ...['agent-task', 'alias', 'attestation', 'auth', 'cache', 'codespace', 'config', 'extension', 'gist', 'gpg-key', 'issue', 'label', 'org', 'pr', 'project', 'release', 'repo', 'ruleset', 'run'],
  ...['secret', 'ssh-key', 'variable', 'workflow'],
])
/** What a group is called besides. */
const GH_ALIASES: ReadonlyMap<string, string> = new Map([
  ['cs', 'codespace'],
  ['rs', 'ruleset'],
  ...['ext', 'extensions'].map(name => [name, 'extension'] as const),
  ...['agent', 'agents', 'agent-tasks', 'at'].map(name => [name, 'agent-task'] as const),
])
/** Every verb that reads besides, and every one that writes and needs less than `admin`. */
const GH: ReadonlyMap<string, PermissionId> = table([
  [READ, 'pr', 'checkout co'],
  ['pr', 'pr', 'create new edit ready comment lock unlock revert update-branch close reopen'],
  ['merge', 'pr', 'merge'],
  ['issues', 'issue', 'create new edit comment close reopen lock unlock pin unpin transfer'],
  ['issues', 'label', 'create edit clone'],
  [READ, 'project', 'field-list item-list'],
  ['issues', 'project', 'close copy create edit field-create field-delete item-add item-archive item-create item-delete item-edit link mark-template unlink'],
  ['pipelines', 'workflow', 'run'],
  ['pipelines', 'run', 'rerun cancel'],
  [READ, 'release', 'verify verify-asset'],
  ['publish', 'release', 'create new edit delete delete-asset upload'],
  [READ, 'gist', 'clone'],
  ['publish', 'gist', 'create new edit delete rename'],
  [READ, 'repo', 'clone'],
  [READ, 'ruleset', 'check'],
  [READ, 'config', 'get'],
  [READ, 'variable', 'get'],
  [READ, 'extension', 'search'],
  // Known only by name, for the record of a refusal: each of them needs `admin`, as an unknown one does.
  ['admin', 'repo', 'archive create delete deploy-key autolink edit fork rename set-default sync unarchive'],
  ['admin', 'secret', 'set delete remove'],
  ['admin', 'variable', 'set delete remove'],
  ['admin', 'workflow', 'enable disable'],
  ['admin', 'run', 'delete'],
  ['admin', 'cache', 'delete'],
  ['admin', 'issue', 'delete'],
  ['admin', 'label', 'delete'],
  ['admin', 'project', 'delete'],
  ['admin', 'auth', 'login logout refresh setup-git switch token'],
  ['admin', 'ssh-key', 'add delete'],
  ['admin', 'gpg-key', 'add delete'],
  ['admin', 'extension', 'browse create exec install remove upgrade'],
  ['admin', 'alias', 'delete import set'],
  ['admin', 'codespace', 'code cp create delete edit jupyter logs ports rebuild ssh stop'],
  ['admin', 'agent-task', 'create'],
  ['admin', 'config', 'set clear-cache'],
])
/** Groups under `gh repo`: `gh repo deploy-key list` reads. */
const GH_REPO_GROUPS: ReadonlySet<string> = new Set(['autolink', 'deploy-key', 'gitignore', 'license'])
/** Groups whose words count in a text that only may be a command too, whatever stands behind them. */
const GH_CLOSED: ReadonlySet<string> = new Set(['auth', 'release'])

/** What `gh` takes for a no, and for a yes, behind the `=` of a flag that needs no value. */
const OFF = /^(?:0|f|false)$/i
const ON = /^(?:|1|t|true)$/i

const REVIEW: FlagTable = flagTable('approve:a request-changes:r comment:c body:b= body-file:F@ repo:R=')
const DEVELOP: FlagTable = flagTable('base:b= branch-repo= checkout:c issue-repo:i= list:l name:n= repo:R=')
const SYNC: FlagTable = flagTable('branch:b= force source:s=')
/** The flags of every command of `gh issue` that is known to write, to tell what is named from what is said about it. */
const ISSUE: FlagTable = flagTable(
  'body:b= body-file:F@ title:t= comment:c= reason:r= duplicate-of= label:l= assignee:a= milestone:m= project:p= template:T= recover= type= parent= repo:R= add-label= remove-label= add-assignee= remove-assignee= add-project= remove-project= remove-milestone edit-last delete-last create-if-none yes editor:e web:w',
)
/** The one form in which the words themselves say that the number is a pull request's. */
const PULL_ADDRESS = /^https?:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d/i

/** A flag that makes a command do more than its verb says, what that needs, and every flag the command has: what an unknown one does is not known. */
const GH_MORE: ReadonlyMap<string, { flag: string; need: PermissionId; flags: FlagTable }> = new Map([
  // Of anybody's pull request, and the branch goes off the server with it. The one of a merged pull request (`pr merge -d`) is part of the merge.
  ['pr close', { flag: 'delete-branch', need: 'push-any', flags: flagTable('comment:c= delete-branch:d repo:R=') }],
  ['release delete', { flag: 'cleanup-tag', need: 'push-any', flags: flagTable('cleanup-tag yes:y repo:R=') }],
  ['project edit', { flag: 'visibility', need: 'admin', flags: flagTable('title= description:d= readme= visibility= owner= format= jq:q= template:t=') }],
])

/** The command is told to do more, or may be: a word that only the run knows may tell it beside a number. One in the place of the number is taken for it: `gh pr close $N`. */
function doesMore(args: readonly string[], how: How, { flag, flags: known }: { flag: string; flags: FlagTable }): boolean {
  const { flags, plain, odd } = readFlags(args, known)
  const words = how.cut === true ? plain.slice(0, -1) : plain

  return odd || how.more === true || flags.some(one => one.name === flag && !OFF.test(one.value)) || (words.length > 1 && words.some(loose))
}

/** A review that approves is a step of the merge. Whether it does, a variable may hide; one that says it comments or asks for changes cannot approve too: `gh` takes one of the three. */
function reviewAsked(args: readonly string[], how: How): PermissionId {
  const { flags, plain, odd } = readFlags(args, REVIEW)
  const says = (name: string): boolean => flags.some(flag => flag.name === name && ON.test(flag.value))
  const open = odd || how.more === true || (how.cut === true ? plain.slice(0, -1) : plain).some(hidden)

  return flags.some(flag => flag.name === 'approve' && !OFF.test(flag.value)) || (open && !says('comment') && !says('request-changes')) ? 'merge' : 'pr'
}

/** `gh issue develop --list` shows the branches of an issue; without it, one is made. */
function onlyLists(args: readonly string[], how: How): boolean {
  const { flags, plain, odd } = readFlags(args, DEVELOP)
  const lists = flags.filter(flag => flag.name === 'list')

  return !odd && how.more !== true && plain.length < 2 && lists.length > 0 && lists.every(flag => ON.test(flag.value))
}

function ghAsked(args: readonly string[], how: How): Asked | undefined {
  const first = plainAt(args, 0, GH_VALUED, HELP)
  const typed = tidy(args[first.at])
  const group = GH_ALIASES.get(typed) ?? typed
  const rest = args.slice(first.at + 1)

  if (args[first.at] === undefined) return how.more === true ? asked(['gh'], 'admin') : undefined
  if (hidden(args[first.at])) return how.sure ? asked(['gh'], 'admin') : undefined
  if (!first.odd && GH_SELF.has(group)) return undefined
  if (!first.odd && group === 'api') return apiAsked(rest, how)
  if (!first.odd && GH_READING.has(group)) return helps(rest, how, false) ? undefined : asked(['gh', group, ...numbered(rest[0])], READ)
  if (!GH_GROUPS.has(group)) return how.sure ? asked(['gh'], 'admin') : undefined
  // Not `-h`: a server in `gh auth token -h github.com`, a home page in `gh repo edit -h …`. What an extension is asked
  // for, the extension answers.
  if (helps(rest, how, false) && !(group === 'extension' && rest.includes('exec'))) return undefined

  const second = plainAt(rest, 0, GH_VALUED, HELP)
  const verb = tidy(rest[second.at])
  const behind = rest.slice(second.at + 1)
  const known = GH.get(`${group} ${verb}`)
  const what = ['gh', group, ...(known !== undefined || GH_READS.has(verb) || (group === 'pr' && verb === 'review') ? [verb] : []), ...numbered(behind[0])]

  if (rest[second.at] === undefined) return how.more === true ? asked(what, 'admin') : undefined
  // A flag in front of the verb that `gh` has only behind it: which word is the verb is a guess.
  if (first.odd || second.odd) return how.sure || known !== undefined || GH_CLOSED.has(group) ? asked(what, ...(known === undefined ? [] : [known]), 'admin') : undefined
  if (group === 'pr' && verb === 'review') return asked(what, reviewAsked(behind, how))
  // It prints the login itself.
  if (group === 'auth' && verb === 'status' && behind.some(word => /^(?:--show-token(?:=|$)|-[a-z]*t)/.test(word))) return asked(what, 'admin')
  if (group === 'repo' && GH_REPO_GROUPS.has(verb)) return asked(['gh', group, verb], GH_READS.has(tidy(behind[plainAt(behind, 0, GH_VALUED, HELP).at])) ? READ : 'admin')
  if (group === 'config' && verb === 'get' && behind.some(word => /token/i.test(word) || loose(word))) return asked(what, 'admin')
  // The branch it makes is made on the server.
  if (group === 'issue' && verb === 'develop') return asked(['gh', group, verb, ...numbered(behind[0])], ...(onlyLists(behind, how) ? [READ] : ['issues' as const, 'push-any' as const]))
  if (group === 'pr' && verb === 'revert') return asked(what, 'pr', 'push-any')

  // Without a name it is the branch of the local copy that is brought up; with one, a branch on the server.
  if (group === 'repo' && verb === 'sync') {
    const { plain, odd } = readFlags(behind, SYNC)

    return asked(what, ...(plain.length > 0 || odd || how.more === true ? ['push-any' as const] : []), 'admin')
  }

  if (group === 'issue' && known === 'issues') {
    const { plain } = readFlags(behind, ISSUE)
    const pulls = plain.filter(word => PULL_ADDRESS.test(word))

    return asked(what, ...(pulls.length > 0 ? ['pr' as const] : []), ...(pulls.length === 0 || pulls.length < plain.length ? ['issues' as const] : []))
  }

  if (known !== undefined) {
    const more = GH_MORE.get(`${group} ${verb}`)

    return asked(what, known, ...(more !== undefined && doesMore(behind, how, more) ? [more.need] : []))
  }

  if (GH_READS.has(verb)) return asked(what, READ)

  return how.sure || GH_CLOSED.has(group) ? asked(what, 'admin') : undefined
}

// --- gh api

const API: FlagTable = flagTable('method:X= raw-field:f= field:F= header:H= input= jq:q= template:t= cache= hostname= preview:p= paginate slurp include:i silent verbose')
const API_READS: ReadonlySet<string> = new Set(['GET', 'HEAD'])
/** The parts of a repository's address that this module tells apart, to know where they begin when a variable holds what is before them. */
const API_AREAS: ReadonlySet<string> = new Set(['actions', 'contents', 'git', 'issues', 'labels', 'merges', 'milestones', 'pulls', 'releases'])

function apiAsked(args: readonly string[], how: How): Asked | undefined {
  if (helps(args, how, false)) return undefined

  const { flags, plain, odd } = readFlags(args, API)
  const values = (...names: string[]): string[] => flags.filter(flag => names.includes(flag.name)).map(flag => flag.value)
  const methods = values('method').map(word => tidy(word).toUpperCase())
  const fields = values('raw-field', 'field')
  const input = flags.some(flag => flag.name === 'input')
  const path = plain[0] ?? ''
  const what = ['gh', 'api']
  // One address is all it takes: a second word, a flag nobody knows or a word that comes at run time may be anything.
  const open = odd || how.more === true || plain.length > 1

  if (/^\/*graphql\/?$/i.test(tail(path))) return asked(what, ...graphNeeds(fields, input || open))
  if (args.some(overrides) || values('header').some(unnamed)) return asked(what, 'admin')
  if (!open && (methods.length === 0 ? fields.length === 0 && !input : methods.every(method => API_READS.has(method)))) return asked(what, READ)

  return asked(what, ...(open ? ['admin' as const] : pathNeeds(path, methods.at(-1) ?? 'POST', fields, input)))
}

/** What may stand behind the number of a pull request that is no step of its merge. */
const PULL_PARTS: ReadonlySet<string> = new Set(['', 'comments', 'requested_reviewers', 'reviews', 'update-branch'])

/** What a call that writes needs, by its address: `repos/{owner}/{repo}/pulls/12/merge`. */
function pathNeeds(address: string, method: string, fields: readonly string[], input: boolean): PermissionId[] {
  const segs = address
    .replace(/^https?:\/\/[^/]+(?:\/api\/v3)?/i, '')
    .replace(/[?#].*$/s, '')
    .split('/')
    .filter(seg => seg !== '')

  const strays = segs.some(seg => seg === '..' || seg === '.' || /%|\{branch\}|:branch/i.test(seg))

  if (segs[0] === 'gists' && !strays) return ['publish']
  // `{branch}`: `gh` puts in the name of the branch, and one may be called `3/merge`.
  if (segs[0] !== 'repos' || strays) return ['admin']

  // `repos/$REPO/pulls`: one variable holds the owner and the name. Or the owner alone, of a repository called `issues`.
  const short = hidden(segs[1]) && API_AREAS.has(segs[2] ?? '')
  const [area = '', one = '', two = '', three = '', ...more] = segs.slice(short ? 2 : 3).map(seg => seg.toLowerCase())
  const any = loose(method)

  if (short && API_AREAS.has(segs[3] ?? '')) return ['admin']

  if (area === 'pulls') {
    // A variable may hold the rest of the address: on one pull request `PUT` is its merge, `POST` may be a review.
    const cut = two === '' ? loose(one) : [two, three, ...more].some(loose)
    const asks = /\?([^#]*)/.exec(address)?.[1] ?? ''
    // A part that only the run knows may be one that is no step of a pull request (`codespaces`), but for `PUT`.
    const beside: PermissionId[] = loose(two) && method !== 'PUT' ? ['admin'] : []

    if (one === 'comments') return ['pr']
    // Also where only the number belongs: nothing else is written with `PUT` there that a review or a push does not do.
    if ((cut || loose(one)) && (any || method === 'PUT')) return ['merge', ...beside]
    if (loose(one) && approves(fields, false)) return ['merge', ...beside]
    if ((cut || two === 'reviews') && (any || method === 'POST') && (loose(asks) || asks.includes('%') || approves([...fields, ...asks.split('&')], input))) return ['merge', ...beside]
    // Who takes back somebody's review that stands in the way of the merge decides on the merge.
    if (two === 'reviews' && more[0] !== undefined && more[0] !== 'events') return ['merge']

    return [two === 'merge' ? 'merge' : PULL_PARTS.has(two) ? 'pr' : 'admin']
  }

  const deletes = any || method === 'DELETE'

  if ((area === 'labels' || area === 'milestones') && deletes) return ['admin']
  if (area === 'issues' || area === 'labels' || area === 'milestones') return ['issues']
  // What deletes a run deletes what it said, as `gh run delete` does; what lets one go on that waits for a yes is that yes.
  if (area === 'actions' && !deletes && ((one === 'runs' && /^(?:rerun|rerun-failed-jobs|cancel|force-cancel)$/.test(three)) || (one === 'jobs' && three === 'rerun') || (one === 'workflows' && three === 'dispatches' && more.length === 0))) return ['pipelines']
  if (area === 'releases') return ['publish']
  if ((area === 'git' && one === 'refs') || area === 'contents' || area === 'merges') return ['push-any']
  // They move a branch too, in a way that only who looks after a repository asks for.
  if (area === 'merge-upstream' || (area === 'branches' && segs.at(-1) === 'rename')) return ['push-any', 'admin']

  return ['admin']
}

/** A review that approves, or may: its text stands in a file, or a variable holds the word. */
function approves(fields: readonly string[], input: boolean): boolean {
  return input || fields.some(field => loose(field.replace(/=.*$/s, '')) || (/^event=/i.test(field) && !HARMLESS.test(tail(field.slice('event='.length)))))
}

/** What a review says that approves nothing. */
const HARMLESS = /^(?:COMMENT|REQUEST_CHANGES|PENDING)$/i

/**
 * What each step of a GraphQL change needs, by its whole name. One that is not here needs `admin`: a word in a name says
 * little (`createIssueType` and `addPullRequestCreationCapBypassUsers` change settings).
 */
const GRAPH: ReadonlyMap<string, readonly PermissionId[]> = new Map(
  (
    [
      [['merge'], 'mergePullRequest enablePullRequestAutoMerge disablePullRequestAutoMerge enqueuePullRequest dequeuePullRequest dismissPullRequestReview'],
      [['pr'], 'createPullRequest updatePullRequest closePullRequest reopenPullRequest convertPullRequestToDraft markPullRequestReadyForReview updatePullRequestBranch requestReviews requestReviewsByLogin'],
      [['pr'], 'addPullRequestReview updatePullRequestReview submitPullRequestReview deletePullRequestReview addPullRequestReviewComment updatePullRequestReviewComment deletePullRequestReviewComment'],
      [['pr'], 'addPullRequestReviewThread addPullRequestReviewThreadReply resolveReviewThread unresolveReviewThread'],
      [['pr', 'push-any'], 'revertPullRequest'],
      [['issues'], 'createIssue updateIssue closeIssue reopenIssue transferIssue pinIssue unpinIssue updateIssueIssueType setIssueFieldValue unmarkIssueAsDuplicate addSubIssue removeSubIssue reprioritizeSubIssue addBlockedBy removeBlockedBy'],
      [['issues'], 'createDiscussion updateDiscussion closeDiscussion reopenDiscussion addDiscussionComment updateDiscussionComment deleteDiscussionComment addDiscussionPollVote markDiscussionCommentAsAnswer unmarkDiscussionCommentAsAnswer'],
      [['issues'], 'createLabel updateLabel'],
      [['issues'], 'createProjectV2 copyProjectV2 linkProjectV2ToRepository linkProjectV2ToTeam unlinkProjectV2FromRepository unlinkProjectV2FromTeam markProjectV2AsTemplate unmarkProjectV2AsTemplate'],
      [['issues'], 'createProjectV2Field updateProjectV2Field deleteProjectV2Field createProjectV2StatusUpdate updateProjectV2StatusUpdate deleteProjectV2StatusUpdate'],
      [['issues'], 'addProjectV2DraftIssue updateProjectV2DraftIssue convertProjectV2DraftIssueItemToIssue addProjectV2ItemById archiveProjectV2Item unarchiveProjectV2Item deleteProjectV2Item clearProjectV2ItemFieldValue updateProjectV2ItemFieldValue updateProjectV2ItemPosition'],
      [['issues', 'push-any'], 'createLinkedBranch'],
      [['push-any', 'admin'], 'createRef updateRef updateRefs deleteRef createCommitOnBranch mergeBranch'],
    ] as const
  ).flatMap(([needs, names]) => names.split(' ').map(name => [name, needs] as const)),
)
/** Steps on an issue or a pull request alike: which of the two, the id says that is sent (`PR_…`). */
const GRAPH_EITHER: ReadonlySet<string> = new Set(
  'addComment updateIssueComment deleteIssueComment minimizeComment unminimizeComment addReaction removeReaction lockLockable unlockLockable addLabelsToLabelable removeLabelsFromLabelable clearLabelsFromLabelable addAssigneesToAssignable removeAssigneesFromAssignable replaceActorsForAssignable'.split(' '),
)
/**
 * The pieces of a GraphQL text: a text in three quotes (in which `\"""` is no end), one in single ones, a remark, the
 * three points of a fragment, a bracket, a variable, a name (`found[1]`: a `:` behind it, so it is the name an answer
 * gets), and any `"` or `$` that is none of these.
 */
const GRAPH_PIECE = /"""(?:\\"""|(?!\\?""")[\s\S])*"""|"(?:[^"\\\n\r]|\\.)*"|#[^\n\r]*|\.{3}|[{}()]|[$@]?[A-Za-z_]\w*(\s*:)?|["$]/g

/**
 * The names that stand right in the outer braces of a GraphQL text: the steps of a change. What stands in quotes, in
 * brackets and deeper is their input and their answer. `mutation { a: mergePullRequest(input: {…}) { … } }` →
 * `mergePullRequest`. Undefined where the text is not whole, or a shell puts something in: a variable that the text does
 * not declare is none of GraphQL's.
 */
function graphSteps(text: string): string[] | undefined {
  const steps: string[] = []
  const declared: string[] = []
  let braces = 0
  let brackets = 0

  for (const found of text.matchAll(GRAPH_PIECE)) {
    const [word, colon] = found

    if (word === '{') braces++
    else if (word === '}') braces--
    else if (word === '(') brackets++
    else if (word === ')') brackets--
    else if (word === '"') return undefined
    else if (word.startsWith('$')) {
      // Declared in the head, before the first brace; used in brackets alone.
      if (brackets === 0 || (colon === undefined ? !declared.includes(word) : braces > 0)) return undefined
      if (colon !== undefined) declared.push(word.slice(0, -colon.length))
    } else if (braces === 1 && brackets === 0 && !/^["#]/.test(word) && colon === undefined) steps.push(word)

    if (braces < 0 || brackets < 0) return undefined
  }

  return braces === 0 && brackets === 0 ? steps : undefined
}

function graphNeeds(fields: readonly string[], open: boolean): PermissionId[] {
  const queries = fields.filter(field => /^query=/i.test(field)).map(field => field.slice('query='.length))
  const text = queries.join('\n')
  const steps = graphSteps(text)

  // The text is not here: in a file, in a variable, or put together from what another command prints.
  if (open || queries.length !== 1 || steps === undefined || /^\s*[$@`]|\$\(|`/.test(text)) return ['admin']
  if (!/mutation/i.test(text)) return /^(?:\s|#[^\n\r]*[\n\r])*(?:\{|query\b|fragment\b)/.test(text) ? [READ] : ['admin']

  const sent = fields.join('\n')
  const either: PermissionId[] = [...(/\bPR_/.test(sent) ? ['pr' as const] : []), ...(/\bI_/.test(sent) || !/\bPR_/.test(sent) ? ['issues' as const] : [])]
  const needs = steps.flatMap(step => (/^(?:add|submit)PullRequestReview$/.test(step) && approvesIn(text, fields) ? ['merge' as const] : GRAPH_EITHER.has(step) ? either : (GRAPH.get(step) ?? ['admin' as const])))

  return needs.length === 0 ? ['admin'] : needs
}

/** `event: APPROVE` in the text itself or in a value that is sent with it, and every event of which only the run knows what it says. */
function approvesIn(text: string, fields: readonly string[]): boolean {
  const sent = fields.filter(field => !/^query=/i.test(field)).map(field => ({ name: field.replace(/=.*$/s, ''), value: tail(field.replace(/^[^=]*=?/, '')) }))
  const valueOf = (name: string): string => sent.find(field => field.name === name)?.value ?? ''
  const pieces = [...text.matchAll(GRAPH_PIECE)].map(found => found[0].replace(/\s*:$/, '')).filter(word => !word.startsWith('#'))
  const events = pieces.flatMap((word, i) => (word === 'event' ? [pieces[i + 1] ?? ''] : []))

  return (
    [text, ...fields].some(one => /\bAPPROVE\b/i.test(one)) ||
    events.some(word => !HARMLESS.test(word.startsWith('$') ? valueOf(word.slice(1)) : word)) ||
    sent.some(({ name, value }) => loose(name) || (/\bevent\]?$/i.test(name) && !HARMLESS.test(value)))
  )
}

// ---------------------------------------------------------------------------------------------------------------
// az
// ---------------------------------------------------------------------------------------------------------------

/** The groups of the Azure DevOps extension, and `rest`, which can call its address. Every other group of `az` is no matter of the catalog. */
const AZ_GROUPS: ReadonlySet<string> = new Set(['repos', 'boards', 'pipelines', 'artifacts', 'devops'])
/** Flags of every command, which may stand between its words too. */
const AZ_ALONE: ReadonlySet<string> = new Set(['--debug', '--verbose', '--only-show-errors', '--help', '-h'])
const AZ_VALUED: ReadonlySet<string> = new Set(['--output', '-o', '--query', '--subscription'])
const AZ: ReadonlyMap<string, PermissionId> = table([
  [READ, 'repos pr', 'checkout'],
  ['pr', 'repos pr', 'create update set-vote'],
  ['pr', 'repos pr reviewer', 'add remove'],
  ['pr', 'repos pr work-item', 'add remove'],
  ['pipelines', 'repos pr policy', 'queue'],
  ['push-any', 'repos ref', 'create delete lock unlock'],
  ['issues', 'boards work-item', 'create update delete'],
  ['issues', 'boards work-item relation', 'add remove'],
  ['issues', 'devops wiki page', 'create update'],
  ['pipelines', 'pipelines', 'run'],
  ['pipelines', 'pipelines build', 'queue cancel'],
  ['pipelines', 'pipelines build tag', 'add delete'],
  ['pipelines', 'pipelines release', 'create'],
  ['pipelines', 'pipelines runs tag', 'add delete'],
  ['pipelines', 'pipelines runs artifact', 'upload'],
  ['publish', 'artifacts universal', 'publish'],
  [READ, 'devops', 'invoke'],
])
/** Words that change something: a command that has one of them in front of a reading word is none that is known here. */
const AZ_WRITES: ReadonlySet<string> = new Set(['add', 'cancel', 'configure', 'create', 'delete', 'invite', 'lock', 'login', 'logout', 'publish', 'remove', 'reset', 'run', 'set', 'set-vote', 'unlock', 'update', 'upload'])
/** The other words of the commands, for the record of a refusal: nothing else that was typed is kept. */
const AZ_WORDS: ReadonlySet<string> = new Set([
  ...[...AZ.keys()].flatMap(name => name.split(' ')),
  ...AZ_GROUPS,
  ...AZ_WRITES,
  ...['admin', 'agent', 'approver-count', 'area', 'banner', 'build', 'case-enforcement', 'comment-required', 'definition', 'extension', 'file-size', 'folder', 'group', 'import', 'iteration', 'membership', 'merge-strategy'],
  ...['permission', 'policy', 'pool', 'project', 'queue', 'required-reviewer', 'security', 'service-endpoint', 'team', 'user', 'variable', 'variable-group', 'wiki', 'work-item-linking', 'azurerm', 'github', 'list', 'show', 'query', 'download'],
])

/** Flags of theirs that take no value at all: a word behind one stands by itself. */
const AZ_BARE: ReadonlySet<string> = new Set([...AZ_ALONE, '--yes', '-y', '--destroy', '--open'])
/** Flags that take a text, one word at least: a file behind one of them stays a text. `--description` of a pull request takes none too, and then a flag in the file is one. */
const AZ_TEXTS: ReadonlySet<string> = new Set(['--title', '--discussion', '--reason', '--wiql', '--comment', '--content', '--file-path', '--in-file', '--merge-commit-message', '--body', '-b', '--headers', '--uri-parameters', '--url-parameters'])

/** The most words a command of these groups has, and some more: what stands behind them is no part of its name. */
const AZ_DEEP = 8

function azReads(verb: string): boolean {
  return /^(?:list|show|query|download)$|^(?:list|show)-/.test(verb)
}

/**
 * The word is one of which only the run knows what it is. Before `az` reads anything it puts the text of a file in the
 * place of every word that begins with `@` (`@-`: what comes in from a pipe), so such a word may be a group, a verb or a
 * whole flag: `--status=completed`.
 */
function azHidden(word: string | undefined): boolean {
  return hidden(word) || word?.startsWith('@') === true
}

/** The values of a flag of `az` for each time it stands there. It may be cut short as long as it fits one (`--stat`, `--a`), and takes every word up to the next flag. */
function azTimes(args: readonly string[], name: string, short?: string): string[][] {
  return args.flatMap((word, i) => {
    const [flag = '', ...given] = word.split('=')
    const glued = short !== undefined && /^-[a-z]./i.test(word) && word.startsWith(short) ? word.slice(short.length).replace(/^=/, '') : undefined

    if (glued === undefined && flag !== short && !(flag.length > 2 && flag.startsWith('--') && name.startsWith(flag))) return []

    const next = args.slice(i + 1).findIndex(one => one.startsWith('-'))

    return [glued !== undefined ? [glued] : given.length > 0 ? [given.join('=')] : args.slice(i + 1, next < 0 ? undefined : i + 1 + next)]
  })
}

/** All of them together. Undefined: it is not there. */
function azValues(args: readonly string[], name: string, short?: string): string[] | undefined {
  const times = azTimes(args, name, short)

  return times.length === 0 ? undefined : times.flat()
}

/** A switch that takes `true` or `false`: on, or not known to be off. Of two the last counts, and one that stands alone is a yes. */
function azOn(args: readonly string[], name: string): boolean {
  return azTimes(args, name).some(values => !(values.length === 1 && /^(?:false|f|no|n|0|off)$/i.test(tidy(values[0]))))
}

/** A word that only the run knows stands where no flag waits for a value: it may be a flag itself. */
function azBrings(words: readonly string[], how: How): boolean {
  return words.some((word, i) => {
    const before = words[i - 1] ?? ''
    const waits = before.startsWith('-') && !before.includes('=')

    if (how.cut === true && i === words.length - 1) return false

    if (word.startsWith('-')) return false

    return word.startsWith('@') ? !AZ_TEXTS.has(before) : hidden(word) && (!waits || AZ_BARE.has(before))
  })
}

function azAsked(args: readonly string[], how: How): Asked | undefined {
  const path: string[] = []
  let first: string | undefined
  let raw = ''
  let at = 0

  for (; at < args.length && path.length < AZ_DEEP; at++) {
    const word = args[at] ?? ''

    if (AZ_VALUED.has(word)) at++
    else if (!word.startsWith('-')) {
      first ??= word
      raw ||= azHidden(word) ? word : ''
      path.push(tidy(word))
    } else if (!AZ_ALONE.has(word) && !AZ_VALUED.has(word.replace(/=.*$/s, ''))) break
  }

  const [group = ''] = path

  // A flag that none of its commands has in front of the group: what follows it is not known.
  if (path.length === 0) return how.more === true || (how.sure && !helps(args, how) && args.some(word => hidden(word) || AZ_GROUPS.has(tidy(word)))) ? asked(['az'], 'admin') : undefined
  if (azHidden(first)) return how.sure ? asked(['az'], 'admin') : undefined
  if (helps(args, how)) return undefined
  // No command of these takes a plain word.
  const open = how.more === true || raw !== '' || azBrings(args.slice(at), how)

  if (group === 'rest') return restAsked(args, open)
  if (!AZ_GROUPS.has(group)) return undefined

  const name = path.map((_, i) => path.slice(0, path.length - i).join(' ')).find(words => AZ.has(words))
  const words = name?.split(' ') ?? path.filter(word => AZ_WORDS.has(word))
  const what = ['az', ...words, ...numbered(azValues(args, '--id')?.[0])]
  const known = name === undefined ? undefined : AZ.get(name)
  const rest = args.slice(at)

  if (name === 'devops invoke') return asked(what, invokeNeed(args, open))
  if (name === 'repos pr set-vote') return asked(what, open || (azValues(args, '--vote') ?? ['']).some(vote => !/^(?:reject|reset|wait-for-author)$/i.test(vote)) ? 'merge' : 'pr')

  if (name === 'repos pr create' || name === 'repos pr update') {
    const ends = (azValues(args, '--status') ?? []).some(status => !/^(?:active|abandoned)$/i.test(status))
    const merges = open || ends || azValues(args, '--status')?.length === 0 || azOn(args, '--auto-complete') || azOn(args, '--bypass-policy')

    return asked(what, ...(name === 'repos pr create' || !merges ? ['pr' as const] : []), ...(merges ? ['merge' as const] : []))
  }

  // What is destroyed does not lie in the recycle bin.
  if (name === 'boards work-item delete' && (open || azValues(args, '--destroy') !== undefined)) return asked(what, 'admin')
  if (known !== undefined) return asked(what, known)
  if (raw === '' && azReads(path.at(-1) ?? '') && !path.some(word => AZ_WRITES.has(word))) return asked(what, READ)
  if (path.join(' ') === 'devops configure' && rest.length === 1 && ['--list', '-l'].includes(rest[0] ?? '')) return asked(what, READ)
  // A group alone only shows its help.
  if (raw === '' && rest.length === 0 && how.more !== true && !path.some(word => AZ_WRITES.has(word)) && words.length === path.length) return undefined

  return how.sure || AZ_WORDS.has(path[1] ?? '') ? asked(what, 'admin') : undefined
}

const AZ_METHODS = /^(?:get|head|options)$/i

/** A header that puts another method in place of the one that is typed: `X-HTTP-Method-Override: DELETE`. */
function overrides(word: string): boolean {
  return /method-override/i.test(word)
}

/** A header of which only the run knows the name, so it may be that one: `-H "$HEADER"`, `--headers @file`. */
function unnamed(header: string): boolean {
  return header.startsWith('@') || loose(header.replace(/[:=].*$/s, ''))
}

/** One of the methods deletes, or only the run knows it. */
function mayDelete(methods: readonly string[]): boolean {
  return methods.some(method => loose(method) || /^(?:delete$|@)/i.test(method))
}

/** What a call of `az devops invoke` that writes needs, by its area and its resource: `runs` are those of a pipeline in one area, and those of a test in another. */
const AZ_RESOURCES: ReadonlyMap<string, PermissionId> = new Map([
  // `az repos pr` has no word for a comment, so this is the way to write one.
  ['git pullrequestthreads', 'pr'],
  ['git pullrequestthreadcomments', 'pr'],
  // A vote is written there, and what is sent stands in a file.
  ['git pullrequestreviewers', 'merge'],
  ['wit workitems', 'issues'],
  ['wiki pages', 'issues'],
  ['build builds', 'pipelines'],
  ['pipelines runs', 'pipelines'],
])
/** A value that is put into the address as it stands and leads to another place than the resource names (`repositoryId=r/pullRequests/3?x=`), or may. */
const STRAYS = /[/?#%]|\.\.|^@|^[^=]*=@/

function invokeNeed(args: readonly string[], open: boolean): PermissionId {
  const methods = azValues(args, '--http-method') ?? []
  const resources = azValues(args, '--resource') ?? []
  const areas = azValues(args, '--area') ?? []

  if (!open && methods.every(method => AZ_METHODS.test(method))) return READ
  if (open || resources.length !== 1 || areas.length !== 1 || (azValues(args, '--route-parameters') ?? []).some(value => STRAYS.test(value) || loose(value))) return 'admin'

  const need = AZ_RESOURCES.get(`${tidy(areas[0])} ${tidy(resources[0])}`)

  return need === undefined || (mayDelete(methods) && need !== 'pr' && need !== 'merge') ? 'admin' : need
}

const DEVOPS_HOST = /^(?:https?:\/\/)?(?:[^/?#]*[.@])?(?:dev\.azure\.com|visualstudio\.com)\.?(?=[:/?#]|$)/i

/** `az rest`: only a call to an address of Azure DevOps is a matter of the catalog, and one whose address is not known here. */
function restAsked(args: readonly string[], open: boolean): Asked | undefined {
  // `--url` and `--uri` are one flag, of which the last counts.
  const addresses = [...new Set([...(azValues(args, '--url', '-u') ?? []), ...(azValues(args, '--uri') ?? [])])]
  const [address = ''] = addresses
  const methods = azValues(args, '--method', '-m') ?? []
  const overridden = args.some(overrides) || (azValues(args, '--headers') ?? []).some(unnamed)
  const what = ['az', 'rest']

  if (!open && !addresses.some(one => DEVOPS_HOST.test(one) || one.startsWith('@') || loose(one.replace(/^https?:\/\//i, '').split(/[/?#]/)[0]))) return undefined
  if (!open && !overridden && methods.every(method => AZ_METHODS.test(method))) return asked(what, READ)

  const segs = address.replace(/[?#].*$/s, '').toLowerCase().split('/')
  const names = segs.slice(segs.indexOf('_apis') + 1)
  const deletes = mayDelete(methods)

  if (open || addresses.length > 1 || overridden || !segs.includes('_apis') || segs.some(seg => seg === '..' || seg === '.' || seg.includes('%2'))) return asked(what, 'admin')

  // Told by its place: a repository may be called `threads`.
  if (names[0] === 'git' && names.includes('pullrequests')) {
    const part = names[names.lastIndexOf('pullrequests') + 2]

    return asked(what, part === 'threads' ? 'pr' : part === 'reviewers' ? 'merge' : 'admin')
  }

  if (!deletes && ((names[0] === 'wit' && names[1] === 'workitems') || (names[0] === 'wiki' && names[3] === 'pages'))) return asked(what, 'issues')
  if (!deletes && ((names[0] === 'pipelines' && names[2] === 'runs') || (names[0] === 'build' && names[1] === 'builds'))) return asked(what, 'pipelines')

  return asked(what, 'admin')
}

// ---------------------------------------------------------------------------------------------------------------
// The programs that publish packages
// ---------------------------------------------------------------------------------------------------------------

/** What of each program publishes, as the words it starts with. An empty one: the program does nothing else. */
const PUBLISHES: Readonly<Record<string, readonly string[]>> = {
  npm: ['publish', 'unpublish', 'deprecate', ...['dist-tag', 'dist-tags'].flatMap(tag => ['add', 'a', 'set', 's'].map(verb => `${tag} ${verb}`))],
  pnpm: ['publish', 'recursive publish', 'unpublish', 'deprecate', 'dist-tag add'],
  yarn: ['publish', 'npm publish'],
  bun: ['publish'],
  cargo: ['publish', 'release', 'workspaces publish', 'ws publish'],
  twine: ['upload'],
  poetry: ['publish'],
  uv: ['publish'],
  flit: ['publish'],
  hatch: ['publish'],
  pdm: ['publish'],
  maturin: ['publish', 'upload'],
  deno: ['publish'],
  jsr: ['publish'],
  changeset: ['publish'],
  lerna: ['publish'],
  np: [''],
  'release-it': [''],
  'semantic-release': [''],
  goreleaser: ['release', 'publish'],
  mix: ['hex.publish'],
  gem: ['push'],
  dotnet: ['nuget push'],
  nuget: ['push'],
  docker: ['push', 'image push', 'manifest push', 'compose push', 'buildx imagetools create'],
  'docker-compose': ['push'],
  podman: ['push', 'image push', 'manifest push'],
  buildah: ['push', 'manifest push'],
  nerdctl: ['push', 'image push', 'manifest push', 'compose push'],
  skopeo: ['copy'],
  crane: ['push', 'copy', 'cp'],
  oras: ['push', 'copy', 'cp'],
  helm: ['push'],
  vsce: ['publish'],
  ovsx: ['publish'],
  pod: ['trunk push'],
  dart: ['pub publish'],
  flutter: ['pub publish'],
}
/** Programs that take a list of things to do, in any order: the word that publishes, and how the command is told. */
const PUBLISHES_AMONG: Readonly<Record<string, { word: RegExp; what: string }>> = Object.fromEntries(
  (
    [
      ['mvn mvnw', /^deploy$|:deploy(?:-file)?(?:@|$)|^release:perform$|^jib:build$|jib-maven-plugin:(?:[^:]+:)?build$/, 'deploy'],
      // The task is the last part of its path: `:publisher:test` tests. Into the local store of Maven, and to the Docker of this machine (`jibDockerBuild`), is no publishing.
      ['gradle gradlew', /(?:^|:)(?:publish(?![^:]*ToMavenLocal$)[^:]*|jib)$/i, 'publish'],
      ['rake', /^release(?:\[|$)|^release:rubygem_push$/, 'release'],
      ['setup.py', /^upload$/, 'upload'],
    ] as const
  ).flatMap(([names, word, what]) => names.split(' ').map(name => [name, { word, what }])),
)
/**
 * The flags by which a program only shows what it would do, and of which of its commands (absent: all of them). One that
 * is not here has none: `changeset publish --dry-run` publishes.
 */
const DRY: Readonly<Record<string, { flag: RegExp; of?: RegExp }>> = Object.fromEntries(
  (
    [
      ['npm', /^--dry-run(?:=true)?$/, /^(?:un)?publish$/],
      ['pnpm', /^--dry-run(?:=true)?$/, /^(?:recursive )?publish$/],
      ['yarn', /^--dry-run(?:=true)?$/, /^npm publish$/],
      ['docker', /^--dry-run(?:=true)?$/, /^(?:compose push|buildx imagetools create)$/],
      ['bun deno jsr poetry uv mix docker-compose', /^--dry-run(?:=true)?$/],
      ['cargo dart flutter rake setup.py', /^(?:--dry-run(?:=true)?|-n)$/],
      ['gradle gradlew', /^(?:--dry-run|-m)$/],
      ['release-it semantic-release', /^(?:--dry-run(?:=true)?|-d)$/],
      ['np', /^--preview$/],
      ['goreleaser', /^--(?:snapshot|skip-publish)(?:=true)?$|^--skip=(?:[^=]*,)?publish(?:,|$)/],
    ] as const
  ).flatMap(([names, flag, of]) => names.split(' ').map(name => [name, { flag, ...(of === undefined ? {} : { of }) }])),
)
/** Their flags that take the next word and may stand in front of these words. */
const PUBLISH_VALUED: ReadonlySet<string> = new Set([
  ...['-C', '-w', '-F', '--prefix', '--workspace', '--filter', '--dir', '--cwd', '--registry', '--cache', '--userconfig', '--tag', '--otp', '--access', '--loglevel', '--config', '--color', '--project', '--directory'],
  ...['-H', '-P', '-pl', '-f', '-s', '--context', '--host', '--log-level', '--kube-context', '-p', '--package', '--from', '--with', '--python'],
])
/** Those that take none, whichever way the unknown ones are read. */
const PUBLISH_ALONE: ReadonlySet<string> = new Set(['-y', '--yes', '-r', '--recursive', '-ws', '--workspaces', '--silent', '--quiet', '-q', '--verbose', '-v', '--offline', '--locked', '--debug', '-D', '--no-daemon', '-B', '--batch-mode'])
/**
 * Of these programs the flags that take the next word for sure, whatever it is. A service may be called `publish`:
 * `pnpm --filter publish test`, `docker compose -p push up`. A flag that is alone to the program does not stand here
 * (`pnpm -w publish`, `gradle -s publish`).
 */
const TAKES: Readonly<Record<string, ReadonlySet<string>>> = Object.fromEntries(
  (
    [
      ['npm', '-w --workspace -C --prefix'],
      ['pnpm', '-C --dir -F --filter --filter-prod'],
      ['yarn', '--cwd'],
      ['bun', '--cwd -F --filter'],
      ['cargo', '-C -Z --config --color'],
      ['poetry', '-C --directory -P --project'],
      ['uv', '--directory --project --config-file --cache-dir'],
      ['npx', '-p --package -c --call -w --workspace'],
      ['bunx pnpx', '-p --package'],
      ['uvx', '-p --python --from --with'],
      ['docker docker-compose', '-c --context -H --host -l --log-level --config -p --project-name -f --file --profile --env-file --project-directory'],
      ['helm', '-n --namespace --kube-context --kubeconfig'],
      ['mvn mvnw', '-f --file -s --settings -gs --global-settings -t --toolchains -T --threads -P --activate-profiles -pl --projects -rf --resume-from -l --log-file -b --builder'],
      ['gradle gradlew', '-x --exclude-task --tests -p --project-dir -b --build-file -c --settings-file -I --init-script -g --gradle-user-home --include-build --console --max-workers --task --dependency --configuration'],
    ] as const
  ).flatMap(([names, flags]) => names.split(' ').map(name => [name, new Set(flags.split(' '))])),
)
/** Programs that run another one: the words that do it, the program follows. */
const RUNS: Readonly<Record<string, readonly string[]>> = {
  npx: [''],
  bunx: [''],
  pnpx: [''],
  uvx: [''],
  npm: ['exec', 'x'],
  // These three run an installed program by its bare name too: `pnpm changeset publish`.
  pnpm: ['dlx', 'exec', ''],
  yarn: ['dlx', 'exec', ''],
  bun: ['x', ''],
  corepack: [''],
  uv: ['run', 'tool run'],
  poetry: ['run'],
  pipx: ['run'],
  bundle: ['exec'],
}

/** The plain words of a command, and where each of them stands in it. */
type Plain = { words: string[]; at: number[] }

/** Read in three ways: only the flags known to take a value take the next word, every flag that may does, none does (`-s` is silent to npm and a file to another) but those that do for sure in this program. */
function eachWay(name: string, args: readonly string[]): [Plain, Plain, Plain] {
  const sure = Object.hasOwn(TAKES, name) ? TAKES[name] : undefined

  const read = (takes: 'known' | 'all' | 'none'): Plain => {
    const out: Plain = { words: [], at: [] }

    for (let i = 0; i < args.length; i++) {
      const word = args[i] ?? ''

      // `cargo +nightly publish`: the toolchain.
      if (word.startsWith('+')) continue
      if (!word.startsWith('-')) {
        out.words.push(word)
        out.at.push(i)
      } else if (sure?.has(word) === true) i++
      else if (word !== '--' && !word.includes('=') && takes !== 'none' && ((takes === 'all' && !PUBLISH_ALONE.has(word)) || PUBLISH_VALUED.has(word))) i++
    }

    return out
  }

  return [read('known'), read('all'), read('none')]
}

/** `short`: a first word cut short counts for the whole one, as npm takes it (`npm pub`). */
function startsWords({ words: plain }: Plain, words: string, short = false): boolean {
  return words === '' || words.split(' ').every((word, i) => tidy(plain[i]) === word || (short && i === 0 && tidy(plain[i]).length >= (word === 'publish' ? 2 : 3) && word.startsWith(tidy(plain[i]))))
}

/** A flag that says "only show it", and nothing that may take it back: a `false` behind it, which npm reads as its value, a second one (`--no-dry`), a word of which only the run knows what it is. `does`: the command of the program that would publish. */
function staysDry(name: string, args: readonly string[], more: boolean, does: string | undefined): boolean {
  // The other way round: it only shows what it would do until it is told to.
  if (name === 'cargo' && does === 'release') return !more && !args.some(word => loose(word) || /^(?:--execute(?:=|$)|-[a-z]*x)/.test(word))

  const dry = Object.hasOwn(DRY, name) ? DRY[name] : undefined

  if (more || dry === undefined || (dry.of !== undefined && !dry.of.test(does ?? ''))) return false

  const words = args.map((word, i) => (args[i - 1] === '--skip' ? `--skip=${word}` : word))
  const asks = (word: string): boolean => dry.flag.test(word)
  // `--snapshot=false`, `--dry-run false`, `--no-preview`; and `--tag --dry-run`, the name of a tag.
  const off = (word: string, i: number): boolean =>
    loose(word) ||
    (!asks(word) && (asks(word.replace(/=.*$/s, '')) || (word.startsWith('--no-') && asks(`--${word.slice(5).replace(/=.*$/s, '')}`)))) ||
    (asks(word) && (args[i + 1] === 'false' || PUBLISH_VALUED.has(args[i - 1] ?? ''))) ||
    (/^--(?:no-)*dr/.test(word) && !asks(word))

  return words.some(word => dry.flag.test(word)) && !words.some(off)
}

/** An image at a registry on this machine, as a local cluster has one. */
const NEAR = /^(?:docker:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d+)?\/[\w./:@-]+$/
/** What `skopeo` copies to and from; all but the first are files and stores of this machine. */
const SKOPEO = /^(?:docker:\/\/|(?:dir|oci|oci-archive|docker-archive|docker-daemon|containers-storage|sif|tarball):)/

/** What is pushed or copied goes to a place on this machine: that publishes to nobody. */
function staysNear(name: string, args: readonly string[], { words }: Plain): boolean {
  if (name === 'skopeo') {
    const [, to = '', ...more] = words.filter(word => SKOPEO.test(word) || loose(word))

    return more.length === 0 && !loose(to) && (NEAR.test(to) || (SKOPEO.test(to) && !to.startsWith('docker:')))
  }

  if (name === 'crane') return words.length === 3 && NEAR.test(words[2] ?? '')
  // Behind a flag it is not known which word is the place.
  if (name === 'oras') return args[0] === 'push' ? NEAR.test(args[1] ?? '') : args.length === 3 && NEAR.test(args[2] ?? '')

  return ['docker', 'podman', 'nerdctl'].includes(name) && args.length === 2 && args[0] === 'push' && NEAR.test(args[1] ?? '')
}

function packageAsked(name: string, args: readonly string[], more: boolean, depth = 0): Asked | undefined {
  // `python -m twine upload`, `python setup.py sdist upload`.
  if (/^(?:python[\d.]*|py)$/.test(name)) {
    const at = args.findIndex((word, i) => !word.startsWith('-') && !['-W', '-X'].includes(args[i - 1] ?? ''))
    const program = args[at - 1] === '-m' ? tidy(args[at]) : commandName(args[at] ?? '') === 'setup.py' && args[at - 1] !== '-c' ? 'setup.py' : undefined

    return program === undefined ? undefined : packageAsked(program, args.slice(at + 1), more, depth + 1)
  }

  const ways = eachWay(name, args)
  // Read as the program itself reads them where all of its flags with a value are known.
  const [known, , closest] = ways

  // The last word of all: `--help false` is no help to npm.
  if ((args.at(-1) === '--help' && helps(args, { own: '', sure: true, more }, false)) || (args.length === 1 && args[0] === '--version' && !more)) return undefined

  // `yarn npm publish` is a command of yarn's own.
  const itself = (Object.hasOwn(PUBLISHES, name) ? PUBLISHES[name] : undefined)?.find(one => ways.some(plain => startsWords(plain, one, name === 'npm')))

  for (const words of (Object.hasOwn(RUNS, name) && depth < 3 ? RUNS[name] : undefined) ?? []) {
    if (words === '' && itself !== undefined) continue

    for (const plain of ways) {
      if (!startsWords(plain, words)) continue

      const nth = words === '' ? 0 : words.split(' ').length
      const program = plain.words[nth] ?? ''
      // `@vscode/vsce@latest` is `vsce`, and `@changesets/cli` goes by the name of its scope.
      const version = program.indexOf('@', Math.max(program.lastIndexOf('/'), 0) + 1)
      const called = version < 0 ? program : program.slice(0, version)
      const found = program === '' ? undefined : packageAsked(called === '@changesets/cli' ? 'changeset' : commandName(called), args.slice((plain.at[nth] ?? 0) + 1), more, depth + 1)

      if (found !== undefined) return found
    }
  }

  if (staysDry(name, args, more, itself) || (!more && staysNear(name, args, closest))) return undefined

  const among = Object.hasOwn(PUBLISHES_AMONG, name) ? PUBLISHES_AMONG[name] : undefined

  if (among !== undefined) return closest.words.some(word => among.word.test(word)) ? asked([name, among.what], 'publish') : undefined
  if (['docker', 'podman', 'nerdctl', 'docker-compose'].includes(name) && /^(?:build|buildx|builder|bake|compose|image)$/.test(tidy(known.words[0])) && args.some((word, i) => /^--push(?:=(?!false)|$)/.test(word) || (/(?:^|[=,])(?:type=registry|push=true)(?:,|$)/.test(word) && !word.startsWith('--cache-from=') && args[i - 1] !== '--cache-from'))) return asked([name, 'build', '--push'], 'publish')

  if (itself !== undefined) return asked([name, ...(itself === '' ? [] : [itself]), ...(name === 'cargo' && itself === 'release' ? ['--execute'] : [])], 'publish')
  // `yarn workspaces foreach npm publish`.
  if (name === 'yarn' && known.words.some((word, i, all) => word === 'npm' && all[i + 1] === 'publish')) return asked([name, 'npm publish'], 'publish')

  return undefined
}

// ---------------------------------------------------------------------------------------------------------------
// One command
// ---------------------------------------------------------------------------------------------------------------

/** The programs whose words are read wherever in a command they stand (`find . -exec git push \;`). */
export const REMOTE_PROGRAMS: ReadonlySet<string> = new Set(['git', 'gh', 'az'])

/**
 * A command as this module words it (`Asked.what`): the words of its tables, and perhaps a number. What is anything else
 * a member's model may have typed, and the office repeats it to no other model.
 */
export function isWorded(what: string): boolean {
  const words = what.replace(/ \d{1,10}$/, '')

  // Behind a group alone (`gh repo`) stood a verb that is in no table.
  return [words, `${words} x`].some(line => needsOf(line.split(' '), { own: '', sure: true })?.what === words)
}

/** What one command needs, its words from the program on, redirections left out. Undefined: nothing of the catalog. */
export function needsOf(words: readonly string[], how: How): Asked | undefined {
  const name = commandName(words[0] ?? '')
  const args = words.slice(1)

  if (name === 'git') return gitAsked(args, how)
  if (name === 'gh') return ghAsked(args, how)
  if (name === 'az') return azAsked(args, how)

  // The words of a package tool are ordinary ones: `npm publish` in a text is no command.
  return how.sure ? packageAsked(name, args, how.more === true) : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// The tools of an MCP server
// ---------------------------------------------------------------------------------------------------------------

/** The front of a tool's name that says which part of Azure DevOps it belongs to. */
const TOOL_AREA = /^(?:ado|mcp|repos?|wit|work|wiki|pipelines?|build|core|testplan|advsec)_(?=.)/
const TOOL_READS: ReadonlySet<string> = new Set(['get', 'list', 'search', 'read', 'query', 'show', 'download', 'my'])
const TOOL_WRITES = /(?:^|_)(?:add|approve|cancel|close|complete|create|delete|dismiss|edit|fork|merge|move|push|remove|run|set|submit|trigger|update|upload|upsert|vote|write)(?:_|$)/
/** What a tool that writes needs, by its name; the first that fits. */
const TOOLS: readonly (readonly [RegExp, PermissionId])[] = [
  [/^merge_pull_request$|auto_?merge|vote_pull_request|pull_request_vote/, 'merge'],
  [/^wit_/, 'issues'],
  [/^wiki_.*page/, 'issues'],
  [/^work_/, 'issues'],
  [/pull_?request|pending_review|copilot_review|^repo_.*(?:comment|thread)/, 'pr'],
  [/^(?:create_or_update_file|push_files|delete_file|create_branch|repo_create_branch|repo_file_write|delete_branch|repo_delete_branch)$/, 'push-any'],
  [/^(?:delete|transfer)_issue$/, 'admin'],
  [/issue|label_write|projects_write|project_item|discussion/, 'issues'],
  [/^(?:actions_run_trigger|run_workflow|rerun_\w+|cancel_workflow_run|pipelines_write|pipelines_run_pipeline|pipelines_update_build_stage)$/, 'pipelines'],
  [/_release$|_gist$|^release_write$/, 'publish'],
]

/** What such a tool may be told to do under the need of its name (`_write`: one tool, several things), and what it needs where it is told anything else or does not say. */
const TOOL_ACTIONS: ReadonlyMap<PermissionId, { known: RegExp; else: PermissionId }> = new Map([
  ['pr', { known: /^(?:create|update|reply|comment|(?:add|update|create)_comment|(?:create|update|resolve|unresolve)_thread|update_status|(?:submit|delete)_pending|(?:add|remove|update)_reviewers?|abandon|reactivate)$/, else: 'merge' }],
  ['issues', { known: /^(?:create|update|add|remove|reply|reprioritize|link|unlink|assign|close|reopen|update_batch|(?:add|create|update)_(?:comment|child|children|work_items?|iterations?|artifact_link)|(?:un)?mark_answer|(?:add|update|delete)_project_item|create_project|create_project_status_update|create_iteration_field)$/, else: 'admin' }],
  ['pipelines', { known: /^(?:run|queue|rerun|retry|cancel|run_workflow|run_pipeline|rerun_workflow_run|rerun_failed_jobs|cancel_workflow_run|update_build_stage)$/, else: 'admin' }],
])

/**
 * What a tool of GitHub's or Azure DevOps' own server needs besides the server itself, by the tool's own name (the part
 * behind the server's) and what it is told to do. Empty: it reads. One that writes and is not known needs `admin`.
 */
export function toolNeeds(tool: string, input: Record<string, unknown>): PermissionId[] {
  const spelled = (text: string): string =>
    text
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .toLowerCase()
  const name = spelled(tool)
  const typed = (key: string): string => (typeof input[key] === 'string' || typeof input[key] === 'number' || typeof input[key] === 'boolean' ? String(input[key]) : '')
  const said = (key: string): string => typed(key).toLowerCase()
  const words = name.replace(TOOL_AREA, '').split('_')

  // `get_workflow_run`, `pull_request_read`; not `get_or_create_label`.
  if ((TOOL_READS.has(words[0] ?? '') && !name.includes('_or_')) || (TOOL_READS.has(words.at(-1) ?? '') && !TOOL_WRITES.test(name))) return []

  // One tool that does several things says which in an argument; where both of these stand there, both count.
  const does = [typed('action'), typed('method')].flatMap(word => (word === '' ? [] : [spelled(word)]))
  const ends = does.some(word => /complete|vote|merge|approve/.test(word)) || /^approve/.test(said('event')) || said('status') === 'completed' || !['', 'false'].includes(said('autoComplete')) || !['', '0', 'false'].includes(said('vote'))

  if (/pull_?request|pending_review/.test(name) && !name.startsWith('wit_') && ends) return ['merge']

  const need = TOOLS.find(([form]) => form.test(name))?.[1] ?? 'admin'
  const wider = TOOL_ACTIONS.get(need)

  return [wider !== undefined && /_write$|^actions_run_trigger$/.test(name) && (does.length === 0 || does.some(word => !wider.known.test(word))) ? wider.else : need]
}
