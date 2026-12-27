import { describe, expect } from 'claude-code/testing'

import type { HookRow, InstructionRow, PaneUi } from '../src/core/types'
import { AT, BY, CLOSED, CREW, HOOKS, ODD, RULES, SURFACES, WIDTHS, below, cells, details, inside, laid, listed, look, mail, mount, nodes, picture, pressable, runsIn, stand, test, textOf, viewOf, work, wrong } from './helpers/pane-lists'

/** The runs that are neither blank nor plain, as `text: look`. */
function looks(runs: ReturnType<typeof runsIn>): string[] {
  return runs.filter(run => run.text.trim() !== '').map(run => `${run.text.trim()}: ${[run.bold ? 'bold' : '', run.dim ? 'dim' : '', typeof run.color === 'string' ? run.color : ''].filter(one => one !== '').join(' ') || 'plain'}`)
}

describe('Work', () => {
  test('open work first, what is blocked before the rest, the newest first; then closed work, the newest first; two lines for each that is open, one for each that is closed', async ($, on) => {
    stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 60, 40)

      expect(await below(pane)).toEqual([
        'W-3  Add discount codes to checkout                      1/3',
        '     1 blocked · 80 of 80 messages · $5.50 · paused',
        'W-10 invoices as PDF',
        '     0 of 80 messages · $0.00',
        'W-1  checkout retries                                    2/3',
        '     41 of 80 messages · $1.20',
        'W-4  old search                                       closed',
        'W-2  refund flow                                      closed',
      ])
      expect(await pressable(pane)).toEqual(['work:W-3', 'work:W-10', 'work:W-1', 'work:W-4', 'work:W-2'])
      await pane.unmount()
    }
  })

  test('the id is bold, the figures are dim, and what is blocked or paused stands in the warning colour, never dim', async ($, on) => {
    stand(on, CREW, { tab: 'work' })
    const pane = await mount($, 'terminal', 60, 40)

    expect(looks(await look(pane, 'work:W-3'))).toEqual(['W-3: bold', 'Add discount codes to checkout                      1/3: plain', '1 blocked: warning', '· 80 of 80 messages · $5.50 ·: dim', 'paused: warning'])
    // The title of closed work is as readable as any other: the word alone is dim.
    expect(looks(await look(pane, 'work:W-4'))).toEqual(['W-4: bold', 'old search: plain', 'closed: dim'])
    await pane.unmount()
  })

  test('one line for each where two do not fit, with what is blocked and paused beside the count; the same list whether one is open or not', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'work' })
    // 5 rows, 8 lines when roomy; 9 lines of the pane are kept for the details, 2 for the tabs.
    const pane = await mount($, 'terminal', 60, 18)
    const close = ['W-3  Add discount codes to checko…  1 blocked · paused · 1/3', 'W-10 invoices as PDF', 'W-1  checkout retries                                    2/3', 'W-4  old search                                       closed', 'W-2  refund flow                                      closed']

    expect(await below(pane)).toEqual(close)
    stage.ui = { ...stage.ui, work: 'W-10' }
    await pane.redraw()
    expect(await listed(pane)).toEqual(close)
    await pane.unmount()

    const roomy = await mount($, 'terminal', 60, 19)

    expect(await listed(roomy)).toHaveLength(8)
    await roomy.unmount()
  })

  test('30 cells: the figures leave before the title is cut below its share, the count first and `paused` last', async ($, on) => {
    stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 30, 18)

      expect(await below(pane)).toEqual(['W-3  Add discount cod…  paused', 'W-10 invoices as PDF', 'W-1  checkout retries      2/3', 'W-4  old search         closed', 'W-2  refund flow        closed'])
      await pane.unmount()
    }
  })

  test('30 cells, roomy: of the second line the spend leaves first, then the messages, as a whole', async ($, on) => {
    stand(on, viewOf({ works: [work({ id: 'W-3', title: 'codes', orders: 3, blocked: 1, messages: 80, costUsd: 5.5 }), work({ id: 'W-4', title: 'pdf', messages: 100, budget: 100, costUsd: 12.5 })] }), { tab: 'work' })
    const pane = await mount($, 'terminal', 30, 40)

    expect(await below(pane)).toEqual(['W-3 codes                  0/3', '    1 blocked', 'W-4 pdf', '    100 of 100 messages'])
    await pane.unmount()
  })

  test('a press opens the details: the title line with its two buttons, the whole title, orders, messages and spend; `+20 messages` raises the budget, `Close` closes the work; a press on the row or on the title closes them', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'work' })

    for (const surface of SURFACES) {
      stage.ui = { ...CLOSED, tab: 'work' }
      stage.calls = []
      const pane = await mount($, surface, 60, 40)

      expect(await details(pane)).toEqual([])
      await pane.press({ key: 'work:W-3', ...BY })
      await pane.redraw()
      expect(await details(pane)).toEqual([`W-3 ×${' '.repeat(29)}[ +20 messages ] [ Close ]`, '', 'Add discount codes to checkout', '', 'Orders     3 · 1 reported · 1 blocked', 'Messages   80 of 80 · paused', 'Spent      $5.50'])
      expect(await pressable(pane)).toEqual(['work:W-3:open', 'work:W-10', 'work:W-1', 'work:W-4', 'work:W-2', 'title:work:W-3', 'budget:W-3', 'close:W-3'])

      await pane.press({ key: 'budget:W-3', ...BY })
      await pane.press({ key: 'close:W-3', ...BY })
      await pane.press({ key: 'title:work:W-3', ...BY })
      await pane.redraw()
      expect(await details(pane)).toEqual([])
      await pane.press({ key: 'work:W-1', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'budget:W-3' })).toBeUndefined()
      expect(await pane.find({ key: 'budget:W-1' })).toBeDefined()
      await pane.press({ key: 'work:W-1:open', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'budget:W-1' })).toBeUndefined()
      expect(stage.calls).toEqual(['pickWork W-3', 'budget W-3 20', 'close W-3', 'pickWork W-3', 'pickWork W-1', 'pickWork W-1'])
      await pane.unmount()
    }
  })

  test('the open row stands on its ground on both lines, over its whole width; no other row does', async ($, on) => {
    stand(on, CREW, { tab: 'work', work: 'W-3' })
    const pane = await mount($, 'terminal', 60, 40)
    const open = (await look(pane, 'work:W-3:open')).filter(run => run.text !== '\n')

    expect(open.every(run => run.ground === 'userMessageBackground')).toBe(true)
    expect(open.map(run => run.text).join('').length).toBe(121)
    expect((await textOf(pane, 'work:W-3:open')).split('\n').map(cells)).toEqual([60, 60])
    expect((await look(pane, 'work:W-1')).some(run => run.ground !== undefined)).toBe(false)
    await pane.unmount()
  })

  test('closed work has nothing to raise or close; a session that only looks neither', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'work', work: 'W-4' })

    for (const surface of SURFACES) {
      stage.viewOnly = false
      stage.ui = { ...stage.ui, work: 'W-4' }
      const pane = await mount($, surface, 60, 40)

      expect(await details(pane)).toEqual(['W-4 ×', '', 'old search', '', 'Orders     2 · 2 reported', 'Messages   12 of 80', 'Spent      $0.30'])
      expect((await pressable(pane)).filter(key => /^(budget|close)/.test(key))).toEqual([])

      stage.viewOnly = true
      stage.ui = { ...stage.ui, work: 'W-3' }
      await pane.redraw()
      expect((await details(pane))[0]).toBe('W-3 ×')
      expect((await pressable(pane)).slice(-2)).toEqual(['work:W-2', 'title:work:W-3'])
      await pane.unmount()
    }
  })

  test('a long title goes on in the next lines of the details, and nothing of it is left out; the row shows its first line', async ($, on) => {
    const title = 'Give the boss one place that shows what every member costs a month\nand what it did for it'

    stand(on, viewOf({ works: [work({ id: 'W-1', title })] }), { tab: 'work', work: 'W-1' })
    const pane = await mount($, 'terminal', 30, 40)

    expect((await below(pane))[0]).toBe('W-1 Give the boss one place t…')
    expect((await details(pane)).slice(0, 8)).toEqual(['W-1 ×', '[ +20 messages ] [ Close ]', '', 'Give the boss one place that', 'shows what every member costs', 'a month', 'and what it did for it', ''])
    await pane.unmount()
  })

  test('no work, and work that is gone: one short line, nothing open', async ($, on) => {
    const stage = stand(on, viewOf(), { tab: 'work', work: 'W-3' })

    for (const surface of SURFACES) {
      stage.view = viewOf()
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual(['no work'])
      expect(await pressable(pane)).toEqual([])
      stage.view = viewOf({ works: [work({ id: 'W-1', title: 'a' })] })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(['work:W-1'])
      await pane.unmount()
    }
  })
})

