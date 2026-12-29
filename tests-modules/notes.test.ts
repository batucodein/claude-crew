import { describe, expect, test } from 'claude-code/testing'

import { DAY, HOUR, books, crewOf, decision, item, memoryOf, own, shared, shop } from '../tests/helpers/notes'
import { differing, emptyMarks, inForce, isSaid, lastNumber, looked, looksLikeKey, marksDue, noteRows, noteText, oldOf, pathOf, placesIn, proposalsOf, readDropped, readGiven, readMarks, readNote, readRef, readState, refOf, unanswered, withAsked, withIds } from '../src/core/notes'
import type { GitMarks, Memory, Note, NoteDraft } from '../src/core/notes'
import type { CrewFile } from '../src/core/types'

const DRAFT: NoteDraft = {
  says: 'Discounts are rounded per line, not per order.',
  why: 'The payment provider adds up the lines and refuses a difference of one cent.',
  where: 'src/pricing.ts · roundLine',
  for: ['billing', 'payments', 'invoices'],
  replaces: 6,
  said: 'yes, per line in both',
  had: ['orders', 'payments'],
  from: { seat: 'orders', n: 14, work: 'W-3', at: DAY, commit: 'bff67ce', by: 'mail' },
}
const TEXT = `Discounts are rounded per line, not per order.

why       The payment provider adds up the lines and refuses a difference of one cent.
where     src/pricing.ts · roundLine
for       billing · payments, invoices
replaces  6
said      yes, per line in both
had       orders, payments
from      orders 14 · W-3 · 2026-12-26 15:04Z · bff67ce · mail
`
const refs = (notes: readonly Note[]): string[] => notes.map(refOf)
/** The numbers of the shared notes the pane marks `in doubt`: their writer says something else by now. */
const doubted = (crew: CrewFile, memory: Memory): string[] => ['*shared', 'billing', 'sales'].flatMap(book => noteRows(crew, memory, book, { now: 0, offsetMin: () => 0 })).filter(row => row.state === 'doubt').map(row => row.ref)
const waits = (crew: CrewFile, memory: Memory): string[] => proposalsOf(crew, memory).map(one => `${one.what} ${one.ref}${one.of === undefined ? '' : ` of ${refOf(one.of)}`} for ${one.for.join(' ')} → ${one.judge}`)

