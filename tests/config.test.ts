import { expect, test } from 'claude-code/testing'

import {
  CUSTOM_DEFAULTS,
  DEFAULT_POLICY,
  EFFORTS,
  FULL_DISALLOWED,
  LEAN_TOOLS,
  RESERVED_NAMES,
  SERVICE_DEFAULTS,
  START_STAMP,
  addMember,
  budgetOf,
  changeRights,
  closeWork,
  effective,
  findMember,
  isOpenWork,
  isSeat,
  launchArgv,
  launchKey,
  lostRights,
  nameFromPath,
  newCrew,
  normalizeCrew,
  setAsk,
  setCompactAt,
  setLimit,
  openWork,
  parseAgents,
  parseSet,
  productNameError,
  raiseBudget,
  removeMember,
  rightsOf,
  seatNameError,
  setMember,
  storedCrew,
  tagFor,
  tagOf,
  toolsOf,
  windowArgv,
  workOf,
} from '../src/core/config'
import type { MemberPatch } from '../src/core/config'
import { safeName } from '../src/core/paths'
import { startMay } from '../src/core/permissions'
import { parseJson } from '../src/core/text'
import type { CrewFile, Effort, Member } from '../src/core/types'

const OFFICE = '/Users/b/crew/shop'
const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const PLUGIN = '/Users/b/claude-crew'
const HOME = '/Users/b'
const WIN_HOME = 'C:\\Users\\b'
const WIN_PLUGIN = 'C:\\Users\\b\\.claude\\plugins\\crew'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_BACKLOG = '22222222-2222-4222-8222-222222222222'

/** What the settings hold of permissions and names before anything is given. */
const NOTHING = { may: {}, skills: [], servers: [], plugins: [] }
/** Every permission of the remote side: what `push: true` in a crew.json of an older Crew gave. */
const REMOTE = { push: true, 'push-any': true, 'read-remote': true, pr: true, merge: true, issues: true, pipelines: true, publish: true, admin: true }
const NO_REMOTE = Object.fromEntries(Object.keys(REMOTE).map(id => [id, false]))
/** The settings with every permission named, as `effective` gives them. */
const SERVICE = { ...SERVICE_DEFAULTS, may: startMay('service') }
const CUSTOM = { ...CUSTOM_DEFAULTS, may: startMay('custom') }

/** An edit that writes into what it was given throws on a frozen crew (module code is strict). */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner)

    Object.freeze(value)
  }

  return value
}

function crewOf(product = 'shop'): CrewFile {
  return frozen(newCrew(product, 'manager-session', 1000))
}

type Hire = { name?: string; kind?: 'service' | 'custom'; root: string; office?: string; protect?: string[]; home?: string; job?: string; sessionId?: string; now?: number }

let hires = 0

function hire(crew: CrewFile, input: Hire): { crew: CrewFile; member: Member } {
  const result = addMember(crew, { kind: 'service', office: OFFICE, protect: [], sessionId: `session-${++hires}`, now: 2000, ...input })

  if ('error' in result) throw new Error(result.error)

  return frozen(result)
}

function refusal(crew: CrewFile, input: Hire): string {
  const result = addMember(crew, { kind: 'service', office: OFFICE, protect: [], sessionId: `session-${++hires}`, now: 2000, ...input })

  return 'error' in result ? result.error : ''
}

/** The result of an edit that has to succeed. */
function crewFrom(result: CrewFile | { error: string }): CrewFile {
  if ('error' in result) throw new Error(result.error)

  return frozen(result)
}

function errorOf(result: object): string {
  return 'error' in result && typeof result.error === 'string' ? result.error : ''
}

function memberOf(crew: CrewFile, name: string): Member {
  const member = findMember(crew, name)

  if (member === undefined) throw new Error(`no member ${name}`)

  return member
}

function patchOf(words: string[]): MemberPatch {
  const result = parseSet(words)

  if ('error' in result) throw new Error(result.error)

  return result.patch
}

