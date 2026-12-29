// How far a seat is behind, as words (src/core/behind.ts): what a row says of it at a moment, the words of a
// seat's row at any width, the parts of the line `branch` in its details, and the answers of `/crew fetch` and
// `/crew set <name> base=<branch>`, word for word.

import { describe, expect, test } from 'claude-code/testing'

import { BASE_ALONE, FETCH_NOTHING, FETCH_OFF, FETCH_ON, FETCH_USAGE, ROUND_MS, baseAnswer, baseRefusal, baseWords, behindRow, behindSeats, behindWord, branchShort, comparedParts, daysAgo, fetchingText, noAnswer, noBranch, noCopy, onRemotesWords, parseRemotes, remoteWith, rowParts } from '../src/core/behind'
import type { BehindFacts } from '../src/core/behind'
import { addMember, newCrew } from '../src/core/config'
import type { Follows } from '../src/core/fetch'
import type { SeatRow } from '../src/core/types'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
// 09:50 on the machine's own clock, far from midnight.
const AT = new Date(2026, 10, 10, 9, 50).getTime()
const ORIGIN_MAIN: Follows = { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }
const clock = (ts: number): string => `${String(new Date(ts).getHours()).padStart(2, '0')}:${String(new Date(ts).getMinutes()).padStart(2, '0')}`

type Behind = NonNullable<SeatRow['behind']>

function facts(over: Partial<BehindFacts> = {}): BehindFacts {
  return { base: 'main', follows: ORIGIN_MAIN, shallow: false, ...over }
}

function behind(over: Partial<Behind> = {}): Behind {
  return { state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: AT, daysAgo: 0 }, failed: null, ...over }
}

/** What `rowParts` gives, as one text. */
function lineOf(row: Parameters<typeof rowParts>[0], room: number): string {
  const { lead, sign } = rowParts(row, room)

  return lead + sign
}