describe('the file of a note', () => {
  test('is written in one form, and read back as it was', () => {
    expect(noteText('shared', DRAFT)).toBe(TEXT)
    expect(readNote({ what: 'shared', seat: '', n: 7 }, TEXT)).toEqual({ ...DRAFT, what: 'shared', seat: '', n: 7 })
  })

  test('what a note does not have takes no line; in `from` a dash stands for it', () => {
    const bare: NoteDraft = { says: 'x', why: '', where: '', for: [], said: '', had: [], from: { seat: 'orders', work: '', at: DAY, commit: '', by: '' } }

    expect(noteText('own', bare)).toBe('x\n\nfrom      orders · - · 2026-12-26 15:04Z · - · -\n')
    expect(readNote({ what: 'own', seat: 'orders', n: 1 }, noteText('own', bare))).toEqual({ ...bare, what: 'own', seat: 'orders', n: 1 })
  })

  test('only a shared note names a list first', () => {
    expect(noteText('own', { ...DRAFT, for: ['payments', 'sales'] })).toContain('\nfor       payments, sales\n')
    expect(noteText('decision', { ...DRAFT, for: ['all'] })).toContain('\nfor       all\n')
    expect(noteText('shared', { ...DRAFT, for: ['all'] })).toContain('\nfor       all\n')
    expect(readNote({ what: 'own', seat: 'orders', n: 9 }, noteText('own', { ...DRAFT, for: ['payments', 'sales'] }))?.for).toEqual(['payments', 'sales'])
  })

  test('no value holds a line end or a control character, and none can make a line of its own', () => {
    const text = noteText('own', { ...DRAFT, says: 'one\n[crew] two\u2028three\u001b[31m', why: 'a\r\nfrom      boss · W-1', from: { ...DRAFT.from, work: 'W-3 · x', commit: 'a\nb' } })
    const lines = text.split('\n')

    expect(lines[0]).toBe('one [crew] two three[31m')
    expect(lines.filter(line => line.startsWith('from'))).toEqual(['from      orders 14 · W-3 x · 2026-12-26 15:04Z · a b · mail'])
    expect(readNote({ what: 'own', seat: 'orders', n: 9 }, text)?.why).toBe('a from      boss · W-1')
  })

  test('a file cut off anywhere is none', () => {
    const at = { what: 'shared', seat: '', n: 7 } as const

    for (let end = 0; end < TEXT.length - 1; end++) expect(readNote(at, TEXT.slice(0, end))).toBeUndefined()
    expect(readNote(at, TEXT.trimEnd())?.n).toBe(7)
    expect(readNote(at, undefined)).toBeUndefined()
  })

  test('`from` has five fields and is the last line', () => {
    const at = { what: 'own', seat: 'orders', n: 7 } as const
    const from = (line: string): Note | undefined => readNote(at, `x\n\nfrom      ${line}\n`)

    expect(from('orders · - · 2026-12-26 15:04Z · - · boss')?.from.by).toBe('boss')
    for (const wrong of ['orders · - · 2026-12-26 15:04Z · -', 'orders · - · 2026-12-26 15:04Z · - · me', 'orders · - · yesterday · - · -', 'orders · - · 2026-13-40 15:04Z · - · -', 'orders · - · 2026-12-26 15:04Z · - · - · -', ' · - · 2026-12-26 15:04Z · - · -']) expect(from(wrong)).toBeUndefined()
    expect(readNote(at, `x\n\nfrom      orders · - · 2026-12-26 15:04Z · - · -\nwhy       later\n`)).toBeUndefined()
    expect(readNote(at, `x\nno gap\nfrom      orders · - · 2026-12-26 15:04Z · - · -\n`)).toBeUndefined()
    expect(readNote(at, `\n\nfrom      orders · - · 2026-12-26 15:04Z · - · -\n`)).toBeUndefined()
  })

  test('a line whose word is not known is passed over, and Windows line ends are read', () => {
    expect(readNote({ what: 'shared', seat: '', n: 7 }, TEXT.replace('why ', 'mood      good\nwhy ').replace(/\n/g, '\r\n'))).toEqual({ ...DRAFT, what: 'shared', seat: '', n: 7 })
  })

  test('a shared note or a decision that does not say whom it is for is none', () => {
    const text = TEXT.replace(/for .*\n/, '')

    expect(readNote({ what: 'shared', seat: '', n: 7 }, text)).toBeUndefined()
    expect(readNote({ what: 'decision', seat: '', n: 7 }, text)).toBeUndefined()
    expect(readNote({ what: 'own', seat: 'orders', n: 7 }, text)?.for).toEqual([])
  })

  test('only an older note can be replaced', () => {
    const with6 = (n: number): number | undefined => readNote({ what: 'own', seat: 'orders', n }, TEXT)?.replaces

    expect(with6(7)).toBe(6)
    expect(with6(6)).toBeUndefined()
    expect(with6(3)).toBeUndefined()
  })

  test('a text a hand made longer is cut', () => {
    expect(readNote({ what: 'own', seat: 'orders', n: 1 }, noteText('own', { ...DRAFT, says: 'x'.repeat(5000), why: 'y'.repeat(9000) }))?.says.length).toBeLessThan(400)
  })
})

describe('the name of a note', () => {
  test('is read in every form it is written in', () => {
    const own = { what: 'own', seat: 'orders' } as const

    expect(readRef('14', own)).toEqual({ what: 'own', seat: 'orders', n: 14 })
    expect(readRef(' #14 ', own)?.n).toBe(14)
    expect(readRef('Shared 6', own)).toEqual({ what: 'shared', seat: '', n: 6 })
    expect(readRef('decisions 3', own)).toEqual({ what: 'decision', seat: '', n: 3 })
    expect(readRef('payments  9', own)).toEqual({ what: 'own', seat: 'payments', n: 9 })
    for (const wrong of ['', '0', '014', 'shared', '1.5', '-3', 'x 3', 'member 6', 'shared 6 7', '12345678901']) expect(readRef(wrong, own)).toBeUndefined()
  })

  test('a member that is called as a book is told from the book', () => {
    for (const seat of ['shared', 'decision', 'decisions']) {
      const ref = refOf({ what: 'own', seat, n: 6 })

      expect(ref).toBe(`member ${seat} 6`)
      expect(readRef(ref, { what: 'shared', seat: '' })).toEqual({ what: 'own', seat, n: 6 })
    }
    expect(refOf({ what: 'own', seat: 'orders', n: 6 })).toBe('orders 6')
  })
})