/** A crew with a lean service member `orders` and a full custom member `backlog`. */
function shop(): CrewFile {
  const withOrders = hire(crewOf(), { root: '/Users/b/code/orders', sessionId: SID_ORDERS }).crew

  return hire(withOrders, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog`, job: 'Keep the product backlog.', sessionId: SID_BACKLOG }).crew
}

// ---------------------------------------------------------------------------------------------------------------
// Defaults and the crew file
// ---------------------------------------------------------------------------------------------------------------

test('the defaults are the numbers of the protocol', () => {
  expect(DEFAULT_POLICY).toEqual({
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
  expect(LEAN_TOOLS).toBe('Bash,PowerShell,Read,Edit,Write,Glob,Grep')
  expect(FULL_DISALLOWED).toBe('SendMessage,ListAgents,CronCreate,CronDelete,CronList,ScheduleWakeup,RemoteTrigger,PushNotification')
  expect(SERVICE_DEFAULTS).toEqual({ model: 'sonnet', effort: 'medium', permissionMode: 'auto', tools: LEAN_TOOLS, ...NOTHING, autocompact: '200k', limit: null, compactAt: null })
  expect(CUSTOM_DEFAULTS).toEqual({ model: 'sonnet', effort: 'medium', permissionMode: 'auto', tools: null, ...NOTHING, autocompact: '200k', limit: null, compactAt: null })
  expect([...RESERVED_NAMES]).toEqual([
    ...['manager', 'boss', 'office', 'all', 'crew', 'me', 'onboard', 'constructor'],
    ...['con', 'prn', 'aux', 'nul'],
    ...['com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9'],
    ...['lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'],
  ])
  expect([...EFFORTS]).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
})

test('the defaults cannot be written to', () => {
  expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true)
  expect(Object.isFrozen(SERVICE_DEFAULTS)).toBe(true)
  expect(Object.isFrozen(CUSTOM_DEFAULTS)).toBe(true)
  expect(Object.isFrozen(RESERVED_NAMES)).toBe(true)
  expect(Object.isFrozen(EFFORTS)).toBe(true)
})

test('a new crew is empty and owns copies of the defaults', () => {
  const crew = newCrew('shop', 'manager-session', 1000)

  expect(crew).toEqual({
    v: 1,
    product: 'shop',
    createdAt: 1000,
    manager: { sessionId: 'manager-session', readRepos: false },
    defaults: { service: SERVICE_DEFAULTS, custom: CUSTOM_DEFAULTS },
    policy: DEFAULT_POLICY,
    serviceDoc: '.crew/SERVICE.md',
    claudePath: null,
    members: [],
    retired: [],
    works: [],
    nextWork: 1,
  })

  crew.policy.maxParallel = 1
  crew.defaults.service.model = 'haiku'
  crew.defaults.custom.servers = ['github']

  expect(DEFAULT_POLICY.maxParallel).toBe(4)
  expect(SERVICE_DEFAULTS.model).toBe('sonnet')
  expect(CUSTOM_DEFAULTS.servers).toEqual([])
  expect(newCrew('shop', 'manager-session', 1000).policy.maxParallel).toBe(4)
  expect(newCrew('  shop ', 's', 0).product).toBe('shop')
})

test('a crew file written by the office reads back unchanged', () => {
  const opened = openWork(shop(), 'Checkout', 3000)
  const closed = crewFrom(closeWork(openWork(opened.crew, 'Refunds', 3500).crew, 'W-1', 4000))
  const edited = crewFrom(setMember(closed, 'orders', { model: null, effort: 'high', tools: 'Bash,Read', may: { push: true, web: false }, skills: ['deploy'], servers: ['github'], plugins: ['manual@official'], paused: true }))
  const fired = crewFrom(removeMember(hire(edited, { root: '/Users/b/code/search' }).crew, 'search'))
  const raised = crewFrom(raiseBudget(crewFrom(raiseBudget(fired, 'W-2', 40)), 'day:2026-11-10', 20))

  expect(normalizeCrew(JSON.parse(JSON.stringify(edited)))).toEqual(edited)
  expect(normalizeCrew(JSON.parse(JSON.stringify(fired)))).toEqual(fired)
  expect(fired.retired).toEqual([{ name: 'search', tag: 'se' }])
  expect(normalizeCrew(JSON.parse(JSON.stringify(raised)))).toEqual(raised)
  expect(budgetOf(normalizeCrew(JSON.parse(JSON.stringify(raised))) ?? fired, 'day:2026-11-11')).toBe(100)
  expect(normalizeCrew(JSON.parse(JSON.stringify(newCrew('shop', 'm', 1))))).toEqual(newCrew('shop', 'm', 1))
})

test('what is not a crew file is undefined', () => {
  expect(normalizeCrew(undefined)).toBeUndefined()
  expect(normalizeCrew(null)).toBeUndefined()
  expect(normalizeCrew('crew')).toBeUndefined()
  expect(normalizeCrew(1)).toBeUndefined()
  expect(normalizeCrew([])).toBeUndefined()
  expect(normalizeCrew([{ v: 1, product: 'shop' }])).toBeUndefined()
  expect(normalizeCrew({})).toBeUndefined()
  expect(normalizeCrew({ product: 'shop' })).toBeUndefined()
  expect(normalizeCrew({ v: 2, product: 'shop' })).toBeUndefined()
  expect(normalizeCrew({ v: '1', product: 'shop' })).toBeUndefined()
  expect(normalizeCrew({ v: 1 })).toBeUndefined()
  expect(normalizeCrew({ v: 1, product: '   ' })).toBeUndefined()
  expect(normalizeCrew({ v: 1, product: 7 })).toBeUndefined()
  expect(normalizeCrew(parseJson('{"v":1,"product":"sho'))).toBeUndefined()
})

test('the smallest crew file is completed with defaults', () => {
  expect(normalizeCrew({ v: 1, product: 'shop' })).toEqual(newCrew('shop', '', 0))
  expect(normalizeCrew(parseJson('\uFEFF{\r\n  "v": 1,\r\n  "product": "shop"\r\n}\r\n'))).toEqual(newCrew('shop', '', 0))
  expect(normalizeCrew({ v: 1, product: 'shop', manager: 'me', defaults: [], policy: 4, members: {}, works: 'none', nextWork: -2 })).toEqual(newCrew('shop', '', 0))
})

test('a hand-edited, partly broken crew file keeps what is usable', () => {
  const raw = frozen({
    v: 1,
    product: '  shop ',
    createdAt: 'yesterday',
    manager: { sessionId: 42, readRepos: 'yes' },
    defaults: {
      service: { model: 'haiku', effort: 'turbo', tools: 'Bash, Read ,Edit', mcp: 'on', autocompact: 150000, permissionMode: 7, push: 'yes' },
      custom: 'full',
    },
    policy: { maxChars: 900, maxParallel: 0, triage: 'no', askBudgetPerPair: 0, retryMs: -5, runTimeoutMs: null, maxBatch: '12', orderBudget: 9, askPatienceMs: 'long', extra: 1 },
    serviceDoc: '../outside.md',
    claudePath: '  ',
    members: [
      { name: 'orders', kind: 'service', root: 'C:\\code\\orders\\', sessionId: 's-orders', tag: 'or', hiredAt: 5, started: true, paused: true, settings: { model: 'opus', effort: 'max', bogus: 1, mcp: 'maybe' } },
      { name: 'payments', root: '/code/payments', sessionId: 's-pay' },
      { root: '/code/nameless', sessionId: 's-1' },
      { name: 'rootless', sessionId: 's-2' },
      { name: 'sessionless', root: '/code/sessionless' },
      { name: 'orders', root: '/code/orders-again', sessionId: 's-3' },
      { name: 'boss', root: '/code/boss', sessionId: 's-4' },
      { name: 'constructor', root: '/code/constructor', sessionId: 's-7' },
      { name: 'Bad Name', root: '/code/bad', sessionId: 's-5' },
      { name: 'relative', root: 'code/relative', sessionId: 's-6' },
      { name: 'ordering', kind: 'custom', root: '/code/ordering', sessionId: 's-ordering', tag: 'or', job: '  keep the backlog ' },
      { name: 'search', kind: 'robot', root: '/code/search', sessionId: 's-search', tag: 'TOOLONG', hiredAt: 'monday', started: 'yes', settings: 'fast' },
      null,
      'orders',
      7,
      [],
    ],
    retired: [
      { name: 'carts', tag: 'ca' },
      { name: 'carts', tag: 'ca' },
      { name: 'Old Name', tag: 'on' },
      { name: 'ghost', tag: 'TOOLONG' },
      { name: 7, tag: 7 },
      // On the crew again by a hand edit: the member stays and keeps its tag, the entry goes.
      { name: 'orders', tag: 'or' },
      // The same, but the member has no usable tag of its own: the retired tag stays retired.
      { name: 'search', tag: 'se' },
      'carts',
      null,
    ],
    dayExtra: 'lots',
    works: [
      { id: 'W-1', title: 'Checkout', openedAt: 10, closedAt: 20, extraBudget: 40 },
      { id: 'W-7', title: 5, closedAt: 'never', extraBudget: -3 },
      { id: 'w-1', title: 'the same folder on Windows' },
      { title: 'no id' },
      { id: '../../etc' },
      { id: 'onboard' },
      { id: 'nul' },
      'junk',
    ],
    nextWork: 'three',
  })

  expect(normalizeCrew(raw)).toEqual({
    v: 1,
    product: 'shop',
    createdAt: 0,
    manager: { sessionId: '', readRepos: false },
    defaults: {
      service: { model: 'haiku', effort: 'medium', permissionMode: 'auto', tools: 'Bash,Read,Edit', may: REMOTE, skills: [], servers: ['*'], plugins: [], autocompact: '150000', limit: null, compactAt: null },
      custom: CUSTOM_DEFAULTS,
    },
    policy: { ...DEFAULT_POLICY, maxChars: 900, askBudgetPerPair: 0, orderBudget: 9 },
    serviceDoc: '.crew/SERVICE.md',
    claudePath: null,
    members: [
      { name: 'orders', kind: 'service', root: 'C:\\code\\orders', sessionId: 's-orders', tag: 'or', hiredAt: 5, started: true, paused: true, settings: { model: 'opus', effort: 'max' } },
      { name: 'payments', kind: 'service', root: '/code/payments', sessionId: 's-pay', tag: 'pa', hiredAt: 0, started: false, paused: false, settings: {} },
      { name: 'ordering', kind: 'custom', root: '/code/ordering', sessionId: 's-ordering', tag: 'ord', hiredAt: 0, started: false, paused: false, job: 'keep the backlog', settings: {} },
      // `se` is a retired tag: the tag made for this member avoids it.
      { name: 'search', kind: 'service', root: '/code/search', sessionId: 's-search', tag: 'sea', hiredAt: 0, started: false, paused: false, settings: {} },
    ],
    retired: [
      { name: 'carts', tag: 'ca' },
      { name: '', tag: 'on' },
      { name: 'ghost', tag: '' },
      { name: '', tag: 'se' },
    ],
    works: [
      { id: 'W-1', title: 'Checkout', openedAt: 10, closedAt: 20, extraBudget: 40 },
      { id: 'W-7', title: '', openedAt: 0, closedAt: null, extraBudget: 0 },
    ],
    nextWork: 8,
  })
})

test('single fields of a crew file', () => {
  const read = (extra: Record<string, unknown>): CrewFile => {
    const crew = normalizeCrew({ v: 1, product: 'shop', ...extra })

    if (crew === undefined) throw new Error('not a crew')

    return crew
  }

  expect(read({ manager: { sessionId: ' abc ', readRepos: true } }).manager).toEqual({ sessionId: 'abc', readRepos: true })
  expect(read({ createdAt: 77 }).createdAt).toBe(77)
  expect(read({ claudePath: 'C:\\Users\\b\\.local\\bin\\claude.exe' }).claudePath).toBe('C:\\Users\\b\\.local\\bin\\claude.exe')
  expect(read({ claudePath: 7 }).claudePath).toBeNull()

  expect(read({ serviceDoc: 'docs/SERVICE.md' }).serviceDoc).toBe('docs/SERVICE.md')
  expect(read({ serviceDoc: 'docs\\SERVICE.md' }).serviceDoc).toBe('docs\\SERVICE.md')
  expect(read({ serviceDoc: '/etc/passwd' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: 'C:\\x\\SERVICE.md' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: 'C:SERVICE.md' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: 'a/../../x.md' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: '\\\\server\\share\\x.md' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: './' }).serviceDoc).toBe('.crew/SERVICE.md')
  expect(read({ serviceDoc: 12 }).serviceDoc).toBe('.crew/SERVICE.md')

  expect(read({ nextWork: 3.7 }).nextWork).toBe(3)
  expect(read({ nextWork: 2, works: [{ id: 'W-9' }, { id: 'release' }] }).nextWork).toBe(10)
  expect(read({ nextWork: 12, works: [{ id: 'W-9' }] }).nextWork).toBe(12)
  expect(read({ works: [{ id: 'release' }] }).works).toEqual([{ id: 'release', title: '', openedAt: 0, closedAt: null, extraBudget: 0 }])

  expect(read({ policy: { triage: false, maxParallel: 9, managerHoldMs: 0 } }).policy).toEqual({ ...DEFAULT_POLICY, triage: false, maxParallel: 9, managerHoldMs: 0 })
  expect(read({ policy: { maxBatch: Number.NaN, maxChars: Number.POSITIVE_INFINITY } }).policy).toEqual(DEFAULT_POLICY)
  // The two numbers v2 added: a crew file written before them takes the defaults; 0 is a value.
  expect(read({ policy: { maxChars: 900 } }).policy.orderBudget).toBe(4)
  expect(read({ policy: { maxChars: 900 } }).policy.askPatienceMs).toBe(900_000)
  expect(read({ policy: { orderBudget: 0, askPatienceMs: 0 } }).policy).toEqual({ ...DEFAULT_POLICY, orderBudget: 0, askPatienceMs: 0 })
  expect(read({ policy: { orderBudget: -1, askPatienceMs: '15m' } }).policy).toEqual(DEFAULT_POLICY)

  expect(read({}).retired).toEqual([])
  expect(read({ retired: 'orders' }).retired).toEqual([])
  expect(read({ retired: { name: 'orders', tag: 'or' } }).retired).toEqual([])
  expect(read({ retired: [{ name: 'orders', tag: 'or' }, { name: 'orders', tag: 'ord' }] }).retired).toEqual([{ name: 'orders', tag: 'or' }, { name: 'orders', tag: 'ord' }])
  expect(read({ retired: [{ name: ' orders ', tag: 'or' }, { name: 'orders' }, { tag: 'pa' }, {}, { name: 'o', tag: 'o' }] }).retired).toEqual([{ name: 'orders', tag: 'or' }, { name: 'orders', tag: '' }, { name: '', tag: 'pa' }])

  // What the boss added to every day's budget is kept; anything that is no whole number above 0 is none.
  expect(budgetOf(read({ dayExtra: 40 }), 'day:2026-11-10')).toBe(120)
  expect(budgetOf(read({ dayExtra: 40.9 }), 'day:2026-11-10')).toBe(120)
  expect(read({ dayExtra: 0 })).toEqual(newCrew('shop', '', 0))
  expect(read({ dayExtra: -5 })).toEqual(newCrew('shop', '', 0))
  expect(read({ dayExtra: '40' })).toEqual(newCrew('shop', '', 0))
})

test('settings in a crew file: usable values stay, the rest fall back', () => {
  const service = (settings: Record<string, unknown>): unknown => normalizeCrew({ v: 1, product: 'shop', defaults: { service: settings } })?.defaults.service

  expect(service({ model: null, effort: null, tools: null, autocompact: null })).toEqual({ ...SERVICE_DEFAULTS, model: null, effort: null, tools: null, autocompact: null })
  expect(service({ model: 'default', effort: 'default', tools: 'default', autocompact: 'default', permissionMode: 'default' })).toEqual(SERVICE_DEFAULTS)
  expect(service({ model: 'two words', effort: 'HIGH', permissionMode: 'ACCEPTEDITS', autocompact: 'huge' })).toEqual({ ...SERVICE_DEFAULTS, effort: 'high', permissionMode: 'acceptEdits' })
  expect(service({ model: '--dangerously-skip-permissions', tools: '', permissionMode: '' })).toEqual(SERVICE_DEFAULTS)
  expect(service({ model: ' opus[1m] ', userSettings: true, mcp: true, autocompact: 'auto' })).toEqual({ ...SERVICE_DEFAULTS, model: 'opus[1m]', may: { settings: true }, servers: ['*'], autocompact: 'auto' })
  expect(service({ userSettings: 'sometimes', mcp: 3, tools: ['Bash'], effort: 4, push: 'later' })).toEqual(SERVICE_DEFAULTS)
  expect(service({ push: true })).toEqual({ ...SERVICE_DEFAULTS, may: REMOTE })
  expect(service({ push: 'on' })).toEqual({ ...SERVICE_DEFAULTS, may: REMOTE })
  expect(service({ push: false, mcp: false, userSettings: false })).toEqual(SERVICE_DEFAULTS)
  // The newer keys count where a file has both: a Crew of now wrote it, and an older one's switch is nobody's word.
  expect(service({ push: true, may: { pr: true } })).toEqual({ ...SERVICE_DEFAULTS, may: { pr: true } })
  expect(service({ mcp: true, servers: [] })).toEqual(SERVICE_DEFAULTS)
  // The catalog's ids and yes or no; whatever else stands there is left out, and so is a name that is none.
  expect(service({ may: { push: 'yes', pr: 'off', merge: 'perhaps', fly: true } })).toEqual({ ...SERVICE_DEFAULTS, may: { push: true, pr: false } })
  expect(service({ may: 'all', skills: 'deploy', servers: { github: true } })).toEqual(SERVICE_DEFAULTS)
  expect(service({ skills: [' ux ', 'deploy', 'ux', '', 7, 'two\nlines', 'a"b', 'x'.repeat(161)] })).toEqual({ ...SERVICE_DEFAULTS, skills: ['deploy', 'ux'] })
  expect(service({ plugins: ['manual@official', '*'] })).toEqual({ ...SERVICE_DEFAULTS, plugins: ['*'] })
  expect(service({ push: 'default' })).toEqual(SERVICE_DEFAULTS)
  // A crew file written before any of this existed: nobody may do anything on the remote side.
  expect(service({ model: 'opus' })).toEqual({ ...SERVICE_DEFAULTS, model: 'opus' })

  const custom = (settings: Record<string, unknown>): unknown => normalizeCrew({ v: 1, product: 'shop', defaults: { custom: settings } })?.defaults.custom

  expect(custom({ tools: 'lean', mcp: false })).toEqual({ ...CUSTOM_DEFAULTS, tools: LEAN_TOOLS })
  // An older Crew wrote `mcp` and `userSettings` on for every member without a repository. That was no choice of the
  // boss's: such a member now has what is assigned to it by name, like any other.
  expect(custom({ tools: null, userSettings: true, mcp: true, push: false })).toEqual(CUSTOM_DEFAULTS)
  expect(custom({ push: true })).toEqual({ ...CUSTOM_DEFAULTS, may: REMOTE })
})

test('tags in a crew file: kept when usable, made again when not', () => {
  const tags = (members: unknown[]): string[] => (normalizeCrew({ v: 1, product: 'shop', members })?.members ?? []).map(member => member.tag)
  const at = (name: string, tag?: unknown): Record<string, unknown> => ({ name, root: `/code/${name}`, sessionId: `s-${name}`, ...(tag === undefined ? {} : { tag }) })

  // A tag the file holds is kept, also one `tagFor` would not make from that name: ids already written carry it.
  expect(tags([at('orders', 'or'), at('billing', 'bi'), at('mobile', 'mo'), at('search', 'zz')])).toEqual(['or', 'bi', 'mo', 'zz'])
  expect(tags([at('orders'), at('payments'), at('shop-orders-api')])).toEqual(['or', 'pa', 'soa'])
  expect(tags([at('orders', 'x'), at('payments', 'PA'), at('search', 5), at('carts', 'carts')])).toEqual(['or', 'pa', 'se', 'ca'])
  // The first holder keeps a tag; a made tag avoids every tag of the file, also those of later members.
  expect(tags([at('payments'), at('partners', 'pa')])).toEqual(['pay', 'pa'])
  expect(tags([at('payments', 'pa'), at('partners', 'pa'), at('parcels', 'pr')])).toEqual(['pa', 'par', 'pr'])

  // PROTOCOL 1 Names: a fired member's tag is not reused, so a made tag avoids the retired ones too.
  const withRetired = (members: unknown[], retired: unknown[]): string[] => (normalizeCrew({ v: 1, product: 'shop', members, retired })?.members ?? []).map(member => member.tag)

  expect(withRetired([at('orders'), at('payments')], [{ name: 'ordering', tag: 'or' }, { name: 'parcels', tag: 'pa' }])).toEqual(['ord', 'pay'])
  // A tag the file gives a member is kept even when the retired list holds it: ids already written carry it.
  expect(withRetired([at('orders', 'or')], [{ name: 'ordering', tag: 'or' }])).toEqual(['or'])
  expect(normalizeCrew({ v: 1, product: 'shop', members: [at('orders', 'or')], retired: [{ name: 'ordering', tag: 'or' }] })?.retired).toEqual([{ name: 'ordering', tag: 'or' }])
})

test('a member of a crew file stays when the retired list holds its name', () => {
  const at = (name: string, tag?: string): Record<string, unknown> => ({ name, root: `/code/${name}`, sessionId: `s-${name}`, ...(tag === undefined ? {} : { tag }) })
  const crew = normalizeCrew({ v: 1, product: 'shop', members: [at('orders', 'or'), at('search')], retired: [{ name: 'orders', tag: 'or' }, { name: 'search', tag: 'se' }, { name: 'carts', tag: 'ca' }] })

  expect(crew?.members.map(member => [member.name, member.tag])).toEqual([['orders', 'or'], ['search', 'sea']])
  expect(crew?.retired).toEqual([{ name: '', tag: 'se' }, { name: 'carts', tag: 'ca' }])
})

test('roots in a crew file: a member whose root breaks a rule a hand edit could break is dropped (PROTOCOL 1 Roots)', () => {
  const at = (name: string, root: string, kind?: string): Record<string, unknown> => ({ name, root, sessionId: `s-${name}`, ...(kind === undefined ? {} : { kind }) })
  const names = (members: unknown[], office?: string): string[] => (normalizeCrew({ v: 1, product: 'shop', members }, office)?.members ?? []).map(member => member.name)

  // Not absolute, a network path.
  expect(names([at('orders', 'code/orders'), at('payments', '../payments'), at('search', '//nas/code/search'), at('carts', '\\\\nas\\code\\carts'), at('stock', '/code/stock')])).toEqual(['stock'])

  // Equal to, inside or containing an earlier member's root: the earlier member stays.
  expect(names([at('orders', '/code/orders'), at('twin', '/code/orders'), at('inner', '/code/orders/api'), at('outer', '/code'), at('payments', '/code/payments')])).toEqual(['orders', 'payments'])
  expect(names([at('orders', '/code/orders'), at('twin', '/code/orders/'), at('dots', '/code/payments/../orders'), at('near', '/code/orders-v2')])).toEqual(['orders', 'near'])
  // A dropped member takes no place: the one after it is judged against those that stayed.
  expect(names([at('orders', '/code/orders'), at('outer', '/code'), at('payments', '/code/payments')])).toEqual(['orders', 'payments'])
  // Windows file names do not tell case apart.
  expect(names([at('orders', 'C:\\code\\orders'), at('twin', 'c:/CODE/Orders'), at('inner', 'C:\\code\\orders\\api'), at('payments', 'C:\\code\\payments')])).toEqual(['orders', 'payments'])

  // With the office: a service root may not touch it; a custom member's desk lies strictly below <office>/desks.
  const members = [
    at('orders', '/Users/b/code/orders'),
    at('inside', `${OFFICE}/work`),
    at('whole', OFFICE),
    at('same', `${OFFICE}/`),
    at('above', '/Users/b/crew'),
    at('desk-svc', `${OFFICE}/desks/desk-svc`),
    at('backlog', `${OFFICE}/desks/backlog`, 'custom'),
    at('stray', '/Users/b/notes', 'custom'),
    at('desks', `${OFFICE}/desks`, 'custom'),
    at('climber', `${OFFICE}/desks/../cards`, 'custom'),
    at('nested', `${OFFICE}/desks/backlog/sub`, 'custom'),
    at('qa', `${OFFICE}/desks/qa`, 'custom'),
  ]

  expect(names(members, OFFICE)).toEqual(['orders', 'backlog', 'qa'])
  // Without the office only the rules among the members can be judged.
  expect(names(members)).toEqual(['orders', 'inside', 'desk-svc', 'backlog', 'stray', 'climber', 'qa'])
  expect(names([at('orders', 'C:\\code\\orders'), at('inside', 'c:\\users\\b\\crew\\shop\\work'), at('backlog', 'C:\\Users\\b\\crew\\shop\\desks\\backlog', 'custom')], WIN_OFFICE)).toEqual(['orders', 'backlog'])

  // What the office wrote reads back with every member, with and without the office.
  const written = parseJson<unknown>(JSON.stringify(shop()))

  expect(normalizeCrew(written, OFFICE)).toEqual(shop())
  expect(normalizeCrew(written)).toEqual(shop())
  // A dropped member's name is free again and its tag is not kept away from the others.
  expect(normalizeCrew({ v: 1, product: 'shop', members: [at('orders', '/code/orders'), { ...at('twin', '/code/orders'), tag: 'pa' }, at('payments', '/code/payments')] })?.members.map(member => member.tag)).toEqual(['or', 'pa'])
})

// ---------------------------------------------------------------------------------------------------------------
// Seats, names and tags
// ---------------------------------------------------------------------------------------------------------------

test('effective settings: the kind defaults under the member overrides', () => {
  const crew = shop()
  const orders = memberOf(crew, 'orders')
  const backlog = memberOf(crew, 'backlog')

  expect(effective(crew, orders)).toEqual(SERVICE)
  expect(effective(crew, backlog)).toEqual(CUSTOM)
  expect(effective(crew, { ...orders, settings: { model: 'opus', effort: 'xhigh', servers: ['github'] } })).toEqual({ ...SERVICE, model: 'opus', effort: 'xhigh', servers: ['github'] })
  // null is a value ("leave the flag out"), not a missing override.
  // The engine's whole tool set, chosen by hand: the four permissions that are tools are on with it.
  expect(effective(crew, { ...orders, settings: { model: null, effort: null, tools: null, autocompact: null } })).toEqual({ ...SERVICE, model: null, effort: null, tools: null, autocompact: null, may: { ...SERVICE.may, web: true, agents: true } })
  expect(effective(crew, { ...backlog, settings: { skills: ['deploy'], tools: 'Read' } })).toEqual({ ...CUSTOM, skills: ['deploy'], tools: 'Read', may: { ...CUSTOM.may, edit: false, run: false, web: false, agents: false } })
  expect(effective(crew, { ...orders, settings: { model: undefined, servers: undefined, may: undefined } })).toEqual(SERVICE)

  // What it may do: the start of its kind, under the kind's default, under its own word, permission by permission.
  const open: CrewFile = { ...crew, defaults: { ...crew.defaults, custom: { ...crew.defaults.custom, may: { push: true, pr: true } } } }

  expect(effective(crew, { ...orders, settings: { may: { pr: true } } }).may).toEqual({ ...SERVICE.may, pr: true })
  expect(effective(open, backlog).may).toEqual({ ...CUSTOM.may, push: true, pr: true })
  expect(effective(open, { ...backlog, settings: { may: { push: false } } }).may).toEqual({ ...CUSTOM.may, pr: true })
  expect(effective(open, orders).may).toEqual(SERVICE.may)
  // A tool list by hand says whether it may change files; its own word goes before that.
  expect(effective(crew, { ...orders, settings: { tools: 'Read,Glob,Grep' } }).may).toMatchObject({ edit: false, run: false, web: false })
  expect(effective(crew, { ...orders, settings: { tools: 'Read,Glob,Grep,WebFetch', may: { run: true } } }).may).toMatchObject({ edit: false, run: true, web: true })
  expect(rightsOf(crew, { ...orders, settings: { may: { web: true }, skills: ['deploy'], servers: ['github'], plugins: ['manual@official'] } })).toEqual({ may: { ...SERVICE.may, web: true }, skills: ['deploy'], servers: ['github'], plugins: ['manual@official'] })

  const cheaper: CrewFile = { ...crew, defaults: { ...crew.defaults, service: { ...crew.defaults.service, model: 'haiku', effort: 'low' } } }

  expect(effective(cheaper, orders).model).toBe('haiku')
  expect(effective(cheaper, orders).effort).toBe('low')
  expect(effective(cheaper, { ...orders, settings: { model: 'opus' } }).model).toBe('opus')
  expect(effective(cheaper, backlog).model).toBe('sonnet')
  // The answer is a copy: writing into it leaves the crew alone.
  expect(effective(crew, orders)).not.toBe(crew.defaults.service)
})

test('seats are the manager and the members', () => {
  const crew = shop()

  expect(findMember(crew, 'orders')?.root).toBe('/Users/b/code/orders')
  expect(findMember(crew, 'Orders')).toBeUndefined()
  expect(findMember(crew, 'manager')).toBeUndefined()
  expect(findMember(crew, '')).toBeUndefined()
  expect(isSeat(crew, 'manager')).toBe(true)
  expect(isSeat(crew, 'orders')).toBe(true)
  expect(isSeat(crew, 'backlog')).toBe(true)
  expect(isSeat(crew, 'boss')).toBe(false)
  expect(isSeat(crew, 'office')).toBe(false)
  expect(isSeat(crew, 'payments')).toBe(false)
  expect(isSeat(crewOf(), 'orders')).toBe(false)
})

test('names: a seat name matches ^[a-z][a-z0-9-]{1,23}$, is not reserved, not a Windows device name, not taken', () => {
  const crew = shop()

  expect(seatNameError('payments', crew)).toBeUndefined()
  expect(seatNameError('ab', crew)).toBeUndefined()
  expect(seatNameError('shop-orders-api2', crew)).toBeUndefined()
  expect(seatNameError('a'.repeat(24), crew)).toBeUndefined()

  for (const bad of ['', 'a', 'Orders', '2fa', '-ab', 'ab_c', 'ab c', 'ab.c', 'ab/c', '..', 'a'.repeat(25), 'çarşı']) {
    expect(seatNameError(bad, crew)).toMatch(/^A name has 2 to 24 characters/)
  }

  for (const reserved of ['manager', 'boss', 'office', 'all', 'crew', 'me', 'onboard']) {
    expect(seatNameError(reserved, crew)).toBe(`"${reserved}" is reserved.`)
  }

  for (const device of ['con', 'prn', 'aux', 'nul', 'com1', 'com5', 'com9', 'lpt1', 'lpt9']) {
    expect(seatNameError(device, crew)).toBe(`"${device}" is a device name on Windows.`)
  }

  // `com0`, `lpt0` and `com10` are ordinary names on Windows.
  for (const fine of ['com0', 'lpt0', 'com10', 'cons', 'null', 'auxiliary']) expect(seatNameError(fine, crew)).toBeUndefined()

  for (const name of RESERVED_NAMES) {
    expect(seatNameError(name, crew)).toMatch(/is reserved\.$|is a device name on Windows\.$/)
    expect(seatNameError(name, crewOf())).toBe(seatNameError(name, crew))
  }

  // The device names are the ones `safeName` knows: the two lists do not drift apart.
  for (const name of RESERVED_NAMES.slice(8)) expect(safeName(name)).toBe(`${name}-x`)
  for (const name of RESERVED_NAMES.slice(0, 8)) expect(safeName(name)).toBe(name)

  // A seat name is a key of plain objects (queues, stats and cards by seat), and every plain object already answers to
  // `constructor`: `pending['constructor']` is a function, not "no mail".
  expect(seatNameError('constructor', crew)).toBe('"constructor" is reserved.')
  expect(seatNameError('constructors', crew)).toBeUndefined()

  expect(seatNameError('console', crew)).toBeUndefined()
  expect(seatNameError('orders', crew)).toBe('"orders" is already on the crew.')
  expect(seatNameError('backlog', crew)).toBe('"backlog" is already on the crew.')
  expect(seatNameError('orders', crewOf())).toBeUndefined()
})

test('names: a fired member\'s name is not reused', () => {
  const crew = shop()
  const after = crewFrom(removeMember(crew, 'orders'))

  expect(seatNameError('orders', crew)).toBe('"orders" is already on the crew.')
  expect(seatNameError('orders', after)).toBe('"orders" was on the crew before; a name is not used twice.')
  expect(seatNameError('backlog', after)).toBe('"backlog" is already on the crew.')
  expect(seatNameError('orders-2', after)).toBeUndefined()
  expect(seatNameError('order', after)).toBeUndefined()
  // An entry of the retired list that only holds a tag (a hand-edited file) stands in no name's way.
  expect(seatNameError('ab', { ...after, retired: [{ name: '', tag: 'ab' }] })).toBeUndefined()
  // Hiring under the name is refused, by name and by folder alike.
  expect(refusal(after, { name: 'orders', root: '/Users/b/code/orders' })).toBe('"orders" was on the crew before; a name is not used twice.')
  expect(hire(after, { root: '/Users/b/code/orders' }).member.name).toBe('orders-2')
})

test('names: a product name follows the same pattern and reserved words', () => {
  for (const fine of ['shop', 'ab', 'shop-2', 'a'.repeat(24), 'orders', 'console']) expect(productNameError(fine)).toBeUndefined()

  for (const bad of ['', 'a', 'Shop', '2shop', '-shop', 'my shop', 'shop_api', 'shop.io', 'shop/api', '..', 'a'.repeat(25), ' shop', 'çarşı']) {
    expect(productNameError(bad)).toBe('A product name has 2 to 24 characters: a-z, 0-9 and "-", and starts with a letter.')
  }

  for (const reserved of ['manager', 'boss', 'office', 'all', 'crew', 'me', 'onboard', 'constructor']) {
    expect(productNameError(reserved)).toBe(`"${reserved}" is reserved.`)
  }

  for (const device of ['con', 'prn', 'aux', 'nul', 'com1', 'com9', 'lpt1', 'lpt9']) {
    expect(productNameError(device)).toBe(`"${device}" is a device name on Windows.`)
  }

  for (const name of RESERVED_NAMES) expect(productNameError(name)).toBe(seatNameError(name, crewOf()))

  // A product has no roster: a member's name can be a product's.
  expect(productNameError('backlog')).toBeUndefined()
})

test('a seat name from a folder name', () => {
  const empty = crewOf()

  expect(nameFromPath('/Users/b/code/orders', empty)).toBe('orders')
  expect(nameFromPath('/Users/b/code/orders/', empty)).toBe('orders')
  expect(nameFromPath('C:\\code\\Shop Orders_API\\', empty)).toBe('shop-orders-api')
  expect(nameFromPath('c:/code/Payments.Service', empty)).toBe('payments-service')
  expect(nameFromPath('/code/x/../orders', empty)).toBe('orders')

  // Reserved, too short, or starting with a digit: `svc-…`.
  expect(nameFromPath('/code/crew', empty)).toBe('svc-crew')
  expect(nameFromPath('/code/Manager', empty)).toBe('svc-manager')
  expect(nameFromPath('/code/constructor', empty)).toBe('svc-constructor')
  expect(nameFromPath('/code/x', empty)).toBe('svc-x')
  expect(nameFromPath('/', empty)).toBe('svc-x')
  expect(nameFromPath('C:\\', empty)).toBe('svc-x')
  expect(nameFromPath('/code/日本語', empty)).toBe('svc-x')
  expect(nameFromPath('/code/2fa-service', empty)).toBe('svc-2fa-service')
  expect(nameFromPath(`/code/${'9'.repeat(30)}`, empty)).toBe(`svc-${'9'.repeat(20)}`)
  // A Windows device name is already made safe by safeName.
  expect(nameFromPath('C:\\code\\CON', empty)).toBe('con-x')

  // Taken: -2, -3 …
  const one = hire(empty, { root: '/a/orders' }).crew
  const two = hire(one, { root: '/b/orders' }).crew
  const three = hire(two, { root: '/c/orders' }).crew

  expect(three.members.map(member => member.name)).toEqual(['orders', 'orders-2', 'orders-3'])
  expect(nameFromPath('/d/Orders', three)).toBe('orders-4')
  expect(nameFromPath('/d/crew', hire(empty, { root: '/a/crew' }).crew)).toBe('svc-crew-2')

  // The longest name still gets its number inside 24 chars.
  const long = hire(empty, { root: `/a/${'a'.repeat(40)}` }).crew

  expect(long.members[0]?.name).toBe('a'.repeat(24))
  expect(nameFromPath(`/b/${'a'.repeat(40)}`, long)).toBe(`${'a'.repeat(22)}-2`)

  for (const root of ['/a/orders', 'C:\\code\\CON', '/', `/code/${'9'.repeat(30)}`, '/code/-x-', '/code/a--b', '/code/constructor']) {
    expect(seatNameError(nameFromPath(root, three), three)).toBeUndefined()
  }
})

test('a seat name from a folder name is never a retired one', () => {
  const three = hire(hire(hire(crewOf(), { root: '/a/orders' }).crew, { root: '/b/orders' }).crew, { root: '/c/orders' }).crew
  const fired = crewFrom(removeMember(three, 'orders-2'))

  expect(fired.members.map(member => member.name)).toEqual(['orders', 'orders-3'])
  // The gap is not filled.
  expect(nameFromPath('/d/orders', fired)).toBe('orders-4')
  expect(nameFromPath('/d/orders', crewFrom(removeMember(fired, 'orders')))).toBe('orders-4')
  expect(nameFromPath('/d/orders', crewFrom(removeMember(crewFrom(removeMember(fired, 'orders')), 'orders-3')))).toBe('orders-4')

  const alone = crewFrom(removeMember(hire(crewOf(), { root: '/a/crew' }).crew, 'svc-crew'))

  expect(nameFromPath('/b/crew', alone)).toBe('svc-crew-2')
  expect(seatNameError(nameFromPath('/b/crew', alone), alone)).toBeUndefined()
})

test('names: each member has a unique tag of 2 to 4 letters', () => {
  const empty = crewOf()

  // The first letters of the dash-separated parts, when there are two or more.
  expect(tagFor('shop-orders-api', empty)).toBe('soa')
  expect(tagFor('a-b-c-d-e', empty)).toBe('abcd')
  expect(tagFor('svc-2fa', empty)).toBe('sf')
  expect(tagFor('api-mobile', empty)).toBe('am')
  expect(tagFor('mobile-app', empty)).toBe('ma')
  // Else the leading letters.
  expect(tagFor('payments', empty)).toBe('pa')
  expect(tagFor('qa', empty)).toBe('qa')
  // The tags of PROTOCOL 7 (`#or3 escalate from orders`). `m`, `b` and `o` are the manager, the boss and the office;
  // a member's tag has two letters or more, so it is never one of them, and an id is the tag and a decimal number, so
  // `or12` cannot be read as `o` and something.
  expect(tagFor('orders', empty)).toBe('or')
  expect(tagFor('billing', empty)).toBe('bi')
  expect(tagFor('backlog', empty)).toBe('ba')
  expect(tagFor('bob', empty)).toBe('bo')
  expect(tagFor('mom', empty)).toBe('mo')
  // A name with one letter has no tag of its own: the first free one.
  expect(tagFor('a1', empty)).toBe('aa')

  const crew = hire(hire(empty, { root: '/code/payments' }).crew, { root: '/code/shop-orders-api' }).crew

  expect(crew.members.map(member => member.tag)).toEqual(['pa', 'soa'])
  // `pa` is taken: one more leading letter.
  expect(tagFor('packaging', crew)).toBe('pac')
  expect(tagFor('pa', crew)).toBe('aa')
  // `so` is not `soa`.
  expect(tagFor('social', crew)).toBe('so')
  expect(tagFor('shop-orders-app', crew)).toBe('so')
  // A member's own tag does not stand in its own way.
  expect(tagFor('payments', crew)).toBe('pa')

  // Leading letters used up: the first letter with a later one.
  let pays = empty

  for (const [name, tag] of [['pay', 'pa'], ['paye', 'pay'], ['payer', 'paye'], ['payers', 'py'], ['payees', 'pe'], ['payments', 'paym']] as const) {
    expect(tagFor(name, pays)).toBe(tag)
    pays = hire(pays, { name, root: `/code/${name}` }).crew
  }

  let many = empty

  for (const name of ['orders', 'ordering', 'order', 'billing', 'mobile', 'payments', 'partners', 'parcels', 'pa', 'bob', 'mom', 'boom', 'search', 'search-api', 'shop-api', 'sap']) {
    many = hire(many, { name, root: `/code/${name}` }).crew
  }

  const tags = many.members.map(member => member.tag)

  for (const tag of tags) expect(tag).toMatch(/^[a-z]{2,4}$/)

  expect(new Set(tags).size).toBe(tags.length)
  expect(tags.slice(0, 3)).toEqual(['or', 'ord', 'orde'])
})

