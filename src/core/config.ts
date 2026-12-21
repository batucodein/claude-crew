// Crew's settings: the defaults, the shape rules of crew.json, roster and work edits, and the argv of a member's run.
// Pure: plain data in, plain data out. An edit returns a new CrewFile and leaves the one it was given alone.

import { basename, isAbs, isUnc, isUnder, join, key, norm, safeName } from './paths'
import { clean, parseJson } from './text'
import { BOSS, MANAGER, OFFICE, ONBOARD } from './types'
import type { CrewFile, Effort, Member, MemberSettings, Policy, Price, Work } from './types'

// ---------------------------------------------------------------------------------------------------------------
// Defaults. Frozen: a crew gets copies (`newCrew`), so no edit of a crew can reach them.
// ---------------------------------------------------------------------------------------------------------------

/** The numbers of PROTOCOL 4 and 6 (decisions D8, D11, D19). */
export const DEFAULT_POLICY: Policy = Object.freeze({
  maxChars: 1500,
  maxReportChars: 4000,
  maxOrderChars: 8000,
  askBudgetPerPair: 6,
  maxOpenAsksPerPair: 2,
  tellBudgetPerPair: 4,
  escalateBudget: 3,
  orderBudget: 4,
  workMessageBudget: 80,
  managerHoldMs: 600_000,
  askPatienceMs: 900_000,
  maxParallel: 4,
  maxBatch: 12,
  maxBatchChars: 24_000,
  maxAttachChars: 12_000,
  triage: true,
  compactAboveTokens: 30_000,
  retryMs: 30_000,
  runTimeoutMs: 2_700_000,
})

/** The lean tool set (D14). A name the OS lacks is ignored by the CLI, so one list serves every OS. */
export const LEAN_TOOLS = 'Bash,PowerShell,Read,Edit,Write,Glob,Grep'

/** What a member with the full tool set still may not use: native messaging and scheduling go through the office. */
export const FULL_DISALLOWED = 'SendMessage,ListAgents,CronCreate,CronDelete,CronList,ScheduleWakeup,RemoteTrigger,PushNotification'

/** A service member starts lean: 9.4k tokens of fresh context instead of 29.5k (measured). */
export const SERVICE_DEFAULTS: MemberSettings = Object.freeze({
  model: 'sonnet',
  effort: 'medium',
  permissionMode: 'auto',
  tools: LEAN_TOOLS,
  userSettings: false,
  mcp: false,
  autocompact: '200k',
  // D18: local commits only, until the boss says otherwise for a member.
  push: false,
  // No spend limit until the boss sets one (`/crew limit`).
  limit: null,
  // Compacted by the team's growth rule alone until the boss names a percentage (`/crew set <name> compactat=`).
  compactAt: null,
})

/** A custom member starts full: it needs the boss's connectors (D15). */
export const CUSTOM_DEFAULTS: MemberSettings = Object.freeze({ ...SERVICE_DEFAULTS, tools: null, userSettings: true, mcp: true })

/** What Windows keeps for itself as a file name, whatever the folder (PROTOCOL 1 Names). The same list as `safeName`'s. */
const DEVICE_NAMES: readonly string[] = Object.freeze([
  'con',
  'prn',
  'aux',
  'nul',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `com${n}`),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `lpt${n}`),
])

/**
 * Names no seat and no product can take: the pseudo-seats, the words a command addresses a group with, the onboarding
 * work id, `constructor`, and the Windows device names.
 *
 * A seat name is a key of plain objects (`HostFile.pending`, `HostFile.seats`, the cards by seat), and every plain
 * object already answers to `constructor`: `pending['constructor']` is a function, not "no mail". It is the one name of
 * that kind the name pattern lets through.
 */
export const RESERVED_NAMES: readonly string[] = Object.freeze([MANAGER, BOSS, OFFICE, 'all', 'crew', 'me', ONBOARD, 'constructor', ...DEVICE_NAMES])

/** The values `--effort` takes, lowest first. */
export const EFFORTS: readonly Effort[] = Object.freeze<Effort[]>(['low', 'medium', 'high', 'xhigh', 'max'])

/** Where a service keeps its own document, relative to its root (D20). */
const SERVICE_DOC = '.crew/SERVICE.md'

// ---------------------------------------------------------------------------------------------------------------
// Reading values of unknown type
// ---------------------------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>

function rec(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined
}

