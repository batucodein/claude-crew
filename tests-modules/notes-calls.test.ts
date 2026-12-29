// The calls of `note` and `decide`: who may do what, every refusal in words, and what the office does for a request.

import { describe, expect, test } from 'claude-code/testing'

import { DAY, books, crewOf, decision, item, memoryOf, own, shared, shop } from '../tests/helpers/notes'
import { DECIDE, LEAD_NOTE, MAX_SAYS, MAX_WHERE, MAX_WHY, MEMBER_NOTE, checkDecide, checkKeep, checkNote, emptyMemory, keptAnswer, moduleAsked, readKeep, readText, refOf, withPlan } from '../src/core/notes'
import type { CallCtx, KeepPlan, KeepRequest, Memory, NoteCall } from '../src/core/notes'
import { BOSS, MANAGER } from '../src/core/types'

const NOW = DAY + 500_000_000
const TYPED = ['Please round per line in both services.']
const ctxOf = (seat: string, memory: Memory = memoryOf([]), more: Partial<CallCtx> = {}): CallCtx => ({ crew: shop(), ledger: books(), memory, seat, now: NOW, typed: TYPED, ...more })
const note = (seat: string, input: Record<string, unknown>, memory?: Memory, more?: Partial<CallCtx>): NoteCall => checkNote(input, ctxOf(seat, memory, more))
const decide = (seat: string, input: Record<string, unknown>, memory?: Memory, more?: Partial<CallCtx>): NoteCall => checkDecide(input, ctxOf(seat, memory, more))
/** The refusal of a call; '' when it was not refused. */
const no = (got: NoteCall): string => (got.do === 'refuse' ? got.answer : '')
const keep = (seat: string, request: KeepRequest, memory?: Memory, more?: Partial<CallCtx>): KeepPlan & { said: string } => {
  const plan = checkKeep(request, ctxOf(seat, memory, more))

  if ('error' in plan) throw new Error(plan.error)

  return { ...plan, said: plan.answer(7) }
}
const wrong = (seat: string, request: KeepRequest, memory?: Memory, more?: Partial<CallCtx>): string => {
  const plan = checkKeep(request, ctxOf(seat, memory, more))

  return 'error' in plan ? plan.error : ''
}

describe('the limits of a call', () => {
  test('one thing in a call, and something to do', () => {
    expect(no(note('payments', {}))).toBe('Nothing to do: give one of says, read, drop.')
    // A model fills in what it does not need with nothing.
    expect(no(note('payments', { says: '', read: null, drop: ' ', why: 'x' }))).toBe('Nothing to do: give one of says, read, drop.')
    expect(no(note('billing', {}))).toBe('Nothing to do: give one of says, read, drop, accept, refuse.')
    expect(no(note('payments', { says: 'x', read: 'notes' }))).toBe('One thing in a call: says or read.')
    expect(no(note('payments', { says: 'x', drop: 3 }))).toBe('One thing in a call: says or drop. To correct a note: says, with replaces.')
  })

  test('a text at its limit is kept, one character over is not', () => {
    for (const [field, max] of [['says', MAX_SAYS], ['why', MAX_WHY], ['where', MAX_WHERE]] as const) {
      const at = (length: number): NoteCall => note('payments', { says: 'fact', [field]: 'x'.repeat(length) })

      expect(at(max).do).toBe('write')
      expect(no(at(max + 1))).toBe(`${field}: ${max + 1} of ${max} characters.`)
    }
    expect(no(decide(MANAGER, { what: 'x'.repeat(161) }))).toBe('what: 161 of 160 characters.')
    expect(no(decide(MANAGER, { what: 'x', said: 'y'.repeat(601) }))).toBe('said: 601 of 600 characters.')
  })

  test('one line, a text, and no key', () => {
    expect(no(note('payments', { says: 'one\ntwo' }))).toBe('says: one line, at most 160 characters. A second fact is a second note.')
    expect(no(note('payments', { says: 'one', why: 'a\u2028b' }))).toContain('why: one line')
    expect(note('payments', { says: 'one\n' }).do).toBe('write')
    expect(no(note('payments', { says: 5, read: undefined }))).toBe('says: a text of one line, at most 160 characters.')
    expect(no(note('payments', { says: 'the password is hunter2x' }))).toBe('That looks like a key. A note is read by others: leave it out.')
    expect(no(note('payments', { says: 'x', where: 'https://a:b1c2@x.y' }))).toContain('looks like a key')
    expect(no(decide(MANAGER, {}))).toBe('what: what holds from now on, in one sentence.')
    expect(no(note('payments', { says: '\u200b' }))).toBe('says: the fact, in one sentence.')
  })

  test('nothing is written and nothing read out of files that cannot be read', () => {
    const broken = { ...memoryOf([own('payments', 1)]), broken: '/x' }

    for (const got of [note('payments', { says: 'x' }, broken), note('payments', { read: '1' }, broken), decide(MANAGER, { what: 'x' }, broken)]) expect(no(got)).toBe('The notes cannot be read right now; try again later.')
    expect(wrong(MANAGER, { do: 'drop', ref: 'shared 1' }, broken)).toContain('cannot be read')
    expect(readText('notes', ctxOf('payments', broken))).toContain('cannot be read')
  })
})

test('a seat that was let go while it ran writes nothing, and hears why', () => {
  const said = 'This session is not on the team any more.'

  expect([no(note('refunds', { says: 'x' })), no(note('refunds', { read: 'notes' })), no(decide('refunds', { what: 'x' })), wrong('refunds', { do: 'drop', ref: 'shared 1' })]).toEqual([said, said, said, said])
})

