import { describe, expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { addMember, newCrew, openWork, productNameError } from '../src/core/config'
import type { CrewFile } from '../src/core/types'
import { defaultOffice, initOffice, openOffice } from '../src/host/setup'
import { loadCrew, lookupCrew, lookupSeat, officePaths, saveCrew } from '../src/io/office'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// `/crew init <product> [folder]` and `/crew open <product|folder>` (PROTOCOL 1, PROTOCOL 10), on a machine in memory.

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const PLUGIN = '/Users/b/tools/crew'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
/** Three manager sessions: the one that makes the office and two that come later. */
const SID_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_B = 'bbbbbbbb-0000-4000-8000-000000000002'
const SID_C = 'cccccccc-0000-4000-8000-000000000003'
const PATHS = officePaths(OFFICE)

/**
 * The kit's `test` has no `todo`. A case that another file has to make true is named with it, beside a comment that
 * says what is wrong and where; it is not run.
 */
const todo = (_name: string, _body?: TestBody): void => undefined

/** The machine of the tests; `home: null` is one whose environment names no home folder. */
function machine(home: string | null = HOME): FakeSys {
  return fakeSys(home === null ? { now: NOON } : { now: NOON, home })
}

async function crewAt(sys: FakeSys, office: string): Promise<CrewFile> {
  const got = await loadCrew(sys, office)

  if (got.state !== 'ok') throw new Error(`no crew at ${office}: ${got.state}`)

  return got.crew
}

/**
 * Makes an office one of before the `manager` folder (design E22): the session that opens it takes it, wherever that
 * session started. The office with the folder is tests/launcher.test.ts.
 */
function ofBefore(sys: FakeSys, office: string): void {
  for (const path of [...sys.files.keys()]) if (path.endsWith('.keep') && path.startsWith(office)) sys.files.delete(path)
}

/** A machine with the shop's office on it, made by session A. */
async function shop(): Promise<FakeSys> {
  const sys = machine()
  const made = await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_A })

  if ('error' in made) throw new Error(made.error)

  ofBefore(sys, OFFICE)

  return sys
}

/** What the registry holds, as the store has it. */
const registry = (sys: FakeSys): Record<string, unknown> => Object.fromEntries([...sys.store.entries()].sort(([a], [b]) => (a < b ? -1 : 1)))

describe('defaultOffice (D21: the office is <home>/crew/<product>)', () => {
  test('under the home folder, written as the home folder is', () => {
    expect(defaultOffice(machine(), 'shop')).toBe('/Users/b/crew/shop')
    expect(defaultOffice(machine('/home/b/'), 'shop')).toBe('/home/b/crew/shop')
    expect(defaultOffice(machine('C:\\Users\\b'), 'shop')).toBe('C:\\Users\\b\\crew\\shop')
    expect(defaultOffice(machine('C:/Users/b'), 'shop-2')).toBe('C:/Users/b/crew/shop-2')
  })

  test('undefined when the environment names no home folder: the boss gives a folder', () => {
    expect(defaultOffice(machine(null), 'shop')).toBeUndefined()
  })
})

