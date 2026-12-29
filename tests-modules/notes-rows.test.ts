// The memory as the pane draws it, and the answers of the command.

import { describe, expect, test } from 'claude-code/testing'

import { DAY, HOUR, crewOf, decision, memoryOf, own, shared, shop } from '../tests/helpers/notes'
import { bookRows, latestRows, noteId, noteRows, notesAnswer, refIn, whenText, whomText } from '../src/core/notes'
import type { Clock } from '../src/core/notes'

const UTC: Clock = { now: DAY + HOUR, offsetMin: () => 0 }
const rows = (book: string, memory: Parameters<typeof noteRows>[1], crew = shop()): string[] => noteRows(crew, memory, book, UTC).map(row => [row.part ?? '', row.ref, row.state, row.whom, row.from].join('|'))

describe('the time of a note', () => {
  test('today it is the clock, else the day, both in the zone of the machine', () => {
    const at = (time: number, now: number, east: number): string => whenText(time, { now, offsetMin: () => east })
    const late = Date.UTC(2026, 11, 26, 21, 30)

    expect(at(late, late + HOUR, 0)).toBe('21:30')
    // Three hours to the east the day has turned at 21:00 UTC already.
    expect(at(late, late + HOUR, 180)).toBe('00:30')
    expect(at(late - HOUR, late, 180)).toBe('26 Dec')
    expect(at(late - HOUR, late, 0)).toBe('20:30')
    // To the west it is still the day before.
    expect(at(Date.UTC(2026, 11, 27, 2), Date.UTC(2026, 11, 27, 9), -300)).toBe('26 Dec')
    expect(at(Date.UTC(2026, 11, 27, 6), Date.UTC(2026, 11, 27, 9), -300)).toBe('01:00')
    expect(at(0, late, 0)).toBe('')
    // The same clock time of another year is another day.
    expect(at(Date.UTC(2025, 11, 26, 21, 30), late, 0)).toBe('26 Dec')
  })

  test('each moment has the offset of its own day', () => {
    const summer = Date.UTC(2026, 6, 1, 22, 30)

    expect(whenText(summer, { now: DAY, offsetMin: ts => (ts === summer ? 120 : 60) })).toBe('2 Jul')
  })
})

test('whom a note is for, in words', () => {
  expect(whomText(['all'])).toBe('everybody')
  expect(whomText(['billing', 'payments', 'invoices'])).toBe('billing (payments, invoices)')
  expect(whomText(['all', 'orders'])).toBe('everybody (orders)')
  expect(whomText([])).toBe('')
})