describe('what a row says of how far its seat is behind', () => {
  test('a target on a remote, fetched by the office 10 minutes ago, with a count: the number, and when it was fetched', () => {
    expect(behindRow(facts({ count: 3, crewAt: AT }), AT + 10 * MINUTE)).toEqual({ state: 'number', count: 3, base: 'main', target: 'origin/main', local: false, remote: 'origin', shallow: false, fetched: { at: AT, daysAgo: 0 }, failed: null })
    expect(behindRow(facts({ count: 0, crewAt: AT }), AT)?.count).toBe(0)
  })

  test('the 25 minutes: at 25 minutes the number still shows, one millisecond later the row says `stale` and holds no number', () => {
    expect(behindRow(facts({ count: 3, crewAt: AT }), AT + 25 * MINUTE)).toMatchObject({ state: 'number', count: 3 })
    expect(behindRow(facts({ count: 3, crewAt: AT }), AT + 25 * MINUTE + 1)).toMatchObject({ state: 'stale', count: null, fetched: { at: AT, daysAgo: 0 } })
  })

  test('the owner’s own fetch counts like the office’s: the later of the two is when the target was fetched', () => {
    expect(behindRow(facts({ count: 3, crewAt: AT - 60 * MINUTE, hisAt: AT }), AT + MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT } })
    expect(behindRow(facts({ count: 3, hisAt: AT }), AT + MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT } })
    expect(behindRow(facts({ count: 3, crewAt: AT, hisAt: AT - 60 * MINUTE }), AT + MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT } })
  })

  test('a time ahead of the clock is left out: his FETCH_HEAD two hours ahead (a disk with another clock, a clock that was set back) does not hide the office’s fetch of a minute ago', () => {
    // Found by the independent check: the later of the two times was taken, and the number read `not fetched` for two hours.
    expect(behindRow(facts({ count: 3, crewAt: AT, hisAt: AT + 120 * MINUTE }), AT + MINUTE)).toMatchObject({ state: 'number', count: 3, fetched: { at: AT, daysAgo: 0 } })
    expect(behindRow(facts({ count: 3, crewAt: AT + 120 * MINUTE, hisAt: AT }), AT + MINUTE)).toMatchObject({ state: 'number', count: 3, fetched: { at: AT } })
    // Alone it is no fetch at all, and no time is shown for it.
    expect(behindRow(facts({ count: 3, hisAt: AT + 120 * MINUTE }), AT + MINUTE)).toMatchObject({ state: 'stale', count: null, fetched: null })
    // When the clock has passed it, it counts as any other time.
    expect(behindRow(facts({ count: 3, crewAt: AT, hisAt: AT + 120 * MINUTE }), AT + 121 * MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT + 120 * MINUTE } })
    // A failure is held against the times that count: the office's fetch failed after its good one, whatever the file's time says.
    expect(behindRow(facts({ count: 3, crewAt: AT, hisAt: AT + 120 * MINUTE, last: { end: 'failed', at: AT + 2 * MINUTE } }), AT + 3 * MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT }, failed: { at: AT + 2 * MINUTE } })
  })

  test('nothing is known of a fetch: `stale`, and neither time', () => {
    expect(behindRow(facts({ count: 3 }), AT)).toMatchObject({ state: 'stale', count: null, fetched: null, failed: null })
  })

  test('fetched, and no count is there: `wait`, with no number', () => {
    expect(behindRow(facts({ crewAt: AT }), AT)).toMatchObject({ state: 'wait', count: null })
  })

  test('the office’s last fetch failed after the last good one: the row holds both times; a good fetch after it takes the failure away', () => {
    expect(behindRow(facts({ count: 3, crewAt: AT, last: { end: 'failed', at: AT + 20 * MINUTE } }), AT + 21 * MINUTE)).toMatchObject({ state: 'number', fetched: { at: AT }, failed: { at: AT + 20 * MINUTE, daysAgo: 0 } })
    expect(behindRow(facts({ last: { end: 'asks', at: AT } }), AT)).toMatchObject({ state: 'stale', fetched: null, failed: { at: AT } })
    // His own fetch came later than the failure: the last fetch was good.
    expect(behindRow(facts({ count: 3, last: { end: 'time', at: AT }, hisAt: AT + MINUTE }), AT + 2 * MINUTE)).toMatchObject({ state: 'number', failed: null, fetched: { at: AT + MINUTE } })

    for (const end of ['failed', 'asks', 'time', 'lock', 'old'] as const) expect(behindRow(facts({ last: { end, at: AT } }), AT)?.failed).toEqual({ at: AT, daysAgo: 0 })
    // A fetch that is not made, one that lost a race and a good one are no failure.
    for (const end of ['skip', 'raced', 'ok'] as const) expect(behindRow(facts({ last: { end, at: AT } }), AT)?.failed).toBeNull()
  })

  test('the branch is gone on its remote: `gone` with the remote’s own name, no number and no time, whatever was fetched', () => {
    const upstream: Follows = { kind: 'remote', upstream: 'refs/remotes/upstream/release/2.5', remote: 'upstream', remoteRef: 'refs/heads/release/2.5', short: 'upstream/release/2.5' }

    expect(behindRow({ base: 'release/2.5', follows: upstream, count: 4, shallow: true, crewAt: AT - MINUTE, hisAt: AT, last: { end: 'gone', at: AT } }, AT)).toEqual({ state: 'gone', count: null, base: 'release/2.5', target: 'upstream/release/2.5', local: false, remote: 'upstream', shallow: false, fetched: null, failed: null })
  })

  test('a base that follows nothing, or another local branch: the target is the base itself, never fetched, and its number always shows', () => {
    const local = { state: 'number', count: 128, base: 'main', target: 'main', local: true, remote: '', shallow: false, fetched: null, failed: null }

    expect(behindRow(facts({ follows: { kind: 'none' }, count: 128 }), AT + 100 * DAY)).toEqual(local)
    expect(behindRow(facts({ follows: { kind: 'local', upstream: 'refs/heads/develop', short: 'develop' }, count: 128 }), AT)).toEqual(local)
    expect(behindRow(facts({ follows: { kind: 'none' } }), AT)).toMatchObject({ state: 'wait', count: null, local: true })
  })

  test('the base names no branch of the repository: `missing`; nothing is known of what it follows: no row at all', () => {
    expect(behindRow({ base: 'release/2.5', follows: { kind: 'missing' }, count: 1, shallow: false }, AT)).toEqual({ state: 'missing', count: null, base: 'release/2.5', target: '', local: false, remote: '', shallow: false, fetched: null, failed: null })
    expect(behindRow({ base: 'main', shallow: false }, AT)).toBeNull()
  })

  test('a shallow clone is named beside a number; a time of an earlier day carries how many days back it lies', () => {
    expect(behindRow(facts({ count: 3, crewAt: AT, shallow: true }), AT)).toMatchObject({ shallow: true })
    expect(behindRow(facts({ crewAt: AT - 3 * DAY }), AT)).toMatchObject({ state: 'stale', fetched: { at: AT - 3 * DAY, daysAgo: 3 } })
  })

  test('days are calendar days of the clock that is named: 23:59 and 00:01 are a day apart, 00:01 and 23:59 of one day are none', () => {
    const midnight = Date.UTC(2026, 10, 10, 0, 0, 0)

    expect(daysAgo(midnight - MINUTE, midnight + MINUTE, 0)).toBe(1)
    expect(daysAgo(midnight + MINUTE, midnight + DAY - MINUTE, 0)).toBe(0)
    // Two hours east of UTC the same two moments are one day.
    expect(daysAgo(midnight - MINUTE, midnight + MINUTE, 120)).toBe(0)
    // A time ahead of the clock is of today.
    expect(daysAgo(midnight + 5 * DAY, midnight, 0)).toBe(0)
  })

  test('a round follows 10 minutes after the last one ended', () => {
    expect(ROUND_MS).toBe(600_000)
  })
})

