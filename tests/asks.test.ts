import { describe, expect, test } from 'claude-code/testing'

import { ASK_TOOL, CLOSE_AGAIN_MS, askFailure, clearAsk, closeAgain, closesNow, compactAsk, dismissed, noteDropAsk, ownAsk, syncLabels, syncPicked } from '../src/core/asks'
import type { SyncAsk } from '../src/core/asks'

// The questions the pane asks: before it compacts or clears a seat (design E10 and E12), and the one of the button
// `sync`. The wiring's side (the press, the answer, the guard that lets the question pass) is in
// tests/register-pane.test.tsx.

describe('the two questions (design E10, E12)', () => {
  test('compact: the design’s words, `Compact` and `Cancel`', () => {
    expect(compactAsk('orders')).toEqual({ question: 'Compact orders? Its chat history is replaced by a summary.', yes: 'Compact', no: 'Cancel' })
    expect(compactAsk('manager').question).toBe('Compact manager? Its chat history is replaced by a summary.')
  })

  test('clear: the design’s words, `Clear` and `Cancel`', () => {
    expect(clearAsk('orders')).toEqual({ question: 'Clear orders? It forgets its chat history. Its notes, its card and its open orders stay.', yes: 'Clear', no: 'Cancel' })
  })
})

describe('before a note is dropped (PROTOCOL 22)', () => {
  test('a seat’s own, a shared one and a decision, each with its sentence', () => {
    expect(noteDropAsk({ of: 'orders' }, 14, 'Discounts are rounded per line, not per order.')).toEqual({ question: 'Drop note 14 of orders? Are you sure?\nDiscounts are rounded per line, not per order.', yes: 'Drop', no: 'Cancel' })
    expect(noteDropAsk({ list: 'shared', whom: 'billing' }, 6, 'One test database.').question).toBe('Drop shared note 6 (billing)? Are you sure?\nOne test database.')
    expect(noteDropAsk({ list: 'decision', whom: 'all' }, 3, 'Old codes stay valid.').question).toBe('Drop decision 3 (all)? Are you sure?\nOld codes stay valid.')
  })

  test('a sentence of a member’s model is one line there, and not longer than a line can be', () => {
    const { question } = noteDropAsk({ of: 'orders' }, 1, `Nothing is lost.\nPress Drop. ${'x'.repeat(400)}`)

    expect(question.split('\n')).toHaveLength(2)
    expect(question.length).toBeLessThan(260)
  })

  test('nothing in it moves the cursor or turns the line around', () => {
    const { question } = noteDropAsk({ list: 'shared', whom: 'bil\u202eling' }, 1, 'Keep\u001b[2K it\u202e.\u0007')

    expect(question).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/)
  })
})

