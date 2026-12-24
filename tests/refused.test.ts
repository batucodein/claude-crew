import { describe, expect, test } from 'claude-code/testing'

import { allowed, startRights } from '../src/core/permissions'
import type { Rights } from '../src/core/permissions'
import { MAX_REFUSED_LINES, MAX_REFUSED_ROWS, REFUSED_MS, foldRefused, hasNeed, refusedLineOf, refusedLines, withRefused } from '../src/core/refused'
import { officePaths } from '../src/io/office'
import { appendRefused, readRefused } from '../src/io/refused'
import { fakeSys } from './helpers/fakesys'

const NOW = Date.UTC(2026, 11, 23, 12, 0)
const rights = (over: Partial<Rights> = {}): Rights => ({ ...startRights('service'), ...over })

describe('a line of what was refused', () => {
  test('a permission, a name behind its kind, or Claude Code’s own check; anything else is no line', () => {
    expect(refusedLineOf({ at: 5, need: 'pr', what: 'gh pr create' })).toEqual({ at: 5, need: 'pr', what: 'gh pr create' })
    for (const need of ['skill:manual:ux', 'mcp:claude.ai Gmail', 'plugin:x', 'claude']) expect(refusedLineOf({ at: 5, need, what: '' })?.need).toBe(need)
    // A call can bear any name, and one line of it would offer all of them for one press.
    for (const every of ['skill:*', 'mcp:*', 'plugin:*']) expect(refusedLineOf({ at: 5, need: every, what: '' })).toBeUndefined()
    for (const none of [null, 7, {}, { at: 5, need: 'fly' }, { at: 'x', need: 'pr' }, { at: -1, need: 'pr' }, { at: Number.NaN, need: 'pr' }, { at: 5, need: `skill:${'x'.repeat(300)}` }]) expect(refusedLineOf(none)).toBeUndefined()
    // The file is another session's: one line, cut.
    expect(refusedLineOf({ at: 5, need: 'pr', what: `a\nb${'c'.repeat(200)}` })?.what).toMatch(/^a bc{40,}/)
    expect(refusedLineOf({ at: 5, need: 'pr', what: 'x'.repeat(500) })?.what.length).toBeLessThanOrEqual(80)
  })

  test('the file keeps its newest lines and drops what is none', () => {
    let text = 'rubbish\n{"at":1,"need":"pr","what":"gh pr create"}\n'

    for (let at = 2; at < 80; at++) text = withRefused(text, { at, need: 'merge', what: 'gh pr merge' })

    const lines = refusedLines(text)

    expect(lines).toHaveLength(MAX_REFUSED_LINES)
    expect(lines.at(-1)?.at).toBe(79)
    expect(refusedLines(undefined)).toEqual([])
  })
})

describe('the rows of the books', () => {
  test('one for each need, counted, newest first, at most eight', () => {
    const rows = foldRefused([], [{ at: NOW - 30, need: 'pr', what: 'gh pr create' }, { at: NOW - 20, need: 'merge', what: 'gh pr merge 12' }, { at: NOW - 10, need: 'pr', what: 'gh pr edit' }], rights(), NOW)

    expect(rows).toEqual([{ need: 'pr', what: 'gh pr edit', n: 2, at: NOW - 10 }, { need: 'merge', what: 'gh pr merge 12', n: 1, at: NOW - 20 }])
    expect(foldRefused(rows, [{ at: NOW, need: 'merge', what: '' }], rights(), NOW)[0]).toEqual({ need: 'merge', what: 'gh pr merge 12', n: 2, at: NOW })

    const many = Array.from({ length: 20 }, (_, at) => ({ at: NOW - at, need: `skill:s${at}`, what: '' }))

    expect(foldRefused([], many, rights(), NOW).map(row => row.need)).toEqual(many.slice(0, MAX_REFUSED_ROWS).map(line => line.need))
  })

  test('a row goes when the thing is given, and after fourteen days; a time that is still to come is now', () => {
    const rows = foldRefused([], [{ at: NOW, need: 'pr', what: '' }, { at: NOW, need: 'skill:ux', what: '' }], rights(), NOW)

    expect(foldRefused(rows, [], allowed(rights(), [{ kind: 'may', id: 'pr' }]).rights, NOW).map(row => row.need)).toEqual(['skill:ux'])
    expect(foldRefused(rows, [], rights({ skills: ['*'] }), NOW).map(row => row.need)).toEqual(['pr'])
    expect(foldRefused(rows, [], rights(), NOW + REFUSED_MS)).toEqual([])
    expect(foldRefused([], [{ at: NOW * 2, need: 'pr', what: '' }], rights(), NOW)[0]?.at).toBe(NOW)
    expect(hasNeed(rights({ plugins: ['manual@market'] }), 'plugin:manual')).toBe(true)
    expect(hasNeed(rights({ plugins: ['manual@market'] }), 'skill:manual:ux')).toBe(true)
    expect(hasNeed(rights(), 'claude')).toBe(false)
  })
})

describe('the files', () => {
  const OFFICE = '/office'

  test('written by the member’s session, read by the office once per change', async () => {
    const sys = fakeSys()

    await appendRefused(sys, OFFICE, 'orders', { at: 1, need: 'pr', what: 'gh pr create' })
    await appendRefused(sys, OFFICE, 'orders', { at: 2, need: 'merge', what: 'gh pr merge' })

    const first = await readRefused(sys, OFFICE, ['orders', 'payments'], {})

    expect(first.lines).toEqual({ orders: [{ at: 1, need: 'pr', what: 'gh pr create' }, { at: 2, need: 'merge', what: 'gh pr merge' }] })
    expect((await readRefused(sys, OFFICE, ['orders', 'payments'], first.seen)).lines).toEqual({})
  })

  test('a file that is too large to be Crew’s own is not read', async () => {
    const sys = fakeSys()

    await sys.write(officePaths(OFFICE).refused('orders'), 'x'.repeat(200_001))
    expect((await readRefused(sys, OFFICE, ['orders'], {})).lines).toEqual({})
  })
})
