import { describe, expect } from 'claude-code/testing'

import type { BookRow, NoteRow, PaneUi, View } from '../src/core/types'
import { ringIn } from '../src/ui/ring'
import { BOOKS, BY, CREW, LATEST, ODD, OPENED, SURFACES, below, book, cells, details, inside, keys, laid, listed, look, mount, nodes, note, picture, pressable, seat, stand, test, textOf, viewOf, wrong } from '../tests/helpers/pane-lists'
import type { Draw, Pane, Stage } from '../tests/helpers/pane-lists'

// The tab `Notes`: a row for each book, and what stands in the one that is open.

const VIEW: View = viewOf({ rows: CREW.rows, books: BOOKS, latest: LATEST })

/** Shows a book of the crew above, with this note open in it. */
async function shows(stage: Stage, pane: Pane, name: string, over: Partial<PaneUi> = {}, all: NoteRow[] = OPENED[name]?.all ?? []): Promise<string[]> {
  stage.ui = { ...stage.ui, tab: 'notes', book: name, note: '', older: 0, leaf: 0, ...over }
  stage.notes = { ...(OPENED[name] ?? { book: name }), book: name, all }
  await pane.redraw()

  return details(pane)
}

const keyed = (tree: unknown): string[] => nodes(tree).filter(node => ['Button', 'Select', 'Input'].includes(node.type)).map(node => String(node.props.key))

// ---------------------------------------------------------------------------------------------------------------
// The books
// ---------------------------------------------------------------------------------------------------------------

