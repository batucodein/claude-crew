// How a POSIX shell (sh, bash, zsh) cuts a line into commands and words, and what every reader of a line shares: the
// shape of a word. PowerShell and cmd cut otherwise: src/core/windows.ts. Pure. What the words mean is no matter of this
// file: src/core/guard.ts judges them.
//
// This reader may never miss a command that would run. Where the shells differ, or where the end of something is only a
// guess, it says so (`Word.torn`, `Word.maybe`, `Word.rest`) or gives more commands than there are. The other reader of a
// line, `commandsOf` in src/core/shapes.ts, has the opposite aim: it may never say it knows a line that it does not.

export type Word = {
  text: string
  /** The word with the backslashes kept that a POSIX shell drops (`..\payments` typed for Bash), when that differs. */
  alt?: string
  quoted: boolean
  /** It follows a redirection: a file, whatever it looks like. */
  redirect: boolean
  /** That redirection writes (`>`, `>>`, `<>`), as against `<`. */
  out: boolean
  /** A heredoc body, or a here-string of PowerShell's (`here`): a script when it feeds a shell or an interpreter. A heredoc is no argument; a here-string is one. */
  heredoc?: boolean
  here?: boolean
  /** The commands that the shell itself runs inside it: what stands in `$(…)` or backticks between double quotes, or in a heredoc whose mark is not quoted. */
  runs?: string[]
  /** Texts in it that only some shell runs, or that are a heredoc only where this line is a shell's: judged as what may be a command line. */
  maybe?: string[]
  /** It holds a `'` that two shells read in two ways, so where it ends is a guess. */
  torn?: boolean
  /** All that stands behind a quote in it that nothing closes. */
  rest?: string
  /** It holds a group glued to it (`pay(ments)`): a name pattern in zsh, whose expansion is not read here. */
  glob?: boolean
  /** A `*`, a `?` or a `[` stands in it outside quotes: a shell puts the names that fit in its place. */
  wild?: boolean
  /** PowerShell: it fills a variable or an entry of `@{…}`. Its value, if it is a plain one, begins here in `text`; else a command follows: `$x = git push`. */
  sets?: number
  /** PowerShell: the parts of a list in one word: `'pr','merge'`. */
  parts?: string[]
}
/** `glued`: a closing bracket behind which the word goes on (`$(pwd)/src`). `reads`: PowerShell's dot, which runs a file in the shell of the line. */
export type Item = Word | { op: string; glued?: boolean; reads?: boolean }
/** `end`: where the bracket stands that closes what was read, for one that began behind a `$(`. */
export type Cut = { items: Item[]; end?: number }

/** Text of `$(…)` in `$(…)` that is still followed: a text nested deeper is no command line anybody typed. */
export const MAX_NEST = 8

/** The most characters of a `${…}` or an arithmetic one: a text full of openings is not read to its end for each of them. */
const MAX_EXPANSION = 300

/** Why no end of a `${…}` or a figure is told: it is no figure, the text is over before it closes, it is too long to say. */
const NONE = -1
const OPEN = -2
const LONG = -3

/**
 * Where a `${…}` that begins at `i` ends, or a figure `$((…))` / `((…))`: in both a bracket, a `#` and a `<<` are ordinary
 * characters. Two brackets stand together at the end of a figure; where the inner one closes alone, a subshell begins the
 * command: `((a) | (b))`. `quotes`: the characters that quote in it.
 */
function endOf(src: string, i: number, quotes: string): number {
  const curly = src.startsWith('${', i)
  const [opens, closes] = curly ? ['{', '}'] : ['(', ')']
  let open = curly ? 1 : 2
  let quote = ''

  for (let j = curly || src.charAt(i) === '(' ? i + 2 : i + 3; j < src.length; j++) {
    if (j >= i + MAX_EXPANSION) return LONG

    const c = src.charAt(j)

    if (c === '\\') j++
    else if (quote !== '') quote = c === quote ? '' : quote
    else if (quotes.includes(c)) quote = c
    else if (c === opens) open++
    else if (c === closes) {
      open--

      if (open === 0) return j
      if (!curly && open === 1 && src.charAt(j + 1) !== ')') return NONE
    }
  }

  return OPEN
}

/** What a shell runs in a piece of a line that begins at an index, the piece's last character, and whether that is a guess (`Word.torn`). */
type Run = { runs: string[]; maybe?: string[]; end: number; torn?: boolean }

/**
 * A `${…}` or a figure that begins at `i`: only what stands in `$(…)` or backticks in it is run, or all of it (`${ …; }`
 * of a new shell; a `((…))` in a shell that knows no figures). `within`: between double quotes. There a `'` quotes for
 * bash and is an ordinary character for zsh, and so is every quote in a figure; where both find an end and not the same
 * one, it is torn.
 */
