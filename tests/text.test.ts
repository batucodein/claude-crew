import { expect, test } from 'claude-code/testing'

import { age, clean, clip, clock, completeLines, count, dayBefore, firstLine, limitText, localMonth, oneLine, parseJson, squash, tokensText, usd, utcDay, uuid, words } from '../src/core/text'
import { localOffset } from '../src/io/sys'

test('files written on any OS read the same', () => {
  expect(clean('\uFEFF{"a":1}\r\n')).toBe('{"a":1}\n')
  expect(parseJson<{ a: number }>('\uFEFF{"a":1}\r\n')).toEqual({ a: 1 })
  expect(parseJson('{"a":')).toBeUndefined()
  expect(parseJson(undefined)).toBeUndefined()
})

test('only complete lines count', () => {
  expect(completeLines('{"a":1}\n{"b":2}\n{"c":')).toEqual(['{"a":1}', '{"b":2}'])
  expect(completeLines('{"a":1}\r\n\r\n{"b":2}\r\n')).toEqual(['{"a":1}', '{"b":2}'])
  expect(completeLines('{"a":1}')).toEqual([])
  expect(completeLines('')).toEqual([])
})

test('cutting and comparing', () => {
  expect(clip('hello', 10)).toBe('hello')
  expect(clip('hello world', 8)).toBe('hello …')
  expect(firstLine('\n\n  first one  \nsecond')).toBe('first one')
  expect(firstLine('x'.repeat(100), 10).length).toBe(10)
  expect(squash('  Hello\n\tWORLD  ')).toBe('hello world')
})

test('days, ids and figures', () => {
  expect(utcDay(Date.UTC(2026, 10, 10, 23, 59))).toBe('2026-11-10')
  expect(dayBefore('2026-11-01')).toBe('2026-10-31')
  expect(clock(Date.UTC(2026, 10, 10, 7, 5), 0)).toBe('07:05')
  expect(clock(Date.UTC(2026, 10, 10, 7, 5), 180)).toBe('10:05')
  expect(clock(Date.UTC(2026, 10, 10, 23, 30), 60)).toBe('00:30')
  expect(clock(Date.UTC(2026, 10, 10, 0, 30), -300)).toBe('19:30')
  // With no offset given it is the machine's own clock.
  expect(clock(Date.UTC(2026, 10, 10, 7, 5))).toBe(clock(Date.UTC(2026, 10, 10, 7, 5), -new Date(Date.UTC(2026, 10, 10, 7, 5)).getTimezoneOffset()))
  expect(oneLine('cannot start:\n  spawn claude ENOENT\r\n\tat x')).toBe('cannot start: spawn claude ENOENT at x')
  expect(oneLine('a   b  c', 3)).toBe('a …')
  expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(uuid()).not.toBe(uuid())
  expect(usd(0.4201)).toBe('$0.42')
  expect(usd(1234)).toBe('$1.2k')
  expect(count(940)).toBe('940')
  expect(count(9417)).toBe('9.4k')
  expect(count(1_200_000)).toBe('1.2M')
  expect(age(12_000)).toBe('12s')
  expect(age(190_000)).toBe('3m')
  expect(age(7_300_000)).toBe('2h')
})

test('the month is the boss’s own: the offset he lives at decides which one a moment falls in', () => {
  const lastHour = Date.UTC(2026, 10, 30, 23, 30)

  expect(localMonth(lastHour, 0)).toBe('2026-11')
  // 23:30 UTC on the 30th is 02:30 on 1 December in Istanbul, and still November in New York.
  expect(localMonth(lastHour, 180)).toBe('2026-12')
  expect(localMonth(lastHour, -300)).toBe('2026-11')
  // The first half hour of December in UTC is still November five hours west of it.
  expect(localMonth(Date.UTC(2026, 11, 1, 0, 30), -300)).toBe('2026-11')
  expect(localMonth(Date.UTC(2026, 11, 1, 0, 30), 0)).toBe('2026-12')
  // A year turns the same way.
  expect(localMonth(Date.UTC(2026, 11, 31, 22, 0), 180)).toBe('2027-01')
  expect(localMonth(Date.UTC(2027, 0, 1, 1, 0), -120)).toBe('2026-12')
  // A time that is none has no month, and nothing is thrown.
  expect(localMonth(Number.NaN, 0)).toBe('')
  expect(localMonth(0, Number.NaN)).toBe('')
})

test('the zone read at the edge is the machine’s own, east of UTC counted up: the month is the one its calendar shows', () => {
  // Around the ends of months and of a year, in winter and in summer time. (On a machine set to UTC every offset is
  // 0 and this cannot tell a sign that was flipped; on any other it does.)
  for (const ts of [Date.UTC(2026, 10, 30, 20, 30), Date.UTC(2026, 10, 30, 22, 30), Date.UTC(2026, 11, 1, 2, 30), Date.UTC(2026, 5, 30, 22, 30), Date.UTC(2026, 6, 1, 3, 0), Date.UTC(2026, 11, 31, 22, 30), Date.UTC(2026, 2, 1, 1, 0)]) {
    const at = new Date(ts)

    expect(localMonth(ts, localOffset(ts))).toBe(`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`)
    // The same zone the pane's clock shows the time in.
    expect(clock(ts, localOffset(ts))).toBe(clock(ts))
    expect(clock(ts, localOffset(ts))).toBe(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`)
  }
})

test('command words keep quoted spaces and backslashes', () => {
  expect(words('hire "C:\\my repos\\orders" orders')).toEqual(['hire', 'C:\\my repos\\orders', 'orders'])
  expect(words("  tell  orders 'why  x?' ")).toEqual(['tell', 'orders', 'why  x?'])
  expect(words('')).toEqual([])
  expect(words('a ""')).toEqual(['a', ''])
})

test('tokens are counted as the setting is written, a limit as it is typed', () => {
  expect([200_000, 1_000_000, 37_500, 12_345, 940].map(tokensText)).toEqual(['200k', '1M', '37.5k', '12.3k', '940'])
  expect([null, 5, 12.5, 1500].map(limitText)).toEqual(['none', '$5', '$12.50', '$1500'])
})
