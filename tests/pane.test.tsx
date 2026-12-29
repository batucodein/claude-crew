import { describe, expect } from 'claude-code/testing'

import type { PaneUi, RightsRow, View } from '../src/core/types'
import { LEFT, SIDE } from '../src/ui/pane'
import { AT, BY, CLOSED, CREW, HEIGHTS, ODD, SURFACES, WIDTHS, below, cells, inside, keys, laid, look, mail, mount, nodes, picture, pressable, rightsRow, stand, test, textOf, viewOf, work, wrong } from './helpers/pane-lists'

const TABS = ['Button tab:team', 'Button tab:work', 'Button tab:mail', 'Button tab:notes', 'Button tab:rules']
const RULE_TABS = ['Button tab:permissions', 'Button tab:instructions', 'Button tab:hooks']
/** Each tab with a row of it open, and closed. */
const PLACES: { open: Partial<PaneUi>; key: string }[] = [
  { open: { tab: 'work', work: 'W-3' }, key: 'work' },
  { open: { tab: 'permissions', member: 'orders' }, key: 'rights' },
  { open: { tab: 'instructions', instruction: 3 }, key: 'instruction' },
  { open: { tab: 'hooks', hook: 3 }, key: 'hook' },
]
const PART = /^─+$/

/** Whatever the tree holds that scrolls by itself. */
function scrolling(tree: unknown): unknown[] {
  return nodes(tree, 'Box').filter(node => node.props.overflowY === 'scroll')
}

function rowsOf(tree: unknown, kind: string): { key: string; text: string }[] {
  return nodes(tree, 'Button').filter(node => String(node.props.key).startsWith(`${kind}:`)).map(node => ({ key: String(node.props.key).replace(/:open$/, ''), text: laid(node).join('\n') }))
}

describe('no crew, or an office that is not working', () => {
  test('without a view: one line, and nothing to press', async ($, on) => {
    stand(on, undefined)

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await picture(pane)).toEqual(['no crew in this session'])
      expect(await keys(pane)).toEqual([])
      await pane.unmount()
    }
  })

  test('halted: one line with the reason, in the warning colour, and nothing else', async ($, on) => {
    const stage = stand(on, { ...CREW, halted: '/home/b/crew/shop/crew.json cannot be read' }, { tab: 'work', work: 'W-3' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await picture(pane)).toEqual(['/home/b/crew/shop/crew.json cannot be read'])
      expect(await keys(pane)).toEqual([])
      expect(nodes(await pane.drawn(), 'Text').some(node => node.props.color === 'warning')).toBe(true)
      await pane.unmount()
    }

    // A reason of several lines, or one wider than the pane, is still one line within it.
    stage.view = viewOf({ halted: `the office is running in another terminal\n${'x'.repeat(200)}` })
    const narrow = await mount($, 'terminal', 30)

    expect(await picture(narrow)).toEqual(['the office is running in anot…'])
    await narrow.unmount()
  })

  test('a session that only looks: the reason is the first line, and the tabs and the rows stand under it', async ($, on) => {
    const stage = stand(on, { ...CREW, halted: 'office closed' }, { tab: 'work' })

    stage.viewOnly = true

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 60)
      const drawn = await picture(pane)

      expect(drawn.slice(0, 3).map(line => line.replace(/ {2,}.*$/, ''))).toEqual(['office closed', 'Team', ''])
      expect(await keys(pane)).toEqual([...TABS, 'Button work:W-3', 'Button work:W-10', 'Button work:W-1', 'Button work:W-4', 'Button work:W-2'])
      await pane.unmount()
    }
  })

  test('the reason takes a line of the pane, so the list stands closer by one', async ($, on) => {
    await inside($, on, draw => {
      // The work takes 8 lines when roomy, the tabs 2, and 9 are kept for the details.
      const rows = (view: View, height: number): number => rowsOf(draw(view, { tab: 'work' }, 60, height, { viewOnly: true }), 'work').flatMap(row => row.text.split('\n')).length

      expect([rows(CREW, 18), rows(CREW, 19)]).toEqual([5, 8])
      expect([rows({ ...CREW, halted: 'office closed' }, 19), rows({ ...CREW, halted: 'office closed' }, 20)]).toEqual([5, 8])
    })
  })
})