describe('initOffice (PROTOCOL 1: `/crew init <product> [folder]` makes this session the manager)', () => {
  test('writes crew.json and its copy: a crew of nobody with this session as its manager', async () => {
    const sys = machine()

    expect(await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ office: OFFICE })
    expect(await crewAt(sys, OFFICE)).toEqual(newCrew('shop', SID_A, NOON))
    // PROTOCOL 2: crew.json is written twice, the file then its .bak. Nothing else is made but the two folders (E22).
    expect([...sys.files.keys()].sort()).toEqual([PATHS.crewBak, PATHS.crew, `${OFFICE}/manager/.keep`, `${OFFICE}/members/.keep`].sort())
    expect(sys.files.get(PATHS.crewBak)).toBe(sys.files.get(PATHS.crew))
    expect(JSON.parse(sys.files.get(PATHS.crew) ?? '')).toMatchObject({ v: 1, product: 'shop', createdAt: NOON, manager: { sessionId: SID_A, readRepos: false }, members: [], works: [], nextWork: 1 })
  })

  test('PROTOCOL 2 Registry: registers the product and the manager’s seat', async () => {
    const sys = machine()

    await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_A })

    expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(registry(sys)).toEqual({ 'crew:shop': { office: OFFICE }, crews: { shop: OFFICE }, [`seat:${SID_A}`]: { office: OFFICE, seat: 'manager' } })
  })

  test('the folder is taken as a full path: ~ is the home folder, `..` and a trailing slash are resolved', async () => {
    for (const typed of ['~/crew/shop', '/Users/b/crew/shop/', '/Users/b/code/../crew/./shop', '/Users/b//crew/shop']) {
      const sys = machine()

      expect(await initOffice(sys, { product: 'shop', office: typed, sessionId: SID_A }), typed).toEqual({ office: OFFICE })
      expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
      expect(sys.files.has(PATHS.crew)).toBe(true)
    }

    const windows = machine('C:\\Users\\b')

    expect(await initOffice(windows, { product: 'shop', office: '~\\crew\\shop\\', sessionId: SID_A })).toEqual({ office: 'C:\\Users\\b\\crew\\shop' })
    expect(await lookupSeat(windows, SID_A)).toEqual({ office: 'C:\\Users\\b\\crew\\shop', seat: 'manager' })
    // The folder as Git Bash prints it is that folder, not `C:\c\work\billing`.
    expect(await initOffice(windows, { product: 'billing', office: '/c/work/billing', sessionId: SID_B })).toEqual({ office: 'C:\\work\\billing' })
  })

  test('the default office of a product is a folder it takes', async () => {
    const sys = machine()
    const folder = defaultOffice(sys, 'shop') ?? ''

    expect(await initOffice(sys, { product: 'shop', office: folder, sessionId: SID_A })).toEqual({ office: OFFICE })
  })

  test('PROTOCOL 1 Names: refuses a bad product name, and nothing is written', async () => {
    for (const product of ['Shop', 's', '9lives', 'my shop', 'shop_2', '', 'a'.repeat(25), 'manager', 'boss', 'office', 'crew', 'all', 'me', 'onboard', 'con', 'lpt1']) {
      const sys = machine()
      const refused = await initOffice(sys, { product, office: OFFICE, sessionId: SID_A })

      expect(refused, product).toEqual({ error: productNameError(product) })
      expect(sys.files.size).toBe(0)
      expect(sys.store.size).toBe(0)
    }

    expect(await initOffice(machine(), { product: 'Shop', office: OFFICE, sessionId: SID_A })).toEqual({ error: 'A product name has 2 to 24 characters: a-z, 0-9 and "-", and starts with a letter.' })
    expect(await initOffice(machine(), { product: 'manager', office: OFFICE, sessionId: SID_A })).toEqual({ error: '"manager" is reserved.' })
    expect(await initOffice(machine(), { product: 'nul', office: OFFICE, sessionId: SID_A })).toEqual({ error: '"nul" is a device name on Windows.' })
  })

  test('refuses a folder that is no full path', async () => {
    const sys = machine()

    for (const typed of ['office', './office', 'crew/shop', '../shop', 'C:crew']) {
      expect(await initOffice(sys, { product: 'shop', office: typed, sessionId: SID_A }), typed).toEqual({ error: `give the office as a full path, not ${typed}` })
    }

    // `~` is a full path only where a home folder is known.
    expect(await initOffice(machine(null), { product: 'shop', office: '~/crew/shop', sessionId: SID_A })).toEqual({ error: 'give the office as a full path, not ~/crew/shop' })
    expect(sys.files.size).toBe(0)
    expect(sys.store.size).toBe(0)
  })

  test('PROTOCOL 1 Roots: refuses a network folder', async () => {
    const sys = machine()

    for (const typed of ['\\\\files\\teams\\crew\\shop', '//files/teams/crew/shop']) {
      expect(await initOffice(sys, { product: 'shop', office: typed, sessionId: SID_A }), typed).toEqual({ error: 'network folders are not supported; map a drive letter' })
    }

    expect(sys.files.size).toBe(0)
    expect(sys.store.size).toBe(0)
  })

  test('refuses a folder that already holds a crew, and leaves that crew as it is', async () => {
    const sys = await shop()
    const before = sys.files.get(PATHS.crew)
    const refusal = { error: `${OFFICE} already holds a crew; use /crew open ${OFFICE}` }

    expect(await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_B })).toEqual(refusal)
    expect(await initOffice(sys, { product: 'bakery', office: '~/crew/shop/', sessionId: SID_B })).toEqual(refusal)
    expect(sys.files.get(PATHS.crew)).toBe(before)
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_A)
    // The session that was refused has no seat, and the other name is nobody's.
    expect(await lookupSeat(sys, SID_B)).toBeUndefined()
    expect(await lookupCrew(sys, 'bakery')).toBeUndefined()
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: OFFICE, seat: 'manager' })
  })

  test('PROTOCOL 2 reader rules: a crew is there when only its copy is, or when the file cannot be read', async () => {
    const refusal = { error: `${OFFICE} already holds a crew; use /crew open ${OFFICE}` }
    const onlyCopy = await shop()

    onlyCopy.files.delete(PATHS.crew)
    expect(await initOffice(onlyCopy, { product: 'shop', office: OFFICE, sessionId: SID_B })).toEqual(refusal)
    expect(onlyCopy.files.has(PATHS.crew)).toBe(false)

    // A hand edit gone wrong: the default would start a team with no roster over the one that is there.
    const broken = machine()

    broken.files.set(PATHS.crew, '{ "v": 1, "product": ')
    expect(await initOffice(broken, { product: 'shop', office: OFFICE, sessionId: SID_B })).toEqual(refusal)
    expect(broken.files.get(PATHS.crew)).toBe('{ "v": 1, "product": ')
    expect(broken.store.size).toBe(0)
  })

  test('a folder with other files in it, and no crew, is taken', async () => {
    const sys = machine()

    sys.files.set(`${OFFICE}/README.md`, 'notes\n')

    expect(await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ office: OFFICE })
    expect(sys.files.get(`${OFFICE}/README.md`)).toBe('notes\n')
  })

  test('two products, two offices, one registry', async () => {
    const sys = await shop()

    expect(await initOffice(sys, { product: 'bakery', office: '~/crew/bakery', sessionId: SID_B })).toEqual({ office: '/Users/b/crew/bakery' })
    expect(registry(sys)).toEqual({
      'crew:bakery': { office: '/Users/b/crew/bakery' },
      'crew:shop': { office: OFFICE },
      crews: { shop: OFFICE, bakery: '/Users/b/crew/bakery' },
      [`seat:${SID_A}`]: { office: OFFICE, seat: 'manager' },
      [`seat:${SID_B}`]: { office: '/Users/b/crew/bakery', seat: 'manager' },
    })
  })
})