describe('Mail', () => {
  test('the newest first: the time and the kind dim, from whom to whom bold, and under it what it says; no row can be pressed', async ($, on) => {
    stand(on, CREW, { tab: 'mail' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual([
        '07:10 orders → manager  report',
        '      done: retries once',
        '07:06 payments → orders  ask',
        '      Which status do you send on a retry?',
        '07:05 manager → orders  order',
        '      Add one retry to checkout',
      ])
      expect(await pressable(pane)).toEqual([])
      expect(looks(nodes(await pane.drawn(), 'Text').filter(node => node.children.length > 1).slice(-1).flatMap(node => runsIn(node)))).toEqual(['07:05: dim', 'manager → orders: bold', 'order: dim'])
      await pane.unmount()
    }
  })

  test('a mail with no text is its head alone; a text of several lines shows its first; what is too wide goes on in the next line, two at most', async ($, on) => {
    const stage = stand(on, viewOf({ mail: [mail({ id: 'o1', from: 'office', to: 'orders', kind: 'nudge' }), mail({ id: 'm1', ts: AT + 3_600_000, from: 'manager', to: 'orders', first: 'status?\nand the branch' })] }), { tab: 'mail' })
    const pane = await mount($, 'terminal')

    expect(await below(pane)).toEqual(['08:05 manager → orders  tell', '      status?', '07:05 office → orders  nudge'])
    await pane.unmount()

    stage.view = CREW
    const narrow = await mount($, 'terminal', 30)

    expect(await below(narrow)).toEqual(['07:10 orders → manager  report', '      done: retries once', '07:06 payments → orders  ask', '      Which status do you send', '      on a retry?', '07:05 manager → orders  order', '      Add one retry to', '      checkout'])
    await narrow.unmount()

    stage.view = viewOf({ mail: [mail({ id: 'o1', first: 'one two three four five six seven eight nine ten' })] })
    const least = await mount($, 'terminal', 20)

    expect(await below(least)).toEqual(['07:05 orders → mana…', '      one two three', '      four five six…'])
    await least.unmount()
  })

  test('all 40 the view holds are drawn, in a low pane too', async ($, on) => {
    stand(on, viewOf({ mail: Array.from({ length: 40 }, (_, at) => mail({ id: `or${at}`, ts: AT + at * 60_000, first: `note ${at}` })) }), { tab: 'mail' })
    const pane = await mount($, 'terminal', 80, 12)
    const drawn = await below(pane)

    expect(drawn).toHaveLength(80)
    expect(drawn.slice(0, 2)).toEqual(['07:44 orders → manager  tell', '      note 39'])
    expect(drawn.slice(-2)).toEqual(['07:05 orders → manager  tell', '      note 0'])
    await pane.unmount()
  })

  test('no mail: one short line', async ($, on) => {
    stand(on, viewOf(), { tab: 'mail' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual(['no mail'])
      await pane.unmount()
    }
  })
})

describe('Instructions', () => {
  test('one row for each: its id, whom it is for and the start of its text; a name that is no seat is said', async ($, on) => {
    stand(on, CREW, { tab: 'instructions' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual([
        ' 1  all                           Never change a file under migrations/.',
        ' 3  orders, payments              Answer the boss in Turkish.',
        '12  orders, ghost (no such seat)  Run the tests before every report and say whi…',
      ])
      expect(await pressable(pane)).toEqual(['instruction:1', 'instruction:3', 'instruction:12'])
      // Whom it is for names agents, and no agent's name is grey.
      expect(looks(await look(pane, 'instruction:3'))).toEqual(['3: bold', 'orders, payments              Answer the boss in Turkish.: plain'])
      await pane.unmount()
    }
  })

  test('46 cells: whom takes at most its share of the row and no column of its own; the details say it whole', async ($, on) => {
    stand(on, CREW, { tab: 'instructions', instruction: 12 })

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 46)

      expect(await listed(pane)).toEqual([' 1  all  Never change a file under migrations…', ' 3  orders, payments  Answer the boss in Turk…', '12  orders, ghost (no…  Run the tests before…'])
      expect(await details(pane)).toEqual([`Instruction 12 ×${' '.repeat(22)}[ Drop ]`, '', 'For        orders, ghost (no such seat)', '', 'Run the tests before every report and say', 'which ones failed.', 'Never skip a failing test.'])
      expect(await pressable(pane)).toEqual(['instruction:1', 'instruction:3', 'instruction:12:open', 'title:instruction:12', 'drop:12'])
      await pane.unmount()
    }
  })

  test('a press on a row asks for that instruction, a press on the title closes it, and `Drop` asks to drop it by its id', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'instructions' })

    for (const surface of SURFACES) {
      stage.ui = { ...CLOSED, tab: 'instructions' }
      stage.calls = []
      const pane = await mount($, surface)

      expect(await pane.find({ key: 'drop:3' })).toBeUndefined()
      await pane.press({ key: 'instruction:3', ...BY })
      await pane.redraw()
      expect((await details(pane)).at(-1)).toBe('Answer the boss in Turkish.')
      await pane.press({ key: 'drop:3', ...BY })
      await pane.press({ key: 'instruction:3:open', ...BY })
      await pane.redraw()
      expect(await details(pane)).toEqual([])
      await pane.press({ key: 'instruction:1', ...BY })
      await pane.redraw()
      await pane.press({ key: 'title:instruction:1', ...BY })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(['instruction:1', 'instruction:3', 'instruction:12'])
      expect(stage.calls).toEqual(['pickInstruction 3', 'drop 3', 'pickInstruction 3', 'pickInstruction 1', 'pickInstruction 1'])
      await pane.unmount()
    }
  })

  test('a word longer than a line is broken inside, and nothing of an open text is left out', async ($, on) => {
    stand(on, viewOf({ instructions: [{ id: 2, whom: 'manager', text: `Keep ${'x'.repeat(70)} whole.` }] }), { tab: 'instructions', instruction: 2 })
    const pane = await mount($, 'terminal', 46)

    expect((await details(pane)).slice(4)).toEqual(['Keep', 'x'.repeat(46), `${'x'.repeat(24)} whole.`])
    await pane.unmount()
  })

  test('none, and one that was dropped while it was open: nothing open, and one short line for none', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'instructions', instruction: 7 })

    for (const surface of SURFACES) {
      stage.view = CREW
      const pane = await mount($, surface)

      expect(await pressable(pane)).toEqual(['instruction:1', 'instruction:3', 'instruction:12'])
      stage.view = viewOf()
      await pane.redraw()
      expect(await below(pane)).toEqual(['no instructions'])
      expect(await pressable(pane)).toEqual([])
      await pane.unmount()
    }
  })

  test('a session that only looks: the rows open and show the whole text, and there is no `Drop`', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'instructions', instruction: 3 })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      stage.ui = { ...CLOSED, tab: 'instructions', instruction: 3 }
      const pane = await mount($, surface)

      expect(await details(pane)).toEqual(['Instruction 3 ×', '', 'For        orders, payments', '', 'Answer the boss in Turkish.'])
      await pane.press({ key: 'instruction:1', ...BY })
      await pane.redraw()
      expect((await details(pane)).at(-1)).toBe('Never change a file under migrations/.')
      expect(await pressable(pane)).toEqual(['instruction:1:open', 'instruction:3', 'instruction:12', 'title:instruction:1'])
      await pane.unmount()
    }
  })
})

