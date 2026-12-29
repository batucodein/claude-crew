// The commands about modules and notes (PROTOCOL 21, 22) as text: which words each takes, which ask the boss first through the
// manager's tool, and why one cannot be done. Pure. The commands that were there before are in tests/commands.test.ts.

import { describe, expect, test } from 'claude-code/testing'

import {
  DROP_USAGE,
  FIRE_USAGE,
  FORMS,
  HAND_USAGE,
  HELP,
  HIRE_USAGE,
  MOVE_USAGE,
  NOTES_USAGE,
  REFUSE_USAGE,
  SHARE_USAGE,
  SUBMANAGER_USAGE,
  asksFirst,
  deskHead,
  extraWord,
  fireRefusal,
  handRefusal,
  moveRefusal,
  readCommand,
  readFire,
  readHand,
  readHire,
  readMove,
  readNote,
  readNotes,
  readSubmanager,
  silentRun,
  submanagerRefusal,
  underRefusal,
} from '../src/core/commands'
import { newCrew, removeMember } from '../src/core/config'
import { words } from '../src/core/text'
import { books, done, modular, order } from '../tests/helpers/modules'

const CREW = modular()
const FLAT = newCrew('shop', 's-manager', 1000)
/** What the tool makes of one line: its group and the line as it is shown, or why it is refused. */
const read = (command: string): string => {
  const got = readCommand(command)

  return got.kind === 'command' ? `${got.group}: ${got.shown}` : got.kind === 'refused' ? got.text : 'forms'
}

describe('through the manager’s tool', () => {
  test('which run at once, which ask, and which ask whatever the boss set', () => {
    const rows: [string, string][] = [
      ['notes', 'now: notes'],
      ['notes orders', 'now: notes orders'],
      ['notes shared', 'now: notes shared'],
      ['notes decisions', 'now: notes decisions'],
      ['notes member shared', 'now: notes member shared'],
      ['sheet', 'now: sheet'],
      ['submanager billing', 'ask: submanager billing'],
      ['submanager  billing  payments,invoices', 'ask: submanager billing payments,invoices'],
      ['move orders billing', 'ask: move orders billing'],
      ['move orders,payments manager', 'ask: move orders,payments manager'],
      ['hand orders W-3', 'ask: hand orders W-3'],
      ['hire /code/tax --under billing', 'ask: hire /code/tax --under billing'],
      ['hire /code/tax tax --under billing', 'ask: hire /code/tax tax --under billing'],
      ['hire --under billing "/my code/tax"', 'ask: hire --under billing "/my code/tax"'],
      ['share payments 9', 'ask: share payments 9'],
      ['refuse payments 9', 'ask: refuse payments 9'],
      ['share member shared 9', 'ask: share member shared 9'],
      ['drop payments 9', 'always: drop payments 9'],
      ['drop shared 6', 'always: drop shared 6'],
      ['drop decision 3', 'always: drop decision 3'],
      ['drop member decision 3', 'always: drop member decision 3'],
      ['fire billing', 'always: fire billing'],
      ['fire billing sales', 'always: fire billing sales'],
    ]

    expect(rows.map(([command]) => [command, read(command)])).toEqual(rows)
    expect([asksFirst('always', false), asksFirst('ask', false)]).toEqual([true, false])
  })

  test('a word more than one reads is refused', () => {
    const rows: [string, string][] = [
      ['notes orders 3', '3'],
      ['notes member shared 3', '3'],
      ['sheet now', 'now'],
      ['submanager billing payments invoices', 'invoices'],
      ['move orders billing now', 'now'],
      ['hand orders W-3 billing', 'billing'],
      ['hire /code/tax tax x --under billing', 'x'],
      ['hire /code/tax tax --under billing x', 'x'],
      ['share payments 9 10', '10'],
      ['drop member shared 3 4', '4'],
      ['fire billing sales now', 'now'],
    ]

    expect(rows.map(([command]) => [command, read(command)])).toEqual(rows.map(([command, word]) => [command, extraWord(command.split(' ')[0] ?? '', word)]))
  })

  test('words that can do nothing are answered with the usage line, and the boss is asked nothing', () => {
    const rows: [string, string][] = [
      ['submanager', SUBMANAGER_USAGE],
      ['submanager billing ,', SUBMANAGER_USAGE],
      ['move', MOVE_USAGE],
      ['move orders', MOVE_USAGE],
      ['move , billing', MOVE_USAGE],
      ['hand orders', HAND_USAGE],
      ['hire /code/tax --under', HIRE_USAGE],
      ['hire /code/tax --under --custom', HIRE_USAGE],
      ['hire /code/tax --under billing --under sales', HIRE_USAGE],
      ['notes ""', NOTES_USAGE],
      ['share payments', SHARE_USAGE],
      ['share payments nine', SHARE_USAGE],
      ['share payments 0', SHARE_USAGE],
      ['refuse payments -9', REFUSE_USAGE],
      ['refuse payments 9.5', REFUSE_USAGE],
      ['drop shared', DROP_USAGE],
      ['drop 6', DROP_USAGE],
      ['drop member shared x', DROP_USAGE],
    ]

    expect(rows.map(([command]) => [command, read(command)])).toEqual(rows.map(([command, usage]) => [command, `NOT RUN: ${usage}`]))
  })

  test('a custom member’s job is its own text, whatever words stand in it; right behind the name `--under <submanager>` is no part of it', () => {
    expect(read('hire --custom docs Keep what is --under billing current')).toBe('ask: hire --custom docs Keep what is --under billing current')
    expect(read('hire --custom docs --under billing Keep  the docs')).toBe('ask: hire --custom docs --under billing Keep  the docs')
    expect([['--custom', 'docs', 'Keep', '--under', 'billing'], ['--custom', 'docs', '--under', 'billing', 'Keep'], ['--custom', 'docs', '--under'], ['--custom']].map(deskHead)).toEqual([['--custom', 'docs'], ['--custom', 'docs', '--under', 'billing'], ['--custom', 'docs', '--under'], ['--custom']])
  })

  test('the lists change nothing, so they leave no line of their own; the rest does', () => {
    expect(['notes', 'sheet'].map(silentRun)).toEqual([true, true])
    expect(['submanager', 'move', 'hand', 'share', 'refuse', 'drop', 'fire'].some(silentRun)).toBe(false)
  })

  test('the typed help and the tool’s list of forms name the same commands', () => {
    const typed = new Set(HELP.split(' · ').map(form => form.split(' ')[0]))
    const forms = new Set(FORMS.split('\n').slice(0, -1).map(form => form.split(' ')[0]))

    for (const form of forms) expect([form, typed.has(form)]).toEqual([form, true])
    expect([...typed].filter(form => !forms.has(form)).sort()).toEqual(['delete', 'hook', 'hooks', 'init', 'open', 'unhook'])
  })
})