describe('initOffice: the plugin folder (PROTOCOL 1 Roots: no member’s root lies inside it, and a desk lies inside the office)', () => {
  const refusal = { error: `the office cannot be inside the crew plugin's own folder (${PLUGIN}); give another folder` }

  test('refuses the plugin folder and every folder inside it, and nothing is written', async () => {
    const sys = machine()

    for (const typed of [PLUGIN, `${PLUGIN}/`, `${PLUGIN}/office`, `${PLUGIN}/.scratch/demo/office`, '~/tools/crew/office', `${PLUGIN}/../crew/office`]) {
      expect(await initOffice(sys, { product: 'shop', office: typed, sessionId: SID_A, pluginRoot: PLUGIN }), typed).toEqual(refusal)
    }

    expect(sys.files.size).toBe(0)
    expect(sys.store.size).toBe(0)
  })

  test('a folder beside the plugin folder is taken: whole names are compared', async () => {
    for (const typed of ['/Users/b/tools/crew-office', '/Users/b/tools/crews/shop', OFFICE]) {
      const sys = machine()

      expect(await initOffice(sys, { product: 'shop', office: typed, sessionId: SID_A, pluginRoot: PLUGIN }), typed).toEqual({ office: typed })
    }
  })

  test('the folder Crew is delivered from is refused the same way, in a session that runs from the live folder', async () => {
    const sys = machine()

    await sys.write('/Users/b/.crew/source.json', JSON.stringify({ v: 1, kind: 'folder', path: PLUGIN }))
    expect(await initOffice(sys, { product: 'shop', office: `${PLUGIN}/office`, sessionId: SID_A, pluginRoot: '/Users/b/crew/bakery/.crew/live' })).toEqual(refusal)
  })

  test('PROTOCOL 9 Path comparison: under a drive letter neither case nor the slash tells two folders apart', async () => {
    const sys = machine('C:\\Users\\b')
    const plugin = 'C:\\Users\\b\\.claude\\plugins\\crew'

    expect(await initOffice(sys, { product: 'shop', office: 'c:/users/b/.claude/plugins/crew/office', sessionId: SID_A, pluginRoot: plugin })).toEqual({
      error: `the office cannot be inside the crew plugin's own folder (${plugin}); give another folder`,
    })
    expect(await initOffice(sys, { product: 'shop', office: 'C:\\Users\\b\\crew\\shop', sessionId: SID_A, pluginRoot: plugin })).toEqual({ office: 'C:\\Users\\b\\crew\\shop' })
  })

  test('a link that leads into the plugin folder is followed, whichever of the two is spelled through it', async () => {
    const sys = machine()

    sys.files.set(`${PLUGIN}/package.json`, '{}\n')
    sys.links.set('/Users/b/shortcut', PLUGIN)

    // The office is typed through a link; the plugin folder is named by its real path.
    expect(await initOffice(sys, { product: 'shop', office: '/Users/b/shortcut/office', sessionId: SID_A, pluginRoot: PLUGIN })).toEqual(refusal)
    // The other way round: the plugin was loaded through the link, the office is typed by its real path.
    expect(await initOffice(sys, { product: 'shop', office: `${PLUGIN}/office`, sessionId: SID_A, pluginRoot: '/Users/b/shortcut' })).toEqual({
      error: "the office cannot be inside the crew plugin's own folder (/Users/b/shortcut); give another folder",
    })
    expect(sys.store.size).toBe(0)
  })

  test('why: an office inside the plugin folder could never give a custom member a desk', async () => {
    // Without the plugin folder named, the folder is taken as any other.
    const sys = machine()
    const office = `${PLUGIN}/office`

    expect(await initOffice(sys, { product: 'shop', office, sessionId: SID_A })).toEqual({ office })

    // A custom member's desk lies in the office, so here it lies in the plugin folder, which no member may own.
    const hired = addMember(await crewAt(sys, office), { name: 'minutes', kind: 'custom', root: `${office}/desks/minutes`, office, protect: [PLUGIN, HOME], home: HOME, job: 'Keep the release notes.', sessionId: SID_B, now: NOON })

    expect(hired).toEqual({ error: `${office}/desks/minutes overlaps ${PLUGIN}, which no member can own.` })
  })

  // NOT RUN. Where: hooks/register.tsx, the `/crew init` branch of the `command.run` hook, the call
  // `initOffice(st.sys, { product: target, office: folder, sessionId })`. What is wrong: it does not name the plugin
  // folder (`pluginRoot: $.plugin.root`), so in a session the refusal above never applies and
  // `/crew init shop <plugin folder>/office` answers "shop: office at …" for a folder in which `/crew hire --custom`
  // can only ever answer "… overlaps <plugin folder>, which no member can own." (the test above).
  todo('hooks/register.tsx: `/crew init <product> <a folder inside the plugin>` is refused with initOffice’s words')
})