describe('whom a note is for', () => {
  const whom = (seat: string, names: unknown): string => no(note(seat, { says: 'x', for: names }))

  test('names of the team', () => {
    expect(whom('payments', ['refunds'])).toBe('for: no member named "refunds". The team: billing, sales, payments, invoices, orders, cart, auth.')
    expect(whom('payments', ['manager'])).toBe('for: the manager opens every note. Name the members who must know it, or all.')
    expect(whom('payments', ['crew-dev'])).toBe('for: crew-dev works on Crew and not on the product, so it is given no notes. Name others, or all.')
    expect(whom('payments', 7)).toContain('for: names of members, or all.')
    expect(whom('payments', ['orders', 7])).toContain('for: names of members, or all.')
    // A module that is gone is nobody a new note can be for.
    expect(no(note('payments', { says: 'x', for: ['delivery'] }, undefined, { crew: shop({ billing: [], '-delivery': ['auth'] }) }))).toContain('no member named "delivery"')
  })

  test('as a list or in one text, in any case, each once, the writer not counted', () => {
    expect(note('payments', { says: 'x', for: 'Orders, all orders payments' })).toEqual({ do: 'write', draft: { says: 'x', why: '', where: '', for: ['orders', 'all'], said: '', had: [] } })
    expect(note('payments', { says: 'x', for: ['payments'] })).toMatchObject({ do: 'write', draft: { for: [] } })
  })
})

describe('a member', () => {
  const memory = memoryOf([own('payments', 1), own('payments', 2, { for: ['invoices'] }), own('payments', 9), own('orders', 4), shared(1, 'billing', 'payments 9'), shared(2, 'all'), decision(3, 'sales')], { dropped: { 'payments 1': 5 } })

  test('writes a note of its own', () => {
    expect(note('payments', { says: 'New.', why: 'w', where: 'src/a.ts' }, memory)).toEqual({ do: 'write', draft: { says: 'New.', why: 'w', where: 'src/a.ts', for: [], said: '', had: [] } })
    expect(note('crew-dev', { says: 'New.' }).do).toBe('write')
  })

  test('is told when a note of its own says the same, and how to write it again', () => {
    expect(no(note('payments', { says: 'PAYMENTS  knows 9' }, memory))).toBe('Note 9 says the same. To change its reason, its file or whom it is for: call again with replaces=9.')
    // A look at the file that found the note still right.
    expect(note('payments', { says: 'payments knows 9.', replaces: 9 }, memory)).toMatchObject({ do: 'write', draft: { replaces: 9 } })
    // What was dropped, and what another member knows, is in nobody's way.
    expect(note('payments', { says: 'payments knows 1.' }, memory).do).toBe('write')
    expect(note('payments', { says: 'orders knows 4.' }, memory).do).toBe('write')
  })

  test('replaces only a note of its own that holds', () => {
    const replaces = (what: unknown): string => no(note('payments', { says: 'x', replaces: what }, memory))

    expect(replaces(1)).toBe('payments 1 holds no more: payments dropped it.')
    expect(replaces(44)).toBe('There is no note payments 44. The newest is 9.')
    expect(replaces('orders 4')).toBe('replaces: orders 4 is a note of orders. Tell it what is wrong.')
    expect(replaces('shared 1')).toBe('replaces: shared 1 came from your note 9. Call again with replaces=9, and its keeper is asked.')
    expect(replaces('shared 2')).toBe('replaces: shared 2 is not your note. Escalate what is wrong with it.')
    expect(replaces('decision 3')).toBe('replaces: decision 3 is a decision, and not yours to change: escalate it, and sales decides.')
    expect(replaces('the old one')).toBe('replaces: the number of your note.')
    expect(note('payments', { says: 'x', replaces: 'payments 9' }, memory)).toMatchObject({ do: 'write', draft: { replaces: 9 } })
  })

  test('a note that is corrected before anybody answered is still proposed; one that was refused is not', () => {
    expect(note('payments', { says: 'x', replaces: 2 }, memory)).toMatchObject({ draft: { for: ['invoices'] } })
    expect(note('payments', { says: 'x', replaces: 2, for: ['orders'] }, memory)).toMatchObject({ draft: { for: ['orders'] } })
    // What another note of its is proposed for is none of this one's.
    expect(note('payments', { says: 'x', replaces: 9 }, memory)).toMatchObject({ draft: { for: [] } })
    expect(note('payments', { says: 'x', replaces: 2 }, { ...memory, state: { ...memory.state, refused: { 'payments 2': { at: 1, by: 'billing' } } } })).toMatchObject({ draft: { for: [] } })
  })

  test('drops its own, and is told who keeps the rest', () => {
    expect(note('payments', { drop: '2' }, memory)).toEqual({ do: 'drop', n: 2, answer: 'Note 2 is dropped.' })
    expect(note('payments', { drop: 9 }, memory)).toEqual({ do: 'drop', n: 9, answer: 'Note 9 is dropped. billing is asked to take shared 1 out as well.' })
    expect(no(note('payments', { drop: 1 }, memory))).toBe('payments 1 holds no more: payments dropped it.')
    expect(no(note('payments', { drop: 'x' }, memory))).toBe('drop: the number of your note.')
    expect(no(note('payments', { drop: 'shared 1' }, memory))).toBe('shared 1 is kept by billing, not by you. It came from your note 9: drop that one, and it is asked.')
    expect(no(note('payments', { drop: 'shared 2' }, memory))).toBe('shared 2 is kept by the manager, not by you.')
    expect(no(note('payments', { drop: 'orders 4' }, memory))).toBe('orders 4 is a note of orders: tell it what is wrong.')
  })

  test('answers no proposal and decides nothing', () => {
    expect(no(note('invoices', { accept: 'payments 2' }, memory))).toBe('Whoever keeps a list answers what is proposed for it: payments 2 waits for billing.')
    expect(no(note('invoices', { refuse: 'x', why: 'y' }, memory))).toBe('Whoever keeps a list answers what is proposed for it.')
    expect(no(decide('payments', { what: 'x' }))).toBe('Decisions are made by the manager and, for your module, by billing: send kind=escalate.')
    expect(no(decide('auth', { what: 'x' }))).toBe('Decisions are made by the manager: send kind=escalate.')
    expect(wrong('payments', { do: 'accept', ref: 'payments 2' }, memory)).toBe('payments keeps no shared notes and no decisions.')
  })

  test('the answer to a note says to whom it was proposed, and what is wrong with its file', () => {
    const all = memoryOf([own('payments', 1), own('payments', 2, { for: ['invoices'] }), own('payments', 3, { replaces: 1 }), shared(1, 'all', 'payments 1')])
    const said = (n: number, lost = ''): string => keptAnswer(shop(), all, all.own.payments?.[n - 1] ?? own('payments', 99), lost)

    expect(said(1)).toBe('Note 1 is kept.')
    expect(said(2, 'src/x.ts is not in your copy, so Crew cannot tell when it changes.')).toBe('Note 2 is kept. It is proposed to billing, for billing, naming invoices. src/x.ts is not in your copy, so Crew cannot tell when it changes.')
    expect(said(3)).toBe('Note 3 is kept, in the place of 1. The manager is asked to put it in the place of shared 1.')
  })
})