describe('the seats that are compared with something', () => {
  test('a service member in a copy that was hired on a branch; not a custom member, a member without a copy, or one hired on no branch', () => {
    let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', 0)
    const office = '/home/b/crew/shop'

    for (const input of [
      { name: 'payments', kind: 'service' as const, root: '/code/payments', source: '/code/payments', owns: '', base: 'main' },
      { name: 'catalog', kind: 'service' as const, root: '/code/shop/services/catalog', source: '/code/shop', owns: 'services/catalog', base: 'release/2.5' },
      { name: 'detached', kind: 'service' as const, root: '/code/detached', source: '/code/detached', owns: '', base: '' },
      { name: 'inplace', kind: 'service' as const, root: '/code/inplace' },
      { name: 'minutes', kind: 'custom' as const, root: `${office}/desks/minutes`, job: 'Keep notes.' },
    ]) {
      const made = addMember(crew, { ...input, office, protect: [], home: '/home/b', sessionId: `${input.name.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-000000000000`, now: 0 })

      if ('error' in made) throw new Error(made.error)

      crew = made.crew
    }

    expect(behindSeats(crew)).toEqual([
      { seat: 'payments', folder: `${office}/members/payments/repo`, source: '/code/payments', base: 'main' },
      { seat: 'catalog', folder: `${office}/members/catalog/repo/services/catalog`, source: '/code/shop', base: 'release/2.5' },
    ])
  })
})

