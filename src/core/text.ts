// Text helpers every module shares. Pure.

/** A file's text as Crew reads it: no byte-order mark, `\n` line ends (files written on Windows carry both). */
export function clean(text: string): string {
  return (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n')
}

/**
 * The complete lines of a JSONL text: only what ends in `\n` counts, so a line still being written is left for the next
 * read. Blank lines are dropped.
 */
export function completeLines(text: string): string[] {
  const cleaned = clean(text)
  const end = cleaned.lastIndexOf('\n')

  if (end < 0) return []

  return cleaned
    .slice(0, end)
    .split('\n')
    .filter(line => line.trim() !== '')
}

/** `JSON.parse` that answers undefined instead of throwing (a half-written file, a stray byte-order mark). */
export function parseJson<T>(text: string | undefined): T | undefined {
  if (text === undefined) return undefined

  try {
    return JSON.parse(clean(text)) as T
  } catch {
    return undefined
  }
}

/** `text` cut to at most `max` chars; a cut text ends in ` …`. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 2)).trimEnd() + ' …'
}

/** The first non-empty line, cut to `max`. */
export function firstLine(text: string, max = 80): string {
  const line = clean(text)
    .split('\n')
    .map(part => part.trim())
    .find(part => part !== '')

  return clip(line ?? '', max)
}

/** The form two message texts are compared in: lower case, runs of white space as one space. */
export function squash(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** `YYYY-MM-DD` in UTC. */
export function utcDay(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10)
}

/** The UTC day before `day`. */
export function dayBefore(day: string): string {
  return utcDay(Date.parse(day + 'T00:00:00Z') - 86_400_000)
}

// FNV-1a over the text's code units, 32 bits, as eight hex digits. `seed` is where it starts and `back` the direction
// it reads in: two passes that differ in both give two numbers that do not follow from each other.
function fnv(text: string, seed: number, back: boolean): string {
  let hash = seed >>> 0

  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(back ? text.length - 1 - i : i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }

  return hash.toString(16).padStart(8, '0')
}

/** 64 bits that follow from every character of a text, as 16 hex digits. No protection against somebody who looks for two texts with one hash. */
export function hash16(text: string): string {
  return fnv(text, 0x811c9dc5, false) + fnv(text, 0x9747b28c, true)
}

/** A version 4 UUID, from the runtime's own generator when it has one. */
export function uuid(): string {
  const made = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.()

  if (made !== undefined) return made

  const hex = (n: number): string => Math.floor(Math.random() * 16 ** n).toString(16).padStart(n, '0')
  const variant = (8 + Math.floor(Math.random() * 4)).toString(16)

  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(6)}${hex(6)}`
}

/** `$0.00`, `$0.42`, `$12.30`, `$1.2k`. */
export function usd(amount: number): string {
  return amount >= 1000 ? `$${(amount / 1000).toFixed(1)}k` : `$${amount.toFixed(2)}`
}

/** A spend limit as it is typed and shown: `none`, `$5`, `$12.50`. Never shortened: `$1.5k` is no amount that can be typed. */
export function limitText(limitUsd: number | null): string {
  return limitUsd === null ? 'none' : `$${Number.isInteger(limitUsd) ? limitUsd : limitUsd.toFixed(2)}`
}

/** `200k`, `1M`, `12.5k`: a count of tokens as the `autocompact` setting writes one. */
export function tokensText(n: number): string {
  return count(n).replace(/\.0(?=[kM]$)/, '')
}

/** `0`, `940`, `9.4k`, `1.2M`. */
export function count(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`

  return String(Math.round(n))
}

/** `12s`, `3m`, `2h`, `4d`. */
export function age(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))

  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`

  return `${Math.floor(s / 86_400)}d`
}

/** `HH:MM` on the boss's own clock (the machine's time zone); `offsetMin` is minutes east of UTC when the caller knows better. */
export function clock(ts: number, offsetMin: number = -new Date(ts).getTimezoneOffset()): string {
  return new Date(ts + offsetMin * 60_000).toISOString().slice(11, 16)
}

/**
 * `YYYY-MM` on the boss's own calendar: the month spend is counted in. `offsetMin` is minutes east of UTC at `ts`; the
 * caller reads it from the machine (`localOffset` in src/io/sys.ts), so this stays the same on every machine. '' for a
 * time that is none.
 */
export function localMonth(ts: number, offsetMin: number): string {
  const at = new Date(ts + offsetMin * 60_000)

  return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 7)
}

/** `YYYY-MM-DD` on the boss's own calendar; `offsetMin` as for `localMonth`. '' for a time that is none (0 too: nothing was ever written at the epoch). */
export function localDay(ts: number, offsetMin: number): string {
  const at = new Date(ts + offsetMin * 60_000)

  return !(ts > 0) || Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 10)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `22 Dec 15:10` on the boss's own clock; `offsetMin` as for `localMonth`. '' for a time that is none. */
export function dayMonth(ts: number, offsetMin: number): string {
  const day = localDay(ts, offsetMin)

  return day === '' ? '' : `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${clock(ts, offsetMin)}`
}

/** One line: every run of white space (line ends too) becomes a space; cut to `max`. */
export function oneLine(text: string, max = 200): string {
  return clip(clean(text).replace(/\s+/g, ' ').trim(), max)
}

/**
 * The words of a command's argument text. Double or single quotes keep spaces in one word, so a Windows path with a
 * space can be typed; a backslash is an ordinary character.
 */
export function words(text: string): string[] {
  const out: string[] = []
  let word = ''
  let quote = ''
  let started = false

  for (const c of text) {
    if (quote !== '') {
      if (c === quote) quote = ''
      else word += c
    } else if (c === '"' || c === "'") {
      quote = c
      started = true
    } else if (/\s/.test(c)) {
      if (started || word !== '') out.push(word)
      word = ''
      started = false
    } else {
      word += c
    }
  }

  if (started || word !== '') out.push(word)

  return out
}

/** `payments, orders and tax`. */
export function andList(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`
}

/** With a full stop at its end, unless it ends with a quote that has one. */
export function stopped(text: string): string {
  return /[.!?…]["’”]?$/.test(text) ? text : `${text}.`
}
