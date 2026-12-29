// A submanager in the crew file (PROTOCOL 21): how it is made, what it has at the start, whose names it may take, how its
// sessions are started, and what of it is left after a Crew that knows no submanagers has written the file. Who stands
// under whom is src/core/circles.ts.

import { describe, expect, test } from 'claude-code/testing'

import { ended, isSub, leadOf, membersOf, readModules } from '../src/core/circles'
import {
  CUSTOM_DEFAULTS,
  START_STAMP,
  SUB_SETTINGS,
  addMember,
  addSub,
  changeRights,
  defaultsOf,
  dirsByFlag,
  effective,
  extraDirs,
  findMember,
  launchArgv,
  launchKey,
  leadPlaces,
  limitOf,
  nameFromPath,
  newCrew,
  normalizeCrew,
  productNameError,
  removeMember,
  rightsOf,
  seatNameError,
  setLimit,
  setMember,
  startKind,
  storedCrew,
  subNameError,
  toolsOf,
  windowArgv,
} from '../src/core/config'
import { readGrants, startMay } from '../src/core/permissions'
import type { CrewFile, Member } from '../src/core/types'
import { OFFICE, WIN_OFFICE, books, done, modular, order, placed, withSub } from '../tests/helpers/modules'

const CREW = modular()

function seat(crew: CrewFile, name: string): Member {
  const member = findMember(crew, name)

  if (member === undefined) throw new Error(`no ${name}`)

  return member
}

const errorOf = (got: object): string => ('error' in got ? String(got.error) : '')
const sub = (crew: CrewFile, name: string): ReturnType<typeof addSub> => addSub(crew, { name, office: OFFICE, sessionId: `new-${name}`, now: 9000 })
const custom = (crew: CrewFile, name: string): ReturnType<typeof addMember> => addMember(crew, { name, kind: 'custom', root: `${OFFICE}/members/${name}`, office: OFFICE, protect: [], sessionId: `new-${name}`, now: 9000 })
/** The crew after `billing` was let go and the manager took over, as the office does it. */
const fired = (crew: CrewFile, name = 'billing'): CrewFile => done(removeMember({ ...crew, modules: ended(crew, name, 'manager') }, name))
const reread = (crew: CrewFile, office = OFFICE): CrewFile => {
  const read = normalizeCrew(JSON.parse(JSON.stringify(storedCrew(crew, office))), office)

  if (read === undefined) throw new Error('no crew')

  return { ...read, modules: readModules(JSON.parse(JSON.stringify(crew.modules)), read) ?? {} }
}

describe('a submanager is made', () => {
  test('a custom member at a desk of its own, with settings of its own and an empty module', () => {
    const plain = newCrew('shop', 's-manager', 1000)
    const { crew, member } = done(addSub(plain, { name: ' billing ', office: OFFICE, sessionId: 's-billing', now: 5000 }))

    expect(member).toEqual({
      name: 'billing',
      kind: 'custom',
      root: `${OFFICE}/members/billing`,
      sessionId: 's-billing',
      tag: 'bi',
      hiredAt: 5000,
      started: false,
      paused: false,
      job: 'Leads the module billing',
      settings: { model: 'opus', effort: 'high', tools: 'Read,Edit,Write,Glob,Grep', may: { run: false, web: false, agents: false } },
    })
    expect(crew.modules).toEqual({ billing: [] })
    expect([isSub(crew, 'billing'), leadOf(crew, 'billing')]).toEqual([true, 'manager'])
    // What it was given is left alone.
    expect(plain).toEqual(newCrew('shop', 's-manager', 1000))
  })

  test('it stands behind the others, and the other modules stay', () => {
    const { crew } = done(sub(CREW, 'stock'))

    expect(crew.members.map(one => one.name)).toEqual([...CREW.members.map(one => one.name), 'stock'])
    expect(crew.modules).toEqual({ billing: ['payments', 'invoices'], sales: ['orders'], stock: [] })
  })

  test('refused: a name that is no name, one that is taken, a session that has a seat', () => {
    expect(errorOf(sub(CREW, 'Billing'))).toStartWith('A name has 2 to 24 characters')
    expect(errorOf(sub(CREW, 'nul'))).toBe('"nul" is a device name on Windows.')
    expect(errorOf(sub(CREW, 'manager'))).toBe('"manager" is reserved.')
    expect(errorOf(sub(CREW, 'billing'))).toBe('"billing" is already on the crew.')
    expect(errorOf(sub(CREW, 'orders'))).toBe('"orders" is already on the crew.')
    expect(errorOf(addSub(CREW, { name: 'stock', office: OFFICE, sessionId: 's-orders', now: 1 }))).toBe('That session already has a seat (orders).')
  })
})

