// The files of the memory on a fake machine: what is read and how often, what is never taken for empty, who writes what in
// which order, and what git is asked.

import { describe, expect, test } from 'claude-code/testing'

import { DAY, OFFICE, books, crewOf, item, shop } from '../tests/helpers/notes'
import { fakeSys } from '../tests/helpers/fakesys'
import type { FakeSys } from '../tests/helpers/fakesys'
import { emptyMarks, inForce, noteText, notesDigest, proposalsOf, refOf } from '../src/core/notes'
import type { GitMarks, KeepRequest, NoteDraft } from '../src/core/notes'
import { BOSS, MANAGER } from '../src/core/types'
import type { Sys } from '../src/core/types'
import { idsInHead, idsOnDisk } from '../src/io/git'
import { askedNotes, callNotes, keepNotes, markNotes, modulePath, notesPaths, placed, readModule, readNotes, saveGiven, saveMarks } from '../src/io/notes'

const DIR = `${OFFICE}/.crew/notes`
const CREW = shop()
const TURN = { work: 'W-3', commit: 'bff67ce', by: 'mail' } as const
const textOf = (what: 'own' | 'shared' | 'decision', says: string, more: Partial<NoteDraft> = {}): string => noteText(what, { says, why: '', where: '', for: what === 'own' ? [] : ['all'], said: '', had: [], from: { seat: 'orders', work: '', at: DAY, commit: '', by: '' }, ...more })
const machine = (files: Record<string, string> = {}): FakeSys => fakeSys({ files: { [`${OFFICE}/crew.json`]: '{}', ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`${DIR}/${name}`, text])) } })
const call = (sys: Sys, seat: string, input: Record<string, unknown>, more: Partial<Parameters<typeof callNotes>[2]> = {}) => callNotes(sys, OFFICE, { tool: 'note', input, crew: CREW, ledger: books(), seat, typed: [], turn: TURN, ...more })
const keep = (sys: Sys, by: string, request: KeepRequest, more: Partial<Parameters<typeof keepNotes>[2]> = {}) => keepNotes(sys, OFFICE, { request, by, crew: CREW, ledger: books(), ...more })
/** The same machine, with every call of these kinds written down. */
function watched(sys: FakeSys, kinds: readonly ('read' | 'look' | 'write' | 'create' | 'rename')[]): { sys: Sys; calls: string[] } {
  const calls: string[] = []
  const at = (path: string): string => path.replace(`${DIR}/`, '').replace(/\.[0-9a-f-]{36}\.tmp$/, '.tmp')
  const seen = <A extends [string, ...unknown[]], R>(kind: string, run: (...args: A) => R) => (...args: A): R => {
    calls.push(`${kind} ${at(args[0])}`)

    return run(...args)
  }

  return { calls, sys: { ...sys, ...(kinds.includes('read') ? { read: seen('read', sys.read) } : {}), ...(kinds.includes('look') ? { look: seen('look', sys.look) } : {}), ...(kinds.includes('write') ? { write: seen('write', sys.write) } : {}), ...(kinds.includes('create') ? { create: seen('create', sys.create) } : {}), ...(kinds.includes('rename') ? { rename: seen('rename', sys.rename) } : {}) } }
}