describe('a submanager', () => {
  const memory = memoryOf([own('billing', 2), own('billing', 3, { for: ['orders'] }), own('payments', 9, { for: ['invoices'] }), own('orders', 5, { for: ['cart'] }), shared(1, 'billing'), shared(2, 'all'), shared(3, 'sales'), decision(1, 'billing'), decision(2, 'billing', { said: 'round per line' }), decision(3, 'all')])

  test('without `for` it is a note of its own; for its own module a shared one at once; else a proposal', () => {
    expect(note('billing', { says: 'x' }).do).toBe('write')
    expect(note('billing', { says: 'x', for: ['payments', 'invoices'] })).toEqual({ do: 'keep', request: { do: 'share', says: 'x', why: '', where: '', for: ['payments', 'invoices'] }, answer: 'Handed to the office. It becomes a shared note for billing, naming payments, invoices.' })
    expect(note('billing', { says: 'x', for: ['billing'] }).do).toBe('keep')
    expect(note('billing', { says: 'x', for: ['all'] })).toMatchObject({ do: 'write', draft: { for: ['all'] } })
    expect(note('billing', { says: 'x', for: ['payments', 'orders'] }).do).toBe('write')
  })

  test('a note of its own that its module needs as well becomes the shared one', () => {
    expect(note('billing', { says: 'billing knows 2.', for: ['billing'] }, memory)).toMatchObject({ do: 'keep', request: { of: 2 } })
    expect(keep('billing', { do: 'share', says: 'billing knows 2.', why: '', where: '', for: ['billing'], of: 2 }, memory).write?.draft.from).toMatchObject({ seat: 'billing', n: 2 })
  })

  test('replaces what it keeps, and nothing else', () => {
    expect(note('billing', { says: 'x', replaces: 'shared 1' }, memory)).toMatchObject({ do: 'keep', request: { replaces: 1, for: [] } })
    expect(keep('billing', { do: 'share', says: 'x', why: '', where: '', for: [], replaces: 1 }, memory).write?.draft).toMatchObject({ for: ['billing'], replaces: 1 })
    expect(no(note('billing', { says: 'x', replaces: 'shared 3' }, memory))).toBe('shared 3 is kept by sales: tell it what is wrong.')
    expect(no(note('billing', { says: 'x', replaces: 'shared 1', for: ['all'] }, memory))).toBe('replaces: shared 1 stays until the other list has the new note. Write it without replaces, and drop shared 1 once it is shared.')
    expect(no(note('billing', { says: 'x', replaces: 2, for: ['billing'] }, memory))).toContain('say which one of that list it takes the place of')
    expect(note('billing', { says: 'x', replaces: 2 }, memory)).toMatchObject({ do: 'write', draft: { replaces: 2 } })
  })

  test('answers what waits for it', () => {
    expect(note('billing', { accept: 'payments 9' }, memory)).toEqual({ do: 'keep', request: { do: 'accept', ref: 'payments 9' }, answer: 'Handed to the office. It becomes a shared note for billing, naming invoices.' })
    expect(no(note('billing', { accept: 'orders 5' }, memory))).toBe('orders 5 waits for sales. Proposed to you: payments 9.')
    expect(no(note('sales', { accept: 'payments 8' }, memory))).toBe('payments 8 is not proposed. Proposed to you: orders 5, billing 3.')
    expect(no(note('billing', { refuse: 'payments 9' }, memory))).toBe('refuse: say why. payments is told.')
    expect(note('billing', { refuse: 'payments 9', why: 'known' }, memory)).toMatchObject({ do: 'keep', request: { do: 'refuse', ref: 'payments 9', why: 'known' } })
    expect(no(note('billing', { accept: '9' }, memory))).toBe('A proposal is named by its member and number, as payments 9. Proposed to you: payments 9.')
  })

  test('decides for its module; what is about others is the manager’s', () => {
    expect(decide('billing', { what: 'x' }, memory)).toMatchObject({ do: 'keep', request: { do: 'decide', what: 'x', for: [] } })
    expect(keep('billing', { do: 'decide', what: 'x', why: '', for: [] }, memory).write?.draft.for).toEqual(['billing'])
    expect(no(decide('billing', { what: 'x', for: ['payments', 'orders'] }, memory))).toBe("A decision for payments, orders is the manager's: send kind=escalate.")
    expect(no(decide('billing', { what: 'x', for: ['cart'] }, memory))).toBe('A decision for cart is for sales to make: ask it.')
    expect(no(decide('billing', { what: 'x', replaces: 3 }, memory))).toBe("A decision for everybody is the manager's: send kind=escalate.")
    expect(no(decide('billing', { what: 'x', replaces: 3, for: ['payments'] }, memory))).toBe('decision 3 is kept by the manager: escalate it.')
  })

  test('drops what it keeps; a decision of the boss only with their words', () => {
    expect(note('billing', { drop: 'shared 1', why: 'gone' }, memory)).toEqual({ do: 'keep', request: { do: 'drop', ref: 'shared 1', why: 'gone' }, answer: 'Handed to the office. shared 1 holds no more.' })
    expect(note('billing', { drop: '2' }, memory)).toMatchObject({ do: 'drop', n: 2 })
    expect(no(note('billing', { drop: 'shared 2' }, memory))).toBe('shared 2 is kept by the manager: escalate what is wrong with it.')
    expect(no(note('billing', { drop: 'payments 9' }, memory))).toBe('payments 9 is a note of payments: tell it what is wrong. Only payments and the boss drop it.')
    expect(no(note('billing', { drop: 'decision 2' }, memory))).toBe('decision 2 is a decision of the boss. It goes only with their own words: ask them, then call again with said.')
    expect(no(note('billing', { drop: 'decision 2', said: 'I said so, really' }, memory))).toBe('said: not found in what the boss typed last. Give three words or more as they stand in their prompt, or ask them.')
    // Without their words it would not go either, so that is no way out here.
    expect(no(note('billing', { drop: 'decision 2', said: 'per line in both' }, memory, { typed: [] }))).toBe('said: no words of the boss came with this turn, so ask them.')
    expect(no(decide('billing', { what: 'x', replaces: 2, said: 'I said so, really' }, memory))).toEndWith(', or ask them.')
    expect(note('billing', { drop: 'decision 2', said: 'per line in both' }, memory).do).toBe('keep')
  })

  test('nobody is sent to ask or to tell the manager: the tool `send` refuses both, and what is for it is escalated', () => {
    const said = [
      no(note('billing', { drop: 'shared 2' }, memory)),
      no(note('billing', { says: 'x', replaces: 'shared 2' }, memory, { crew: shop({ billing: ['payments'], sales: ['orders'] }) })),
      no(decide('billing', { what: 'x', replaces: 3, for: ['payments'] }, memory)),
      no(note('payments', { says: 'x', replaces: 'shared 2' }, memory)),
      readText('decision 4', { crew: shop(), ledger: books(), memory: memoryOf([decision(4, 'orders invoices')]), seat: 'auth', now: 1 }),
    ]

    for (const one of said) {
      expect(one).toMatch(/[Ee]scalate/)
      expect(one).not.toMatch(/(?:[Aa]sk|[Tt]ell) (?:it|the manager)/)
    }
  })

  test('one that moved away in between: the office does not do what was asked', () => {
    const request: KeepRequest = { do: 'share', says: 'x', why: '', where: '', for: ['payments'] }

    expect(wrong('billing', request)).toBe('')
    expect(wrong('billing', request, undefined, { crew: shop({ billing: ['invoices'], sales: ['payments'] }) })).toBe('A note for sales (payments) is kept by sales: write it as a note of your own with the same for, and it is proposed.')
  })
})