describe('the books', () => {
  const memory = memoryOf([
    own('payments', 9, { for: ['invoices'] }), own('payments', 8), own('payments', 7), own('orders', 1), own('orders', 2, { replaces: 1 }), own('billing', 3), own('billing', 4, { for: ['orders'] }),
    shared(1, 'billing payments', 'payments 7'), shared(2, 'all', 'orders 1'), shared(3, 'sales'), decision(1, 'all', { said: 'one code' }), decision(2, 'billing', { from: { seat: 'billing', work: 'W-2', at: DAY, commit: '', by: '' } }), decision(3, 'orders payments'),
  ], { old: ['payments 7', 'payments 8'] })

  test('stand in the order of the list; a proposal is counted where it is answered', () => {
    expect(bookRows(shop(), memory).map(row => [row.book, row.lead, row.module, row.count, row.old, row.proposed])).toEqual([
      ['*shared', '', false, 1, 0, 1],
      ['*decisions', '', false, 2, 0, 0],
      // One shared, one decision, and two notes of its own, one of which waits for the other submanager.
      ['billing', '', true, 3, 1, 2],
      ['sales', '', true, 1, 0, 1],
      ['payments', 'billing', false, 3, 2, 0],
      ['invoices', 'billing', false, 0, 0, 0],
      ['orders', 'sales', false, 1, 0, 0],
      ['cart', 'sales', false, 0, 0, 0],
      ['auth', '', false, 0, 0, 0],
      ['crew-dev', '', false, 0, 0, 0],
    ])
  })

  test('the shared book: what waits for a yes first, then what the manager keeps', () => {
    expect(rows('*shared', memory)).toEqual(['|orders 2|proposed|everybody|orders', '|2|doubt|everybody|orders'])
    expect(noteRows(shop(), memory, '*shared', UTC)[0]).toMatchObject({ replaces: '2 · Everybody knows 2.', says: 'orders knows 2.' })
  })

  test('a dropped note that stands there still says what a yes takes out', () => {
    const dropped = noteRows(shop(), memoryOf([own('orders', 1), shared(2, 'all', 'orders 1')], { dropped: { 'orders 1': 5 } }), '*shared', UTC)[0]

    expect(dropped).toMatchObject({ ref: 'orders 1', says: 'Take out 2: Everybody knows 2.', why: 'orders dropped the note it was made from.', state: 'proposed', replaces: '' })
  })

  test('the decisions: of the boss with their words, of the manager, and in a module of its submanager', () => {
    expect(rows('*decisions', memory)).toEqual(['|3|manager|orders, payments|', '|1|yours|everybody|'])
    expect(noteRows(shop(), memory, '*decisions', UTC)[1]?.said).toBe('“one code”')
    expect(rows('billing', memory).at(-1)).toBe('Decisions|2|submanager|billing|billing')
  })

  test('the book of a submanager: its notes under both lists, and no two rows of one id', () => {
    expect(rows('billing', memory)).toEqual(['Notes|payments 9|proposed|billing (invoices)|payments', 'Notes|1||billing (payments)|payments', 'Notes|billing 4|proposed|orders|billing', 'Notes|billing 3|||billing', 'Decisions|2|submanager|billing|billing'])

    const ids = noteRows(shop(), memory, 'billing', UTC).map(noteId)

    expect(new Set(ids).size).toBe(ids.length)
  })

  test('a member’s book: every note that holds, with what became of it', () => {
    expect(rows('payments', memory)).toEqual(['|9|proposed|invoices|payments', '|8|||payments', '|7|shared||payments'])
    expect(noteRows(shop(), memory, 'orders', UTC)[0]).toMatchObject({ ref: '2', replaces: '1 · orders knows 1.', when: '15:06', state: 'proposed' })
    expect(noteRows(shop(), memory, 'nobody', UTC)).toEqual([])
  })

  test('nothing is drawn out of files that cannot be read', () => {
    const broken = { ...memory, broken: '/x/state.json' }

    expect([bookRows(shop(), broken), noteRows(shop(), broken, '*shared', UTC), latestRows(shop(), broken, UTC)]).toEqual([[], [], []])
    expect(notesAnswer(shop(), broken, '', UTC)).toBe('The notes cannot be read: /x/state.json')
  })

  test('every id of a row leads back to the note it stands for', () => {
    expect(refIn('*shared', '6')).toBe('shared 6')
    expect(refIn('*shared', 'payments 9')).toBe('payments 9')
    expect(refIn('*decisions', '3')).toBe('decision 3')
    expect(refIn('billing', 's7')).toBe('shared 7')
    expect(refIn('billing', 'd5')).toBe('decision 5')
    expect(refIn('billing', 'sbilling 3')).toBe('billing 3')
    expect(refIn('billing', 'spayments 9')).toBe('payments 9')
    expect(refIn('orders', '14')).toBe('orders 14')
    expect(refIn('shared', '14')).toBe('member shared 14')
    // A member whose name begins as the two marks do.
    expect(refIn('*shared', 'sales 2')).toBe('sales 2')
    expect(refIn('*shared', 'dispatch 2')).toBe('dispatch 2')
    expect(refIn('billing', 'ssales 2')).toBe('sales 2')
    expect(refIn('billing', 'sdispatch 2')).toBe('dispatch 2')
    for (const none of ['', 'x', 's', 'SERVICE.md', '-1']) expect(refIn('orders', none)).toBeUndefined()
  })
})