test('names: a fired member\'s tag is not reused', () => {
  const crew = shop()
  const after = crewFrom(removeMember(crew, 'orders'))

  expect(after.retired).toEqual([{ name: 'orders', tag: 'or' }])
  expect(tagFor('orchard', crew)).toBe('orc')
  expect(tagFor('orchard', after)).toBe('orc')
  expect(tagFor('or', after)).toBe('aa')
  // Not for the same name either: ids written under the old tag stay the fired member's.
  expect(tagFor('orders', after)).toBe('ord')
  expect(hire(after, { root: '/Users/b/code/orders' }).member).toEqual({ name: 'orders-2', kind: 'service', root: '/Users/b/code/orders', sessionId: `session-${hires}`, tag: 'ord', hiredAt: 2000, started: false, paused: false, settings: {} })

  // Fired again and again: every tag that was ever given stays taken.
  let turnover = crewOf()
  const given: string[] = []

  for (let round = 0; round < 6; round++) {
    const hired = hire(turnover, { root: '/Users/b/code/pay' })

    given.push(hired.member.tag)
    turnover = crewFrom(removeMember(hired.crew, hired.member.name))
  }

  expect(given).toEqual(['pa', 'pay', 'py', 'aa', 'ab', 'ac'])
  expect(turnover.retired.map(gone => gone.name)).toEqual(['pay', 'pay-2', 'pay-3', 'pay-4', 'pay-5', 'pay-6'])
  expect(turnover.members).toEqual([])
  // A retired entry without a tag (a hand-edited file) takes no tag away.
  expect(tagFor('orders', { ...crewOf(), retired: [{ name: 'orders', tag: '' }] })).toBe('or')
  // The pseudo-seats' tags are one letter, a member's never is.
  expect(tagOf(after, 'orders')).toBe('x')
})

test('the tag of a seat', () => {
  const crew = shop()

  expect(tagOf(crew, 'manager')).toBe('m')
  expect(tagOf(crew, 'boss')).toBe('b')
  expect(tagOf(crew, 'office')).toBe('o')
  expect(tagOf(crew, 'orders')).toBe('or')
  expect(tagOf(crew, 'backlog')).toBe('ba')
  expect(tagOf(crew, 'nobody')).toBe('x')
})

// ---------------------------------------------------------------------------------------------------------------
// Roster edits
// ---------------------------------------------------------------------------------------------------------------

