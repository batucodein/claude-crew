// The rules of a change to Crew that goes live in an open crew (src/core/golive.ts): when the office may switch, how
// long it keeps new runs back, and every line that is read about it.

import { describe, expect, test } from 'claude-code/testing'

import type { Change } from '../src/core/change'
import {
  HOLD_MS,
  JOINING_MS,
  brokenLine,
  changesText,
  commandFacts, deadEndLine,
  due,
  failedLine,
  fitted,
  holding,
  joiningFor,
  isWish,
  notTakenLine,
  notesOf,
  outcomeText,
  readyLine,
  stepText,
  switchedLines,
  toldLine,
  typedOf,
  unknownLine,
  unreadLine,
  updateLine,
  waitLine,
  wayOut,
  whyOff,
  wishOf,
  withMail,
  withOrdered,
  withTurn,
  withTyped,
  withoutTyped,
} from '../src/core/golive'
import type { Hold, Typed, Way } from '../src/core/golive'
import { dayMonth } from '../src/core/text'
import type { TurnNote } from '../src/core/types'

const change = (note: string, more: Partial<Change> = {}): Change => ({ commit: note.padEnd(40, '0'), at: Date.UTC(2026, 11, 22, 12, 10), note, removed: 0, safety: false, ...more })

const FREE: Way = { runs: [], turn: false, busy: false, brief: false }
const runs = (...seats: string[]): Way => ({ ...FREE, runs: seats.map(seat => ({ seat })) })

describe('when the office switches', () => {
  test('with nothing in the way at once; something that is over in a moment is waited for without starting anything', () => {
    expect(due(FREE)).toBe('switch')
    expect(due({ ...FREE, brief: true })).toBe('soon')
  })

  test('never in a turn, beside a run, or while something of Crew’s is open', () => {
    expect([due({ ...FREE, turn: true }), due({ ...FREE, busy: true }), due(runs('orders')), due({ ...runs('orders'), brief: true })]).toEqual(['wait', 'wait', 'wait', 'wait'])
  })

  test('urgent: runs are not waited for, all else is; a run that has released is', () => {
    expect(due(runs('orders', 'web'), true)).toBe('switch')
    expect(due({ ...runs('orders'), turn: true }, true)).toBe('wait')
    expect(due({ ...runs('orders'), busy: true }, true)).toBe('wait')
    expect(due({ ...FREE, runs: [{ seat: 'orders' }, { seat: 'crew-dev', released: true }] }, true)).toBe('wait')
  })
})

describe('how long new runs are kept back', () => {
  const at = (hold: Hold | undefined, way: Way, now: number): { hold: Hold; keep: boolean } => holding(hold, way, now)

  test('for ten minutes from the moment the change is ready, then not until all that was in the way at that moment is over', () => {
    const first = at(undefined, runs('orders', 'web'), 1000)

    expect(first).toEqual({ hold: { since: 1000 }, keep: true })
    expect(at(first.hold, runs('orders'), 1000 + HOLD_MS - 1).keep).toBe(true)

    const over = at(first.hold, runs('orders', 'web'), 1000 + HOLD_MS)

    expect(over.keep).toBe(false)
    // Runs that started since do not count, the two that were at work then do, one after the other.
    expect(at(over.hold, runs('web', 'search'), 1000 + HOLD_MS + 5000).keep).toBe(false)
    expect(at(over.hold, runs('search'), 1000 + HOLD_MS + 9000)).toEqual({ hold: { since: 1000 + HOLD_MS + 9000 }, keep: true })
  })

  test('a turn or a question that stays open stops the team no longer than a run does', () => {
    const over = at({ since: 0 }, { ...FREE, turn: true }, HOLD_MS)

    expect(over.keep).toBe(false)
    expect(at(over.hold, { ...FREE, busy: true }, HOLD_MS + 1).keep).toBe(true)
    expect(at({ since: 0 }, { ...FREE, busy: true }, HOLD_MS).keep).toBe(false)
  })

  test('a clock that was set back makes it no longer', () => {
    expect(at({ since: 5 * HOLD_MS }, runs('orders'), 0).keep).toBe(false)
  })
})