describe('the tabs', () => {
  test('five of them, the three under `Rules` in a second line that only `Rules` has; a press asks for the tab, `Rules` for the permissions', async ($, on) => {
    const stage = stand(on, CREW)

    for (const surface of SURFACES) {
      stage.ui = CLOSED
      stage.calls = []
      const pane = await mount($, surface)

      expect((await keys(pane)).filter(key => key.startsWith('Button tab:'))).toEqual(TABS)
      expect((await picture(pane))[0]).toStartWith('Team  Work 3  Mail  Notes  Rules   ')

      await pane.press({ key: 'tab:work', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'work:W-1' })).toBeDefined()
      expect(await pane.find({ key: 'hire' })).toBeUndefined()
      await pane.press({ key: 'tab:mail', ...BY })
      await pane.redraw()
      expect((await below(pane))[0]).toBe('07:10 orders → manager  report')
      await pane.press({ key: 'tab:notes', ...BY })
      await pane.redraw()
      expect(await below(pane)).toContain('Latest')
      await pane.press({ key: 'tab:rules', ...BY })
      await pane.redraw()
      expect((await keys(pane)).slice(0, 8)).toEqual([...TABS, ...RULE_TABS])
      expect((await picture(pane))[1]).toBe('Permissions  Instructions 3  Hooks 3')
      expect(await pane.find({ key: 'rights:orders' })).toBeDefined()
      await pane.press({ key: 'tab:hooks', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'hook:2' })).toBeDefined()
      await pane.press({ key: 'tab:instructions', ...BY })
      await pane.redraw()
      expect(await pane.find({ key: 'instruction:1' })).toBeDefined()
      await pane.press({ key: 'tab:team', ...BY })
      await pane.redraw()
      expect((await keys(pane)).filter(key => key.startsWith('Button tab:'))).toEqual(TABS)
      expect(stage.calls).toEqual(['tab work', 'tab mail', 'tab notes', 'tab permissions', 'tab hooks', 'tab instructions', 'tab team'])
      await pane.unmount()
    }
  })

  test('the tab in view is the one drawn strong, `Rules` with each of its three; every other one and every count is dim', async ($, on) => {
    const stage = stand(on, CREW)
    const pane = await mount($, 'terminal')

    for (const [tab, strong] of [
      ['team', ['tab:team']],
      ['work', ['tab:work']],
      ['mail', ['tab:mail']],
      ['notes', ['tab:notes']],
      ['permissions', ['tab:rules', 'tab:permissions']],
      ['instructions', ['tab:rules', 'tab:instructions']],
      ['hooks', ['tab:rules', 'tab:hooks']],
    ] as const) {
      stage.ui = { ...CLOSED, tab }
      await pane.redraw()

      const seen: string[] = []

      for (const key of (await keys(pane)).filter(one => one.startsWith('Button tab:')).map(one => one.slice('Button '.length))) {
        const [label, count] = await look(pane, key)

        expect(label?.bold).toBe(!(label?.dim ?? false))
        expect(count?.dim ?? true).toBe(true)
        if (label?.bold === true) seen.push(key)
      }

      expect(seen).toEqual([...strong])
    }

    await pane.unmount()
  })

  test('a count is what is open or in force; none, no count', async ($, on) => {
    const stage = stand(on, viewOf({ works: [work({ id: 'W-1', open: false })] }), { tab: 'hooks' })
    const pane = await mount($, 'terminal')

    expect((await picture(pane)).slice(0, 2)).toEqual([`Team  Work  Mail  Notes  Rules${' '.repeat(34)}$8.19 this month`, 'Permissions  Instructions  Hooks'])
    stage.view = { ...CREW, instructions: CREW.instructions.slice(0, 1) }
    await pane.redraw()
    expect(await textOf(pane, 'tab:work')).toBe('Work 3')
    expect(await textOf(pane, 'tab:instructions')).toBe('Instructions 1')
    expect(await textOf(pane, 'tab:hooks')).toBe('Hooks 3')
    await pane.unmount()
  })

  test('what the team spent this month stands flush right beside the tabs: in words where they fit, the sum alone where that fits, else not at all', async ($, on) => {
    await inside($, on, draw => {
      for (const [view, tabs, sum] of [
        [CREW, 'Team  Work 3  Mail  Notes  Rules', '$8.19'],
        [viewOf({ monthUsd: 1234 }), 'Team  Work  Mail  Notes  Rules', '$1.2k'],
        [{ ...CREW, works: Array.from({ length: 12 }, (_, at) => work({ id: `W-${at}` })) }, 'Team  Work 12  Mail  Notes  Rules', '$8.19'],
      ] as const) {
        for (let columns = 12; columns <= 100; columns++) {
          const lines = laid(draw(view, { tab: 'mail' }, columns, 40), columns)
          const said = [`${sum} this month`, sum].find(one => tabs.length + 2 + one.length <= columns)
          const first = lines[0] ?? ''

          if (said === undefined) expect(lines.slice(0, lines.findIndex(line => line.trim() === '')).join(' ')).not.toContain('$')
          else expect(first).toBe(tabs + ' '.repeat(columns - tabs.length - said.length) + said)
        }
      }
    })
  })

  test('a pane too narrow for the tabs has them in more lines, whole; the list has that many lines less', async ($, on) => {
    await inside($, on, draw => {
      expect(laid(draw(CREW, { tab: 'hooks' }, 20, 40), 20).slice(0, 6).map(line => line.trimEnd())).toEqual(['Team  Work 3  Mail', 'Notes  Rules', 'Permissions', 'Instructions 3', 'Hooks 3', ''])

      // 8 lines of work, 9 for the details, and the tabs in 2 lines instead of 1.
      const lines = (height: number): number => rowsOf(draw(CREW, { tab: 'work' }, 24, height), 'work').flatMap(row => row.text.split('\n')).length

      expect([lines(19), lines(20)]).toEqual([5, 8])
    })
  })
})