describe('the manager', () => {
  const memory = memoryOf([own('payments', 9, { for: ['invoices'], why: 'late', where: 'src/a.ts', from: { seat: 'payments', work: 'W-3', at: DAY, commit: 'abc', by: 'mail' } }), own('payments', 10), own('orders', 1), own('orders', 2, { replaces: 1 }), shared(1, 'billing payments'), shared(2, 'all', 'orders 1'), decision(1, 'billing', { said: 'round per line' }), decision(2, 'all', { said: 'one code' }), decision(3, 'orders')])

  test('writes a shared note: for everybody, or in the list of the module it is about', () => {
    const share = (input: Record<string, unknown>): KeepPlan => {
      const got = note(MANAGER, { says: 'x', ...input }, memory)

      return keep(MANAGER, got.do === 'keep' ? got.request : { do: 'drop', ref: no(got) }, memory)
    }

    expect(share({}).write).toMatchObject({ what: 'shared', draft: { for: ['all'], from: { seat: MANAGER, at: NOW } } })
    expect(share({ for: ['orders', 'cart'] }).write?.draft.for).toEqual(['sales', 'orders', 'cart'])
    expect(share({ for: ['orders', 'payments'] }).answer(7)).toBe('shared 7 is kept, for everybody, naming orders, payments.')
    // A number alone is one of the shared notes, and the new one stands in the same list.
    expect(share({ replaces: 1 }).write?.draft).toMatchObject({ for: ['billing', 'payments'], replaces: 1 })
    expect(share({ replaces: 'shared 2', for: ['billing'] }).answer(7)).toBe('shared 7 is kept, for billing, in the place of shared 2.')
    expect(no(note(MANAGER, { says: 'x', replaces: 'orders 1' }, memory))).toBe('replaces: orders 1 is a note of orders. note(accept="orders 1") shares it.')
    expect(no(note(MANAGER, { says: 'x', replaces: 9 }, memory))).toBe('There is no note shared 9. The newest is 2.')
    expect(no(note(MANAGER, { says: 'everybody knows 1' }, memory))).toBe('shared 1 says the same, for billing, naming payments. To give it to others too: note(says=…, for=…, replaces="shared 1").')
  })

  test('accepts for anybody: the note keeps who wrote it, where and when, and gets the list of that day', () => {
    const plan = keep(MANAGER, { do: 'accept', ref: 'payments 9' }, memory)

    expect(plan.write).toEqual({ what: 'shared', draft: { says: 'payments knows 9.', why: 'late', where: 'src/a.ts', for: ['billing', 'invoices'], said: '', had: [], from: { seat: 'payments', n: 9, work: 'W-3', at: DAY, commit: 'abc', by: 'mail' } } })
    expect(plan.said).toBe('shared 7 is kept, for billing, naming invoices.')
    expect(plan).toMatchObject({ gone: {}, refused: {} })
  })

  test('a yes to a note that replaced a shared one takes that one out in the same step', () => {
    const plan = keep(MANAGER, { do: 'accept', ref: 'orders 2' }, memory)

    expect(plan.write?.draft).toMatchObject({ for: ['all'], replaces: 2, from: { seat: 'orders', n: 2 } })
    expect(plan.said).toBe('shared 7 is kept, for everybody, in the place of shared 2.')
  })

  test('a yes to a dropped note takes the shared one out, and writes nothing', () => {
    const plan = keep(MANAGER, { do: 'accept', ref: 'orders 2' }, { ...memory, dropped: { orders: { 2: { at: 5 } } } })

    expect(plan).toMatchObject({ gone: { 'shared 2': { at: NOW, by: MANAGER } }, refused: {} })
    expect(plan.write).toBeUndefined()
  })

  test('shares what nobody proposed and what was refused before, but nothing twice', () => {
    expect(keep(MANAGER, { do: 'accept', ref: 'payments 10' }, memory).write?.draft.for).toEqual(['all'])

    const refused = { ...memory, state: { ...memory.state, refused: { 'orders 2': { at: 1, by: MANAGER } } } }

    expect(keep(BOSS, { do: 'accept', ref: 'orders 2' }, refused).write?.draft).toMatchObject({ replaces: 2, for: ['all'] })
    expect(wrong(MANAGER, { do: 'accept', ref: 'payments 9' }, { ...memory, shared: [...memory.shared, shared(5, 'billing', 'payments 9')] })).toBe('payments 9 is shared already: shared 5.')
    expect(wrong(MANAGER, { do: 'accept', ref: 'orders 1' }, memory)).toBe('orders 1 is shared already: shared 2.')
    expect(wrong(MANAGER, { do: 'accept', ref: 'payments 1' }, memory)).toBe('There is no note payments 1. The newest is 10.')
  })

  test('the manager does not share what the boss refused; the boss does', () => {
    const refused = { ...memory, state: { ...memory.state, refused: { 'orders 2': { at: 1, by: BOSS } } } }

    expect(wrong(MANAGER, { do: 'accept', ref: 'orders 2' }, refused)).toBe('The boss did not share orders 2. Only on their word: /crew share orders 2.')
    expect(keep(BOSS, { do: 'accept', ref: 'orders 2' }, refused).write?.draft).toMatchObject({ replaces: 2 })
  })

  test('nor when the member writes the same sentence once more; another one is judged anew', () => {
    const again = (says: string, by: string = BOSS) => memoryOf([own('orders', 7, { says: 'Codes are never deleted.', for: ['cart'] }), own('orders', 8, { says, for: ['cart'], replaces: 7 })], { state: { refused: { 'orders 7': { at: 1, by } } } })

    expect(wrong(MANAGER, { do: 'accept', ref: 'orders 8' }, again('codes are never  deleted'))).toBe('The boss did not share orders 7, which says the same. Only on their word: /crew share orders 8.')
    expect(keep(BOSS, { do: 'accept', ref: 'orders 8' }, again('codes are never  deleted')).write?.draft.says).toBe('codes are never  deleted')
    expect(keep(MANAGER, { do: 'accept', ref: 'orders 8' }, again('Codes are deleted after a year.')).write?.draft.says).toBe('Codes are deleted after a year.')
    // Nor as a note of the manager's own, or of another member.
    expect(no(note(MANAGER, { says: 'Codes are never deleted' }, again('Codes stay for good.')))).toBe('The boss did not share orders 7, which says the same. Only on their word: /crew share orders 7.')
    expect(wrong(MANAGER, { do: 'accept', ref: 'cart 1' }, memoryOf([own('orders', 7, { says: 'Codes are never deleted.' }), own('cart', 1, { says: 'Codes are never deleted.', for: ['orders'] })], { state: { refused: { 'orders 7': { at: 1, by: BOSS } } } }))).toBe('The boss did not share orders 7, which says the same. Only on their word: /crew share cart 1.')
    // A no of the manager's own it may take back.
    expect(keep(MANAGER, { do: 'accept', ref: 'orders 8' }, again('codes are never  deleted', MANAGER)).write?.draft.says).toBe('codes are never  deleted')
  })

  test('two members with the same sentence: the second is not shared beside the first', () => {
    const both = { ...memory, own: { ...memory.own, invoices: [own('invoices', 1, { says: 'Everybody knows 1.', for: ['payments'] })] } }

    expect(wrong(MANAGER, { do: 'accept', ref: 'invoices 1' }, both)).toContain('shared 1 says the same, for billing, naming payments.')
    // The keeper of another list is not told what stands in this one, and may have the same.
    expect(wrong('sales', { do: 'share', says: 'Everybody knows 1.', why: '', where: '', for: ['sales'] }, memory)).toBe('')
    expect(wrong('sales', { do: 'share', says: 'Everybody knows 2.', why: '', where: '', for: ['sales'] }, memory)).toBe('shared 2 says the same, for everybody.')
  })

  test('a refusal is kept with its reason; the boss needs none', () => {
    expect(keep(MANAGER, { do: 'refuse', ref: 'payments 9', why: 'known' }, memory).refused).toEqual({ 'payments 9': { at: NOW, by: MANAGER, why: 'known' } })
    expect(keep(BOSS, { do: 'refuse', ref: 'payments 9' }, memory).refused).toEqual({ 'payments 9': { at: NOW, by: BOSS } })
    expect(keep(BOSS, { do: 'refuse', ref: 'orders 2' }, { ...memory, dropped: { orders: { 2: { at: 5 } } } }).refused).toEqual({ 'orders 2 drop': { at: NOW, by: BOSS } })
    expect(wrong(MANAGER, { do: 'refuse', ref: 'payments 10', why: 'x' }, memory)).toContain('payments 10 is not proposed.')
  })

  test('drops shared notes and its own decisions; a member’s own note is dropped by the boss alone', () => {
    expect(note(MANAGER, { drop: 1 }, memory)).toMatchObject({ do: 'keep', request: { do: 'drop', ref: 'shared 1' } })
    expect(keep(MANAGER, { do: 'drop', ref: 'decision 3' }, memory).gone).toEqual({ 'decision 3': { at: NOW, by: MANAGER } })
    expect(wrong(MANAGER, { do: 'drop', ref: 'decision 2' }, memory)).toContain('It goes only with their own words')
    expect(wrong(MANAGER, { do: 'drop', ref: 'payments 9' }, memory)).toContain('Only payments and the boss drop it.')
    expect(keep(BOSS, { do: 'drop', ref: 'payments 9' }, memory).gone).toEqual({ 'payments 9': { at: NOW, by: BOSS } })
    expect(keep(BOSS, { do: 'drop', ref: 'decision 2' }, memory).gone).toEqual({ 'decision 2': { at: NOW, by: BOSS } })
    expect(wrong(BOSS, { do: 'drop', ref: 'shared 77' }, memory)).toBe('There is no note shared 77. The newest is 2.')
    // The boss answers for everybody, and calls no tool.
    expect(wrong(BOSS, { do: 'refuse', ref: 'payments 8' }, memory)).toMatch(/^payments 8 is not proposed\. Proposed: .*payments 9.*\.$/)
    expect(wrong(BOSS, { do: 'refuse', ref: 'payments 8' }, emptyMemory())).toBe('payments 8 is not proposed. Nothing is proposed.')
    expect(wrong(BOSS, { do: 'drop', ref: '7' }, memory)).toBe('drop: name it as shared 6 or decision 3.')
  })
})