describe('how the branch lies, in a seat’s row', () => {
  test('the branch: a branch of the seat’s own as `…/` and the rest, any other name whole, `no branch` on none, nothing when nothing is known', () => {
    expect(branchShort('payments', { branch: 'crew/payments/W-12', commit: '' })).toBe('…/W-12')
    expect(branchShort('payments', { branch: 'crew/orders/W-12', commit: '' })).toBe('crew/orders/W-12')
    expect(branchShort('payments', { branch: 'hotfix/login', commit: '' })).toBe('hotfix/login')
    expect(branchShort('payments', { branch: 'crew/payments/', commit: '' })).toBe('crew/payments/')
    expect(branchShort('payments', { branch: '', commit: '1a2b3c4' })).toBe('no branch')
    expect(branchShort('payments', null)).toBe('')
  })

  test('the number part, word for word', () => {
    expect(behindWord(behind())).toBe('3 behind')
    expect(behindWord(behind({ count: 1 }))).toBe('1 behind')
    expect(behindWord(behind({ count: 0 }))).toBe('up to date')
    expect(behindWord(behind({ state: 'stale', count: null }))).toBe('not fetched')
    expect(behindWord(behind({ state: 'gone', count: null }))).toBe('gone on origin')
    expect(behindWord(behind({ state: 'gone', count: null, remote: 'upstream' }))).toBe('gone on upstream')
    expect(behindWord(behind({ count: 128, local: true, target: 'main', remote: '' }))).toBe('128 behind · local')
    expect(behindWord(behind({ count: 0, local: true, target: 'main', remote: '' }))).toBe('up to date · local')
    expect(behindWord(behind({ state: 'wait', count: null }))).toBe('')
    expect(behindWord(behind({ state: 'missing', count: null, target: '' }))).toBe('')
    expect(behindWord(null)).toBe('')
  })

  const row = (name: string, branch: string | null, over: SeatRow['behind']): Pick<SeatRow, 'name' | 'head' | 'behind'> => ({ name, head: branch === null ? null : { branch, commit: '' }, behind: over })

  test('the branch, ` · `, the number part; the branch alone when there is no number part; nothing when nothing is known', () => {
    expect(lineOf(row('payments', 'crew/payments/W-12', behind()), 44)).toBe('…/W-12 · 3 behind')
    expect(lineOf(row('orders', 'hotfix/login', behind({ count: 0 })), 44)).toBe('hotfix/login · up to date')
    expect(lineOf(row('legacy', 'crew/legacy/_home', null), 44)).toBe('…/_home')
    expect(lineOf(row('legacy', null, null), 44)).toBe('')
    // A repository whose branch is in no file that is read: the number alone.
    expect(lineOf(row('tables', null, behind()), 44)).toBe('3 behind')
  })

  test('too wide: the name is cut at its start behind `… `, down to 8 characters of it; the line is never wider than its room', () => {
    const long = row('catalog', 'feature/PAY-1482-refund-partial-captures', behind({ count: 128, local: true, target: 'main', remote: '' }))

    expect(lineOf(long, 61)).toBe('feature/PAY-1482-refund-partial-captures · 128 behind · local')
    expect(lineOf(long, 60)).toBe('… ture/PAY-1482-refund-partial-captures · 128 behind · local')
    expect(lineOf(long, 32)).toBe('… -captures · 128 behind · local')
    // 8 characters of the name, the mark, ` · ` and the number part: 31 cells is the least that holds them.
    expect(lineOf(long, 31)).toBe('… captures · 128 behind · local')
    for (let room = 10; room <= 70; room++) expect(lineOf(long, room).length).toBeLessThanOrEqual(room)
  })

  test('still too wide: the number part leaves, ` · local` with it, and the name gets back what then fits', () => {
    const long = row('catalog', 'feature/PAY-1482-refund-partial-captures', behind({ count: 128, local: true, target: 'main', remote: '' }))

    expect(lineOf(long, 30)).toBe('… 1482-refund-partial-captures')
    expect(lineOf(long, 30)).not.toContain('local')
    expect(lineOf(long, 10)).toBe('… captures')
  })

  test('a name written `…/` and the rest is cut like any other, and then starts with `… `', () => {
    const own = row('billing', 'crew/billing/PAY-1482-refund-partial-captures', behind({ state: 'stale', count: null }))

    expect(lineOf(own, 78)).toBe('…/PAY-1482-refund-partial-captures · not fetched')
    expect(lineOf(own, 32)).toBe('… partial-captures · not fetched')
  })

  test('a short name is never cut to make room: where it does not fit beside the number part, the number part leaves', () => {
    const short = row('payments', 'crew/payments/W-12', behind({ count: 128, local: true, target: 'main', remote: '' }))

    expect(lineOf(short, 27)).toBe('…/W-12 · 128 behind · local')
    expect(lineOf(short, 26)).toBe('…/W-12')
  })
})

