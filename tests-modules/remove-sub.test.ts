// A submanager that is let go (PROTOCOL 21): what the boss reads before, who has its work afterwards, and which of its files
// stay. The order of the steps is the office's (src/host/host.ts); a member with a repository is in tests/office-remove.test.ts.

import { describe, expect, test } from 'claude-code/testing'

import { ended, readModules } from '../src/core/circles'
import { findMember, removeMember } from '../src/core/config'
import { FIRE, LOOKED_INTO, firedText, fireAsk, handedOn, noEnd, noLoss, sortOffice } from '../src/core/remove'
import type { CrewFile, DirEntry } from '../src/core/types'
import { asideMember, dropFormerNotes, dropSeatFiles, finishMember, formerOf, lossOf, waiting, whoOf } from '../src/host/remove'
import { officePaths } from '../src/io/office'
import { diskOf } from '../tests/helpers/disk'
import { fakeSys } from '../tests/helpers/fakesys'
import type { FakeSys } from '../tests/helpers/fakesys'
import { OFFICE, books, done, modular, order, placed } from '../tests/helpers/modules'

const CREW = modular()
const PATHS = officePaths(OFFICE)
const LEDGER = books(order('manager', 'billing', 'W-3'), order('billing', 'payments', 'W-3'), order('billing', 'orders', 'W-4'), order('sales', 'orders', 'W-3'), order('payments', 'billing', 'W-3', { kind: 'escalate' }), order('office', 'billing', 'onboard'))
/** A computer that can move and delete folders, and has no `claude`. */
function machine(): FakeSys {
  const sys = fakeSys()
  const disk = diskOf(sys)

  sys.onExec((argv, opts) => disk.exec(argv, opts) ?? { code: -1, stdout: '', stderr: 'no such command' })

  return sys
}

const dir = (name: string): DirEntry => ({ name, kind: 'dir', size: 0, mtimeMs: 0 })
const file = (name: string): DirEntry => ({ name, kind: 'file', size: 1, mtimeMs: 0 })
const MODULE = '# billing\n\npayments takes the money.\n'