function expansionAt(src: string, i: number, within: boolean, nest: number): Run | undefined {
  const curly = src.startsWith('${', i)
  const quoting = endOf(src, i, `"'`)
  // Without a quote in it both read the same.
  const plain = (curly && !within) || !/["']/.test(src.slice(i, i + MAX_EXPANSION)) ? quoting : endOf(src, i, curly ? '"' : '')
  const end = plain > 0 ? plain : quoting

  if (end < 0) return undefined

  const torn = plain !== quoting && plain !== OPEN && quoting !== OPEN
  const text = src.slice(i + 2, curly ? end : end - 1)

  const runs = curly && /^[\s|]/.test(text) ? [text.slice(1)] : runsIn(text, nest)

  return { runs, end, torn, ...(src.charAt(i) === '(' ? { maybe: [text] } : {}) }
}

/** Where the backtick at `i` is closed; -1 where nothing closes it. */
function backtickEnd(src: string, i: number): number {
  for (let j = i + 1; j < src.length; j++) {
    if (src.charAt(j) === '\\') j++
    else if (src.charAt(j) === '`') return j
  }

  return -1
}

/**
 * What the shell expands at `i`, and the commands it runs in that: a `$(…)`, backticks, a `${…}` and a figure
 * (`expansionAt`). The quotes, brackets and heredocs of a command are its own: `"$(cat <<'E' … E)"`, the usual way to type
 * a commit message, ends at the bracket behind the heredoc whatever the message holds. Undefined where nothing begins,
 * and where no end is found: `leftOpen` answers for that.
 */
function runAt(src: string, i: number, nest: number): Run | undefined {
  const expanded = src.startsWith('${', i) || src.startsWith('$((', i) ? expansionAt(src, i, true, nest) : undefined

  if (expanded !== undefined) return expanded

  if (src.startsWith('$(', i)) {
    const end = nest < MAX_NEST ? cut(src, i + 2, nest + 1, false).end : undefined

    return end === undefined ? undefined : { runs: [src.slice(i + 2, end)], end }
  }

  const end = src.charAt(i) === '`' ? backtickEnd(src, i) : -1

  // The shell takes one layer of backslashes off before it runs it: backticks in backticks are typed with them.
  return end < 0 ? undefined : { runs: [src.slice(i + 1, end).replace(/\\([`$\\"])/g, '$1')], end }
}

/**
 * A `$(` for which no end is found. A shell runs nothing of such a line; but where the end was only missed here, it
 * runs all of it: so what follows is judged as commands.
 */
export function leftOpen(src: string, i: number): string | undefined {
  return src.startsWith('$(', i) ? src.slice(i + 2) : undefined
}

/** The commands that a shell runs inside a heredoc body it expands. */
function runsIn(text: string, nest: number): string[] {
  const out: string[] = []

  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) === '\\') {
      i++
      continue
    }

    const found = runAt(text, i, nest)
    const rest = found === undefined ? leftOpen(text, i) : undefined

    if (rest !== undefined) return [...out, rest]
    if (found === undefined) continue

    out.push(...found.runs)
    i = found.end
  }

  return out
}

/**
 * A heredoc whose body follows the line. `tabs`: typed with `<<-`, tabs in front of its end mark do not count. `live`: its
 * mark is not quoted, so the shell expands the body. `inside`: it stands right in a `$(…)`.
 */
type Waiting = { mark: string; tabs: boolean; live: boolean; inside: boolean; body: Word }

/** The end mark of a heredoc, as the shell makes it of the word at `i`: `E`, `'a b'`, `E\ F`, `""`. */
export function markAt(src: string, i: number): { mark: string; live: boolean; end: number } {
  let mark = ''
  let live = true
  let quote = ''
  let j = i

  for (; j < src.length; j++) {
    const c = src.charAt(j)

    if (quote === '' && ' \t\n;&|<>()'.includes(c)) break

    if (c === quote) quote = ''
    else if (quote === '' && (c === '"' || c === "'")) quote = c
    else if (c === '\\' && (quote === '' || (quote === '"' && '\\"$`'.includes(src.charAt(j + 1))))) mark += src.charAt(++j)
    else mark += c

    if (quote !== '' || c === '\\') live = false
  }

  return { mark, live, end: Math.min(j, src.length) }
}

/** The text that was last asked for the lines that can end a heredoc, and where each of them stands last (`lineKey`). */
let marks: { src: string; last: Map<string, number> } = { src: '', last: new Map() }

function lineKey(mark: string, tabs: boolean, bracket: boolean): string {
  return `${tabs ? '-' : ' '}${bracket ? ')' : ' '}${mark}`
}

/** Whether a line behind `i` ends such a heredoc (see `Waiting`). */
export function endsBehind(src: string, i: number, mark: string, tabs: boolean, inside: boolean): boolean {
  if (marks.src !== src) {
    const last = new Map<string, number>()
    let at = 0

    for (const line of src.split('\n')) {
      for (const cut of [false, true]) {
        const bare = cut ? line.replace(/^\t+/, '') : line

        last.set(lineKey(bare, cut, false), at)
        if (bare.includes(')')) last.set(lineKey(bare.slice(0, bare.indexOf(')')), cut, true), at)
      }

      at += line.length + 1
    }

    marks = { src, last }
  }

  return [false, ...(inside ? [true] : [])].some(bracket => (marks.last.get(lineKey(mark, tabs, bracket)) ?? -1) > i)
}

/**
 * Gives each waiting heredoc its body, the lines up to its end mark, and answers the index after them. The mark stands
 * alone in its line, as the shell wants it: a line of the text that only looks like it ends nothing. In a `$(…)` bash
 * also takes one with the closing bracket right behind it. Behind a number the text is read as commands too: `1 << 2`
 * is a figure in every other language, and a line that is only `2` ends nothing there.
 */
function afterHeredocs(src: string, start: number, waiting: Waiting[], nest: number): number {
  let i = start

  for (const { mark, tabs, live, inside, body } of waiting) {
    const lines: string[] = []
    let ended = false

    while (i < src.length && !ended) {
      const end = src.indexOf('\n', i)
      const line = src.slice(i, end < 0 ? src.length : end)
      const bare = tabs ? line.replace(/^\t+/, '') : line
      const closed = inside && bare.startsWith(`${mark})`)

      ended = closed || bare === mark
      i = closed ? i + line.indexOf(mark) + mark.length : end < 0 ? src.length : end + 1

      if (!ended) lines.push(line)
    }

    body.text = lines.join('\n')

    if (live) body.runs = runsIn(body.text, nest)
    if (live && /^\d+$/.test(mark)) body.maybe = [body.text.replace(/<<(?=-?[ \t]*\d)/g, '  ')]
  }

  return i
}

const ESCAPES: Readonly<Record<string, string>> = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }

/** What a backslash at `i` stands for between `$'` and `'`, a character by its number too (`\x70`, `\160`, `\u0070`), and how long it is. */
function escaped(src: string, i: number): { text: string; length: number } {
  const next = src.charAt(i + 1)
  const number = /^(?:x([0-9A-Fa-f]{1,2})|u([0-9A-Fa-f]{1,4})|U([0-9A-Fa-f]{1,8})|([0-7]{1,3}))/.exec(src.slice(i + 1, i + 10))

  if (number === null) return { text: ESCAPES[next] ?? next, length: 2 }

  const code = number[4] === undefined ? parseInt(number[1] ?? number[2] ?? number[3] ?? '', 16) : parseInt(number[4], 8)

  return { text: code > 0x10ffff ? '' : String.fromCodePoint(code), length: 1 + number[0].length }
}

/** The line as a POSIX shell cuts it. `sure`: a shell runs it, it is no text of another language. */
export function cutSh(src: string, sure: boolean): Item[] {
  return cut(src, 0, 0, sure).items
}

// Redirections disappear; the word after one is marked. Comments are skipped; a heredoc body becomes one marked word. A
// command inside a command (`$(…)`, backticks, `<(…)`) leaves a `$` where its output would stand, and follows as a
// command of its own. `nest` > 0: `start` lies behind a `$(` in quotes; the reading stops at the bracket that closes it,
// and `end` is where that stands.
function cut(src: string, start: number, nest: number, sure: boolean): Cut {
  const n = src.length
  const items: Item[] = []
  let waiting: Waiting[] = []
  let word = ''
  let kept = ''
  let started = false
  let quoted = false
  let redirect = false
  let out = false
  let glob = false
  let wild = false
  let runs: string[] = []
  let maybe: string[] = []
  let torn = false
  let rest: string | undefined
  // The open brackets, true for the one of a `$(`; `case`s that are not over, in which the `)` behind a pattern closes
  // nothing; and whether a `$(` in quotes was found that nothing closes.
  const open: boolean[] = []
  let cases = 0
  let unclosed = false
  let i = start

  const put = (text: string, keptText = text): void => {
    word += text
    kept += keptText
    started = true
  }

  /** The next word begins a command: nothing stands in front of it but what may. */
  const first = (): boolean => {
    let at = items.length - 1

    for (let last = items[at]; last !== undefined && !('op' in last) && (last.redirect || /^[A-Za-z_]\w*=/.test(last.text)); last = items[--at]);

    const last = items[at]

    return last === undefined || 'op' in last || /^(?:if|then|elif|else|while|until|do|!)$/.test(last.text)
  }

  /** What follows is still the word that a bracket interrupted: `a$(b)#c`. */
  const goesOn = (): boolean => {
    const last = items.at(-1)

    return last !== undefined && 'glued' in last
  }

  const flush = (): void => {
    if (started) {
      if (!quoted && (word === 'case' || word === 'esac') && first()) cases = word === 'case' ? cases + 1 : Math.max(0, cases - 1)

      items.push({ text: word, ...(kept === word ? {} : { alt: kept }), quoted, redirect, out, ...(glob ? { glob: true } : {}), ...(wild ? { wild: true } : {}), ...(torn ? { torn } : {}), ...(runs.length > 0 ? { runs } : {}), ...(maybe.length > 0 ? { maybe } : {}), ...(rest === undefined ? {} : { rest }) })
      redirect = false
      out = false
      glob = false
      wild = false
      torn = false
      runs = []
      maybe = []
    }

    word = ''
    kept = ''
    started = false
    quoted = false
  }

  // Behind a quote from `from` on: nothing closes it when the line is over.
  const unended = (from: number): void => {
    if (i >= n) rest = src.slice(from)
  }

  // `at`: where a closing bracket stands.
  const op = (text: string, at = n): void => {
    flush()
    items.push(/[^\s;|&<>()]/.test(src.charAt(at + 1)) ? { op: text, glued: true } : { op: text })
    redirect = false
    out = false
  }

  while (i < n) {
    const c = src.charAt(i)
    const next = src.charAt(i + 1)
    // A `$(…)` outside quotes is cut into words here: it is a part of this very line.
    const expanded = src.startsWith('${', i) || src.startsWith('$((', i) || (c === '(' && next === '(' && !started) ? expansionAt(src, i, false, nest) : undefined

    if (c === '\n') {
      op('\n')
      i = waiting.length > 0 ? afterHeredocs(src, i + 1, waiting, nest) : i + 1
      waiting = []
    } else if (c === ' ' || c === '\t') {
      flush()
      i++
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1)

      quoted = true
      put(src.slice(i + 1, end < 0 ? n : end))

      const from = i + 1

      i = end < 0 ? n : end
      unended(from)
      i++
    } else if (c === '"') {
      const from = i + 1

      put('')
      quoted = true

      for (i++; i < n; i++) {
        const d = src.charAt(i)
        const e = src.charAt(i + 1)
        const found = unclosed ? undefined : runAt(src, i, nest)

        if (found !== undefined) {
          runs.push(...found.runs)
          torn ||= found.torn === true
          put(src.slice(i, found.end + 1))
          i = found.end
        } else if (d === '"') {
          break
        } else if (d === '\\' && e !== '' && '"\\$`\n'.includes(e)) {
          put(e === '\n' ? '' : e)
          i++
        } else {
          const rest = unclosed ? undefined : leftOpen(src, i)

          if (rest !== undefined) {
            unclosed = true
            runs.push(rest)
          }

          put(d)
        }
      }

      unended(from)
      i++
    } else if (c === '\\' && next === '\n') {
      i += 2
    } else if (c === '$' && next === "'") {
      // `$'it\'s'`: here a backslash escapes, the quote too.
      const from = i + 2

      put('')
      quoted = true

      for (i += 2; i < n && src.charAt(i) !== "'"; i++) {
        if (src.charAt(i) !== '\\') {
          put(src.charAt(i))
          continue
        }

        const { text, length } = escaped(src, i)

        put(text, src.slice(i, i + length))
        i += length - 1
      }

      unended(from)
      i++
    } else if (c === '$' && next === '"') {
      // Quotes with a prefix.
      i++
    } else if (expanded !== undefined) {
      runs.push(...expanded.runs)
      maybe.push(...(expanded.maybe ?? []))
      torn ||= expanded.torn === true
      put(src.slice(i, expanded.end + 1))
      i = expanded.end + 1
    } else if (c === '\\' && next !== '') {
      // A POSIX shell drops the backslash. Before white space, a quote or an operator that is all it can mean; before
      // anything else the word is also kept as typed, since it may be a Windows path.
      if (' \t\'"`;&|<>()$#'.includes(next)) put(next)
      else put(next, '\\' + next)

      i += 2
    } else if (c === '`') {
      const found = runAt(src, i, nest)

      put('$')
      op('(')

      // One that is not closed: what follows is read as its command.
      if (found === undefined) {
        open.push(false)
        i++
      } else {
        for (const run of found.runs) items.push(...cutSh(run, sure))

        op(')', found.end)
        i = found.end + 1
      }
    } else if (c === '#' && !started && !goesOn()) {
      const end = src.indexOf('\n', i)

      i = end < 0 ? n : end
    } else if (c === '=' && !started && (/[\w/]/.test(next) || (/["'\\]/.test(next) && first()))) {
      // `=git push`: to zsh that is the path of the program, wherever it stands. To the others it is a name nothing has.
      i++
    } else if (c === '(' && started && next !== ')' && !/[$=]$/.test(word)) {
      // zsh reads a group glued to a word as part of one name pattern: `pay(ments)` is `payments`, `p(a|b)` two
      // names. A POSIX reading cuts the word here and judges `pay` alone. The word is cut as before (code in a
      // string reads the same) and marked; what the pattern stands for is not worked out (see `GLOB_DENY`).
      // Not glued: `f() {`, `a=(1 2)`, `$(cmd)`.
      glob = true
      open.push(false)
      op(c)
      i++
    } else if (c === ';' || c === '(' || c === ')') {
      if (nest > 0 && c === ')' && open.length === 0 && cases === 0) {
        flush()

        return { items, end: i }
      }

      if (c === '(') open.push(word.endsWith('$'))
      if (c === ')') open.pop()

      op(c, c === ')' ? i : n)
      i++
    } else if (c === '|') {
      op(next === '|' ? '||' : '|')
      i += next === '|' ? 2 : 1
    } else if (c === '&' && next === '&') {
      op('&&')
      i += 2
    } else if (c === '&' && next === '>') {
      flush()
      i++
    } else if (c === '&') {
      op('&')
      i++
    } else if ((c === '{' || c === '}') && !started && (next === '' || /\s/.test(next) || (c === '}' && ';)|&'.includes(next)))) {
      op(c)
      i++
    } else if (c === '{' && next !== '#' && sure && !started && first() && !/^\{[^\s{}]*(?:,|\.\.)[^\s{}]*\}/.test(src.slice(i, i + 200))) {
      // `{git push}`: zsh needs no blank there. Not `{a,b}`, which every shell makes words of.
      op(c)
      i++
    } else if (c === '<' || c === '>') {
      const index = started && /[$\w]\[[^\]]*$/.test(word)

      // A number glued to the operator is a file descriptor (`2>`), not a word.
      if (started && !quoted && /^(\d+|\*)$/.test(word)) {
        word = ''
        kept = ''
        started = false
      } else {
        flush()
      }

      if (c === '<' && next === '<' && src.charAt(i + 2) !== '<') {
        const tabs = src.charAt(i + 2) === '-'

        i += tabs ? 3 : 2
        while (src.charAt(i) === ' ' || src.charAt(i) === '\t') i++

        const { mark, live, end } = markAt(src, i)

        i = end

        const inside = open.at(-1) ?? nest > 0
        // Where no line is its mark, all that follows is the text of a shell's heredoc. But a number, an index (`a[1<<n]`)
        // and a text of another language say that something is shifted, an odd mark may only be misread here, and in
        // brackets one shell ends the text with them.
        const endless = sure && !index && open.length === 0 && /^[\w.-]+$/.test(mark) && /\D/.test(mark)

        if (endless || ((mark !== '' || !live) && endsBehind(src, i, mark, tabs, inside))) {
          const body: Word = { text: '', quoted: true, redirect: false, out: false, heredoc: true }

          items.push(body)
          waiting.push({ mark, tabs, live, inside, body })
        }
      } else {
        const from = i

        while (i < n && '<>|'.includes(src.charAt(i))) i++

        const sign = src.slice(from, i)
        const fd = src.charAt(i) === '&' ? /^&(\d+|-)/.exec(src.slice(i, i + 8)) : null

        // `>&2` joins two streams and names no file; `<(cmd)` is the name of a file that the shell puts there;
        // everything else is followed by its target.
        if (fd !== null) {
          i += fd[0].length
        } else if (sign.length === 1 && src.charAt(i) === '(') {
          put('$')
        } else {
          if (src.charAt(i) === '&') i++

          redirect = true
          out = sign.includes('>')
        }
      }
    } else {
      if (c === '*' || c === '?' || c === '[') wild = true

      put(c)
      i++
    }
  }

  flush()

  return { items }
}
