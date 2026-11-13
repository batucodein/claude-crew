import { describe, expect, test } from 'claude-code/testing'

import { atLimit, leftOf, limitLine, spendText } from '../src/core/books'
import { effective, findMember, limitOf, newCrew, normalizeCrew, parseSet, setLimit, setMember } from '../src/core/config'
import { LIMIT_CUT, renderBatch } from '../src/core/frames'
import { guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import { able, plan, startable } from '../src/core/schedule'
import { MANAGER } from '../src/core/types'
import type { CrewFile, SpendLine } from '../src/core/types'
import { buildView, phaseOf } from '../src/core/view'
import { advance, inputOf, MINUTE, newWorld, pendingIds, post, runsOf, settle, written } from './helpers/world'
import type { World } from './helpers/world'

// Spend limits as pure rules (design E7 to E9): the setting, who is at its limit, what the scheduler and the row make
// of it, the guard's refusal of a session a member starts itself, and the words of a cut. The office that applies
// them is in tests/office-limits.test.ts, the hook that cuts in tests/register.test.tsx.

function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

/** The crew of a world with a limit set as the command sets it. */
function limited(world: World, who: string, word: string): World {
  const set = setLimit(world.crew, who, word)

  if ('error' in set) throw new Error(set.error)

  return { ...world, crew: set.crew }
}

const spent = (world: World, seat: string, usd: number): World => tweak(world, d => void (d.host.spend.seats[seat] = usd))
const order = (world: World, to: string): World => post(world, MANAGER, { kind: 'order', to, work: 'W-1', text: 'build your part of W-1' })
const crewOf = (): CrewFile => newWorld().crew
const cents = (usd: number | undefined): number => Math.round((usd ?? Number.NaN) * 100)

describe('the setting (E7): a member’s own value, else the default of its kind; none is a value of its own', () => {
  test('nobody has a limit until one is set', () => {
    const crew = crewOf()

    expect(limitOf(crew, 'orders')).toBeNull()
    expect(limitOf(crew, MANAGER)).toBeNull()
    expect(limitOf(crew, 'nobody')).toBeNull()
  })

  test('a member’s own limit; the manager’s; an amount may carry a $ and two decimals', () => {
    let crew = crewOf()

    for (const [who, word] of [['orders', '5'], [MANAGER, '$20.50']] as const) {
      const set = setLimit(crew, who, word)

      if ('error' in set) throw new Error(set.error)

      crew = set.crew
    }

    expect(limitOf(crew, 'orders')).toBe(5)
    expect(limitOf(crew, MANAGER)).toBe(20.5)
    expect(limitOf(crew, 'payments')).toBeNull()
    expect(findMember(crew, 'orders')?.settings.limit).toBe(5)
  })

  test('all sets the default of both kinds of member, not the manager’s; a member with a value of its own keeps it and is named', () => {
    const own = setLimit(setMemberLimit(crewOf(), 'payments', null), 'orders', '9')

    if ('error' in own) throw new Error(own.error)

    const set = setLimit(own.crew, 'all', '5')

    if ('error' in set) throw new Error(set.error)

    expect(set.crew.defaults.service.limit).toBe(5)
    expect(set.crew.defaults.custom.limit).toBe(5)
    expect(limitOf(set.crew, 'inventory')).toBe(5)
    expect(limitOf(set.crew, 'orders')).toBe(9)
    // `none` is a value of its own: the default does not reach a member that was set to none.
    expect(limitOf(set.crew, 'payments')).toBeNull()
    expect(limitOf(set.crew, MANAGER)).toBeNull()
    expect(set.kept).toEqual(['orders', 'payments'])
  })

  test('default takes a member’s own value away; none takes the manager’s limit and the team’s default away', () => {
    let crew = limited(limited(limited(newWorld(), 'all', '5'), 'orders', '9'), MANAGER, '20').crew

    crew = (setLimit(crew, 'orders', 'default') as { crew: CrewFile }).crew
    expect(limitOf(crew, 'orders')).toBe(5)
    expect(findMember(crew, 'orders')?.settings.limit).toBeUndefined()

    crew = (setLimit(crew, MANAGER, 'none') as { crew: CrewFile }).crew
    expect(limitOf(crew, MANAGER)).toBeNull()
    expect(crew.manager).toEqual({ sessionId: 's-manager', readRepos: false })

    crew = (setLimit(crew, 'all', 'none') as { crew: CrewFile }).crew
    expect(limitOf(crew, 'orders')).toBeNull()
  })

  test('what is no amount answers the usage line: zero, a comma, three decimals, a word, default for all', () => {
    const usage = { error: 'usage: /crew limit <name|manager|all> <usd|none|default>' }

    for (const word of ['0', '0.00', '0,5', '5.123', '-5', '5$', 'lots', '', '1e3']) expect(setLimit(crewOf(), 'orders', word)).toEqual(usage)

    expect(setLimit(crewOf(), 'all', 'default')).toEqual(usage)
    expect(setLimit(crewOf(), 'nobody', '5')).toEqual({ error: 'No member named nobody.' })
  })

  test('the limit is read back from crew.json field by field, and a value that is none there is dropped', () => {
    const crew = limited(limited(limited(newWorld(), 'all', '5'), 'orders', '9.5'), MANAGER, '20').crew
    const read = normalizeCrew(JSON.parse(JSON.stringify(crew)))

    expect(read?.manager.limit).toBe(20)
    expect(read?.defaults.service.limit).toBe(5)
    expect(read === undefined ? undefined : limitOf(read, 'orders')).toBe(9.5)

    const broken = JSON.parse(JSON.stringify(crew)) as { manager: { limit: unknown }; defaults: { service: { limit: unknown } } }

    broken.manager.limit = 'much'
    broken.defaults.service.limit = -1

    const kept = normalizeCrew(broken)

    expect(kept?.manager.limit).toBeUndefined()
    expect(kept?.defaults.service.limit).toBeNull()
  })

  test('it is a member setting like the others: effective names it, and /crew set takes it', () => {
    const crew = newCrew('shop', 's', 0)
    const parsed = parseSet(['limit=7.25'])

    expect(parsed).toEqual({ patch: { limit: 7.25 } })
    expect(parseSet(['limit=none'])).toEqual({ patch: { limit: null } })
    expect(effective(crewOf(), findMember(crewOf(), 'orders') as never).limit).toBeNull()
    expect(crew.defaults.service.limit).toBeNull()
  })
})

function setMemberLimit(crew: CrewFile, name: string, limit: number | null): CrewFile {
  const set = setMember(crew, name, { limit })

  if ('error' in set) throw new Error(set.error)

  return set
}

describe('at the limit (E8): a limit is set and the month’s total has reached it', () => {
  test('below it, at it, above it; no limit is never reached', () => {
    const w = limited(newWorld(), 'orders', '5')

    expect(atLimit(w.crew, spent(w, 'orders', 4.99).host, 'orders')).toBe(false)
    expect(atLimit(w.crew, spent(w, 'orders', 5).host, 'orders')).toBe(true)
    expect(atLimit(w.crew, spent(w, 'orders', 7.02).host, 'orders')).toBe(true)
    expect(atLimit(w.crew, spent(w, 'payments', 900).host, 'payments')).toBe(false)
  })

  test('a total that the arithmetic left a hair under the limit has reached it: the hook cuts at that figure, so the office must call the seat stopped', () => {
    const w = limited(newWorld(), MANAGER, '1')
    // One turn of a dollar, booked as the difference of the session's running total before and after it.
    const sum = 1.9 - 0.9

    expect(sum).toBeLessThan(1)
    expect(atLimit(w.crew, spent(w, MANAGER, sum).host, MANAGER)).toBe(true)
    expect(limitLine(w.crew, spent(w, MANAGER, sum).host, MANAGER)).toBe('manager: limit $1.00 a month · $1.00 spent, still stopped')
    expect(atLimit(w.crew, spent(w, MANAGER, 0.99999).host, MANAGER)).toBe(false)
  })

  test('what a seat has left: the limit, less the month’s total, less its own turns that are not booked yet; a record of another month counts as nothing', () => {
    const w = spent(limited(newWorld(), 'orders', '5'), 'orders', 1.2)

    expect(cents(leftOf(w.crew, w.host, 'orders', '2026-11'))).toBe(380)
    expect(cents(leftOf(w.crew, w.host, 'orders', '2026-11', 0.8))).toBe(300)
    expect(leftOf(w.crew, w.host, 'orders', '2026-12')).toBe(5)
    expect(leftOf(w.crew, w.host, 'payments', '2026-11')).toBeUndefined()
  })

  test('the answer names the state', () => {
    const w = limited(newWorld(), 'orders', '5')

    expect(limitLine(w.crew, spent(w, 'orders', 1.2).host, 'orders')).toBe('orders: limit $5.00 a month · $1.20 spent')
    expect(limitLine(limited(w, 'orders', '6').crew, spent(w, 'orders', 7.02).host, 'orders')).toBe('orders: limit $6.00 a month · $7.02 spent, still stopped')
    expect(limitLine(w.crew, w.host, 'payments')).toBe('payments: no limit')
  })

  test('a seat at its limit is not run and not startable; raised, the mail that waited goes at once', () => {
    let w = spent(limited(order(newWorld(), 'orders'), 'orders', '5'), 'orders', 5)

    expect(able(inputOf(w), 'orders')).toBe(false)
    expect(startable(inputOf(w))).toEqual([])

    w = settle(w)
    expect(runsOf(w, 'orders')).toBe(0)
    expect(pendingIds(w, 'orders')).toHaveLength(1)

    // Raised: the mail it could not read goes at once.
    w = settle(limited(w, 'orders', '10'))
    expect(runsOf(w, 'orders')).toBeGreaterThan(0)
    expect(pendingIds(w, 'orders').length).toBe(0)
  })

  test('a run that was cut at the limit stops its seat whatever it cost: the batch stays, nobody is nudged, and it goes again when the limit is raised', () => {
    let w = settle(limited(order(newWorld(), 'orders'), 'orders', '5'), { orders: () => ({ cut: true, costUsd: 0.4 }) })

    expect(w.host.spend.seats.orders).toBe(5)
    expect(runsOf(w, 'orders')).toBe(1)
    expect(pendingIds(w, 'orders')).toHaveLength(1)
    expect(w.host.seats.orders).toMatchObject({ cut: 'limit', attempts: 0 })

    w = settle(advance(w, 3 * 60 * MINUTE))
    expect(runsOf(w, 'orders')).toBe(1)
    expect(w.sent.filter(env => env.kind === 'nudge')).toEqual([])

    w = settle(limited(w, 'orders', '10'), { orders: () => ({ sends: [{ kind: 'report', status: 'done', text: 'done' }] }) })
    expect(runsOf(w, 'orders')).toBe(2)
    expect(pendingIds(w, 'orders')).toEqual([])
    expect(w.host.seats.orders?.cut).toBeUndefined()
  })

  test('who waits on it is told as for every other reason: the asker an answer in its name, the manager an urgent notice for an order that has not reached it', () => {
    let w = spent(limited(newWorld(), 'orders', '5'), 'orders', 5)

    w = post(order(w, 'orders'), 'payments', { kind: 'ask', to: 'orders', text: 'which port?' })
    w = advance(settle(w), 31 * MINUTE)

    const texts = written(plan(inputOf(w))).map(draft => `${draft.to}: ${draft.text}`)

    expect(texts).toContain('payments: orders is at its spend limit; decide without it and state the assumption')
    expect(texts.some(text => text.startsWith('manager: orders is at its spend limit: order #'))).toBe(true)
  })

  test('the row reads needs you with the limit as its note, and carries the limit; no new phase', () => {
    const w = spent(limited(limited(newWorld(), 'orders', '5'), MANAGER, '20'), 'orders', 5.4)

    expect(phaseOf(inputOf(w), 'orders')).toEqual({ phase: 'needs you', note: 'limit reached ($5.00)' })
    expect(phaseOf(inputOf(w), 'payments')).toEqual({ phase: 'idle', note: '' })
    expect(phaseOf(inputOf(w), MANAGER)).toEqual({ phase: 'idle', note: '' })
    expect(phaseOf(inputOf(spent(w, MANAGER, 20)), MANAGER)).toEqual({ phase: 'needs you', note: 'limit reached ($20.00)' })

    const rows = buildView(inputOf(w), '/office').rows

    expect(rows.map(row => [row.name, row.limitUsd])).toEqual([[MANAGER, 20], ['orders', 5], ['payments', null], ['inventory', null]])
  })

  test('the manager at its limit: no hand-over is due, whatever waits for it', () => {
    let w = limited(newWorld(), MANAGER, '20')

    w = post(w, 'orders', { kind: 'escalate', category: 'scope', text: 'the contract is wrong' })
    expect(plan(inputOf(spent(w, MANAGER, 19.99))).some(step => step.do === 'manager')).toBe(true)
    expect(plan(inputOf(spent(w, MANAGER, 20))).some(step => step.do === 'manager')).toBe(false)
  })
})

describe('the spend text names a seat’s limit (E6, E7)', () => {
  const line = (seat: string, usd: number): SpendLine => ({ ts: 1, seat, kind: seat === MANAGER ? 'turn' : 'run', works: [], model: '', in: 0, out: 0, usd })

  test('a seat with a limit has it after its runs; one without has nothing there', () => {
    expect(spendText('2026-11', [line(MANAGER, 0.27), line('orders', 0.02), line('catalog', 0.01)], { orders: 5, catalog: null })).toBe(
      ['spend 2026-11 · $0.30', 'manager $0.27 · 1 turn', 'orders $0.02 · 1 run · limit $5.00', 'catalog $0.01 · 1 run'].join('\n'),
    )
  })
})

describe('a member may not start Claude itself (E8): spend made that way would be in nobody’s books', () => {
  const ctx = (role: 'member' | 'manager'): GuardCtx => ({ role, seat: role === 'member' ? 'orders' : MANAGER, cwd: '/code/orders', office: '/office', pluginRoot: '/plugin', ...(role === 'member' ? { ownRoot: '/code/orders' } : {}), roots: [], readRepos: false, mailTurn: false, sessionNames: [] })
  const bash = (role: 'member' | 'manager', command: string): string | undefined => guardTool(ctx(role), 'Bash', { command }, {})

  test('the command verb claude is refused for a member, however it is reached', () => {
    const deny = "Starting a session is the office's job."

    expect(bash('member', 'claude -p "write the tests"')).toBe(deny)
    expect(bash('member', 'cd src && /usr/local/bin/claude --resume abc')).toBe(deny)
    expect(bash('member', 'FOO=1 claude.exe -p hi')).toBe(deny)
    expect(bash('member', 'echo hi | claude -p')).toBe(deny)
  })

  test('a word that only holds the name is no session: reading a file about claude passes, and so does the manager’s own terminal', () => {
    expect(bash('member', 'cat docs/claude.md')).toBeUndefined()
    expect(bash('member', 'grep -r claude src')).toBeUndefined()
    expect(bash('manager', 'claude -p hi')).toBeUndefined()
  })
})

describe('the words of a cut (E9)', () => {
  test('the text the office writes in place of a step', () => {
    expect(LIMIT_CUT).toBe("[crew] The office stopped this turn here: this seat's spend limit is reached. The work is not finished.")
  })

  test('the frame after a cut run says so in place of the plain "sent again"', () => {
    const w = order(newWorld(), 'orders')
    const batch = w.host.pending.orders ?? []
    const ctx = { seat: 'orders', crew: w.crew, ledger: w.host.ledger, cards: {}, files: {}, directory: false }

    expect(renderBatch(batch, { ...ctx, again: false, cut: true }).split('\n')[0]).toBe(
      '[crew] 1 message (sent again: your last run was stopped at the spend limit; look at what you left uncommitted and go on from there)',
    )
    expect(renderBatch(batch, { ...ctx, again: true }).split('\n')[0]).toBe('[crew] 1 message (sent again: your last run was cut off)')
  })
})