test('hiring a service member', () => {
  const before = crewOf()
  const { crew, member } = hire(before, { root: '/Users/b/code/orders/', sessionId: SID_ORDERS, now: 2000 })

  expect(member).toEqual({ name: 'orders', kind: 'service', root: '/Users/b/code/orders', sessionId: SID_ORDERS, tag: 'or', hiredAt: 2000, started: false, paused: false, settings: {} })
  expect(crew.members).toEqual([member])
  expect(before.members).toEqual([])
  expect({ ...crew, members: [] }).toEqual(before)

  const named = hire(crew, { name: 'pay', root: 'C:\\code\\Payments\\', office: WIN_OFFICE, job: '  Card payments. ' })

  expect(named.member.name).toBe('pay')
  expect(named.member.root).toBe('C:\\code\\Payments')
  expect(named.member.job).toBe('Card payments.')
  expect(named.crew.members.map(member => member.name)).toEqual(['orders', 'pay'])
  expect('job' in member).toBe(false)
  expect('job' in hire(crew, { root: '/code/search', job: '   ' }).member).toBe(false)
})

test('hiring a custom member: its desk is inside the office', () => {
  const crew = crewOf()
  const { member } = hire(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog`, job: 'Keep the product backlog.', sessionId: SID_BACKLOG })

  expect(member).toEqual({ name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog`, sessionId: SID_BACKLOG, tag: 'ba', hiredAt: 2000, started: false, paused: false, job: 'Keep the product backlog.', settings: {} })
  expect(hire(crew, { kind: 'custom', root: `${OFFICE}/desks/Release Notes` }).member.name).toBe('release-notes')
  expect(hire(crew, { name: 'backlog', kind: 'custom', root: 'c:/users/B/crew/shop/desks/backlog', office: WIN_OFFICE }).member.root).toBe('c:/users/B/crew/shop/desks/backlog')

  const desks = /^A custom member's desk has to be a folder in /

  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: '/Users/b/code/backlog' })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks` })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: OFFICE })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/.crew/backlog` })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/../cards` })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desksx/backlog` })).toMatch(desks)
  expect(refusal(crew, { name: 'backlog', kind: 'custom', root: 'D:\\crew\\shop\\desks\\backlog', office: WIN_OFFICE })).toBe("A custom member's desk has to be a folder in C:\\Users\\b\\crew\\shop\\desks.")

  // Two desks may not overlap either.
  const withBacklog = hire(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog` }).crew

  expect(refusal(withBacklog, { name: 'minutes', kind: 'custom', root: `${OFFICE}/desks/backlog/minutes` })).toMatch(/overlaps the root of backlog/)
})

test('hiring refuses a bad or taken name', () => {
  const crew = shop()

  expect(refusal(crew, { name: 'orders', root: '/code/other' })).toBe('"orders" is already on the crew.')
  expect(refusal(crew, { name: 'manager', root: '/code/other' })).toBe('"manager" is reserved.')
  expect(refusal(crew, { name: 'onboard', root: '/code/other' })).toBe('"onboard" is reserved.')
  expect(refusal(crew, { name: 'nul', root: '/code/other' })).toBe('"nul" is a device name on Windows.')
  expect(refusal(crew, { name: 'Other Service', root: '/code/other' })).toMatch(/^A name has 2 to 24 characters/)
  expect(refusal(crew, { name: '', root: '/code/other' })).toMatch(/^A name has 2 to 24 characters/)
  expect(refusal(crew, { name: 'x', root: '/code/other' })).toMatch(/^A name has 2 to 24 characters/)
  expect(hire(crew, { name: ' other ', root: '/code/other' }).member.name).toBe('other')
})

test('roots: a root is absolute and not a network path', () => {
  const crew = crewOf()

  expect(refusal(crew, { root: 'code/orders' })).toBe('"code/orders" is not an absolute path.')
  expect(refusal(crew, { root: './orders' })).toBe('"./orders" is not an absolute path.')
  expect(refusal(crew, { root: '~/code/orders' })).toBe('"~/code/orders" is not an absolute path.')
  expect(refusal(crew, { root: 'C:orders' })).toBe('"C:orders" is not an absolute path.')
  expect(refusal(crew, { root: 'code\\orders' })).toBe('"code\\orders" is not an absolute path.')
  expect(refusal(crew, { root: '' })).toBe('"" is not an absolute path.')
  expect(refusal(crew, { root: '\\\\server\\share\\orders' })).toBe('A network path cannot be a root; use a folder on a local drive.')
  expect(refusal(crew, { root: '//server/share/orders' })).toBe('A network path cannot be a root; use a folder on a local drive.')
})

test('roots: a root does not equal, contain or lie inside another member\'s root or the office', () => {
  const crew = hire(hire(crewOf(), { root: '/Users/b/code/orders' }).crew, { name: 'pay', root: 'C:\\Code\\Payments', office: WIN_OFFICE }).crew

  // Equal, below, above.
  expect(refusal(crew, { name: 'again', root: '/Users/b/code/orders' })).toBe('/Users/b/code/orders overlaps the root of orders (/Users/b/code/orders).')
  expect(refusal(crew, { name: 'again', root: '/Users/b/code/orders/' })).toMatch(/overlaps the root of orders/)
  expect(refusal(crew, { name: 'inner', root: '/Users/b/code/orders/packages/api' })).toMatch(/overlaps the root of orders/)
  expect(refusal(crew, { name: 'outer', root: '/Users/b/code' })).toMatch(/overlaps the root of orders/)
  expect(refusal(crew, { name: 'outer', root: '/Users/b/code/x/..' })).toMatch(/overlaps the root of orders/)
  // Whole segments: a sibling whose name starts the same is no overlap.
  expect(hire(crew, { root: '/Users/b/code/orders-api' }).member.name).toBe('orders-api')

  // Windows: another spelling of the same place is the same place.
  expect(refusal(crew, { name: 'again', root: 'c:/code/payments', office: WIN_OFFICE })).toBe('c:/code/payments overlaps the root of pay (C:\\Code\\Payments).')
  expect(refusal(crew, { name: 'inner', root: 'C:\\code\\PAYMENTS\\src', office: WIN_OFFICE })).toMatch(/overlaps the root of pay/)
  expect(refusal(crew, { name: 'outer', root: 'C:\\', office: WIN_OFFICE })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'outer', root: 'c:\\code', office: WIN_OFFICE })).toMatch(/overlaps the root of pay/)
  expect(hire(crew, { root: 'D:\\code\\payments', office: WIN_OFFICE }).member.root).toBe('D:\\code\\payments')

  // The office: equal, below, above.
  expect(refusal(crew, { name: 'svc', root: OFFICE })).toBe('/Users/b/crew/shop overlaps the office (/Users/b/crew/shop).')
  expect(refusal(crew, { name: 'svc', root: `${OFFICE}/work` })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'svc', root: `${OFFICE}/desks/svc` })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'svc', root: '/Users/b/crew' })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'svc', root: '/' })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'svc', root: 'C:\\Users\\B\\Crew\\Shop\\x', office: WIN_OFFICE })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'svc', root: 'c:/users', office: WIN_OFFICE })).toMatch(/overlaps the office/)
  expect(hire(crew, { root: '/Users/b/crew/shop-web' }).member.name).toBe('shop-web')
})

test('roots: a root does not equal, contain or lie inside a protected folder; it is not the home folder or above it', () => {
  const crew = crewOf()
  // What the office passes (src/host/host.ts `hire`): the crew tool, Claude's own folder, and where home is.
  const protect = [PLUGIN, `${HOME}/.claude`]
  const home = HOME

  // A repo lies inside the home folder: that is where the boss's repos are.
  expect(hire(crew, { root: '/Users/b/code/orders', protect, home }).member.root).toBe('/Users/b/code/orders')
  expect(hire(crew, { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog`, protect, home }).member.root).toBe(`${OFFICE}/desks/backlog`)
  expect(hire(crew, { root: '/srv/code/orders', protect, home }).member.root).toBe('/srv/code/orders')
  expect(hire(crew, { root: '/Users/b/claude-crew-web', protect, home }).member.name).toBe('claude-crew-web')
  // Wherever the office and the tool are: no guessing from where they lie.
  expect(hire(crew, { root: '/Users/b/code/orders', office: '/srv/crew/shop', protect: ['/opt/tools/crew'], home }).member.name).toBe('orders')

  // A protected folder: equal, inside, above.
  expect(refusal(crew, { name: 'tool', root: PLUGIN, protect, home })).toBe('/Users/b/claude-crew overlaps /Users/b/claude-crew, which no member can own.')
  expect(refusal(crew, { name: 'tool', root: `${PLUGIN}/`, protect, home })).toBe('/Users/b/claude-crew overlaps /Users/b/claude-crew, which no member can own.')
  expect(refusal(crew, { name: 'tool', root: `${PLUGIN}/src/core`, protect, home })).toBe('/Users/b/claude-crew/src/core overlaps /Users/b/claude-crew, which no member can own.')
  expect(refusal(crew, { name: 'tool', root: `${PLUGIN}/src/..`, protect, home })).toMatch(/overlaps \/Users\/b\/claude-crew, which no member can own\.$/)
  expect(refusal(crew, { name: 'tool', root: '/opt/tools', protect: ['/opt/tools/crew'], home })).toBe('/opt/tools overlaps /opt/tools/crew, which no member can own.')
  expect(refusal(crew, { name: 'tool', root: '/opt/tools/crew/hooks', protect: ['/opt/tools/crew'], home })).toBe('/opt/tools/crew/hooks overlaps /opt/tools/crew, which no member can own.')
  expect(refusal(crew, { name: 'dot', root: `${HOME}/.claude`, protect, home })).toMatch(/which no member can own\.$/)
  expect(refusal(crew, { name: 'dot', root: `${HOME}/.claude/plugins/cache/x`, protect, home })).toMatch(/which no member can own\.$/)
  // Listed twice, it is still one folder.
  expect(refusal(crew, { name: 'tool', root: `${PLUGIN}/src`, office: '/srv/crew/shop', protect: [PLUGIN, `${PLUGIN}/`], home })).toMatch(/which no member can own\.$/)

  // The home folder itself, or a folder above it (the office is checked first when it lies below the root too).
  expect(refusal(crew, { name: 'home', root: HOME, protect, home })).toMatch(/overlaps the office/)
  expect(refusal(crew, { name: 'home', root: HOME, office: '/srv/crew/shop', protect: [], home })).toBe('/Users/b holds your home folder; a member owns one repo.')
  expect(refusal(crew, { name: 'home', root: '/Users', office: '/srv/crew/shop', protect: [], home })).toBe('/Users holds your home folder; a member owns one repo.')
  expect(refusal(crew, { name: 'home', root: '/', office: '/srv/crew/shop', protect: [], home })).toMatch(/overlaps the office/)
  // No home known: nothing to compare with.
  expect(hire(crew, { name: 'home', root: HOME, office: '/srv/crew/shop', protect: [] }).member.root).toBe(HOME)

  // Windows: another spelling of the same place is the same place.
  const win = [WIN_PLUGIN]

  expect(hire(crew, { root: 'C:\\Users\\b\\code\\orders', office: WIN_OFFICE, protect: win, home: WIN_HOME }).member.root).toBe('C:\\Users\\b\\code\\orders')
  expect(hire(crew, { root: 'D:\\code\\orders', office: WIN_OFFICE, protect: win, home: WIN_HOME }).member.root).toBe('D:\\code\\orders')
  expect(refusal(crew, { name: 'tool', root: 'c:/users/B/.claude/plugins/crew/hooks', office: WIN_OFFICE, protect: win, home: WIN_HOME })).toBe('c:/users/B/.claude/plugins/crew/hooks overlaps C:\\Users\\b\\.claude\\plugins\\crew, which no member can own.')
  expect(refusal(crew, { name: 'tool', root: 'C:\\Users\\b\\.claude', office: WIN_OFFICE, protect: win, home: WIN_HOME })).toMatch(/overlaps C:\\Users\\b\\\.claude\\plugins\\crew, which no member can own\.$/)
  expect(refusal(crew, { name: 'home', root: 'c:\\users\\b', office: 'D:\\crew\\shop', protect: win, home: WIN_HOME })).toMatch(/which no member can own\.$|holds your home folder/)

  // What is no folder protects nothing: a home the environment did not name, a relative path.
  expect(hire(crew, { root: '/Users/b/code/orders', protect: ['', '  ', 'claude-crew', '.'], home: '' }).member.name).toBe('orders')
  expect(hire(crew, { root: '/Users/b/code/orders', protect: [], home: 'b' }).member.name).toBe('orders')
  // Nothing of the call is written to.
  expect(hire(crew, { root: '/Users/b/code/orders', protect: frozen([PLUGIN, `${HOME}/.claude`]), home }).member.name).toBe('orders')
})

test('hiring refuses a session that is missing or already seated', () => {
  const crew = shop()

  expect(refusal(crew, { root: '/code/search', sessionId: '' })).toBe('A member needs a session id.')
  expect(refusal(crew, { root: '/code/search', sessionId: '   ' })).toBe('A member needs a session id.')
  expect(refusal(crew, { root: '/code/search', sessionId: SID_ORDERS })).toBe('That session already has a seat (orders).')
  expect(refusal(crew, { root: '/code/search', sessionId: 'manager-session' })).toBe('That session already has a seat (manager).')
})

test('firing a member', () => {
  const crew = shop()
  const after = crewFrom(removeMember(crew, 'orders'))

  expect(after.members.map(member => member.name)).toEqual(['backlog'])
  expect(crew.members.map(member => member.name)).toEqual(['orders', 'backlog'])
  // Its name and tag are on record.
  expect(after.retired).toEqual([{ name: 'orders', tag: 'or' }])
  expect(crew.retired).toEqual([])
  expect({ ...after, members: crew.members, retired: [] }).toEqual(crew)
  expect(removeMember(crew, 'payments')).toEqual({ error: 'No member named payments.' })
  expect(removeMember(crew, 'manager')).toEqual({ error: 'No member named manager.' })
  expect(removeMember(after, 'orders')).toEqual({ error: 'No member named orders.' })
  expect(isSeat(after, 'orders')).toBe(false)

  const none = crewFrom(removeMember(after, 'backlog'))

  expect(none.members).toEqual([])
  expect(none.retired).toEqual([{ name: 'orders', tag: 'or' }, { name: 'backlog', tag: 'ba' }])
  // The folder and the session are free again; the name and the tag are not (PROTOCOL 1 Names).
  expect(hire(after, { root: '/Users/b/code/orders', sessionId: SID_ORDERS }).member).toEqual({ name: 'orders-2', kind: 'service', root: '/Users/b/code/orders', sessionId: SID_ORDERS, tag: 'ord', hiredAt: 2000, started: false, paused: false, settings: {} })
})