describe('the small files', () => {
  const gone = { at: 5, by: 'boss' }

  test('a state of the wrong shape cannot be read, and is never an empty one', () => {
    const state = { v: 1, gone: { 'shared 6': { ...gone, why: 'old' } }, refused: { 'orders 9': gone }, asked: { 'orders 9': ['sales'] } }

    expect(readState(state)).toEqual(state as never)
    expect(readState({ v: 1, gone: {}, refused: {}, asked: {} })).toEqual({ v: 1, gone: {}, refused: {}, asked: {} })
    for (const wrong of [undefined, null, [], {}, { v: 1 }, { ...state, v: 2 }, { ...state, gone: [] }, { ...state, gone: { 'shared 6': 5 } }, { ...state, gone: { 'shared 6': gone, 'shared 7': { by: 'boss' } } }, { ...state, refused: undefined }, { ...state, asked: { x: 'sales' } }, { ...state, asked: { x: [1] } }]) expect(readState(wrong)).toBeUndefined()
  })

  test('so with what a member dropped; the two that can be lost are read as strictly', () => {
    expect(readDropped({ 6: { at: 0 } })).toEqual({ 6: { at: 0 } })
    for (const wrong of [undefined, [], 'x', { 6: 0 }, { 6: {} }, { 6: { at: 1 }, 7: null }]) expect(readDropped(wrong)).toBeUndefined()
    expect(readGiven({ sessionId: 's', digest: 'd', at: 3, more: 1 })).toEqual({ sessionId: 's', digest: 'd', at: 3 })
    expect(readGiven({ sessionId: 's', at: 3 })).toBeUndefined()
    expect(readMarks({ v: 1, ids: { 'orders 1': 'aa' }, seen: { orders: { commit: 'c', old: ['orders 1'] } } })).toEqual({ v: 1, ids: { 'orders 1': 'aa' }, seen: { orders: { commit: 'c', of: '', old: ['orders 1'] } } })
    expect(readMarks({ v: 1, ids: {}, seen: { orders: { old: [] } } })).toBeUndefined()
  })
})

describe('what holds', () => {
  test('neither what was dropped, by its writer or by the boss, nor what another note took the place of', () => {
    const memory = memoryOf([own('orders', 1), own('orders', 2), own('orders', 3), own('orders', 4, { replaces: 3 }), own('orders', 5)], { dropped: { 'orders 1': 5 }, state: { gone: { 'orders 2': { at: 5, by: 'boss' } } } })

    expect(refs(inForce(memory, 'own', 'orders'))).toEqual(['orders 5', 'orders 4'])
  })

  test('what was replaced does not come back when the newer one goes', () => {
    const memory = memoryOf([shared(5, 'all'), shared(6, 'all', '', { replaces: 5 }), shared(7, 'all', '', { replaces: 6 }), decision(1, 'all'), decision(2, 'all', { replaces: 1 })], { state: { gone: { 'shared 7': { at: 5, by: 'boss' }, 'decision 2': { at: 5, by: 'manager' } } } })

    expect(inForce(memory, 'shared')).toEqual([])
    expect(inForce(memory, 'decision')).toEqual([])
  })

  test('the numbers of two books have nothing to do with each other', () => {
    const memory = memoryOf([shared(6, 'all'), decision(6, 'all'), decision(7, 'all', { replaces: 6 }), own('orders', 6)], { dropped: { 'orders 6': 5 } })

    expect(refs(inForce(memory, 'shared'))).toEqual(['shared 6'])
  })
})

