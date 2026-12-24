// How the two shells of Windows cut a line into commands and words: PowerShell and cmd. Pure. Its aim is the one of
// src/core/lines.ts: no command that would run may be missed.
//
// PowerShell, as version 7.7.1 was watched to do it:
// - every white space of Unicode is a blank, a no-break space pasted from a page too;
// - `{` and `}` end a word wherever they stand, so `try{git push}catch{}` runs a push;
// - a word that begins with a quote ends at its closing quote: `'x'--approve` is two words, `a'b c'` one. A comma goes on
//   with it: `'pr','merge'` is one word, a list. The curly quotes of a text editor are quotes, and each closes the others;
// - behind the `=` of an assignment, or of an entry of `@{…}`, a command begins: `$x=git push`;
// - `(…)` and `@(…)` put what they answer where they stand;
// - `--%` hands on the rest of the line as it is, `<# … #>` is a remark, and there is no heredoc.

import { MAX_NEST, endsBehind, leftOpen, markAt } from './lines'
import type { Cut, Item, Word } from './lines'

const BLANK = /[\t\v\f \u0085\p{Z}]/u
const LINE_END = /[\r\n]/
const SINGLE = "'\u2018\u2019\u201a\u201b"
const DOUBLE = '"\u201c\u201d\u201e'

/** Without `` `e ``: to an older PowerShell that is the letter. */
const ESCAPES: Readonly<Record<string, string>> = { '0': '\0', a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }

/** What a backtick at `i` and the character behind it stand for, one by its number too (`` `u{75} ``), and how long that is. In a text that is not PowerShell's for sure the letter stays: there a backtick quotes a word. */
function escaped(src: string, i: number, sure: boolean): { text: string; length: number } {
  const next = src.charAt(i + 1)
  const number = sure && next === 'u' ? /^\{([0-9A-Fa-f]{1,6})\}/.exec(src.slice(i + 2, i + 10)) : null

  if (number === null) return { text: (sure ? ESCAPES[next] : undefined) ?? next, length: 2 }

  const code = parseInt(number[1] ?? '', 16)

  return { text: code > 0x10ffff ? '' : String.fromCodePoint(code), length: 2 + number[0].length }
}

/** Where the line at `i` ends. */
function lineEnd(src: string, i: number): number {
  let end = i

  while (end < src.length && !LINE_END.test(src.charAt(end))) end++

  return end
}

/** Where a `${…}` ends whose bracket stands at `i + 1`: whatever stands in it is part of a name, a quote too. The character itself where nothing closes it. */
function nameEnd(src: string, i: number): number {
  const end = src.slice(i, i + 300).search(/[}\n]/)

  return end < 0 || src.charAt(i + end) === '\n' ? i : i + end
}

/** The commands PowerShell runs inside a here-string it expands. */
function runsIn(text: string, nest: number): string[] {
  const out: string[] = []

  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) === '`') i++
    else if (text.startsWith('$(', i)) {
      const end = nest < MAX_NEST ? cut(text, i + 2, nest + 1, true).end : undefined

      if (end === undefined) return [...out, text.slice(i + 2)]

      out.push(text.slice(i + 2, end))
      i = end
    }
  }

  return out
}

/** A here-string that starts at `i`: `@'` or `@"` at the end of a line, and its text up to a line that starts with `'@` or `"@`. `live`: PowerShell runs what stands in `$(…)` in it. */
function hereString(src: string, i: number): { text: string; live: boolean; end: number } | undefined {
  const quotes = [SINGLE, DOUBLE].find(kind => src.charAt(i + 1) !== '' && kind.includes(src.charAt(i + 1)))
  const line = quotes === undefined ? -1 : src.indexOf('\n', i)

  if (quotes === undefined || line < 0 || src.slice(i + 2, line).trim() !== '') return undefined

  for (let end = line; end >= 0; end = src.indexOf('\n', end + 1)) {
    if (src.charAt(end + 2) === '@' && quotes.includes(src.charAt(end + 1))) return { text: src.slice(line + 1, Math.max(line + 1, src.charAt(end - 1) === '\r' ? end - 1 : end)), live: quotes === DOUBLE, end: end + 3 }
  }

  return { text: src.slice(line + 1), live: quotes === DOUBLE, end: src.length }
}

/**
 * A `<<` that begins a word: PowerShell has no heredoc and runs nothing of a line with one, so it is a line for the other
 * shell, and its text is left out. Answers where the text ends, or the mark where no line ends it and it is an odd one.
 */