describe('the newest', () => {
  test('of all books, eight at most; a shared note once, as the shared one', () => {
    const at = (minutes: number) => ({ seat: 'orders', work: '', at: DAY + minutes * 60_000, commit: '', by: '' as const })
    const memory = memoryOf([own('orders', 1, { from: at(1) }), own('orders', 2, { from: at(9), for: ['cart'] }), shared(1, 'billing', '', { from: { ...at(1), n: 1 } }), shared(2, 'all', '', { from: at(5) }), decision(1, 'all', { from: at(7) }), decision(2, 'sales', { from: at(3) }), own('billing', 3, { from: at(2) })])

    expect(latestRows(shop(), memory, UTC)).toEqual([
      { book: 'orders', ref: '2', says: 'orders knows 2.', when: '15:13', proposed: true },
      { book: '*decisions', ref: '1', says: 'It is so 1.', when: '15:11', proposed: false },
      { book: '*shared', ref: '2', says: 'Everybody knows 2.', when: '15:09', proposed: false },
      { book: 'sales', ref: 'd2', says: 'It is so 2.', when: '15:07', proposed: false },
      { book: 'billing', ref: 'sbilling 3', says: 'billing knows 3.', when: '15:06', proposed: false },
      { book: 'billing', ref: 's1', says: 'Everybody knows 1.', when: '15:05', proposed: false },
    ])
    expect(latestRows(shop(), memoryOf(Array.from({ length: 12 }, (_, n) => own('orders', n + 1))), UTC).map(row => row.ref)).toEqual(['12', '11', '10', '9', '8', '7', '6', '5'])
  })

  test('a press on one of them opens a row that is there', () => {
    const memory = memoryOf([own('orders', 2, { for: ['cart'] }), own('billing', 3), shared(1, 'billing'), shared(2, 'all'), decision(1, 'all'), decision(2, 'sales')])

    for (const one of latestRows(shop(), memory, UTC)) expect(noteRows(shop(), memory, one.book, UTC).map(noteId)).toContain(one.ref)
  })
})

describe('the command', () => {
  const memory = memoryOf([own('payments', 9, { for: ['invoices'] }), own('payments', 8), shared(1, 'billing'), decision(1, 'billing', { said: 'one code' })], { old: ['payments 8'] })

  test('the books, and one of them', () => {
    expect(notesAnswer(crewOf('payments'), memoryOf([own('payments', 9, { for: ['all'] }), own('payments', 8)], { old: ['payments 8'] }), '', UTC)).toBe('shared  0 · 1 proposed\ndecisions  0\npayments  2 · 1 may be old\ncrew-dev  0')
    expect(notesAnswer(shop(), memory, 'payments', UTC)).toBe('9  payments knows 9. · 15:13 · proposed\n8  payments knows 8. · 15:12 · may be old')
    expect(notesAnswer(shop(), memory, 'billing', UTC)).toBe('payments 9  payments knows 9. · 15:13 · proposed\nshared 1  Everybody knows 1. · 15:05\ndecision 1  It is so 1. · 15:05 · yours')
    expect(notesAnswer(shop(), memoryOf([]), 'shared', UTC)).toBe('no shared notes')
    expect(notesAnswer(shop(), memoryOf([]), 'decisions', UTC)).toBe('no decisions')
    expect(notesAnswer(shop(), memory, 'refunds', UTC)).toBe('no member named "refunds"')
  })

  test('`shared` and `decisions` are all there are, those of the modules too, with whom each is for', () => {
    // Its submanager keeps it, and whoever just said it to the manager looks for it under `decisions`.
    expect(notesAnswer(shop(), memory, 'decisions', UTC)).toBe('1  It is so 1. · 15:05 · yours · for billing')
    expect(notesAnswer(shop(), memory, 'shared', UTC)).toBe('payments 9  payments knows 9. · 15:13 · proposed · for billing (invoices)\n1  Everybody knows 1. · 15:05 · for billing')

    const more = memoryOf([decision(1, 'sales'), decision(2, 'all'), decision(3, 'billing', { for: ['billing', 'payments'] }), shared(1, 'all'), shared(2, 'billing'), own('billing', 4)])

    expect(notesAnswer(shop(), more, 'decisions', UTC).split('\n').map(line => line.split('  ')[0])).toEqual(['3', '2', '1'])
    expect(notesAnswer(shop(), more, 'decisions', UTC)).toContain('for billing, payments')
    // What a submanager keeps for itself is no shared note.
    expect(notesAnswer(shop(), more, 'shared', UTC).split('\n').map(line => line.split('  ')[0])).toEqual(['2', '1'])
  })

  test('a member that is called as a book', () => {
    const crew = crewOf('shared payments')
    const both = memoryOf([own('shared', 1), shared(5, 'all')])

    expect(notesAnswer(crew, both, 'member shared', UTC)).toContain('1  shared knows 1.')
    expect(notesAnswer(crew, both, 'shared', UTC)).toContain('5  Everybody knows 5.')
  })
})
