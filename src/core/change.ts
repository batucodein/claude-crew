// Crew's own code and the changes to it, as texts: what a commit of the store says, which files are a delivered Crew,
// the settings and variables git runs with, and what a change must not touch without a word. Pure: git's answers in,
// words and lines out. Running git is src/io/code.ts.
//
// The words: a **version** is one complete copy of Crew's code, named by a commit; the **store** is the bare
// repository `<home>/.crew/code.git`; its branch `upstream` is Crew as it was delivered, its branch `live` is that plus
// the owner's changes, one commit each. A **delivered** version came with Crew itself: the installed plugin, or the
// folder Crew was started from.

import { safeLine } from './harness'
import { clean, clip, firstLine, parseJson } from './text'
import { PLUGIN } from './types'

// ---------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------

/**
 * One commit of the branch `live`, as the owner reads it. `at`: when it was made, in milliseconds (git keeps whole
 * seconds). `note`: the one line that says what he sees. `removed`: how many tests it took out. `safety`: it touched
 * the code of a safety rule. `update`: the delivered version it is, or brought in. `wish`: the wish it was made for, as
 * the caller named it.
 */
export type Change = { commit: string; at: number; note: string; removed: number; safety: boolean; update?: string; wish?: string }

/**
 * A version that is ready for the checks and is not on `live` yet. `folder`: the clone it was made in; `release` moves
 * that clone on. `commit` and `tree`: the clone's commit and its files. `base`: the commit of `live` it contains and
 * was compared with. `update`: the delivered commit it brings in. `clean`: git alone made it, from two versions that
 * exist already (`merged`); no word of it was written for this.
 */
export type Candidate = { folder: string; commit: string; tree: string; base: string; update?: string; note: string; safety: boolean; clean?: true }

/**
 * What the store holds after `prepare`: the commits of its two branches and the number of the delivered version.
 * `waiting`: a delivered version that `live` does not contain, because the owner has changes of his own. `missed`: why
 * the delivered Crew could not be looked at this time, in one line; the rest is then what the store had before.
 */
export type Prepared = { live: string; upstream: string; version: string; waiting?: { version: string }; missed?: string }

/**
 * Where the delivered Crew comes from (`<home>/.crew/source.json`): the installed plugin of that id, or a folder. `path`
 * of an installed one: the folder its code is read from, when that is somebody's own and not a copy the program made.
 * `version` and `stamp` are of what was last taken in, `taken` is the commit of `upstream` it became: the same stamp
 * means that there is nothing new to read, as long as `upstream` still names that commit.
 */
export type Source = ({ kind: 'installed'; id: string; path?: string } | { kind: 'folder'; path: string }) & { version?: string; stamp?: string; taken?: string }

/** A row of `claude plugin list --json`, as far as it is read. `folder`: the folder the plugin's code is read from. `read`: that folder is somebody's own, not a copy the program made. */
export type PluginRow = { id: string; enabled: boolean; folder?: string; read: boolean }

/**
 * A commit as `parseLog` reads it: the change it says, and its parents, the first one first. `work`: the commit of the
 * clone its files came from. That one is no parent, and a clone that never got to the released commit still holds it.
 */
export type LogRow = Change & { parents: string[]; work?: string }

// ---------------------------------------------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------------------------------------------

export const LIVE = 'refs/heads/live'
export const UPSTREAM = 'refs/heads/upstream'
/** Commits the owner took back, `refs/undone/<n>`. */
export const UNDONE = 'refs/undone/'
/** Commits of a clone that the checks read out of the store, `refs/tried/<ms>-<random>`. */
export const TRIED = 'refs/tried/'
/** The note of the one commit that saves what a running Crew holds when the store is gone. */
export const SAVED_NOTE = 'changes made before'

/** The longest note of a change, in characters, and the longest name of a wish. */
export const NOTE_CHARS = 100
export const WISH_CHARS = 200

/**
 * The files that hold a safety rule: the guard, what a member's session holds back while it loads, the question before
 * a command, the checks of a release, and the ways a version goes live and back, the launcher and the rescue script
 * with them. A change that differs here is marked for the owner (`Change.safety`).
 */