describe('proposals', () => {
  test('a note for others waits for whoever would keep it', () => {
    const memory = memoryOf([own('payments', 1), own('payments', 2, { for: ['invoices'] }), own('payments', 3, { for: ['orders'] }), own('payments', 4, { for: ['orders', 'invoices'] }), own('payments', 5, { for: ['all'] }), own('payments', 6, { for: ['sales'] })])

    expect(waits(shop(), memory)).toEqual(['share payments 6 for sales → sales', 'share payments 5 for all → manager', 'share payments 4 for all orders invoices → manager', 'share payments 3 for sales orders → sales', 'share payments 2 for billing invoices → billing'])
    expect(proposalsOf(shop(), memory, 'billing').map(one => one.ref)).toEqual(['payments 2'])
  })

  test('in a flat crew all of them wait for the manager', () => {
    expect(waits(crewOf('payments invoices'), memoryOf([own('payments', 2, { for: ['invoices'] })]))).toEqual(['share payments 2 for all invoices → manager'])
  })

  test('the judge changes when somebody moves, or a submanager goes', () => {
    const memory = memoryOf([own('payments', 2, { for: ['invoices'] }), own('payments', 3, { for: ['billing'] })])

    expect(waits(shop({ billing: ['payments'], sales: ['invoices'] }), memory)).toEqual(['share payments 3 for billing → billing', 'share payments 2 for sales invoices → sales'])
    expect(waits(shop({ '-billing': ['payments', 'invoices'], sales: ['orders', 'payments', 'invoices'] }), memory)).toEqual(['share payments 3 for sales billing → sales', 'share payments 2 for sales invoices → sales'])
  })

  test('nobody is asked about a note for somebody who left, and one that names others too is for those', () => {
    expect(waits(shop(), memoryOf([own('payments', 2, { for: ['refunds'] })]))).toEqual([])
    expect(waits(shop(), memoryOf([own('payments', 2, { for: ['refunds', 'invoices'] })]))).toEqual(['share payments 2 for billing invoices → billing'])
  })

  test('over once a shared note was made of it, also when that one is gone; over once it was refused', () => {
    const note = own('payments', 2, { for: ['invoices'] })

    expect(waits(shop(), memoryOf([note, shared(1, 'billing invoices', 'payments 2')]))).toEqual([])
    expect(waits(shop(), memoryOf([note, shared(1, 'billing invoices', 'payments 2')], { state: { gone: { 'shared 1': { at: 5, by: 'boss' } } } }))).toEqual([])
    expect(waits(shop(), memoryOf([note], { state: { refused: { 'payments 2': { at: 5, by: 'billing' } } } }))).toEqual([])
    expect(waits(shop(), memoryOf([note], { dropped: { 'payments 2': 5 } }))).toEqual([])
  })

  test('a note that takes the place of a shared one is proposed for the same list, and the shared one is in doubt', () => {
    const memory = memoryOf([own('payments', 2, { for: ['invoices'] }), own('payments', 3, { replaces: 2 }), shared(1, 'billing invoices', 'payments 2')])

    expect(waits(shop(), memory)).toEqual(['replace payments 3 of shared 1 for billing invoices → billing'])
    expect(doubted(shop(), memory)).toEqual(['1'])
    // The list it stands in stays, wherever those it names stand by now.
    expect(waits(shop({ billing: ['payments'], sales: ['invoices'] }), memory)).toEqual(['replace payments 3 of shared 1 for billing invoices → billing'])
  })

  test('through any chain of notes that replaced each other', () => {
    const chain = [own('payments', 2), own('payments', 3, { replaces: 2 }), own('payments', 4, { replaces: 3 }), own('payments', 7, { replaces: 4 })]

    expect(waits(shop(), memoryOf([...chain, shared(1, 'all', 'payments 2')]))).toEqual(['replace payments 7 of shared 1 for all → manager'])
    // The one in the middle was taken over already: that shared note is the one in question.
    expect(waits(shop(), memoryOf([...chain, shared(1, 'all', 'payments 2'), shared(2, 'all', 'payments 3', { replaces: 1 })]))).toEqual(['replace payments 7 of shared 2 for all → manager'])
    // The last one was: nothing is open.
    expect(waits(shop(), memoryOf([...chain, shared(1, 'all', 'payments 2'), shared(2, 'all', 'payments 7', { replaces: 1 })]))).toEqual([])
  })

  test('with other names of its own it goes to the manager when that concerns two keepers', () => {
    const memory = memoryOf([own('payments', 2), own('payments', 3, { replaces: 2, for: ['orders'] }), shared(1, 'billing', 'payments 2')])

    expect(waits(shop(), memory)).toEqual(['replace payments 3 of shared 1 for sales orders → manager'])
  })

  test('a dropped note that stands in a shared list, itself or as the last of a chain', () => {
    const chain = [own('payments', 2), own('payments', 3, { replaces: 2 }), shared(1, 'billing invoices', 'payments 2')]

    expect(waits(shop(), memoryOf([own('payments', 2), shared(1, 'billing', 'payments 2')], { dropped: { 'payments 2': 5 } }))).toEqual(['drop payments 2 of shared 1 for billing → billing'])
    expect(waits(shop(), memoryOf(chain, { dropped: { 'payments 3': 5 } }))).toEqual(['drop payments 3 of shared 1 for billing invoices → billing'])
    // What stood there was taken out as well: nothing is left to ask.
    expect(waits(shop(), memoryOf(chain, { dropped: { 'payments 3': 5 }, state: { gone: { 'shared 1': { at: 6, by: 'boss' } } } }))).toEqual([])
    // The boss took the member's note and not the shared one: that is no word of its writer.
    expect(waits(shop(), memoryOf(chain, { state: { gone: { 'payments 3': { at: 5, by: 'boss' } } } }))).toEqual([])
  })

  test('refused, the shared note stands without doubt; dropped after that, the writer is heard once more', () => {
    const notes = [own('payments', 2), own('payments', 3, { replaces: 2 }), shared(1, 'billing', 'payments 2')]
    const refused = { 'payments 3': { at: 5, by: 'billing' } }

    expect(doubted(shop(), memoryOf(notes, { state: { refused } }))).toEqual([])
    expect(waits(shop(), memoryOf(notes, { state: { refused } }))).toEqual([])
    expect(waits(shop(), memoryOf(notes, { state: { refused }, dropped: { 'payments 3': 9 } }))).toEqual(['drop payments 3 of shared 1 for billing → billing'])
    expect(waits(shop(), memoryOf(notes, { state: { refused: { ...refused, 'payments 3 drop': { at: 9, by: 'billing' } } }, dropped: { 'payments 3': 9 } }))).toEqual([])
  })

  test('what a writer that left had shared stays, and is never in doubt', () => {
    const crew = crewOf('invoices', { billing: ['invoices'] })
    const memory = memoryOf([own('payments', 2), own('payments', 3, { replaces: 2, for: ['all'] }), shared(1, 'billing', 'payments 2')])

    expect(waits(crew, memory)).toEqual([])
    expect(doubted(crew, memory)).toEqual([])
    expect(refs(inForce(memory, 'shared'))).toEqual(['shared 1'])
  })

  test('a keeper is told once, and another one that becomes it too', () => {
    const state = withAsked(memoryOf([]).state, 'billing', ['payments 2', 'payments 3'])

    expect(state.asked).toEqual({ 'payments 2': ['billing'], 'payments 3': ['billing'] })
    expect(withAsked(state, 'billing', ['payments 2'])).toBe(state)
    expect(withAsked(state, 'sales', ['payments 2']).asked['payments 2']).toEqual(['billing', 'sales'])
  })
})