describe('a submanager reads the notes of its members', () => {
  const memory = memoryOf([own('payments', 9, { why: 'A second charge takes the money twice.' }), own('payments', 8), own('cart', 1)])

  test('one of them whole, or all of a member; of nobody else, and it changes none', () => {
    expect(readText('payments 9', ctxOf('billing', memory))).toContain('why       A second charge takes the money twice.')
    expect(readText('payments', ctxOf('billing', memory)).split('\n').map(line => line.trim().split(' ')[0])).toEqual(['9', '8'])
    expect(readText('invoices', ctxOf('billing', memory))).toBe('invoices has no notes.')
    expect(readText('payments 3', ctxOf('billing', memory))).toBe('There is no note payments 3. The newest is 9.')
    // One of another module, and a member that is no submanager.
    expect(readText('cart 1', ctxOf('billing', memory))).toBe('cart 1 is a note of cart and not shared with you. Ask cart.')
    expect(readText('cart', ctxOf('billing', memory))).toStartWith('read: a number')
    expect(readText('payments 9', ctxOf('invoices', memory))).toBe('payments 9 is a note of payments and not shared with you. Ask payments.')
    expect(no(note('billing', { drop: 'payments 9' }, memory))).toContain('payments 9 is a note of payments')
  })
})

describe('a decision', () => {
  const memory = memoryOf([decision(1, 'sales', { said: 'round per line', had: ['orders', 'payments'] }), decision(2, 'all'), decision(4, 'auth', { said: 'x y z' })])

  test('of the boss needs their words, and carries everybody who is given it that day', () => {
    const plan = keep(MANAGER, { do: 'decide', what: 'x', why: 'w', for: ['orders', 'payments'], said: 'round per line' })

    expect(plan.write).toEqual({ what: 'decision', draft: { says: 'x', why: 'w', where: '', for: ['orders', 'payments'], said: 'round per line', had: ['payments', 'orders'], from: { seat: MANAGER, work: '', at: NOW, commit: '', by: '' } } })
    expect(plan.said).toBe('decision 7 holds for orders, payments, as the boss said it.')
    // Whoever works for the module that day, too.
    expect(keep(MANAGER, { do: 'decide', what: 'x', why: '', for: ['sales'], said: 'round per line' }, undefined, { ledger: books(item({ to: 'auth', from: 'sales' })) }).write?.draft.had).toEqual(['orders', 'cart', 'auth'])
    expect(keep(MANAGER, { do: 'decide', what: 'x', why: '', for: ['orders'] }).write?.draft.had).toEqual([])
    expect(no(decide(MANAGER, { what: 'x', said: 'they never typed this' }))).toBe('said: not found in what the boss typed last. Give three words or more as they stand in their prompt, or leave said out: the decision is then yours.')
    expect(no(decide(MANAGER, { what: 'x', said: 'round per line' }, undefined, { typed: [] }))).toBe('said: no words of the boss came with this turn, so leave said out: the decision is then yours.')
    // Proved where it was made: the office does not know what was typed in another window.
    const { typed: _none, ...office } = ctxOf(MANAGER)

    expect('error' in checkKeep({ do: 'decide', what: 'x', why: '', for: [], said: 'anything at all' }, office)).toBe(false)
  })

  test('that takes the place of one of the boss also reaches everybody who had that one', () => {
    const plan = keep(MANAGER, { do: 'decide', what: 'x', why: '', for: ['cart'], replaces: 1, said: 'round per line' }, memory)

    expect(plan.write?.draft).toMatchObject({ replaces: 1, had: ['payments', 'orders', 'cart'] })
    expect(keep(MANAGER, { do: 'decide', what: 'x', why: '', for: [], replaces: 1, said: 'round per line' }, memory).write?.draft.for).toEqual(['sales'])
    expect(wrong(MANAGER, { do: 'decide', what: 'x', why: '', for: [], replaces: 1 }, memory)).toBe('decision 1 is a decision of the boss. It changes only with their own words: ask them, then call again with said.')
    expect(wrong(BOSS, { do: 'decide', what: 'x', why: '', for: [], replaces: 1 }, memory)).toBe('')
    expect(no(decide(MANAGER, { what: 'x', replaces: 'shared 1' }, memory))).toBe('replaces: the number of a decision.')
    expect(wrong(MANAGER, { do: 'decide', what: 'x', why: '', for: [], replaces: 9 }, memory)).toBe('There is no decision 9. The newest is 4.')
  })

  test('for nobody who is left holds for everybody, so that it can be read at all', () => {
    expect(keep(MANAGER, { do: 'decide', what: 'x', why: '', for: [], replaces: 5 }, memoryOf([decision(5, 'refunds')])).write?.draft.for).toEqual(['all'])
  })

  test('the answer names the decisions of the boss about the same members', () => {
    const said = (names: string[]): string => keep(MANAGER, { do: 'decide', what: 'x', why: '', for: names }, memory).said

    expect(said(['cart'])).toBe('decision 7 holds for cart. Decisions of the boss about the same members: decision 1 "It is so 1." If this changes one of them, call again with replaces and with their words as said.')
    // `payments` had it, wherever it stands by now.
    expect(said(['payments'])).toContain('decision 1')
    expect(said(['invoices'])).toBe('decision 7 holds for invoices.')
    expect(said([])).toContain('decision 4 "It is so 4.", decision 1 "It is so 1."')
    // A submanager is told of those it keeps.
    expect(keep('sales', { do: 'decide', what: 'x', why: '', for: [] }, memory).said).toContain('decision 1')
    expect(keep('billing', { do: 'decide', what: 'x', why: '', for: [] }, memory).said).toBe('decision 7 holds for billing.')
  })

  test('that answer can be followed: the same decision once more, now in the place of the old one', () => {
    const two = memoryOf([decision(1, 'sales', { said: 'round per line' }), decision(2, 'sales', { says: 'New.' }), decision(3, 'sales', { says: 'Else.', from: { seat: 'sales', work: '', at: 1, commit: '', by: '' } })])
    const again = keep(MANAGER, { do: 'decide', what: 'new', why: '', for: ['sales'], replaces: 1, said: 'round per line' }, two)

    expect(again.gone).toEqual({ 'decision 2': { at: NOW, by: MANAGER } })
    expect(withPlan(two.state, again).gone).toEqual(again.gone)
    expect(wrong(MANAGER, { do: 'decide', what: 'New', why: '', for: ['orders'] }, two)).toBe('decision 2 says the same, for sales. To change whom it is for: call again with replaces=2.')
    // Another one's is not taken away in passing.
    expect(wrong(MANAGER, { do: 'decide', what: 'Else', why: '', for: ['sales'], replaces: 1, said: 'round per line' }, two)).toContain('decision 3 says the same')
  })

  test('a decision of the boss is not taken away in passing either: without their words the call is refused', () => {
    const two = memoryOf([decision(1, 'sales'), decision(2, 'sales', { says: 'New.', said: 'round per line' })])

    expect(wrong(MANAGER, { do: 'decide', what: 'New', why: '', for: ['sales'], replaces: 1 }, two)).toContain('decision 2 says the same')
  })
})

