import { describe, expect } from 'claude-code/testing'

import type { GearRow, RightsRow } from '../src/core/types'
import { GEAR_PAGE } from '../src/ui/permissions'
import { keptFirst } from '../src/ui/rights'
import { AT, BY, CREW, GIVEN, ODD, SURFACES, WIDTHS, below, cells, details, inside, keys, laid, listed, look, mount, nodes, pressable, rightsRow, runsIn, stand, test, textOf, viewOf, wrong } from './helpers/pane-lists'
import type { Draw, Pane } from './helpers/pane-lists'

const IDS = ['edit', 'run', 'push', 'push-any', 'read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin', 'web', 'agents', 'settings']
const ROWS = ['rights:orders', 'rights:payments', 'rights:notes']
const OPEN = { tab: 'permissions', member: 'orders' } as const
/** A pane as low as this has no room for the list and the details of so many lines, but scrolls. */
const TALL = 80

const owned = (kind: GearRow['kind'], name: string, from: GearRow['from'] = 'yours', of?: string): GearRow => ({ kind, name, from, ...(of === undefined ? {} : { of }) })

/** Members with short names, some of which were refused something. */
function members(count: number): RightsRow[] {
  return Array.from({ length: count }, (_, at) => rightsRow({ name: `member-${String(at + 1).padStart(2, '0')}`, ...(at % 10 === 3 ? { refused: [{ need: 'merge', what: '', n: 1, at: AT }] } : {}) }))
}

/** The names of an open member, top to bottom. */
async function names(pane: Pane): Promise<string[]> {
  return (await pressable(pane)).flatMap(key => (/^right:orders:(skill|mcp|plugin):/.test(key) ? [key.slice('right:orders:'.length)] : []))
}

