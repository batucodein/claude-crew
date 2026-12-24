// A member that works in a copy of the boss's repo, in the crew file and in the roster edits (design E24, E27).
// The members of an office made before copies are in tests/config.test.ts, unchanged.

import { describe, expect, test } from 'claude-code/testing'

import { addBring, addMember, claimOf, findMember, launchArgv, memberDir, newCrew, normalizeCrew, relPath, removeMember, storedCrew, worktreeOf } from '../src/core/config'
import type { CrewFile, Member } from '../src/core/types'

const OFFICE = '/Users/b/crew/shop'
const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'
const PLUGIN = '/Users/b/claude-crew'
const HOME = '/Users/b'
const SHOP = '/Users/b/code/shop'

let sessions = 0

type Hire = Partial<Parameters<typeof addMember>[1]> & { root: string }

function add(crew: CrewFile, input: Hire): ReturnType<typeof addMember> {
  return addMember(crew, { kind: 'service', office: OFFICE, protect: [PLUGIN, `${HOME}/.claude`], home: HOME, sessionId: `session-${++sessions}`, now: 2000, ...input })
}

function hire(crew: CrewFile, input: Hire): { crew: CrewFile; member: Member } {
  const made = add(crew, input)

  if ('error' in made) throw new Error(made.error)

  return made
}

function refusal(crew: CrewFile, input: Hire): string {
  const made = add(crew, input)

  return 'error' in made ? made.error : ''
}

function crewOf(): CrewFile {
  return newCrew('shop', 'manager-session', 1000)
}

/** crew.json as an office at `from` writes it, read back in the office `office` (none: read with no office given). */
function reread(crew: CrewFile, office?: string, from = OFFICE): CrewFile | undefined {
  return normalizeCrew(JSON.parse(JSON.stringify(storedCrew(crew, from))), office)
}

describe('where a member\u2019s folder and copy lie', () => {
  test('<office>/members/<name> and <office>/members/<name>/repo, written with the office\u2019s own separator', () => {
    expect(memberDir(OFFICE, 'orders')).toBe('/Users/b/crew/shop/members/orders')
    expect(worktreeOf(OFFICE, 'orders')).toBe('/Users/b/crew/shop/members/orders/repo')
    expect(worktreeOf(WIN_OFFICE, 'orders')).toBe('C:\\Users\\b\\crew\\shop\\members\\orders\\repo')
    expect(worktreeOf(`${OFFICE}/`, 'orders')).toBe('/Users/b/crew/shop/members/orders/repo')
  })
})