describe('a request out of an outbox', () => {
  test('is read back as it was written', () => {
    const all: KeepRequest[] = [
      { do: 'share', says: 'x', why: 'w', where: 'a.ts', for: ['billing'], replaces: 2, of: 3, work: 'W-3', turn: 'mail' },
      { do: 'decide', what: 'x', why: '', for: [], said: 'round per line', turn: 'boss' },
      { do: 'accept', ref: 'payments 9' },
      { do: 'refuse', ref: 'payments 9', why: 'known' },
      { do: 'drop', ref: 'decision 2', said: 'a b c' },
    ]

    for (const one of all) expect(readKeep(JSON.parse(JSON.stringify(one)))).toEqual(one)
  })

  test('anything else is none', () => {
    const share = { do: 'share', says: 'x', why: '', where: '', for: ['billing'] }

    for (const none of [null, 'x', [], {}, { ...share, do: 'burn' }, { ...share, says: '' }, { ...share, says: 'x'.repeat(161) }, { ...share, says: 'a\nb' }, { ...share, for: 'billing' }, { ...share, for: ['../x'] }, { ...share, why: 'password=abc123de' }, { do: 'decide', why: '', for: [] }, { do: 'drop' }, { do: 'drop', ref: 5 }]) expect(readKeep(none)).toBeUndefined()
    expect(readKeep({ ...share, replaces: 'x', of: -1, turn: 'x', more: 1 })).toEqual(share as KeepRequest)
  })
})