describe('the words of each command', () => {
  test('`submanager`, `move`, `hand`: names joined with commas, each once', () => {
    expect(readSubmanager(['billing'])).toEqual({ name: 'billing', members: [] })
    expect(readSubmanager(['billing', 'payments,invoices,,payments'])).toEqual({ name: 'billing', members: ['payments', 'invoices'] })
    expect(readMove(['orders,payments', 'manager'])).toEqual({ members: ['orders', 'payments'], to: 'manager' })
    expect(readMove(['orders,', 'payments', 'billing'])).toEqual({ error: MOVE_USAGE })
    expect(readHand(['orders', 'W-3'])).toEqual({ member: 'orders', work: 'W-3' })
    expect(readHand(['orders', ''])).toEqual({ error: HAND_USAGE })
  })

  test('`hire`: `--under` anywhere, and the words without it', () => {
    expect(readHire(['/code/tax', 'tax'])).toEqual({ words: ['/code/tax', 'tax'] })
    expect(readHire(['/code/tax', '--under', 'billing', 'tax'])).toEqual({ words: ['/code/tax', 'tax'], under: 'billing' })
    expect(readHire([])).toEqual({ words: [] })
    expect(readHire(['/code/tax', '--under', ''])).toEqual({ error: HIRE_USAGE })
  })

  test('`fire`: one name, and who takes over', () => {
    expect(readFire(['billing'])).toEqual({ name: 'billing' })
    expect(readFire(['billing', 'sales'])).toEqual({ name: 'billing', to: 'sales' })
    for (const wrong of [[], [''], ['billing', ''], ['billing', 'sales', 'now']]) expect([wrong, readFire(wrong)]).toEqual([wrong, { error: FIRE_USAGE }])
  })

  test('`notes`, `share`, `refuse`, `drop`: a list, or a seat; a seat that is called like a list is `member shared`', () => {
    expect(readNotes([])).toEqual({})
    expect(readNotes(['orders'])).toEqual({ book: { seat: 'orders' } })
    expect(readNotes(['shared'])).toEqual({ book: { list: 'shared' } })
    expect(['decision', 'decisions'].map(word => readNotes([word]))).toEqual([{ book: { list: 'decision' } }, { book: { list: 'decision' } }])
    expect(readNotes(['member', 'shared'])).toEqual({ book: { seat: 'shared' } })
    // A seat called `member` is named by that word alone.
    expect(readNotes(['member'])).toEqual({ book: { seat: 'member' } })
    expect(readNotes(['orders', '3'])).toEqual({ error: NOTES_USAGE })

    expect(readNote('drop', ['shared', '6'])).toEqual({ book: { list: 'shared' }, n: 6 })
    expect(readNote('drop', ['decisions', '3'])).toEqual({ book: { list: 'decision' }, n: 3 })
    expect(readNote('drop', ['member', 'shared', '6'])).toEqual({ book: { seat: 'shared' }, n: 6 })
    expect(readNote('drop', ['member', '6'])).toEqual({ book: { seat: 'member' }, n: 6 })
    // What a seat proposes is always a seat's: nobody shares a shared note.
    expect(readNote('share', ['shared', '6'])).toEqual({ book: { seat: 'shared' }, n: 6 })
    expect(readNote('refuse', ['payments', '9'])).toEqual({ book: { seat: 'payments' }, n: 9 })
    expect(readNote('drop', ['payments', '1234567890'])).toEqual({ error: DROP_USAGE })
  })
})