test('setting overrides on a member', () => {
  const crew = shop()
  const set = crewFrom(setMember(crew, 'orders', { model: 'opus', effort: 'high' }))

  expect(memberOf(set, 'orders').settings).toEqual({ model: 'opus', effort: 'high' })
  expect(effective(set, memberOf(set, 'orders'))).toEqual({ ...SERVICE, model: 'opus', effort: 'high' })
  expect(memberOf(set, 'backlog')).toBe(memberOf(crew, 'backlog'))
  expect(memberOf(crew, 'orders').settings).toEqual({})

  // Later patches add to earlier ones; `default` removes an override; null is an override of its own.
  const more = crewFrom(setMember(set, 'orders', { effort: 'default', tools: 'Bash, Read ,Edit', servers: ['github'], autocompact: null }))

  expect(memberOf(more, 'orders').settings).toEqual({ model: 'opus', tools: 'Bash,Read,Edit', servers: ['github'], autocompact: null })

  // What it may do is joined id by id, and a list of names is taken whole.
  const pushing = crewFrom(setMember(crewFrom(setMember(more, 'orders', { may: { push: true } })), 'orders', { may: { pr: true, push: false }, servers: ['db', 'github'] }))

  expect(memberOf(pushing, 'orders').settings).toEqual({ model: 'opus', tools: 'Bash,Read,Edit', servers: ['db', 'github'], autocompact: null, may: { push: false, pr: true } })
  // `drop`: back to the start of its kind, for these alone.
  expect(memberOf(crewFrom(setMember(pushing, 'orders', { drop: ['push'] })), 'orders').settings.may).toEqual({ pr: true })
  expect('may' in memberOf(crewFrom(setMember(pushing, 'orders', { drop: ['push', 'pr'] })), 'orders').settings).toBe(false)
  // A new tool list says anew what the four permissions that are tools are; the others stay.
  expect(memberOf(crewFrom(setMember(crewFrom(setMember(pushing, 'orders', { may: { edit: false, web: true } })), 'orders', { tools: 'lean' })), 'orders').settings.may).toEqual({ push: false, pr: true })

  const back = crewFrom(setMember(pushing, 'orders', { model: 'default', tools: 'default', servers: 'default', autocompact: 'default', permissionMode: 'default', may: 'default' }))

  expect(memberOf(back, 'orders').settings).toEqual({})
  expect(memberOf(back, 'orders')).toEqual(memberOf(crew, 'orders'))

  const nulls = crewFrom(setMember(crew, 'orders', { model: null, effort: null, tools: null }))

  expect(memberOf(nulls, 'orders').settings).toEqual({ model: null, effort: null, tools: null })
  expect(memberOf(crewFrom(setMember(crew, 'backlog', { tools: 'lean', may: { settings: false }, permissionMode: 'acceptedits' })), 'backlog').settings).toEqual({ tools: LEAN_TOOLS, may: { settings: false }, permissionMode: 'acceptEdits' })
  expect(memberOf(crewFrom(setMember(crew, 'orders', { tools: 'full', autocompact: '1M' })), 'orders').settings).toEqual({ tools: null, autocompact: '1M' })

  // Pausing is not a setting: it leaves the overrides alone.
  const paused = crewFrom(setMember(set, 'orders', { paused: true }))

  expect(memberOf(paused, 'orders').paused).toBe(true)
  expect(memberOf(paused, 'orders').settings).toEqual({ model: 'opus', effort: 'high' })
  expect(memberOf(crewFrom(setMember(paused, 'orders', { model: 'haiku' })), 'orders').paused).toBe(true)
  expect(memberOf(crewFrom(setMember(paused, 'orders', { paused: false })), 'orders').paused).toBe(false)
  expect(crewFrom(setMember(crew, 'orders', {}))).toEqual(crew)
})

test('setting refuses an unknown member and values no flag could carry', () => {
  const crew = shop()

  expect(setMember(crew, 'payments', { model: 'opus' })).toEqual({ error: 'No member named payments.' })
  expect(setMember(crew, 'manager', { model: 'opus' })).toEqual({ error: 'No member named manager.' })
  expect(setMember(crew, 'orders', { effort: 'turbo' as unknown as Effort })).toEqual({ error: 'effort is one of low, medium, high, xhigh, max.' })
  expect(setMember(crew, 'orders', { effort: '' as unknown as Effort })).toEqual({ error: 'effort is one of low, medium, high, xhigh, max.' })
  expect(setMember(crew, 'orders', { model: 'opus please' })).toEqual({ error: 'model is one word, like sonnet or opus.' })
  expect(setMember(crew, 'orders', { model: '' })).toEqual({ error: 'model is one word, like sonnet or opus.' })
  expect(setMember(crew, 'orders', { model: '--dangerously-skip-permissions' })).toEqual({ error: 'model is one word, like sonnet or opus.' })
  expect(errorOf(setMember(crew, 'orders', { permissionMode: 'accept edits' }))).toMatch(/^permissionMode is one word/)
  expect(errorOf(setMember(crew, 'orders', { tools: 'Bash(rm -rf *)' }))).toMatch(/^tools is a comma list/)
  expect(errorOf(setMember(crew, 'orders', { tools: '' }))).toMatch(/^tools is a comma list/)
  expect(errorOf(setMember(crew, 'orders', { tools: 'none' }))).toMatch(/^tools is a comma list/)
  expect(errorOf(setMember(crew, 'orders', { autocompact: 'big' }))).toMatch(/^autocompact is auto or a token count/)
  expect(setMember(crew, 'orders', { servers: 'github' as unknown as string[] })).toEqual({ error: 'servers is a list of names.' })
  expect(setMember(crew, 'orders', { may: 'push' as unknown as Record<string, boolean> })).toEqual({ error: 'may is a list of permissions with yes or no.' })
  // A fired member has no settings.
  expect(setMember(crewFrom(removeMember(crew, 'orders')), 'orders', { model: 'opus' })).toEqual({ error: 'No member named orders.' })
  expect(setMember(crew, 'orders', { paused: 'default' as unknown as boolean })).toEqual({ error: 'paused is on or off.' })
  // One bad value refuses the whole patch.
  expect(setMember(crew, 'orders', { model: 'opus', effort: 'turbo' as unknown as Effort, paused: true })).toEqual({ error: 'effort is one of low, medium, high, xhigh, max.' })
  expect(memberOf(crew, 'orders').settings).toEqual({})

  for (const effort of EFFORTS) {
    expect(memberOf(crewFrom(setMember(crew, 'orders', { effort })), 'orders').settings).toEqual({ effort })
  }
})

test('commands: the words of /crew set become a patch', () => {
  expect(parseSet(['model=opus', 'effort=high'])).toEqual({ patch: { model: 'opus', effort: 'high' } })
  expect(parseSet(['model', 'opus', 'effort', 'high'])).toEqual({ patch: { model: 'opus', effort: 'high' } })
  expect(parseSet(['model=opus', 'effort', 'high', 'mcp=on'])).toEqual({ patch: { model: 'opus', effort: 'high', servers: ['*'] } })
  expect(parseSet(['paused=true'])).toEqual({ patch: { paused: true } })
  expect(parseSet(['pause', 'off'])).toEqual({ patch: { paused: false } })
  expect(parseSet(['tools=default'])).toEqual({ patch: { tools: 'default' } })
  // The three switches from before there was a catalog: on gives what `/crew allow` with that word gives, off shuts all it had stood for.
  expect(parseSet(['mcp=on'])).toEqual({ patch: { servers: ['*'] } })
  expect(parseSet(['mcp=off', 'userSettings=default'])).toEqual({ patch: { servers: [], drop: ['settings'] } })
  expect(parseSet(['user-settings=yes', 'MCP=No'])).toEqual({ patch: { may: { settings: true }, servers: [] } })
  expect(parseSet(['push=off'])).toEqual({ patch: { may: NO_REMOTE } })
  expect(parseSet(['push=on'])).toEqual({ patch: { may: { push: true } } })
  expect(parseSet(['push', 'yes'])).toEqual({ patch: { may: { push: true } } })
  expect(parseSet(['--push=default'])).toEqual({ patch: { drop: Object.keys(REMOTE) } })
  expect(parseSet(['user=on'])).toEqual({ patch: { may: { settings: true } } })
  expect(parseSet(['user=off'])).toEqual({ patch: { may: { settings: false } } })
  expect(parseSet(['user', 'default'])).toEqual({ patch: { drop: ['settings'] } })
  expect(parseSet(['push=on', 'user=on'])).toEqual({ patch: { may: { push: true, settings: true } } })
  expect(parseSet(['autocompact=150k'])).toEqual({ patch: { autocompact: '150k' } })
  expect(parseSet(['mode=acceptEdits'])).toEqual({ patch: { permissionMode: 'acceptEdits' } })
  expect(parseSet(['model=opus', 'effort=high', 'mode=acceptEdits', 'tools=default', 'mcp=on', 'push=off', 'user=on', 'autocompact=150k', 'paused=true'])).toEqual({
    patch: { model: 'opus', effort: 'high', permissionMode: 'acceptEdits', tools: 'default', servers: ['*'], may: { ...NO_REMOTE, settings: true }, autocompact: '150k', paused: true },
  })

  // Keys in any case and with dashes; a model keeps its case, an effort does not.
  expect(parseSet(['MODEL=Opus[1m]', 'Effort=HIGH'])).toEqual({ patch: { model: 'Opus[1m]', effort: 'high' } })
  expect(parseSet(['--model', 'claude-sonnet-4-5', '--effort=max'])).toEqual({ patch: { model: 'claude-sonnet-4-5', effort: 'max' } })

  // `default` drops the override, `none` leaves the flag out.
  expect(parseSet(['model=default', 'effort=default', 'autocompact=default', 'mode=default'])).toEqual({ patch: { model: 'default', effort: 'default', autocompact: 'default', permissionMode: 'default' } })
  expect(parseSet(['model=none', 'effort=none', 'autocompact=none'])).toEqual({ patch: { model: null, effort: null, autocompact: null } })

  expect(parseSet(['tools=lean'])).toEqual({ patch: { tools: LEAN_TOOLS } })
  expect(parseSet(['tools=full'])).toEqual({ patch: { tools: null } })
  expect(parseSet(['tools=Bash,Read,,Edit'])).toEqual({ patch: { tools: 'Bash,Read,Edit' } })
  expect(parseSet(['tools', 'Bash, Read'])).toEqual({ patch: { tools: 'Bash,Read' } })
  expect(parseSet(['mode=acceptedits'])).toEqual({ patch: { permissionMode: 'acceptEdits' } })
  expect(parseSet(['permission-mode', 'plan'])).toEqual({ patch: { permissionMode: 'plan' } })
  expect(parseSet(['permissionMode=someNewMode'])).toEqual({ patch: { permissionMode: 'someNewMode' } })
  expect(parseSet(['autocompact=auto'])).toEqual({ patch: { autocompact: 'auto' } })
  expect(parseSet(['compact=1M'])).toEqual({ patch: { autocompact: '1M' } })
  expect(parseSet(['autocompact', '150000'])).toEqual({ patch: { autocompact: '150000' } })

  // Named twice: the last one counts.
  expect(parseSet(['model=opus', 'model=haiku'])).toEqual({ patch: { model: 'haiku' } })
})

test('commands: words of /crew set that make no patch', () => {
  expect(parseSet([])).toEqual({ error: 'Nothing to set. Example: model=opus effort=high' })
  expect(parseSet(['speed=fast'])).toEqual({ error: 'Unknown setting "speed". Settings: model, effort, mode, tools, autocompact, limit, compactat, paused; of the manager: compactat, ask. What a member may do: /crew allow, /crew deny.' })
  expect(parseSet(['opus'])).toEqual({ error: 'Unknown setting "opus". Settings: model, effort, mode, tools, autocompact, limit, compactat, paused; of the manager: compactat, ask. What a member may do: /crew allow, /crew deny.' })
  expect(errorOf(parseSet(['constructor=x']))).toMatch(/^Unknown setting "constructor"/)
  expect(errorOf(parseSet(['=opus']))).toMatch(/^Unknown setting ""/)
  expect(parseSet(['model'])).toEqual({ error: 'model needs a value.' })
  expect(parseSet(['model='])).toEqual({ error: 'model needs a value.' })
  expect(parseSet(['model=opus', 'effort'])).toEqual({ error: 'effort needs a value.' })
  expect(parseSet(['mode', ' '])).toEqual({ error: 'permissionMode needs a value.' })
  expect(parseSet(['effort=turbo'])).toEqual({ error: 'effort is one of low, medium, high, xhigh, max.' })
  expect(parseSet(['model=opus', 'effort=turbo'])).toEqual({ error: 'effort is one of low, medium, high, xhigh, max.' })
  expect(parseSet(['model', 'opus now'])).toEqual({ error: 'model is one word, like sonnet or opus.' })
  expect(parseSet(['model=-p'])).toEqual({ error: 'model is one word, like sonnet or opus.' })
  expect(parseSet(['paused=maybe'])).toEqual({ error: 'paused is on or off.' })
  expect(parseSet(['paused=default'])).toEqual({ error: 'paused is on or off.' })
  expect(parseSet(['paused', 'model=opus'])).toEqual({ error: 'paused is on or off.' })
  expect(parseSet(['mcp=perhaps'])).toEqual({ error: 'mcp is on or off.' })
  expect(parseSet(['user=2'])).toEqual({ error: 'userSettings is on or off.' })
  expect(parseSet(['push=force'])).toEqual({ error: 'push is on or off.' })
  expect(parseSet(['push'])).toEqual({ error: 'push needs a value.' })
  expect(parseSet(['user'])).toEqual({ error: 'userSettings needs a value.' })
  expect(errorOf(parseSet(['tools=none']))).toMatch(/^tools is a comma list/)
  expect(errorOf(parseSet(['tools=Bash(git']))).toMatch(/^tools is a comma list/)
  expect(errorOf(parseSet(['autocompact=big']))).toMatch(/^autocompact is auto or a token count/)
})

test('a typed patch goes straight into setMember', () => {
  const crew = shop()
  const set = crewFrom(setMember(crew, 'orders', patchOf(['model=opus', 'effort=xhigh', 'mcp=on', 'push=on', 'user=on', 'paused=on'])))

  expect(memberOf(set, 'orders').settings).toEqual({ model: 'opus', effort: 'xhigh', servers: ['*'], may: { push: true, settings: true } })
  expect(memberOf(set, 'orders').paused).toBe(true)

  const back = crewFrom(setMember(set, 'orders', patchOf(['model=default', 'effort=default', 'mcp=default', 'push=default', 'user=default', 'paused=off'])))

  expect(memberOf(back, 'orders')).toEqual(memberOf(crew, 'orders'))
})

// ---------------------------------------------------------------------------------------------------------------
// Work items
// ---------------------------------------------------------------------------------------------------------------

test('work items open, close and carry a budget', () => {
  const crew = crewOf()
  const first = openWork(crew, '  Checkout \n with  coupons ', 3000)

  expect(first.work).toEqual({ id: 'W-1', title: 'Checkout with coupons', openedAt: 3000, closedAt: null, extraBudget: 0 })
  expect(first.crew.works).toEqual([first.work])
  expect(first.crew.nextWork).toBe(2)
  expect(crew.works).toEqual([])
  expect(crew.nextWork).toBe(1)

  const second = openWork(frozen(first.crew), 'Refunds', 3100)

  expect(second.work.id).toBe('W-2')
  expect(second.crew.works.map(work => work.id)).toEqual(['W-1', 'W-2'])
  expect(second.crew.nextWork).toBe(3)

  expect(workOf(second.crew, 'W-1')).toEqual(first.work)
  expect(workOf(second.crew, 'W-3')).toBeUndefined()
  expect(workOf(second.crew, 'w-1')).toBeUndefined()
  expect(workOf(second.crew, 'onboard')).toBeUndefined()
  expect(workOf(second.crew, 'day:2026-11-10')).toBeUndefined()

  const closed = crewFrom(closeWork(frozen(second.crew), 'W-1', 4000))

  expect(workOf(closed, 'W-1')).toEqual({ ...first.work, closedAt: 4000 })
  expect(workOf(closed, 'W-2')?.closedAt).toBeNull()
  expect(workOf(second.crew, 'W-1')?.closedAt).toBeNull()
  expect(closeWork(closed, 'W-1', 5000)).toEqual({ error: 'W-1 is already closed.' })
  expect(closeWork(closed, 'W-9', 5000)).toEqual({ error: 'No work item W-9.' })
  expect(closeWork(closed, 'onboard', 5000)).toEqual({ error: 'No work item onboard.' })
  // A closed number is never handed out again.
  expect(openWork(closed, 'Search', 6000).work.id).toBe('W-3')

  // A counter that fell behind the file (a hand edit) does not make a second W-2.
  expect(openWork({ ...second.crew, nextWork: 1 }, 'Search', 6000).work.id).toBe('W-3')
  expect(openWork({ ...second.crew, nextWork: 1 }, 'Search', 6000).crew.nextWork).toBe(4)
})