describe('Hooks', () => {
  test('one row for each: its id, whom it is for, what it is (dim) and the start of its command', async ($, on) => {
    stand(on, CREW, { tab: 'hooks' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual([
        ' 2  orders, payments              guard before Bash  node C:\\tools\\check-commit…',
        ' 3  all                           help after *  "C:\\Program Files\\nodejs\\node.e…',
        '12  orders, ghost (no such seat)  help before Edit  ./fmt.sh',
      ])
      expect(await pressable(pane)).toEqual(['hook:2', 'hook:3', 'hook:12'])
      expect(looks(await look(pane, 'hook:12'))).toEqual(['12: bold', 'orders, ghost (no such seat): plain', 'help before Edit: dim', './fmt.sh: plain'])
      await pane.unmount()
    }
  })

  test('a hook open: whom it is for, what it is and how long it may run, what a call must hold, and the whole command; no line for what a call must hold where that is nothing', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'hooks', hook: 2 })

    for (const surface of SURFACES) {
      stage.ui = { ...stage.ui, hook: 2 }
      const pane = await mount($, surface, 46)

      expect(await details(pane)).toEqual([`Hook 2 ×${' '.repeat(30)}[ Drop ]`, '', 'For        orders, payments', 'Runs       guard before Bash · 30s', 'Match      git commit', '', 'node C:\\tools\\check-commit.js'])
      stage.ui = { ...stage.ui, hook: 3 }
      await pane.redraw()
      expect((await details(pane)).slice(2)).toEqual(['For        all', 'Runs       help after * · 600s', '', '"C:\\Program Files\\nodejs\\node.exe" "C:\\my', 'tools\\log.js" --seat orders --quiet'])
      await pane.unmount()
    }
  })

  test('a press on a row asks for that hook, a second press closes it, and `Drop` asks to drop that hook, not the instruction with the same id', async ($, on) => {
    const stage = stand(on, viewOf({ instructions: [RULES[1] as InstructionRow], hooks: [{ ...(HOOKS[0] as HookRow), id: 3 }] }), { tab: 'hooks', instruction: 3 })

    for (const surface of SURFACES) {
      stage.ui = { ...CLOSED, tab: 'hooks', instruction: 3 }
      stage.calls = []
      const pane = await mount($, surface)

      // The instruction 3 was left open in the tab beside: nothing is open here.
      expect(await pressable(pane)).toEqual(['hook:3'])
      await pane.press({ key: 'hook:3', ...BY })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(['hook:3:open', 'title:hook:3', 'unhook:3'])
      expect(await textOf(pane, 'unhook:3')).toBe('Drop')
      await pane.press({ key: 'unhook:3', ...BY })
      await pane.press({ key: 'hook:3:open', ...BY })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(['hook:3'])
      await pane.press({ key: 'hook:3', ...BY })
      await pane.redraw()
      await pane.press({ key: 'title:hook:3', ...BY })
      expect(stage.calls).toEqual(['pickHook 3', 'dropHook 3', 'pickHook 3', 'pickHook 3', 'pickHook 3'])
      await pane.unmount()
    }
  })

  test('none, one that was dropped while it was open, and a session that only looks', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'hooks', hook: 7 })
    const pane = await mount($, 'terminal')

    expect(await pressable(pane)).toEqual(['hook:2', 'hook:3', 'hook:12'])
    stage.viewOnly = true
    stage.ui = { ...stage.ui, hook: 12 }
    await pane.redraw()
    expect(await details(pane)).toEqual(['Hook 12 ×', '', 'For        orders, ghost (no such seat)', 'Runs       help before Edit · 30s', '', './fmt.sh'])
    expect(await pressable(pane)).toEqual(['hook:2', 'hook:3', 'hook:12:open', 'title:hook:12'])
    stage.view = viewOf()
    await pane.redraw()
    expect(await below(pane)).toEqual(['no hooks'])
    await pane.unmount()
  })
})