export const SAFETY_FILES: readonly string[] = [
  'src/core/guard.ts',
  'src/core/lines.ts',
  'src/core/windows.ts',
  'src/core/held.ts',
  'src/core/permissions.ts',
  'src/core/remote.ts',
  'src/core/shapes.ts',
  'src/core/kit.ts',
  'src/io/kit.ts',
  'src/member/kit.ts',
  'src/io/real.ts',
  'src/core/commands.ts',
  'src/core/asks.ts',
  'src/core/suite.ts',
  'src/io/checks.ts',
  'src/core/change.ts',
  'src/io/code.ts',
  'src/core/live.ts',
  'src/io/live.ts',
  'src/core/window.ts',
  'src/io/window.ts',
  'src/core/golive.ts',
  'src/host/change.ts',
  'src/member/release.ts',
]

/**
 * The calls that put those rules to work stand in files that hold much else (`hooks/register.tsx` above all). Marking
 * the whole file would mark nearly every change of the pane, so there a change counts when a line with one of these
 * calls was added or taken away: git's `-G` with this pattern.
 */
export const SAFETY_CALLS = '(guardTool|judgeTool|granted|takeKit|heldServer|judgePlugin|listedSkills|commandCall|readCommand|commandAsk|asksFirst|ranForBoss|deleteAsk|askOf|setAsk|typedByPerson|modelsOwnCall|hisTurn|createChanger|withTurn)[(]'

/** What the way back rests on: a version may have these only as one version that was live or delivered has them, all of them as that one. */
export const FIXED_PATHS: readonly string[] = ['.claude-plugin', 'hooks/hooks.json']

const COMMIT = /^[0-9a-f]{40}$/
const START = /^[0-9a-f]{7,40}$/

/** Whether a text is a commit's full name. */
export function isCommit(text: string | undefined): text is string {
  return text !== undefined && COMMIT.test(text)
}

/** Whether a text is a commit's name or the beginning of one: 7 to 40 hex digits. A version's id (src/core/live.ts) is one. */
export function isCommitStart(text: string): boolean {
  return START.test(text)
}

// ---------------------------------------------------------------------------------------------------------------
// What git runs with
// ---------------------------------------------------------------------------------------------------------------

/**
 * The variables of every git call. None of the owner's settings is read (his signing, his hooks, his line ends would
 * break the steps): no system file, a global file of Crew's own (`config`; `/dev/null` is no file on Windows), no
 * settings from variables, which a member's run carries (`noPushEnv` in src/core/config.ts). The repository and its
 * working tree are named in each command, which wins over an inherited `GIT_DIR` and `GIT_WORK_TREE`; `index` is always
 * named here, for the same reason. A variable can only be set, not taken away, so the ones that must not count
 * are set to what git takes for "not set". Two of them have no such value, the folders of the objects and of the
 * branches: `dir` names the git folder that holds both, and is left out for a linked working tree, whose branches lie
 * elsewhere. `at`: the moment a commit made by the call carries.
 */
export function gitEnv(config: string, index: string, at: number, dir?: string): Record<string, string> {
  const date = `@${Math.floor(at / 1000)} +0000`

  return {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_COUNT: '0',
    GIT_CONFIG_PARAMETERS: '',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_INDEX_FILE: index,
    GIT_NAMESPACE: '',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '',
    ...(dir === undefined ? {} : { GIT_COMMON_DIR: dir, GIT_OBJECT_DIRECTORY: `${dir}/objects` }),
    GIT_SHALLOW_FILE: '',
    GIT_GRAFT_FILE: '',
    GIT_DEFAULT_REF_FORMAT: 'files',
    GIT_DEFAULT_HASH: 'sha1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_LITERAL_PATHSPECS: '0',
    GIT_GLOB_PATHSPECS: '0',
    GIT_NOGLOB_PATHSPECS: '0',
    GIT_ICASE_PATHSPECS: '0',
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_TERMINAL_PROMPT: '0',
    GIT_MERGE_AUTOEDIT: 'no',
    GIT_AUTHOR_NAME: 'Crew',
    GIT_AUTHOR_EMAIL: 'crew@localhost',
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: 'Crew',
    GIT_COMMITTER_EMAIL: 'crew@localhost',
    GIT_COMMITTER_DATE: date,
    LC_ALL: 'C',
  }
}