describe('names', () => {
  test('the words of the commands about notes and modules are no names for a new seat; a member that has one stays on the team', () => {
    for (const word of ['shared', 'decision', 'decisions', 'notes', 'module', 'modules']) {
      expect([word, seatNameError(word, CREW), subNameError(word, CREW)]).toEqual([word, `"${word}" is reserved.`, `"${word}" is reserved.`])
      // A product has no notes to be mistaken for.
      expect([word, productNameError(word)]).toEqual([word, undefined])

      const old = normalizeCrew({ v: 1, product: 'shop', members: [{ name: word, kind: 'custom', sessionId: 's-1' }] }, OFFICE)

      expect(old?.members.map(one => one.name)).toEqual([word])
      expect(seatNameError(word, old ?? CREW)).toBe(`"${word}" is already on the crew.`)
      // A folder of that name gets the first name that is free.
      expect(nameFromPath(`/code/${word}`, CREW)).toBe(`svc-${word}`)
    }
    for (const word of ['note', 'share', 'sheet', 'module-a']) expect([word, seatNameError(word, CREW)]).toEqual([word, undefined])
  })

  test('a module that is gone: no ordinary member takes its name, by name or by folder; a submanager may', () => {
    const after = fired(CREW)

    expect(after.modules).toEqual({ sales: ['orders'], billing: ['payments', 'invoices'] })
    expect(seatNameError('billing', after)).toBe('"billing" was a module before; only a submanager can have that name again.')
    expect(errorOf(custom(after, 'billing'))).toBe('"billing" was a module before; only a submanager can have that name again.')
    expect(nameFromPath('/code/billing', after)).toBe('billing-2')
    expect(subNameError('billing', after)).toBeUndefined()
    // The same where only the file of positions still knows it.
    expect(seatNameError('billing', { ...after, retired: [] })).toBe('"billing" was a module before; only a submanager can have that name again.')
  })

  test('the name of an ordinary member that is gone is no submanager’s either', () => {
    const after = done(removeMember(CREW, 'catalog'))

    expect(subNameError('catalog', after)).toBe('"catalog" was on the crew before; a name is not used twice.')
    expect(errorOf(sub(after, 'catalog'))).toBe('"catalog" was on the crew before; a name is not used twice.')
  })

  test('used again: the old entry keeps the tag alone, the new seat has another tag and an empty module, also after a read of the file', () => {
    const again = done(sub(fired(CREW), 'billing'))

    expect(CREW.members.find(one => one.name === 'billing')?.tag).toBe('bi')
    expect(again.member.tag).toBe('bil')
    expect(again.crew.retired).toEqual([{ name: '', tag: 'bi' }])
    expect(again.crew.modules).toEqual({ sales: ['orders'], billing: [] })
    expect(reread(again.crew)).toEqual(again.crew)

    // And once more: three tags, none twice.
    const third = done(sub(fired(again.crew), 'billing'))

    expect(third.member.tag).not.toMatch(/^bil?$/)
    expect(third.crew.retired).toEqual([{ name: '', tag: 'bi' }, { name: '', tag: 'bil' }])
    expect(reread(third.crew)).toEqual(third.crew)
  })
})