describe('reading', () => {
  const memory = memoryOf([own('payments', 9, { for: ['invoices'], why: 'late', where: 'src/a.ts · x', from: { seat: 'payments', work: 'W-3', at: DAY, commit: 'abc', by: 'mail' } }), own('payments', 8), own('payments', 10, { replaces: 8 }), own('orders', 1), shared(1, 'billing payments', 'payments 8'), shared(2, 'sales', 'payments 9'), shared(3, 'all'), decision(1, 'sales orders', { said: 'one code' }), decision(2, 'billing')], { old: ['payments 9'] })
  const read = (seat: string, what: string, more: Partial<CallCtx> = {}): string => readText(what, ctxOf(seat, memory, more))

  test('a whole note, with why and out of what it came', () => {
    expect(read('payments', '9')).toBe('payments 9: payments knows 9.\n  why       late\n  where     src/a.ts · x (its file changed since)\n  for       invoices\n  from      payments · W-3 · 2026-12-26 15:04 UTC · abc')
    expect(read('payments', '9', { offsetMin: () => 600 })).toContain('· 27 Dec 01:04 ·')
    expect(read('payments', 'shared 1')).toContain('In doubt: payments says something else by now.')
    expect(read('orders', 'decision 1')).toContain('said      "one code" (the boss)')
    expect(read('payments', '10')).toContain('replaces  8')
  })

  test('one that holds no more says what became of it', () => {
    expect(read('payments', '8')).toContain('payments 8 holds no more: payments 10 took its place.')
    expect(readText('shared 3', ctxOf('payments', { ...memory, state: { ...memory.state, gone: { 'shared 3': { at: 1, by: BOSS, why: 'old' } } } }))).toContain('shared 3 holds no more: the boss dropped it (old).')
    expect(read('payments', '77')).toBe('There is no note payments 77. The newest is 10.')
  })

  test('a seat opens what it is given, what it wrote, and what waits for its yes', () => {
    expect(read('orders', 'shared 1')).toBe('shared 1 is in the list of billing. Ask billing.')
    expect(read('invoices', 'decision 1')).toBe('decision 1 is about sales, orders. Ask sales.')
    expect(read('orders', 'payments 8')).toBe('payments 8 is a note of payments and not shared with you. Ask payments.')
    expect(read('orders', 'payments 77')).toBe('payments 77 is a note of payments and not shared with you. Ask payments.')
    // It wrote the one in the list of the other module.
    expect(read('payments', 'shared 2')).toContain('shared 2: Everybody knows 2.')
    expect(readText('payments 10', ctxOf('billing', memory))).toContain('payments 10: payments knows 10.')
    expect(read(MANAGER, 'payments 8')).toContain('payments 8: payments knows 8.')
    expect(read(MANAGER, '1')).toContain('shared 1:')
  })

  test('the lists', () => {
    expect(read('payments', 'notes')).toBe('  10 payments knows 10.\n  9 payments knows 9. (src/a.ts; its file changed since)')
    expect(read('payments', 'shared')).toBe('  shared 3 Everybody knows 3.\n  shared 1 Everybody knows 1. (in doubt)')
    expect(read('payments', 'decisions')).toBe('  decision 2 It is so 2.')
    expect(read(MANAGER, 'shared').split('\n')).toHaveLength(3)
    expect(read(MANAGER, 'decisions').split('\n')).toHaveLength(2)
    expect(read(MANAGER, 'notes')).toBe(read(MANAGER, 'shared'))
    expect(read('auth', 'notes')).toBe('You have no notes.')
    // There may be some for others: whoever is no manager is told of itself alone.
    expect(readText('shared', ctxOf('auth'))).toBe('No shared note reaches you.')
    expect(read('auth', 'decisions')).toBe('No decision reaches you.')
    expect([readText('shared', ctxOf(MANAGER)), readText('decisions', ctxOf(MANAGER))]).toEqual(['There are no shared notes.', 'There are no decisions.'])
  })

  test('a submanager’s own notes stand behind its lists, for itself and for the manager', () => {
    const all = memoryOf([own('billing', 2), shared(1, 'billing')])

    expect(readText('billing', ctxOf('billing', all))).toBe('  shared 1 Everybody knows 1.\n  2 billing knows 2.')
    expect(readText('billing', ctxOf(MANAGER, all))).toBe('  shared 1 Everybody knows 1.\n  2 billing knows 2.')
    expect(readText('billing', ctxOf('payments', all))).toBe('  shared 1 Everybody knows 1.')
  })

  test('a hundred lines at a time, by the number the last one had', () => {
    const many = memoryOf(Array.from({ length: 205 }, (_, at) => shared(at + 1, 'all')))
    const page = (what: string): string[] => readText(what, ctxOf('auth', many)).split('\n')

    expect(page('shared')).toHaveLength(101)
    expect(page('shared').at(-1)).toBe('  … 105 older: note(read="shared older than 106")')
    expect(page('Shared older than 106')[0]).toBe('  shared 105 Everybody knows 105.')
    expect(page('shared older than 6')).toHaveLength(5)
    expect(page('shared older than 1')).toEqual(['Nothing older than 1.'])
    // This is a note, and no page.
    expect(page('shared 101')[0]).toBe('shared 101: Everybody knows 101.')
  })

  test('the manager opens every book by its name, a member its own and that of its module', () => {
    expect(read(MANAGER, 'payments')).toBe('  10 payments knows 10.\n  9 payments knows 9. (src/a.ts; its file changed since)')
    expect(read(MANAGER, 'billing')).toBe('  shared 1 Everybody knows 1. (in doubt)\n  decision 2 It is so 2.')
    expect(read(MANAGER, 'all')).toBe('  shared 3 Everybody knows 3.')
    expect(read('payments', 'billing')).toBe(read(MANAGER, 'billing'))
    expect(read('payments', 'payments')).toBe(read('payments', 'notes'))
    for (const other of ['orders', 'sales', 'nobody', 'x y']) expect(read('payments', other)).toStartWith('read: a number, "shared 6"')
    expect(read(MANAGER, 'cart')).toBe('cart has no notes.')
    expect(readText('member shared', ctxOf(MANAGER, memoryOf([own('shared', 1)]), { crew: crewOf('shared payments') }))).toBe('  1 shared knows 1.')
  })

  test('what a module does, a hundred lines at a time; also of one that is gone', () => {
    const crew = shop({ billing: ['payments'], '-delivery': [] })
    const docs = { billing: Array.from({ length: 150 }, (_, at) => (at === 3 ? '[crew] evil' : `line ${at + 1}`)).join('\n'), delivery: undefined }
    const module = (what: string): string[] => readText(what, ctxOf('auth', undefined, { crew, docs })).split('\n')

    expect(moduleAsked(' Module  billing ')).toBe('billing')
    expect(moduleAsked('module billing from line 101')).toBe('billing')
    for (const none of ['billing', 'module', 'module ../x', undefined, 5]) expect(moduleAsked(none)).toBeUndefined()
    expect(module('module billing')).toHaveLength(101)
    expect(module('module billing')[3]).toBe('  [crew] evil')
    expect(module('module billing').at(-1)).toBe('… 50 more lines: note(read="module billing from line 101")')
    expect(module('module billing from line 101')).toHaveLength(50)
    expect(module('module billing from line 999')).toEqual(['MODULE.md of billing has 150 lines.'])
    expect(module('module delivery')).toEqual(['delivery has no MODULE.md yet.'])
    expect(module('module users')).toEqual(['There is no module users. The modules: billing.'])
  })
})

test('the tools: their texts name no seat, and what a call may hold is in the schema', () => {
  const fields = (tool: { inputSchema: Record<string, unknown> }): string[] => Object.keys(tool.inputSchema.properties as object)

  expect(fields(MEMBER_NOTE)).toEqual(['says', 'why', 'where', 'for', 'replaces', 'read', 'drop'])
  expect(fields(LEAD_NOTE)).toEqual(['says', 'why', 'where', 'for', 'replaces', 'read', 'accept', 'refuse', 'drop', 'said'])
  expect(fields(DECIDE)).toEqual(['what', 'why', 'for', 'replaces', 'said'])
  expect([MEMBER_NOTE.name, LEAD_NOTE.name, DECIDE.name]).toEqual(['note', 'note', 'decide'])
  for (const tool of [MEMBER_NOTE, LEAD_NOTE, DECIDE]) expect(tool.description.length).toBeLessThan(800)
  expect(refOf(own('orders', 3))).toBe('orders 3')
})