describe('where the details stand', () => {
  test('from 84 columns beside the list, which has 42 cells then, with four between them; under it in a narrower pane', async ($, on) => {
    expect([SIDE, LEFT]).toEqual([84, 42])

    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        for (const columns of [84, 85, 120, 200]) {
          const tree = draw(CREW, open, columns, 45)
          const lines = laid(tree, columns)
          const top = lines.findIndex(line => line.trim() === '') + 1

          expect(rowsOf(tree, key).every(row => row.text.split('\n').every(line => cells(line) === LEFT))).toBe(true)
          // The title of the details stands beside the first row.
          expect(lines[top]?.slice(LEFT, LEFT + 4)).toBe('    ')
          expect(lines[top]?.slice(LEFT + 4)).toMatch(/^\S.* ×/)
          expect(lines.some(line => PART.test(line))).toBe(false)
        }

        const tree = draw(CREW, open, 83, 60)
        const lines = laid(tree, 83)
        const part = lines.findIndex(line => PART.test(line))

        expect(rowsOf(tree, key).every(row => row.text.split('\n').every(line => cells(line) === 83))).toBe(true)
        expect(cells(lines[part] ?? '')).toBe(83)
        expect(lines[part + 1]).toMatch(/^\S.* ×/)
      }
    })
  })

  test('with nothing open the list has the whole width of a wide pane; the permissions, whose rows would then take fewer lines, keep theirs', async ($, on) => {
    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        const tree = draw(CREW, { tab: open.tab ?? 'team' }, 120, 45)
        const width = open.tab === 'permissions' ? LEFT : 120

        expect(rowsOf(tree, key).every(row => row.text.split('\n').every(line => cells(line) === width))).toBe(true)
        expect(nodes(tree, 'Button').filter(node => String(node.props.key).startsWith('title:'))).toEqual([])
      }
    })
  })

  test('no row moves when one opens beside the list either: each takes the same lines at the same height', async ($, on) => {
    const team = { ...CREW, rights: Array.from({ length: 9 }, (_, at) => ({ ...(CREW.rights[0] as RightsRow), name: at === 0 ? 'orders' : `member-${at}` })) }

    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        for (const columns of [84, 100, 200]) {
          for (const rows of [16, 24, 45]) {
            const places = (tree: unknown): [string, number, number][] => {
              const lines = laid(tree, columns)

              return rowsOf(tree, key).map(row => {
                const all = row.text.split('\n')

                return [row.key, lines.findIndex(line => line.startsWith((all[0] ?? '').slice(0, 12))), all.length]
              })
            }

            expect(places(draw(team, open, columns, rows))).toEqual(places(draw(team, { tab: open.tab ?? 'team' }, columns, rows)))
          }
        }
      }
    })
  })

  test('what the list leaves for the details: two fifths of the lines, 8 at least and 12 at most', async ($, on) => {
    await inside($, on, draw => {
      // A list of one line for each item, which stands in two each where that fits: how many items fit in two lines says how many lines it was given.
      const given = (rows: number): number => {
        for (let count = 40; count > 0; count -= 1) {
          const works = Array.from({ length: count }, (_, at) => work({ id: `W-${at + 1}` }))
          const drawn = rowsOf(draw({ ...CREW, works }, { tab: 'work' }, 60, rows), 'work')

          if (drawn.every(row => row.text.split('\n').length === 2)) return count * 2
        }

        return 0
      }

      // The tabs take 2 lines, and one parts the list from the details.
      for (const [rows, details] of [[22, 8], [24, 8], [27, 10], [32, 12], [45, 12]] as const) expect(given(rows)).toBe(2 * Math.floor((rows - 3 - details) / 2))
    })
  })

  test('under the list the details scroll by themselves, and nothing but them; the list above stays', async ($, on) => {
    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        const [box, ...more] = scrolling(draw(CREW, open, 48, 45))

        expect(more).toEqual([])
        expect(nodes(box, 'Button').filter(node => String(node.props.key).startsWith('title:'))).toHaveLength(1)
        expect(rowsOf(box, key)).toEqual([])
        expect(scrolling(draw(CREW, { tab: open.tab ?? 'team' }, 48, 45))).toEqual([])
      }
    })
  })

  test('a pane too low for the list and eight lines of details has them in the list, right under the open row', async ($, on) => {
    await inside($, on, draw => {
      // Five rows of work, the tabs with their empty line, the line that parts, and eight lines.
      for (const [rows, both] of [[15, false], [16, true]] as const) {
        const tree = draw(CREW, { tab: 'work', work: 'W-10' }, 48, rows)
        const lines = laid(tree, 48)

        expect(lines.some(line => PART.test(line))).toBe(both)
        expect(scrolling(tree)).toHaveLength(both ? 1 : 0)

        // Under the list three other rows and the line that parts stand between; in it only the second line of its own row.
        const row = lines.findIndex(line => line.startsWith('W-10 invoices'))
        const title = lines.findIndex(line => line.startsWith('W-10 ×'))

        expect(title - row).toBe(both ? 5 : 2)
        expect(lines.findIndex(line => line.startsWith('W-1 ')) > title).toBe(!both)
      }
    })
  })

  test('no row moves when one opens, below 84 columns at any height: the same rows, the same lines; in a low pane those above the open one', async ($, on) => {
    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        for (const columns of [12, 24, 36, 48, 64, 83]) {
          for (const rows of [8, 16, 24, 45]) {
            const closed = draw(CREW, { tab: open.tab ?? 'team' }, columns, rows)
            const opened = draw(CREW, open, columns, rows)

            expect(rowsOf(opened, key)).toEqual(rowsOf(closed, key))

            // Up to the line that parts, or up to the title in the list, both are one and the same.
            const lines = laid(opened, columns)
            const end = lines.findIndex(line => PART.test(line) || / ×/.test(line))

            expect(end).toBeGreaterThan(2)
            expect(lines.slice(0, end)).toEqual(laid(closed, columns).slice(0, end))
          }
        }
      }
    })
  })

  test('at a height where the list and twelve lines of details fit, a drawing with nothing open is never taller than the pane', async ($, on) => {
    await inside($, on, draw => {
      for (const tab of ['work', 'mail', 'permissions', 'instructions', 'hooks'] as const) {
        for (const columns of [30, 48, 100]) {
          for (const rows of HEIGHTS.filter(one => one >= 24)) expect(laid(draw(CREW, { tab }, columns, rows), columns).length).toBeLessThanOrEqual(rows)
        }
      }
    })
  })

  test('something that is gone is not open: no line that parts, no title', async ($, on) => {
    await inside($, on, draw => {
      for (const at of [{ tab: 'work', work: 'W-99' }, { tab: 'permissions', member: 'gone' }, { tab: 'instructions', instruction: 99 }, { tab: 'hooks', hook: 99 }] as const) {
        for (const columns of [48, 100]) expect(laid(draw(CREW, at, columns, 45), columns)).toEqual(laid(draw(CREW, { tab: at.tab }, columns, 45), columns))
      }
    })
  })
})