describe('what it has at the start', () => {
  test('opus, high, and the tools to read, search and write; no shell, no web, no helper agents', () => {
    const settings = effective(CREW, seat(CREW, 'billing'))

    expect([settings.model, settings.effort]).toEqual(['opus', 'high'])
    expect(toolsOf(settings)).toEqual({ only: ['Read', 'Edit', 'Write', 'Glob', 'Grep'] })
    expect(settings.may).toEqual(startMay('sub'))
    expect(startMay('sub')).toEqual({ ...startMay('custom'), run: false, web: false, agents: false })
    expect(startMay('sub').edit).toBe(true)
    expect(launchKey(settings)).toBe(`opus|high|Read,Edit,Write,Glob,Grep||||s${START_STAMP}`)
    expect(['billing', 'orders', 'crew-dev'].map(name => startKind(CREW, seat(CREW, name)))).toEqual(['sub', 'service', 'service'])
  })

  test('`default` goes back to that and not to what a custom member has', () => {
    const bare = done(setMember(CREW, 'billing', { model: 'default', effort: 'default', tools: 'default' }))

    expect(seat(bare, 'billing').settings).toEqual({})
    expect(effective(bare, seat(bare, 'billing'))).toEqual(effective(CREW, seat(CREW, 'billing')))
    expect(defaultsOf(bare, seat(bare, 'billing'))).toMatchObject({ model: 'opus', effort: 'high', tools: SUB_SETTINGS.tools, autocompact: CUSTOM_DEFAULTS.autocompact })
    // Without its place in the file of positions it is a custom member like any other.
    expect(effective({ ...bare, modules: {} }, seat(bare, 'billing')).tools).toBeNull()
  })

  test('what is set for everybody holds for it too: a limit, a permission', () => {
    const limited = done(setLimit(CREW, 'all', '5')).crew

    expect(limitOf(limited, 'billing')).toBe(5)

    const given = done(changeRights(limited, 'allow', done(readGrants(['all', 'push'], 'usage')).grants))

    expect(rightsOf(given.crew, seat(given.crew, 'billing')).may).toEqual({ ...startMay('sub'), push: true })
  })

  test('given the shell and the web it has them; `deny everything` leaves what a submanager starts with, not what a custom member does', () => {
    const grant = (verb: 'allow' | 'deny', crew: CrewFile, ...words: string[]): CrewFile => done(changeRights(crew, verb, done(readGrants(['billing', ...words], 'usage')).grants)).crew
    const more = grant('allow', CREW, 'run', 'web')

    expect(toolsOf(effective(more, seat(more, 'billing')))).toEqual({ only: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'PowerShell', 'WebSearch', 'WebFetch'] })

    const back = grant('deny', more, 'everything')

    expect(rightsOf(back, seat(back, 'billing')).may).toEqual(startMay('sub'))
  })
})

describe('the file crew.json', () => {
  test('it reads back as it was, here and in an office that was moved', () => {
    expect(reread(CREW)).toEqual(CREW)
    expect(storedCrew(CREW, OFFICE)).not.toHaveProperty('modules')
    expect(findMember(normalizeCrew(JSON.parse(JSON.stringify(storedCrew(CREW, OFFICE))), '/srv/shop') ?? CREW, 'billing')?.root).toBe('/srv/shop/members/billing')
  })

  test('it is written with every setting that is its own, whatever the boss sent back to the default: for an older Crew it is a custom member', () => {
    const bare = done(setMember(CREW, 'billing', { model: 'default', effort: 'low', tools: 'default' }))
    const stored = (storedCrew(bare, OFFICE).members as Member[]).find(one => one.name === 'billing')

    expect(stored?.settings).toEqual({ ...SUB_SETTINGS, effort: 'low' })
    // Read without the positions, as an older Crew reads it.
    const older = normalizeCrew(JSON.parse(JSON.stringify(storedCrew(bare, OFFICE))), OFFICE) ?? CREW

    expect(toolsOf(effective(older, seat(older, 'billing')))).toEqual({ only: ['Read', 'Edit', 'Write', 'Glob', 'Grep'] })
    expect(effective(older, seat(older, 'billing')).model).toBe('opus')
    // Nobody else's settings are touched.
    expect((storedCrew(bare, OFFICE).members as Member[]).filter(one => one.name !== 'billing' && one.name !== 'sales' && one.name !== 'crew-dev').map(one => one.settings)).toEqual([{}, {}, {}, {}])
  })

  test('one the boss gave a shell keeps its tools list on an older Crew, with the shell', () => {
    const given = done(setMember(CREW, 'billing', { may: { run: true } }))
    const older = normalizeCrew(JSON.parse(JSON.stringify(storedCrew(given, OFFICE))), OFFICE) ?? CREW

    expect(toolsOf(effective(older, seat(older, 'billing')))).toEqual({ only: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'PowerShell'] })
  })
})