test('work items: the work of an envelope must be an open work item, or onboard', () => {
  const two = openWork(openWork(crewOf(), 'Checkout', 1).crew, 'Refunds', 2).crew
  const crew = crewFrom(closeWork(two, 'W-1', 3))

  expect(isOpenWork(two, 'W-1')).toBe(true)
  expect(isOpenWork(crew, 'W-1')).toBe(false)
  expect(isOpenWork(crew, 'W-2')).toBe(true)
  expect(isOpenWork(crew, 'onboard')).toBe(true)
  expect(isOpenWork(crewOf(), 'onboard')).toBe(true)
  // Never opened, another spelling, a scope that is no work, a name every object answers to.
  expect(isOpenWork(crew, 'W-3')).toBe(false)
  expect(isOpenWork(crew, 'w-2')).toBe(false)
  expect(isOpenWork(crew, 'Onboard')).toBe(false)
  expect(isOpenWork(crew, 'day:2026-11-10')).toBe(false)
  expect(isOpenWork(crew, '')).toBe(false)
  expect(isOpenWork(crew, 'constructor')).toBe(false)
  expect(isOpenWork(crewOf(), 'W-1')).toBe(false)
})

test('totals: the budget of a scope is workMessageBudget plus its extra', () => {
  const opened = openWork(openWork(crewOf(), 'Checkout', 1).crew, 'Refunds', 2).crew
  const raised: CrewFile = { ...opened, works: opened.works.map(work => (work.id === 'W-2' ? { ...work, extraBudget: 40 } : work)) }

  expect(budgetOf(raised, 'W-1')).toBe(80)
  expect(budgetOf(raised, 'W-2')).toBe(120)
  expect(budgetOf(raised, 'day:2026-11-10')).toBe(80)
  expect(budgetOf(raised, 'onboard')).toBe(80)
  expect(budgetOf(raised, 'W-404')).toBe(80)
  expect(budgetOf({ ...raised, policy: { ...raised.policy, workMessageBudget: 10 } }, 'W-2')).toBe(50)
  // A closed work item keeps its number: the pane still shows it.
  expect(budgetOf(crewFrom(closeWork(raised, 'W-2', 9)), 'W-2')).toBe(120)
})

test('totals: a day scope has the day extra, 0 by default, and no work\'s extra', () => {
  const opened = openWork(crewOf(), 'Checkout', 1).crew
  const worked = crewFrom(raiseBudget(opened, 'W-1', 40))

  expect(budgetOf(crewOf(), 'day:2026-11-10')).toBe(80)
  expect(budgetOf(worked, 'day:2026-11-10')).toBe(80)

  const day = crewFrom(raiseBudget(worked, 'day:2026-11-10', 25))

  // The extra is the crew's, not one day's: the scope of the next day has it too (a paused day hands its pause on).
  expect(budgetOf(day, 'day:2026-11-10')).toBe(105)
  expect(budgetOf(day, 'day:2026-11-11')).toBe(105)
  expect(budgetOf(day, 'day:1999-01-01')).toBe(105)
  expect(budgetOf(day, 'W-1')).toBe(120)
  expect(budgetOf(day, 'onboard')).toBe(80)
  expect(budgetOf(crewFrom(raiseBudget(day, 'day:2026-11-11', 5)), 'day:2026-11-12')).toBe(110)
  expect(budgetOf({ ...day, policy: { ...day.policy, workMessageBudget: 10 } }, 'day:2026-11-10')).toBe(35)
  // Raising it changed nothing else, and not the crew it was given.
  expect({ ...day, dayExtra: undefined }).toEqual(worked)
  expect(budgetOf(worked, 'day:2026-11-10')).toBe(80)
  // A work item cannot be called like a day scope, so the two never mix.
  expect(workOf(day, 'day:2026-11-10')).toBeUndefined()
})