describe('reading', () => {
  const files = {
    'orders/1.md': textOf('own', 'One.'),
    'orders/2.md': textOf('own', 'Two.'),
    'orders/gone.json': '{ "1": { "at": 5 } }',
    'orders/given.json': '{ "sessionId": "s", "digest": "d", "at": 3 }',
    '_shared/4.md': textOf('shared', 'Four.'),
    '_decisions/3.md': textOf('decision', 'Three.'),
    'state.json': '{ "v": 1, "gone": {}, "refused": {}, "asked": { "orders 2": ["manager"] } }',
    'git.json': '{ "v": 1, "ids": {}, "seen": { "orders": { "commit": "c", "old": ["orders 2"] } } }',
  }

  test('an office without notes has none', async () => {
    const look = await readNotes(machine(), OFFICE, CREW)

    expect(look.memory).toMatchObject({ shared: [], decisions: [], old: [], state: { v: 1, gone: {}, refused: {}, asked: {} } })
    expect(look.memory.broken).toBeUndefined()
    expect(look.memory.own.orders).toEqual([])
  })

  test('everything there is', async () => {
    const { memory, given, marks } = await readNotes(machine(files), OFFICE, CREW)

    expect(memory.broken).toBeUndefined()
    expect(memory.own.orders?.map(note => note.says)).toEqual(['One.', 'Two.'])
    expect(memory.dropped.orders).toEqual({ 1: { at: 5 } })
    expect([...memory.shared, ...memory.decisions].map(refOf)).toEqual(['shared 4', 'decision 3'])
    expect(memory.state.asked).toEqual({ 'orders 2': ['manager'] })
    expect(memory.old).toEqual(['orders 2'])
    expect(marks.seen.orders?.commit).toBe('c')
    expect(given).toEqual({ orders: { sessionId: 's', digest: 'd', at: 3 } })
  })

  test('one listing for each folder, and one read for each file that is new or changed', async () => {
    const sys = machine(files)
    const first = watched(sys, ['read', 'look'])
    const look = await readNotes(first.sys, OFFICE, CREW)

    expect(first.calls.filter(one => one.startsWith('look'))).toEqual([`look ${DIR}`, 'look orders', 'look _shared', 'look _decisions'])
    expect(first.calls.filter(one => one.startsWith('read')).sort()).toEqual(Object.keys(files).map(name => `read ${name}`).sort())

    const second = watched(sys, ['read'])
    const again = await readNotes(second.sys, OFFICE, CREW, look)

    expect(second.calls).toEqual([])
    expect(again.memory).toEqual(look.memory)

    sys.files.set(`${DIR}/orders/3.md`, textOf('own', 'New.'))
    sys.clock.now += 1000
    await sys.write(`${DIR}/orders/gone.json`, '{ "2": { "at": 5 } }')

    const third = watched(sys, ['read'])
    const last = await readNotes(third.sys, OFFICE, CREW, again)

    expect(third.calls.sort()).toEqual(['read orders/3.md', 'read orders/gone.json'])
    expect(inForce(last.memory, 'own', 'orders').map(note => note.n)).toEqual([3, 1])
  })

  test('the folder of somebody who is not on the team is left alone', async () => {
    const sys = machine({ 'refunds/1.md': textOf('own', 'x'), 'refunds/gone.json': 'rubbish' })
    const { calls, sys: seen } = watched(sys, ['read', 'look'])

    expect((await readNotes(seen, OFFICE, CREW)).memory.broken).toBeUndefined()
    expect(calls).toEqual([`look ${DIR}`])
  })

  test('a file that was cut off is none, and is not read with every look', async () => {
    const sys = machine({ 'orders/1.md': textOf('own', 'One.').slice(0, -8), 'orders/2.md': '', 'orders/x.md': 'x', 'orders/03.md': textOf('own', 'x') })
    const look = await readNotes(sys, OFFICE, CREW)
    const { calls, sys: seen } = watched(sys, ['read'])

    expect(look.memory.own.orders).toEqual([])
    expect(look.memory.broken).toBeUndefined()
    await readNotes(seen, OFFICE, CREW, look)
    expect(calls).toEqual([])
    // The process that was writing it had not ended.
    sys.files.set(`${DIR}/orders/1.md`, textOf('own', 'One.'))
    expect((await readNotes(sys, OFFICE, CREW, look)).memory.own.orders).toHaveLength(1)
  })

  test('one caught half written is read again', async () => {
    const sys = machine({ 'orders/1.md': textOf('own', 'One.'), 'state.json': '{"v":1,"gone":{},"refused":{},"asked":{}}' })

    sys.failRead(`${DIR}/orders/1.md`, 'One', 2)
    sys.failRead(`${DIR}/state.json`, '{', 2)

    const { memory } = await readNotes(sys, OFFICE, CREW)

    expect(memory.own.orders).toHaveLength(1)
    expect(memory.broken).toBeUndefined()
  })

  test('what is there and cannot be read is never empty: nothing is handed out, and the file is named', async () => {
    const broken = async (change: (sys: FakeSys) => void, more: Record<string, string> = {}): Promise<string | undefined> => {
      const sys = machine({ ...files, ...more })

      change(sys)

      const { memory } = await readNotes(sys, OFFICE, CREW)

      if (memory.broken !== undefined) expect([memory.shared, memory.decisions, memory.own]).toEqual([[], [], {}])

      return memory.broken?.replace(`${DIR}/`, '')
    }

    expect(await broken(sys => sys.refused.add(DIR))).toBe(DIR)
    for (const folder of ['orders', '_shared', '_decisions']) expect(await broken(sys => sys.refused.add(`${DIR}/${folder}`))).toBe(folder)
    expect(await broken(sys => sys.files.set(`${DIR}/state.json`, 'rubbish'))).toBe('state.json')
    expect(await broken(sys => sys.files.set(`${DIR}/state.json`, '{}'))).toBe('state.json')
    expect(await broken(sys => sys.files.set(`${DIR}/orders/gone.json`, '[]'))).toBe('orders/gone.json')
    expect(await broken(sys => sys.onRead((path, text) => (path.endsWith('_shared/4.md') ? undefined : text)))).toBe('_shared/4.md')
    // A name where a folder has to be, and a folder where a file has to be.
    expect(await broken(sys => sys.files.set(`${DIR}/payments`, 'x'))).toBe('payments')
    expect(await broken(sys => (sys.files.delete(`${DIR}/state.json`), sys.files.set(`${DIR}/state.json/x`, 'x')))).toBe('state.json')
    // The two that can be lost.
    expect(await broken(sys => (sys.files.set(`${DIR}/git.json`, 'rubbish'), sys.files.set(`${DIR}/orders/given.json`, 'x')))).toBeUndefined()
  })

  test('the second copy of the state stands in for the first', async () => {
    const good = '{ "v": 1, "gone": { "shared 4": { "at": 5, "by": "boss" } }, "refused": {}, "asked": {} }'
    const sys = machine({ ...files, 'state.json': '{ "v": 1, "gone', 'state.bak.json': good })

    expect((await readNotes(sys, OFFICE, CREW)).memory.state.gone).toEqual({ 'shared 4': { at: 5, by: 'boss' } })
    sys.files.delete(`${DIR}/state.json`)
    expect((await readNotes(sys, OFFICE, CREW)).memory.state.gone).toEqual({ 'shared 4': { at: 5, by: 'boss' } })
    sys.files.set(`${DIR}/state.bak.json`, 'x')
    expect((await readNotes(sys, OFFICE, CREW)).memory.broken).toBe(`${DIR}/state.bak.json`)
  })

  test('nothing is read through a link', async () => {
    const elsewhere = { '/else/1.md': textOf('own', 'Somebody else’s.'), '/else/orders/1.md': textOf('own', 'x') }
    const linked = async (from: string, to: string): Promise<{ broken: string | undefined; notes: number }> => {
      const sys = fakeSys({ files: { [`${OFFICE}/crew.json`]: '{}', [`${DIR}/orders/2.md`]: textOf('own', 'Two.'), ...elsewhere } })

      if (from === DIR) sys.files.delete(`${DIR}/orders/2.md`)
      sys.links.set(from, to)

      const { memory } = await readNotes(sys, OFFICE, CREW)

      return { broken: memory.broken, notes: memory.own.orders?.length ?? 0 }
    }

    expect(await linked(`${DIR}/orders/1.md`, '/else/1.md')).toEqual({ broken: undefined, notes: 1 })
    expect(await linked(`${DIR}/payments`, '/else/orders')).toEqual({ broken: `${DIR}/payments`, notes: 0 })
    expect(await linked(DIR, '/else')).toEqual({ broken: DIR, notes: 0 })
  })

  test('an office that is itself reached through a link is read', async () => {
    const sys = fakeSys({ files: { '/real/.crew/notes/orders/1.md': textOf('own', 'One.') } })

    sys.links.set(OFFICE, '/real')

    expect((await readNotes(sys, OFFICE, CREW)).memory.own.orders).toHaveLength(1)
  })

  test('where the positions cannot be read nothing is handed out', async () => {
    const look = await readNotes(machine(files), OFFICE, CREW, undefined, `${OFFICE}/.crew/modules.json`)

    expect(look.memory).toMatchObject({ broken: `${OFFICE}/.crew/modules.json`, shared: [] })
  })

  test('after a look that failed the notes need not be read again', async () => {
    const sys = machine(files)
    const good = await readNotes(sys, OFFICE, CREW)

    sys.refused.add(`${DIR}/_shared`)

    const bad = await readNotes(sys, OFFICE, CREW, good)

    sys.refused.clear()

    const { calls, sys: seen } = watched(sys, ['read'])

    expect((await readNotes(seen, OFFICE, CREW, bad)).memory).toEqual(good.memory)
    expect(calls.filter(one => one.endsWith('.md'))).toEqual([])
  })
})