describe('Notes: the list', () => {
  test('the shared book, the decisions, those directly under the manager, then each module under its submanager; how many, then what waits and what may be old', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes', book: '*decisions' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 49)

      expect(await listed(pane)).toEqual([
        'Shared     3  1 proposed · 1 may be old',
        'Decisions  2',
        '',
        'orders     3  1 may be old',
        '',
        'billing    3  1 proposed ────────────────────────',
        'payments   1',
      ])
      await pane.press({ key: 'book:billing', ...BY })
      await pane.press({ key: 'book:*shared', ...BY })
      expect(stage.calls).toEqual(['pickBook billing', 'pickBook *shared'])
      stage.calls = []
      stage.ui = { ...stage.ui, book: '*decisions' }
      await pane.unmount()
    }
  })

  test('without submanagers the members stand under the two common books in one block', async ($, on) => {
    stand(on, viewOf({ books: [book('*shared', 0), book('*decisions', 0), book('orders', 12), book('payments', 0)] }), { tab: 'notes' })
    const pane = await mount($, 'terminal', 40)

    expect((await below(pane)).slice(0, 5)).toEqual(['Shared      0', 'Decisions   0', '', 'orders     12', 'payments    0'])
    // A book with nothing in it has a dim number.
    expect((await look(pane, 'book:payments')).slice(1, 2)).toEqual([{ text: ' 0', dim: true, bold: false }])
    expect((await look(pane, 'book:orders')).slice(1, 2).map(run => [run.text.trim(), run.dim])).toEqual([['12', false]])
    await pane.unmount()
  })

  test('forty-five members in eight modules stand whole in 49 cells by 40 lines, in columns, each book once', async ($, on) => {
    const leads = ['sales', 'billing', 'delivery', 'users', 'growth', 'content', 'partner', 'finance']
    const books: BookRow[] = [book('*shared', 9), book('*decisions', 7), ...leads.flatMap((lead, at) => [book(lead, 5, { module: true, proposed: 1 }), ...Array.from({ length: at < 5 ? 6 : 5 }, (_, n) => book(`service-${at}${n}`, 40 + n, { lead }))])]

    await inside($, on, draw => {
      for (const view of [viewOf({ books }), viewOf({ books: books.map(one => ({ ...one, lead: '', module: false })) })]) {
        const tree = draw(view, { tab: 'notes', book: 'service-00' }, 49, 40, { notes: { book: 'service-00', all: [] } })
        const lines = laid(tree, 49)
        const part = lines.findIndex(line => /^─+$/.test(line.trim()))

        expect(wrong(tree, 49)).toEqual([])
        expect(part > 0 && part <= 31).toBe(true)
        expect(keyed(tree).filter(key => key.startsWith('book:')).length).toBe(55)
      }
    })
  })

  test('while no book is open the newest of all stand under the list; a press opens the note where it lies', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49)

    expect(await details(pane)).toEqual([
      'Latest',
      '',
      '18:20  Decisions',
      '       Old discount codes stay valid until 31',
      '       January.',
      '17:31  payments  proposed',
      '       A charge can stay “pending” for 30',
      '       seconds; do not send it again.',
      '20 Dec billing',
      '       A refund goes back to the card it came',
      '       from.',
    ])
    await pane.press({ key: 'latest:billing-d5', ...BY })
    expect(stage.calls).toEqual(['openNote billing d5'])
    stage.notes = OPENED.billing ?? null
    await pane.redraw()
    expect(await pane.find({ key: 'note:billing-d5:open' })).toBeDefined()
    await pane.unmount()
  })

  test('nothing anywhere: one short line, in a view without a single book too', async ($, on) => {
    const stage = stand(on, viewOf({ books: [book('*shared', 0), book('*decisions', 0)] }), { tab: 'notes' })
    const pane = await mount($, 'terminal', 40)

    expect(await below(pane)).toEqual(['Shared     0', 'Decisions  0', '─'.repeat(40), 'Latest', '', 'no notes'])
    stage.view = viewOf()
    await pane.redraw()
    expect((await below(pane)).slice(-3)).toEqual(['Latest', '', 'no notes'])
    await pane.unmount()
  })

  test('beside the list in a wide pane, which then has 42 cells', async ($, on) => {
    stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 100)
    const lines = await below(pane)

    expect(lines[0]).toBe(`Shared     3  1 proposed · 1 may be old${' '.repeat(7)}Latest`)
    expect(lines[5]).toStartWith('billing    3  1 proposed ─────────────────           A charge can stay')
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// An open book
// ---------------------------------------------------------------------------------------------------------------

describe('Notes: an open book', () => {
  test('a member’s: its document with its day, then its notes, newest first, each with one word at its end', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 60)

    expect(await shows(stage, pane, 'orders')).toEqual([
      'orders ×',
      '',
      'SERVICE.md                                 26 Dec',
      '',
      '14  Discounts are rounded per line, not    shared',
      '    per order.',
      ' 9  Old orders have no country; read them as DE.',
      ' 4  The mail service refuses more      may be old',
      '    than 10 mails a second.',
    ])
    await pane.press({ key: 'title:book:orders', ...BY })
    await pane.press({ key: 'note:orders-9', ...BY })
    await pane.press({ key: 'note:SERVICE.md', ...BY })
    expect(stage.calls).toEqual(['pickBook orders', 'pickNote 9 to dropnote:orders-9', 'pickNote SERVICE.md'])
    await pane.unmount()
  })

  test('the shared one: a proposal stands with its member above its sentence, since it has no number there', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 60)

    expect(await shows(stage, pane, '*shared')).toEqual([
      'Shared ×',
      '',
      'payments 9                               proposed',
      '   A charge can stay “pending” for 30 seconds; do',
      '   not send it again.',
      '6  Discounts are rounded per line, not per order.',
      '5  All amounts between services are      in doubt',
      '   whole cents.',
      '2  The event can arrive twice.         may be old',
    ])
    await pane.unmount()
  })

  test('a submanager’s: MODULE.md, then its two lists under their names; the same number can stand in both', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 60)
    const twins = [...(OPENED.billing?.all ?? []), note('7', 'A decision of the same number.', { part: 'Decisions' })]

    expect(await shows(stage, pane, 'billing', { note: 's7' }, twins)).toEqual([
      'billing ×',
      '',
      'MODULE.md                                  27 Dec',
      '',
      'Notes',
      'payments 9                               proposed',
      '   A charge can stay “pending” for 30 seconds; do',
      '   not send it again.',
      '7  A refund needs the id of the first charge.',
      '   For        billing (payments, refunds)',
      '   From       payments · 20 Dec',
      '   [ Drop ]',
      '',
      '',
      'Decisions',
      '5  A refund goes back to the card it came from.',
      '3  Invoices are never deleted.              yours',
      '7  A decision of the same number.',
    ])
    expect((await pressable(pane)).filter(key => key.startsWith('note:'))).toEqual(['note:MODULE.md', 'note:billing-spayments-9', 'note:billing-s7:open', 'note:billing-d5', 'note:billing-d3', 'note:billing-d7'])
    await pane.press({ key: 'dropnote:billing-s7', ...BY })
    await pane.press({ key: 'note:billing-d7', ...BY })
    expect(stage.calls).toEqual(['dropNote billing s7', 'pickNote d7 to dropnote:billing-d7'])
    await pane.unmount()
  })

  test('what a submanager wrote for itself stands first, under no name, and can be shared like any member’s', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 60)

    expect((await shows(stage, pane, 'billing', { note: '2' }, [note('2', 'Ask payments first.'), ...(OPENED.billing?.all ?? [])])).slice(4, 9)).toEqual(['2  Ask payments first.', '   [ Share ] [ Drop ]', '', '', 'Notes'])
    await pane.press({ key: 'sharenote:billing-2', ...BY })
    expect(stage.calls).toEqual(['shareNote billing 2'])
    await pane.unmount()
  })

  test('nothing in it, and a book that is still being read', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes', book: 'payments' })
    const pane = await mount($, 'terminal', 49)

    expect(await details(pane)).toEqual(['payments ×', '', 'reading'])
    // Another book was read last: its notes are not shown as those of this one.
    stage.notes = OPENED.orders ?? null
    await pane.redraw()
    expect(await details(pane)).toEqual(['payments ×', '', 'reading'])
    stage.notes = { book: 'payments', all: [] }
    await pane.redraw()
    expect(await details(pane)).toEqual(['payments ×', '', 'no notes'])
    expect(await shows(stage, pane, '*decisions', {}, [])).toEqual(['Decisions ×', '', 'no decisions'])
    await pane.unmount()
  })

  test('a book that is gone is closed: the newest of all stand there again', async ($, on) => {
    stand(on, VIEW, { tab: 'notes', book: 'let-go' })
    const pane = await mount($, 'terminal', 49)

    expect((await details(pane))[0]).toBe('Latest')
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// An open note
// ---------------------------------------------------------------------------------------------------------------

describe('Notes: an open note', () => {
  test('the whole of it, what it took the place of, and what can be done with it: by its state', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 80)
    const part = async (name: string, ref: string, key: string): Promise<{ lines: string[]; buttons: string[] }> => {
      const lines = await shows(stage, pane, name, { note: ref })
      const from = lines.findIndex(line => line.trimStart().startsWith(ref))

      return { lines: lines.slice(from, lines.indexOf('', from)), buttons: (await pressable(pane)).filter(one => one.endsWith(key) && !one.startsWith('note:')) }
    }

    expect(await part('orders', '14', 'orders-14')).toEqual({
      lines: [
        '14  Discounts are rounded per line, not    shared',
        '    per order.',
        '    Why        The payment provider adds up the',
        '               lines.',
        '    Where      src/pricing.ts · roundLine',
        '    For        payments · shared',
        '    From       W-3 · 26 Dec · bff67ce',
        '    Replaces   6 · Discounts are rounded per',
        '               order, at the end.',
        '    [ Drop ]',
      ],
      buttons: ['dropnote:orders-14'],
    })
    expect((await part('orders', '9', 'orders-9')).buttons).toEqual(['sharenote:orders-9', 'dropnote:orders-9'])
    expect((await part('orders', '4', 'orders-4')).lines).toEqual(['4  The mail service refuses more      may be old', '    than 10 mails a second.', '    Where      src/mail.ts · send · changed since', '    From       2 Dec', '    [ Share ] [ Drop ]'].map((line, at) => (at === 0 ? ` ${line}` : line)))
    expect(await part('*shared', 'payments 9', 'payments-9')).toEqual({
      lines: [
        'payments 9                               proposed',
        '   A charge can stay “pending” for 30 seconds; do',
        '   not send it again.',
        '   Why        The bank answers late. A second',
        '              charge takes the money twice.',
        '   Where      src/charge.ts · waitFor',
        '   For        orders',
        '   From       W-3 · 17:31 · 51e07ab',
        '   [ Accept ] [ Refuse ]',
      ],
      buttons: ['sharenote:*shared-payments-9', 'refusenote:*shared-payments-9'],
    })
    expect((await part('*decisions', '5', '*decisions-5')).lines).toEqual([
      '5  Old discount codes stay valid until 31   yours',
      '   January.',
      '   Why        The Christmas mail promised it.',
      '   You said   the old codes must work until the',
      '              end of january',
      '   For        orders',
      '   From       W-3 · 18:20',
      '   [ Drop ]',
    ])
    await pane.unmount()
  })

  test('accept and refuse name the member and its own number, from the shared book, from a module’s and from its own', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 80)
    const press = async (key: string): Promise<string> => {
      stage.calls = []
      await pane.press({ key, ...BY })

      return stage.calls.join()
    }

    await shows(stage, pane, '*shared', { note: 'payments 9' })
    expect([await press('sharenote:*shared-payments-9'), await press('refusenote:*shared-payments-9')]).toEqual(['shareNote payments 9', 'refuseNote payments 9'])
    await shows(stage, pane, 'billing', { note: 'spayments 9' })
    expect([await press('sharenote:billing-spayments-9'), await press('refusenote:billing-spayments-9')]).toEqual(['shareNote payments 9', 'refuseNote payments 9'])
    await shows(stage, pane, 'payments', { note: '9' }, [note('9', 'x', { state: 'proposed', whom: 'orders' })])
    expect([await press('sharenote:payments-9'), await press('refusenote:payments-9')]).toEqual(['shareNote payments 9', 'refuseNote payments 9'])
    // A member that is called like a list, from a crew of before.
    await shows(stage, pane, '*shared', { note: 'member shared 3' }, [note('member shared 3', 'x', { state: 'proposed', whom: 'everybody (orders)' })])
    expect([await press('sharenote:*shared-member-shared-3'), await press('refusenote:*shared-member-shared-3')]).toEqual(['shareNote shared 3', 'refuseNote shared 3'])
    await shows(stage, pane, '*decisions', { note: '2' })
    expect(await press('dropnote:*decisions-2')).toBe('dropNote *decisions 2')
    await shows(stage, pane, 'billing', { note: 'd5' })
    expect(await press('dropnote:billing-d5')).toBe('dropNote billing d5')
    await pane.unmount()
  })

  test('who only looks on reads all of it and has no button; none either while Crew cannot read what was dropped', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 80)
    const buttons = async (): Promise<string[]> => (await pressable(pane)).filter(key => /^\w+note:/.test(key))
    const whole = await shows(stage, pane, 'orders', { note: '14' })

    expect((await buttons()).length).toBe(1)
    stage.viewOnly = true
    expect(await shows(stage, pane, 'orders', { note: '14' })).toEqual(whole.filter(line => !line.includes('[ Drop ]')))
    expect(await buttons()).toEqual([])
    // Rows, pages and names still open: they change nothing.
    expect((await pressable(pane)).filter(key => !/^(book|note|title:book):/.test(key))).toEqual([])
    stage.viewOnly = false
    stage.view = { ...VIEW, broken: 'notes unreadable: /x/state.json' }
    await shows(stage, pane, '*shared', { note: 'payments 9' })
    expect(await buttons()).toEqual([])
    expect((await picture(pane))[0]).toBe('notes unreadable: /x/state.json')
    // Which file it is stands at the end of a path. That there are no notes is not known then.
    stage.view = { ...VIEW, books: [], latest: [], broken: `notes unreadable: /home/b/${'crew/'.repeat(30)}.crew/notes/state.json` }
    await shows(stage, pane, '')
    expect((await picture(pane))[0]).toMatch(/^notes unreadable: ….*\/\.crew\/notes\/state\.json$/)
    expect((await picture(pane)).join('\n')).not.toContain('no notes')
    await pane.unmount()
  })

  test('what a file can hold does not reach the terminal: line breaks, control characters and what turns a line around', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 60, 90)
    const bad = 'a\u001b[31mb\u0007c\u202ed\te'
    const lines = (await shows(stage, pane, 'orders', { note: '1' }, [note('1', bad, { why: bad, said: bad, where: `${bad} · ${bad}`, whom: bad, from: bad, work: bad, when: bad, commit: bad, replaces: bad })])).join('\n')

    expect(lines).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u202e]/)
    for (const label of ['Why', 'You said', 'Where', 'For', 'From', 'Replaces']) expect(lines).toContain(label)
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------------------------