function num(value: unknown, min: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : undefined
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * A value that is safe as one argv element: not empty, no white space, and no leading `-` (it would be read as a flag).
 * This is how "no free text in argv" holds for values that come from a hand-edited file or a typed command.
 */
function word(value: unknown): string | undefined {
  const trimmed = text(value)

  return trimmed !== '' && !/\s/.test(trimmed) && !trimmed.startsWith('-') ? trimmed : undefined
}

function says(value: unknown, ...words: string[]): boolean {
  return typeof value === 'string' && words.includes(value.trim().toLowerCase())
}

// ---------------------------------------------------------------------------------------------------------------
// One setting value. The same readers serve crew.json, `setMember` and `parseSet`, so a value is judged one way.
// ---------------------------------------------------------------------------------------------------------------

/** A usable value, "go back to the kind's default", or one line saying what the setting takes. */
type Read<T> = { value: T } | { reset: true } | { error: string }

const RESET = { reset: true } as const

/** `none` and `null` typed as words mean null: leave the flag out. */
function readModel(value: unknown): Read<string | null> {
  if (value === null || says(value, 'none', 'null')) return { value: null }
  if (says(value, 'default')) return RESET

  const model = word(value)

  return model !== undefined ? { value: model } : { error: 'model is one word, like sonnet or opus.' }
}

function readEffort(value: unknown): Read<Effort | null> {
  if (value === null || says(value, 'none', 'null')) return { value: null }
  if (says(value, 'default')) return RESET

  const effort = EFFORTS.find(known => says(value, known))

  return effort !== undefined ? { value: effort } : { error: `effort is one of ${EFFORTS.join(', ')}.` }
}

/** The modes `--permission-mode` knows (CLI 2.1.321). The CLI tells case apart, a typed command should not have to. */
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan']

function readMode(value: unknown): Read<string> {
  if (says(value, 'default')) return RESET

  const mode = word(value)

  if (mode === undefined) return { error: 'permissionMode is one word, like auto or acceptEdits.' }

  // A mode this list does not know passes as typed: a newer CLI may have more.
  return { value: MODES.find(known => known.toLowerCase() === mode.toLowerCase()) ?? mode }
}

/**
 * `lean` is the lean list, `full` or `all` the engine's own set (null). A list is written back with bare commas, so
 * the argv element has no spaces and reads the same from run to run.
 */
function readTools(value: unknown): Read<string | null> {
  if (value === null || says(value, 'full', 'all')) return { value: null }
  if (says(value, 'default')) return RESET
  if (says(value, 'lean')) return { value: LEAN_TOOLS }

  const names = text(value)
    .split(/[,\s]+/)
    .filter(name => name !== '')

  // `none` is refused: the CLI ignores unknown names without a word, which would leave a member with no tools at all.
  return names.length > 0 && !says(value, 'none', 'null') && names.every(name => /^[A-Za-z][\w-]*$/.test(name))
    ? { value: names.join(',') }
    : { error: 'tools is a comma list of tool names (Bash,Read,Edit), lean, full or default.' }
}

function readSwitch(name: string): (value: unknown) => Read<boolean> {
  return value => {
    if (value === true || says(value, 'on', 'true', 'yes', '1')) return { value: true }
    if (value === false || says(value, 'off', 'false', 'no', '0')) return { value: false }

    return says(value, 'default') ? RESET : { error: `${name} is on or off.` }
  }
}

/** `--autocompact` takes `auto` or a token count such as `200k` (the CLI names 100k to 1M as its range). */
function readAutocompact(value: unknown): Read<string | null> {
  if (value === null || says(value, 'none', 'null')) return { value: null }
  if (says(value, 'default')) return RESET

  const size = typeof value === 'number' && Number.isInteger(value) && value > 0 ? String(value) : word(value)

  return size !== undefined && /^(auto|\d+(\.\d+)?[kKmM]?)$/.test(size)
    ? { value: size }
    : { error: 'autocompact is auto or a token count from 100k to 1M, like 200k.' }
}

/** What `/crew limit` answers to anything that is no amount, and to a name it does not take. */
const LIMIT_USAGE = 'usage: /crew limit <name|manager|all> <usd|none|default>'

/**
 * A spend limit: US dollars a month, above zero. Typed, it is digits with at most two decimals and may carry a `$`
 * (`5`, `$12.50`); `0,5`, `5$` and `1e3` are no amounts, and are not read as the nearest number: a limit read as 0
 * would stop the seat. `none` is no limit, a value of its own.
 */
function readLimit(value: unknown): Read<number | null> {
  if (value === null || says(value, 'none', 'null')) return { value: null }
  if (says(value, 'default')) return RESET

  const amount = typeof value === 'number' ? value : typeof value === 'string' && /^\$?\d+(\.\d{1,2})?$/.test(value.trim()) ? Number(value.trim().replace('$', '')) : Number.NaN

  return Number.isFinite(amount) && amount > 0 ? { value: amount } : { error: 'limit is US dollars a month above 0, like 5 or 12.50, or none.' }
}

/** What a `compactAt` that is no percentage is answered with. */
const COMPACT_AT_ERROR = 'compactAt is a whole percentage from 10 to 95, or default.'

/**
 * `compact at`: a whole percentage from 10 to 95 (`40`, `40%`). Below 10 a conversation would be compacted after
 * every order; near 100 the engine's own autocompact comes first. `none` is the team's growth rule alone, a value of
 * its own.
 */
function readCompactAt(value: unknown): Read<number | null> {
  if (value === null || says(value, 'none', 'null')) return { value: null }
  if (says(value, 'default')) return RESET

  const percent = typeof value === 'number' ? value : typeof value === 'string' && /^\d+%?$/.test(value.trim()) ? Number(value.trim().replace('%', '')) : Number.NaN

  return Number.isInteger(percent) && percent >= 10 && percent <= 95 ? { value: percent } : { error: COMPACT_AT_ERROR }
}

const READERS: { [K in keyof MemberSettings]: (value: unknown) => Read<MemberSettings[K]> } = {
  model: readModel,
  effort: readEffort,
  permissionMode: readMode,
  tools: readTools,
  userSettings: readSwitch('userSettings'),
  mcp: readSwitch('mcp'),
  autocompact: readAutocompact,
  push: readSwitch('push'),
  limit: readLimit,
  compactAt: readCompactAt,
}

const SETTING_KEYS: readonly (keyof MemberSettings)[] = ['model', 'effort', 'permissionMode', 'tools', 'userSettings', 'mcp', 'autocompact', 'push', 'limit', 'compactAt']

/** The settings found in `raw`: those with a usable value, those sent back to the default, and what was wrong with the rest. */
function readSettings(raw: unknown): { set: Partial<MemberSettings>; reset: (keyof MemberSettings)[]; errors: string[] } {
  const source = rec(raw) ?? {}
  const set: Partial<MemberSettings> = {}
  const reset: (keyof MemberSettings)[] = []
  const errors: string[] = []

  const take = <K extends keyof MemberSettings>(name: K): void => {
    const value = source[name]

    if (value === undefined) return

    const read = READERS[name](value)

    if ('value' in read) set[name] = read.value
    else if ('reset' in read) reset.push(name)
    else errors.push(read.error)
  }

  for (const name of SETTING_KEYS) take(name)

  return { set, reset, errors }
}

// ---------------------------------------------------------------------------------------------------------------
// The crew file
// ---------------------------------------------------------------------------------------------------------------

/** A crew with no members: the manager may not read member repos (D13), and every default is a copy. */
export function newCrew(product: string, managerSessionId: string, now: number): CrewFile {
  return {
    v: 1,
    product: product.trim(),
    createdAt: now,
    manager: { sessionId: managerSessionId, readRepos: false },
    defaults: { service: { ...SERVICE_DEFAULTS }, custom: { ...CUSTOM_DEFAULTS } },
    policy: { ...DEFAULT_POLICY },
    serviceDoc: SERVICE_DOC,
    claudePath: null,
    members: [],
    retired: [],
    works: [],
    nextWork: 1,
  }
}

// Caps and sizes below 1 would stop all mail or all runs; budgets and waits may be 0.
function policyOf(raw: unknown): Policy {
  const source = rec(raw) ?? {}
  const at = (name: Exclude<keyof Policy, 'triage'>, min: number): number => num(source[name], min) ?? DEFAULT_POLICY[name]

  return {
    maxChars: at('maxChars', 1),
    maxReportChars: at('maxReportChars', 1),
    maxOrderChars: at('maxOrderChars', 1),
    askBudgetPerPair: at('askBudgetPerPair', 0),
    maxOpenAsksPerPair: at('maxOpenAsksPerPair', 0),
    tellBudgetPerPair: at('tellBudgetPerPair', 0),
    escalateBudget: at('escalateBudget', 0),
    orderBudget: at('orderBudget', 0),
    workMessageBudget: at('workMessageBudget', 0),
    managerHoldMs: at('managerHoldMs', 0),
    askPatienceMs: at('askPatienceMs', 0),
    maxParallel: at('maxParallel', 1),
    maxBatch: at('maxBatch', 1),
    maxBatchChars: at('maxBatchChars', 1),
    maxAttachChars: at('maxAttachChars', 0),
    triage: typeof source.triage === 'boolean' ? source.triage : DEFAULT_POLICY.triage,
    compactAboveTokens: at('compactAboveTokens', 0),
    retryMs: at('retryMs', 0),
    runTimeoutMs: at('runTimeoutMs', 1),
  }
}

/**
 * The boss's own prices (G4), as crew.json may hold them: model id → US dollars for a million tokens. An entry counts
 * only whole: four figures, none below zero. One that lacks a figure is left out, never filled in: a rate read as 0
 * would price a prompt at nothing. Undefined when no entry is left.
 */
function pricesOf(raw: unknown): Record<string, Price> | undefined {
  const entries: [string, Price][] = []

  for (const [name, value] of Object.entries(rec(raw) ?? {})) {
    const entry = rec(value) ?? {}
    const input = num(entry.input, 0)
    const cacheWrite = num(entry.cacheWrite, 0)
    const cacheRead = num(entry.cacheRead, 0)
    const output = num(entry.output, 0)

    if (name.trim() === '' || input === undefined || cacheWrite === undefined || cacheRead === undefined || output === undefined) continue

    entries.push([name.trim(), { input, cacheWrite, cacheRead, output }])
  }

  // `fromEntries` defines every key as the object's own, so a model named like a property of every object stays a key.
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

// The document is read under a member's root, so a path that is absolute or climbs out of the root is not one.
function serviceDocOf(raw: unknown): string {
  const doc = text(raw)
  const first = norm(doc).split(/[\\/]/)[0]

  return doc === '' || isAbs(doc) || /^[A-Za-z]:/.test(doc) || first === '..' || first === '.' ? SERVICE_DOC : doc
}

/**
 * A path below what a member owns, as crew.json may name it and the boss may type it (`/crew bring`): relative, no
 * drive, no climb out. Written with `/`, as git writes it. Undefined for anything else: a hand-made `../../.ssh/id_rsa`
 * is never copied into a member's reach.
 */
export function relPath(raw: unknown): string | undefined {
  const typed = text(raw)

  if (typed === '' || isAbs(typed) || /^[A-Za-z]:/.test(typed)) return undefined

  const path = norm(typed).replace(/\\/g, '/')
  const first = path.split('/')[0]

  return first === '..' || first === '.' ? undefined : path
}

// The branch a member cuts its work from is shown to its model inside a command line (`git switch -c … <base>`): a
// name that holds anything a shell reads as more than a name counts as no branch.
function baseOf(raw: unknown): string {
  const name = word(raw)

  return name !== undefined && !/[;&|<>()$`'"\\!*?[\]{}~^:#]/.test(name) ? name : ''
}

/** A member's own folder in the office: its service document, and its copy of the boss's repo below it. */
export function memberDir(office: string, name: string): string {
  return join(office, 'members', name)
}

// A root that names a custom member's own folder in an office, wherever that office lay when it was written:
// `…/members/<name>`.
function ownDesk(root: string, name: string): boolean {
  return key(root).split('/').slice(-2).join('/') === `members/${name}`
}

// The path a member was hired for, as crew.json names it: nothing, or `.`, is the whole repo. Undefined for a path
// that is named and is none below the repo (it climbs out, is absolute, names a drive).
function ownsOf(raw: unknown): string | undefined {
  const typed = text(raw)

  return typed === '' || norm(typed) === '.' ? '' : relPath(typed)
}

/** Where a member's copy lies: `<office>/members/<name>/repo`. */
export function worktreeOf(office: string, name: string): string {
  return join(memberDir(office, name), 'repo')
}

/**
 * The folder of the boss's that a member answers for: the hired path in his repo for a member that works in a copy,
 * else the member's root (a desk; the repo of a member hired before copies, which then counts whole).
 */
export function claimOf(member: Member): string {
  return member.source === undefined ? member.root : join(member.source, member.owns ?? '')
}

/** A tag: 2 to 4 lower-case letters. An id is a tag and a decimal number, so no tag can be mistaken for another. */
const TAG = /^[a-z]{2,4}$/

/** A work id is a folder name under `work/`: letters, digits, `-` and `_` only, so it can never climb out of the office. */
const WORK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/

// A fired seat: its name and the tag it had. In a hand-edited file one of the two may be unusable; the other still counts.
function retiredFrom(raw: unknown): { name: string; tag: string } | undefined {
  const source = rec(raw) ?? {}
  const name = text(source.name)
  const tag = typeof source.tag === 'string' && TAG.test(source.tag) ? source.tag : ''
  const gone = { name: SEAT_NAME.test(name) ? name : '', tag }

  return gone.name === '' && gone.tag === '' ? undefined : gone
}

// The member without its tag: tags are settled once every member of the file is known.
function memberOf(raw: unknown, crew: CrewFile, office: string | undefined): Member | undefined {
  const source = rec(raw)

  if (source === undefined) return undefined

  const name = text(source.name)
  const sessionId = text(source.sessionId)

  // A name that is no seat name cannot be addressed and is a folder name in the office.
  if (seatNameError(name, crew) !== undefined || sessionId === '') return undefined

  const kind = source.kind === 'custom' ? 'custom' : 'service'
  const repo = text(source.source)
  const owns = ownsOf(source.owns)
  const hired = text(source.tree)
  const stored = text(source.root)
  const placed = office !== undefined && office.trim() !== '' ? office : undefined
  const copied = kind === 'service' && isAbs(repo) && !isUnc(repo)

  // A path that leads out of the repo is no part of it: the entry is unusable. Read as "the whole repo" it would hand
  // the member everything, and a colleague of the same repo would be dropped as overlapping it.
  if (copied && owns === undefined) return undefined

  // A copy: the file names the boss's repo and the path in it. Where the copy lies follows from the office the file
  // was read in, so the file never repeats the office's own path and an office that was moved keeps its team.
  const copy = copied ? { source: norm(repo), owns: owns ?? '', base: baseOf(source.base), bring: [...new Set((Array.isArray(source.bring) ? source.bring : []).flatMap(entry => relPath(entry) ?? []))] } : undefined
  const worktree = copy !== undefined && placed !== undefined ? worktreeOf(placed, name) : undefined
  // A desk in the member's own folder follows the office the same way: the root the file may still name is where the
  // office lay when the member was hired. (A desk below `desks/`, of an office made before members had folders, stays
  // where its root says, whatever its last folders are called.)
  const desk = kind === 'custom' && placed !== undefined && (stored === '' || (ownDesk(stored, name) && !isUnder(join(placed, 'desks'), stored))) ? memberDir(placed, name) : undefined
  const root = worktree !== undefined && copy !== undefined ? join(worktree, copy.owns) : (desk ?? stored)

  // A relative root has no place, and a network path is no root (PROTOCOL 1 Roots).
  if (!isAbs(root) || isUnc(root)) return undefined

  const job = text(source.job)

  return {
    name,
    kind,
    root: norm(root),
    sessionId,
    tag: typeof source.tag === 'string' && TAG.test(source.tag) ? source.tag : '',
    hiredAt: num(source.hiredAt, 0) ?? 0,
    started: source.started === true,
    paused: source.paused === true,
    ...(job !== '' ? { job } : {}),
    settings: readSettings(source.settings).set,
    ...(copy === undefined ? {} : copy),
    ...(worktree === undefined ? {} : { worktree }),
    ...(copy !== undefined && isAbs(hired) && !isUnc(hired) && key(hired) !== key(copy.source) ? { tree: norm(hired) } : {}),
  }
}

function workFrom(raw: unknown): Work | undefined {
  const source = rec(raw)
  const id = text(source?.id)

  if (source === undefined || !WORK_ID.test(id) || id.toLowerCase() === ONBOARD || isDeviceName(id.toLowerCase())) return undefined

  return {
    id,
    title: text(source.title),
    openedAt: num(source.openedAt, 0) ?? 0,
    closedAt: num(source.closedAt, 0) ?? null,
    extraBudget: num(source.extraBudget, 0) ?? 0,
  }
}

/** The number in `W-<n>`, 0 for any other id. */
function workNumber(id: string): number {
  const match = /^W-(\d+)$/.exec(id)

  return match ? Number(match[1]) : 0
}

// PROTOCOL 1 Roots, the part a hand edit of crew.json can break: what a member answers for (`claimOf`) does not equal,
// contain or lie inside what an earlier member answers for; with the office known, a service's repo does not touch it
// and a custom member's desk is `<office>/members/<name>` or lies strictly below `<office>/desks` (an office made
// before members had folders). (That a root exists and is its real path is checked when the member is hired.)
function rootBroken(member: Member, earlier: Member[], office: string | undefined): boolean {
  const touches = (a: string, b: string): boolean => isUnder(a, b) || isUnder(b, a)

  if (earlier.some(other => touches(claimOf(other), claimOf(member)))) return true
  if (office === undefined || office.trim() === '') return false
  if (member.kind !== 'custom') return touches(office, member.source ?? member.root)

  const desks = join(office, 'desks')

  return (!isUnder(desks, member.root) || isUnder(member.root, desks)) && key(member.root) !== key(memberDir(office, member.name))
}

/**
 * Any JSON → a complete CrewFile (every missing or wrongly typed field takes its default; a member without name, root
 * or sessionId is dropped); undefined when it is not an object with `v: 1` and a product.
 *
 * Also dropped: a member whose name is no seat name or is taken by an earlier member, a member whose root breaks a rule
 * a hand edit could break (PROTOCOL 1 Roots: not absolute, a network path, equal to / inside / containing an earlier
 * member's root, and — when `office` is given — a service root that touches the office or a custom root that is not
 * below `<office>/desks`), and a work item whose id is unusable or repeated. A tag that is missing, malformed or held
 * by an earlier member is made again (never a retired one); `nextWork` is raised above every `W-<n>` in the file.
 *
 * A service with a `source` works in a copy of that repo: its `worktree` and `root` are not read from the file, they
 * are `<office>/members/<name>/repo` (joined with `owns`) of the office given here. Such a member is judged by what
 * it answers for: its `source` may not touch the office, and its path in the repo may not hold, or lie inside, what
 * an earlier member answers for; an `owns` that names a path outside the repo makes the entry unusable. A custom
 * member's desk may also be `<office>/members/<name>`, and then it too is of the office given here: a root the file
 * names for it (`…/members/<name>` of wherever the office lay) is not read, and none is needed.
 *
 * A member stays even when `retired` lists its name: it is the one with a conversation, so the retired entry goes.
 */
export function normalizeCrew(raw: unknown, office?: string): CrewFile | undefined {
  const source = rec(raw)
  const written = text(source?.product)

  if (source === undefined || source.v !== 1 || written === '') return undefined

  // A product name is part of every run's argv (`-n <product>-<seat>`) and of a store key: a hand-edited one that is
  // no valid name is read as its nearest safe form instead of turning the file into "not a crew".
  const product = productNameError(written) === undefined ? written : safeName(written)

  const manager = rec(source.manager) ?? {}
  const defaults = rec(source.defaults) ?? {}
  const managerLimit = readLimit(manager.limit)
  const managerAt = readCompactAt(manager.compactAt)
  const base: CrewFile = {
    v: 1,
    product,
    createdAt: num(source.createdAt, 0) ?? 0,
    manager: { sessionId: text(manager.sessionId), readRepos: manager.readRepos === true, ...('value' in managerLimit && managerLimit.value !== null ? { limit: managerLimit.value } : {}), ...('value' in managerAt && managerAt.value !== null ? { compactAt: managerAt.value } : {}) },
    defaults: {
      service: { ...SERVICE_DEFAULTS, ...readSettings(defaults.service).set },
      custom: { ...CUSTOM_DEFAULTS, ...readSettings(defaults.custom).set },
    },
    policy: policyOf(source.policy),
    serviceDoc: serviceDocOf(source.serviceDoc),
    claudePath: text(source.claudePath) !== '' ? text(source.claudePath) : null,
    members: [],
    retired: [],
    works: [],
    nextWork: 1,
  }

  let members: Member[] = []

  for (const entry of Array.isArray(source.members) ? source.members : []) {
    const member = memberOf(entry, { ...base, members }, office)

    if (member === undefined || rootBroken(member, members, office)) continue

    members.push(members.some(earlier => earlier.tag === member.tag) ? { ...member, tag: '' } : member)
  }

  const retired: { name: string; tag: string }[] = []

  for (const entry of Array.isArray(source.retired) ? source.retired : []) {
    const read = retiredFrom(entry)

    if (read === undefined) continue

    const gone = members.some(member => member.name === read.name) ? { name: '', tag: read.tag } : read

    // Nothing left to keep away from: no name, and the tag is none or is the tag of a member who keeps it.
    if (gone.name === '' && (gone.tag === '' || members.some(member => member.tag === gone.tag))) continue
    if (!retired.some(earlier => earlier.name === gone.name && earlier.tag === gone.tag)) retired.push(gone)
  }

  for (const member of members) {
    if (member.tag !== '') continue

    const tag = tagFor(member.name, { ...base, members, retired })

    members = members.map(other => (other === member ? { ...member, tag } : other))
  }

  const works: Work[] = []

  for (const entry of Array.isArray(source.works) ? source.works : []) {
    const work = workFrom(entry)

    // Folder names on Windows do not tell case apart, so `w-3` and `W-3` are one work item.
    if (work !== undefined && !works.some(earlier => earlier.id.toLowerCase() === work.id.toLowerCase())) works.push(work)
  }

  const highest = works.reduce((max, work) => Math.max(max, workNumber(work.id)), 0)
  const nextWork = Math.max(Math.floor(num(source.nextWork, 1) ?? 1), highest + 1)
  const dayExtra = Math.floor(num(source.dayExtra, 1) ?? 0)
  const prices = pricesOf(source.prices)
  const crew: CrewFile = { ...base, members, retired, works, nextWork, ...(dayExtra > 0 ? { dayExtra } : {}), ...(prices === undefined ? {} : { prices }) }
  // `terminal`: how the boss's machine starts a terminal for a member's window, when the platform's own way is not his.
  const terminal = Array.isArray(source.terminal) ? source.terminal.filter((word): word is string => typeof word === 'string' && word.trim() !== '') : []

  return terminal.length > 0 ? { ...crew, terminal } : crew
}

// ---------------------------------------------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------------------------------------------

/** The settings a member's next run starts with: its own overrides over the defaults of its kind. */
export function effective(crew: CrewFile, member: Member): MemberSettings {
  const base = crew.defaults[member.kind]
  const own = member.settings

  // `null` is a value of its own ("leave the flag out"); only a missing override falls through to the default.
  return {
    model: own.model !== undefined ? own.model : base.model,
    effort: own.effort !== undefined ? own.effort : base.effort,
    permissionMode: own.permissionMode ?? base.permissionMode,
    tools: own.tools !== undefined ? own.tools : base.tools,
    userSettings: own.userSettings ?? base.userSettings,
    mcp: own.mcp ?? base.mcp,
    autocompact: own.autocompact !== undefined ? own.autocompact : base.autocompact,
    push: own.push ?? base.push,
    limit: own.limit !== undefined ? own.limit : base.limit,
    compactAt: own.compactAt !== undefined ? own.compactAt : base.compactAt,
  }
}

/**
 * What a seat may spend in one calendar month, in US dollars; null when it has no limit (and for a name that is no
 * seat). A member's is a setting like the others: its own value, else the default of its kind. The manager's is its
 * own field.
 */
export function limitOf(crew: CrewFile, seat: string): number | null {
  if (seat === MANAGER) return crew.manager.limit ?? null

  const member = findMember(crew, seat)

  return member === undefined ? null : effective(crew, member).limit
}

/** The member with exactly this name. */
export function findMember(crew: CrewFile, name: string): Member | undefined {
  return crew.members.find(member => member.name === name)
}

/** `manager` or a member. */
export function isSeat(crew: CrewFile, name: string): boolean {
  return name === MANAGER || findMember(crew, name) !== undefined
}

/** PROTOCOL 1 Names: the pattern of a seat name and of a product name. */
const SEAT_NAME = /^[a-z][a-z0-9-]{1,23}$/

/** Whether `name` has the shape of a seat name (PROTOCOL 1 Names). It says nothing of who is on a team: `manager` and `all` have it too. */
export function seatShaped(name: string): boolean {
  return SEAT_NAME.test(name)
}

// Any name every plain object already answers to is refused with the listed ones (see RESERVED_NAMES).
function isReserved(name: string): boolean {
  return RESERVED_NAMES.includes(name) || name in Object.prototype
}

function isDeviceName(name: string): boolean {
  return DEVICE_NAMES.includes(name)
}

// The part of PROTOCOL 1 Names that a seat and a product share. A name of either kind is a folder name (a desk, a card
// file, `<home>/crew/<product>`), and Windows cannot make a folder called `con`, `nul`, `com1` …
function nameError(name: string, what: 'seat' | 'product'): string | undefined {
  if (!SEAT_NAME.test(name)) return `A ${what} name is 2 to 24 chars: a-z, 0-9 and "-", starting with a letter.`
  if (isDeviceName(name)) return `"${name}" is a device name on Windows.`
  if (isReserved(name)) return `"${name}" is reserved.`

  return undefined
}

/**
 * undefined when `name` can be a new seat (PROTOCOL 1 Names): matches ^[a-z][a-z0-9-]{1,23}$, not reserved, not a
 * Windows device name, not taken, and not the name of a member who was fired (old mail and files carry that name, so
 * it is never given out again). Else one line saying why.
 */
export function seatNameError(name: string, crew: CrewFile): string | undefined {
  const shape = nameError(name, 'seat')

  if (shape !== undefined) return shape
  if (findMember(crew, name) !== undefined) return `"${name}" is already on the crew.`
  if (crew.retired.some(gone => gone.name === name)) return `"${name}" was on the crew before; a name is not used twice.`

  return undefined
}

/** undefined when `name` can be a product name: the same pattern and reserved words as a seat name. Else one line saying why. */
export function productNameError(name: string): string | undefined {
  return nameError(name, 'product')
}

function cut(name: string, max: number): string {
  return name.slice(0, max).replace(/-+$/, '')
}

/**
 * A free seat name from a folder name: safeName(basename), `-2`, `-3`… when taken or retired, `svc-…` when reserved or
 * shorter than 2 (or starting with a digit, which a seat name cannot).
 */
export function nameFromPath(root: string, crew: CrewFile): string {
  const folder = safeName(basename(root))
  const base = SEAT_NAME.test(folder) && !isReserved(folder) ? folder : cut(`svc-${folder}`, 24)

  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`
    const name = cut(base, 24 - suffix.length) + suffix

    if (seatNameError(name, crew) === undefined) return name
  }
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'

/**
 * 2–4 letters from the name (first letters of its dash-separated parts, then leading letters), unique among members
 * and among the tags of fired members (ids already written carry those), never `m`, `b`, `o`.
 *
 * `m`, `b` and `o` are the whole tags of the manager, the boss and the office. A member's tag has two letters or more,
 * so it is never one of them, and it may start with any letter: a message id is the tag followed by a decimal number
 * (PROTOCOL 2), so `or12` reads one way only. When the natural tags are taken, the first letter with a later one
 * (`py` for `payers`), then the first free tag in alphabet order.
 */
export function tagFor(name: string, crew: CrewFile): string {
  const taken = [...crew.members.filter(member => member.name !== name).map(member => member.tag), ...crew.retired.map(gone => gone.tag)]
  const free = (tag: string): boolean => TAG.test(tag) && !taken.includes(tag)

  const parts = name
    .toLowerCase()
    .split('-')
    .map(part => part.replace(/[^a-z]/g, ''))
    .filter(part => part !== '')
  const initials = parts.map(part => part.charAt(0)).join('')
  const letters = parts.join('')

  const leading = [letters.slice(0, 2), letters.slice(0, 3), letters.slice(0, 4)]
  const pairs = [...letters.slice(2)].map(letter => letters.charAt(0) + letter)
  const natural = [initials.slice(0, 4), initials.slice(0, 3), initials.slice(0, 2), ...leading, ...pairs].find(free)

  if (natural !== undefined) return natural

  // Nothing from the name is free: the first free tag in alphabet order.
  for (let length = 2; length <= 4; length++) {
    for (let i = 0; i < 26 ** length; i++) {
      let tag = ''

      for (let rest = i, place = 0; place < length; place++, rest = Math.floor(rest / 26)) tag = LETTERS.charAt(rest % 26) + tag

      if (free(tag)) return tag
    }
  }

  // Only a crew of nearly half a million members gets here; a tag that repeats is all that is left.
  return 'zzzz'
}

/** `m` for manager, `b` for boss, `o` for office, else the member's tag (`x` for an unknown seat). */
export function tagOf(crew: CrewFile, seat: string): string {
  if (seat === MANAGER) return 'm'
  if (seat === BOSS) return 'b'
  if (seat === OFFICE) return 'o'

  return findMember(crew, seat)?.tag ?? 'x'
}

// ---------------------------------------------------------------------------------------------------------------
// Roster edits
// ---------------------------------------------------------------------------------------------------------------

/**
 * Adds a member (name derived from the root when not given). PROTOCOL 1 Roots. Refuses: a bad, taken or retired name,
 * a root that is not absolute, a network (UNC) root, a root equal to, above or below another member's root, the office
 * or a folder of `protect` (the plugin folder, `<home>/.claude`), and a root that is the home folder or holds it
 * (`home`): a repo lies inside the home folder, it is never the whole of it.
 *
 * A service hired into a copy (`source` given: the boss's repo, with `owns` the hired path in it and `base` its
 * branch): `root` is the folder the boss typed, and it and `source` both pass the rules above. Its place in the crew is
 * what it answers for, so it is refused when that path holds, or lies inside, what another member answers for. The
 * member's own root is then its copy, `<office>/members/<name>/repo` joined with `owns`. `tree`, the working tree the
 * folder was typed in, is kept when it is not `source` itself (one of his own linked worktrees).
 *
 * A custom member is the one case that lives inside the office: its desk is `<office>/members/<name>` (or a folder
 * below `<office>/desks`, where desks lay before members had folders). Also refused: an empty session id and one that
 * already has a seat (two seats on one conversation overwrite each other). The caller has resolved `root` to its real
 * path and checked that it exists.
 */
export function addMember(
  crew: CrewFile,
  input: { name?: string; kind: 'service' | 'custom'; root: string; office: string; protect: string[]; home?: string; job?: string; sessionId: string; now: number; source?: string; owns?: string; base?: string; tree?: string },
): { crew: CrewFile; member: Member } | { error: string } {
  const given = input.name?.trim()
  const nameError = given !== undefined ? seatNameError(given, crew) : undefined

  if (nameError !== undefined) return { error: nameError }

  if (!isAbs(input.root.trim())) return { error: `"${input.root}" is not an absolute path.` }
  if (isUnc(input.root.trim())) return { error: 'A network path cannot be a root; use a folder on a local drive.' }

  const root = norm(input.root.trim())
  const desks = join(input.office, 'desks')
  const repo = input.kind === 'service' ? input.source?.trim() : undefined

  if (repo !== undefined && !isAbs(repo)) return { error: `"${repo}" is not an absolute path.` }
  if (repo !== undefined && isUnc(repo)) return { error: 'A network path cannot be a root; use a folder on a local drive.' }

  const copy = repo === undefined ? undefined : { source: norm(repo), owns: relPath(input.owns) ?? '', base: baseOf(input.base), bring: [] }
  // The folders the rules below are asked of: the one the boss typed and, for a copy, the repo it lies in.
  const places = copy === undefined || key(copy.source) === key(root) ? [root] : [root, copy.source]

  if (input.kind === 'custom') {
    const own = given === undefined ? undefined : memberDir(input.office, given)

    if ((!isUnder(desks, root) || isUnder(root, desks)) && (own === undefined || key(root) !== key(own))) return { error: `A custom member's desk has to be a folder in ${desks}.` }
  } else {
    const inside = places.find(place => isUnder(input.office, place) || isUnder(place, input.office))

    if (inside !== undefined) return { error: `${inside} overlaps the office (${norm(input.office)}).` }
  }

  for (const place of places) {
    const kept = input.protect.map(folder => folder.trim()).filter(isAbs).find(folder => isUnder(place, folder) || isUnder(folder, place))

    if (kept !== undefined) return { error: `${place} overlaps ${norm(kept)}, which no member can own.` }
  }

  const home = input.home?.trim() ?? ''
  const holds = places.find(place => isAbs(home) && isUnder(place, home))

  if (holds !== undefined) return { error: `${holds} holds your home folder; a member owns one repo.` }

  if (copy === undefined) {
    const neighbour = crew.members.find(member => isUnder(member.root, root) || isUnder(root, member.root))

    if (neighbour !== undefined) return { error: `${root} overlaps the root of ${neighbour.name} (${neighbour.root}).` }
  } else {
    // One repo, two paths: neither holds the other. Judged in the repo's own folder, and in the one that was typed
    // (the two differ when he hired from a linked worktree of his own).
    const mine = [join(copy.source, copy.owns), root]
    const neighbour = crew.members.find(member => mine.some(path => isUnder(claimOf(member), path) || isUnder(path, claimOf(member))))

    if (neighbour !== undefined) return { error: `${root} overlaps what ${neighbour.name} owns (${claimOf(neighbour)}).` }
  }

  const sessionId = input.sessionId.trim()
  const holder = sessionId === crew.manager.sessionId ? MANAGER : crew.members.find(member => member.sessionId === sessionId)?.name

  if (sessionId === '') return { error: 'A member needs a session id.' }
  if (holder !== undefined) return { error: `That session already has a seat (${holder}).` }

  const name = given ?? nameFromPath(root, crew)
  const job = input.job?.trim() ?? ''
  const worktree = copy === undefined ? undefined : worktreeOf(input.office, name)
  const tree = input.tree?.trim() ?? ''
  const member: Member = {
    name,
    kind: input.kind,
    root: worktree === undefined || copy === undefined ? root : join(worktree, copy.owns),
    sessionId,
    tag: tagFor(name, crew),
    hiredAt: input.now,
    started: false,
    paused: false,
    ...(job !== '' ? { job } : {}),
    settings: {},
    ...(worktree === undefined || copy === undefined ? {} : { ...copy, worktree, ...(isAbs(tree) && !isUnc(tree) && key(tree) !== key(copy.source) ? { tree: norm(tree) } : {}) }),
  }

  return { crew: { ...crew, members: [...crew.members, member] }, member }
}

/**
 * The crew as crew.json holds it in the office `office`. A member that works in a copy is written without `root` and
 * `worktree`, and a custom member whose desk is its own folder in the office without `root`: they follow from the
 * office the file lies in, and are worked out again whenever it is read (`normalizeCrew`).
 */
export function storedCrew(crew: CrewFile, office: string): Record<string, unknown> {
  return {
    ...crew,
    members: crew.members.map(member => {
      if (member.source === undefined && !(member.kind === 'custom' && key(member.root) === key(memberDir(office, member.name)))) return member

      const { root: _root, worktree: _worktree, ...kept } = member

      return kept
    }),
  }
}

/**
 * Notes a file the boss had copied into a member's copy (`/crew bring`), so that it is copied again when the copy is
 * made anew. Once per file. Refuses an unknown member, one that has no copy, and a name that is no path below what the
 * member owns.
 */
export function addBring(crew: CrewFile, name: string, file: string): CrewFile | { error: string } {
  const member = findMember(crew, name)
  const path = relPath(file)

  if (member === undefined) return { error: `No member named ${name}.` }
  if (member.source === undefined) return { error: `${name} has no copy.` }
  if (path === undefined) return { error: `"${file}" is no path below what ${name} owns.` }

  const next: Member = { ...member, bring: [...new Set([...(member.bring ?? []), path])] }

  return { ...crew, members: crew.members.map(other => (other === member ? next : other)) }
}

/**
 * The crew without that member; its name and tag go to `retired`, so neither is given out again (PROTOCOL 1 Names).
 * Its files in the office and its conversation are not this function's business.
 */
export function removeMember(crew: CrewFile, name: string): CrewFile | { error: string } {
  const member = findMember(crew, name)

  if (member === undefined) return { error: `No member named ${name}.` }

  return { ...crew, members: crew.members.filter(other => other !== member), retired: [...crew.retired, { name: member.name, tag: member.tag }] }
}

/**
 * What `setMember` takes. Wider than `Partial<MemberSettings>`: every setting also takes `'default'`, which a typed
 * effort or switch could not say otherwise.
 */
export type MemberPatch = { [K in keyof MemberSettings]?: MemberSettings[K] | 'default' } & { paused?: boolean }

/**
 * Sets overrides; a value of `'default'` removes the override (any setting, also the two switches). Refuses an effort
 * outside EFFORTS and an unknown member, and any value that could not be one argv word.
 */
export function setMember(crew: CrewFile, name: string, patch: MemberPatch): CrewFile | { error: string } {
  const member = findMember(crew, name)

  if (member === undefined) return { error: `No member named ${name}.` }

  const { set, reset, errors } = readSettings(patch)
  const paused = patch.paused === undefined ? { value: member.paused } : readSwitch('paused')(patch.paused)

  if (errors[0] !== undefined) return { error: errors[0] }
  if (!('value' in paused)) return { error: 'paused is on or off.' }

  const settings: Partial<MemberSettings> = { ...member.settings, ...set }

  for (const key of reset) delete settings[key]

  const next: Member = { ...member, settings, paused: paused.value }

  return { ...crew, members: crew.members.map(other => (other === member ? next : other)) }
}

/**
 * A member's base is another branch from here on (`/crew set <name> base=<branch>`): new work is cut from it. Only a
 * member that works in a copy has a base. The name is taken as the caller checked it; whether it is a branch of the
 * repository is the caller's to ask git.
 */
export function setBase(crew: CrewFile, name: string, base: string): CrewFile | { error: string } {
  const member = findMember(crew, name)

  if (member === undefined) return { error: `No member named ${name}.` }
  if (member.source === undefined || member.worktree === undefined) return { error: `${name} has no copy` }
  if (baseOf(base) !== base || base === '') return { error: `"${base}" cannot be a base` }

  return { ...crew, members: crew.members.map(other => (other === member ? { ...member, base } : other)) }
}

/**
 * `/crew limit <name|manager> <usd|none|default>` and `/crew limit all <usd|none>`. A member: its own value, or with
 * `default` none of its own. The manager: its limit (`default` is none: it has no default but that). `all`: the
 * default of both kinds of member, not the manager's; `kept` names the members whose own value stands before it.
 */
export function setLimit(crew: CrewFile, who: string, word: string): { crew: CrewFile; kept: string[] } | { error: string } {
  const read = readLimit(word)

  if ('error' in read) return { error: LIMIT_USAGE }

  if (who === MANAGER) {
    const { limit: _was, ...manager } = crew.manager

    return { crew: { ...crew, manager: 'value' in read && read.value !== null ? { ...manager, limit: read.value } : manager }, kept: [] }
  }

  if (who === 'all') {
    if (!('value' in read)) return { error: LIMIT_USAGE }

    const defaults = { service: { ...crew.defaults.service, limit: read.value }, custom: { ...crew.defaults.custom, limit: read.value } }

    return { crew: { ...crew, defaults }, kept: crew.members.filter(member => member.settings.limit !== undefined).map(member => member.name) }
  }

  const changed = setMember(crew, who, { limit: 'value' in read ? read.value : 'default' })

  return 'error' in changed ? changed : { crew: changed, kept: [] }
}

/**
 * `/crew set <name|manager> compactat=<n|default>`. A member: its own value, or with `default` none of its own. The
 * manager: `crew.manager.compactAt`, where `default` and `none` both mean that the engine's own autocompact decides.
 */
export function setCompactAt(crew: CrewFile, who: string, word: string): CrewFile | { error: string } {
  const read = readCompactAt(word)

  if ('error' in read) return read
  if (who !== MANAGER) return setMember(crew, who, { compactAt: 'value' in read ? read.value : 'default' })

  const { compactAt: _was, ...manager } = crew.manager

  return { ...crew, manager: 'value' in read && read.value !== null ? { ...manager, compactAt: read.value } : manager }
}

/** What the boss may call a setting. Looked up lower-cased and without leading dashes, so `--model` works too. */
const SET_KEYS = new Map<string, keyof MemberSettings | 'paused'>([
  ['model', 'model'],
  ['effort', 'effort'],
  ['tools', 'tools'],
  ['autocompact', 'autocompact'],
  ['compact', 'autocompact'],
  ['permissionmode', 'permissionMode'],
  ['permission-mode', 'permissionMode'],
  ['permission', 'permissionMode'],
  ['mode', 'permissionMode'],
  ['usersettings', 'userSettings'],
  ['user-settings', 'userSettings'],
  ['user', 'userSettings'],
  ['mcp', 'mcp'],
  ['push', 'push'],
  ['limit', 'limit'],
  // `compact` and `autocompact` are the engine's own flag: the office's percentage has a word of its own.
  ['compactat', 'compactAt'],
  ['compact-at', 'compactAt'],
  ['paused', 'paused'],
  ['pause', 'paused'],
])

/**
 * `model=opus effort=high`, `model opus effort high`, `mode=acceptEdits`, `tools=default`, `mcp=on`, `push=off`,
 * `user=on` (userSettings), `autocompact=150k`, `paused=true` … → a patch.
 * A value of `none` (model, effort, autocompact) is null: leave that flag out. `tools=lean` is the lean list,
 * `tools=full` the engine's own set. A setting named twice keeps its last value.
 */
export function parseSet(words: string[]): { patch: MemberPatch } | { error: string } {
  const raw: Raw = {}

  for (let i = 0; i < words.length; i++) {
    const item = words[i] ?? ''
    const eq = item.indexOf('=')
    const typed = eq < 0 ? item : item.slice(0, eq)
    const value = eq < 0 ? words[++i] : item.slice(eq + 1)
    const key = SET_KEYS.get(typed.replace(/^-+/, '').toLowerCase())

    if (key === undefined) return { error: `Unknown setting "${typed}". Settings: ${SETTING_KEYS.join(', ')}, paused.` }
    if (value === undefined || value.trim() === '') return { error: `${key} needs a value.` }

    raw[key] = value
  }

  if (Object.keys(raw).length === 0) return { error: 'Nothing to set. Example: model=opus effort=high' }

  const { set, reset, errors } = readSettings(raw)
  const paused = raw.paused === undefined ? undefined : readSwitch('paused')(raw.paused)

  if (errors[0] !== undefined) return { error: errors[0] }
  if (paused !== undefined && !('value' in paused)) return { error: 'paused is on or off.' }

  const patch: MemberPatch = { ...set }

  for (const key of reset) patch[key] = 'default'

  return { patch: paused === undefined ? patch : { ...patch, paused: paused.value } }
}

// ---------------------------------------------------------------------------------------------------------------
// Work items
// ---------------------------------------------------------------------------------------------------------------

/** Opens work item `W-<nextWork>` (the next number that is free, should the file already hold that id). */
export function openWork(crew: CrewFile, title: string, now: number): { crew: CrewFile; work: Work } {
  let n = Math.max(1, Math.floor(crew.nextWork))

  while (workOf(crew, `W-${n}`) !== undefined) n++

  const work: Work = { id: `W-${n}`, title: title.replace(/\s+/g, ' ').trim(), openedAt: now, closedAt: null, extraBudget: 0 }

  return { crew: { ...crew, works: [...crew.works, work], nextWork: n + 1 }, work }
}

/** Marks a work item closed. Refuses an unknown id and one that is closed already. */
export function closeWork(crew: CrewFile, id: string, now: number): CrewFile | { error: string } {
  const work = workOf(crew, id)

  if (work === undefined) return { error: `No work item ${id}.` }
  if (work.closedAt !== null) return { error: `${id} is already closed.` }

  return { ...crew, works: crew.works.map(other => (other === work ? { ...work, closedAt: now } : other)) }
}

/** The work item with exactly this id, open or closed. `onboard` is not one. */
export function workOf(crew: CrewFile, id: string): Work | undefined {
  return crew.works.find(work => work.id === id)
}

/** An open work item, or `onboard`: what the `work` of an envelope may name (PROTOCOL 3 Work items). */
export function isOpenWork(crew: CrewFile, id: string): boolean {
  return id === ONBOARD || workOf(crew, id)?.closedAt === null
}

/** The scope of mail that names no work: `day:<UTC-day>` (PROTOCOL 3 Scope). */
function isDayScope(scope: string): boolean {
  return scope.startsWith('day:')
}

function dayExtraOf(crew: CrewFile): number {
  return num(crew.dayExtra, 0) ?? 0
}

/**
 * Message budget of a scope (PROTOCOL 4 Totals): policy.workMessageBudget plus the work's extraBudget; for a `day:`
 * scope plus `dayExtra`, which is 0 until the boss raises it and then holds for every day.
 */
export function budgetOf(crew: CrewFile, scope: string): number {
  return crew.policy.workMessageBudget + (isDayScope(scope) ? dayExtraOf(crew) : (workOf(crew, scope)?.extraBudget ?? 0))
}

/**
 * Adds to a work's extraBudget (`/crew budget <work> +<n>`); a `day:` scope adds to `dayExtra`. Refuses an unknown or
 * closed work item and an amount that is not a whole number above 0.
 */
export function raiseBudget(crew: CrewFile, work: string, extra: number): CrewFile | { error: string } {
  if (!Number.isInteger(extra) || extra <= 0) return { error: 'The extra budget is a whole number above 0.' }

  if (isDayScope(work)) {
    const raised: CrewFile = { ...crew, dayExtra: dayExtraOf(crew) + extra }

    return raised
  }

  const item = workOf(crew, work)

  if (item === undefined) return { error: `No work item ${work}.` }
  if (item.closedAt !== null) return { error: `${work} is closed.` }

  return { ...crew, works: crew.works.map(other => (other === item ? { ...item, extraBudget: item.extraBudget + extra } : other)) }
}

// ---------------------------------------------------------------------------------------------------------------
// Launch (PROTOCOL 8)
// ---------------------------------------------------------------------------------------------------------------

/**
 * PROTOCOL 8. `claude` is the resolved executable as argv prefix (usually one element). No free text in argv.
 *
 * The order is fixed and every flag comes from the settings alone, so two runs with the same settings start with the
 * same flags: the system prompt and tool list they produce are the prefix the prompt cache is keyed on. `--tools` and
 * `--disallowedTools` take any number of values, so each is followed by another flag or by nothing; the prompt itself
 * goes in on stdin.
 */
export function launchArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; fresh: boolean }): { argv: string[]; env: Record<string, string> } {
  const { crew, member } = input
  const settings = effective(crew, member)
  // A settings object built by hand may carry an empty string; an empty argv element is never sent.
  const flag = (name: string, value: string | null): string[] => (value === null || value.trim() === '' ? [] : [name, value])

  const argv = [
    ...input.claude,
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    // The first run names the conversation; `--session-id` on one that exists is refused ("already in use").
    input.fresh ? '--session-id' : '--resume',
    member.sessionId,
    '-n',
    `${crew.product}-${member.name}`,
    ...flag('--model', settings.model),
    ...flag('--effort', settings.effort),
    // A member in a copy starts inside it, and its service document lies one folder up. Nobody answers its prompts,
    // so the engine is told that folder is the member's too. Any number of values: the next flag ends them.
    ...(member.worktree === undefined ? [] : ['--add-dir', memberDir(input.office, member.name)]),
    '--permission-mode',
    settings.permissionMode.trim() === '' ? SERVICE_DEFAULTS.permissionMode : settings.permissionMode,
    // Nobody sees a member's prompt: anything that would ask is denied at once (D17).
    '--permission-prompts',
    'none',
    '--plugin-dir',
    input.pluginRoot,
    // No browser integration. A `-p` run has none anyway; a window (the same list, `windowArgv`) would have it where
    // the boss has it switched on, and its tools change the head of the prompt: measured, every open of a window then
    // wrote the member's whole conversation to the cache again and left about 12,000 tokens of browser tools in it
    // (design F11).
    '--no-chrome',
    ...(settings.tools !== null && settings.tools.trim() !== '' ? ['--tools', settings.tools] : ['--disallowedTools', FULL_DISALLOWED]),
    ...(settings.userSettings ? [] : ['--setting-sources', 'project,local']),
    ...(settings.mcp ? [] : ['--strict-mcp-config']),
    ...flag('--autocompact', settings.autocompact),
  ]

  return {
    argv,
    env: {
      CREW_SEAT: member.name,
      CREW_OFFICE: input.office,
      // The mark of this seat's runs: every process a run starts inherits it, so what a run leaves running can be
      // found and ended (src/io/procs.ts). Unlike the two above, the session does not take it out of its environment.
      CREW_RUN: member.sessionId,
      // How long a finished `-p` run waits for background work the model started (it can be minutes otherwise).
      CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000',
      ...gitEnv(settings.push, input.office),
    },
  }
}

/**
 * The settings that decide the start of every request of a seat (G1): the model, the effort, the tool list, whether
 * MCP servers and whether the user's settings are loaded. Two runs with the same key send the same system prompt and
 * tools to the same model, so the second reads what the first cached; after a change of one of them nothing of the
 * old cache is read, whatever the clock says. Written as the flags are (`launchArgv`): a value that is left out of
 * the argv is the same as none.
 *
 * not run: that these five are all that the cached start depends on (an update of Claude Code between two runs
 * changes it too, and the key does not see that).
 */
export function launchKey(settings: MemberSettings): string {
  const said = (value: string | null): string => (value === null ? '' : value.trim())

  return [said(settings.model), said(settings.effort), said(settings.tools), settings.mcp ? 'mcp' : '', settings.userSettings ? 'user' : ''].join('|')
}

/** A URL rewrite for pushes only: `url.<base>.pushInsteadOf = <prefix>` sends a push to `<prefix>…` to `<base>…`. */
/** The flags of a run that only a headless start takes; the number is how many values follow the flag. */
const HEADLESS: Readonly<Record<string, number>> = { '-p': 0, '--input-format': 1, '--output-format': 1, '--verbose': 0, '--permission-prompts': 1 }
/** The two ways a start names its conversation. A window's script tries one, then the other, so its flag list has neither. */
const NAMES_SESSION: readonly string[] = ['--session-id', '--resume']

/**
 * The command of a member's own window, the one the boss talks in: the flags of its runs less the headless ones and
 * less the conversation's id (the script adds `--resume <id>`, then `--session-id <id>`). Built from `launchArgv`
 * itself, so the two lists cannot drift apart: a window that started with other flags would not share the runs'
 * prompt cache. `--plugin-dir` is always there (a lean member reads no user settings, so an installed mod would not
 * load). `settings`: a settings file the window is started with (the boss's fullscreen layout). `env`: the no-push
 * variables, unless push is on; a window carries no mark of a run.
 */
export function windowArgv(input: { claude: string[]; crew: CrewFile; member: Member; pluginRoot: string; office: string; settings?: string }): { argv: string[]; env: Record<string, string> } {
  const run = launchArgv({ ...input, fresh: false })
  const flags = run.argv.slice(input.claude.length)
  const argv: string[] = [...input.claude]

  for (let at = 0; at < flags.length; at++) {
    const flag = flags[at] ?? ''
    const skip = NAMES_SESSION.includes(flag) ? 1 : Object.hasOwn(HEADLESS, flag) ? HEADLESS[flag] : undefined

    if (skip === undefined) argv.push(flag)
    else at += skip
  }

  return { argv: [...argv, ...(input.settings === undefined ? [] : ['--settings', input.settings])], env: gitEnv(effective(input.crew, input.member).push, input.office) }
}

const NO_PUSH_KEY = 'url.crew-no-push://blocked/.pushInsteadOf'
/** Every way a remote that is not on this machine is written. */
const NO_PUSH_FORMS = ['https://', 'http://', 'ssh://', 'git://', 'git@']

/**
 * What makes a push fail whatever the command looks like (the guard's text rule is only the readable message). It is a
 * seat belt, not a wall: a run that sets about removing these variables can (the guard refuses the plain ways), and the
 * wall is the credentials the run can reach. Git
 * reads `GIT_CONFIG_COUNT` pairs as config (git 2.31+): each rewrites the push URL of one remote form to a scheme no
 * transport handles, so `git push` exits 128 and fetch is untouched. An invalid `GH_TOKEN` goes before the stored gh
 * login, and no prompt can ask for another credential.
 */
function noPushEnv(): Record<string, string> {
  const env: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GH_TOKEN: 'crew-no-push', GIT_CONFIG_COUNT: String(NO_PUSH_FORMS.length) }

  NO_PUSH_FORMS.forEach((form, i) => {
    env[`GIT_CONFIG_KEY_${i}`] = NO_PUSH_KEY
    env[`GIT_CONFIG_VALUE_${i}`] = form
  })

  return env
}