describe('a member’s own call', () => {
  test('writes one file with who, when, which work item and which commit', async () => {
    const sys = machine()

    expect(await call(sys, 'orders', { says: 'One.', why: 'w', for: ['cart'] })).toEqual({ answer: 'Note 1 is kept. It is proposed to sales, for sales, naming cart.' })
    expect(sys.files.get(`${DIR}/orders/1.md`)).toBe('One.\n\nwhy       w\nfor       cart\nfrom      orders · W-3 · 2026-11-10 12:00Z · bff67ce · mail\n')
  })

  test('the number is the highest one there and one more; a dropped one and a file that is no note count', async () => {
    const sys = machine({ 'orders/3.md': textOf('own', 'Three.'), 'orders/7.md': 'half', 'orders/gone.json': '{ "3": { "at": 5 } }', '_shared/1.md': textOf('shared', 'x', { from: { seat: 'orders', n: 9, work: '', at: DAY, commit: '', by: '' } }) })

    expect((await call(sys, 'orders', { says: 'New.' })).answer).toBe('Note 10 is kept.')
    expect((await call(sys, 'payments', { says: 'New.' })).answer).toBe('Note 1 is kept.')
  })

  test('two calls at once take turns: two numbers, and the second knows of the first', async () => {
    const sys = machine()
    const ends = await Promise.all([call(sys, 'orders', { says: 'One.' }), call(sys, 'orders', { says: 'Two.' }), call(sys, 'orders', { says: 'One.' })])

    expect(ends.map(end => end.answer)).toEqual(['Note 1 is kept.', 'Note 2 is kept.', 'Note 1 says the same. To change its reason, its file or whom it is for: call again with replaces=1.'])
  })

  test('where another process was faster the next number is taken, and nothing is written over', async () => {
    const sys = machine()
    let races = 2
    const raced: Sys = {
      ...sys,
      create: async (path, text) => {
        if (races-- > 0) sys.files.set(path, 'theirs')

        return sys.create(path, text)
      },
    }

    expect((await call(raced, 'orders', { says: 'Mine.' })).answer).toBe('Note 3 is kept.')
    expect(sys.files.get(`${DIR}/orders/1.md`)).toBe('theirs')
    expect(sys.files.get(`${DIR}/orders/2.md`)).toBe('theirs')
  })

  test('nothing is written while the folder cannot be read, and an error of the disk is said', async () => {
    const sys = machine({ 'orders/5.md': textOf('own', 'Five.') })

    sys.refused.add(`${DIR}/orders`)
    expect((await call(sys, 'orders', { says: 'New.' })).answer).toBe('The notes cannot be read right now; try again later.')
    sys.refused.clear()
    expect((await call({ ...sys, create: async () => Promise.reject(new Error('ENOSPC: no space left')) }, 'orders', { says: 'New.' })).answer).toBe('Not kept: ENOSPC: no space left')
    expect([...sys.files.keys()].filter(name => name.includes('/orders/'))).toEqual([`${DIR}/orders/5.md`])
  })

  test('a drop goes into its own file in one step, beside those before', async () => {
    const sys = machine({ 'orders/1.md': textOf('own', 'One.'), 'orders/2.md': textOf('own', 'Two.') })
    const { calls, sys: seen } = watched(sys, ['write', 'rename'])

    expect((await call(seen, 'orders', { drop: 1 })).answer).toBe('Note 1 is dropped.')
    expect(calls).toEqual(['write orders/gone.json.tmp', 'rename orders/gone.json.tmp'])
    await call(sys, 'orders', { drop: 2 })
    expect(JSON.parse(sys.files.get(`${DIR}/orders/gone.json`) ?? '')).toEqual({ 1: { at: sys.clock.now }, 2: { at: sys.clock.now } })
    expect(sys.files.has(`${DIR}/orders/1.md`)).toBe(true)
    // A machine that refuses the step: the file is written in its place, and nothing is left beside it.
    sys.files.set(`${DIR}/orders/3.md`, textOf('own', 'Three.'))
    await call({ ...sys, rename: async () => Promise.reject(new Error('EPERM')) }, 'orders', { drop: 3 })
    expect(Object.keys(JSON.parse(sys.files.get(`${DIR}/orders/gone.json`) ?? '') as object)).toEqual(['1', '2', '3'])
    expect([...sys.files.keys()].filter(name => name.endsWith('.tmp'))).toEqual([])
  })

  test('a disk that is full: what was dropped before stays dropped, and nobody’s notes are lost', async () => {
    const before = '{ "1": { "at": 5 } }'
    const sys = machine({ 'orders/1.md': textOf('own', 'One.'), 'orders/2.md': textOf('own', 'Two.'), 'orders/gone.json': before })
    // As a disk does it: a write that is refused can leave the file empty.
    const write = async (path: string): Promise<void> => {
      await sys.write(path, '')
      throw new Error('ENOSPC: no space left')
    }

    expect((await call({ ...sys, write }, 'orders', { drop: 2 })).answer).toBe('Not kept: ENOSPC: no space left')
    expect(sys.files.get(`${DIR}/orders/gone.json`)).toBe(before)
    expect([...sys.files.keys()].filter(name => name.endsWith('.tmp'))).toEqual([])
    expect((await readNotes(sys, OFFICE, CREW)).memory.broken).toBeUndefined()
  })

  test('a submanager’s request is handed back for its outbox, and nothing is written', async () => {
    const sys = machine()
    const got = await call(sys, 'billing', { says: 'One.', for: ['payments'] })

    expect(got).toEqual({ answer: 'Handed to the office. It becomes a shared note for billing, naming payments.', keep: { do: 'share', says: 'One.', why: '', where: '', for: ['payments'], work: 'W-3', turn: 'mail' } })
    expect([...sys.files.keys()].filter(name => name.startsWith(DIR))).toEqual([])
    expect(await call(sys, 'billing', { what: 'x', said: 'round per line' }, { tool: 'decide', typed: ['Round per line.'], turn: { work: '', commit: '', by: '' } })).toMatchObject({ keep: { do: 'decide', what: 'x', why: '', for: [], said: 'round per line' } })
  })

  test('the manager’s call is carried out at once, and its conversation knows what it did', async () => {
    const sys = machine({ '_shared/2.md': textOf('shared', 'Two.') })
    const before = notesDigest(CREW, books(), (await readNotes(sys, OFFICE, CREW)).memory, MANAGER)
    const got = await call(sys, MANAGER, { says: 'Three.' })

    expect(got.answer).toBe('shared 3 is kept, for everybody.')
    expect(got.moved).toEqual({ from: before, to: notesDigest(CREW, books(), (await readNotes(sys, OFFICE, CREW)).memory, MANAGER) })
    expect(got.moved?.from).not.toBe(got.moved?.to)
    expect(sys.files.get(`${DIR}/_shared/3.md`)).toBe('Three.\n\nfor       all\nfrom      manager · W-3 · 2026-11-10 12:00Z · - · mail\n')
    expect((await call(sys, MANAGER, { what: 'x', said: 'they never said it' }, { tool: 'decide' })).answer).toContain('no words of the boss came with this turn')
  })

  test('reads, and a module’s document with it', async () => {
    const sys = machine({ 'orders/1.md': textOf('own', 'One.') })

    sys.files.set(`${OFFICE}/members/billing/MODULE.md`, '# billing\nTakes the money.')
    expect((await call(sys, 'orders', { read: '1' }, { offsetMin: () => 0 })).answer).toContain('orders 1: One.')
    expect((await call(sys, 'orders', { read: 'module billing' })).answer).toBe('  # billing\n  Takes the money.')
    expect((await call(sys, 'orders', { read: 'module sales' })).answer).toBe('sales has no MODULE.md yet.')
  })
})