/**
 * The global settings file of those calls. One setting: git refuses to fetch from a repository whose folder belongs to
 * another user, and on a disk that keeps no owners (a memory stick, a share) that is every folder. The two sides of
 * Crew's fetches are Crew's own folders.
 */
export const GLOBAL_CONFIG = '[safe]\n\tdirectory = *\n'

/**
 * Git's own rule for line ends turns CR LF into LF in every text file it takes in. A `.cmd` file needs its CR LF, so
 * such files are left as they are.
 */
export const ATTRIBUTES = '*.cmd -text\n*.bat -text\n'

/** The name of the file, beside a repository's `config`, that holds Crew's settings for it. */
export const OWN_CONFIG = 'crew.config'

/** A path as a value of a git settings file: `/` on Windows (git reads both there), quoted, `\` and `"` escaped. */
export function configPath(path: string): string {
  const flat = /^[A-Za-z]:/.test(path) || path.startsWith('\\\\') ? path.replace(/\\/g, '/') : path

  return `"${flat.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/**
 * The folder git looks for hooks in: none. It is named below a file of the store, where no folder can be made: a hook
 * in the clone's own git folder would be a model's program, and git starts it for whoever runs git there.
 */
export function noHooks(store: string): string {
  return `${store}/HEAD/none`
}

// The settings the store and a clone share. `dir`: the repository's own git folder. The two file settings are named
// because git looks into the owner's `~/.config/git` without them.
function shared(dir: string, store: string): string[] {
  return [
    '[core]',
    '\tautocrlf = input',
    '\teol = lf',
    '\tsafecrlf = false',
    '\tfileMode = false',
    '\tlongpaths = true',
    '\tfsmonitor = false',
    '\tlogAllRefUpdates = true',
    `\thooksPath = ${configPath(noHooks(store))}`,
    `\tattributesFile = ${configPath(`${dir}/crew.attributes`)}`,
    '\texcludesFile = ""',
    '[user]',
    '\tname = Crew',
    '\temail = crew@localhost',
    '[commit]',
    '\tgpgsign = false',
    '[gc]',
    '\tauto = 0',
    '[maintenance]',
    '\tauto = false',
  ]
}

/** The store's settings. Nobody pushes into it: every ref is hidden from a push. */
export function storeConfig(dir: string): string {
  return [...shared(dir, dir), '[receive]', '\thideRefs = refs/', ''].join('\n')
}

/**
 * The settings of a clone in which a model works with git itself, so they stand in its files, not in Crew's calls. Its
 * `origin` is the store, and a push there is sent to an address nothing answers: a git from Apple (2.50.1) reads none
 * of the store's own settings, the ban on pushes with them, when the store's path holds a letter outside ASCII.
 * The model's own commands read the owner's settings too, so those that would stop a merge, a cherry-pick or a rebase
 * there, or change what it writes, are named: a wanted signature, an editor that waits for somebody, branches that move
 * along with a rebase, another sign for the comments in git's own messages. A merge is always a commit: a delivered
 * version he took back is let in again by that commit alone.
 */
export function cloneConfig(dir: string, store: string): string {
  return [
    ...shared(dir, store),
    '[remote "origin"]',
    `\turl = ${configPath(store)}`,
    '\tfetch = +refs/heads/*:refs/remotes/origin/*',
    '\tfetch = +refs/undone/*:refs/undone/*',
    '\ttagOpt = --no-tags',
    '[url "crew-no-push://blocked/"]',
    `\tpushInsteadOf = ${configPath(store)}`,
    '[push]',
    '\tdefault = nothing',
    '[core]',
    '\teditor = true',
    '\tcommentChar = "#"',
    '[commit]',
    '\tcleanup = default',
    '[merge]',
    '\tff = false',
    '\tverifySignatures = false',
    '[rebase]',
    '\tupdateRefs = false',
    '[rerere]',
    '\tenabled = false',
    '[advice]',
    '\tdetachedHead = false',
    '',
  ].join('\n')
}

/** The line of a `config` that pulls Crew's settings in: it is written when git's `init` is done, so it says that too. */
const PULL = `path = ${OWN_CONFIG}`

/** What git's `init` writes about the disk a repository lies on. Its other two, `bare` and `worktree`, are Crew's to say. */
const INIT_LINE = /^\s*(?:repositoryformatversion\s*=\s*0|(?:filemode|logallrefupdates|symlinks|ignorecase|precomposeunicode)\s*=\s*(?:true|false))\s*$/i

/** Whether `init` was ever finished in the repository whose `config` this is. */
export function isOwnConfig(text: string | undefined): text is string {
  return text?.includes(PULL) === true
}

/**
 * Of a `config` only the lines `init` wrote about the disk; undefined when there are none. A model works in a clone,
 * and many a setting names a program git then starts (a filter, a merge driver, a file to read more settings from):
 * run by the office, that program would run past the guard. So nothing else of the file is ever kept.
 */
export function initConfig(text: string): string | undefined {
  const lines = clean(text)
    .split('\n')
    .filter(line => INIT_LINE.test(line))

  return lines.length === 0 ? undefined : `[core]\n${lines.map(line => `\t${line.trim()}\n`).join('')}`
}

/**
 * The `config` of a repository of Crew's: what `init` wrote about the disk, and Crew's settings pulled in behind it,
 * where they win. The store becomes a bare repository here: `init --bare` refuses to run where `GIT_WORK_TREE` is
 * inherited, so it is made as one with a working tree. Undefined when the file is exactly that already.
 */
export function ownConfig(text: string, bare: boolean): string | undefined {
  const own = `${initConfig(text) ?? '[core]\n'}\tbare = ${bare}\n[include]\n\t${PULL}\n`

  return own === text ? undefined : own
}

// ---------------------------------------------------------------------------------------------------------------
// What a commit says
// ---------------------------------------------------------------------------------------------------------------

/** The title of a delivered version. `commit`: the one it was read from in somebody's repository, where the number does not change with every commit. */
export function updateNote(version: string, commit?: string): string {
  return `Crew ${version}${commit === undefined ? '' : ` · ${commit.slice(0, 7)}`}`
}

/** The name of a wish as it is kept: one visible line. */
export function wishLine(wish: string): string {
  return clip(safeLine(wish).trim(), WISH_CHARS)
}

/** A change as the message of its commit: the note, and a trailer for each thing that is not nothing. */
export function changeMessage(change: { note: string; removed: number; safety: boolean; update?: string; work?: string; wish?: string }): string {
  const wish = wishLine(change.wish ?? '')
  const trailers = [
    ...(change.update === undefined ? [] : [`Crew-update: ${change.update}`]),
    ...(change.removed > 0 ? [`Crew-removed-tests: ${change.removed}`] : []),
    ...(change.safety ? ['Crew-safety: yes'] : []),
    ...(wish === '' ? [] : [`Crew-wish: ${wish}`]),
    ...(change.work === undefined ? [] : [`Crew-work: ${change.work}`]),
  ]

  return [change.note, ...(trailers.length === 0 ? [] : ['', ...trailers]), ''].join('\n')
}

/** What `parseLog` reads: `git log` with this format. The two separators are characters no message of Crew's holds. */
export const LOG_FORMAT = '--format=%x1e%H%x1f%P%x1f%ct%x1f%B'

/**
 * The commits of a `git log` in `LOG_FORMAT`, in git's order. A commit somebody made by hand is one too: its first line
 * is the note, and it has no trailers. What is no commit is left out.
 */
export function parseLog(stdout: string): LogRow[] {
  const rows: LogRow[] = []

  for (const part of clean(stdout).split('\x1e')) {
    const [commit = '', parents = '', at = '', ...rest] = part.split('\x1f')

    if (!isCommit(commit)) continue

    const body = rest.join('\x1f')
    // The first line is the note, and a note may read like a trailer.
    const below = body.split('\n').slice(1).join('\n')
    const trailer = (name: string): string | undefined => new RegExp(`^Crew-${name}: *(\\S+) *$`, 'm').exec(below)?.[1]
    const update = trailer('update')
    const removed = Number(trailer('removed-tests') ?? '0')
    const work = trailer('work')
    const wish = /^Crew-wish: *(.*\S) *$/m.exec(below)?.[1]
    // Counted as the note was (`noteError`): in characters, not in the halves some of them are stored in.
    const note = [...safeLine(firstLine(body, 4 * NOTE_CHARS))]

    rows.push({
      commit,
      at: Number(at) * 1000,
      note: note.length > NOTE_CHARS ? `${note.slice(0, NOTE_CHARS - 2).join('').trimEnd()} …` : note.join(''),
      removed: Number.isSafeInteger(removed) && removed > 0 ? removed : 0,
      safety: trailer('safety') === 'yes',
      ...(update === undefined ? {} : { update }),
      ...(wish === undefined ? {} : { wish }),
      parents: parents.split(' ').filter(isCommit),
      ...(isCommit(work) ? { work } : {}),
    })
  }

  return rows
}

/** The change a row of the log says, without its parents. */
export function changeOf(row: LogRow): Change {
  const { parents: _parents, work: _work, ...change } = row

  return change
}

/** The delivered commit a commit of `live` is or brought in: its second parent when it merged one. */
export function deliveredBy(row: LogRow): string | undefined {
  return row.update === undefined ? undefined : (row.parents[1] ?? row.commit)
}

/**
 * A change as the owner reads it: `the pane shows today's cost · 2 tests removed · safety rule changed`; `Crew 0.1.4`.
 * A delivered version that came in with a model's change is named where the note does not name it: it may be one he had
 * taken back, and that he asked for it again is known from the model alone.
 */
export function noteText(change: Pick<Change, 'note' | 'removed' | 'safety' | 'update'>): string {
  const update = change.update === undefined ? undefined : updateNote(change.update)
  // `Crew 0.1.2` is not named by `Crew 0.1.20`.
  const isNamed = update !== undefined && change.note.split(update).slice(1).some(rest => !/^[.+-]?[0-9A-Za-z]/.test(rest))

  return [
    change.note,
    ...(update === undefined || isNamed ? [] : [`with ${update}`]),
    ...(change.removed > 0 ? [`${change.removed} ${change.removed === 1 ? 'test' : 'tests'} removed`] : []),
    ...(change.safety ? ['safety rule changed'] : []),
  ].join(' · ')
}

/** Why a note is none; undefined when it is one visible line of 1 to 100 characters. */
export function noteError(note: string): string | undefined {
  const text = note.trim()

  if (text === '') return 'note is empty: write one line that says what the boss will see.'
  if (safeLine(text) !== text) return 'note must be one line of visible characters. Write it again.'
  if ([...text].length > NOTE_CHARS) return `note has ${[...text].length} characters, ${NOTE_CHARS} are allowed. Write a shorter one.`

  return undefined
}

// ---------------------------------------------------------------------------------------------------------------
// The delivered Crew
// ---------------------------------------------------------------------------------------------------------------

function rec(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** `source.json`; undefined when it is missing or holds anything else. */
export function readSource(text: string | undefined): Source | undefined {
  const raw = rec(parseJson<unknown>(text))

  if (raw === undefined || raw.v !== 1) return undefined

  const version = str(raw.version)
  const stamp = str(raw.stamp)
  const taken = str(raw.taken)
  const last = { ...(version === undefined ? {} : { version }), ...(stamp === undefined ? {} : { stamp }), ...(isCommit(taken) ? { taken } : {}) }
  const id = str(raw.id)
  const path = str(raw.path)

  if (raw.kind === 'installed' && id !== undefined) return { kind: 'installed', id, ...(path === undefined ? {} : { path }), ...last }
  if (raw.kind === 'folder' && path !== undefined) return { kind: 'folder', path, ...last }

  return undefined
}

export function sourceText(source: Source): string {
  return `${JSON.stringify({ v: 1, ...source })}\n`
}

/** The rows of `claude plugin list --json`; undefined when the text holds no list. Lines printed before the list are skipped. */
export function parsePlugins(stdout: string): PluginRow[] | undefined {
  const text = clean(stdout)
  const start = /^\[/m.exec(text)?.index
  const list = start === undefined ? undefined : parseJson<unknown>(text.slice(start))

  if (!Array.isArray(list)) return undefined

  return list.flatMap((one: unknown): PluginRow[] => {
    const raw = rec(one)
    const id = str(raw?.id)

    if (raw === undefined || id === undefined) return []

    const read = str(raw.readFromFolder)
    const folder = read ?? str(raw.installPath)

    return [{ id, enabled: raw.enabled === true, read: read !== undefined, ...(folder === undefined ? {} : { folder }) }]
  })
}

/** Whether an id of the plugin list is Crew's: `crew@<marketplace>`. */
export function isCrewId(id: string): boolean {
  return id.startsWith(`${PLUGIN}@`)
}

/** The version in the text of a `.claude-plugin/plugin.json`; undefined when it is not Crew's. */
export function versionOf(manifest: string | undefined): string | undefined {
  const raw = rec(parseJson<unknown>(manifest))
  const version = str(raw?.version)

  return raw?.name === PLUGIN && version !== undefined && /^[0-9A-Za-z.+-]{1,40}$/.test(version) ? version : undefined
}

/** Whether version `a` is lower than `b`: number by number; what follows a `-` or a `+` is not compared. */
export function isLower(a: string, b: string): boolean {
  const parts = (text: string): number[] => (text.split(/[-+]/)[0] ?? '').split('.').map(part => Number(part) || 0)
  const [left, right] = [parts(a), parts(b)]

  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const by = (left[at] ?? 0) - (right[at] ?? 0)

    if (by !== 0) return by < 0
  }

  return false
}

/**
 * Whether a name at the top of a delivered folder is part of Crew. Names that begin with a dot are the tools' own:
 * the program writes marker files into an installed plugin, and a folder somebody works in has its repository there.
 */
export function isDeliveredTop(name: string): boolean {
  return name === '.claude-plugin' || name === '.gitignore' || (!name.startsWith('.') && name !== 'node_modules')
}

/** The same question for a path of a commit, with `/`: the top name, and what is never part of Crew anywhere. */
export function isDelivered(path: string): boolean {
  const parts = path.split('/')

  return isDeliveredTop(parts[0] ?? '') && !path.startsWith('.claude-plugin/types/') && !parts.includes('node_modules')
}

/**
 * The paths after `git add --` that take in a delivered folder: its names (`names`, those at its top), without what is
 * never part of Crew. The last four are files a system or an interpreter leaves behind.
 */
export function deliveredWords(names: string[]): string[] {
  const without = ['.claude-plugin/types/**', '**/node_modules/**', '**/.DS_Store', '**/Thumbs.db', '**/desktop.ini', '**/__pycache__/**']

  return [...names.filter(isDeliveredTop).map(name => `:(top,literal)${name}`), ...without.map(glob => `:(top,exclude,glob)${glob}`)]
}

/** One line of `git ls-tree -r`: its words as `update-index --index-info` takes them back, the object, and the path as git writes it (quoted when it holds a character git escapes). */
export type TreeLine = { line: string; object: string; path: string }

/** The files of a `git ls-tree -r --full-tree`. A repository inside the repository is no file and is left out. */
export function parseTree(stdout: string): TreeLine[] {
  return stdout
    .split(/\r?\n/)
    .flatMap((line): TreeLine[] => {
      const found = /^\d{6} blob ([0-9a-f]{40,64})\t(.+)$/.exec(line)

      return found === null ? [] : [{ line, object: found[1] ?? '', path: found[2] ?? '' }]
    })
}

/** The paths to ask `git check-attr export-ignore` about: the files, and each folder above them, which can be marked itself. A folder ends in `/`. */
export function attrPaths(files: string[]): string[] {
  const all = new Set<string>()

  for (const path of files) {
    // A quoted path is asked about as it is; the folders above it are quoted too.
    const quote = path.startsWith('"') ? '"' : ''
    const parts = (quote === '' ? path : path.slice(1, -1)).split('/')

    for (let count = 1; count < parts.length; count++) all.add(`${quote}${parts.slice(0, count).join('/')}/${quote}`)

    all.add(path)
  }

  return [...all]
}

/** The files among `files` that a `check-attr --stdin export-ignore` of `attrPaths(files)` does not mark, alone or through a folder. */
export function exported(files: string[], stdout: string): string[] {
  const marked = new Set(stdout.split(/\r?\n/).flatMap(line => (line.endsWith(': export-ignore: set') ? [line.slice(0, -': export-ignore: set'.length)] : [])))

  return files.filter(path => !attrPaths([path]).some(one => marked.has(one)))
}

// ---------------------------------------------------------------------------------------------------------------
// A clone
// ---------------------------------------------------------------------------------------------------------------

/** The files git's own message of a merge that stopped names as conflicts (`MERGE_MSG`). */
export function conflictsNamed(mergeMessage: string | undefined): string[] {
  return clean(mergeMessage ?? '')
    .split('\n')
    .flatMap(line => /^#\t(.+)$/.exec(line)?.[1] ?? [])
}

/**
 * How many conflicts a text holds the marks of: an opening line and a closing line for each. A text may hold such
 * lines and mean them (a document about conflicts), so a file is compared with what it was before the two were joined.
 */
export function marksIn(text: string): number {
  const count = (mark: RegExp): number => clean(text).match(mark)?.length ?? 0

  return Math.min(count(/^<{7}(?: |$)/gm), count(/^>{7}(?: |$)/gm))
}

/** What `joinedFiles` reads: `git log --cc --name-only` with this format. */
export const JOINED_FORMAT = '--format=%x1e%H%x1f%P%x1f%B%x1f'

/**
 * The files of a clone's own commits in which a conflict stood, by the output of `JOINED_FORMAT`: those a merge has
 * otherwise than either of the two it joined, and those a message names (`leftText`). `sides`: the versions each is
 * compared with.
 */
export function joinedFiles(stdout: string): { name: string; sides: string[] }[] {
  return stdout.split('\x1e').flatMap(part => {
    const [, parents = '', body = '', files = ''] = part.split('\x1f')
    const sides = parents.split(' ').filter(isCommit)
    const names = [...conflictsNamed(body), ...(sides.length > 1 ? files.split('\n').filter(name => name !== '') : [])]

    return [...new Set(names)].map(name => ({ name, sides }))
  })
}

/** The message of a commit that keeps what was unfinished; `conflicts`: files whose conflicts nobody had solved. */
export function leftText(conflicts: string[]): string {
  return ['left unfinished', ...(conflicts.length === 0 ? [] : ['', '# Conflicts:', ...conflicts.map(name => `#\t${name}`)]), ''].join('\n')
}

/**
 * The name the unfinished work of a wish has below `left/`, without its number: letters a branch may have on every
 * disk. Of a long name the end is kept, where a caller puts what tells one wish from the next.
 */
export function leftLabel(wish: string): string {
  const flat = wish
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(-48)
    .replace(/^-+|-+$/g, '')

  return flat === '' ? 'work' : flat
}

/** The label and the number of a branch `left/<label>-<n>`. */
export function leftParts(name: string): { label: string; n: number } {
  const found = /^(?:refs\/heads\/)?left\/(.+)-(\d+)$/.exec(name)

  return { label: found?.[1] ?? '', n: Number(found?.[2] ?? '0') }
}

/** What the model reads when `live` and its work do not go together. */
export function conflictText(files: string[]): string {
  return `the version that is live now does not go together with your work. Conflicts are marked in: ${files.join(', ')}. Solve them, then call release again.`
}

/**
 * What the model reads when its work holds a change the owner took back: `commit`, what to take out for it, and the
 * change itself, which comes back only as a new commit. A delivered version comes back as a merge: the next one can be
 * merged only by a git that knows it is there.
 */
export function undoneText(commit: string, row: LogRow): string {
  const update = deliveredBy(row)

  return [
    `your work contains a change the boss took back (${row.note}). Take it out in the clone with:`,
    `  git rebase --onto origin/live ${commit}`,
    'Then call release again. Only when the boss asked for that change again, bring it back after the rebase with:',
    `  git ${update === undefined ? `cherry-pick ${row.commit}` : `merge --no-ff ${update}`}`,
  ].join('\n')
}

/**
 * What the model reads when it changed what the way back rests on. `from`: the version whose files are the right ones.
 * `files`: those that differ from it. The command takes a file away that was put beside them, too.
 */
export function fixedText(files: string[], from: string): string {
  return `these files stay as they are, the way back depends on them: ${files.join(', ')}. Put them back in the clone with:\n  git checkout --no-overlay ${from} -- ${FIXED_PATHS.join(' ')}\nThen call release again.`
}
