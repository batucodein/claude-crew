import { describe, expect, test } from 'claude-code/testing'

import { CUSTOM_DEFAULTS, SERVICE_DEFAULTS, addDev, addMember, changeRights, findMember, listedOff, lostRights, newCrew, normalizeCrew, rightsOf, setMember, storedCrew } from '../src/core/config'
import type { RightsStep } from '../src/core/config'
import { EVERY, PERMISSION_IDS, readGrants } from '../src/core/permissions'
import type { Grant, Rights } from '../src/core/permissions'
import type { CrewFile, Member } from '../src/core/types'

// `/crew allow` and `/crew deny` on the crew (PROTOCOL 19), and the crew.json of a Crew from before the catalog.

const OFFICE = '/Users/b/crew/shop'

function hire(crew: CrewFile, name: string, kind: 'service' | 'custom'): CrewFile {
  const result = addMember(crew, { name, kind, root: kind === 'service' ? `/code/${name}` : `${OFFICE}/members/${name}`, office: OFFICE, protect: [], sessionId: `s-${name}`, now: 2000, ...(kind === 'custom' ? { job: 'Notes.' } : {}) })

  if ('error' in result) throw new Error(result.error)

  return result.crew
}

function team(): CrewFile {
  const made = addDev(hire(hire(hire(newCrew('shop', 's-manager', 1000), 'orders', 'service'), 'payments', 'service'), 'minutes', 'custom'), { office: OFFICE, sessionId: 's-dev', now: 2000 })

  if ('error' in made) throw new Error(made.error)

  return made.crew
}

function grants(text: string): Grant[] {
  const read = readGrants(text.split(' '), 'usage')

  if ('error' in read) throw new Error(read.error)

  return read.grants
}

function change(crew: CrewFile, verb: 'allow' | 'deny', text: string): { crew: CrewFile; steps: RightsStep[] } {
  const done = changeRights(crew, verb, grants(text))

  if ('error' in done) throw new Error(done.error)

  return done
}

function rights(crew: CrewFile, name: string): Rights {
  const member = findMember(crew, name)

  if (member === undefined) throw new Error(`no member ${name}`)

  return rightsOf(crew, member)
}

const on = (crew: CrewFile, name: string): string[] => PERMISSION_IDS.filter(id => rights(crew, name).may[id])
const reread = (crew: CrewFile): CrewFile | undefined => normalizeCrew(JSON.parse(JSON.stringify(storedCrew(crew, OFFICE))), OFFICE)

describe('one member', () => {
  test('given and taken: only it changes, only what differs from its kind is written, and the file gives it back', () => {
    const crew = team()
    const given = change(crew, 'allow', 'orders pr mcp:github')

    expect(given.steps).toEqual([{ name: 'orders', items: [{ kind: 'may', id: 'push' }, { kind: 'may', id: 'read-remote' }, { kind: 'may', id: 'pr' }, { kind: 'mcp', name: 'github' }], still: [], stuck: [], cold: true }])
    expect(findMember(given.crew, 'orders')?.settings).toEqual({ may: { push: true, 'read-remote': true, pr: true }, servers: ['github'] })
    expect(findMember(given.crew, 'payments')).toEqual(findMember(crew, 'payments'))
    expect(reread(given.crew)).toEqual(given.crew)

    const back = change(given.crew, 'deny', 'orders push,read-remote mcp:*')

    expect(back.steps[0]).toMatchObject({ still: [], cold: true })
    expect(back.crew).toEqual(crew)
  })

  test('its next prompt is written anew only where the tools, a server or the settings changed', () => {
    const cold = (verb: 'allow' | 'deny', text: string, crew = team()): boolean[] => change(crew, verb, text).steps.map(step => step.cold)

    expect(cold('allow', 'orders pr')).toEqual([false])
    expect(cold('allow', 'orders web')).toEqual([true])
    expect(cold('allow', 'orders settings')).toEqual([true])
    expect(cold('allow', 'orders skill:a')).toEqual([true])
    // The second skill, and one of several that goes: the tool list stays as it is.
    const one = change(team(), 'allow', 'orders skill:a').crew

    expect(cold('allow', 'orders skill:b', one)).toEqual([false])
    expect(cold('deny', 'orders skill:a', change(one, 'allow', 'orders skill:b').crew)).toEqual([false])
    expect(cold('deny', 'orders skill:a', one)).toEqual([true])
  })

  test('several in one line, a member named twice told once; a name that is none changes nothing', () => {
    const crew = team()
    const done = change(crew, 'allow', 'orders push / payments,minutes read / orders skill:a')

    expect(done.steps.map(step => [step.name, step.items.length])).toEqual([['orders', 2], ['payments', 1], ['minutes', 1]])
    expect(changeRights(crew, 'allow', grants('orders push / ghost push'))).toEqual({ error: 'No member named ghost.' })
    expect(changeRights(crew, 'allow', grants('manager push'))).toMatchObject({ error: expect.stringContaining('the manager is your own session') })
  })

  test('nothing changed: the step says so and the crew is what it was', () => {
    const crew = team()

    expect(change(crew, 'allow', 'orders edit').steps).toEqual([{ name: 'orders', items: [], still: [], stuck: [], cold: false }])
    expect(change(crew, 'allow', 'orders edit').crew).toEqual(crew)
  })

  test('everything, and back to the start of its kind', () => {
    const all = change(team(), 'allow', 'minutes everything').crew

    expect(on(all, 'minutes')).toEqual([...PERMISSION_IDS])
    expect(rights(all, 'minutes')).toMatchObject({ skills: [EVERY], servers: [EVERY], plugins: [EVERY] })
    expect(change(all, 'deny', 'minutes everything').crew).toEqual(team())
    expect(on(change(all, 'deny', 'minutes everything,web').crew, 'minutes')).toEqual(['edit', 'run', 'agents'])
  })
})