describe('the office', () => {
  test('writes the note before the state, and the state twice', async () => {
    const sys = machine({ '_decisions/1.md': textOf('decision', 'Old.', { said: 'one two three' }), '_decisions/2.md': textOf('decision', 'New.', { from: { seat: MANAGER, work: '', at: DAY, commit: '', by: '' } }) })
    const { calls, sys: seen } = watched(sys, ['write', 'create'])
    const end = await keep(seen, MANAGER, { do: 'decide', what: 'New.', why: '', for: ['all'], replaces: 1, said: 'one two three' })

    expect(end).toMatchObject({ ok: true, answer: 'decision 3 holds for everybody, in the place of decision 1, as the boss said it.' })
    expect(calls).toEqual(['create _decisions/3.md', 'write state.json', 'write state.bak.json'])
    expect(inForce((await readNotes(sys, OFFICE, CREW)).memory, 'decision').map(note => note.n)).toEqual([3])
    expect(sys.files.get(`${DIR}/state.json`)).toBe(sys.files.get(`${DIR}/state.bak.json`))
  })

  test('says yes to a proposal once, however often it is asked', async () => {
    const sys = machine({ 'payments/9.md': textOf('own', 'Nine.', { for: ['invoices'], from: { seat: 'payments', work: 'W-1', at: DAY, commit: 'abc', by: 'mail' } }) })
    const [one, two] = await Promise.all([keep(sys, 'billing', { do: 'accept', ref: 'payments 9' }), keep(sys, BOSS, { do: 'accept', ref: 'payments 9' })])

    expect(one).toMatchObject({ ok: true, answer: 'shared 1 is kept, for billing, naming invoices.' })
    expect(one?.moved).toBeDefined()
    expect(two).toEqual({ ok: false, answer: 'payments 9 is shared already: shared 1.' })
    expect(sys.files.get(`${DIR}/_shared/1.md`)).toBe('Nine.\n\nfor       billing · invoices\nfrom      payments 9 · W-1 · 2026-12-26 15:04Z · abc · mail\n')
  })

  test('drops and refuses into the state alone', async () => {
    const sys = machine({ 'payments/9.md': textOf('own', 'Nine.', { for: ['invoices'] }), '_shared/1.md': textOf('shared', 'One.') })

    expect(await keep(sys, BOSS, { do: 'drop', ref: 'shared 1' })).toEqual({ ok: true, answer: 'shared 1 holds no more.' })
    expect((await keep(sys, 'billing', { do: 'refuse', ref: 'payments 9', why: 'known' })).answer).toBe('payments is told with its next mail.')

    const { memory } = await readNotes(sys, OFFICE, CREW)

    expect(memory.state).toMatchObject({ gone: { 'shared 1': { by: BOSS } }, refused: { 'payments 9': { by: 'billing', why: 'known' } } })
    expect(proposalsOf(CREW, memory)).toEqual([])
    expect(sys.files.has(`${DIR}/_shared/1.md`)).toBe(true)
    // The number of the dropped one is not given again.
    expect((await keep(sys, MANAGER, { do: 'share', says: 'Two.', why: '', where: '', for: [] })).answer).toContain('shared 2 is kept')
  })

  test('writes nothing where the state cannot be read, and leaves the file as it is', async () => {
    const sys = machine({ '_shared/1.md': textOf('shared', 'One.'), 'state.json': 'rubbish' })

    expect(await keep(sys, BOSS, { do: 'drop', ref: 'shared 1' })).toEqual({ ok: false, answer: 'The notes cannot be read: /office/.crew/notes/state.json' })
    expect(await keep(sys, BOSS, { do: 'drop', ref: 'shared 1' }, { unplaced: '/x' })).toMatchObject({ ok: false })
    await askedNotes(sys, OFFICE, CREW, 'billing', ['payments 9'])
    expect(sys.files.get(`${DIR}/state.json`)).toBe('rubbish')
    expect(sys.files.has(`${DIR}/state.bak.json`)).toBe(false)
    expect((await keep({ ...machine(), create: async () => Promise.reject(new Error('EROFS')) }, MANAGER, { do: 'share', says: 'x', why: '', where: '', for: [] })).answer).toBe('Not kept: EROFS')
  })

  test('remembers whom it told of a proposal', async () => {
    const sys = machine()

    await Promise.all([askedNotes(sys, OFFICE, CREW, 'billing', ['payments 9']), askedNotes(sys, OFFICE, CREW, 'sales', ['payments 9', 'orders 1'])])
    expect((await readNotes(sys, OFFICE, CREW)).memory.state.asked).toEqual({ 'payments 9': ['billing', 'sales'], 'orders 1': ['sales'] })

    const { calls, sys: seen } = watched(sys, ['write'])

    await askedNotes(seen, OFFICE, CREW, 'billing', ['payments 9'])
    await askedNotes(seen, OFFICE, CREW, 'billing', [])
    expect(calls).toEqual([])
  })

  test('a look of a moment ago does not hide what was dropped since', async () => {
    const sys = machine({ '_shared/1.md': textOf('shared', 'One.'), '_shared/2.md': textOf('shared', 'Two.') })

    await keep(sys, BOSS, { do: 'drop', ref: 'shared 1' })

    const look = await readNotes(sys, OFFICE, CREW)
    // A file of the same size and the same time.
    sys.files.set(`${DIR}/state.json`, (sys.files.get(`${DIR}/state.json`) ?? '').replace('shared 1', 'shared 2'))
    expect((await keepNotes(sys, OFFICE, { request: { do: 'drop', ref: 'shared 1' }, by: BOSS, crew: CREW, ledger: books() }, look)).ok).toBe(true)
    expect(Object.keys((await readNotes(sys, OFFICE, CREW)).memory.state.gone).sort()).toEqual(['shared 1', 'shared 2'])
  })

  test('the marks, and what a seat gave its conversation itself', async () => {
    const sys = machine()

    await saveMarks(sys, OFFICE, { v: 1, ids: { 'orders 1': 'aa' }, seen: { orders: { commit: 'c', of: 'x', old: ['orders 1'], open: true } } })
    await saveGiven(sys, OFFICE, 'orders', { sessionId: 's', digest: 'd', at: 4 })

    const look = await readNotes(sys, OFFICE, CREW)

    expect(look.marks.seen.orders).toEqual({ commit: 'c', of: 'x', old: ['orders 1'], open: true })
    expect(look.memory.old).toEqual(['orders 1'])
    expect(look.given.orders).toEqual({ sessionId: 's', digest: 'd', at: 4 })
  })
})