describe('whatever a text holds', () => {
  /** Every text of the four tabs replaced by an odd one. */
  const strange = ODD.map((text, at) =>
    viewOf({
      works: [work({ id: 'W-1', title: text, orders: 12, reported: 3, blocked: 2, messages: 1234, budget: 2000, paused: true, costUsd: 1234.5 }), work({ id: 'W-2', title: text, open: false }), work({ id: `W-${20 + at}`, title: text })],
      mail: [mail({ id: 'a', first: text }), mail({ id: 'b', from: 'a-member-with-a-long-name', to: 'another-with-a-long-name', kind: 'escalate', first: text })],
      instructions: [{ id: 1, whom: 'all', text }, { id: 12, whom: text, text }],
      hooks: [{ id: 1, whom: 'all', kind: 'guard', when: 'before', tool: 'Bash', match: text, run: text, timeoutSec: 30 }, { id: 12, whom: text, kind: 'guard', when: 'before', tool: text, match: text, run: text, timeoutSec: 30 }],
    }),
  )
  const places: Partial<PaneUi>[] = [{ tab: 'work', work: 'W-1' }, { tab: 'mail' }, { tab: 'instructions', instruction: 12 }, { tab: 'hooks', hook: 12 }]

  for (const at of places) {
    test(`${at.tab ?? ''}: every line is within its room at every width, holds no control character, and a row has the lines it always has`, async ($, on) => {
      await inside($, on, draw => {
        for (const [nth, view] of strange.entries()) {
          for (const columns of WIDTHS) {
            const tree = draw(view, at, columns, 60)

            expect([ODD[nth], columns, ...wrong(tree, columns)]).toEqual([ODD[nth], columns])

            for (const row of nodes(tree, 'Button').filter(node => /^(work|instruction|hook):/.test(String(node.props.key)))) {
              const lines = laid(row)

              expect(lines).toHaveLength(/^work:W-2(:open)?$/.test(String(row.props.key)) || at.tab !== 'work' ? 1 : 2)
              // The ground of an open row reaches its end, whatever the text is made of.
              for (const line of lines) expect(cells(line)).toBe(columns >= 84 ? 42 : columns)
            }
          }
        }
      })
    })
  }

  test('nothing of an open text is left out at any width: its words in order', async ($, on) => {
    const black = (text: string): string => text.replace(/\s/g, '')

    await inside($, on, draw => {
      for (const columns of WIDTHS) {
        for (const row of RULES) {
          expect(black(laid(draw(CREW, { tab: 'instructions', instruction: row.id }, columns, 60, {}), columns).map(line => (columns >= 84 ? line.slice(46) : line)).join(''))).toContain(black(row.text))
        }

        for (const row of HOOKS) {
          expect(black(laid(draw(CREW, { tab: 'hooks', hook: row.id }, columns, 60, {}), columns).map(line => (columns >= 84 ? line.slice(46) : line)).join(''))).toContain(black(row.run))
        }
      }
    })
  })

  test('as many rows as there are: with 60 work items no row is left out at any height', async ($, on) => {
    const many = viewOf({ works: Array.from({ length: 60 }, (_, at) => work({ id: `W-${at + 1}`, title: `item ${at + 1}`, open: at % 3 !== 0 })) })

    await inside($, on, draw => {
      for (const rows of [8, 45, 60]) {
        for (const id of ['', 'W-30']) {
          const tree = draw(many, { tab: 'work', work: id }, 48, rows)

          expect(nodes(tree, 'Button').filter(node => String(node.props.key).startsWith('work:'))).toHaveLength(60)
          expect(wrong(tree, 48)).toEqual([])
        }
      }
    })
  })
})