/**
 * What git reads from the environment of a member's session (a run, and its own window): the no-push pairs unless
 * push is on, and, for an office on Windows (its folder stands under a drive letter or on a share), one pair more
 * that turns `core.longpaths` on. Git for Windows stops at 260 characters unless that is on for the very command, and
 * a member's copy lies deeper than the boss's clone (`<office>\members\<name>\repo\…`): the checkout of the hire
 * has the switch (src/io/git.ts), and without this pair the member's own `git switch`, `git add` and `git status`
 * would answer `Filename too long` for the files the hire could check out.
 */
function gitEnv(push: boolean, office: string): Record<string, string> {
  const env = push ? {} : noPushEnv()

  if (!/^[A-Za-z]:/.test(office) && !isUnc(office)) return env

  const at = Number(env.GIT_CONFIG_COUNT ?? '0')

  return { ...env, GIT_CONFIG_COUNT: String(at + 1), [`GIT_CONFIG_KEY_${at}`]: 'core.longpaths', [`GIT_CONFIG_VALUE_${at}`]: 'true' }
}

/**
 * Rows of `claude agents --json`; undefined when the text is not a JSON array: the caller then knows nothing about
 * who is live, and a member whose liveness is unknown is not able (PROTOCOL 6 Member runs). Only rows with a string
 * `sessionId` are kept. Warning lines the CLI printed before the array are skipped.
 */
export function parseAgents(stdout: string): { sessionId: string; kind: string; pid?: number; name?: string; status?: string }[] | undefined {
  const lines = clean(stdout).split('\n')
  let parsed = parseJson<unknown>(stdout)

  // Text that is no JSON at all may be warning lines and then the array: it is read from the first line that opens
  // one. An array inside some other value is never taken for the list.
  for (let first = 1; parsed === undefined && first < lines.length && first <= 8; first++) {
    if (lines[first]?.trimStart().startsWith('[')) parsed = parseJson<unknown>(lines.slice(first).join('\n'))
  }

  if (!Array.isArray(parsed)) return undefined

  const rows: { sessionId: string; kind: string; pid?: number; name?: string; status?: string }[] = []

  for (const entry of parsed) {
    const row = rec(entry)

    if (row === undefined || typeof row.sessionId !== 'string' || row.sessionId === '') continue

    rows.push({
      sessionId: row.sessionId,
      kind: typeof row.kind === 'string' ? row.kind : '',
      ...(typeof row.pid === 'number' ? { pid: row.pid } : {}),
      ...(typeof row.name === 'string' ? { name: row.name } : {}),
      ...(typeof row.status === 'string' ? { status: row.status } : {}),
    })
  }

  return rows
}