describe('the newest mail beside the team', () => {
  const many = { ...CREW, mail: Array.from({ length: 40 }, (_, at) => mail({ id: `o${at}`, ts: AT + at * 60_000, first: `note ${at}` })) }

  test('from 84 columns while nobody is open: `Mail`, an empty line, and the newest, as many as the pane has room for in one piece', async ($, on) => {
    await inside($, on, draw => {
      for (const rows of [12, 13, 24, 60, 100]) {
        const beside = laid(draw(many, { tab: 'team' }, 100, rows), 100).slice(2).map(line => line.slice(LEFT + 4).trimEnd())

        expect(beside.slice(0, 4)).toEqual(['Mail', '', '07:44 orders → manager  tell', '      note 39'])
        expect(beside.filter(line => line.includes('orders → manager'))).toHaveLength(Math.min(40, Math.floor((rows - 4) / 2)))
        expect(beside.filter(line => line.startsWith('      note'))).toHaveLength(Math.min(40, Math.floor((rows - 4) / 2)))
      }

      expect(laid(draw(many, { tab: 'team' }, 83, 60), 83).join('\n')).not.toContain('orders → manager')
    })
  })

  test('no mail: one short line there', async ($, on) => {
    await inside($, on, draw => {
      expect(laid(draw({ ...CREW, mail: [] }, { tab: 'team' }, 100, 40), 100).slice(2, 5).map(line => line.slice(LEFT + 4).trimEnd())).toEqual(['Mail', '', 'no mail'])
    })
  })
})