test('the four tabs draw on every surface', async ($, on) => {
  const stage = stand(on, CREW)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    for (const at of [{ tab: 'work', work: 'W-3' }, { tab: 'mail' }, { tab: 'instructions', instruction: 12 }, { tab: 'hooks', hook: 2 }] as const) {
      stage.ui = { ...CLOSED, ...at }
      const pane = await mount($, surface)

      expect((await picture(pane)).length).toBeGreaterThan(4)
      await pane.unmount()
    }
  }
})

test('beside the details `paused` and what is blocked stay: the messages and the spend leave the second line before them', async ($, on) => {
  stand(on, CREW, { tab: 'work', work: 'W-3' })
  const pane = await mount($, 'terminal', 100, 40)
  const row = (await textOf(pane, 'work:W-3:open')).split('\n')

  expect(row[1]?.trim()).toBe('1 blocked · paused')
  await pane.unmount()
})

test('a hook open: whom it is for and what a call must hold are said whole, however long', async ($, on) => {
  const whom = 'orders, payments, catalog, search, refunds, billing'
  const match = 'git push --force-with-lease origin crew/orders'

  stand(on, viewOf({ hooks: [{ ...(HOOKS[0] as HookRow), whom, match }] }), { tab: 'hooks', hook: 2 })
  const pane = await mount($, 'terminal', 46)
  const said = (await details(pane)).map(line => line.slice(11)).join(' ')

  expect(said).toContain(whom)
  expect(said).toContain(match)
  await pane.unmount()
})