describe('the next number', () => {
  test('is above everything that names an older note of that name: a submanager can be made again', () => {
    const memory = memoryOf([shared(4, 'all', 'billing 7'), own('billing', 2)], { state: { refused: { 'billing 9 drop': { at: 1, by: 'manager' } }, asked: { 'billing 8': ['manager'], 'billing-2 40': ['manager'] }, gone: { 'shared 12': { at: 1, by: 'boss' }, 'decision 20': { at: 1, by: 'boss' } } } })

    expect(lastNumber(memory, 'own', 'billing')).toBe(9)
    expect(lastNumber(memory, 'shared', '')).toBe(12)
    expect(lastNumber(memory, 'decision', '')).toBe(20)
    expect(lastNumber(memoryOf([shared(4, 'all', 'billing 7')]), 'own', 'billing')).toBe(7)
    expect(lastNumber(memoryOf([]), 'own', 'billing')).toBe(0)
  })
})

describe('the file a note names', () => {
  test('is asked about only as a path below the member’s folder', () => {
    expect(pathOf('src/a b.ts · roundLine')).toBe('src/a b.ts')
    expect(pathOf('-dash.ts')).toBe('-dash.ts')
    expect(pathOf('src/..x/a.ts')).toBe('src/..x/a.ts')
    // One of these would end the question for all others.
    for (const wrong of ['', '/etc/passwd', '../x.ts', 'src/../../x.ts', 'src/..', 'C:\\x.ts', 'c:/x.ts', '~/x', '\\x', 'https://x.y/z']) expect(pathOf(wrong)).toBe('')
  })

  test('every way to write a place in it is tried, the longest path first', () => {
    expect(placesIn('src/a.ts')).toEqual([{ path: 'src/a.ts', within: '' }])
    expect(placesIn('src/a.ts:41').map(one => one.path)).toEqual(['src/a.ts:41', 'src/a.ts'])
    expect(placesIn('src/a b.ts, roundLine()')).toContainEqual({ path: 'src/a b.ts', within: 'roundLine()' })
    expect(placesIn('src/a.ts (roundLine)')).toContainEqual({ path: 'src/a.ts', within: 'roundLine' })
    expect(placesIn('src/a.ts · roundLine')).toContainEqual({ path: 'src/a.ts', within: 'roundLine' })
    // The drive is no place in a file.
    expect(placesIn('C:\\x\\a.ts:41').map(one => one.path)).toEqual(['C:\\x\\a.ts:41', 'C:\\x\\a.ts'])
  })
})