describe('what he reads', () => {
  const [caps, star] = [change('the tabs are in capitals'), change('a star behind the tab')]

  test('a version that comes and one that goes, oldest first; what a command has told him already is not said twice', () => {
    expect(switchedLines({ added: [star, caps], removed: [] })).toEqual(['Crew changed · the tabs are in capitals', 'Crew changed · a star behind the tab'])
    expect(switchedLines({ added: [], removed: [star] })).toEqual(['Crew back · removed: a star behind the tab'])
    expect(switchedLines({ added: [caps], removed: [star] }, new Set([star.commit]))).toEqual(['Crew changed · the tabs are in capitals'])
  })

  test('a version that did not start is called by the notes of the lines it was to show', () => {
    expect(notesOf({ say: ['Crew back · removed: a star'], note: 'capitals' })).toBe('capitals')
    expect(notesOf({ say: switchedLines({ added: [star, caps], removed: [star] }) })).toBe('the tabs are in capitals · a star behind the tab')
    expect(failedLine({ note: 'a star', reason: 'x is not a function' })).toBe('Crew change did not start · a star · x is not a function')
    expect(failedLine({ note: '', reason: 'x' })).toBe('Crew change did not start · x')
  })

  test('the line of the pane while a change waits', () => {
    expect(waitLine({ added: [star], removed: [] }, { names: ['orders', 'web'] }).text).toBe('change · a star behind the tab · waits for orders, web')
    expect(waitLine({ added: [star, caps], removed: [] }, { names: [] }).text).toBe('change · a star behind the tab · 1 more')
    expect(waitLine({ added: [], removed: [star] }, { launcher: 'open-shop.cmd' }).text).toBe('change · back · removed: a star behind the tab · reopen with open-shop.cmd')
    expect(stepText({ added: [], removed: [] })).toBe('the version before')
    // In a narrow pane the note is cut, not the names; where even that has no room, the end of the line.
    const long = waitLine({ added: [star], removed: [] }, { names: ['orders'] })

    expect(fitted(long, 60)).toBe('change · a star behind the tab · waits for orders')
    expect(fitted(long, 37)).toBe('change · a star … · waits for orders')
    expect(fitted(long, 24)).toBe('change · a star behind …')
  })

  test('the lines of an update, of a change that needs a new start, and the way out', () => {
    expect(updateLine('0.1.4', 'conflicts')).toBe('Crew 0.1.4 waits · conflicts · say: take in the update')
    expect(updateLine('0.1.4', 'tests')).toBe('Crew 0.1.4 waits · its tests fail with your changes · say: take in the update')
    expect(updateLine('0.1.4', 'back')).toBe('Crew 0.1.4 waits · taken back · say: take in the update')
    expect(updateLine('0.1.4')).toBe('Crew 0.1.4 waits')
    expect(unreadLine('no git', 'crew-back.sh')).toBe("Crew's changes cannot be read now · no git · crew-back.sh takes the last change out")
    expect(unreadLine('no git')).toBe("Crew's changes cannot be read now · no git")
    expect(deadEndLine({ ...star, note: 'Crew 0.1.4 · 84033e7', update: '0.1.4' })).toBe('not taken back · Crew 0.1.4 does not start here')
    expect(deadEndLine(star)).toBe('not taken back · a star behind the tab does not start here')
    expect(notTakenLine('no git')).toBe('Crew update not taken in · no git')
    expect(readyLine('open-shop.command')).toBe('Crew change ready · reopen with open-shop.command')
    expect(wayOut('crew-back.cmd')).toBe('crew-back.cmd takes the last change out')
    expect(brokenLine('x', wayOut('crew-back.sh'))).toBe('the crew did not start · x · crew-back.sh takes the last change out')
    expect(brokenLine('x', '')).toBe('the crew did not start · x')
  })

  test('/crew changes: newest first with his own clock, why one is not on, the delivered version, and what waits', () => {
    const zone = (): number => 180
    const delivered = change('Crew 0.1.3')

    expect(changesText({ changes: [star, caps], off: new Set([star.commit]), why: whyOff({ names: ['orders'] }), delivered, notes: ['Crew 0.1.4 waits · conflicts'], zone })).toBe(
      ['1  22 Dec 15:10  a star behind the tab · waits for orders', '2  22 Dec 15:10  the tabs are in capitals', '   22 Dec 15:10  Crew 0.1.3', 'Crew 0.1.4 waits · conflicts'].join('\n'),
    )
    expect(changesText({ changes: [], off: new Set(), why: '', delivered: undefined, notes: [], zone })).toBe('no changes')
    expect(whyOff({ failed: 'x' })).toBe(' · did not start: x')
    expect(whyOff({ launcher: 'open-shop.cmd' })).toBe(' · reopen with open-shop.cmd')
    expect(dayMonth(Date.UTC(2026, 0, 1, 23, 30), 60)).toBe('2 Jan 00:30')
  })

  test('the facts under the question of the tool `command`', () => {
    expect(commandFacts({ added: [], removed: [star, caps] }, ['orders', 'web'])).toEqual(['removes: a star behind the tab', 'removes: the tabs are in capitals', 'stops: orders, web'])
    expect(commandFacts({ added: [star, caps], removed: [] }, ['orders'])).toEqual(['puts on: a star behind the tab · 1 more', 'stops: orders'])
    expect(commandFacts({ added: [star], removed: [caps] }, [])).toEqual(['removes: the tabs are in capitals', 'puts on: a star behind the tab'])
    expect(commandFacts({ added: [], removed: [] }, [])).toEqual([])
  })
})