function behindText(src: string, from: number, sure: boolean): number {
  const tabs = src.charAt(from) === '-'
  let i = tabs ? from + 1 : from

  while (src.charAt(i) === ' ' || src.charAt(i) === '\t') i++

  const { mark, live, end } = markAt(src, i)

  if ((mark === '' && live) || !endsBehind(src, end, mark, tabs, false)) return sure && /^[A-Za-z_][\w.-]*$/.test(mark) ? src.length : end

  for (let at = src.indexOf('\n', end); at >= 0; ) {
    const next = src.indexOf('\n', at + 1)
    const line = src.slice(at + 1, next < 0 ? src.length : next)

    if ((tabs ? line.replace(/^\t+/, '') : line) === mark) return next < 0 ? src.length : next

    at = next
  }

  return end
}

/** What stands in brackets behind these belongs to the word alone, and what follows is a command of its own: `if (…) {`, `param($x) …`. */
const KEYWORDS = /^(?:if|elseif|while|until|switch|for|foreach|param|catch|function|filter)$/i

/** The line as PowerShell cuts it. `sure`: a shell runs it, it is no text of another language. */
export function cutPs(src: string, sure: boolean): Item[] {
  return cut(src, 0, 0, sure).items
}

// As `cut` of src/core/lines.ts: redirections disappear and mark the word behind them, and a command inside a command
// leaves a `$` where its output would stand. `nest` > 0: `start` lies behind a `$(` in quotes.
function cut(src: string, start: number, nest: number, sure: boolean): Cut {
  const n = src.length
  const items: Item[] = []
  // What is open: a bracket, whether the word goes on behind it, a block, the entries of `@{…}`.
  const open: ('(' | '$(' | '{' | '@{')[] = []
  let word: Word | undefined
  // The part of the word behind its last comma began with a quote, and so ends with it. Its parts, where a quote is among them.
  let whole = false
  let parts: string[] = []
  let part = 0
  let redirect: 'in' | 'out' | undefined
  // Where the words of the statement begin in `items`: behind a `=` the ones of its command.
  let from = 0
  // Behind `&`, the call: `& (Get-Command git) push`.
  let call = false
  let unclosed = false
  let i = start

  const put = (text: string): Word => {
    word ??= { text: '', quoted: false, redirect: redirect !== undefined, out: redirect === 'out' }
    word.text += text

    return word
  }

  const flush = (): void => {
    if (word !== undefined) {
      // White space behind the name of a program is taken off.
      if (items.length === from) while (/[\r\n]/.test(word.text.slice(-1)) || BLANK.test(word.text.slice(-1))) word.text = word.text.slice(0, -1)
      if (parts.length > 0) word.parts = [...parts, word.text.slice(part)]

      // A `.` in front of a command starts it here, as `&` does.
      const dot = word.text === '.' && !word.quoted && items.length === from

      items.push(dot ? { op: '&', reads: true } : word)
      redirect = undefined

      // `a>x` is one word and writes nothing. What stands around the sign may be places all the same.
      const sign = word.quoted ? -1 : word.text.lastIndexOf('>')

      if (sign > 0 && sign < word.text.length - 1) {
        items.push({ text: word.text.slice(0, sign).replace(/>+$/, ''), quoted: false, redirect: true, out: false }, { text: word.text.slice(sign + 1), quoted: false, redirect: true, out: true })
      }

      if (dot) {
        from = items.length
        call = true
      }
    }

    word = undefined
    whole = false
    parts = []
    part = 0
  }

  const op = (text: string, glued = false): void => {
    flush()
    items.push(glued ? { op: text, glued } : { op: text })
    redirect = undefined
    from = items.length
    call = false
  }

  /** The text of a quote that begins at `i`; `i` then stands behind it. */
  const quote = (): void => {
    const live = DOUBLE.includes(src.charAt(i))
    const ends = live ? DOUBLE : SINGLE
    const inside = i + 1
    const into = put('')

    into.quoted = true

    for (i++; i < n; i++) {
      const c = src.charAt(i)

      if (ends.includes(c)) {
        const next = src.charAt(i + 1)

        if (next === '' || !ends.includes(next)) break

        put(next)
        i++
      } else if (!live) {
        put(c)
      } else if (c === '`') {
        const { text, length } = escaped(src, i, sure)

        put(text)
        i += length - 1
      } else if (c === '$' && src.charAt(i + 1) === '{') {
        const end = nameEnd(src, i)

        put(src.slice(i, end + 1))
        i = end
      } else if (c === '$' && src.charAt(i + 1) === '(' && !unclosed) {
        const end = nest < MAX_NEST ? cut(src, i + 2, nest + 1, sure).end : undefined

        // One that nothing closes: what follows is judged as commands (`leftOpen`).
        unclosed = end === undefined
        ;(into.runs ??= []).push(end === undefined ? (leftOpen(src, i) ?? '') : src.slice(i + 2, end))
        put(src.slice(i, (end ?? i) + 1))
        i = end ?? i
      } else {
        put(c)
      }
    }

    if (i >= n) into.rest = src.slice(inside)

    i++
  }

  /** The first word of the statement. */
  const headText = (): string => {
    const head = items[from] ?? word

    return head === undefined || 'op' in head ? '' : head.text
  }

  /** The first word of the statement is a variable or a type, or this is the first word of an entry of `@{…}`: a `=` behind it fills it. */
  const fills = (): boolean => {
    if (call) return false

    return /^(?:\$[\w{:]|\[)/.test(headText()) || (open.at(-1) === '@{' && items.length - from + (word === undefined ? 0 : 1) === 1)
  }

  while (i < n) {
    const c = src.charAt(i)
    const next = src.charAt(i + 1)
    const here = word === undefined && c === '@' ? hereString(src, i) : undefined

    if (here !== undefined) {
      // One without a blank in it is a word like any other: `git @'…push…'@`.
      const text = /\s/.test(here.text) ? { heredoc: true, here: true } : {}

      items.push({ text: here.text, quoted: true, redirect: false, out: false, ...text, ...(here.live ? { runs: runsIn(here.text, nest) } : {}) })
      i = here.end
    } else if (LINE_END.test(c)) {
      op('\n')
      i += c === '\r' && next === '\n' ? 2 : 1
    } else if (BLANK.test(c)) {
      flush()
      i++
    } else if (word === undefined && c === '#') {
      i = lineEnd(src, i)
    } else if (word === undefined && c === '<' && next === '#') {
      const end = src.indexOf('#>', i + 2)

      i = end < 0 ? n : end + 2
    } else if (word === undefined && items.length > from && /^--%(?:\s|$)/.test(src.slice(i, i + 4))) {
      // The rest of the line, up to a pipe or an `&&` outside double quotes.
      const raw = /^(?:"[^"\n]*(?:"|(?=\n)|$)|(?!&&)[^"\n|])*/.exec(src.slice(i + 3, lineEnd(src, i)))?.[0] ?? ''

      for (const piece of raw.match(/(?:"[^"]*"?|[^\s"])+/g) ?? []) items.push({ text: piece.replace(/"/g, ''), quoted: piece.includes('"'), redirect: false, out: false })

      i += 3 + raw.length
    } else if (SINGLE.includes(c) || DOUBLE.includes(c)) {
      // `.'x'` is two words.
      if (word?.text === '.') flush()

      whole ||= word === undefined || word.text.length === part
      quote()

      if (whole && src.charAt(i) !== ',') flush()
    } else if (c === '`' && word === undefined && (LINE_END.test(next) || BLANK.test(next))) {
      // The line goes on. Right behind a word it does not: there the line end is part of the word, or a carriage return is.
      i += next === '\r' && src.charAt(i + 2) === '\n' ? 3 : 2
    } else if (c === '`') {
      const { text, length } = escaped(src, i, sure)

      put(text)
      i += length
    } else if (c === '$' && next === '{') {
      const end = nameEnd(src, i)

      put(src.slice(i, end + 1))
      i = end + 1
    } else if (c === '@' && next === '{' && word === undefined) {
      op('{')
      open.push('@{')
      i += 2
    } else if (c === '@' && next === '(' && word === undefined) {
      put('$')
      i++
    } else if (c === '(') {
      // Inside a word it goes on behind the brackets: `a$(x)b`.
      const glue = word?.text.endsWith('$') === true && word.text !== '$'

      if (word === undefined) {
        // `git config user.name (whoami)`, `& (Get-Command git) push`: what the brackets answer stands in this command.
        if (call || (items.length > from && !(items.length === from + 1 && KEYWORDS.test(headText())))) put('$')
      } else if (!word.text.endsWith('$') && (items.length > from || !KEYWORDS.test(word.text))) {
        // `$x.Run(…)` is one word with its brackets; `a(…)` is two.
        if (!/^[$[.]|::/.test(word.text)) flush()

        put('$')
      }

      open.push(glue ? '$(' : '(')
      op(c)
      i++
    } else if (c === ')') {
      if (nest > 0 && !open.includes('(') && !open.includes('$(')) {
        flush()

        return { items, end: i }
      }

      // Behind the brackets a word begins anew, but for a member of the answer (`(Get-Command git).Source`), and inside a word.
      op(c, open.pop() === '$(' ? /[^\s;|&<>(){}]/.test(next) : /[.[]/.test(next))
      i++
    } else if (c === '{' || c === '}') {
      op(c)
      if (c === '{') open.push('{')
      else open.pop()
      i++
    } else if (c === ';') {
      op(c)
      i++
    } else if (c === '|') {
      op(next === '|' ? '||' : '|')
      i += next === '|' ? 2 : 1
    } else if (c === '&') {
      const calls = next !== '&' && word === undefined && items.length === from

      op(next === '&' ? '&&' : '&')
      call = calls
      i += next === '&' ? 2 : 1
    } else if (c === ',' && word !== undefined) {
      parts.push(word.text.slice(part))
      put(c)
      part = word.text.length
      whole = false
      i++
    } else if (c === '=' && next !== '=' && fills()) {
      // `$x = 1` is one word here, as `$x=1` is: the name, the sign and a plain value. A `+` in front of it is part of the sign.
      const sign = word !== undefined && items.length > from && /^[-+*/%?]+$/.test(word.text) ? word.text : ''

      if (word === undefined || sign !== '') word = items.pop() as Word

      put(sign)
      i++
      while (i < n && (BLANK.test(src.charAt(i)) || LINE_END.test(src.charAt(i)))) i++

      const into = put('=')

      into.sets = into.text.length
      part = into.text.length
      parts = []

      if (SINGLE.includes(src.charAt(i)) || DOUBLE.includes(src.charAt(i)) || /\d/.test(src.charAt(i))) continue

      flush()
      from = items.length
    } else if ((c === '>' && (word === undefined || /^(?:\d|\*)$/.test(word.text))) || (c === '<' && word === undefined)) {
      // A number glued to the operator is a stream (`2>`), not a word.
      word = undefined

      if (c === '<' && next === '<' && src.charAt(i + 2) !== '<') {
        i = behindText(src, i + 2, sure)
        continue
      }

      while (i < n && '<>'.includes(src.charAt(i))) i++

      const stream = src.charAt(i) === '&' ? /^&\d/.exec(src.slice(i, i + 2)) : null

      if (stream !== null) i += 2
      else redirect = c === '>' ? 'out' : 'in'
    } else if (c === '.' && word !== undefined && !word.quoted && /^-[A-Za-z_][^:.,]*$/.test(word.text)) {
      // A switch with one dash ends at a dot: `-fversion=1.2` is two words.
      flush()
      put(c)
      i++
    } else {
      const into = put(c)

      if (c === '*' || c === '?' || c === '[') into.wild = true

      i++
    }
  }

  flush()

  return { items }
}

/**
 * A text as `cmd /c` reads it: `^` and the quotes are taken off, `&`, `&&`, `|`, `||` and brackets stand between commands
 * outside double quotes, an `@` in front of a command only silences it, and `#`, `'` and the backtick mean nothing.
 */
export function cutCmd(src: string): Item[] {
  const items: Item[] = []
  let word: Word | undefined
  let redirect: 'in' | 'out' | undefined
  let quoted = false

  const put = (text: string, quote = false): void => {
    word ??= { text: '', quoted: false, redirect: redirect !== undefined, out: redirect === 'out' }
    word.text += text
    word.quoted ||= quote
  }

  const flush = (): void => {
    if (word !== undefined) {
      items.push(word)
      redirect = undefined
    }

    word = undefined
  }

  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i)

    if (c === '"') {
      quoted = !quoted
      put('', true)
    } else if (c === '\n' || (!quoted && '&|()'.includes(c))) {
      flush()
      items.push({ op: c })
      redirect = undefined
      quoted = false
    } else if (quoted) {
      put(c)
    } else if (c === '^') {
      if (src.charAt(++i) !== '\n') put(src.charAt(i))
    } else if (c === ' ' || c === '\t' || (';,='.includes(c) && (items.length === 0 || 'op' in (items.at(-1) ?? {})))) {
      // In front of a command and right behind its name these three are blanks to cmd.
      flush()
    } else if (c === '<' || c === '>') {
      const stream = word !== undefined && /^\d$/.test((word as Word).text)

      if (stream) word = undefined
      else flush()

      while (src.charAt(i + 1) === '>') i++
      if (src.charAt(i + 1) === '&') i += 2
      else redirect = c === '>' ? 'out' : 'in'
    } else if (c !== '@' || word !== undefined || !(items.length === 0 || 'op' in (items.at(-1) ?? {}))) {
      put(c)
    }
  }

  flush()

  return items
}