describe('the list', () => {
  test('roomy: what a member may do and where its repository lies; under it what is assigned, what waits for its next start, what it was refused, in one row that can be pressed', async ($, on) => {
    stand(on, CREW, { tab: 'permissions' })

    for (const surface of SURFACES) {
      const pane = await mount($, surface)

      expect(await below(pane)).toEqual([
        `orders    edit · run · push · read-remote · pr${' '.repeat(28)}GitHub`,
        '  Skills     manual:wording · products-manual',
        '  MCP        claude.ai Gmail · github',
        '  Plugins    manual',
        '  Next start push, mcp github',
        '  Refused    merge 2×, skill ux 1×, claude 3×',
        `payments  edit · run${' '.repeat(48)}Azure DevOps`,
        'notes     nothing',
      ])
      expect(await pressable(pane)).toEqual(ROWS)

      // What needs the boss stands in the colour the pane has for it, and no name is grey.
      const runs = await look(pane, 'rights:orders')

      expect(runs.filter(run => run.color !== undefined).map(run => [run.text.trim(), run.color, run.dim])).toEqual([['merge 2×, skill ux 1×, claude 3×', 'warning', false]])
      expect(runs.filter(run => run.bold).map(run => run.text.trim())).toEqual(['orders'])
      expect(runs.filter(run => run.dim).map(run => run.text.trim()).filter(text => text !== '·')).toEqual(['GitHub', 'Skills', 'MCP', 'Plugins', 'Next start', 'Refused'])
      await pane.unmount()
    }
  })

  test('30 cells, roomy: what does not fit goes on in the next line, so no permission and no name is cut away; the server gives way', async ($, on) => {
    stand(on, CREW, { tab: 'permissions' })
    const pane = await mount($, 'terminal', 30, 60)

    expect(await below(pane)).toEqual([
      'orders',
      '  edit · run · push',
      '  read-remote · pr',
      '  Skills     manual:wording',
      '             products-manual',
      '  MCP        claude.ai Gmail',
      '             github',
      '  Plugins    manual',
      '  Next start push, mcp github',
      '  Refused    merge 2×,',
      '             skill ux 1×,',
      '             claude 3×',
      'payments  edit · run',
      'notes     nothing',
    ])
    await pane.unmount()
  })

  test('42 cells: the permissions that do not fit stand under the first ones', async ($, on) => {
    stand(on, viewOf({ rights: [{ ...GIVEN, skills: [], servers: [], plugins: [], later: [], refused: [] }] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 42, 60)

    expect(await below(pane)).toEqual(['orders  edit · run · push · read-remote', '        pr'])
    await pane.unmount()
  })

  test('a long name takes two fifths of the row and loses its middle there; the details say it whole', async ($, on) => {
    stand(on, viewOf({ rights: [rightsRow({ name: 'a-member-with-a-long-name', host: 'GitHub' }), rightsRow({ name: 'orders' })] }), { tab: 'permissions', member: 'a-member-with-a-long-name' })
    const pane = await mount($, 'terminal', 46, 60)

    expect(await listed(pane)).toEqual(['a-member-…ong-name  edit · run          GitHub', 'orders              edit · run'])
    expect((await details(pane))[0]).toBe('a-member-with-a-long-name ×')
    await pane.unmount()
  })

  test('a long list of names takes three lines, and says how many more there are; the open member has all of them', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders', skills: Array.from({ length: 200 }, (_, at) => `guide-${at}`) })] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 47, 60)

    expect((await below(pane)).slice(1)).toEqual(['  Skills     guide-0 · guide-1 · guide-2', '             guide-3 · guide-4 · guide-5', '             guide-6 · guide-7 · guide-8 · +191'])
    stage.ui = { ...stage.ui, member: 'orders' }
    await pane.redraw()
    expect((await details(pane)).filter(text => text.startsWith('[x] skill '))).toHaveLength(200)
    await pane.unmount()
  })

  test('closer: one line each, with how many permissions it leaves out, and `refused` flush right in the warning colour', async ($, on) => {
    stand(on, CREW, { tab: 'permissions' })
    // 3 rows of 8 lines in all; the pane keeps 9 lines for the details, and 3 for the tabs.
    const pane = await mount($, 'terminal', 48, 19)

    expect(await below(pane)).toEqual([`orders    edit · run · push · +2${' '.repeat(9)}refused`, 'payments  edit · run', 'notes     nothing'])
    expect((await look(pane, 'rights:orders')).filter(run => run.color !== undefined).map(run => [run.text, run.color])).toEqual([['refused', 'warning']])
    await pane.unmount()
  })

  test('closest: columns of a name and the number of its permissions, filled downwards, two spaces between two of them; who was refused something has that number in the warning colour', async ($, on) => {
    stand(on, viewOf({ rights: members(12) }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 44, 22)

    expect(await below(pane)).toEqual(['member-01  2  member-05  2  member-09  2', 'member-02  2  member-06  2  member-10  2', 'member-03  2  member-07  2  member-11  2', 'member-04  2  member-08  2  member-12  2'])
    expect((await look(pane, 'rights:member-04')).map(run => [run.text, run.color])).toEqual([['member-04  ', undefined], ['2', 'warning']])
    expect(new Set(await pressable(pane)).size).toBe(12)
    await pane.unmount()
  })

  test('closest: long names are cut to 12 cells where that makes a second column, and only there', async ($, on) => {
    const long = Array.from({ length: 12 }, (_, at) => rightsRow({ name: `warehouse-stock-${at + 10}` }))

    stand(on, viewOf({ rights: long }), { tab: 'permissions' })
    const two = await mount($, 'terminal', 36, 22)

    expect((await below(two))[0]).toBe('wareho…ck-10  2  wareho…ck-16  2')
    await two.unmount()

    const whole = await mount($, 'terminal', 44, 22)

    expect((await below(whole))[0]).toBe('warehouse-stock-10  2  warehouse-stock-16  2')
    await whole.unmount()
  })

  test('the list is the same whether a member is open or not, so no row moves when one opens; with 1, 3, 12 and 45 members', async ($, on) => {
    await inside($, on, draw => {
      for (const count of [1, 3, 12, 45]) {
        const view = viewOf({ rights: members(count) })

        for (const columns of [30, 48, 83]) {
          for (const rows of [24, 45]) {
            const list = (member: string): string[] => nodes(draw(view, { tab: 'permissions', member }, columns, rows), 'Button').filter(node => String(node.props.key).startsWith('rights:')).map(node => `${String(node.props.key).replace(/:open$/, '')} ${laid(node).join('\n')}`)

            expect(list('')).toHaveLength(count)
            expect(list('member-01')).toEqual(list(''))
          }
        }
      }
    })
  })

  test('45 members and the details of one stand in one pane of 48 by 45, and a lower one draws the details right under the line of the open one', async ($, on) => {
    await inside($, on, draw => {
      const view = viewOf({ rights: members(45) })
      const lines = laid(draw(view, { tab: 'permissions', member: 'member-02' }, 48, 45), 48)

      // Three lines above the list, 15 for the members in three columns, then the line that parts the details.
      expect(lines.findIndex(line => /^─+$/.test(line))).toBe(18)

      const low = laid(draw(view, { tab: 'permissions', member: 'member-02' }, 48, 20), 48)

      expect(low.findIndex(line => line.startsWith('member-02 ×'))).toBe(low.findIndex(line => line.startsWith('member-02  2')) + 1)
      expect(low.filter(line => /^─+$/.test(line))).toEqual([])
    })
  })

  test('no members, and a member that left: one short line; nothing open', async ($, on) => {
    const stage = stand(on, viewOf(), { tab: 'permissions', member: 'billing', list: 'skill' })
    const pane = await mount($, 'terminal')

    expect(await below(pane)).toEqual(['no members'])
    stage.view = CREW
    await pane.redraw()
    expect(await pressable(pane)).toEqual(ROWS)
    await pane.unmount()
  })
})

describe('the details of a member', () => {
  test('the server, a box for the whole catalog, then for each name it has or was refused, by kind and name, what Claude Code refused, then the three buttons that add', async ($, on) => {
    stand(on, CREW, OPEN)

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80, TALL)

      expect(await details(pane)).toEqual([
        'orders ×',
        '',
        'Server     GitHub',
        '',
        '[x] change files in its own copy',
        '[x] run commands and programs',
        '[x] push its own branches, never with force · from next start',
        '[ ] push to any branch, with force, delete branches, push tags',
        '[x] read pull requests, issues, work items and pipelines',
        '[x] open, change and comment on pull requests',
        '[ ] approve and merge pull requests · refused 2×',
        '[ ] create, change and close issues and work items',
        '[ ] start, stop and repeat pipelines',
        '[ ] publish releases and packages',
        '[ ] change repository settings, secrets and policies, and run what Crew does not',
        '    know',
        "[ ] search the web and read pages with Claude's own tools",
        '    its programs still can',
        '[ ] start helper agents',
        '[ ] load your personal Claude Code settings',
        '',
        '[x] skill manual:wording',
        '[x] skill products-manual',
        '[ ] skill ux · refused 1×',
        '[x] MCP server claude.ai Gmail',
        '[x] MCP server github · from next start',
        '[x] plugin manual',
        "    Claude Code's own check · refused 3× · curl",
        '',
        '[ Add a skill ]',
        '[ Add an MCP server ]',
        '[ Add a plugin ]',
      ])
      expect(await pressable(pane)).toEqual([
        'rights:orders:open',
        'rights:payments',
        'rights:notes',
        'title:rights:orders',
        ...IDS.map(id => `right:orders:${id}`),
        'right:orders:skill:manual:wording',
        'right:orders:skill:products-manual',
        'right:orders:skill:ux',
        'right:orders:mcp:claude.ai Gmail',
        'right:orders:mcp:github',
        'right:orders:plugin:manual@acme-tools-and-packages',
        'add:orders:skill',
        'add:orders:mcp',
        'add:orders:plugin',
      ])
      await pane.unmount()
    }
  })

  test('dim is only what is off, as a button that is drawn at full strength while it has the keyboard; what was refused stands in the warning colour and is not dim', async ($, on) => {
    stand(on, CREW, OPEN)

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80, TALL)
      const boxes = nodes(await pane.drawn(), 'Button').filter(node => String(node.props.key).startsWith('right:orders:'))

      expect(boxes.filter(node => node.props.dimColor === true).map(node => String(node.props.key).slice('right:orders:'.length))).toEqual([...IDS.filter(id => !GIVEN.may.includes(id)), 'skill:ux'])
      // The texts in it have no look of their own, or they would stay dim with the keyboard on them.
      expect(boxes.flatMap(node => nodes(node, 'Text')).filter(node => node.props.dimColor === true)).toEqual([])
      expect((await look(pane, 'right:orders:merge')).map(run => [run.text, run.color, run.dim])).toEqual([['[ ] approve and merge pull requests · ', undefined, true], ['refused 2×', 'warning', false]])
      await pane.unmount()
    }
  })

  test('30 cells: a line goes on under itself, so no word of a label and nothing that is said of it is lost', async ($, on) => {
    stand(on, viewOf({ rights: [{ ...GIVEN, host: 'Azure DevOps' }] }), OPEN)
    const pane = await mount($, 'terminal', 30, TALL)

    expect((await details(pane)).slice(2)).toEqual([
      'Server     Azure DevOps',
      '',
      ...['[x] change files in its own', '    copy', '[x] run commands and programs', '[x] push its own branches,', '    never with force', '    from next start'],
      ...['[ ] push to any branch, with', '    force, delete branches,', '    push tags', '[x] read pull requests,', '    issues, work items and', '    pipelines'],
      ...['[x] open, change and comment', '    on pull requests', '[ ] approve and merge pull', '    requests · refused 2×', '[ ] create, change and close', '    issues and work items'],
      ...['[ ] start, stop and repeat', '    pipelines', '[ ] publish releases and', '    packages', '[ ] change repository', '    settings, secrets and', '    policies, and run what', '    Crew does not know'],
      ...['[ ] search the web and read', "    pages with Claude's own", '    tools', '    its programs still can', '[ ] start helper agents', '[ ] load your personal Claude', '    Code settings'],
      '',
      ...['[x] skill manual:wording', '[x] skill products-manual', '[ ] skill ux · refused 1×', '[x] MCP server claude.ai Gmail', '[x] MCP server github', '    from next start', '[x] plugin manual', "    Claude Code's own check", '    refused 3× · curl'],
      '',
      ...['[ Add a skill ]', '[ Add an MCP server ]', '[ Add a plugin ]'],
    ])
    await pane.unmount()
  })

  test('`its programs still can` stands only where a program can do what is off: not without `run`, not where it is on', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders', may: ['run'] })] }), OPEN)
    const pane = await mount($, 'terminal', 100, TALL)
    const still = async (): Promise<string[]> => nodes(await pane.drawn(), 'Button').filter(node => laid(node).join(' ').includes('its programs still can')).map(node => String(node.props.key))

    expect(await still()).toEqual(['right:orders:edit', 'right:orders:web'])
    stage.view = viewOf({ rights: [rightsRow({ name: 'orders', may: [] })] })
    await pane.redraw()
    expect(await still()).toEqual([])
    stage.view = viewOf({ rights: [rightsRow({ name: 'orders', may: ['edit', 'run', 'web'] })] })
    await pane.redraw()
    expect(await still()).toEqual([])
    await pane.unmount()
  })

  test('a press on a row opens the member, one on the row or on the title closes it; a press on a line says whose and which, the word in one piece', async ($, on) => {
    const stage = stand(on, CREW, { tab: 'permissions' })

    for (const surface of SURFACES) {
      stage.calls = []
      const pane = await mount($, surface, 80, TALL)

      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      await pane.press({ key: 'right:orders:pr', ...BY })
      await pane.press({ key: 'right:orders:merge', ...BY })
      await pane.press({ key: 'right:orders:mcp:claude.ai Gmail', ...BY })
      await pane.press({ key: 'right:orders:skill:ux', ...BY })
      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(ROWS)
      await pane.press({ key: 'rights:payments', ...BY })
      await pane.redraw()
      await pane.press({ key: 'title:rights:payments', ...BY })
      await pane.redraw()
      expect(await pressable(pane)).toEqual(ROWS)
      expect(stage.calls).toEqual(['pickRights orders', 'pressRight orders pr', 'pressRight orders merge', 'pressRight orders mcp:claude.ai Gmail', 'pressRight orders skill:ux', 'pickRights orders', 'pickRights payments', 'pickRights payments'])
      await pane.unmount()
    }
  })

  test('`*` reads `every skill`, in the row and in the details, and there is nothing of that kind to add', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders', skills: ['*'], servers: ['*'], refused: [{ need: 'skill:ux', what: 'ux', n: 1, at: AT }] })] }), { tab: 'permissions' })
    const pane = await mount($, 'terminal', 80, TALL)

    expect((await below(pane)).slice(1, 3)).toEqual(['  Skills     every skill', '  MCP        every MCP server'])
    stage.ui = { ...stage.ui, member: 'orders' }
    await pane.redraw()
    // A refusal from before it had every one is not offered again.
    expect((await details(pane)).slice(-5)).toEqual(['', '[x] every skill', '[x] every MCP server', '', '[ Add a plugin ]'])
    expect(await pane.find({ key: 'right:orders:skill:*' })).toBeDefined()
    await pane.unmount()
  })

  test('a name that is given or taken keeps its line until the entry is opened anew, so the next press hits it again', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['b', 'd'], servers: ['github'], refused: [{ need: 'skill:c', what: 'c', n: 1, at: AT }, { need: 'plugin:a@acme', what: '', n: 1, at: AT }] })
    const stage = stand(on, viewOf({ rights: [had] }), OPEN)

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, member: 'orders', kept: keptFirst(had) }
      const pane = await mount($, surface, 80, TALL)
      const places = await keys(pane)

      // By kind and then by name, whether it is on or off.
      expect(await names(pane)).toEqual(['skill:b', 'skill:c', 'skill:d', 'mcp:github', 'plugin:a@acme'])

      await pane.press({ key: 'right:orders:skill:b', ...BY })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      stage.view = viewOf({ rights: [{ ...had, skills: ['d'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'right:orders:skill:b')).toBe('[ ] skill b')

      // Once it is given, what was refused is no longer in the books: its line stays.
      await pane.press({ key: 'right:orders:skill:c', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['c', 'd'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'right:orders:skill:c')).toBe('[x] skill c')
      expect(await textOf(pane, 'right:orders:plugin:a@acme')).toBe('[ ] plugin a')

      // Closed and opened: what it has, and nothing else.
      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      expect(await names(pane)).toEqual(['skill:c', 'skill:d', 'mcp:github'])
      await pane.unmount()
    }
  })

  test('what is refused while the entry is open stands at its end, so no button above it moves; opened anew, it has its place', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['b', 'd'], servers: ['github'] })
    const stage = stand(on, viewOf({ rights: [had] }), { ...OPEN, list: 'skill' })

    stage.gear = [owned('skill', 'x'), owned('skill', 'y')]

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, member: 'orders', list: 'skill', kept: keptFirst(had) }
      const pane = await mount($, surface, 80, TALL)
      const places = await keys(pane)
      const lines = await details(pane)

      // Its model asks for `a`: by its name it would stand in front of all.
      stage.view = viewOf({ rights: [{ ...had, refused: [{ need: 'skill:a', what: 'a', n: 1, at: AT }] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual([...places, 'Button right:orders:skill:a'])
      expect(await details(pane)).toEqual([...lines, '', '[ ] skill a · refused 1×'])

      // Given there, it stays there.
      await pane.press({ key: 'right:orders:skill:a', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['a', 'b', 'd'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual([...places, 'Button right:orders:skill:a'])
      expect(await textOf(pane, 'right:orders:skill:a')).toBe('[x] skill a')

      await pane.press({ key: 'rights:orders:open', ...BY })
      await pane.redraw()
      await pane.press({ key: 'rights:orders', ...BY })
      await pane.redraw()
      expect(await names(pane)).toEqual(['skill:a', 'skill:b', 'skill:d', 'mcp:github'])
      await pane.unmount()
    }
  })

  test('a session that only looks: the rows open, the boxes are lines of text, and there is nothing to switch or to add', async ($, on) => {
    const stage = stand(on, CREW, { ...OPEN, list: 'skill' })

    stage.viewOnly = true
    stage.gear = [owned('skill', 'alpha')]

    for (const surface of SURFACES) {
      const pane = await mount($, surface, 80, TALL)
      const drawn = await details(pane)

      expect(await pressable(pane)).toEqual(['rights:orders:open', 'rights:payments', 'rights:notes', 'title:rights:orders'])
      expect(drawn).toContain('[x] open, change and comment on pull requests')
      expect(drawn).toContain('[ ] approve and merge pull requests · refused 2×')
      expect(drawn.at(-1)).toBe("    Claude Code's own check · refused 3× · curl")

      // What is off is dim here too, and what was refused is not.
      const runs = runsIn(await pane.drawn())

      expect(runs.filter(run => run.dim).map(run => run.text)).toContain('[ ] approve and merge pull requests · ')
      expect(runs.filter(run => run.dim && run.text.startsWith('[x]'))).toEqual([])
      expect(runs.filter(run => run.text === 'refused 2×').map(run => [run.color, run.dim])).toEqual([['warning', false]])
      await pane.unmount()
    }
  })
})

describe('what can be given', () => {
  test('no list is drawn unasked; `Add a skill` asks for it: `reading` until it is there, then the names by where they come from, without what the member has', async ($, on) => {
    const stage = stand(on, CREW, OPEN)

    for (const surface of SURFACES) {
      stage.ui = { ...stage.ui, list: '', kept: keptFirst(GIVEN) }
      stage.calls = []
      stage.gear = null
      const pane = await mount($, surface, 80, TALL)
      const under = async (): Promise<string[]> => {
        const drawn = await details(pane)

        return drawn.slice(drawn.indexOf('[ Add a skill ]') + 1, drawn.indexOf('[ Add an MCP server ]'))
      }

      expect(await under()).toEqual([])
      await pane.press({ key: 'add:orders:skill', ...BY })
      await pane.redraw()
      expect(await under()).toEqual(['  reading'])

      stage.gear = [
        owned('skill', 'code-review', 'built-in'),
        owned('skill', 'zeta'),
        owned('skill', 'alpha'),
        owned('skill', 'products-manual'),
        // With the plugin `manual`, which it has whole.
        owned('skill', 'manual:critique', 'plugin'),
        owned('skill', 'chats:digest', 'plugin'),
        owned('skill', 'deploy', 'repository', 'orders'),
        owned('skill', 'refund', 'repository', 'payments'),
        // A name that stands in two places is one line.
        owned('skill', 'alpha', 'repository', 'orders'),
        owned('mcp', 'linear'),
      ]
      await pane.redraw()
      // No box: they are names that the member does not have, and none was given or taken yet.
      expect(await under()).toEqual(['  yours', '      alpha', '      zeta', '  repository', '      deploy', '  plugin', '      chats:digest', '  built-in', '      code-review'])

      await pane.press({ key: 'give:orders:skill:chats:digest', ...BY })
      await pane.press({ key: 'add:orders:skill:open', ...BY })
      await pane.redraw()
      expect(await under()).toEqual([])
      expect(stage.calls).toEqual(['pickGear skill', 'pressRight orders skill:chats:digest listed', 'pickGear skill'])

      await pane.press({ key: 'add:orders:plugin', ...BY })
      await pane.redraw()
      expect((await details(pane)).slice(-2)).toEqual(['[ Add a plugin ]', '  none'])
      await pane.unmount()
    }
  })

  test('a name that is given from the list keeps its line there, with a box, and has none above as well; one that was refused keeps both; the pages stay as they are', async ($, on) => {
    const had = rightsRow({ name: 'orders', skills: ['zz'], refused: [{ need: 'skill:s01', what: '', n: 1, at: AT }] })
    const stage = stand(on, viewOf({ rights: [had] }), { ...OPEN, list: 'skill' })

    stage.gear = Array.from({ length: 25 }, (_, at) => owned('skill', `s${String(at).padStart(2, '0')}`))

    for (const surface of SURFACES) {
      stage.view = viewOf({ rights: [had] })
      stage.ui = { ...stage.ui, list: 'skill', page: 0, kept: keptFirst(had) }
      const pane = await mount($, surface, 80, TALL)
      const places = await keys(pane)

      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('    s00')
      await pane.press({ key: 'give:orders:skill:s00', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s00', 'zz'] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('[x] s00')
      expect(await details(pane)).toContain('  [ More ] 1–20 of 25')

      await pane.press({ key: 'give:orders:skill:s01', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s00', 's01', 'zz'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s01')).toBe('[x] s01')
      expect(await textOf(pane, 'right:orders:skill:s01')).toBe('[x] skill s01')

      await pane.press({ key: 'give:orders:skill:s00', ...BY })
      stage.view = viewOf({ rights: [{ ...had, skills: ['s01', 'zz'], refused: [] }] })
      await pane.redraw()
      expect(await keys(pane)).toEqual(places)
      expect(await textOf(pane, 'give:orders:skill:s00')).toBe('[ ] s00')
      // In the list nothing is dim but where the names come from.
      expect(nodes(await pane.drawn(), 'Button').filter(node => String(node.props.key).startsWith('give:') && node.props.dimColor === true)).toEqual([])

      // The list closed: what was given stands above, in its place.
      await pane.press({ key: 'add:orders:skill:open', ...BY })
      await pane.redraw()
      expect(await names(pane)).toEqual(['skill:s01', 'skill:zz'])
      await pane.unmount()
    }
  })

  test('a name that is wider than the pane goes on under itself: two that differ in their last letters are told apart', async ($, on) => {
    const stage = stand(on, viewOf({ rights: [rightsRow({ name: 'orders' })] }), { ...OPEN, list: 'skill' })

    stage.gear = [owned('skill', 'quarterly-financial-report-for-asia'), owned('skill', 'quarterly-financial-report-for-europe')]
    const pane = await mount($, 'terminal', 30, TALL)

    expect(await textOf(pane, 'give:orders:skill:quarterly-financial-report-for-asia')).toBe('    quarterly-financial-repo\n    rt-for-asia')
    expect(await textOf(pane, 'give:orders:skill:quarterly-financial-report-for-europe')).toBe('    quarterly-financial-repo\n    rt-for-europe')
    await pane.unmount()
  })

  test('300 names: at most 20 are drawn at once, with `More` and `Back`, and every one of them can be reached', async ($, on) => {
    const gear = Array.from({ length: 300 }, (_, at) => owned('skill', `s${String(at).padStart(3, '0')}`, at < 150 ? 'yours' : 'built-in'))
    const given = (tree: unknown): string[] => nodes(tree, 'Button').flatMap(node => (String(node.props.key).startsWith('give:') ? [String(node.props.key).slice('give:orders:skill:'.length)] : []))
    const turns = (tree: unknown): string[] => nodes(tree, 'Button').map(node => String(node.props.key)).filter(key => /^(more|back):/.test(key))

    await inside($, on, draw => {
      const seen: string[] = []

      for (let page = 0; page < 15; page++) {
        const tree = draw(CREW, { ...OPEN, list: 'skill', page }, 80, TALL, { gear })

        expect(given(tree)).toHaveLength(GEAR_PAGE)
        expect(laid(tree, 80).map(line => line.trim())).toContain(`${page > 0 ? '[ Back ] ' : ''}${page < 14 ? '[ More ] ' : ''}${page * 20 + 1}–${page * 20 + 20} of 300`)
        expect(turns(tree)).toEqual([...(page > 0 ? [`back:orders:${page}`] : []), ...(page < 14 ? [`more:orders:${page}`] : [])])
        seen.push(...given(tree))
      }

      expect(new Set(seen).size).toBe(300)

      // The list was read again and is shorter: the page before is drawn, not an empty one.
      const shorter = draw(CREW, { ...OPEN, list: 'skill', page: 1 }, 80, TALL, { gear: gear.slice(0, 20) })

      expect(given(shorter)).toHaveLength(20)
      expect(turns(shorter)).toEqual([])
    })
  })

  test('`More` asks for the next page and `Back` for the one before, each with the last page there is', async ($, on) => {
    const stage = stand(on, CREW, { ...OPEN, list: 'skill' })

    stage.gear = Array.from({ length: 50 }, (_, at) => owned('skill', `s${at + 10}`))
    const pane = await mount($, 'terminal', 80, TALL)

    await pane.press({ key: 'more:orders:0', ...BY })
    await pane.redraw()
    await pane.press({ key: 'more:orders:1', ...BY })
    await pane.redraw()
    await pane.press({ key: 'back:orders:2', ...BY })
    await pane.redraw()
    expect(stage.calls).toEqual(['pageGear 1 of 2', 'pageGear 1 of 2', 'pageGear -1 of 2'])
    expect(await pane.find({ key: 'give:orders:skill:s30' })).toBeDefined()
    await pane.unmount()
  })
})

describe('whatever a name holds', () => {
  /** A member that has an odd text as the name of all it has, open, with a list of as many names as need a second page, at every width. */
  const checked = (odd: string, draw: Draw): void => {
    const name = odd.trim() === '' ? 'x' : odd
    const row = rightsRow({ ...GIVEN, skills: [name], servers: [name, 'two'], plugins: [name], later: [`skill:${name}`], refused: [{ need: 'claude', what: odd, n: 12, at: AT }, { need: `mcp:${'y'.repeat(90)}`, what: '', n: 1, at: AT }] })
    const view = viewOf({ rights: [row, rightsRow({ name: 'a-member-with-a-long-name' })] })
    const gear = [owned('skill', `${name} too`), ...Array.from({ length: 21 }, (_, at) => owned('skill', `skill-${at}`))]

    for (const columns of WIDTHS) {
      const tree = draw(view, { ...OPEN, list: 'skill' }, columns, TALL, { gear })

      expect([odd, columns, ...wrong(tree, columns)]).toEqual([odd, columns])

      // The ground of an open row reaches its end on each of its lines, whatever a name is made of.
      for (const one of nodes(tree, 'Button').filter(node => String(node.props.key).startsWith('rights:'))) expect(new Set(laid(one).map(cells)).size).toBe(1)
    }
  }

  for (const nth of [0, 1, 2]) {
    test(`every line of the list and of the details is within its room at every width (${nth + 1} of 3)`, async ($, on) => {
      await inside($, on, draw => {
        for (const odd of ODD.filter((_text, at) => at % 3 === nth)) checked(odd, draw)
      })
    })
  }

  test('45 members in a low pane and in a high one: at every width each of them can be pressed, and nothing is too wide', async ($, on) => {
    const view = viewOf({ rights: members(45) })

    await inside($, on, draw => {
      for (const rows of [8, 45]) {
        for (const columns of WIDTHS) {
          const tree = draw(view, { tab: 'permissions' }, columns, rows)

          expect(wrong(tree, columns)).toEqual([])
          expect(nodes(tree, 'Button').filter(node => String(node.props.key).startsWith('rights:'))).toHaveLength(45)
        }
      }
    })
  })
})

test('closer: a single permission that does not fit is counted too, so a row never looks as if it were all', async ($, on) => {
  await inside($, on, draw => {
    const may: RightsRow['may'] = ['edit', 'run', 'push', 'read-remote', 'pr']
    const view = viewOf({ rights: [rightsRow({ name: 'orders', may, skills: ['a'] }), rightsRow({ name: 'payments' })] })

    for (let columns = 36; columns <= 60; columns++) {
      const row = nodes(draw(view, { tab: 'permissions' }, columns, 5), 'Button').find(node => node.props.key === 'rights:orders')
      const said = laid(row).join('').slice('orders'.length).trim().split(' · ')
      const left = Number(/^\+(\d+)$/.exec(said.at(-1) ?? '')?.[1] ?? 0)

      expect([columns, said.length - (left > 0 ? 1 : 0) + left]).toEqual([columns, may.length])
    }
  })
})