describe('hiring into a copy (design E24 steps 2, 4, 6)', () => {
  test('the whole repo: the member\u2019s root is its copy; source, owns, base and bring are kept', () => {
    const { crew, member } = hire(crewOf(), { root: SHOP, source: SHOP, owns: '', base: 'main', sessionId: 's-shop' })

    expect(member).toEqual({
      name: 'shop',
      kind: 'service',
      root: `${OFFICE}/members/shop/repo`,
      sessionId: 's-shop',
      tag: 'sh',
      hiredAt: 2000,
      started: false,
      paused: false,
      settings: {},
      source: SHOP,
      owns: '',
      base: 'main',
      bring: [],
      worktree: `${OFFICE}/members/shop/repo`,
    })
    expect(crew.members).toEqual([member])
  })

  test('a path inside a repo: runs start in that path of the copy; the name comes from the folder that was typed', () => {
    const { member } = hire(crewOf(), { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog', base: 'main' })

    expect(member.name).toBe('catalog')
    expect(member.worktree).toBe(`${OFFICE}/members/catalog/repo`)
    expect(member.root).toBe(`${OFFICE}/members/catalog/repo/services/catalog`)
    expect(member.owns).toBe('services/catalog')
    expect(claimOf(member)).toBe(`${SHOP}/services/catalog`)
    // A given name names the folder of the copy too.
    expect(hire(crewOf(), { name: 'cat', root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog' }).member.root).toBe(`${OFFICE}/members/cat/repo/services/catalog`)
  })

  test('Windows: git names the repo with forward slashes, the office keeps its own', () => {
    const { member } = hire(crewOf(), { root: 'C:\\code\\shop\\services\\catalog', source: 'C:/code/shop', owns: 'services/catalog', base: 'main', office: WIN_OFFICE, protect: [], home: 'C:\\Users\\b' })

    expect(member.root).toBe('C:\\Users\\b\\crew\\shop\\members\\catalog\\repo\\services\\catalog')
    expect(member.worktree).toBe('C:\\Users\\b\\crew\\shop\\members\\catalog\\repo')
    expect(member.source).toBe('C:/code/shop')
    expect(claimOf(member)).toBe('C:/code/shop/services/catalog')
  })

  test('hired in one of his own linked worktrees: that working tree is kept beside the repo; the repo\u2019s own folder is not kept twice', () => {
    const { member } = hire(crewOf(), { root: '/Users/b/code/shop-feature/services/catalog', source: SHOP, owns: 'services/catalog', base: 'feature/search', tree: '/Users/b/code/shop-feature/' })

    expect(member).toMatchObject({ source: SHOP, owns: 'services/catalog', tree: '/Users/b/code/shop-feature' })
    expect(Object.keys(hire(crewOf(), { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog', tree: SHOP }).member)).not.toContain('tree')
    expect(Object.keys(hire(crewOf(), { root: 'C:\\code\\shop', source: 'C:/code/shop', tree: 'c:\\Code\\Shop', office: WIN_OFFICE, protect: [], home: 'C:\\Users\\b' }).member)).not.toContain('tree')
    // What is no folder on this machine is no tree, and a member that works in place has none.
    for (const tree of ['code/shop-feature', '//nas/code/shop-feature', '', '  ']) expect(Object.keys(hire(crewOf(), { root: SHOP, source: SHOP, tree }).member)).not.toContain('tree')
    expect(Object.keys(hire(crewOf(), { name: 'orders', root: '/Users/b/code/orders', tree: '/Users/b/code/orders-feature' }).member)).not.toContain('tree')
  })

  test('hired while the folder was on no branch, or on one a shell would read as more than a name: no base', () => {
    expect(hire(crewOf(), { root: SHOP, source: SHOP }).member.base).toBe('')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: '' }).member.base).toBe('')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: 'x;reboot' }).member.base).toBe('')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: '$(id)' }).member.base).toBe('')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: '-f' }).member.base).toBe('')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: 'özellik/sepet-v2.1' }).member.base).toBe('özellik/sepet-v2.1')
    expect(hire(crewOf(), { root: SHOP, source: SHOP, base: 'heads/main' }).member.base).toBe('heads/main')
  })

  test('refused: the typed folder or its repo is the office, the plugin folder or the home folder, or the repo lies inside the office or holds it', () => {
    const crew = crewOf()

    // The folder that was typed.
    expect(refusal(crew, { root: `${OFFICE}/work`, source: `${OFFICE}/work` })).toBe(`${OFFICE}/work overlaps the office (${OFFICE}).`)
    expect(refusal(crew, { root: PLUGIN, source: PLUGIN })).toBe(`${PLUGIN} overlaps ${PLUGIN}, which no member can own.`)
    expect(refusal(crew, { root: HOME, source: HOME, office: '/srv/crew/shop' })).toMatch(/overlaps \/Users\/b\/claude-crew, which no member can own\.$/)
    expect(refusal(crew, { root: HOME, source: HOME, office: '/srv/crew/shop', protect: [] })).toBe('/Users/b holds your home folder; a member owns one repo.')
    // The repo it lies in: a dotfiles repo of the whole home folder, a repo that holds the office, a member's copy.
    expect(refusal(crew, { root: `${HOME}/notes`, source: HOME, owns: 'notes', protect: [] })).toBe(`${HOME} overlaps the office (${OFFICE}).`)
    expect(refusal(crew, { root: `${HOME}/notes`, source: HOME, owns: 'notes', office: '/srv/crew/shop', protect: [] })).toBe('/Users/b holds your home folder; a member owns one repo.')
    expect(refusal(crew, { root: '/Users/b/crew/site', source: '/Users/b/crew', owns: 'site' })).toBe(`/Users/b/crew overlaps the office (${OFFICE}).`)
    expect(refusal(crew, { root: `${OFFICE}/members/orders/repo/api`, source: `${OFFICE}/members/orders/repo`, owns: 'api' })).toBe(`${OFFICE}/members/orders/repo/api overlaps the office (${OFFICE}).`)
    expect(refusal(crew, { root: '/opt/tools/x', source: '/opt/tools', owns: 'x', protect: ['/opt/tools/crew'] })).toBe('/opt/tools overlaps /opt/tools/crew, which no member can own.')
    // A repo is a folder on this machine.
    expect(refusal(crew, { root: SHOP, source: 'code/shop' })).toBe('"code/shop" is not an absolute path.')
    expect(refusal(crew, { root: SHOP, source: '//nas/code/shop' })).toBe('A network path cannot be a root; use a folder on a local drive.')
  })

  test('refused: another member has the same repo and one path holds the other', () => {
    const catalog = hire(crewOf(), { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog' }).crew

    expect(refusal(catalog, { name: 'again', root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog' })).toBe(`${SHOP}/services/catalog overlaps what catalog owns (${SHOP}/services/catalog).`)
    expect(refusal(catalog, { name: 'inner', root: `${SHOP}/services/catalog/api`, source: SHOP, owns: 'services/catalog/api' })).toBe(`${SHOP}/services/catalog/api overlaps what catalog owns (${SHOP}/services/catalog).`)
    expect(refusal(catalog, { name: 'outer', root: `${SHOP}/services`, source: SHOP, owns: 'services' })).toBe(`${SHOP}/services overlaps what catalog owns (${SHOP}/services/catalog).`)
    expect(refusal(catalog, { name: 'whole', root: SHOP, source: SHOP, owns: '' })).toBe(`${SHOP} overlaps what catalog owns (${SHOP}/services/catalog).`)
    // Whole segments, and another repo, are no overlap: two members of one repo each get a copy.
    const two = hire(catalog, { root: `${SHOP}/services/catalog-admin`, source: SHOP, owns: 'services/catalog-admin' })

    expect(two.member.name).toBe('catalog-admin')
    expect(hire(two.crew, { root: '/Users/b/code/site/services/catalog', source: '/Users/b/code/site', owns: 'services/catalog' }).member.name).toBe('catalog-2')

    // Hired from one of his own linked worktrees: the same repo all the same.
    expect(refusal(catalog, { name: 'feature', root: '/Users/b/code/shop-feature/services/catalog', source: SHOP, owns: 'services/catalog' })).toBe(`/Users/b/code/shop-feature/services/catalog overlaps what catalog owns (${SHOP}/services/catalog).`)
    // Windows file names do not tell case apart.
    const win = hire(crewOf(), { root: 'C:\\code\\shop\\Services\\Catalog', source: 'C:/code/shop', owns: 'Services/Catalog', office: WIN_OFFICE, protect: [], home: 'C:\\Users\\b' }).crew

    expect(refusal(win, { name: 'again', root: 'c:\\code\\shop\\services\\catalog\\api', source: 'c:/code/shop', owns: 'services/catalog/api', office: WIN_OFFICE, protect: [], home: 'C:\\Users\\b' })).toMatch(/overlaps what catalog owns \(C:\/code\/shop\/Services\/Catalog\)\.$/)
  })

  test('the overlap rule is asked of the folder that was typed too: a member that works in place inside one of his linked worktrees', () => {
    const old = hire(crewOf(), { name: 'legacy', root: '/Users/b/code/shop-feature/services/catalog' }).crew

    expect(refusal(old, { root: '/Users/b/code/shop-feature/services/catalog', source: SHOP, owns: 'services/catalog', base: 'feature/x' })).toBe('/Users/b/code/shop-feature/services/catalog overlaps what legacy owns (/Users/b/code/shop-feature/services/catalog).')
  })

  test('a member of an office made before copies counts with the whole of its repo', () => {
    const old = hire(crewOf(), { name: 'orders', root: `${SHOP}/services/orders` }).crew

    expect(findMember(old, 'orders')?.source).toBeUndefined()
    expect(refusal(old, { name: 'inner', root: `${SHOP}/services/orders/api`, source: SHOP, owns: 'services/orders/api' })).toBe(`${SHOP}/services/orders/api overlaps what orders owns (${SHOP}/services/orders).`)
    expect(refusal(old, { name: 'whole', root: SHOP, source: SHOP })).toBe(`${SHOP} overlaps what orders owns (${SHOP}/services/orders).`)
    expect(hire(old, { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog' }).member.name).toBe('catalog')
  })

  test('a custom member\u2019s desk is <office>/members/<name>; a desk below <office>/desks is still one', () => {
    const { member } = hire(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/members/backlog`, job: 'Keep the product backlog.' })

    expect(member).toMatchObject({ name: 'backlog', kind: 'custom', root: `${OFFICE}/members/backlog`, job: 'Keep the product backlog.' })
    expect(member.source).toBeUndefined()
    expect(hire(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/desks/backlog` }).member.root).toBe(`${OFFICE}/desks/backlog`)
    // Its own folder and no other: not a colleague's, not the folder of all members, not a folder inside its own.
    expect(refusal(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/members/notes` })).toMatch(/^A custom member's desk has to be a folder in /)
    expect(refusal(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/members` })).toMatch(/^A custom member's desk has to be a folder in /)
    expect(refusal(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/members/backlog/repo` })).toMatch(/^A custom member's desk has to be a folder in /)
    // A repo named for a custom member is not its source: a desk is no copy.
    expect(Object.keys(hire(crewOf(), { name: 'backlog', kind: 'custom', root: `${OFFICE}/members/backlog`, source: SHOP, tree: '/Users/b/code/shop-feature' }).member).filter(field => ['source', 'owns', 'worktree', 'tree'].includes(field))).toEqual([])
  })

  test('nothing of the crew it was given is written to', () => {
    const before = crewOf()
    const frozen = Object.freeze({ ...before, members: Object.freeze([...before.members]) }) as CrewFile

    expect(hire(frozen, { root: SHOP, source: SHOP }).crew.members).toHaveLength(1)
    expect(frozen.members).toEqual([])
  })
})

describe('crew.json and a copy (design E24 step 6)', () => {
  const made = hire(hire(crewOf(), { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog', base: 'main', sessionId: 's-catalog' }).crew, { name: 'orders', root: '/Users/b/code/orders', sessionId: 's-orders' }).crew
  const full = hire(made, { name: 'backlog', kind: 'custom', root: `${OFFICE}/members/backlog`, job: 'Keep the backlog.', sessionId: 's-backlog' }).crew

  test('the file holds source, owns, base and bring, and neither the copy\u2019s place nor the root: it never repeats the office\u2019s own path', () => {
    const stored = storedCrew(full, OFFICE) as { members: Record<string, unknown>[] }

    expect(stored.members[0]).toEqual({ name: 'catalog', kind: 'service', sessionId: 's-catalog', tag: 'ca', hiredAt: 2000, started: false, paused: false, settings: {}, source: SHOP, owns: 'services/catalog', base: 'main', bring: [] })
    expect(JSON.stringify(stored.members[0])).not.toContain(OFFICE)
    // A member that works in place is written as it always was.
    expect(stored.members[1]).toEqual(findMember(full, 'orders'))
    // A desk in the member's own folder follows the office like a copy: its root is not written either.
    expect(stored.members[2]).toEqual({ name: 'backlog', kind: 'custom', sessionId: 's-backlog', tag: 'ba', hiredAt: 2000, started: false, paused: false, job: 'Keep the backlog.', settings: {} })
    expect(JSON.stringify(stored)).not.toContain(OFFICE)
    // The three switches of an older Crew are written shut: it does not know the permissions, and would open what is not there.
    const shut = { push: false, mcp: false, userSettings: false }

    expect({ ...stored, members: [] }).toEqual({ ...full, members: [], defaults: { service: { ...full.defaults.service, ...shut }, custom: { ...full.defaults.custom, ...shut } } })
    // The crew itself is left alone.
    expect(findMember(full, 'catalog')?.root).toBe(`${OFFICE}/members/catalog/repo/services/catalog`)
  })

  test('read in its office, the file gives the crew back: root and worktree are worked out from the office', () => {
    expect(reread(full, OFFICE)).toEqual(full)
    expect(reread(crewOf(), OFFICE)).toEqual(crewOf())
  })

  test('an office that was moved keeps its team: the copies and the desks are where the office is now', () => {
    const moved = reread(full, '/Volumes/work/shop')

    expect(moved?.members.map(member => [member.name, member.root, member.worktree])).toEqual([
      ['catalog', '/Volumes/work/shop/members/catalog/repo/services/catalog', '/Volumes/work/shop/members/catalog/repo'],
      ['orders', '/Users/b/code/orders', undefined],
      ['backlog', '/Volumes/work/shop/members/backlog', undefined],
    ])
    expect(reread(full, WIN_OFFICE)?.members.map(member => member.root)).toEqual(['C:\\Users\\b\\crew\\shop\\members\\catalog\\repo\\services\\catalog', '/Users/b/code/orders', 'C:\\Users\\b\\crew\\shop\\members\\backlog'])
    // Written again there, and read where it lay before: nobody is lost on the way.
    expect(reread(moved ?? crewOf(), OFFICE, '/Volumes/work/shop')).toEqual(full)
  })

  test('a desk whose root the file still names (hired before roots were worked out, or an office that was moved): the office decides, not the file', () => {
    const at = (fields: Record<string, unknown>, office?: string): Member | undefined => normalizeCrew({ v: 1, product: 'shop', members: [{ name: 'backlog', kind: 'custom', sessionId: 's', ...fields }] }, office)?.members[0]

    // The file names where the office lay when the member was hired.
    expect(at({ root: '/old/place/shop/members/backlog' }, OFFICE)?.root).toBe(`${OFFICE}/members/backlog`)
    expect(at({ root: 'D:\\Old\\Shop\\Members\\backlog' }, WIN_OFFICE)?.root).toBe('C:\\Users\\b\\crew\\shop\\members\\backlog')
    expect(at({}, OFFICE)?.root).toBe(`${OFFICE}/members/backlog`)
    // A desk of an office made before members had folders stays where its root says, whatever its last folders are
    // called, and is written with its root; elsewhere it breaks the rule.
    expect(at({ root: `${OFFICE}/desks/backlog` }, OFFICE)?.root).toBe(`${OFFICE}/desks/backlog`)
    expect(at({ root: `${OFFICE}/desks/members/backlog` }, OFFICE)?.root).toBe(`${OFFICE}/desks/members/backlog`)
    expect(at({ root: '/old/place/shop/desks/backlog' }, OFFICE)).toBeUndefined()

    const old = normalizeCrew({ v: 1, product: 'shop', members: [{ name: 'backlog', kind: 'custom', sessionId: 's', root: `${OFFICE}/desks/members/backlog` }] }, OFFICE)

    expect((storedCrew(old ?? crewOf(), OFFICE) as { members: Record<string, unknown>[] }).members[0]?.root).toBe(`${OFFICE}/desks/members/backlog`)
    // Another member's folder, or a folder inside its own, is no desk of its own.
    expect(at({ root: '/old/place/shop/members/other' }, OFFICE)).toBeUndefined()
    expect(at({ root: '/old/place/shop/members/backlog/notes' }, OFFICE)).toBeUndefined()
    // Read without an office a desk has no place unless the file names one.
    expect(at({})).toBeUndefined()
    expect(at({ root: '/old/place/shop/members/backlog' })?.root).toBe('/old/place/shop/members/backlog')
  })

  test('the working tree a hire was typed in is written and read back; what is no folder on this machine, or the repo itself, is not one', () => {
    const feature = hire(crewOf(), { root: '/Users/b/code/shop-feature/services/catalog', source: SHOP, owns: 'services/catalog', tree: '/Users/b/code/shop-feature' }).crew
    const one = (tree: unknown): Member | undefined => normalizeCrew({ v: 1, product: 'shop', members: [{ name: 'catalog', sessionId: 's', source: SHOP, tree }] }, OFFICE)?.members[0]

    expect((storedCrew(feature, OFFICE) as { members: Record<string, unknown>[] }).members[0]?.tree).toBe('/Users/b/code/shop-feature')
    expect(reread(feature, OFFICE)).toEqual(feature)
    expect(one('/Users/b/code/shop-feature/')?.tree).toBe('/Users/b/code/shop-feature')
    for (const tree of [SHOP, `${SHOP}/`, 'code/shop-feature', '//nas/x', '', 7, null]) expect(Object.keys(one(tree) ?? {})).not.toContain('tree')
  })

  test('a root a hand edit put beside a source is not read: the office decides', () => {
    const raw = { v: 1, product: 'shop', members: [{ name: 'catalog', sessionId: 's', source: SHOP, owns: 'services/catalog', root: '/etc', worktree: '/etc' }] }

    expect(normalizeCrew(raw, OFFICE)?.members[0]).toMatchObject({ root: `${OFFICE}/members/catalog/repo/services/catalog`, worktree: `${OFFICE}/members/catalog/repo` })
  })

  test('read without an office a copy has no place: the member stays only when the file names a root', () => {
    const raw = (root?: string): unknown => ({ v: 1, product: 'shop', members: [{ name: 'catalog', sessionId: 's', source: SHOP, owns: 'services/catalog', ...(root === undefined ? {} : { root }) }] })

    expect(normalizeCrew(raw())?.members).toEqual([])
    expect(normalizeCrew(raw('/somewhere/catalog'))?.members[0]).toMatchObject({ root: '/somewhere/catalog', source: SHOP, owns: 'services/catalog' })
    expect(normalizeCrew(raw('/somewhere/catalog'))?.members[0]?.worktree).toBeUndefined()
  })

  test('every field of a copy that is missing or unusable takes its default', () => {
    const one = (fields: Record<string, unknown>): Member | undefined => normalizeCrew({ v: 1, product: 'shop', members: [{ name: 'catalog', sessionId: 's', source: SHOP, ...fields }] }, OFFICE)?.members[0]

    expect(one({})).toMatchObject({ source: SHOP, owns: '', base: '', bring: [], root: `${OFFICE}/members/catalog/repo` })
    expect(one({ owns: 'services//catalog/', base: ' main ', bring: ['.env', 'config\\local.json'] })).toMatchObject({ owns: 'services/catalog', base: 'main', bring: ['.env', 'config/local.json'] })
    // Nothing, `.`, or what is no text at all: the whole repo.
    for (const owns of ['', '  ', '.', './', 7, null]) expect(one({ owns })?.owns).toBe('')
    // A path that climbs out, is absolute or names a drive is no path below the repo. The entry is unusable: read as
    // the whole repo it would hand the member everything.
    for (const owns of ['../other', '/etc', 'C:\\x', 'a/../..', '..']) expect(one({ owns })).toBeUndefined()
    for (const base of ['a b', '-x', 'x;rm', '`id`', 7, null]) expect(one({ base })?.base).toBe('')
    // A list of files: each read like a path below what the member owns, once.
    expect(one({ bring: ['.env', '.env', './.env', '../../.ssh/id_rsa', '/etc/passwd', 'C:\\secrets', '', 7, 'a/../b.json'] })?.bring).toEqual(['.env', 'b.json'])
    expect(one({ bring: '.env' })?.bring).toEqual([])
    // A source that is no folder on this machine is no source: without a root of its own the member has no place.
    expect(one({ source: 'code/shop' })).toBeUndefined()
    expect(one({ source: '//nas/code/shop' })).toBeUndefined()
    expect(one({ source: 'code/shop', root: '/Users/b/code/shop' })).toMatchObject({ root: '/Users/b/code/shop' })
    expect(one({ source: 'code/shop', root: '/Users/b/code/shop' })?.source).toBeUndefined()
    // A custom member has a desk, never a copy: it is kept, at its desk, with nothing of a copy.
    expect(one({ kind: 'custom', root: `${OFFICE}/members/catalog` })).toMatchObject({ name: 'catalog', kind: 'custom', root: `${OFFICE}/members/catalog` })
    expect(Object.keys(one({ kind: 'custom', root: `${OFFICE}/members/catalog`, owns: '../x', tree: '/Users/b/code/shop-feature' }) ?? {}).filter(field => ['source', 'owns', 'base', 'bring', 'worktree', 'tree'].includes(field))).toEqual([])
    // A member that works in place is not judged by an `owns` it has no use for.
    expect(one({ source: 'code/shop', root: '/Users/b/code/shop', owns: '../x' })).toMatchObject({ root: '/Users/b/code/shop' })
  })

  test('a member whose `owns` is unusable does not knock a colleague of the same repo off the roster', () => {
    const crew = normalizeCrew({ v: 1, product: 'shop', members: [{ name: 'catalog', sessionId: 's1', source: SHOP, owns: '../../etc' }, { name: 'payments', sessionId: 's2', source: SHOP, owns: 'services/payments' }] }, OFFICE)

    expect(crew?.members.map(member => [member.name, member.owns])).toEqual([['payments', 'services/payments']])
  })

  // Design E26 rests on it: a copy is parked on `crew/<name>/_home`, and no work's branch can be that one.
  test('no work id starts with `_`: a work item named `_home` in a hand-edited file is dropped', () => {
    const crew = normalizeCrew({ v: 1, product: 'shop', works: [{ id: '_home', title: 'x' }, { id: '_x', title: 'y' }, { id: 'W-1', title: 'z' }] }, OFFICE)

    expect(crew?.works.map(work => work.id)).toEqual(['W-1'])
  })

  test('roots a hand edit could break: two members of one repo whose paths overlap, a repo that touches the office, a desk that is not the member\u2019s own folder', () => {
    const at = (name: string, fields: Record<string, unknown>): Record<string, unknown> => ({ name, sessionId: `s-${name}`, ...fields })
    const names = (members: unknown[], office?: string): string[] => (normalizeCrew({ v: 1, product: 'shop', members }, office)?.members ?? []).map(member => member.name)

    // The earlier member stays.
    expect(
      names(
        [
          at('catalog', { source: SHOP, owns: 'services/catalog' }),
          at('twin', { source: SHOP, owns: 'services/catalog' }),
          at('inner', { source: SHOP, owns: 'services/catalog/api' }),
          at('outer', { source: SHOP, owns: 'services' }),
          at('whole', { source: SHOP }),
          at('payments', { source: SHOP, owns: 'services/payments' }),
          at('site', { source: '/Users/b/code/site', owns: 'services/catalog' }),
        ],
        OFFICE,
      ),
    ).toEqual(['catalog', 'payments', 'site'])
    // A member hired before copies answers for its whole root: a copy of a path in it, or around it, is dropped.
    expect(names([at('orders', { root: `${SHOP}/services/orders` }), at('api', { source: SHOP, owns: 'services/orders/api' }), at('whole', { source: SHOP }), at('catalog', { source: SHOP, owns: 'services/catalog' })], OFFICE)).toEqual(['orders', 'catalog'])
    // The repo of a copy may not touch the office.
    expect(names([at('inside', { source: `${OFFICE}/work` }), at('above', { source: '/Users/b/crew', owns: 'x' }), at('whole', { source: OFFICE }), at('catalog', { source: SHOP, owns: 'services/catalog' })], OFFICE)).toEqual(['catalog'])
    // Desks: the member's own folder, or a folder below desks/ as before.
    expect(
      names(
        [
          at('backlog', { kind: 'custom', root: `${OFFICE}/members/backlog` }),
          at('notes', { kind: 'custom', root: `${OFFICE}/members/backlog/notes` }),
          at('qa', { kind: 'custom', root: `${OFFICE}/members/other` }),
          at('all', { kind: 'custom', root: `${OFFICE}/members` }),
          at('old', { kind: 'custom', root: `${OFFICE}/desks/old` }),
          at('win', { kind: 'custom', root: `${OFFICE}/Members/win` }),
        ],
        OFFICE,
      ),
    ).toEqual(['backlog', 'old'])
    expect(names([at('backlog', { kind: 'custom', root: 'c:/users/B/crew/shop/MEMBERS/backlog' })], WIN_OFFICE)).toEqual(['backlog'])
  })

  test('firing a member that has a copy: its name and tag are retired like any other', () => {
    const after = removeMember(full, 'catalog')

    expect('error' in after ? [] : after.members.map(member => member.name)).toEqual(['orders', 'backlog'])
    expect('error' in after ? [] : after.retired).toEqual([{ name: 'catalog', tag: 'ca' }])
  })
})

describe('the launch of a member that works in a copy (design 11, "To be measured with a real session")', () => {
  const argvOf = (crew: CrewFile, member: Member): string[] => launchArgv({ claude: ['claude'], crew, member, pluginRoot: PLUGIN, office: OFFICE, fresh: true }).argv

  test('its own folder in the office is named to the engine: its service document lies above the folder its run starts in', () => {
    // Nobody answers a member's prompt, so a write the engine would ask about is a write that is refused. Whether the
    // engine asks about a file above the start folder is not measured; with the folder named, it has nothing to ask.
    const whole = hire(crewOf(), { root: SHOP, source: SHOP, owns: '', base: 'main' })
    const part = hire(crewOf(), { root: `${SHOP}/services/orders`, source: SHOP, owns: 'services/orders', base: 'main' })

    for (const { crew, member } of [whole, part]) {
      const argv = argvOf(crew, member)
      const at = argv.indexOf('--add-dir')

      expect(argv[at + 1], member.name).toBe(`${OFFICE}/members/${member.name}`)
      // The flag takes any number of values: the next flag ends them.
      expect(argv[at + 2], member.name).toBe('--permission-mode')
    }
  })

  test('a member that works in the hired folder itself is started without it', () => {
    const { crew, member } = hire(crewOf(), { root: SHOP })

    expect(argvOf(crew, member)).not.toContain('--add-dir')
  })
})

describe('relPath: a path below what a member owns (design E27)', () => {
  test('relative, no drive, no climb out; written with /', () => {
    expect(relPath('.env')).toBe('.env')
    expect(relPath('  android/key.properties ')).toBe('android/key.properties')
    expect(relPath('android\\key.properties')).toBe('android/key.properties')
    expect(relPath('./secrets//dev.env')).toBe('secrets/dev.env')
    expect(relPath('a/../b.json')).toBe('b.json')
    expect(relPath('my file.env')).toBe('my file.env')
  })

  test('anything else is no such path', () => {
    for (const bad of ['', '   ', '.', '..', '../x', 'a/../../x', '/etc/passwd', 'C:\\x', 'C:x', '\\\\nas\\share\\x', '//nas/share/x', 7, null, undefined, ['.env']]) expect(relPath(bad)).toBeUndefined()
  })
})

describe('addBring: what the boss had copied into a copy is kept for the next copy (design E27)', () => {
  const crew = hire(hire(crewOf(), { root: `${SHOP}/services/catalog`, source: SHOP, owns: 'services/catalog' }).crew, { name: 'orders', root: '/Users/b/code/orders' }).crew

  test('once per file, in the order they were brought, in the form crew.json reads back', () => {
    const one = addBring(crew, 'catalog', '.env')
    const two = 'error' in one ? one : addBring(one, 'catalog', 'config\\local.json')
    const again = 'error' in two ? two : addBring(two, 'catalog', './.env')

    expect('error' in again ? [] : findMember(again, 'catalog')?.bring).toEqual(['.env', 'config/local.json'])
    expect(findMember(crew, 'catalog')?.bring).toEqual([])
    expect('error' in again ? undefined : reread(again, OFFICE)).toEqual(again)
  })

  test('refused: an unknown member, a member that has no copy, a name that is no path below what it owns', () => {
    expect(addBring(crew, 'nobody', '.env')).toEqual({ error: 'No member named nobody.' })
    expect(addBring(crew, 'orders', '.env')).toEqual({ error: 'orders has no copy.' })
    expect(addBring(crew, 'catalog', '../payments/.env')).toEqual({ error: '"../payments/.env" is no path below what catalog owns.' })
    expect(addBring(crew, 'catalog', '/etc/passwd')).toEqual({ error: '"/etc/passwd" is no path below what catalog owns.' })
  })
})