describe('the same with the sign of the seat’s core at its end (step 7, part B)', () => {
  type Core = NonNullable<SeatRow['core']>

  const core = (over: Partial<Core> = {}): Core => ({ state: 'behind', count: 2, target: 'origin/main', local: false, sign: 'core behind', warn: true, line: '2 commits behind origin/main', offer: 'sync', ask: null, ...over })
  const row = (name: string, branch: string | null, over: SeatRow['behind'], sign: SeatRow['core']): Pick<SeatRow, 'name' | 'head' | 'behind' | 'core'> => ({ name, head: branch === null ? null : { branch, commit: '' }, behind: over, core: sign })
  const unchecked = core({ state: 'unchecked', count: null, sign: 'core ?', line: 'never checked' })
  const ordered = core({ state: 'ordered', count: null, sign: 'sync ordered', warn: false, line: 'sync ordered', offer: 'no sync' })
  const syncing = core({ state: 'syncing', count: null, sign: 'syncing', warn: false, line: 'syncing', offer: null })
  // A branch with a long name, so that every step of what gives way can be seen.
  const LONG = 'crew/payments/W-12-add-refund-captures'

  test('the sign stands last, behind the number part: `core behind`, `core ?`, `sync ordered`, `syncing`', () => {
    expect(lineOf(row('payments', 'crew/payments/W-12', behind(), core()), 44)).toBe('…/W-12 · 3 behind · core behind')
    expect(lineOf(row('payments', 'crew/payments/W-12', behind(), unchecked), 44)).toBe('…/W-12 · 3 behind · core ?')
    expect(lineOf(row('payments', 'crew/payments/W-12', behind({ count: 0 }), ordered), 44)).toBe('…/W-12 · up to date · sync ordered')
    expect(lineOf(row('payments', 'crew/payments/W-12', behind(), syncing), 44)).toBe('…/W-12 · 3 behind · syncing')
    // No number part (the count is not there): the sign stands directly behind the branch.
    expect(lineOf(row('payments', 'crew/payments/W-12', behind({ state: 'wait', count: null }), unchecked), 44)).toBe('…/W-12 · core ?')
  })

  test('the line as the two texts it is drawn in: the sign is a text of its own, and `warn` says which signs stand in the warning colour', () => {
    expect(rowParts(row('payments', 'crew/payments/W-12', behind(), core()), 44)).toEqual({ lead: '…/W-12 · 3 behind · ', sign: 'core behind', warn: true })
    expect(rowParts(row('payments', 'crew/payments/W-12', behind(), unchecked), 44)).toEqual({ lead: '…/W-12 · 3 behind · ', sign: 'core ?', warn: true })
    expect(rowParts(row('payments', 'crew/payments/W-12', behind(), ordered), 44)).toEqual({ lead: '…/W-12 · 3 behind · ', sign: 'sync ordered', warn: false })
    expect(rowParts(row('payments', 'crew/payments/W-12', behind(), syncing), 44)).toEqual({ lead: '…/W-12 · 3 behind · ', sign: 'syncing', warn: false })
    expect(rowParts(row('payments', 'crew/payments/W-12', behind({ state: 'wait', count: null }), core()), 44)).toEqual({ lead: '…/W-12 · ', sign: 'core behind', warn: true })
  })

  test('a core with no sign (up to date, not known) and a seat with no core leave the line as it was', () => {
    const current = core({ state: 'current', count: null, sign: '', warn: false, line: 'up to date', offer: null })
    const unknown = core({ state: 'unknown', count: null, sign: '', warn: false, line: 'not known', offer: null })

    for (const sign of [current, unknown, null]) {
      expect(rowParts(row('payments', 'crew/payments/W-12', behind(), sign), 44)).toEqual({ lead: '…/W-12 · 3 behind', sign: '', warn: false })
      expect(rowParts(row('legacy', 'crew/legacy/_home', null, sign), 44)).toEqual({ lead: '…/_home', sign: '', warn: false })
      expect(rowParts(row('legacy', null, null, sign), 44)).toEqual({ lead: '', sign: '', warn: false })
    }
  })

  test('the rules’ own example: 34 columns (32 cells under the name) keep the sign and give up the number, 40 columns (38 cells) keep both', () => {
    const far = row('payments', LONG, behind(), core())

    expect(lineOf(far, 32)).toBe('… -refund-captures · core behind')
    expect(lineOf(far, 38)).toBe('… nd-captures · 3 behind · core behind')
  })

  test('too wide, step by step: the name is cut down to 8 characters; then the number part leaves and the name gets back what fits beside the sign; then the name leaves, and the sign stands alone while it fits', () => {
    const far = row('payments', LONG, behind(), core())

    expect(lineOf(far, 51)).toBe('…/W-12-add-refund-captures · 3 behind · core behind')
    expect(lineOf(far, 50)).toBe('… -12-add-refund-captures · 3 behind · core behind')
    // 8 characters of the name, the mark, the number part and the sign: 35 cells is the least that holds them.
    expect(lineOf(far, 35)).toBe('… captures · 3 behind · core behind')
    expect(rowParts(far, 34)).toEqual({ lead: '… dd-refund-captures · ', sign: 'core behind', warn: true })
    // 8 characters of the name, the mark and the sign: 24 cells is the least that holds them.
    expect(lineOf(far, 24)).toBe('… captures · core behind')
    expect(rowParts(far, 23)).toEqual({ lead: '', sign: 'core behind', warn: true })
    expect(rowParts(far, 11)).toEqual({ lead: '', sign: 'core behind', warn: true })
    expect(lineOf(far, 10)).toBe('… captures')

    for (let room = 10; room <= 80; room++) {
      expect(lineOf(far, room).length).toBeLessThanOrEqual(room)
    }
  })

  test('what leaves with the number part: `not fetched`, `gone on origin`, and ` · local`', () => {
    const stale = row('billing', 'crew/billing/PAY-1482-refund-partial-captures', behind({ state: 'stale', count: null }), unchecked)
    const local = row('catalog', 'feature/PAY-1482-refund-partial-captures', behind({ count: 128, local: true, target: 'main', remote: '' }), core())
    const gone = row('search', 'crew/search/W-7', behind({ state: 'gone', count: null }), core())

    expect(lineOf(stale, 57)).toBe('…/PAY-1482-refund-partial-captures · not fetched · core ?')
    expect(lineOf(stale, 33)).toBe('… captures · not fetched · core ?')
    expect(lineOf(stale, 32)).toBe('… fund-partial-captures · core ?')

    expect(lineOf(local, 46)).toBe('… -captures · 128 behind · local · core behind')
    expect(lineOf(local, 44)).toBe('… 1482-refund-partial-captures · core behind')
    expect(lineOf(local, 44)).not.toContain('local')

    // A short name is never cut to make room: the number part leaves at once, and then the name.
    expect(lineOf(gone, 36)).toBe('…/W-7 · gone on origin · core behind')
    expect(lineOf(gone, 35)).toBe('…/W-7 · core behind')
    expect(lineOf(gone, 19)).toBe('…/W-7 · core behind')
    expect(lineOf(gone, 18)).toBe('core behind')
    expect(lineOf(gone, 10)).toBe('…/W-7')
  })

  test('no branch is known: the number part and the sign, then the sign alone, then nothing', () => {
    const bare = row('tables', null, behind(), core())

    expect(rowParts(bare, 44)).toEqual({ lead: '3 behind · ', sign: 'core behind', warn: true })
    expect(rowParts(bare, 22)).toEqual({ lead: '3 behind · ', sign: 'core behind', warn: true })
    expect(rowParts(bare, 21)).toEqual({ lead: '', sign: 'core behind', warn: true })
    expect(rowParts(bare, 11)).toEqual({ lead: '', sign: 'core behind', warn: true })
    expect(rowParts(bare, 10)).toEqual({ lead: '', sign: '', warn: false })
  })
})