describe('all', () => {
  test('given to everybody: to those who are there and to whoever is hired later, not to the member that changes Crew', () => {
    const given = change(team(), 'allow', 'all read')

    expect(given.steps.map(step => step.name)).toEqual(['orders', 'payments', 'minutes'])
    for (const name of ['orders', 'payments', 'minutes']) expect(rights(given.crew, name).may['read-remote']).toBe(true)
    expect(rights(given.crew, 'crew-dev').may['read-remote']).toBe(false)
    // Nothing is written for a member that has it with its kind.
    expect(findMember(given.crew, 'orders')?.settings).toEqual({})

    const later = hire(given.crew, 'catalog', 'service')

    expect(rights(later, 'catalog').may['read-remote']).toBe(true)
    expect(reread(later)).toEqual(later)
  })

  test('taken from everybody: also where somebody had it as its own, and from the member that changes Crew', () => {
    const some = change(change(team(), 'allow', 'orders pr / crew-dev push').crew, 'allow', 'all push').crew
    const none = change(some, 'deny', 'all push')

    for (const name of ['orders', 'payments', 'minutes', 'crew-dev']) expect(on(none.crew, name).filter(id => id === 'push' || id === 'pr')).toEqual([])
    expect(none.steps.find(step => step.name === 'orders')).toMatchObject({ items: [{ kind: 'may', id: 'push' }, { kind: 'may', id: 'pr' }], still: ['read-remote'] })
    expect(rights(hire(none.crew, 'catalog', 'service'), 'catalog').may.push).toBe(false)
  })

  test('a name for all: those with a list of their own have both', () => {
    const own = change(team(), 'allow', 'orders skill:a').crew
    const both = change(own, 'allow', 'all skill:b').crew

    expect(rights(both, 'orders').skills).toEqual(['a', 'b'])
    expect(rights(both, 'payments').skills).toEqual(['b'])
    expect(rights(both, 'crew-dev').skills).toEqual([])
    expect(rights(change(both, 'deny', 'all skill:b').crew, 'orders').skills).toEqual(['a'])
  })
})

describe('the tool list the boss set by hand says what the four permissions of tools are', () => {
  test('a list of its own stands before what everybody was given; what everybody is given after it is given', () => {
    const everybody = change(team(), 'allow', 'all agents,web').crew
    const listed = setMember(everybody, 'orders', { tools: 'Read,Grep' })

    if ('error' in listed) throw new Error(listed.error)

    expect(on(listed, 'orders')).toEqual([])
    expect(on(listed, 'payments')).toEqual(['edit', 'run', 'web', 'agents'])
    expect(on(change(listed, 'allow', 'all web').crew, 'orders')).toEqual(['web'])

    // Not the other way round: what was taken from everybody is given to one by name, not by a list that holds the tool.
    const whole = setMember(change(team(), 'deny', 'all run').crew, 'orders', { tools: null })

    if ('error' in whole) throw new Error(whole.error)

    expect(on(whole, 'orders')).toEqual(['edit', 'web', 'agents'])
    expect(listedOff(whole, findMember(whole, 'orders') as Member)).toEqual(['run'])
    expect(on(change(whole, 'allow', 'orders run').crew, 'orders')).toEqual(['edit', 'run', 'web', 'agents'])
    expect(on(change(whole, 'allow', 'all run').crew, 'orders')).toEqual(['edit', 'run', 'web', 'agents'])

    // The same where the list was there first.
    const before = setMember(team(), 'orders', { tools: 'Read,Bash' })

    if ('error' in before) throw new Error(before.error)

    expect(on(change(before, 'deny', 'all run').crew, 'orders')).toEqual([])
    expect(on(change(before, 'deny', 'orders run').crew, 'orders')).toEqual([])
    expect(listedOff(before, findMember(before, 'orders') as Member)).toEqual([])
  })

  test('tools=Read,Glob,Grep: neither files nor programs; one given on top is given', () => {
    const set = setMember(team(), 'orders', { tools: 'Read,Glob,Grep' })

    if ('error' in set) throw new Error(set.error)

    expect(on(set, 'orders')).toEqual([])
    expect(on(change(set, 'allow', 'orders run').crew, 'orders')).toEqual(['run'])
  })
})