describe('why it cannot be done', () => {
  test('a submanager is made: its name, and who is put under it', () => {
    expect(submanagerRefusal(CREW, 'stock', ['catalog', 'orders'])).toBeUndefined()
    expect(submanagerRefusal(CREW, 'billing', [])).toBe('"billing" is already on the crew.')
    expect(submanagerRefusal(CREW, 'notes', [])).toBe('"notes" is reserved.')
    expect(submanagerRefusal(CREW, 'stock', ['catalog', 'tax', 'vat'])).toBe('no member tax, vat')
    expect(submanagerRefusal(CREW, 'stock', ['sales'])).toBe('sales is a submanager: it stands under the manager')
    expect(submanagerRefusal(CREW, 'stock', ['crew-dev'])).toBe('crew-dev comes with Crew: it stands under the manager')
    expect(submanagerRefusal(CREW, 'stock', ['manager'])).toBe('no member manager')
  })

  test('a move: who, whereto, and one that changes nothing', () => {
    expect(moveRefusal(CREW, ['orders'], 'billing')).toBeUndefined()
    expect(moveRefusal(CREW, ['orders'], 'manager')).toBeUndefined()
    expect(moveRefusal(CREW, ['orders', 'payments'], 'billing')).toBeUndefined()
    expect(moveRefusal(CREW, ['orders'], 'sales')).toBe('orders stands under sales already')
    expect(moveRefusal(CREW, ['payments', 'invoices'], 'billing')).toBe('payments, invoices stand under billing already')
    expect(moveRefusal(CREW, ['catalog'], 'manager')).toBe('catalog stands under the manager already')
    expect(moveRefusal(CREW, ['tax'], 'billing')).toBe('no member tax')
    expect(moveRefusal(CREW, ['orders'], 'catalog')).toBe('catalog is no submanager · submanagers: billing, sales')
    expect(moveRefusal(CREW, ['orders'], 'stock')).toBe('no submanager stock · submanagers: billing, sales')
    expect(moveRefusal(CREW, ['billing'], 'sales')).toBe('billing is a submanager: it stands under the manager')
    expect(moveRefusal(CREW, ['crew-dev'], 'billing')).toBe('crew-dev comes with Crew: it stands under the manager')
  })

  test('a hire into a module, in a crew that has none too', () => {
    expect([underRefusal(CREW, 'billing'), underRefusal(CREW, 'manager')]).toEqual([undefined, undefined])
    expect(underRefusal(FLAT, 'billing')).toBe('no submanager billing · one is made with /crew submanager <name>')
    // A module that is gone leads nobody.
    expect(underRefusal(done(removeMember(CREW, 'billing')), 'billing')).toBe('no submanager billing · submanagers: sales')
  })

  test('handing over: an open order there is, of somebody else than whom the member stands under', () => {
    const open = books(order('sales', 'orders', 'W-3'), order('billing', 'orders', 'W-4'), order('office', 'orders', 'onboard'), order('manager', 'catalog', 'W-3'))

    expect(handRefusal(CREW, open, 'orders', 'W-4')).toBeUndefined()
    expect(handRefusal(CREW, open, 'orders', 'W-3')).toBe('orders works on W-3 for sales already')
    expect(handRefusal(CREW, open, 'catalog', 'W-3')).toBe('catalog works on W-3 for the manager already')
    expect(handRefusal(CREW, open, 'payments', 'W-3')).toBe('payments has no open order in W-3')
    expect(handRefusal(CREW, open, 'tax', 'W-3')).toBe('no member tax')
    // The office gave it, to nobody's module.
    expect(handRefusal(CREW, open, 'orders', 'onboard')).toBe('orders has no open order in onboard')
    expect(handRefusal(CREW, open, 'billing', 'W-3')).toBe('billing is a submanager: it stands under the manager')
  })

  test('who takes over from one that is fired', () => {
    expect([fireRefusal(CREW, 'billing', undefined), fireRefusal(CREW, 'billing', 'sales'), fireRefusal(CREW, 'billing', 'manager'), fireRefusal(CREW, 'orders', undefined)]).toEqual([undefined, undefined, undefined, undefined])
    expect(fireRefusal(CREW, 'billing', 'billing')).toBe('billing cannot take over from itself')
    expect(fireRefusal(CREW, 'billing', 'orders')).toBe('orders is no submanager · submanagers: billing, sales')
    expect(fireRefusal(CREW, 'orders', 'today')).toBe('orders is no submanager: nobody takes over from it · /crew fire orders')
  })
})

test('the line the question shows, typed by the boss, is read as the same words', () => {
  for (const command of ['hire --under billing "/my code/tax" tax', 'move orders,payments billing', 'drop member shared 3', 'submanager billing "payments,invoices"']) {
    const got = readCommand(command)

    if (got.kind !== 'command') throw new Error(got.text)

    expect(words(got.shown)).toEqual(words(got.args))
  }
})