describe('the room', () => {
  test('a pane the surface has not measured is drawn 40 wide and 40 high; a width with a fraction is floored, and 12 is the least', async ($, on) => {
    await inside($, on, draw => {
      for (const [columns, width] of [[0, 40], [-3, 40], [NaN, 40], [45.7, 45], [5, 12]] as const) expect(nodes(draw(CREW, { tab: 'work' }, columns, 40))[0]?.props.width).toBe(width)

      for (const rows of [0, -1, NaN]) expect(laid(draw(CREW, { tab: 'work' }, 48, rows), 48)).toEqual(laid(draw(CREW, { tab: 'work' }, 48, 40), 48))
    })
  })

  for (const { open } of [...PLACES, { open: { tab: 'mail' as const } }]) {
    test(`${open.tab ?? ''}: at every width from 12 to 200 no line is wider than the pane, and every button has a key of its own`, async ($, on) => {
      await inside($, on, draw => {
        for (let columns = 12; columns <= 200; columns++) expect([columns, ...wrong(draw(CREW, open, columns, 45), columns)]).toEqual([columns])
      })
    })
  }

  test('nor at any height, in a session that only looks too', async ($, on) => {
    await inside($, on, draw => {
      for (const { open } of PLACES) {
        for (const rows of HEIGHTS) {
          for (const [columns, viewOnly] of [[12, false], [48, false], [48, true], [100, true]] as const) expect(wrong(draw(CREW, open, columns, rows, { viewOnly }), columns)).toEqual([])
        }
      }
    })
  })

  test('a reason of any kind is one line at every width', async ($, on) => {
    await inside($, on, draw => {
      for (const text of ODD.filter(one => one.trim() !== '')) {
        for (const columns of WIDTHS) {
          const lines = laid(draw({ ...CREW, halted: `${text} ${text}` }, { tab: 'mail' }, columns, 40), columns)

          expect(lines).toHaveLength(1)
          expect(cells(lines[0] ?? '')).toBeLessThanOrEqual(columns)
        }
      }
    })
  })

  test('the tree draws on every surface', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'work', work: 'W-3' })

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      for (const columns of [48, 100]) {
        const pane = await mount($, surface, columns)

        expect((await pane.drawn()).type).toBe('Box')
        expect(await pressable(pane)).toContain('title:work:W-3')
        await pane.unmount()
      }
    }

    expect(stage.calls).toEqual([])
  })
})