describe('how its sessions are started', () => {
  const kit = { file: '/kit/billing.json', settings: '/kit/billing.run.json', strict: true }
  const input = (crew: CrewFile, name: string, office = OFFICE): Omit<Parameters<typeof launchArgv>[0], 'fresh'> => ({ claude: ['claude'], crew, member: seat(crew, name), pluginRoot: '/tools/crew', office })
  /** What stands behind `--add-dir`, up to the next flag. */
  const dirs = (argv: string[]): string[] => {
    const at = argv.indexOf('--add-dir')
    const rest = at < 0 ? [] : argv.slice(at + 1)

    return rest.slice(0, rest.findIndex(word => word.startsWith('--')))
  }
  const LED = [`${OFFICE}/members`, `${OFFICE}/work`, '/Users/b/code/invoices']

  test('a run is given the members’ folders, the work items, and the roots of members that lie outside the office', () => {
    const { argv, env } = launchArgv({ ...input(CREW, 'billing'), fresh: true, kit })

    expect(dirs(argv)).toEqual(LED)
    expect(argv[argv.indexOf('--add-dir') + LED.length + 1]).toBe('--permission-mode')
    expect(argv.slice(argv.indexOf('--model'), argv.indexOf('--model') + 4)).toEqual(['--model', 'opus', '--effort', 'high'])
    expect(argv.slice(argv.indexOf('--tools'), argv.indexOf('--tools') + 2)).toEqual(['--tools', 'Read,Edit,Write,Glob,Grep'])
    expect(env.CREW_SEAT).toBe('billing')
  })

  test('a move changes nothing of it: whoever leads the module starts with the same words', () => {
    const moved = placed(CREW, ['invoices'], 'sales')

    expect(membersOf(moved, 'billing')).toEqual(['payments'])
    expect(launchArgv({ ...input(moved, 'billing'), fresh: false, kit }).argv).toEqual(launchArgv({ ...input(CREW, 'billing'), fresh: false, kit }).argv)
    expect(extraDirs(OFFICE, moved, seat(moved, 'sales'), undefined)).toEqual(LED)
  })

  test('everybody else has the folder they had: one in a copy its own, a desk and a member in the boss’s folder none', () => {
    expect(['payments', 'invoices', 'crew-dev'].map(name => extraDirs(OFFICE, CREW, seat(CREW, name), undefined))).toEqual([[`${OFFICE}/members/payments`], [], []])
    expect(extraDirs(OFFICE, { ...CREW, modules: {} }, seat(CREW, 'billing'), undefined)).toEqual([])
    expect(extraDirs(OFFICE, CREW, seat(CREW, 'invoices'), { dir: `${OFFICE}/members/invoices` })).toEqual([`${OFFICE}/members/invoices`])
  })

  test('its window has all of them in its settings file, and none in the flags; without a kit they stand in the flags', () => {
    const window = windowArgv({ ...input(CREW, 'billing'), kit }).argv
    const run = launchArgv({ ...input(CREW, 'billing'), fresh: false, kit }).argv

    expect(window).not.toContain('--add-dir')
    for (const word of LED) expect(window).not.toContain(word)
    // Nothing beside them went with them.
    expect(run.slice(run.indexOf('--permission-mode'), run.indexOf('--permission-mode') + 2)).toEqual(window.slice(window.indexOf('--permission-mode'), window.indexOf('--permission-mode') + 2))
    expect(window[window.indexOf('--effort') + 2]).toBe('--permission-mode')
    expect(dirs(windowArgv(input(CREW, 'billing')).argv)).toEqual(LED)
  })

  test('skills that lie below a folder of its own need the flag in a window; a submanager starts in the folder its skills lie in', () => {
    expect(['billing', 'payments'].map(name => dirsByFlag(OFFICE, seat(CREW, name), { copied: true }))).toEqual([false, true])
    expect(dirsByFlag(OFFICE, seat(CREW, 'payments'), {})).toBe(false)
    expect(windowArgv({ ...input(CREW, 'billing'), kit: { ...kit, copied: true } }).argv).not.toContain('--add-dir')
    expect(dirs(windowArgv({ ...input(CREW, 'payments'), kit: { ...kit, copied: true } }).argv)).toEqual([`${OFFICE}/members/payments`])
  })

  test('on Windows, with the office’s own separator', () => {
    const win = modular(WIN_OFFICE, 'D:\\code')

    expect(extraDirs(WIN_OFFICE, win, seat(win, 'billing'), undefined)).toEqual([`${WIN_OFFICE}\\members`, `${WIN_OFFICE}\\work`, 'D:\\code\\invoices'])
  })
})