describe('the mark of a changed file', () => {
  const at = { commit: 'c1', rest: true, ended: false }
  const a = own('orders', 1, { where: 'src/a.ts · x' })
  const b = own('orders', 2, { where: 'src/b.ts' })
  const memory = memoryOf([a, b, own('orders', 3), own('payments', 1, { where: 'src/a.ts' })])
  const ids = { 'orders 1': 'aa', 'orders 2': 'bb' }
  const look = (some: Memory, marks: GitMarks, commit: string, head: Record<string, string>, disk: Record<string, string> = {}): GitMarks => looked(some, marks, 'orders', commit, new Map(Object.entries(head)), new Map(Object.entries(disk)))

  test('a note gets the id of its file at the first look at which its member is at rest', () => {
    expect(marksDue(memory, emptyMarks(), 'orders', { ...at, rest: false })).toEqual({ ids: [], head: [] })

    const due = marksDue(memory, emptyMarks(), 'orders', at)

    expect(due.ids).toEqual([{ ref: 'orders 1', path: 'src/a.ts' }, { ref: 'orders 2', path: 'src/b.ts' }])
    expect(due.head).toEqual(due.ids)
    expect(withIds(withIds(emptyMarks(), ids), { 'orders 1': 'zz' }).ids).toEqual(ids)
  })

  test('is asked again only when the commit or the notes changed', () => {
    const marks = look(memory, withIds(emptyMarks(), ids), 'c1', { 'src/a.ts': 'aa', 'src/b.ts': 'bb' })

    expect(marks.seen.orders?.old).toEqual([])
    expect(marksDue(memory, marks, 'orders', at)).toEqual({ ids: [], head: [] })
    expect(marksDue(memory, marks, 'orders', { ...at, ended: true })).toEqual({ ids: [], head: [] })
    expect(marksDue(memory, marks, 'orders', { ...at, commit: 'c2' }).head.map(one => one.ref)).toEqual(['orders 1', 'orders 2'])
    expect(marksDue(memoryOf([a]), marks, 'orders', at).head.map(one => one.ref)).toEqual(['orders 1'])
    // Nothing is known of where the folder stands, or of the notes.
    expect(marksDue(memory, marks, 'orders', { ...at, commit: '' })).toEqual({ ids: [], head: [] })
    expect(marksDue({ ...memory, broken: 'x' }, marks, 'orders', { ...at, commit: 'c2' })).toEqual({ ids: [], head: [] })
  })

  test('old: another file in the last commit, or none, and another one on the disk', () => {
    const marks = withIds(emptyMarks(), ids)
    const all = marksDue(memory, marks, 'orders', at).head

    expect(differing(marks, all, new Map([['src/a.ts', 'aa'], ['src/b.ts', 'xx']]))).toEqual([{ ref: 'orders 2', path: 'src/b.ts' }])
    expect(look(memory, marks, 'c2', { 'src/a.ts': 'aa', 'src/b.ts': 'xx' }, { 'src/b.ts': 'xx' }).seen.orders?.old).toEqual(['orders 2'])
    expect(look(memory, marks, 'c2', { 'src/a.ts': 'aa' }, { 'src/b.ts': '' }).seen.orders?.old).toEqual(['orders 2'])
    // Changed and back: the content is what counts, not the commits.
    expect(look(memory, marks, 'c3', { 'src/a.ts': 'aa', 'src/b.ts': 'bb' }).seen.orders?.old).toEqual([])
  })

  test('the member’s own work that is not committed yet is no change; it is looked at again after its next run', () => {
    const marks = look(memory, withIds(emptyMarks(), ids), 'c1', { 'src/a.ts': 'old', 'src/b.ts': 'bb' }, { 'src/a.ts': 'aa' })

    expect(marks.seen.orders).toMatchObject({ old: [], open: true })
    expect(marksDue(memory, marks, 'orders', at).head).toEqual([])
    // Thrown away since: the commit is the same one.
    expect(marksDue(memory, marks, 'orders', { ...at, ended: true }).head).toHaveLength(2)
    expect(look(memory, marks, 'c1', { 'src/a.ts': 'old', 'src/b.ts': 'bb' }, { 'src/a.ts': 'old' }).seen.orders?.old).toEqual(['orders 1'])
  })

  test('a file that was not there has no mark, and is not asked for again', () => {
    const marks = look(memory, withIds(emptyMarks(), { 'orders 1': '', 'orders 2': 'bb' }), 'c1', { 'src/a.ts': 'new', 'src/b.ts': 'bb' })

    expect(marks.seen.orders?.old).toEqual([])
    expect(marksDue(memory, marks, 'orders', at).ids).toEqual([])
  })

  test('git did not answer: what was old stays old, and it is left alone until a run ended or something changed', () => {
    const before = look(memory, withIds(emptyMarks(), ids), 'c1', { 'src/a.ts': 'aa' })
    const marks = unanswered(memory, before, 'orders', 'c2')

    expect(marks.seen.orders?.old).toEqual(['orders 2'])
    expect(marksDue(memory, marks, 'orders', { ...at, commit: 'c2' })).toEqual({ ids: [], head: [] })
    expect(marksDue(memory, marks, 'orders', { commit: 'c2', rest: true, ended: true }).head).toHaveLength(2)
    expect(marksDue(memory, marks, 'orders', { ...at, commit: 'c3' }).head).toHaveLength(2)
    // The same without an id at all.
    expect(marksDue(memory, unanswered(memory, emptyMarks(), 'orders', 'c1'), 'orders', at)).toEqual({ ids: [], head: [] })
  })

  test('a shared note is judged by the member’s note it was made from, also when that one was replaced; an id nobody asks for goes', () => {
    const replaced = memoryOf([a, own('orders', 4, { replaces: 1, where: 'src/a.ts' }), shared(1, 'all', 'orders 1')])
    const marks = look(replaced, withIds(emptyMarks(), { 'orders 1': 'aa', 'orders 4': 'bb' }), 'c2', { 'src/a.ts': 'bb' }, { 'src/a.ts': 'bb' })

    expect(marks.seen.orders?.old).toEqual(['orders 1'])
    expect(look(memoryOf([a, own('orders', 4, { replaces: 1, where: 'src/a.ts' })]), marks, 'c2', { 'src/a.ts': 'bb' }).ids).toEqual({ 'orders 4': 'bb' })
    // One of a seat that left stays as it was, and so do its ids.
    expect(oldOf(look(memoryOf([]), { ...marks, seen: { ...marks.seen, payments: { commit: 'x', of: '', old: ['payments 3'] } } }, 'c2', {}))).toEqual(['payments 3'])
  })
})