describe('what the manager reads about a wish', () => {
  const star = change('a star behind the tab')

  test('a line of the office for each end of it, and the notes under it, set in: they are a model’s words', () => {
    const [one, two] = [[star], [change('two stars'), { ...star, removed: 2, safety: true }]]

    expect(outcomeText('W-7', { changes: [], at: { names: [] } })).toBe('Nothing was released for W-7.')
    expect(outcomeText('W-7', { changes: [], at: 'back' })).toBe('Nothing was released for W-7.')
    expect(outcomeText('W-7', { changes: one, at: 'back' })).toBe('Released and taken back:\n  a star behind the tab')
    expect(outcomeText('W-7', { changes: one, at: 'on' })).toBe('Released, on now:\n  a star behind the tab')
    expect(outcomeText('W-7', { changes: one, at: { names: ['orders', 'web'] } })).toBe('Released, not on yet, waits for orders, web:\n  a star behind the tab')
    expect(outcomeText('W-7', { changes: one, at: { names: [] } })).toBe('Released, not on yet:\n  a star behind the tab')
    expect(outcomeText('W-7', { changes: one, at: { launcher: 'open-shop.cmd' } })).toBe('Released, not on yet, the boss reopens with open-shop.cmd:\n  a star behind the tab')
    expect(outcomeText('W-7', { changes: one, at: { failed: 'x is not a function' } })).toBe('Released, did not start here: x is not a function\n  a star behind the tab')
    // What the first of two releases took out is said too.
    expect(outcomeText('W-7', { changes: two, at: 'on' })).toBe('Released, on now:\n  two stars\n  a star behind the tab · 2 tests removed · safety rule changed')
    expect(unknownLine('W-7')).toBe('Whether W-7 is on cannot be read right now.')
    expect(toldLine('x')).toBe('The version released last did not start here: x. Repair that first.')
  })

  test('a wish is known by its title, and its change by the crew and the work item', () => {
    expect([isWish('Crew: tabs in capitals'), isWish('checkout'), isWish(undefined)]).toEqual([true, false, false])
    expect(wishOf({ product: 'shop', createdAt: 36 }, 'W-7')).toBe('shop-10/W-7')
  })
})

describe('an update that another crew joins already', () => {
  test('counts for a quarter of an hour, and only for that version', () => {
    expect(joiningFor({ version: '0.1.4', at: 1000 }, '0.1.4', 1000 + JOINING_MS - 1)).toBe(1)
    expect(joiningFor({ version: '0.1.4', at: 1000 }, '0.1.4', 1000 + JOINING_MS)).toBe(0)
    expect(joiningFor({ version: '0.1.4', at: 1000 }, '0.1.5', 1000)).toBe(0)
    expect(joiningFor({ version: '0.1.4', at: 5000 }, '0.1.4', 1000)).toBe(0)
    expect([undefined, null, 'x', {}, { version: 1, at: 'x' }].map(one => joiningFor(one, '0.1.4', 1))).toEqual([0, 0, 0, 0, 0])
  })
})

