import { describe, expect, test } from 'claude-code/testing'

import { ASK_TOOL, askFailure, clearAsk, compactAsk, dismissed, ownAsk } from '../src/core/asks'

// The two questions the pane asks before it compacts or clears a seat (design E10 and E12). The wiring's side
// (the press, the answer, the guard that lets the question pass) is in tests/register-pane.test.tsx.

describe('the two questions (design E10, E12)', () => {
  test('compact: the design’s words, `Compact` and `Cancel`', () => {
    expect(compactAsk('orders')).toEqual({ question: 'Compact orders? Its chat history is replaced by a summary.', yes: 'Compact', no: 'Cancel' })
    expect(compactAsk('manager').question).toBe('Compact manager? Its chat history is replaced by a summary.')
  })

  test('clear: the design’s words, `Clear` and `Cancel`', () => {
    expect(clearAsk('orders')).toEqual({ question: 'Clear orders? It forgets its chat history. Its notes, its card and its open orders stay.', yes: 'Clear', no: 'Cancel' })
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

  test('anything else is a failure, said with its reason alone, on one line', () => {
    expect(dismissed(DENIED)).toBe(false)
    expect(dismissed(new Error('no implementation for tool.call'))).toBe(false)
    expect(askFailure(DENIED)).toBe('This turn was started by team mail.')
    expect(askFailure(new Error('no implementation\nfor tool.call'))).toBe('no implementation for tool.call')
    expect(askFailure('boom')).toBe('boom')
    expect(askFailure(new Error(`crew: $.ui.ask: no answer (${'x'.repeat(300)})`)).length).toBeLessThanOrEqual(120)
  })
})