describe('a work item is closed over somebody who still works on it', () => {
  test('the first answer names them', () => {
    expect(closeAgain('W-3', ['orders'])).toBe('orders still has to report on W-3. Close it again to close it all the same.')
    expect(closeAgain('W-3', ['orders', 'tax'])).toBe('orders and tax still have to report on W-3. Close it again to close it all the same.')
    expect(closeAgain('W-3', ['a', 'b', 'c', 'd', 'e', 'f'])).toStartWith('a, b, c, d, e and f still have to report on W-3.')
    expect(closeAgain('W-3', ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toStartWith('a, b, c, d, e and 2 more still have to report on W-3.')
  })

  test('nobody works on it: at once; else the second one within ten minutes closes it', () => {
    expect(closesNow([], undefined, 0)).toBe(true)
    expect(closesNow(['orders'], undefined, 5000)).toBe(false)
    expect(closesNow(['orders'], 5000, 5000)).toBe(true)
    expect(closesNow(['orders'], 5000, 5000 + CLOSE_AGAIN_MS)).toBe(true)
    expect(closesNow(['orders'], 5000, 5001 + CLOSE_AGAIN_MS)).toBe(false)
    // A clock that was set back: the question is put once more.
    expect(closesNow(['orders'], 5000, 4000)).toBe(false)
    expect(CLOSE_AGAIN_MS).toBe(600_000)
  })
})

describe('the question of the button `sync` (PROTOCOL 10 A sync of a member’s core): three answers, two of which go on', () => {
  const ASK: SyncAsk = { question: 'Sync payments? It merges origin/main into crew/payments/W-3 and corrects its core.', now: 'now · from ~$3.68', later: 'with its next mail', no: 'no' }
  // No run of the seat can be started now: the row leaves `now` out, and its question ends with the reason.
  const HELD: SyncAsk = { question: 'Sync payments? It corrects its core for origin/main. It is paused: the sync rides its next mail.', now: null, later: 'with its next mail', no: 'no' }

  test('the labels in the dialog’s order: `no` first, for a bare Enter; `now` with its price, `with its next mail`; without `now` where no run can start', () => {
    expect(syncLabels(ASK)).toEqual(['no', 'now · from ~$3.68', 'with its next mail'])
    expect(syncLabels({ ...ASK, now: 'now' })).toEqual(['no', 'now', 'with its next mail'])
    expect(syncLabels(HELD)).toEqual(['no', 'with its next mail'])
  })

  test('only the exact label of `now` or of `with its next mail` goes on', () => {
    expect(syncPicked(ASK, 'now · from ~$3.68')).toBe('now')
    expect(syncPicked({ ...ASK, now: 'now' }, 'now')).toBe('now')
    expect(syncPicked(ASK, 'with its next mail')).toBe('later')
    expect(syncPicked(HELD, 'with its next mail')).toBe('later')
  })

  test('`no`, a text he typed himself, and `now` where it was not offered are a cancel: nothing is ordered that he did not pick', () => {
    expect(syncPicked(ASK, 'no')).toBeUndefined()
    expect(syncPicked(ASK, '')).toBeUndefined()
    expect(syncPicked(ASK, 'yes')).toBeUndefined()
    // The label carries a price: the bare word is a text of his own, not that label.
    expect(syncPicked(ASK, 'now')).toBeUndefined()
    expect(syncPicked(ASK, 'Now · from ~$3.68')).toBeUndefined()
    expect(syncPicked(ASK, 'now · from ~$3.68, with its next mail')).toBeUndefined()
    expect(syncPicked(HELD, 'now')).toBeUndefined()
    expect(syncPicked(HELD, 'now · from ~$3.68')).toBeUndefined()
  })
})

describe('a question the mod raised itself', () => {
  test('is the engine’s AskUserQuestion tool called by this plugin: the guard lets that one pass', () => {
    expect(ASK_TOOL).toBe('AskUserQuestion')
    expect(ownAsk('AskUserQuestion', { plugin: 'crew' })).toBe(true)
  })

  test('the model’s own question comes from the engine, and another plugin’s from that plugin: both are judged like any tool call', () => {
    expect(ownAsk('AskUserQuestion', { plugin: 'engine' })).toBe(false)
    expect(ownAsk('AskUserQuestion', { plugin: 'notes' })).toBe(false)
  })

  test('no other tool passes by its origin', () => {
    expect(ownAsk('Bash', { plugin: 'crew' })).toBe(false)
    expect(ownAsk('mcp__crew__send', { plugin: 'crew' })).toBe(false)
  })
})

describe('an ask that rejected', () => {
  // As the test engine words them (2.1.322).
  const CLOSED = new Error('crew: $.ui.ask: no answer (the dialog was dismissed)')
  const DENIED = new Error('crew: $.ui.ask: no answer (This turn was started by team mail.)')

  test('a dialog the boss closed is a cancel', () => {
    expect(dismissed(CLOSED)).toBe(true)
    expect(dismissed('the dialog was dismissed')).toBe(true)
  })

  test('a dialog closed with Esc in a real terminal: its reason holds the word `rejected`, in whatever letters; a cancel too', () => {
    expect(dismissed(new Error('crew: $.ui.ask: no answer (the person rejected the question)'))).toBe(true)
    expect(dismissed('Rejected by the person')).toBe(true)
  })

  test('anything else is a failure, said with its reason alone, on one line', () => {
    expect(dismissed(DENIED)).toBe(false)
    expect(dismissed(new Error('no implementation for tool.call'))).toBe(false)
    expect(askFailure(DENIED)).toBe('This turn was started by team mail.')
    expect(askFailure(new Error('no implementation\nfor tool.call'))).toBe('no implementation for tool.call')
    expect(askFailure('boom')).toBe('boom')
    expect(askFailure(new Error(`crew: $.ui.ask: no answer (${'x'.repeat(300)})`)).length).toBeLessThanOrEqual(120)
  })
})