describe('the document of a module', () => {
  test('lies with its submanager, and of one that is gone where the office put it', async () => {
    const crew = shop({ billing: [], '-delivery': [] })
    const sys = machine()

    expect(modulePath(OFFICE, crew, 'billing')).toBe(`${OFFICE}/members/billing/MODULE.md`)
    sys.files.set(`${OFFICE}/work/modules/delivery.md`, 'Parcels.')
    expect(await readModule(sys, OFFICE, crew, 'delivery')).toBe('Parcels.')
    expect(await readModule(sys, OFFICE, crew, 'billing')).toBeUndefined()
    sys.files.set('/else/secret.txt', 'x')
    sys.links.set(`${OFFICE}/members/billing/MODULE.md`, '/else/secret.txt')
    expect(await readModule(sys, OFFICE, crew, 'billing')).toBeUndefined()
  })
})

describe('the file a note names', () => {
  const ROOT = `${OFFICE}/members/orders/repo`
  const sys = fakeSys({ files: { [`${ROOT}/src/Pricing.ts`]: 'x', [`${ROOT}/src/a b.ts`]: 'x', [`${ROOT}/src/x:1.ts`]: 'x', '/office/members/cart/repo/y.ts': 'x' } })
  const place = (where: string): Promise<{ where: string; lost: string }> => placed(sys, ROOT, where)

  test('is written below the folder, as the disk spells it, and the place in it behind', async () => {
    expect(await place('./src/Pricing.ts · roundLine')).toEqual({ where: 'src/Pricing.ts · roundLine', lost: '' })
    expect(await place(`${ROOT}/src/Pricing.ts:41`)).toEqual({ where: 'src/Pricing.ts · 41', lost: '' })
    expect(await place('src/a b.ts, second loop')).toEqual({ where: 'src/a b.ts · second loop', lost: '' })
    expect(await place('src/x:1.ts')).toEqual({ where: 'src/x:1.ts', lost: '' })
    expect(await place('src/../src/Pricing.ts (roundLine)')).toEqual({ where: 'src/Pricing.ts · roundLine', lost: '' })
    expect(await place('')).toEqual({ where: '', lost: '' })
  })

  test('one that is not there, a folder, and one of somebody else are said', async () => {
    expect(await place('src/pricng.ts · x')).toEqual({ where: 'src/pricng.ts · x', lost: 'src/pricng.ts is not in your copy, so Crew cannot tell when it changes.' })
    expect((await place('src')).lost).toBe('src is a folder, so Crew cannot tell when it changes.')
    expect((await place('../../cart/repo/y.ts')).lost).toContain('is not in your folder')
    expect((await place('/office/members/cart/repo/y.ts')).lost).toContain('is not in your folder')
  })

  test('on Windows both slashes and any letter case are read', async () => {
    const root = 'C:\\crew\\shop\\members\\orders\\repo'
    const windows = fakeSys({ files: { [`${root}\\src\\Pricing.ts`]: 'x' } })

    expect(await placed(windows, root, 'SRC\\pricing.ts · x')).toEqual({ where: 'src/Pricing.ts · x', lost: '' })
    expect(await placed(windows, root, 'c:/crew/shop/members/orders/repo/src/Pricing.ts:4')).toEqual({ where: 'src/Pricing.ts · 4', lost: '' })
  })

  test('the note is kept all the same', async () => {
    const own = fakeSys({ files: { [`${ROOT}/src/a.ts`]: 'x' } })

    expect((await call(own, 'orders', { says: 'One.', where: 'src/b.ts' }, { folder: ROOT })).answer).toBe('Note 1 is kept. src/b.ts is not in your copy, so Crew cannot tell when it changes.')
    expect((await call(own, 'orders', { says: 'Two.', where: 'src/a.ts:3' }, { folder: ROOT })).answer).toBe('Note 2 is kept.')
    expect(own.files.get(`${DIR}/orders/2.md`)).toContain('where     src/a.ts · 3\n')
    // A seat without a repository names what it likes.
    expect((await call(own, 'billing', { says: 'Three.', where: 'the staging server' })).answer).toBe('Note 1 is kept.')
  })
})