describe('what it may touch beside its own folder', () => {
  const at = (path: string): string => `${OFFICE}/${path}`

  test('its members, the work items it has a part in, the texts of modules that are gone; it writes one folder in each item', () => {
    expect(leadPlaces(CREW, books(order('manager', 'billing', 'W-3')), OFFICE, 'billing')).toEqual({
      reads: [at('work/W-3'), at('work/modules'), at('members/payments'), '/Users/b/code/invoices'],
      writes: [at('work/W-3/modules/billing')],
    })
    expect(leadPlaces(CREW, books(), OFFICE, 'billing')).toEqual({ reads: [at('work/modules'), at('members/payments'), '/Users/b/code/invoices'], writes: [] })
  })

  test('whoever has open work from it, wherever that one stands by now, with the item it is in', () => {
    const moved = placed(CREW, ['payments'], 'sales')

    expect(leadPlaces(moved, books(order('billing', 'payments', 'W-4')), OFFICE, 'billing')?.reads).toEqual([at('work/W-4'), at('work/modules'), at('members/payments'), '/Users/b/code/invoices'])
    expect(leadPlaces(moved, books(), OFFICE, 'billing')?.reads).toEqual([at('work/modules'), '/Users/b/code/invoices'])
    // The new one reads it too, and not the work it still does for the old one.
    expect(leadPlaces(moved, books(order('billing', 'payments', 'W-4')), OFFICE, 'sales')?.reads).toEqual([at('work/modules'), at('members/orders'), at('members/payments')])
  })

  test('a question, an order of somebody else, the onboarding and an id that is no folder give nothing', () => {
    const open = books(order('orders', 'billing', 'W-5', { kind: 'ask' }), order('manager', 'orders', 'W-6'), order('office', 'billing', 'onboard'), order('manager', 'billing', '../..'))

    // Neither does an order to somebody no submanager can order: the folder with the clone of Crew's code stays closed.
    expect(leadPlaces(CREW, books(order('billing', 'crew-dev', 'W-8'), order('billing', 'sales', 'W-8')), OFFICE, 'billing')?.reads).toEqual([at('work/W-8'), at('work/modules'), at('members/payments'), '/Users/b/code/invoices'])
    expect(leadPlaces(CREW, open, OFFICE, 'billing')).toEqual({ reads: [at('work/modules'), at('members/payments'), '/Users/b/code/invoices'], writes: [] })
  })

  test('nobody else has such places: a member, the member that changes Crew, a name that is gone, a crew without modules', () => {
    for (const name of ['orders', 'crew-dev', 'nobody']) expect([name, leadPlaces(CREW, books(), OFFICE, name)]).toEqual([name, undefined])
    const { modules: _modules, ...flat } = CREW

    expect(leadPlaces(flat, books(), OFFICE, 'billing')).toBeUndefined()
  })
})

test('a flat crew: a file of positions that is empty or not there changes no setting, no flag and no name', () => {
  const { modules: _modules, ...plain } = modular()
  const flat: CrewFile = { ...plain, members: plain.members.filter(one => one.name !== 'billing' && one.name !== 'sales') }

  for (const member of flat.members) {
    expect(effective({ ...flat, modules: {} }, member)).toEqual(effective(flat, member))
    expect(launchArgv({ claude: ['claude'], crew: { ...flat, modules: {} }, member, pluginRoot: '/tools/crew', office: OFFICE, fresh: true })).toEqual(launchArgv({ claude: ['claude'], crew: flat, member, pluginRoot: '/tools/crew', office: OFFICE, fresh: true }))
  }
  expect(seatNameError('billing', { ...flat, modules: {} })).toBeUndefined()
  expect(withSub(flat, 'stock').modules).toEqual({ stock: [] })
})