test('totals: the boss raises the budget of a work item', () => {
  const two = openWork(openWork(crewOf(), 'Checkout', 1).crew, 'Refunds', 2).crew
  const once = crewFrom(raiseBudget(two, 'W-1', 40))
  const twice = crewFrom(raiseBudget(once, 'W-1', 15))

  expect(workOf(once, 'W-1')?.extraBudget).toBe(40)
  expect(workOf(twice, 'W-1')?.extraBudget).toBe(55)
  expect(budgetOf(twice, 'W-1')).toBe(135)
  expect(budgetOf(twice, 'W-2')).toBe(80)
  expect(workOf(twice, 'W-2')).toBe(workOf(two, 'W-2'))
  expect(workOf(two, 'W-1')?.extraBudget).toBe(0)
  expect({ ...twice, works: two.works }).toEqual(two)

  expect(raiseBudget(two, 'W-9', 40)).toEqual({ error: 'No work item W-9.' })
  expect(raiseBudget(two, 'w-1', 40)).toEqual({ error: 'No work item w-1.' })
  expect(raiseBudget(two, 'onboard', 40)).toEqual({ error: 'No work item onboard.' })
  expect(raiseBudget(two, '', 40)).toEqual({ error: 'No work item .' })
  expect(raiseBudget(crewFrom(closeWork(two, 'W-1', 5)), 'W-1', 40)).toEqual({ error: 'W-1 is closed.' })

  for (const extra of [0, -5, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(raiseBudget(two, 'W-1', extra)).toEqual({ error: 'The extra budget is a whole number above 0.' })
    expect(raiseBudget(two, 'day:2026-11-10', extra)).toEqual({ error: 'The extra budget is a whole number above 0.' })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// Launch flags: the exact argv, because the flag list is the head of the prompt cache key
// ---------------------------------------------------------------------------------------------------------------

/**
 * The launch of a member. The mark of its runs (`CREW_RUN` = its session id, src/io/procs.ts) is checked here once for
 * every launch and taken out, so the tests below read as the rest of the environment.
 */
function launch(crew: CrewFile, name: string, fresh: boolean): { argv: string[]; env: Record<string, string> } {
  const { argv, env } = launchArgv({ claude: ['claude'], crew, member: memberOf(crew, name), pluginRoot: PLUGIN, office: OFFICE, fresh })
  const { CREW_RUN: mark, ...rest } = env

  expect(mark).toBe(memberOf(crew, name).sessionId)

  return { argv, env: rest }
}

/** Nobody sits at a run: git and its credential manager ask nobody. */
const UNASKED = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
/** The variables of PROTOCOL 8 that make a push fail, written out: they are what git, gh and az read. */
const NO_PUSH = {
  GH_TOKEN: 'crew-no-push',
  AZURE_DEVOPS_EXT_PAT: 'crew-no-push',
  GIT_CONFIG_COUNT: '5',
  GIT_CONFIG_KEY_0: 'url.crew-no-push://blocked/.pushInsteadOf',
  GIT_CONFIG_VALUE_0: 'https://',
  GIT_CONFIG_KEY_1: 'url.crew-no-push://blocked/.pushInsteadOf',
  GIT_CONFIG_VALUE_1: 'http://',
  GIT_CONFIG_KEY_2: 'url.crew-no-push://blocked/.pushInsteadOf',
  GIT_CONFIG_VALUE_2: 'ssh://',
  GIT_CONFIG_KEY_3: 'url.crew-no-push://blocked/.pushInsteadOf',
  GIT_CONFIG_VALUE_3: 'git://',
  GIT_CONFIG_KEY_4: 'url.crew-no-push://blocked/.pushInsteadOf',
  GIT_CONFIG_VALUE_4: 'git@',
}

test('launch: a lean service member, first run', () => {
  expect(launch(shop(), 'orders', true)).toEqual({
    argv: [
      'claude',
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--session-id',
      '11111111-1111-4111-8111-111111111111',
      '-n',
      'shop-orders',
      '--model',
      'sonnet',
      '--effort',
      'medium',
      '--permission-mode',
      'auto',
      '--permission-prompts',
      'none',
      '--plugin-dir',
      '/Users/b/claude-crew',
      '--no-chrome',
      '--tools',
      'Bash,PowerShell,Read,Edit,Write,Glob,Grep',
      '--setting-sources',
      'project,local',
      '--strict-mcp-config',
      '--autocompact',
      '200k',
    ],
    env: {
      CREW_SEAT: 'orders',
      CREW_OFFICE: '/Users/b/crew/shop',
      CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000',
      ...UNASKED,
      ...NO_PUSH,
    },
  })
})

test('launch: a lean service member, later runs resume the same conversation', () => {
  const fresh = launch(shop(), 'orders', true).argv
  const resume = launch(shop(), 'orders', false).argv

  expect(resume).toEqual([
    'claude',
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--resume',
    '11111111-1111-4111-8111-111111111111',
    '-n',
    'shop-orders',
    '--model',
    'sonnet',
    '--effort',
    'medium',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--plugin-dir',
    '/Users/b/claude-crew',
    '--no-chrome',
    '--tools',
    'Bash,PowerShell,Read,Edit,Write,Glob,Grep',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--autocompact',
    '200k',
  ])
  // Only the one word differs between the first run and the rest.
  expect(resume.map((word, i) => (word === fresh[i] ? '' : word)).filter(word => word !== '')).toEqual(['--resume'])
  expect(resume).toHaveLength(fresh.length)
  expect(resume).not.toContain('--session-id')
  expect(fresh).not.toContain('--resume')
})

test('launch: a full custom member', () => {
  const expected = [
    'claude',
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--session-id',
    '22222222-2222-4222-8222-222222222222',
    '-n',
    'shop-backlog',
    '--model',
    'sonnet',
    '--effort',
    'medium',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--plugin-dir',
    '/Users/b/claude-crew',
    '--no-chrome',
    // The engine's whole set, less the messaging and scheduling tools, and less `Skill`: none is assigned.
    '--disallowedTools',
    'SendMessage,ListAgents,CronCreate,CronDelete,CronList,ScheduleWakeup,RemoteTrigger,PushNotification,Skill',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--autocompact',
    '200k',
  ]

  expect(launch(shop(), 'backlog', true)).toEqual({
    argv: expected,
    env: { CREW_SEAT: 'backlog', CREW_OFFICE: '/Users/b/crew/shop', CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000', ...UNASKED, ...NO_PUSH },
  })
  expect(launch(shop(), 'backlog', false).argv).toEqual(expected.map(word => (word === '--session-id' ? '--resume' : word)))

  expect(launch(shop(), 'backlog', true).argv).not.toContain('--tools')
})

test('launch: model and effort overrides', () => {
  const crew = crewFrom(setMember(shop(), 'orders', { model: 'opus', effort: 'xhigh' }))

  expect(launch(crew, 'orders', false).argv).toEqual([
    'claude',
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--resume',
    '11111111-1111-4111-8111-111111111111',
    '-n',
    'shop-orders',
    '--model',
    'opus',
    '--effort',
    'xhigh',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--plugin-dir',
    '/Users/b/claude-crew',
    '--no-chrome',
    '--tools',
    'Bash,PowerShell,Read,Edit,Write,Glob,Grep',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--autocompact',
    '200k',
  ])
  // The other member is not touched by it.
  expect(launch(crew, 'backlog', true)).toEqual(launch(shop(), 'backlog', true))
})

test('launch: model null leaves --model out', () => {
  const crew = crewFrom(setMember(shop(), 'orders', { model: null }))
  const { argv } = launch(crew, 'orders', false)

  expect(argv).toEqual([
    'claude',
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--resume',
    '11111111-1111-4111-8111-111111111111',
    '-n',
    'shop-orders',
    '--effort',
    'medium',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--plugin-dir',
    '/Users/b/claude-crew',
    '--no-chrome',
    '--tools',
    'Bash,PowerShell,Read,Edit,Write,Glob,Grep',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
    '--autocompact',
    '200k',
  ])
  expect(argv).not.toContain('--model')

  const bare = launch(crewFrom(setMember(shop(), 'orders', { model: null, effort: null, autocompact: null })), 'orders', true).argv

  expect(bare).toEqual([
    'claude',
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--session-id',
    '11111111-1111-4111-8111-111111111111',
    '-n',
    'shop-orders',
    '--permission-mode',
    'auto',
    '--permission-prompts',
    'none',
    '--plugin-dir',
    '/Users/b/claude-crew',
    '--no-chrome',
    '--tools',
    'Bash,PowerShell,Read,Edit,Write,Glob,Grep',
    '--setting-sources',
    'project,local',
    '--strict-mcp-config',
  ])
})

test('launch: the same settings give the identical flag list, run after run', () => {
  const crew = crewFrom(setMember(shop(), 'orders', { model: 'opus', effort: 'high' }))
  const first = launch(crew, 'orders', false)
  const second = launch(crew, 'orders', false)

  expect(second).toEqual(first)
  expect(JSON.stringify(second)).toBe(JSON.stringify(first))
  // Equal, but not one shared array: a caller may add to its own.
  expect(second.argv).not.toBe(first.argv)
  expect(second.env).not.toBe(first.env)

  // A crew file that went to disk and came back launches the same.
  const reread = normalizeCrew(JSON.parse(JSON.stringify(crew)))

  expect(reread === undefined ? undefined : launch(reread, 'orders', false)).toEqual(first)

  // Settings that arrive by another road but are the same settings: the same flags.
  const typed = crewFrom(setMember(shop(), 'orders', patchOf(['effort', 'HIGH', 'model=opus'])))

  expect(launch(typed, 'orders', false)).toEqual(first)

  // What a run changes on a member (started, paused, hiredAt, job) is no part of the flags.
  const later: CrewFile = { ...crew, members: crew.members.map(member => ({ ...member, started: true, paused: true, hiredAt: 9999, job: 'changed' })), works: openWork(crew, 'Checkout', 1).crew.works, nextWork: 7 }

  expect(launch(later, 'orders', false)).toEqual(first)

  // Nothing in the call is written to.
  const claude = frozen(['claude'])

  expect(launchArgv({ claude, crew, member: memberOf(crew, 'orders'), pluginRoot: PLUGIN, office: OFFICE, fresh: false })).toEqual({ argv: first.argv, env: { ...first.env, CREW_RUN: SID_ORDERS } })
  expect(claude).toEqual(['claude'])
})

test('launch: every member session starts without the browser integration, whatever its settings', () => {
  // Measured 2026-11-11 (design F11): with it on, a window wrote the member's whole conversation to the cache again at
  // every open and left about 12,000 tokens of browser tools in it. A `-p` run has it off anyway; the flag is the same list.
  const crews = [shop(), crewFrom(setMember(shop(), 'orders', { may: { settings: true }, servers: ['*'], tools: null }))]

  for (const crew of crews) {
    for (const name of ['orders', 'backlog']) {
      for (const fresh of [true, false]) {
        const { argv } = launch(crew, name, fresh)

        expect(argv.filter(word => word === '--no-chrome')).toEqual(['--no-chrome'])
        // Right after the mod's folder, before `--tools` (which takes every word up to the next flag).
        expect(argv[argv.indexOf('--plugin-dir') + 2]).toBe('--no-chrome')
      }
    }
  }
})

/** What a member with the engine's whole tool set does not get: what is the office's, and `Skill` while no skill is assigned. */
const FULL_SHUT = `${FULL_DISALLOWED},Skill`

test('launch: every other setting moves exactly its own flag', () => {
  const lean = launch(shop(), 'orders', false).argv
  const withPatch = (name: string, patch: MemberPatch): string[] => launch(crewFrom(setMember(shop(), name, patch)), name, false).argv
  const without = (argv: string[], ...words: string[]): string[] => argv.filter(word => !words.includes(word))

  expect(withPatch('orders', { may: { settings: true } })).toEqual(without(lean, '--setting-sources', 'project,local'))
  expect(withPatch('orders', { autocompact: null })).toEqual(without(lean, '--autocompact', '200k'))
  expect(withPatch('orders', { autocompact: '500k' })).toEqual(lean.map(word => (word === '200k' ? '500k' : word)))
  expect(withPatch('orders', { permissionMode: 'acceptEdits' })).toEqual(lean.map(word => (word === 'auto' ? 'acceptEdits' : word)))
  expect(withPatch('orders', { tools: 'Read,Grep' })).toEqual(lean.map(word => (word === LEAN_TOOLS ? 'Read,Grep' : word)))
  // The full tool set swaps --tools for the list of what stays off.
  expect(withPatch('orders', { tools: null })).toEqual(lean.flatMap(word => (word === '--tools' ? ['--disallowedTools'] : word === LEAN_TOOLS ? [FULL_SHUT] : [word])))

  const full = launch(shop(), 'backlog', false).argv
  const at = full.indexOf('--autocompact')

  expect(withPatch('backlog', { tools: 'lean' })).toEqual(full.flatMap(word => (word === '--disallowedTools' ? ['--tools'] : word === FULL_SHUT ? [LEAN_TOOLS] : [word])))
  expect(withPatch('backlog', { may: { settings: true } })).toEqual(without(full, '--setting-sources', 'project,local'))
  expect(full.slice(at - 3, at)).toEqual(['--setting-sources', 'project,local', '--strict-mcp-config'])

  // A change of the kind's defaults reaches every member of the kind that has no override.
  const cheaper: CrewFile = { ...shop(), defaults: { ...shop().defaults, service: { ...SERVICE_DEFAULTS, model: 'haiku' } } }

  expect(launch(cheaper, 'orders', false).argv).toEqual(lean.map(word => (word === 'sonnet' ? 'haiku' : word)))
  expect(launch(cheaper, 'backlog', false).argv).toEqual(full)

  // Settings built by hand with an empty string never put an empty word on the command line.
  const hollow: CrewFile = { ...shop(), defaults: { ...shop().defaults, service: { ...SERVICE_DEFAULTS, model: '', tools: '', autocompact: ' ', permissionMode: '' } } }
  const argv = launch(hollow, 'orders', false).argv

  expect(argv.filter(word => word.trim() === '')).toEqual([])
  expect(argv).toEqual(without(lean, '--model', 'sonnet', '--autocompact', '200k').flatMap(word => (word === '--tools' ? ['--disallowedTools'] : word === LEAN_TOOLS ? [FULL_SHUT] : [word])))
})

test('launch: an office on Windows tells git of long paths in every member session; elsewhere nothing is added', () => {
  const WIN = 'C:\\Users\\b\\crew\\shop'
  const envOf = (crew: CrewFile, office: string): Record<string, string> => launchArgv({ claude: ['claude'], crew, member: memberOf(crew, 'orders'), pluginRoot: PLUGIN, office, fresh: false }).env
  const pushing = crewFrom(setMember(shop(), 'orders', { may: REMOTE }))

  // Push to any branch: the one pair. Push off: counted in after the five rewrites.
  expect(Object.fromEntries(Object.entries(envOf(pushing, WIN)).filter(([name]) => name.startsWith('GIT_')))).toEqual({ GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.longpaths', GIT_CONFIG_VALUE_0: 'true' })
  expect(envOf(shop(), WIN)).toMatchObject({ ...NO_PUSH, GIT_CONFIG_COUNT: '6', GIT_CONFIG_KEY_5: 'core.longpaths', GIT_CONFIG_VALUE_5: 'true' })
  expect(Object.keys(envOf(pushing, OFFICE)).filter(name => name.startsWith('GIT_CONFIG'))).toEqual([])
  expect(envOf(shop(), OFFICE).GIT_CONFIG_COUNT).toBe('5')
})

test('launch: unless the member may push, the environment makes a push fail', () => {
  const base = { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000', ...UNASKED }
  const envOf = (patch: MemberPatch, name = 'orders'): Record<string, string> => launch(crewFrom(setMember(shop(), name, patch)), name, false).env

  // Off by default, for both kinds.
  expect(launch(shop(), 'orders', false).env).toEqual({ ...base, ...NO_PUSH })
  expect(launch(shop(), 'backlog', true).env).toEqual({ ...base, CREW_SEAT: 'backlog', ...NO_PUSH })
  expect(envOf({ may: NO_REMOTE })).toEqual({ ...base, ...NO_PUSH })

  // One rewrite per remote form (https://, http://, ssh://, git:// and scp-like git@), each sent to a scheme no
  // transport handles.
  const env = launch(shop(), 'orders', false).env
  const count = Number(env.GIT_CONFIG_COUNT)
  const pairs = [0, 1, 2, 3, 4].map(i => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]])

  expect(count).toBe(5)
  expect(pairs).toEqual([
    ['url.crew-no-push://blocked/.pushInsteadOf', 'https://'],
    ['url.crew-no-push://blocked/.pushInsteadOf', 'http://'],
    ['url.crew-no-push://blocked/.pushInsteadOf', 'ssh://'],
    ['url.crew-no-push://blocked/.pushInsteadOf', 'git://'],
    ['url.crew-no-push://blocked/.pushInsteadOf', 'git@'],
  ])
  expect(Object.keys(env).filter(name => name.startsWith('GIT_CONFIG_'))).toHaveLength(1 + 2 * count)
  // Only pushes are rewritten: no `insteadOf`, which would break fetch too.
  expect(Object.values(env).filter(value => /insteadof$/i.test(value) && !value.endsWith('.pushInsteadOf'))).toEqual([])
  expect(env.GIT_TERMINAL_PROMPT).toBe('0')
  expect(env.GH_TOKEN).toBe('crew-no-push')

  expect(env.AZURE_DEVOPS_EXT_PAT).toBe('crew-no-push')

  // A member that may do all of the remote side gets none of them.
  expect(envOf({ may: REMOTE })).toEqual(base)
  expect(envOf({ may: REMOTE }, 'backlog')).toEqual({ ...base, CREW_SEAT: 'backlog' })
  expect(launch(crewFrom(setMember(crewFrom(setMember(shop(), 'orders', { may: REMOTE })), 'orders', { may: 'default' })), 'orders', false).env).toEqual({ ...base, ...NO_PUSH })

  // Its own branches only: pushes go through, and one that names no branch (inside a script, where the guard does not
  // see it) fails. The login is open to it, as it is to a member that may do any one thing on the remote side.
  expect(envOf({ may: { push: true } })).toEqual({ ...base, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'push.default', GIT_CONFIG_VALUE_0: 'nothing' })
  expect(envOf(patchOf(['push=on']))).toEqual(envOf({ may: { push: true } }))
  const { GH_TOKEN: _gh, AZURE_DEVOPS_EXT_PAT: _az, ...pairsOnly } = NO_PUSH

  for (const id of ['read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin'] as const) expect(envOf({ may: { [id]: true } })).toEqual({ ...base, ...pairsOnly })

  // What has nothing to do with the remote side leaves it shut.
  expect(envOf({ may: { web: true, agents: true, settings: true }, servers: ['github'] })).toEqual({ ...base, ...NO_PUSH })

  // The kind's default reaches every member of the kind without an override of its own.
  const open: CrewFile = { ...shop(), defaults: { ...shop().defaults, service: { ...SERVICE_DEFAULTS, may: REMOTE } } }

  expect(launch(open, 'orders', false).env).toEqual(base)
  expect(launch(open, 'backlog', false).env).toEqual({ ...base, CREW_SEAT: 'backlog', ...NO_PUSH })
  expect(launch(crewFrom(setMember(open, 'orders', { may: NO_REMOTE })), 'orders', false).env).toEqual({ ...base, ...NO_PUSH })

  // It is in the environment only: the flag list, the head of the prompt cache key, is the same either way.
  expect(launch(crewFrom(setMember(shop(), 'orders', { may: REMOTE })), 'orders', false).argv).toEqual(launch(shop(), 'orders', false).argv)
  // Every value is a string a process environment can hold, and nothing in it is free text.
  for (const [name, value] of Object.entries(env)) {
    expect(typeof value).toBe('string')
    expect(name).toMatch(/^[A-Z][A-Z0-9_]*$/)
    expect(value).not.toMatch(/\s/)
  }
})

test('launch: no free text in argv', () => {
  const crew = crewFrom(setMember(shop(), 'backlog', { model: 'opus[1m]', effort: 'max', tools: 'Bash, Read', autocompact: '1M', permissionMode: 'acceptedits' }))

  // The job, the title of a work item and the service document are text; none of it is on the command line.
  for (const name of ['orders', 'backlog']) {
    for (const word of launch(openWork(crew, 'Checkout with coupons', 1).crew, name, true).argv) {
      expect(word).not.toMatch(/\s/)
      expect(word).not.toBe('')
    }

    expect(launch(crew, name, true).argv.join(' ')).not.toMatch(/Keep the product backlog|SERVICE\.md/)
  }
})

test('launch: Windows paths and a two-word executable pass through as they are', () => {
  const crew = hire(crewOf('Shop'), { name: 'pay', root: 'C:\\code\\Payments', office: WIN_OFFICE, sessionId: SID_ORDERS }).crew
  const claude = ['C:\\Program Files\\nodejs\\node.exe', 'C:\\Users\\b\\.local\\bin\\claude.js']
  const { argv, env } = launchArgv({ claude, crew, member: memberOf(crew, 'pay'), pluginRoot: 'C:\\Users\\Ada K\\claude-crew', office: WIN_OFFICE, fresh: true })

  expect(argv.slice(0, 3)).toEqual(['C:\\Program Files\\nodejs\\node.exe', 'C:\\Users\\b\\.local\\bin\\claude.js', '-p'])
  expect(argv[argv.indexOf('--plugin-dir') + 1]).toBe('C:\\Users\\Ada K\\claude-crew')
  expect(argv[argv.indexOf('-n') + 1]).toBe('Shop-pay')
  expect(argv[argv.indexOf('--session-id') + 1]).toBe(SID_ORDERS)
  // An office on Windows: one pair more, which tells git of long paths.
  expect(env).toEqual({ CREW_SEAT: 'pay', CREW_OFFICE: 'C:\\Users\\b\\crew\\shop', CREW_RUN: SID_ORDERS, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000', ...UNASKED, ...NO_PUSH, GIT_CONFIG_COUNT: '6', GIT_CONFIG_KEY_5: 'core.longpaths', GIT_CONFIG_VALUE_5: 'true' })
  // The member's root is the child's cwd, never an argument.
  expect(argv).not.toContain('C:\\code\\Payments')
  expect(launchArgv({ claude: [], crew, member: memberOf(crew, 'pay'), pluginRoot: PLUGIN, office: WIN_OFFICE, fresh: true }).argv[0]).toBe('-p')
})

// ---------------------------------------------------------------------------------------------------------------
// claude agents --json
// ---------------------------------------------------------------------------------------------------------------

test('rows of claude agents --json', () => {
  const stdout = JSON.stringify([
    { pid: 63869, cwd: '/Users/b', kind: 'interactive', startedAt: 1762732800000, sessionId: 'ab000000-0000-4000-8000-000000000001', name: 'shop-orders', status: 'idle' },
    { id: 'ab000000', cwd: '/Users/b/code', kind: 'background', startedAt: 1762732800000, sessionId: 'ab000000-0000-4000-8000-000000000002', state: 'blocked' },
    { pid: 70001, cwd: '/Users/b', kind: 'interactive', startedAt: 1762732800000 },
    { sessionId: 5, kind: 'interactive' },
    { sessionId: '', kind: 'interactive' },
    { sessionId: 'ab000000-0000-4000-8000-000000000003', kind: 7, pid: '12', name: null, status: ['idle'] },
    'row',
    null,
    ['ab000000-0000-4000-8000-000000000004'],
  ])

  expect(parseAgents(stdout)).toEqual([
    { sessionId: 'ab000000-0000-4000-8000-000000000001', kind: 'interactive', pid: 63869, name: 'shop-orders', status: 'idle' },
    { sessionId: 'ab000000-0000-4000-8000-000000000002', kind: 'background' },
    { sessionId: 'ab000000-0000-4000-8000-000000000003', kind: '' },
  ])
  // Nobody is live: an empty list, which is not the same as no answer.
  expect(parseAgents('[]')).toEqual([])
  expect(parseAgents(' [ ] \n')).toEqual([])
  expect(parseAgents('[null, 7, "x", {}]')).toEqual([])
  expect(parseAgents('\uFEFF[{"sessionId":"a","kind":"interactive"}]\r\n')).toEqual([{ sessionId: 'a', kind: 'interactive' }])
  // The same session listed twice stays listed twice: that is how a member opened by hand sees a hosted run of its seat.
  expect(parseAgents('[{"sessionId":"a","kind":"interactive"},{"sessionId":"a","kind":"background"}]')?.map(row => row.sessionId)).toEqual(['a', 'a'])
  // A warning line in front of the array does not hide it.
  expect(parseAgents('warning: daemon [not] running\n[{"sessionId":"a","kind":"interactive","pid":1}]\n')).toEqual([{ sessionId: 'a', kind: 'interactive', pid: 1 }])
  expect(parseAgents('warning: one\r\nwarning: two\r\n\r\n  [\r\n  {"sessionId":"a","kind":"interactive"}\r\n]\r\n')).toEqual([{ sessionId: 'a', kind: 'interactive' }])
  expect(parseAgents('warning: nobody\n[]\n')).toEqual([])
})

test('member runs: an unreadable liveness check is undefined, never an empty list', () => {
  // `[]` would say "nobody is live" and let the office start a run on a session that is open elsewhere.
  expect(parseAgents('')).toBeUndefined()
  expect(parseAgents('   \n')).toBeUndefined()
  expect(parseAgents('No active sessions.')).toBeUndefined()
  expect(parseAgents('{"sessionId":"a","kind":"interactive"}')).toBeUndefined()
  // An array inside something else is not the list: a wrapped, cut-off or re-shaped answer says nothing.
  expect(parseAgents('{"agents":[{"sessionId":"a"}]}')).toBeUndefined()
  expect(parseAgents('{"agents":[{"sessionId":"a"}]')).toBeUndefined()
  expect(parseAgents('{\n"agents":\n[{"sessionId":"a"}]\n}')).toBeUndefined()
  expect(parseAgents('warning: x [{"sessionId":"a"}]')).toBeUndefined()
  expect(parseAgents('warning: x\n[{"sessionId":"a"}]\nerror: cut off')).toBeUndefined()
  expect(parseAgents('warning: x\n[{"sessionId":"a"},')).toBeUndefined()
  expect(parseAgents('[{"sessionId":"a"')).toBeUndefined()
  expect(parseAgents('[{"sessionId":"a"},')).toBeUndefined()
  expect(parseAgents('error: unknown command [agents]')).toBeUndefined()
  expect(parseAgents('error: unknown option \'--json\'')).toBeUndefined()
  expect(parseAgents('null')).toBeUndefined()
  expect(parseAgents('true')).toBeUndefined()
  expect(parseAgents('7')).toBeUndefined()
  expect(parseAgents('"[]"')).toBeUndefined()
  expect(parseAgents(']] [[')).toBeUndefined()
  expect(parseAgents('['.repeat(50))).toBeUndefined()
})

// ---------------------------------------------------------------------------------------------------------------
// A stored product name that is no product name (a hand edit of crew.json)
// ---------------------------------------------------------------------------------------------------------------

test('names: a stored product name that is no valid name is read as its safe form, and the file stays a crew', () => {
  const productOf = (product: unknown): string | undefined => normalizeCrew({ v: 1, product })?.product

  expect(productOf('My Shop')).toBe('my-shop')
  expect(productOf('Shop')).toBe('shop')
  expect(productOf('shop_2')).toBe('shop-2')
  expect(productOf('  The  Shop!  ')).toBe('the-shop')
  expect(productOf('Ünïcode shop')).toBe('n-code-shop')
  // 24 chars at most, and no dash left at the cut.
  expect(productOf('a'.repeat(30))).toBe('a'.repeat(24))
  expect(productOf('shop --dangerously-skip-permissions')).toBe('shop-dangerously-skip-pe')
  expect(productOf(`${'a'.repeat(23)}-b`)).toBe('a'.repeat(23))
  // Nothing of a name is left: still a crew, under a name that is one.
  expect(productOf('!!!')).toBe('x')
  expect(productOf('日本')).toBe('x')
  // A name Windows keeps for itself cannot be the folder `<home>/crew/<product>`.
  expect(productOf('con')).toBe('con-x')
  expect(productOf('NUL')).toBe('nul-x')
  expect(productOf('Lpt1')).toBe('lpt1-x')

  for (const stored of ['My Shop', 'shop_2', 'a'.repeat(30), 'con', 'NUL', 'shop --dangerously-skip-permissions']) expect(productNameError(productOf(stored) ?? ''), stored).toBeUndefined()
})

test('names: a stored product name that is valid is kept as it is', () => {
  for (const fine of ['shop', 'ab', 'shop-2', 'a'.repeat(24), 'orders', 'console']) expect(normalizeCrew({ v: 1, product: fine })?.product).toBe(fine)

  // Written with spaces around it, it is the name.
  expect(normalizeCrew({ v: 1, product: ' shop\n' })?.product).toBe('shop')
})

test('names: a stored product name is never a path and never an argv flag (it is a store key and part of `-n <product>-<seat>`)', () => {
  for (const stored of ['../../etc/passwd', 'shop/../../crew', 'C:\\Users\\b', '--resume', '-p', 'shop orders', 'shop\n--model opus', '~', '$HOME', '%USERPROFILE%', 'crew:shop']) {
    const product = normalizeCrew({ v: 1, product: stored })?.product ?? ''

    expect(product, stored).toBe(safeName(stored))
    expect(product, stored).toMatch(/^[a-z0-9][a-z0-9-]{0,23}$/)
  }

  expect(normalizeCrew({ v: 1, product: '--resume' })?.product).toBe('resume')
  expect(normalizeCrew({ v: 1, product: '../../etc/passwd' })?.product).toBe('etc-passwd')
})

test('names: the rest of a crew file whose product name was unsafe is read as usual, and its runs are named by the safe form', () => {
  const crew = normalizeCrew(
    {
      v: 1,
      product: 'My Shop',
      manager: { sessionId: 'manager-session', readRepos: true },
      members: [{ name: 'orders', kind: 'service', root: '/code/orders', sessionId: SID_ORDERS, tag: 'or', started: true }],
      works: [{ id: 'W-1', title: 'checkout', openedAt: 5, closedAt: null, extraBudget: 0 }],
      nextWork: 2,
    },
    OFFICE,
  )

  expect(crew?.product).toBe('my-shop')
  expect(crew?.manager).toEqual({ sessionId: 'manager-session', readRepos: true })
  expect(crew?.members.map(member => member.name)).toEqual(['orders'])
  expect(crew?.works.map(work => work.id)).toEqual(['W-1'])

  const orders = crew?.members[0]

  if (crew === undefined || orders === undefined) throw new Error('not a crew')

  const { argv } = launchArgv({ claude: ['claude'], crew, member: orders, pluginRoot: PLUGIN, office: OFFICE, fresh: false })

  expect(argv[argv.indexOf('-n') + 1]).toBe('my-shop-orders')
  // Read again (the office writes the file back), the name stays what it was read as.
  expect(normalizeCrew(JSON.parse(JSON.stringify(crew)), OFFICE)).toEqual(crew)
})

test('names: the words no product can be named are still read: the file names a crew that exists', () => {
  // A crew file is not refused for its name: the team it holds has conversations, and the boss could not open it to fix it.
  for (const name of RESERVED_NAMES) expect(normalizeCrew({ v: 1, product: name })?.product, name).toBe(safeName(name))

  // A product name that is empty, or no text at all, names nothing: that is no crew file.
  expect(normalizeCrew({ v: 1, product: '' })).toBeUndefined()
  expect(normalizeCrew({ v: 1, product: ' \n ' })).toBeUndefined()
  expect(normalizeCrew({ v: 1, product: ['shop'] })).toBeUndefined()
})

// ---------------------------------------------------------------------------------------------------------------
// The settings a seat's cache depends on (G1), and the boss's own prices (G4)
// ---------------------------------------------------------------------------------------------------------------

test('launchKey: the same settings give the same key, and a change of the model, the effort, the tools, MCP or the user settings gives another', () => {
  const base = launchKey(SERVICE_DEFAULTS)

  expect(base).toBe(`sonnet|medium|${LEAN_TOOLS}||||s${START_STAMP}`)
  expect(launchKey({ ...SERVICE_DEFAULTS })).toBe(base)
  // A member with the engine's whole set and no skill: `Skill` is not offered.
  expect(launchKey(CUSTOM_DEFAULTS)).toBe(`sonnet|medium|-Skill||||s${START_STAMP}`)

  const changed = [launchKey({ ...SERVICE_DEFAULTS, model: 'opus' }), launchKey({ ...SERVICE_DEFAULTS, effort: 'high' }), launchKey({ ...SERVICE_DEFAULTS, tools: 'Bash,Read' }), launchKey({ ...SERVICE_DEFAULTS, servers: ['github'] }), launchKey({ ...SERVICE_DEFAULTS, may: { settings: true } }), launchKey({ ...SERVICE_DEFAULTS, may: { web: true } }), launchKey({ ...SERVICE_DEFAULTS, skills: ['deploy'] }), launchKey({ ...SERVICE_DEFAULTS, skills: ['deploy', 'ux'] }), launchKey({ ...SERVICE_DEFAULTS, plugins: ['deploy'] })]

  // A second skill moves nothing: the tool list is the same, and its name is told at the end of the conversation.
  expect(new Set([base, ...changed]).size).toBe(9)
  // A key is never the empty text the books keep for a seat that has not run.
  expect(launchKey({ ...SERVICE_DEFAULTS, model: null, effort: null, tools: null })).toBe(`||-Skill||||s${START_STAMP}`)
})

test('launchKey: what does not reach the start of a request does not move the key (the limit, when it is compacted, push, the permission mode)', () => {
  const base = launchKey(SERVICE_DEFAULTS)

  expect(launchKey({ ...SERVICE_DEFAULTS, limit: 5, compactAt: 40, may: REMOTE, autocompact: '100k', permissionMode: 'acceptEdits' })).toBe(base)
  // A value the argv leaves out is the same as none.
  expect(launchKey({ ...SERVICE_DEFAULTS, model: '  ' })).toBe(launchKey({ ...SERVICE_DEFAULTS, model: null }))
})

test('launchKey: it follows the member’s effective settings, its own over the defaults of its kind', () => {
  const made = addMember(crewOf(), { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE, protect: [PLUGIN], home: HOME, sessionId: SID_ORDERS, now: 2000 })

  if ('error' in made) throw new Error(made.error)

  const set = setMember(made.crew, 'orders', { model: 'haiku' })

  if ('error' in set) throw new Error(set.error)

  const orders = findMember(set, 'orders')

  if (orders === undefined) throw new Error('no member')

  expect(launchKey(effective(made.crew, made.member))).toBe(`sonnet|medium|${LEAN_TOOLS}||||s${START_STAMP}`)
  expect(launchKey(effective(set, orders))).toBe(`haiku|medium|${LEAN_TOOLS}||||s${START_STAMP}`)
})

test('crew.json `prices`: a map of model id to four rates is kept through a read; a crew without one has none', () => {
  const prices = { 'claude-sonnet-5': { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 }, 'my-own-model': { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 } }
  const read = normalizeCrew({ ...JSON.parse(JSON.stringify(newCrew('shop', 'm', 1))), prices })

  expect(read?.prices).toEqual(prices)
  // Read again, as the office does after it wrote the file back.
  expect(normalizeCrew(JSON.parse(JSON.stringify(read)))).toEqual(read)
  expect(normalizeCrew(JSON.parse(JSON.stringify(newCrew('shop', 'm', 1)))) !== undefined && 'prices' in (normalizeCrew(JSON.parse(JSON.stringify(newCrew('shop', 'm', 1)))) ?? {})).toBe(false)
})

test('crew.json `prices`: an entry counts only whole; one that lacks a rate, or names one below zero or one that is no number, is left out', () => {
  const whole = { input: 3, cacheWrite: 6, cacheRead: 0.3, output: 15 }
  const read = normalizeCrew({
    v: 1,
    product: 'shop',
    prices: {
      ' claude-sonnet-5 ': { ...whole, note: 'list price' },
      'no-write': { input: 3, cacheRead: 0.3, output: 15 },
      negative: { ...whole, cacheRead: -1 },
      text: { ...whole, output: '15' },
      infinite: { ...whole, input: Number.POSITIVE_INFINITY },
      list: [3, 6, 0.3, 15],
      '': whole,
      constructor: whole,
    },
  })

  // The name is trimmed, what is no rate is dropped, and a name every object answers to is a key like any other.
  expect(read?.prices).toEqual({ 'claude-sonnet-5': whole, constructor: whole })
  expect(Object.hasOwn(read?.prices ?? {}, 'constructor')).toBe(true)

  for (const prices of [undefined, null, 'none', 7, [], {}, { broken: {} }]) expect('prices' in (normalizeCrew({ v: 1, product: 'shop', prices }) ?? {}), JSON.stringify(prices)).toBe(false)
})

// ---------------------------------------------------------------------------------------------------------------
// The tools a member is started with, and what the office laid ready for it (PROTOCOL 19)
// ---------------------------------------------------------------------------------------------------------------

test('tools: a member gets those of what it may do, and `Skill` only with a skill or a plugin', () => {
  const lean = LEAN_TOOLS.split(',')

  expect(toolsOf(SERVICE_DEFAULTS)).toEqual({ only: lean })
  expect(toolsOf({ ...SERVICE_DEFAULTS, may: { web: true } })).toEqual({ only: [...lean, 'WebSearch', 'WebFetch'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, may: { agents: true } })).toEqual({ only: [...lean, 'Agent'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, may: { run: false } })).toEqual({ only: ['Read', 'Edit', 'Write', 'Glob', 'Grep'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, may: { run: false, edit: false } })).toEqual({ only: ['Read', 'Glob', 'Grep'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, skills: ['deploy'] })).toEqual({ only: [...lean, 'Skill'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, plugins: ['manual@official'] })).toEqual({ only: [...lean, 'Skill'] })
  // The remote side is no matter of tools, nor is a server.
  expect(toolsOf({ ...SERVICE_DEFAULTS, may: REMOTE, servers: ['github'] })).toEqual({ only: lean })

  // A list by hand stays as it is: what it does not hold is not given by it. One's own word adds to it.
  expect(toolsOf({ ...SERVICE_DEFAULTS, tools: 'Read,Glob,Grep' })).toEqual({ only: ['Read', 'Glob', 'Grep'] })
  expect(toolsOf({ ...SERVICE_DEFAULTS, tools: 'Read,Glob,Grep', may: { run: true } })).toEqual({ only: ['Read', 'Glob', 'Grep', 'Bash', 'PowerShell'] })
  // `Skill` in a list by hand assigns no skill.
  expect(toolsOf({ ...SERVICE_DEFAULTS, tools: 'Read,Skill' })).toEqual({ only: ['Read'] })

  // The engine's whole set, less what it may not.
  const shut = FULL_DISALLOWED.split(',')

  expect(toolsOf(CUSTOM_DEFAULTS)).toEqual({ without: [...shut, 'Skill'] })
  expect(toolsOf({ ...CUSTOM_DEFAULTS, skills: ['deploy'] })).toEqual({ without: shut })
  expect(toolsOf({ ...CUSTOM_DEFAULTS, may: { web: false, agents: false } })).toEqual({ without: [...shut, 'WebSearch', 'WebFetch', 'Agent', 'Workflow', 'Task', 'Skill'] })
})

test('launch: what the office laid ready is named by its files, for a run and for a window alike', () => {
  const crew = crewFrom(setMember(shop(), 'orders', { skills: ['deploy'], servers: ['github'], plugins: ['manual@official'] }))
  const kit = { file: `${OFFICE}/.crew/kit/orders.json`, settings: `${OFFICE}/.crew/kit/orders.settings.json`, servers: `${HOME}/.claude.json`, strict: false }
  const input = { claude: ['claude'], crew, member: memberOf(crew, 'orders'), pluginRoot: PLUGIN, office: OFFICE, fresh: false }
  const run = launchArgv({ ...input, kit })
  const at = run.argv.indexOf('--mcp-config')

  expect(run.argv.slice(at, at + 4)).toEqual(['--mcp-config', kit.servers, '--settings', kit.settings])
  expect(run.argv).not.toContain('--strict-mcp-config')
  expect(run.env.CREW_KIT).toBe(kit.file)
  // Only servers of the boss's own: nothing else is looked at.
  expect(launchArgv({ ...input, kit: { ...kit, strict: true } }).argv).toContain('--strict-mcp-config')
  // Nothing laid ready: no server is started, whatever is assigned.
  expect(launchArgv(input).argv).toContain('--strict-mcp-config')
  expect(launchArgv(input).env.CREW_KIT).toBeUndefined()

  // `--mcp-config` takes every word up to the next flag, so one follows it.
  expect(run.argv[at + 2]).toMatch(/^--/)

  const window = windowArgv({ ...input, kit })

  expect(window.argv).toContain(kit.servers)
  expect(window.argv.filter(word => word === '--settings')).toEqual(['--settings'])
  expect(window.env.CREW_KIT).toBe(kit.file)
  expect(window.argv).toContain(kit.settings)
})

test('a window that may push lets git ask the boss, who sits there; one that may not asks nobody', () => {
  const crew = crewFrom(setMember(shop(), 'orders', { may: { push: true } }))
  const envOf = (team: CrewFile): Record<string, string> => windowArgv({ claude: ['claude'], crew: team, member: memberOf(team, 'orders'), pluginRoot: PLUGIN, office: OFFICE }).env

  expect(envOf(crew)).toEqual({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'push.default', GIT_CONFIG_VALUE_0: 'nothing' })
  expect(envOf(shop())).toEqual({ ...UNASKED, ...NO_PUSH })
})

test('`ask` stands beside the patch: the manager’s own switch; `default` is on, as a crew starts', () => {
  expect(parseSet(['ask=on'])).toEqual({ patch: {}, ask: true })
  expect(parseSet(['ask', 'off'])).toEqual({ patch: {}, ask: false })
  expect(parseSet(['ask=default'])).toEqual({ patch: {}, ask: true })
  expect(parseSet(['ask=off', 'compactat=40'])).toEqual({ patch: { compactAt: 40 }, ask: false })
  expect(parseSet(['ask=maybe'])).toEqual({ error: 'ask is on or off.' })
  expect(parseSet(['ask'])).toEqual({ error: 'ask needs a value.' })
})

test('`crew.manager.ask` is in the file only where it is off; what cannot be read there is on: a brake with a wrong value holds', () => {
  const crew = shop()
  const read = (ask: unknown): unknown => normalizeCrew({ ...crew, manager: { ...crew.manager, ask } })?.manager

  expect('ask' in crew.manager).toBe(false)
  expect(setAsk(crew, false).manager).toEqual({ ...crew.manager, ask: false })
  expect(setAsk(setAsk(crew, false), true)).toEqual(crew)
  for (const off of [false, 'off', ' OFF ', 'no', 'false', '0']) expect([off, read(off)]).toEqual([off, { ...crew.manager, ask: false }])
  for (const on of [undefined, null, true, 'on', 'yes', 'default', 'of', 'never', '', 0, 1, {}, [false]]) expect([on, read(on)]).toEqual([on, crew.manager])
  // The other settings of the seat stay, whichever is changed.
  const full = setAsk({ ...crew, manager: { ...crew.manager, limit: 5, compactAt: 40 } }, false)

  expect(normalizeCrew(JSON.parse(JSON.stringify(full)))?.manager).toEqual({ ...crew.manager, limit: 5, compactAt: 40, ask: false })

  const off = setAsk(crew, false)
  const limited = setLimit(off, 'manager', '7')
  const compacted = setCompactAt(off, 'manager', '50')

  expect('crew' in limited && limited.crew.manager).toEqual({ ...crew.manager, limit: 7, ask: false })
  expect('manager' in compacted && compacted.manager).toEqual({ ...crew.manager, compactAt: 50, ask: false })
})