const ID = (one: string): string => one.repeat(40).slice(0, 40)

describe('what git is asked', () => {
  const ROOT = `${OFFICE}/members/orders/repo`
  const ODD = ['src/a.ts', '-dash.ts', 'a b/ü ñ.ts', 'x[1].ts']
  const repo = (files: readonly string[] = ODD): FakeSys => fakeSys({ files: Object.fromEntries(files.map(file => [`${ROOT}/${file}`, 'x'])) })

  test('the ids on the disk: every path behind a double dash, and an absent one not at all', async () => {
    const sys = repo()

    sys.onExec(argv => ({ code: 0, stdout: argv.slice(argv.indexOf('--') + 1).map((_, at) => `${ID(String(at))}\r\n`).join(''), stderr: '' }))
    expect(await idsOnDisk(sys, ROOT, [...ODD, 'gone.ts', 'src', 'src/a.ts'])).toEqual(new Map([['gone.ts', ''], ['src', ''], ...ODD.map((path, at): [string, string] => [path, ID(String(at))])]))
    expect(sys.execs.map(one => one.argv)).toEqual([['git', '-C', ROOT, 'hash-object', '--', ...ODD]])

    const none = repo()

    expect(await idsOnDisk(none, ROOT, ['gone.ts'])).toEqual(new Map([['gone.ts', '']]))
    expect(none.execs).toEqual([])
  })

  test('an error, or an answer that does not fit, is not known', async () => {
    const sys = repo()

    for (const out of [{ code: 128, stdout: `${ID('a')}\n`, stderr: 'fatal' }, { code: 0, stdout: `${ID('a')}\n`, stderr: '' }, { code: 0, stdout: 'x\n'.repeat(4), stderr: '' }, { code: -1, stdout: '', stderr: '' }]) {
      sys.onExec(() => out)
      expect(await idsOnDisk(sys, ROOT, ODD)).toBeUndefined()
    }
  })

  test('the ids in the last commit: asked and answered by the path, whatever is in it', async () => {
    const sys = repo()

    // Git on a Mac answers with composed accents, and never in quotes with -z.
    sys.onExec(() => ({ code: 0, stdout: [`100644 blob ${ID('a')}\t-dash.ts`, `100755 blob ${ID('b')}\ta b/ü ñ.ts`.normalize('NFC'), `040000 tree ${ID('c')}\tother`, ''].join('\0'), stderr: '' }))

    const decomposed = 'a b/ü ñ.ts'.normalize('NFD')

    expect(await idsInHead(sys, ROOT, ['-dash.ts', decomposed, 'gone.ts'])).toEqual(new Map([['-dash.ts', ID('a')], [decomposed, ID('b')]]))
    // Two notes may spell one file in two ways.
    expect((await idsInHead(sys, ROOT, [decomposed.normalize('NFC'), decomposed]))?.size).toBe(2)
    expect(sys.execs[0]?.argv).toEqual(['git', '-C', ROOT, 'ls-tree', '-z', 'HEAD', '--', '-dash.ts', decomposed, 'gone.ts'])
    for (const out of [{ code: 128, stdout: '', stderr: 'fatal: Not a valid object name HEAD' }, { code: 0, stdout: '', stderr: '', cut: true as const }]) {
      sys.onExec(() => out)
      expect(await idsInHead(sys, ROOT, ['x'])).toBeUndefined()
    }
  })

  test('more paths than a command line of Windows holds go in several, and one that fails makes all unknown', async () => {
    const paths = Array.from({ length: 300 }, (_, at) => `src/${'x'.repeat(100)}/${at}.ts`)
    const sys = repo(paths)

    sys.onExec(argv => (argv.includes('ls-tree') ? { code: 0, stdout: argv.slice(argv.indexOf('--') + 1).map(path => `100644 blob ${ID('a')}\t${path}\0`).join(''), stderr: '' } : { code: 0, stdout: argv.slice(argv.indexOf('--') + 1).map(() => `${ID('a')}\n`).join(''), stderr: '' }))
    expect((await idsInHead(sys, ROOT, paths))?.size).toBe(300)
    expect((await idsOnDisk(sys, ROOT, paths))?.size).toBe(300)
    expect(sys.execs).toHaveLength(6)
    for (const { argv } of sys.execs) expect(argv.join(' ').length).toBeLessThan(20_000)

    let calls = 0

    sys.onExec(argv => (++calls === 2 ? { code: 128, stdout: '', stderr: '' } : { code: 0, stdout: argv.slice(argv.indexOf('--') + 1).map(() => `${ID('a')}\n`).join(''), stderr: '' }))
    expect(await idsOnDisk(sys, ROOT, paths)).toBeUndefined()
  })
})