describe('the parts of the line `branch` behind the branch’s name', () => {
  const LATER = AT + 20 * MINUTE

  test('a number: `3 behind origin/main`, `up to date with origin/main`, and when it was fetched', () => {
    expect(comparedParts(behind(), clock)).toEqual(['3 behind origin/main', 'fetched 09:50'])
    expect(comparedParts(behind({ count: 0 }), clock)).toEqual(['up to date with origin/main', 'fetched 09:50'])
  })

  test('a target on a remote and no number: its name alone', () => {
    expect(comparedParts(behind({ state: 'stale', count: null }), clock)).toEqual(['origin/main', 'fetched 09:50'])
    expect(comparedParts(behind({ state: 'wait', count: null }), clock)).toEqual(['origin/main', 'fetched 09:50'])
  })

  test('the fetch: `fetched`, `fetch failed … · last fetched …`, `fetch failed … · never fetched`, `never fetched`', () => {
    expect(comparedParts(behind({ failed: { at: LATER, daysAgo: 0 } }), clock)).toEqual(['3 behind origin/main', 'fetch failed 10:10', 'last fetched 09:50'])
    expect(comparedParts(behind({ state: 'stale', count: null, fetched: null, failed: { at: LATER, daysAgo: 0 } }), clock)).toEqual(['origin/main', 'fetch failed 10:10', 'never fetched'])
    expect(comparedParts(behind({ state: 'stale', count: null, fetched: null }), clock)).toEqual(['origin/main', 'never fetched'])
  })

  test('a time of today is a clock time, an older one an age in days', () => {
    expect(comparedParts(behind({ state: 'stale', count: null, fetched: { at: AT, daysAgo: 3 } }), clock)).toEqual(['origin/main', 'fetched 3 d ago'])
    expect(comparedParts(behind({ state: 'stale', count: null, fetched: { at: AT, daysAgo: 3 }, failed: { at: LATER, daysAgo: 1 } }), clock)).toEqual(['origin/main', 'fetch failed 1 d ago', 'last fetched 3 d ago'])
  })

  test('gone on the remote, with the remote’s own name; a base that is no branch here', () => {
    expect(comparedParts(behind({ state: 'gone', count: null, base: 'release/2.5', target: 'origin/release/2.5', fetched: null }), clock)).toEqual(['origin/release/2.5 is gone on origin'])
    expect(comparedParts(behind({ state: 'gone', count: null, base: 'release/2.5', target: 'upstream/release/2.5', remote: 'upstream', fetched: null }), clock)).toEqual(['upstream/release/2.5 is gone on upstream'])
    expect(comparedParts(behind({ state: 'missing', count: null, base: 'release/2.5', target: '', fetched: null }), clock)).toEqual(['base release/2.5 is not a branch here'])
  })

  test('a local target: `3 behind main (local)`, `up to date with main (local)`, `main (local)`, and no part about a fetch', () => {
    const local = { local: true, target: 'main', remote: '', fetched: null }

    expect(comparedParts(behind({ ...local }), clock)).toEqual(['3 behind main (local)'])
    expect(comparedParts(behind({ ...local, count: 0 }), clock)).toEqual(['up to date with main (local)'])
    expect(comparedParts(behind({ ...local, state: 'wait', count: null }), clock)).toEqual(['main (local)'])
  })

  test('`(shallow clone)` follows a number, and stands nowhere without one', () => {
    expect(comparedParts(behind({ shallow: true }), clock)).toEqual(['3 behind origin/main (shallow clone)', 'fetched 09:50'])
    expect(comparedParts(behind({ shallow: true, count: 0, local: true, target: 'main', remote: '', fetched: null }), clock)).toEqual(['up to date with main (local) (shallow clone)'])
    expect(comparedParts(behind({ shallow: true, state: 'stale', count: null }), clock)).toEqual(['origin/main', 'fetched 09:50'])
  })

  test('no base: no part', () => {
    expect(comparedParts(null, clock)).toEqual([])
  })
})