describe('a crew.json of a Crew from before the catalog', () => {
  const old = (settings: object = {}, custom: object = { mcp: true, userSettings: true }): unknown => ({
    ...JSON.parse(JSON.stringify(team())),
    defaults: { service: { model: 'sonnet', push: false, mcp: false, userSettings: false }, custom: { model: 'sonnet', push: false, ...custom } },
    members: [{ name: 'minutes', kind: 'custom', root: `${OFFICE}/members/minutes`, sessionId: 's-minutes', tag: 'no', job: 'Notes.', settings }],
  })

  test('what custom members had by default is not taken over, and is named once', () => {
    const crew = normalizeCrew(old(), OFFICE)

    if (crew === undefined) throw new Error('no crew')

    expect(rights(crew, 'minutes')).toMatchObject({ skills: [], servers: [], plugins: [] })
    expect(on(crew, 'minutes')).toEqual(['edit', 'run', 'web', 'agents'])
    expect(lostRights(old())).toEqual([{ name: 'minutes', words: ['mcp:*', 'settings', 'skill:*', 'plugin:*'] }])
    // Turned off for all of them, or for this one: nothing was lost.
    expect(lostRights(old({}, { mcp: false, userSettings: false }))).toEqual([])
    expect(lostRights(old({ mcp: false, userSettings: false }))).toEqual([])
    // What the boss had said for that member is kept, so it is not named as gone.
    expect(lostRights(old({ mcp: true, userSettings: false }))).toEqual([])
    // A file that knows the catalog has nothing to tell.
    expect(lostRights(JSON.parse(JSON.stringify(storedCrew(team(), OFFICE))))).toBeUndefined()
    expect(lostRights(undefined)).toBeUndefined()
  })

  test('one with a repository that had the settings had the plugins with them, and the skills where it had the tool for them', () => {
    const file = (settings: object, service: object = {}): unknown => ({ ...(old() as object), defaults: { service: { push: false, mcp: false, userSettings: false, ...service }, custom: { mcp: true, userSettings: true } }, members: [{ name: 'orders', kind: 'service', root: '/code/orders', sessionId: 's-orders', tag: 'or', settings }] })

    expect(lostRights(file({}))).toEqual([])
    expect(lostRights(file({ push: true, mcp: true, tools: null }))).toEqual([])
    expect(lostRights(file({ userSettings: true }))).toEqual([{ name: 'orders', words: ['plugin:*'] }])
    expect(lostRights(file({ userSettings: true, tools: null }))).toEqual([{ name: 'orders', words: ['skill:*', 'plugin:*'] }])
    expect(lostRights(file({ tools: 'Read,Skill' }, { userSettings: true }))).toEqual([{ name: 'orders', words: ['skill:*', 'plugin:*'] }])
    expect(lostRights(old({ tools: 'Bash,Read' }))).toEqual([{ name: 'minutes', words: ['mcp:*', 'settings', 'plugin:*'] }])
  })

  test('a member’s own "no" stands before a "yes" of its kind, as it did', () => {
    const crew = normalizeCrew({ ...(old() as object), defaults: { service: { push: true }, custom: { push: true, mcp: false, userSettings: false } }, members: [{ name: 'minutes', kind: 'custom', root: `${OFFICE}/members/minutes`, sessionId: 's-minutes', tag: 'no', job: 'Notes.', settings: { push: false } }, { name: 'orders', kind: 'service', root: '/code/orders', sessionId: 's-orders', tag: 'or', settings: { mcp: false, userSettings: false } }] }, OFFICE)

    if (crew === undefined) throw new Error('no crew')

    expect(on(crew, 'minutes')).toEqual(['edit', 'run', 'web', 'agents'])
    expect(on(crew, 'orders')).toEqual(['edit', 'run', 'push', 'push-any', 'read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin'])
    expect(rights(change(crew, 'allow', 'all settings').crew, 'orders').may.settings).toBe(true)
  })

  test('what this Crew writes opens nothing in an older one: its three switches stand there shut', () => {
    const stored = storedCrew(change(team(), 'allow', 'minutes everything').crew, OFFICE) as { defaults: Record<string, object>; members: { settings: object }[] }

    for (const kind of ['service', 'custom']) expect(stored.defaults[kind]).toMatchObject({ push: false, mcp: false, userSettings: false })
    for (const member of stored.members) for (const key of ['push', 'mcp', 'userSettings']) expect(member.settings).not.toHaveProperty(key)
    // Saved once by an older one, which drops what it does not know: shut, and nothing of its own defaults comes back.
    const { may: _a, skills: _b, servers: _c, plugins: _d, ...service } = { ...SERVICE_DEFAULTS, push: false, mcp: false, userSettings: false }
    const { may: _e, skills: _f, servers: _g, plugins: _h, ...custom } = { ...CUSTOM_DEFAULTS, push: false, mcp: false, userSettings: false }
    const back = normalizeCrew({ ...JSON.parse(JSON.stringify(stored)), defaults: { service, custom } }, OFFICE)

    expect(back?.defaults.custom).toEqual(CUSTOM_DEFAULTS)
  })
})