describe('one look at the files of a seat', () => {
  const ROOT = `${OFFICE}/members/orders/repo`
  const REST = { commit: 'c1', rest: true, ended: false }
  /** A repository of which the test sets what lies on the disk and in the last commit. */
  async function lab() {
    const sys = fakeSys({ files: { [`${DIR}/orders/1.md`]: textOf('own', 'One.', { where: 'src/a.ts · x' }), [`${DIR}/orders/2.md`]: textOf('own', 'Two.', { where: 'src/b.ts' }), [`${ROOT}/src/a.ts`]: 'a1', [`${ROOT}/src/b.ts`]: 'b1' } })
    const head = new Map<string, string>()
    const idOf = (text: string): string => ID([...text].map(char => char.charCodeAt(0).toString(16)).join(''))

    sys.onExec(argv => {
      const paths = argv.slice(argv.indexOf('--') + 1)

      if (argv.includes('hash-object')) return { code: 0, stdout: paths.map(path => `${idOf(sys.files.get(`${ROOT}/${path}`) ?? '')}\n`).join(''), stderr: '' }

      return { code: 0, stdout: paths.flatMap(path => (head.has(path) ? [`100644 blob ${idOf(head.get(path) ?? '')}\t${path}\0`] : [])).join(''), stderr: '' }
    })

    const { memory } = await readNotes(sys, OFFICE, CREW)

    return { sys, head, look: (marks: GitMarks, at = REST) => markNotes(sys, ROOT, memory, marks, 'orders', at), asked: () => sys.execs.splice(0).map(one => one.argv[3] ?? '') }
  }

  test('a note written before its file is committed: no mark, and none after the commit', async () => {
    const { head, look, asked } = await lab()
    const first = await look(emptyMarks())

    expect(first.seen.orders).toMatchObject({ commit: 'c1', old: [], open: true })
    expect(asked()).toEqual(['hash-object', 'ls-tree', 'hash-object'])
    // Every look after that costs nothing.
    expect(await look(first)).toBe(first)
    expect(asked()).toEqual([])
    head.set('src/a.ts', 'a1').set('src/b.ts', 'b1')

    const second = await look(first, { ...REST, commit: 'c2' })

    expect(second.seen.orders).toEqual({ commit: 'c2', of: expect.any(String), old: [] })
    expect(asked()).toEqual(['ls-tree'])
  })

  test('somebody changes the file and commits: the note is old; changed back it is not', async () => {
    const { sys, head, look } = await lab()

    head.set('src/a.ts', 'a1').set('src/b.ts', 'b1')

    const first = await look(emptyMarks())

    head.set('src/a.ts', 'a2')
    sys.files.set(`${ROOT}/src/a.ts`, 'a2')

    const second = await look(first, { ...REST, commit: 'c2', rest: false })

    expect(second.seen.orders?.old).toEqual(['orders 1'])
    sys.files.delete(`${ROOT}/src/b.ts`)
    head.delete('src/b.ts')

    const third = await look(second, { ...REST, commit: 'c3' })

    expect(third.seen.orders?.old).toEqual(['orders 1', 'orders 2'])
    head.set('src/a.ts', 'a1').set('src/b.ts', 'b1')
    expect((await look(third, { ...REST, commit: 'c4' })).seen.orders?.old).toEqual([])
  })

  test('while its member works a note gets no id; git that does not answer changes nothing and is not asked at every look', async () => {
    const { sys, look, asked } = await lab()

    expect(await look(emptyMarks(), { ...REST, rest: false })).toEqual(emptyMarks())
    sys.onExec(() => ({ code: 128, stdout: '', stderr: 'fatal' }))

    const failed = await look(emptyMarks())

    expect(failed.ids).toEqual({})
    expect(asked()).toEqual(['hash-object'])
    expect(await look(failed)).toBe(failed)
    expect(asked()).toEqual([])
    await look(failed, { ...REST, ended: true })
    expect(asked()).toEqual(['hash-object'])
  })
})

test('where everything lies, on both kinds of machine', () => {
  expect(notesPaths('C:\\crew\\shop').book('shared', '')).toBe('C:\\crew\\shop\\.crew\\notes\\_shared')
  // A name that is none cannot lead out of the folder.
  expect(notesPaths(OFFICE).book('own', '../../x')).toBe(`${DIR}/x`)
  expect(notesPaths(OFFICE).dropped('orders')).toBe(`${DIR}/orders/gone.json`)
  expect(books(item({ to: 'x' })).open).toHaveLength(1)
})