describe('openOffice (PROTOCOL 1: `/crew open <product|folder>` makes this session the manager)', () => {
  test('by product name: the registry knows the folder, wherever the session is', async () => {
    const sys = await shop()

    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: '/somewhere/else' })).toEqual({ office: OFFICE, product: 'shop' })
  })

  test('by folder: a full path, ~/…, or a path from the session’s folder', async () => {
    const opened = async (target: string, cwd: string): Promise<unknown> => {
      const sys = await shop()

      // A machine that has never seen this crew: the registry is empty, the folder is all there is.
      sys.store.clear()

      const answer = await openOffice(sys, { target, sessionId: SID_B, cwd })

      expect(await lookupCrew(sys, 'shop'), target).toBe(OFFICE)
      expect(await lookupSeat(sys, SID_B), target).toEqual({ office: OFFICE, seat: 'manager' })

      return answer
    }

    for (const [target, cwd] of [
      [OFFICE, '/somewhere/else'],
      ['/Users/b/crew/shop/', '/somewhere/else'],
      ['~/crew/shop', '/somewhere/else'],
      ['shop', '/Users/b/crew'],
      ['./crew/shop', HOME],
      ['../crew/shop', '/Users/b/code'],
      ['.', OFFICE],
    ] as const) {
      expect(await opened(target, cwd), `${target} in ${cwd}`).toEqual({ office: OFFICE, product: 'shop' })
    }
  })

  test('the new session becomes the manager: crew.json and its copy name it, the registry holds its seat, the old session’s entry is gone', async () => {
    const sys = await shop()

    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })

    expect((await crewAt(sys, OFFICE)).manager).toEqual({ sessionId: SID_B, readRepos: false })
    expect(JSON.parse(sys.files.get(PATHS.crew) ?? '')).toMatchObject({ manager: { sessionId: SID_B } })
    expect(sys.files.get(PATHS.crewBak)).toBe(sys.files.get(PATHS.crew))
    expect(await lookupSeat(sys, SID_B)).toEqual({ office: OFFICE, seat: 'manager' })
    // Two sessions never both claim the seat (role rule 2 reads this key at session start).
    expect(await lookupSeat(sys, SID_A)).toBeUndefined()
    expect(await lookupCrew(sys, 'shop')).toBe(OFFICE)
  })

  test('the seat goes from session to session: only the last one holds it', async () => {
    const sys = await shop()

    await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })
    await openOffice(sys, { target: OFFICE, sessionId: SID_C, cwd: HOME })

    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_C)
    expect([await lookupSeat(sys, SID_A), await lookupSeat(sys, SID_B), await lookupSeat(sys, SID_C)]).toEqual([undefined, undefined, { office: OFFICE, seat: 'manager' }])

    // The first session takes it back.
    await openOffice(sys, { target: 'shop', sessionId: SID_A, cwd: HOME })
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_A)
    expect([await lookupSeat(sys, SID_A), await lookupSeat(sys, SID_C)]).toEqual([{ office: OFFICE, seat: 'manager' }, undefined])
  })

  test('nothing but the manager’s session changes in crew.json: the team, the work and the settings stay', async () => {
    const sys = await shop()
    const hired = addMember(await crewAt(sys, OFFICE), { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE, protect: [PLUGIN, HOME], home: HOME, sessionId: '11111111-1111-4111-8111-111111111111', now: NOON })

    if ('error' in hired) throw new Error(hired.error)

    const before: CrewFile = { ...openWork(hired.crew, 'checkout', NOON).crew, manager: { sessionId: SID_A, readRepos: true }, claudePath: '/opt/tools/claude' }

    await saveCrew(sys, OFFICE, before)
    await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })

    expect(await crewAt(sys, OFFICE)).toEqual({ ...before, manager: { sessionId: SID_B, readRepos: true } })
    // The member's own seat in the registry is not the manager's to touch.
    expect(sys.store.has('seat:11111111-1111-4111-8111-111111111111')).toBe(false)
  })

  test('the session that already is the manager opens it again: crew.json is not rewritten, the registry is written again', async () => {
    const sys = await shop()
    // As the boss left it after an edit by hand: his own layout, and a field Crew does not know.
    const edited = JSON.stringify({ ...JSON.parse(sys.files.get(PATHS.crew) ?? ''), note: 'kept by hand' })

    sys.files.set(PATHS.crew, edited)
    sys.store.clear()

    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_A, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })
    expect(sys.files.get(PATHS.crew)).toBe(edited)
    expect(registry(sys)).toEqual({ 'crew:shop': { office: OFFICE }, crews: { shop: OFFICE }, [`seat:${SID_A}`]: { office: OFFICE, seat: 'manager' } })
  })

  test('an unknown product or folder: "no crew at" the folder it was read as, and nothing changes', async () => {
    const sys = await shop()
    const before = registry(sys)

    expect(await openOffice(sys, { target: 'bakery', sessionId: SID_B, cwd: '/Users/b/crew' })).toEqual({ error: 'no crew at /Users/b/crew/bakery' })
    expect(await openOffice(sys, { target: '~/crew/bakery', sessionId: SID_B, cwd: '/somewhere/else' })).toEqual({ error: 'no crew at /Users/b/crew/bakery' })
    expect(await openOffice(sys, { target: '/Users/b/crew', sessionId: SID_B, cwd: '/somewhere/else' })).toEqual({ error: 'no crew at /Users/b/crew' })
    // A product name is a name, not a prefix or another spelling of one.
    expect(await openOffice(sys, { target: 'Shop', sessionId: SID_B, cwd: '/somewhere/else' })).toEqual({ error: 'no crew at /somewhere/else/Shop' })

    expect(registry(sys)).toEqual(before)
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_A)
  })

  test('PROTOCOL 2 reader rules: a crew file that cannot be read is named, and nothing changes', async () => {
    const sys = await shop()

    sys.files.set(PATHS.crew, '{ "v": 1, "product": ')
    sys.files.set(PATHS.crewBak, '')

    const before = registry(sys)

    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ error: `${PATHS.crew} cannot be read` })
    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_B, cwd: HOME })).toEqual({ error: `${PATHS.crew} cannot be read` })
    expect(sys.files.get(PATHS.crew)).toBe('{ "v": 1, "product": ')
    expect(registry(sys)).toEqual(before)

    // JSON that is no crew file is not one either.
    sys.files.set(PATHS.crew, '{ "v": 2, "product": "shop" }')
    sys.files.delete(PATHS.crewBak)
    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_B, cwd: HOME })).toEqual({ error: `${PATHS.crew} cannot be read` })
  })

  test('PROTOCOL 2 reader rules: a crew whose file is half-written is opened from its copy, and both are written whole', async () => {
    const sys = await shop()

    sys.files.set(PATHS.crew, '{ "v": 1, "prod')

    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })
    expect(JSON.parse(sys.files.get(PATHS.crew) ?? '')).toMatchObject({ product: 'shop', manager: { sessionId: SID_B } })
    expect(sys.files.get(PATHS.crewBak)).toBe(sys.files.get(PATHS.crew))
  })

  test('a product name the registry knows wins over a folder of that name', async () => {
    const sys = await shop()

    // Another crew in a folder called `shop` right where the session is.
    await saveCrew(sys, '/work/shop', newCrew('kiosk', SID_C, NOON))

    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: '/work' })).toEqual({ office: OFFICE, product: 'shop' })
    // Typed as a path it is the folder.
    expect(await openOffice(sys, { target: './shop', sessionId: SID_B, cwd: '/work' })).toEqual({ office: '/work/shop', product: 'kiosk' })
    expect(await lookupCrew(sys, 'kiosk')).toBe('/work/shop')
  })

  test('the product is the one crew.json holds: it is registered under that name', async () => {
    const sys = machine()

    await saveCrew(sys, '/srv/teams/a', newCrew('bakery', SID_A, NOON))

    expect(await openOffice(sys, { target: '/srv/teams/a', sessionId: SID_B, cwd: HOME })).toEqual({ office: '/srv/teams/a', product: 'bakery' })
    expect(await lookupCrew(sys, 'bakery')).toBe('/srv/teams/a')
    expect(await openOffice(sys, { target: 'bakery', sessionId: SID_C, cwd: HOME })).toEqual({ office: '/srv/teams/a', product: 'bakery' })
  })

  test('a product name a hand edit made invalid is opened under its safe form', async () => {
    const sys = machine()

    sys.files.set('/srv/teams/a/crew.json', JSON.stringify({ v: 1, product: 'My Bakery!', manager: { sessionId: SID_A } }))

    expect(await openOffice(sys, { target: '/srv/teams/a', sessionId: SID_B, cwd: HOME })).toEqual({ office: '/srv/teams/a', product: 'my-bakery' })
    expect(await lookupCrew(sys, 'my-bakery')).toBe('/srv/teams/a')
    expect(await lookupCrew(sys, 'My Bakery!')).toBeUndefined()
    // The file is written with the name the runs will carry (`-n <product>-<seat>`).
    expect(JSON.parse(sys.files.get('/srv/teams/a/crew.json') ?? '')).toMatchObject({ product: 'my-bakery', manager: { sessionId: SID_B } })
  })

  test('a crew.json that names no manager yet is taken by the first session that opens it', async () => {
    const sys = machine()

    sys.files.set(PATHS.crew, JSON.stringify({ v: 1, product: 'shop' }))

    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_B)
    expect(registry(sys)).toEqual({ 'crew:shop': { office: OFFICE }, crews: { shop: OFFICE }, [`seat:${SID_B}`]: { office: OFFICE, seat: 'manager' } })
  })

  test('under a drive letter another spelling of the folder is the same office', async () => {
    const sys = machine('C:\\Users\\b')
    const office = 'C:\\Users\\b\\crew\\shop'

    expect(await initOffice(sys, { product: 'shop', office, sessionId: SID_A })).toEqual({ office })
    ofBefore(sys, office)
    expect(await openOffice(sys, { target: 'c:/users/b/crew/shop', sessionId: SID_B, cwd: 'C:\\' })).toEqual({ office: 'c:/users/b/crew/shop', product: 'shop' })

    expect((await crewAt(sys, office)).manager.sessionId).toBe(SID_B)
    // The old manager's entry names the folder in the other spelling; it is this office all the same.
    expect(await lookupSeat(sys, SID_A)).toBeUndefined()
  })
})