describe('the question', () => {
  const ask = (crew: CrewFile, to: string, ledger = LEDGER, over: object = {}): string => fireAsk({ ...noLoss('billing'), ...over }, { handed: handedOn(crew, ledger, 'billing', to) }).question

  test('its members, the open work it gave, its own part, who takes over, and what stays', () => {
    expect(handedOn(CREW, LEDGER, 'billing', 'manager')).toEqual({ to: 'manager', team: ['payments', 'invoices'], gave: [{ seat: 'payments', work: 'W-3' }, { seat: 'orders', work: 'W-4' }], part: ['W-3'] })
    expect(ask(CREW, 'manager', LEDGER, { moduleText: true })).toBe(
      [
        'Fire billing and delete its files. Are you sure?',
        'This deletes its folder, its notes, its card and its conversation.',
        'The manager takes over: payments, invoices.',
        'Open work it gave goes to the manager too: payments on W-3, orders on W-4.',
        'So does its own part in W-3.',
        'The notes and decisions of its module stay, and its MODULE.md as work/modules/billing.md.',
      ].join('\n'),
    )
    expect(fireAsk(noLoss('billing'), { handed: handedOn(CREW, LEDGER, 'billing', 'sales') })).toMatchObject({ yes: FIRE, no: 'Cancel' })
  })

  test('another submanager takes over; one without members and without work', () => {
    expect(ask(CREW, 'sales').split('\n').slice(2, 5)).toEqual(['sales takes over: payments, invoices.', 'Open work it gave goes to sales too: payments on W-3, orders on W-4.', 'So does its own part in W-3.'])
    expect(ask(placed(CREW, ['payments', 'invoices'], 'manager'), 'manager', books()).split('\n').slice(2)).toEqual(['Nobody stands under it.', 'The notes and decisions of its module stay.'])
    // Only its own part is left: who gets that is said.
    expect(ask(placed(CREW, ['payments', 'invoices'], 'manager'), 'sales', books(order('manager', 'billing', 'W-3'))).split('\n').slice(2, 4)).toEqual(['Nobody stands under it.', 'Its own part in W-3 goes to sales.'])
  })

  test('of many the first six are named', () => {
    const crew: CrewFile = { ...CREW, members: [...CREW.members, ...['aa', 'bb', 'cc', 'dd', 'ee', 'ff'].map(name => ({ ...(findMember(CREW, 'catalog') ?? CREW.members[0]!), name }))] }

    expect(ask(placed(crew, ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'], 'billing'), 'manager')).toContain('The manager takes over: payments, invoices, aa, bb, cc, dd +2 more.')
  })

  test('an ordinary member’s question says nothing of all that', () => {
    expect(fireAsk(noLoss('backlog')).question).toBe('Fire backlog and delete its files. Are you sure?\nThis deletes its folder, its notes, its card and its conversation.')
  })

  test('the answer says where its members stand now', () => {
    const handed = handedOn(CREW, LEDGER, 'billing', 'manager')

    expect(firedText('billing', noEnd(), handed)).toBe('billing was let go · payments, invoices stand under the manager now · its files are deleted')
    expect(firedText('sales', noEnd(), handedOn(CREW, LEDGER, 'sales', 'billing'))).toBe('sales was let go · orders stands under billing now · its files are deleted')
    expect(firedText('billing', noEnd(), { ...handed, team: [] })).toBe('billing was let go · its files are deleted')
    expect(firedText('orders', noEnd())).toBe('orders was let go · its files are deleted')
  })
})

describe('its files', () => {
  /** An office with the folder of `billing` and its notes. */
  function office(files: Record<string, string> = {}): FakeSys {
    const sys = machine()

    for (const [path, text] of Object.entries({ 'members/billing/JOB.md': 'Leads.', '.crew/notes/billing/1.md': 'a', '.crew/notes/billing/2.md': 'b', '.crew/notes/billing/gone.json': '{}', '.crew/notes/billing-2/1.md': 'c', '.crew/notes/_shared/6.md': 'd', ...files })) sys.files.set(`${OFFICE}/${path}`, text)

    return sys
  }
  const who = whoOf(findMember(CREW, 'billing')!, OFFICE, CREW)
  const under = (sys: FakeSys, folder: string): string[] => [...sys.files.keys()].filter(path => path.startsWith(`${OFFICE}/${folder}`)).map(path => path.slice(OFFICE.length + 1)).sort()

  test('it is known as a submanager by the positions; no other seat is one', () => {
    expect(who).toEqual({ name: 'billing', root: `${OFFICE}/members/billing`, sub: true, bring: [] })
    expect('sub' in whoOf(findMember(CREW, 'orders')!, OFFICE, CREW)).toBe(false)
    expect('sub' in whoOf(findMember(CREW, 'billing')!, OFFICE)).toBe(false)
  })

  test('its MODULE.md is not named as lost; everything else it wrote is', async () => {
    const sys = office({ 'members/billing/MODULE.md': MODULE, 'members/billing/draft.md': 'x' })
    const loss = await lossOf(sys, OFFICE, who)

    expect([loss.files, loss.moduleText]).toEqual([['draft.md'], true])
    // A member at a desk that has a file of that name loses it.
    expect((await lossOf(sys, OFFICE, { ...who, sub: undefined } as never)).files).toEqual(['MODULE.md', 'draft.md'])
    // A folder of that name is no text.
    expect((await lossOf(office({ 'members/billing/MODULE.md/x': 'x' }), OFFICE, who)).files).toEqual(['MODULE.md/'])
    expect((await lossOf(office(), OFFICE, who)).moduleText).toBeUndefined()
  })

  test('its text about the module is kept before its folder goes, over an older one of that name; its own notes go, and nobody else’s', async () => {
    const sys = office({ 'members/billing/MODULE.md': MODULE, 'work/modules/billing.md': 'old', 'work/modules/stock.md': 'stock' })
    const aside = await asideMember(sys, OFFICE, who)

    expect(aside).toEqual({ trash: '.crew/gone/billing-1' })
    expect(sys.files.get(PATHS.keptModule('billing'))).toBe(MODULE)
    // The note by which a deletion that is cut off goes on says what it was.
    expect((await waiting(sys, OFFICE))[0]?.note?.sub).toBe(true)

    const end = await finishMember(sys, OFFICE, '.crew/gone/billing-1', who, undefined)

    expect(end.left).toEqual([])
    expect(under(sys, 'members/billing')).toEqual([])
    expect(under(sys, '.crew/notes')).toEqual(['.crew/notes/_shared/6.md', '.crew/notes/billing-2/1.md'])
    expect(under(sys, 'work/modules')).toEqual(['work/modules/billing.md', 'work/modules/stock.md'])
  })

  test('one that wrote none, or an empty one, leaves what was kept of the one before it', async () => {
    for (const files of [{}, { 'members/billing/MODULE.md': ' \n' }] as Record<string, string>[]) {
      const sys = office({ ...files, 'work/modules/billing.md': 'old' })

      expect(await asideMember(sys, OFFICE, who)).toEqual({ trash: '.crew/gone/billing-1' })
      expect(sys.files.get(PATHS.keptModule('billing'))).toBe('old')
    }
  })

  test('where it cannot be kept, nothing goes', async () => {
    const full = office({ 'members/billing/MODULE.md': MODULE })
    const why = { why: `${OFFICE}/members/billing/MODULE.md could not be kept as work/modules/billing.md` }

    expect(await asideMember({ ...full, write: async (path, text) => (path.includes('/work/') ? Promise.reject(new Error('disk full')) : full.write(path, text)) }, OFFICE, who)).toEqual(why)

    const unread = office({ 'members/billing/MODULE.md': MODULE })

    expect(await asideMember({ ...unread, read: async path => (path.endsWith('MODULE.md') ? undefined : unread.read(path)) }, OFFICE, who)).toMatchObject({ ...why })

    // Through a link it would be written into somebody else's folder.
    const linked = office({ 'members/billing/MODULE.md': MODULE, 'work/W-3/PLAN.md': 'x' })

    linked.files.set('/Users/b/crew/elsewhere/x', 'x')
    linked.links.set(`${OFFICE}/work/modules`, '/Users/b/crew/elsewhere')
    expect(['link', await asideMember(linked, OFFICE, who)]).toEqual(['link', why])

    // Nor through a link that lies at the place of the file itself.
    const planted = office({ 'members/billing/MODULE.md': MODULE, 'work/modules/stock.md': 'stock' })

    planted.files.set('/Users/b/.zshrc', 'mine')
    planted.links.set(PATHS.keptModule('billing'), '/Users/b/.zshrc')
    expect(['link', await asideMember(planted, OFFICE, who)]).toEqual(['link', why])
    expect(planted.files.get('/Users/b/.zshrc')).toBe('mine')
    for (const sys of [full, unread, linked, planted]) expect(under(sys, 'members/billing')).toEqual(['members/billing/JOB.md', 'members/billing/MODULE.md'])
  })

  test('an ordinary member’s own notes go with it too', async () => {
    const sys = office({ '.crew/notes/orders/1.md': 'x' })

    expect(await dropSeatFiles(sys, OFFICE, 'orders')).toEqual([])
    expect(under(sys, '.crew/notes/orders')).toEqual([])
    expect(under(sys, '.crew/notes/billing/')).toHaveLength(3)
  })
})

describe('let go by an older Crew, which knows no notes and no modules', () => {
  const after = done(removeMember(CREW, 'billing'))
  const office = (): FakeSys => {
    const sys = machine()

    for (const name of ['billing', 'orders', 'lost', '_shared', '_decisions']) sys.files.set(`${OFFICE}/.crew/notes/${name}/1.md`, name)

    return sys
  }
  const left = (sys: FakeSys): string[] => [...sys.files.keys()].map(path => path.slice(`${OFFICE}/.crew/notes/`.length)).sort()

  test('its own notes are still there, so it can be fired once more', async () => {
    expect(await formerOf(office(), OFFICE, 'billing', after.modules)).toEqual({ name: 'billing', root: `${OFFICE}/members/billing`, sub: true, bring: [] })
    // One that led nothing, and one of which nothing is left.
    expect((await formerOf(office(), OFFICE, 'lost', after.modules))?.sub).toBeUndefined()
    expect(await formerOf(office(), OFFICE, 'nobody', after.modules)).toBeUndefined()
  })

  test('the office deletes the notes of names that were let go; of a member that a hand took out of the file they stay, and so do the lists', async () => {
    const sys = office()

    await dropFormerNotes(sys, OFFICE, after)
    expect(left(sys)).toEqual(['_decisions/1.md', '_shared/1.md', 'lost/1.md', 'orders/1.md'])
  })

  test('a name that has a seat again keeps its notes, whatever the list of former names says', async () => {
    const sys = office()

    await dropFormerNotes(sys, OFFICE, { ...CREW, retired: [{ name: 'billing', tag: 'bi' }, { name: '', tag: 'or' }] })
    expect(left(sys)).toHaveLength(5)
  })

  test('nothing is deleted through a link, and nothing is asked in a crew that let nobody go', async () => {
    const sys = office()

    sys.links.set(`${OFFICE}/.crew/notes`, '/Users/b/elsewhere')
    sys.files.set('/Users/b/elsewhere/billing/1.md', 'x')
    await dropFormerNotes(sys, OFFICE, after)
    expect(sys.files.has('/Users/b/elsewhere/billing/1.md')).toBe(true)

    let lists = 0
    const quiet = office()

    await dropFormerNotes({ ...quiet, list: async path => (lists++, quiet.list(path)) }, OFFICE, CREW)
    expect(lists).toBe(0)
  })

  test('its module stays in the file of positions, with whoever stood there at its end', () => {
    expect(readModules({ billing: ['payments', 'invoices'], sales: ['orders'] }, after)).toEqual({ billing: ['payments', 'invoices'], sales: ['orders'] })
    expect(ended(CREW, 'billing', 'sales')).toEqual({ billing: ['payments', 'invoices'], sales: ['orders', 'payments', 'invoices'] })
  })
})

describe('/crew delete takes the office whole', () => {
  const lists = (over: Record<string, DirEntry[]>): Record<string, DirEntry[]> => ({ '': [file('crew.json'), dir('.crew'), dir('work'), dir('members')], members: [dir('billing')], work: [dir('W-3'), dir('modules')], 'work/modules': [file('billing.md'), file('.DS_Store')], ...over })

  test('with the texts of modules that are gone; the notes and the positions lie in `.crew`', () => {
    expect(LOOKED_INTO).toContain('work/modules')
    expect(sortOffice('shop', ['billing'], lists({}))).toEqual({ parts: ['crew.json', '.crew', 'work', 'members'], others: [], links: [] })
    expect(sortOffice('shop', ['billing'], lists({ 'work/modules': [] })).others).toEqual([])
  })

  test('a file there that is no such text is somebody else’s, and the folder stays', () => {
    for (const alien of [file('plan.txt'), file('ours.md'), dir('billing.md'), file('Billing.md')]) {
      expect([alien.name, sortOffice('shop', ['billing'], lists({ 'work/modules': [file('billing.md'), alien] }))]).toEqual([alien.name, { parts: ['crew.json', '.crew', 'work/W-3', 'members'], others: ['work/modules/'], links: [] }])
    }
  })
})