describe('a session that only looks', () => {
  test('nothing in any tab can be pressed but tabs, rows and the title of what is open', async ($, on) => {
    await inside($, on, draw => {
      for (const { open, key } of PLACES) {
        for (const columns of [48, 100]) {
          const tree = draw({ ...CREW, rights: [...CREW.rights, rightsRow({ name: 'docs' })] }, open, columns, 45, { viewOnly: true })

          expect(nodes(tree).filter(node => node.type === 'Select' || node.type === 'Input')).toEqual([])
          expect(nodes(tree, 'Button').map(node => String(node.props.key)).filter(one => !one.startsWith('tab:') && !one.startsWith(`${key}:`) && !one.startsWith(`title:${key}:`))).toEqual([])
          expect(nodes(tree, 'Button').filter(node => String(node.props.key).startsWith('title:'))).toHaveLength(1)
        }
      }
    })
  })
})

test('beside the team no mail is left out between two that are drawn, and each has the whole room there', async ($, on) => {
  const long = 'one two three four five six seven eight nine ten eleven'
  const view = { ...CREW, mail: [mail({ id: 'a', first: 'the oldest' }), mail({ id: 'b', ts: AT + 60_000, first: long }), mail({ id: 'c', ts: AT + 120_000, first: 'the newest' })] }

  await inside($, on, draw => {
    const beside = (rows: number): string[] => laid(draw(view, { tab: 'team' }, 100, rows), 100).slice(4).map(line => line.slice(LEFT + 4).trimEnd()).filter(line => line !== '')

    // 54 cells: the long one takes two lines under its head.
    expect(beside(40).slice(2, 5)).toEqual(['07:06 orders → manager  tell', '      one two three four five six seven eight nine ten', '      eleven'])
    // Room for the newest and two lines more: the second does not fit, so the oldest is not drawn either.
    expect(beside(8)).toEqual(['07:07 orders → manager  tell', '      the newest'])
  })
})

test('under `Rules` the second line of tabs counts too: the list stands closer as soon as it would take a line of the details', async ($, on) => {
  await inside($, on, draw => {
    // Eight lines when roomy, three for the tabs, 9 kept for the details.
    const lines = (rows: number): number => rowsOf(draw(CREW, { tab: 'permissions' }, 80, rows), 'rights').flatMap(row => row.text.split('\n')).length

    expect([lines(19), lines(20)]).toEqual([3, 8])
  })
})