describe('openOffice: one registry entry per session (PROTOCOL 1 Role of a session, rule 2)', () => {
  test('a session that has since taken the seat of another office keeps that seat when its old office is taken over', async () => {
    const sys = await shop()

    // Session A made the shop, then made the bakery: the registry now reads A as the bakery's manager.
    expect(await initOffice(sys, { product: 'bakery', office: '~/crew/bakery', sessionId: SID_A })).toEqual({ office: '/Users/b/crew/bakery' })
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: '/Users/b/crew/bakery', seat: 'manager' })
    // The shop's crew.json still names A.
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_A)

    // Another terminal takes the shop over.
    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })

    // A is still the bakery's manager at its next start; B is the shop's.
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: '/Users/b/crew/bakery', seat: 'manager' })
    expect(await lookupSeat(sys, SID_B)).toEqual({ office: OFFICE, seat: 'manager' })
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_B)
    expect((await crewAt(sys, '/Users/b/crew/bakery')).manager.sessionId).toBe(SID_A)
  })

  test('a session opens one office after another: its entry is the last one', async () => {
    const sys = await shop()

    await initOffice(sys, { product: 'bakery', office: '~/crew/bakery', sessionId: SID_B })
    ofBefore(sys, '/Users/b/crew/bakery')
    expect(await openOffice(sys, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })

    expect(await lookupSeat(sys, SID_B)).toEqual({ office: OFFICE, seat: 'manager' })
    // The bakery keeps its file; it is opened again by name whenever the boss wants it.
    expect(await openOffice(sys, { target: 'bakery', sessionId: SID_B, cwd: HOME })).toEqual({ office: '/Users/b/crew/bakery', product: 'bakery' })
    expect(await lookupSeat(sys, SID_B)).toEqual({ office: '/Users/b/crew/bakery', seat: 'manager' })
  })

  test('an entry that names this office by another spelling of its folder is the same seat: it goes', async () => {
    const sys = await shop()

    sys.links.set('/Users/b/shop-link', OFFICE)

    // B takes the seat through a link to the folder; the registry names A's seat by the folder itself. The office is
    // known by its real place, whatever was typed: the heartbeat that keeps two offices off one folder is keyed by it.
    expect(await openOffice(sys, { target: '/Users/b/shop-link', sessionId: SID_B, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })
    expect(await lookupSeat(sys, SID_B)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(await lookupSeat(sys, SID_A)).toBeUndefined()
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_B)

    // The other way round: B's seat is named through the link, C comes by the folder.
    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_C, cwd: HOME })).toEqual({ office: OFFICE, product: 'shop' })
    expect(await lookupSeat(sys, SID_B)).toBeUndefined()
    expect(await lookupSeat(sys, SID_C)).toEqual({ office: OFFICE, seat: 'manager' })
  })

  test('an entry that names a folder with no crew in it is nobody’s seat: it goes', async () => {
    const sys = await shop()

    // The boss moved the office by hand: crew.json came along and still names A; the registry still names the old place.
    for (const [path, text] of [...sys.files]) {
      sys.files.delete(path)
      sys.files.set(path.replace(OFFICE, '/Users/b/teams/shop'), text)
    }

    expect(await openOffice(sys, { target: '/Users/b/teams/shop', sessionId: SID_B, cwd: HOME })).toEqual({ office: '/Users/b/teams/shop', product: 'shop' })
    expect(await lookupSeat(sys, SID_A)).toBeUndefined()
    expect(await lookupCrew(sys, 'shop')).toBe('/Users/b/teams/shop')
  })

  test('an entry that is a member’s seat, or the seat of an office whose crew.json cannot be read, is left alone', async () => {
    const sys = await shop()

    // A is named as the shop's manager, and the registry knows that session as a member of another crew.
    await sys.storeSet(`seat:${SID_A}`, { office: '/Users/b/crew/bakery', seat: 'orders' })
    await openOffice(sys, { target: OFFICE, sessionId: SID_B, cwd: HOME })
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: '/Users/b/crew/bakery', seat: 'orders' })

    // B is the shop's manager by crew.json and the bakery's by the registry; the bakery's file cannot be read just now.
    sys.files.set('/Users/b/crew/bakery/crew.json', '{ "v": 1, "prod')
    await sys.storeSet(`seat:${SID_B}`, { office: '/Users/b/crew/bakery', seat: 'manager' })
    await openOffice(sys, { target: OFFICE, sessionId: SID_C, cwd: HOME })
    expect(await lookupSeat(sys, SID_B)).toEqual({ office: '/Users/b/crew/bakery', seat: 'manager' })
    expect((await crewAt(sys, OFFICE)).manager.sessionId).toBe(SID_C)
  })

  test('a session with no registry entry is not given an empty one', async () => {
    const sys = await shop()

    sys.store.clear()
    await openOffice(sys, { target: OFFICE, sessionId: SID_B, cwd: HOME })

    expect(registry(sys)).toEqual({ 'crew:shop': { office: OFFICE }, crews: { shop: OFFICE }, [`seat:${SID_B}`]: { office: OFFICE, seat: 'manager' } })
  })
})