describe('the answers of `/crew fetch`, word for word', () => {
  test('`fetching 3 repositories`, `fetching 1 repository`, and what the switch answers', () => {
    expect(fetchingText(3)).toBe('fetching 3 repositories')
    expect(fetchingText(1)).toBe('fetching 1 repository')
    expect(fetchingText(0)).toBe('nothing to fetch')
    expect(FETCH_NOTHING).toBe('nothing to fetch')
    expect(FETCH_OFF).toBe('fetching is off')
    expect(FETCH_ON).toBe('fetching is on')
    expect(FETCH_USAGE).toBe('usage: /crew fetch [on|off]')
  })
})

describe('the words of `/crew set <name> base=<branch>`', () => {
  test('`base=<branch>`, `base <branch>` and `--base=<branch>` name a base; other settings name none', () => {
    expect(baseWords(['base=release/2.5'])).toEqual({ base: 'release/2.5' })
    expect(baseWords(['base', 'release/2.5'])).toEqual({ base: 'release/2.5' })
    expect(baseWords(['--base=main'])).toEqual({ base: 'main' })
    expect(baseWords(['BASE=main'])).toEqual({ base: 'main' })
    expect(baseWords(['base='])).toEqual({ base: '' })
    expect(baseWords(['model=opus', 'effort=high'])).toBeUndefined()
    expect(baseWords(['model=base'])).toBeUndefined()
    expect(baseWords([])).toBeUndefined()
  })

  test('the base is set by itself: with another setting, or with no value, the answer says how', () => {
    expect(BASE_ALONE).toBe('base is set by itself: /crew set <name> base=<branch>')

    for (const words of [['base=main', 'model=opus'], ['model=opus', 'base=main'], ['base'], ['base', 'main', 'effort=high']]) expect(baseWords(words)).toEqual({ error: BASE_ALONE })
  })

  test('a name that cannot be a base: the hire’s test, and no `-` in front', () => {
    for (const name of ['', '-x', '--force', 'a b', 'a;b', 'a|b', 'a&b', '$(id)', 'a`b', "a'b", 'a"b', 'a\\b', 'a*b', 'a?b', 'a[b', 'a{b', 'a~1', 'a^', 'a:b', 'a#b', 'a\tb', 'a\u0007b']) expect(baseRefusal(name)).toBe(`"${name}" cannot be a base`)
    for (const name of ['main', 'release/2.5', 'feature/PAY-1482_refund.partial', 'crewless']) expect(baseRefusal(name)).toBeUndefined()
  })

  test('a branch under `crew/` is a member’s own', () => {
    expect(baseRefusal('crew/payments/W-3')).toBe("crew/… is a member's own branch")
    expect(baseRefusal('crew/x')).toBe("crew/… is a member's own branch")
  })

  test('the refusals about the member and the branch, word for word', () => {
    expect(noCopy('payments')).toBe('payments has no copy')
    expect(noBranch('release/2.5', 'C:\\code\\payments')).toBe('no branch release/2.5 in C:\\code\\payments')
    expect(noBranch('release/2.5', '/code/payments', 'origin')).toBe('no local branch release/2.5 in /code/payments (git branch release/2.5 origin/release/2.5 makes it)')
    expect(noAnswer('/code/payments')).toBe('git did not answer in /code/payments: the base stays as it is')
  })

  test('the answer, word for word: the base and from when; billed anew where a conversation has the old base; a price where one is known', () => {
    expect(baseAnswer('payments', 'release/2.5', false, undefined)).toBe('payments: base release/2.5 · from its next wake')
    expect(baseAnswer('payments', 'release/2.5', true, undefined)).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew')
    expect(baseAnswer('payments', 'release/2.5', true, '$1.44')).toBe('payments: base release/2.5 · from its next wake · its next prompt is billed anew (~$1.44)')
    // No price without "billed anew".
    expect(baseAnswer('payments', 'release/2.5', false, '$1.44')).toBe('payments: base release/2.5 · from its next wake')
  })

  test('which remote has the branch: the remotes git lists, each one plain word, and the first by name whose ref is exactly the one asked for', () => {
    expect(parseRemotes('origin\nbackup\n')).toEqual(['backup', 'origin'])
    expect(parseRemotes('origin\r\n--upload-pack=x\na b\n\n')).toEqual(['origin'])
    expect(parseRemotes('')).toEqual([])
    expect(onRemotesWords(['backup', 'origin'], 'release/2.5')).toEqual(['for-each-ref', '--format=%(refname)', 'refs/remotes/backup/release/2.5', 'refs/remotes/origin/release/2.5'])
    expect(remoteWith('refs/remotes/backup/release/2.5\nrefs/remotes/origin/release/2.5\n', ['origin', 'backup'], 'release/2.5')).toBe('backup')
    expect(remoteWith('refs/remotes/origin/release/2.5\n', ['backup', 'origin'], 'release/2.5')).toBe('origin')
    // Git answers for `release/2.5` when it is asked for `release`: that is not the branch `release`.
    expect(remoteWith('refs/remotes/origin/release/2.5\n', ['origin'], 'release')).toBeUndefined()
    expect(remoteWith('', ['origin'], 'release')).toBeUndefined()
  })
})