describe('the turn he typed, across a load of the code', () => {
  test('the last three prompts, newest last, each cut; one he sent again unchanged is one', () => {
    let note = withTyped({ typed: [] }, ' make the tabs capital ', 1)

    note = withTyped(note, 'make the tabs capital', 2)
    expect(note).toEqual({ typed: [{ text: 'make the tabs capital' }], at: 2 })
    for (const text of ['two', 'three', 'x'.repeat(2000)]) note = withTyped(note, text, 3)
    expect(note.typed.map(one => one.text.length)).toEqual([3, 5, 1000])
    expect(withTyped(note, '  ', 9)).toBe(note)
  })

  const typing = (...texts: string[]): TurnNote => texts.reduce((note, text, at) => withTyped(note, text, at), { typed: [] } as TurnNote)

  test('what an order took along stays, marked with its wish, so long as it is one of the last three; the same words typed again are new', () => {
    const note = withOrdered(typing('a star', 'and capitals'), ['a star', 'and capitals'], 'W-1')
    const of = (one: TurnNote, wish?: string): Typed => typedOf(one.typed, wish)

    expect(note.typed).toEqual([{ text: 'a star', wish: 'W-1' }, { text: 'and capitals', wish: 'W-1' }])
    expect(of(note)).toEqual({ before: ['a star', 'and capitals'], now: [] })

    const more = withTyped(note, 'wider', 3)

    expect(of(more)).toEqual({ before: ['a star', 'and capitals'], now: ['wider'] })
    expect(of(withTyped(more, 'red', 4))).toEqual({ before: ['and capitals'], now: ['wider', 'red'] })
    expect(withTyped(withTyped(withTyped(more, 'red', 4), 'blue', 5), 'green', 6)).toEqual({ typed: [{ text: 'red' }, { text: 'blue' }, { text: 'green' }], at: 6 })
    expect(of(withTyped(note, 'and capitals', 3))).toEqual({ before: ['a star', 'and capitals'], now: ['and capitals'] })
    expect(of(withTyped(more, 'wider', 4))).toEqual({ before: ['a star', 'and capitals'], now: ['wider'] })
    expect(withOrdered({ typed: [] }, ['a star'], 'W-1')).toEqual({ typed: [] })
  })

  test('an order for the same wish has them as his words for it; what no order took along is marked by none', () => {
    const note = withTyped(withOrdered(typing('a star'), ['a star'], 'W-1'), 'only on the open tab', 2)

    expect(typedOf(note.typed, 'W-1')).toEqual({ before: [], now: ['a star', 'only on the open tab'] })
    expect(typedOf(note.typed, 'W-2')).toEqual({ before: ['a star'], now: ['only on the open tab'] })
    // What he typed while the order was written was not in it: it may be his next wish.
    expect(withOrdered(typing('a star', 'the cost in red'), ['a star'], 'W-1').typed).toEqual([{ text: 'a star', wish: 'W-1' }, { text: 'the cost in red' }])
    // Words that went with one wish stay its words when another order holds them too.
    expect(withOrdered(note, ['a star', 'only on the open tab'], 'W-2').typed).toEqual([{ text: 'a star', wish: 'W-1' }, { text: 'only on the open tab', wish: 'W-2' }])
  })

  test('a prompt that was stopped on its way in is off the record, and with it only that one', () => {
    const before = typing('one', 'two', 'three')

    expect(withoutTyped(withTyped(before, 'four', 4), before.typed, 'four').typed).toEqual(before.typed)
    // An order went out meanwhile, and he typed one more.
    expect(withoutTyped(withTyped(withOrdered(withTyped(typing('one'), 'stopped', 2), ['one'], 'W-1'), 'two', 3), [{ text: 'one' }], 'stopped').typed).toEqual([{ text: 'one', wish: 'W-1' }, { text: 'two' }])
    // The same words that he had typed before stay: those did enter.
    expect(withoutTyped(withTyped(typing('one'), 'one', 2), [{ text: 'one' }], 'one').typed).toEqual([{ text: 'one' }])
  })

  test('a letter outside the basic plane is not cut in two', () => {
    expect(withTyped({ typed: [] }, '\u{1f600}'.repeat(1001), 1).typed[0]?.text).toBe('\u{1f600}'.repeat(1000))
  })

  test('who started the running turn, and whether it holds a prompt of his', () => {
    const typed = [{ text: 'a' }]

    expect(withTurn({ typed, at: 1 }, { by: 'boss', his: true })).toEqual({ typed, at: 1, turn: 'boss', his: true })
    expect(withTurn({ typed, turn: 'boss', his: true }, { by: 'office', his: false })).toEqual({ typed, turn: 'office' })
    expect(withTurn({ typed, turn: 'boss', his: true, mail: ['x'] }, undefined)).toEqual({ typed, mail: ['x'] })
  })

  test('the beginning of the mail whose turn has yet to begin', () => {
    const typed = [{ text: 'a' }]

    expect(withMail({ typed }, ['x'.repeat(300), 'y'])).toEqual({ typed, mail: ['x'.repeat(200), 'y'] })
    expect(withMail({ typed, mail: ['x'] }, [])).toEqual({ typed })
  })
})