describe('texts that are not kept', () => {
  // Made up, and written in pieces: whoever looks for real keys in this file finds none.
  test('keys and passwords', () => {
    const secret = [`-----BEGIN RSA ${'PRIVATE'} KEY-----`, `sk-ant-api03-${'aB3dE5'.repeat(6)}`, `sk_live_${'4eC39HqL'.repeat(3)}`, `ghp_${'aB3dE5'.repeat(6)}`, `glpat-${'abcdefghij'}1234567890`, `xoxb-${'123456789012'}-abcdef`, `AKIA${'IOSFODNN7'}EXAMPLE`, `AIza${'SyA1b2C3d4'.repeat(4)}`, `eyJhbGciOiJIUzI1NiJ9.${'eyJzdWIiOiIxMjM0'}`, 'postgres://shop:hunter2@db/x', 'the password is hunter2x', 'the password is correct-horse-42', 'the token is abc123def456', 'the API key is 9f3a77c2b1d04e55', 'API_KEY=abc123def', `token: "a1b2c3d4e5"`, 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY']

    for (const text of secret) expect(looksLikeKey(`Use ${text} for it.`)).toBe(true)
  })

  test('the same as settings files, connection strings and headers write them', () => {
    const secret = ['DB_PASSWORD=hunter2x', 'POSTGRES_PASSWORD: s3cr3tpw', 'PGPASSWORD=hunter2x', `AWS_SECRET_ACCESS_KEY=${'wJalrXUtnFEMI/K7MDENG'}/bPxRfiCYEXAMPLEKEY`, 'SECRET_KEY=django1nsecure', 'clientSecret: "a1b2c3d4e5f6"', 'accessToken=a1b2c3d4e5f6', `AccountKey=${'Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50u'}SRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==`, 'passphrase: hunter2x', 'redis://:p4ssw0rdx@cache:6379', 'Authorization: Bearer 9f3a77c2b1d04e55aa', 'the password for the staging database is hunter2x']

    expect(secret.filter(text => !looksLikeKey(`Use ${text} for it.`))).toEqual([])
  })

  test('what only looks a little like one is kept', () => {
    const plain = ['The password is rotated every week.', 'bff67ce4a1b2c3d4e5f60718293a4b5c6d7e8f90', 'pk_orders_customerinvoices', 'npm_config_registry is set by the image', 'OrderDiscountCodeValidatorServiceFactoryV2', 'src/a/b/VeryLongFolderName2024/AnotherLongFolderName2025/x.ts', 'https://shop.example/a:b', 'The token lives for 15 minutes.', 'The token is base64-encoded.', 'The password is sha256-hashed.', 'The password is sha256 here.', 'The secret is hs256-signed.', 'The token is a word of 12 letters.', 'API key: ask the boss', 'max_tokens=200000 is the limit', 'MAX_TOKEN=128000', 'The token for v2 is base64-encoded.', 'The password for a new user is sha256-hashed.', 'DB_PASSWORD_FILE=/run/secrets/db2', 'Bearer tokens are checked in src/auth/v2/middleware.ts', 'DB_PASSWORD comes from the vault, version 2']

    for (const text of plain) expect(looksLikeKey(text)).toBe(false)
  })
})

describe('the words of the boss', () => {
  const typed = ['Round per line,\n  in both. No, only one code per order!', 'yes']

  test('stand in what they typed, white space folded, three at least or all of it', () => {
    for (const said of ['round per line, in both', '“only one code per order”', 'one code per', 'yes', 'YES']) expect(isSaid(said, typed)).toBe(true)
    for (const said of ['', '""', 'per line', 'one code', 'round per order', 'yes it is so']) expect(isSaid(said, typed)).toBe(false)
    expect(isSaid('round per line', [])).toBe(false)
    // Two prompts are two texts.
    expect(isSaid('per order! yes', typed)).toBe(false)
  })

  test('begin and end where words do: a part of a word can say the opposite', () => {
    for (const [said, prompt] of [['safe to merge now', 'It is unsafe to merge now.'], ['limited per customer', 'codes are unlimited per customer'], ['paid orders are deleted', 'the unpaid orders are deleted'], ['paid orders are deleted', 'non-paid orders are deleted'], ['keep it per line', 'keep it per lineitem']] as const) expect([said, isSaid(said, [prompt])]).toEqual([said, false])
    // The same words stand there a second time, whole.
    expect(isSaid('paid orders are deleted', ['No unpaid orders are deleted, but paid orders are deleted.'])).toBe(true)
    expect(isSaid('“iade satır başına yapılır”', ['Evet: iade satır başına yapılır, sipariş başına değil'])).toBe(true)
  })

  test('a script without spaces counts by its characters', () => {
    expect(isSaid('每行四舍五入', ['请按每行四舍五入，不要按订单。'])).toBe(true)
    expect(isSaid('每行', ['请按每行四舍五入，不要按订单。'])).toBe(false)
  })
})

test('the helpers say what they mean', () => {
  expect(books(item({ to: 'orders' })).open[0]?.to).toBe('orders')
  expect(HOUR).toBe(3_600_000)
})