describe('a machine that refuses a write (PROTOCOL 10: every answer to the boss is one short line)', () => {
  const denied = (path: string): Error => new Error(`EACCES: permission denied, open '${path}'`)

  test('initOffice answers why and does not reject; nothing is registered', async () => {
    const sys = machine()
    const readOnly: FakeSys = { ...sys, write: async path => Promise.reject(denied(path)) }

    expect(await initOffice(readOnly, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ error: `failed: EACCES: permission denied, open '${PATHS.crew}'` })
    expect(sys.files.size).toBe(0)
    expect(sys.store.size).toBe(0)
  })

  test('initOffice: a registry that cannot be written is an answer too', async () => {
    const sys = machine()
    const sealed: FakeSys = { ...sys, storeSet: async () => Promise.reject(new Error('the store is read-only')) }

    expect(await initOffice(sealed, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ error: 'failed: the store is read-only' })
    // The crew file was written before the registry was tried: the folder is opened with /crew open from here on.
    expect(await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ error: `${OFFICE} already holds a crew; use /crew open ${OFFICE}` })
    expect(await openOffice(sys, { target: OFFICE, sessionId: SID_A, cwd: `${OFFICE}/manager` })).toEqual({ office: OFFICE, product: 'shop' })
  })

  test('openOffice: crew.json is written first, so a folder that cannot be written leaves the seat with the session that holds it', async () => {
    const sys = await shop()
    const before = sys.files.get(PATHS.crew)
    const readOnly: FakeSys = { ...sys, write: async path => Promise.reject(denied(path)) }

    expect(await openOffice(readOnly, { target: 'shop', sessionId: SID_B, cwd: HOME })).toEqual({ error: `failed: EACCES: permission denied, open '${PATHS.crew}'` })
    expect(sys.files.get(PATHS.crew)).toBe(before)
    expect(await lookupSeat(sys, SID_A)).toEqual({ office: OFFICE, seat: 'manager' })
    expect(await lookupSeat(sys, SID_B)).toBeUndefined()
  })

  test('a thrown value that is no Error is said as it is', async () => {
    const sys = machine()
    const odd: FakeSys = { ...sys, write: async () => Promise.reject('disk full') }

    expect(await initOffice(odd, { product: 'shop', office: OFFICE, sessionId: SID_A })).toEqual({ error: 'failed: disk full' })
  })
})