describe('Notes: pages', () => {
  const LONG = Array.from({ length: 57 }, (_, at) => note(String(57 - at), `Fact number ${57 - at}.`))
  const body = (lines: number): string => Array.from({ length: lines }, (_, at) => `line ${at + 1}`).join('\n')
  const said = async (pane: Pane): Promise<string | undefined> => (await picture(pane)).find(line => / of \d+$/.test(line))?.replace(/^ *\d* *\w* *(?=\[|\d+–)/, '').slice(-60).trim()

  test('beside the list as many notes as fit, so that the names stay in sight; under it all of them, since the details scroll there', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const wide = await mount($, 'terminal', 120, 40)

    await shows(stage, wide, 'orders', {}, LONG)
    expect(await said(wide)).toBe('[ More ] 1–20 of 57')
    await wide.press({ key: 'moreolder:0', ...BY })
    await wide.redraw()
    expect(await said(wide)).toBe('[ Back ] [ More ] 21–40 of 57')
    await wide.press({ key: 'moreolder:1', ...BY })
    await wide.redraw()
    expect(await said(wide)).toBe('[ Back ] 41–57 of 57')
    await wide.press({ key: 'backolder:2', ...BY })
    await wide.redraw()
    expect(await said(wide)).toBe('[ Back ] [ More ] 21–40 of 57')
    expect(stage.calls).toEqual(['turnNotes older 1', 'turnNotes older 2', 'turnNotes older 1'])
    await wide.unmount()

    const narrow = await mount($, 'terminal', 60, 40)

    await shows(stage, narrow, 'orders', {}, LONG)
    expect(await said(narrow)).toBeUndefined()
    expect((await pressable(narrow)).filter(key => key.startsWith('note:orders-')).length).toBe(57)
    await narrow.unmount()
  })

  test('a note that is opened from elsewhere is shown on the page it lies on; closed again the page stays, and `Back` goes on from there', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 120, 40)

    await shows(stage, pane, 'orders', { note: '5' }, LONG)
    expect(await pane.find({ key: 'note:orders-5:open' })).toBeDefined()
    expect(await said(pane)).toBe('[ Back ] 41–57 of 57')
    await pane.press({ key: 'note:orders-5:open', ...BY })
    await pane.redraw()
    expect(await said(pane)).toBe('[ Back ] 41–57 of 57')
    await shows(stage, pane, 'orders', { note: '5' }, LONG)
    await pane.press({ key: 'backolder:2', ...BY })
    await pane.redraw()
    expect(await said(pane)).toBe('[ Back ] [ More ] 21–40 of 57')
    expect(await pane.find({ key: 'note:orders-5:open' })).toBeUndefined()
    await pane.unmount()
  })

  test('a page that is no longer there is the last one, and one press leads on from it', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 120, 40)

    await shows(stage, pane, 'orders', { older: 9 }, LONG)
    expect(await said(pane)).toBe('[ Back ] 41–57 of 57')
    await pane.press({ key: 'backolder:2', ...BY })
    expect(stage.calls).toEqual(['turnNotes older 1'])
    await pane.unmount()
  })

  test('a document opens under its row, twenty lines at a time; a last page of six or fewer is no page of its own', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 60, 60)
    const opens = async (lines: number, leaf = 0): Promise<{ first: string | undefined; drawn: number; pager: string | undefined }> => {
      stage.ui = { ...stage.ui, tab: 'notes', book: 'billing', note: 'MODULE.md', leaf }
      stage.notes = { book: 'billing', all: [], text: { name: 'MODULE.md', when: '27 Dec', body: body(lines) } }
      await pane.redraw()

      const all = (await details(pane)).filter(line => line.startsWith('  line '))

      return { first: all[0]?.trim(), drawn: all.length, pager: await said(pane) }
    }

    expect(await opens(26)).toEqual({ first: 'line 1', drawn: 26, pager: undefined })
    expect(await opens(27)).toEqual({ first: 'line 1', drawn: 20, pager: '[ More ] 1–20 of 27' })
    expect(await opens(27, 1)).toEqual({ first: 'line 21', drawn: 7, pager: '[ Back ] 21–27 of 27' })
    expect(await opens(46, 1)).toEqual({ first: 'line 21', drawn: 26, pager: '[ Back ] 21–46 of 46' })
    expect(await opens(47, 1)).toEqual({ first: 'line 21', drawn: 20, pager: '[ Back ] [ More ] 21–40 of 47' })
    // Shorter now than the page that was open.
    expect(await opens(27, 5)).toEqual({ first: 'line 21', drawn: 7, pager: '[ Back ] 21–27 of 27' })
    await pane.press({ key: 'backleaf:1', ...BY })
    await pane.redraw()
    expect(await pane.find({ key: 'moreleaf:0' })).toBeDefined()
    expect(stage.calls).toEqual(['turnNotes leaf 0'])
    // The document stays open while its pages are turned.
    expect(stage.ui.note).toBe('MODULE.md')
    await pane.unmount()
  })

  test('its lines as they were written: headings strong, what is set in stays set in, an empty line is one; a long line is broken and nothing of it is left out', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes', book: 'orders', note: 'SERVICE.md' })
    const pane = await mount($, 'terminal', 30, 60)

    stage.notes = { book: 'orders', all: [], text: { name: 'SERVICE.md', when: '26 Dec', body: '# orders\r\n\r\n- takes a cart to a paid order, and tells the others\n  - in one step\n\tset in by a tab\nGET /orders    support and the app read it\n\n\n' } }
    await pane.redraw()

    const lines = await details(pane)

    expect(lines.slice(2)).toEqual([
      'SERVICE.md              26 Dec',
      '  # orders',
      '',
      '  - takes a cart to a paid',
      '  order, and tells the others',
      '    - in one step',
      '    set in by a tab',
      '  GET /orders    support and…',
      '',
      'no notes',
    ])
    expect(nodes(await pane.drawn(), 'Text').filter(one => one.props.bold === true).some(one => one.children.join('') === '# orders')).toBe(true)
    await pane.unmount()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Every size, the details of a seat, the keyboard
// ---------------------------------------------------------------------------------------------------------------

test('no line wider than the pane, no control character, no two buttons of one key: every width, a name of 24 letters, texts that are hard to draw', async ($, on) => {
  const NAME = 'a-very-long-service-name'
  const states: NoteRow['state'][] = ['', 'proposed', 'shared', 'doubt', 'yours', 'manager', 'submanager']
  const all = [...ODD.map((text, at) => note(String(at + 1), text, { why: text, said: text, where: `${text} · ${text}`, whom: text, from: NAME, work: 'W-3', when: '26 Dec', commit: 'bff67ce', replaces: text, state: states[at % states.length] ?? '', old: at % 3 === 0 })), note(`${NAME} 1234`, ODD[1] ?? '', { state: 'proposed' })]
  const books = [book('*shared', 1234, { old: 100, proposed: 20 }), book('*decisions', 0), book(NAME, 1234, { module: true, old: 100, proposed: 20 }), book('x1', 3, { lead: NAME }), book('payroll-and-attendance', 12, { old: 3 })]
  const latest = ODD.map((says, at) => ({ book: at % 2 === 0 ? NAME : '*shared', ref: String(at), says, when: '26 Dec', proposed: at % 3 === 0 }))
  const text = { name: 'SERVICE.md', when: '26 Dec', body: ODD.join('\n') }
  const view = viewOf({ books, latest })
  const each = (draw: Draw, columns: number): void => {
    for (const over of [{}, { book: NAME, note: 'SERVICE.md' }, { book: NAME, note: '3' }, { book: '*shared', note: `${NAME} 1234` }, { book: 'x1', note: 'sx 2' }] as Partial<PaneUi>[]) {
      const parts = over.book === 'x1' ? all.slice(0, 2).map((one, at) => ({ ...one, part: at === 0 ? ('Notes' as const) : ('Decisions' as const) })) : all
      const tree = draw(view, { tab: 'notes', ...over }, columns, 40, { viewOnly: columns % 7 === 0, ...(over.book === undefined ? {} : { notes: { book: over.book, all: parts, text } }) })

      expect({ columns, over, wrong: wrong(tree, columns) }).toEqual({ columns, over, wrong: [] })
    }
  }

  await inside($, on, draw => {
    for (const columns of [12, 13, 15, 17, 20, 23, 24, 26, 29, 32, 35, 40, 49, 60, 83, 84, 90, 140]) each(draw, columns)
  })
})

describe('the line `Notes` in the details of a seat', () => {
  test('a member’s own book and the manager’s three figures; a press leads to that book in the tab `Notes`; none while no book is known', async ($, on) => {
    const rows = [seat({ name: 'manager', kind: 'manager' }), seat({ name: 'orders' }), seat({ name: 'notes', kind: 'custom' })]
    const stage = stand(on, viewOf({ rows, books: BOOKS }), { seat: 'orders' })
    const pane = await mount($, 'terminal', 60, 60)
    const line = async (name: string): Promise<string> => {
      stage.ui = { ...stage.ui, tab: 'team', seat: name }
      await pane.redraw()

      return textOf(pane, `notes:${name}`)
    }

    expect(await line('orders')).toBe('Notes      3 · 1 may be old')
    expect(await line('manager')).toBe('Notes      2 decisions · 3 shared · 1 proposed')
    expect(await line('notes')).toBe('(nothing keyed notes:notes)')
    await line('orders')
    await pane.press({ key: 'notes:orders', ...BY })
    await line('manager')
    await pane.press({ key: 'notes:manager', ...BY })
    expect(stage.calls).toEqual(['openNote orders ', 'openNote *decisions '])
    expect(stage.ui).toMatchObject({ tab: 'notes', book: '*decisions', note: '' })
    stage.view = viewOf({ rows, books: [book('*decisions', 1)] })
    expect(await line('manager')).toBe('Notes      1 decision')
    stage.viewOnly = true
    expect(await line('manager')).toBe('(nothing keyed notes:manager)')
    expect((await picture(pane)).some(one => one === 'Notes      1 decision')).toBe(true)
    await pane.unmount()
  })
})

describe('the keyboard in the tab `Notes`', () => {
  const at = async (stage: Stage, pane: Pane, name: string, over: Partial<PaneUi>, all?: NoteRow[]): Promise<string[]> => {
    await shows(stage, pane, name, over, all)

    return (await keys(pane)).map(key => key.replace(/^\w+ /, ''))
  }

  test('a button that goes away leads to its note, a note that goes away to the name of its book, and never to a neighbour', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 80)
    const open = await at(stage, pane, '*shared', { note: 'payments 9' })
    const taken = await at(stage, pane, '*shared', { note: 'payments 9' }, [note('7', 'A charge can stay pending.'), ...(OPENED['*shared']?.all.slice(1) ?? [])])

    for (const key of ['sharenote:*shared-payments-9', 'refusenote:*shared-payments-9', 'note:*shared-payments-9:open']) expect({ key, to: ringIn({ key, at: open.indexOf(key) }, taken)?.key }).toEqual({ key, to: 'title:book:*shared' })

    // Shared from its own book it stays there, and `Share` alone goes.
    const own = await at(stage, pane, 'orders', { note: '9' })
    const shared = await at(stage, pane, 'orders', { note: '9' }, (OPENED.orders?.all ?? []).map(one => (one.ref === '9' ? { ...one, state: 'shared' as const } : one)))

    expect(ringIn({ key: 'sharenote:orders-9', at: own.indexOf('sharenote:orders-9') }, shared)?.key).toBe('note:orders-9:open')
    expect(ringIn({ key: 'dropnote:orders-9', at: 1 }, await at(stage, pane, 'orders', {}))?.key).toBe('note:orders-9')
    await pane.unmount()
  })

  test('one of the newest leads to that note where it lies; the line `Notes` of a seat to the name of its book', async ($, on) => {
    const stage = stand(on, VIEW, { tab: 'notes' })
    const pane = await mount($, 'terminal', 49, 80)

    expect(ringIn({ key: 'latest:billing-d5', at: 3 }, await at(stage, pane, 'billing', { note: 'd5' }))?.key).toBe('note:billing-d5:open')
    expect(ringIn({ key: 'notes:orders', at: 3 }, await at(stage, pane, 'orders', {}))?.key).toBe('title:book:orders')
    expect(ringIn({ key: 'notes:manager', at: 3 }, await at(stage, pane, '*decisions', {}))?.key).toBe('title:book:*decisions')
    await pane.unmount()
  })

  test('a book’s row stays its own, open or closed, and the name at the top of a closed one is its row', () => {
    expect(ringIn({ key: 'book:*shared', at: 7 }, ['x', 'book:*shared:open'])?.key).toBe('book:*shared:open')
    expect(ringIn({ key: 'title:book:orders', at: 9 }, ['x', 'book:orders'])?.key).toBe('book:orders')
    expect(ringIn({ key: 'note:orders-api-14', at: 9 }, ['title:book:orders-api'])?.key).toBe('title:book:orders-api')
    expect(ringIn({ key: 'note:SERVICE.md:open', at: 9 }, ['note:SERVICE.md'])?.key).toBe('note:SERVICE.md')
  })

  test('`More` leads through the pages, and to `Back` where they end; `Back` the same way', () => {
    expect(ringIn({ key: 'moreolder:0', at: 9 }, ['backolder:1', 'moreolder:1'])?.key).toBe('moreolder:1')
    expect(ringIn({ key: 'moreolder:1', at: 9 }, ['backolder:2'])?.key).toBe('backolder:2')
    expect(ringIn({ key: 'backleaf:2', at: 9 }, ['backleaf:1', 'moreleaf:1'])?.key).toBe('backleaf:1')
    expect(ringIn({ key: 'backleaf:1', at: 9 }, ['moreleaf:0', 'moreolder:0'])?.key).toBe('moreleaf:0')
  })
})

test('the open row stands on the ground of the open row, and the widths a line is counted in are those of a terminal', async ($, on) => {
  const stage = stand(on, VIEW, { tab: 'notes', book: 'orders' })
  const pane = await mount($, 'terminal', 49, 60)

  await shows(stage, pane, 'orders', { note: '9' }, [note('9', '注文サービスの再試行を一回追加してテストも書く、それから報告する', { old: true })])
  expect((await look(pane, 'note:orders-9:open')).every(run => run.ground !== undefined)).toBe(true)
  expect((await look(pane, 'note:orders-9:open')).map(run => run.text).join('').split('\n').every(line => cells(line) <= 49)).toBe(true)
  await pane.unmount()
})
