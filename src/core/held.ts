// What a line puts into its own variables, for src/core/guard.ts: `G=git; $G push origin main` is a push, and `$c = 'git
// push'; iex $c` is one. Pure. Only what the line itself types counts: a plain text, a list of them, and the program that
// `which gh` or `(Get-Command gh).Source` finds. What a file, the environment or another command holds is not known here.

import type { Item, Word } from './lines'

/**
 * One place that fills a variable: the item `from`. What it holds then is there for sure for every command up to the item
 * `until`; for none (`until` is `from`) where the place may not run at all (`[ -n "$X" ] && D=--dry-run`) or runs in a
 * shell of its own. `block`: the block it stands in. `values`: what it may hold, each a word or a list of words; none where
 * that is not known here.
 */
type Fill = { from: number; until: number; block: number; values: string[][] }

/** What one variable is filled with in a line, in the order of the line. `loose`: something else in it may fill it too. */
export type Held = { fills: Fill[]; loose: boolean }

/** The variables of a line by their names, those of PowerShell in small letters; the block that each item stands in; and the commands after which any variable may hold something else (`. ./env`, `eval "$X"`). */
export type Vars = { names: ReadonlyMap<string, Held>; block: readonly number[]; stirs: readonly number[] }

export const NO_VARS: Vars = { names: new Map(), block: [], stirs: [] }

/**
 * The line with every program that a bracket looks up at the start of a command in the bracket's place: `& (Get-Command
 * git) push`, `$(which gh) pr merge 3`. What stands in the bracket is still there, as a command of its own in front.
 */
export function lookedUp(items: Item[], ps: boolean, cut: (text: string) => readonly Item[]): Item[] {
  if (!items.some(item => !('op' in item) && item.text.startsWith('$'))) return items

  const out: Item[] = []
  // Nothing but what starts a command stands in front of it: `sudo -n $(which git) push`.
  let front = true

  for (let i = 0; i < items.length; i++) {
    const word = wordAt(items, i)

    if (word === undefined || !front || !word.text.startsWith('$')) {
      if (items[i] !== undefined) out.push(items[i] as Item)

      front = word === undefined || (front && (STARTS.test(word.text) || FRONT.test(word.text) || SH_SET.test(word.text)))
      continue
    }

    front = false

    const brackets = word.text === '$' && opAt(items, i + 1) === '('
    const inside = brackets ? bracketed(items, i + 2) : undefined
    const found = brackets ? (inside === undefined ? undefined : printed(inside.words, inside.piped)) : !ps && word.runs !== undefined ? valueSh(items, i, word, word.text, cut) : undefined
    const close = brackets && found !== undefined ? items.findIndex((item, j) => j > i && 'op' in item && item.op === ')') : i

    if (found === undefined) {
      out.push(word)
      continue
    }

    // Without quotes a POSIX shell makes several words of it: `$(echo npm publish)`.
    const texts = !ps && !word.quoted ? found.flatMap(text => text.split(/\s+/).filter(one => one !== '')) : found

    out.push(...(brackets ? items.slice(i + 2, close) : [word]), { op: ';' }, ...texts.map(text => ({ text, quoted: true, redirect: false, out: false })))
    i = close

    // `(Get-Command git).Source`
    if (brackets && 'glued' in (items[close] ?? {}) && wordAt(items, close + 1)?.text.startsWith('.') === true) i++
  }

  return out
}

/** What starts the command behind it, and its flags. */
const STARTS = /^(?:sudo|doas|env|command|builtin|exec|nohup|time|nice|setsid|noglob|-.*)$/

/** The most characters that are put in the place of variables in one text. */
const MAX_FILLED = 60_000

/** The most ways in which one command is read: each value of a variable with each one of the others. */
const MAX_WAYS = 200

/** The most words that the value of one assignment is read from. */
const MAX_VALUE = 200

/** The most words of a loop that are each put in the place of its variable. */
const MAX_LOOP = 20

const SH_SET = /^([A-Za-z_]\w*)=(.*)$/s
/** Words that may stand in front of an assignment. */
const FRONT = /^(?:export|declare|typeset|local|readonly|if|then|elif|else|while|until|do|!|\{)$/
/** What stands in front of the `=`, where that is one variable: `[string]$x`. A scope is no part of its name. */
const PS_NAME = /^(?:\[[\w.[\]]+\])?\$\{?(?:(?:script|global|local|private):)?([\w:]+)\}?$/i
const SH_REF = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(?:\[[@*]\])?\})$/
const PS_REF = /^[$@](?:\{([\w:]+)\}|(?:(?:script|global|local|private):)?([\w:]+))$/i

function refOf(word: Word, ps: boolean): string | undefined {
  const found = word.heredoc === true || word.redirect ? null : (ps ? PS_REF : SH_REF).exec(word.text)
  const name = found?.[1] ?? found?.[2]

  return ps ? name?.toLowerCase() : name
}

/** The names of variables that a word mentions, in any way. */
function namesIn(text: string, ps: boolean): string[] {
  return [...text.matchAll(/[$@]\{?[!#]?(?:\w+:)?([A-Za-z_]\w*)/g)].map(found => (ps ? (found[1] ?? '').toLowerCase() : (found[1] ?? '')))
}

/** What these words print, where that is typed in them: a program that is looked up, a path that is put together, a text. `piped`: another command gets it, which only picks one of several programs. Undefined: something else. */
function printed(words: readonly Word[], piped = false): string[] | undefined {
  const [verb = '', ...rest] = words.map(word => word.text)
  const name = verb.toLowerCase().replace(/\.exe$/, '')
  const plain = rest.filter((text, i) => !text.startsWith('-') && !/^-(?!name$|all$)[a-z]/i.test(rest[i - 1] ?? ''))

  if (['which', 'where', 'get-command', 'gcm'].includes(name)) return [plain[0] ?? rest.at(-1) ?? '']
  if (piped) return undefined
  if ((name === 'command' && rest[0] === '-v') || (name === 'type' && /^-[pP]$/.test(rest[0] ?? ''))) return [rest[1] ?? '']
  if (name === 'echo') return [rest.slice(Math.max(0, rest.findIndex(text => !/^-[neE]+$/.test(text)))).join(' ')]
  if (name === 'join-path') return [plain.at(-1) ?? '']
  if (words.length > 0 && words.every(word => word.quoted && word.runs === undefined)) return words.flatMap(word => word.parts ?? [word.text])

  return undefined
}

function opAt(items: readonly Item[], i: number): string | undefined {
  const item = items[i]

  return item !== undefined && 'op' in item ? item.op : undefined
}

function wordAt(items: readonly Item[], i: number): Word | undefined {
  const item = items[i]

  return item === undefined || 'op' in item ? undefined : item
}

/** The words from `i` on up to the bracket that closes, or to a pipe (`piped`); line ends left out. Undefined: something else stands in it. */
function bracketed(items: readonly Item[], i: number): { words: Word[]; piped: boolean } | undefined {
  const words: Word[] = []

  for (let j = i; j < items.length; j++) {
    const word = wordAt(items, j)
    const op = opAt(items, j)

    if (word !== undefined) words.push(word)
    else if (op !== '\n') return op === ')' || op === '|' ? { words, piped: op === '|' } : undefined
  }

  return undefined
}

/** The entries of an `@{…}` whose first item stands at `i`, as the switches they are to a command: `@{ FilePath='gh' }` → `-FilePath gh`. */
function entries(items: readonly Item[], i: number): string[] {
  const out: string[] = []

  for (let j = i; j < items.length && opAt(items, j) !== '}'; j++) {
    const word = wordAt(items, j)

    if (word?.sets === undefined) continue

    const list = word.text.length === word.sets && opAt(items, j + 2) === '(' ? bracketed(items, j + 3) : undefined

    out.push(`-${word.text.slice(0, word.sets - 1).trim()}`, ...(list === undefined ? (word.parts ?? [word.text.slice(word.sets)]) : list.words.flatMap(one => one.parts ?? [one.text])))
  }

  return out
}

/** The value of an assignment of PowerShell's at `i`. */
function valuePs(items: readonly Item[], i: number, word: Word, sets: number): string[] | undefined {
  // One that goes on (`'git pu' + 'sh'`) is not known.
  if (word.text.length > sets) return wordAt(items, i + 1) === undefined ? (word.parts ?? [word.text.slice(sets)]) : undefined

  const next = wordAt(items, i + 1)

  if (next?.here === true) return [next.text]
  if (next === undefined && opAt(items, i + 1) === '{') return entries(items, i + 2)

  // `(Get-Command gh).Source`, `@('pr', 'merge')`; without the `$` in front, where nothing stands before the bracket.
  const open = opAt(items, i + 1) === '(' ? i + 1 : next?.text === '$' && opAt(items, i + 2) === '(' ? i + 2 : -1

  if (open < 0) {
    const words: Word[] = []

    for (let j = i + 1; wordAt(items, j) !== undefined; j++) {
      // `$a = $b = 'x'`, and more words than a value has.
      if (wordAt(items, j)?.sets !== undefined || words.length === MAX_VALUE) return undefined

      words.push(wordAt(items, j) as Word)
    }

    return printed(words)
  }

  const inside = bracketed(items, open + 1)

  return inside === undefined ? undefined : printed(inside.words, inside.piped)
}

/** The value of an assignment of a POSIX shell at `i`: `text` stands behind the `=`. `cut`: reads what stands in a `$(…)` between quotes. */
function valueSh(items: readonly Item[], i: number, word: Word, text: string, cut: (text: string) => readonly Item[]): string[] | undefined {
  const inside = opAt(items, i + 1) === '(' ? bracketed(items, i + 2) : undefined

  if (text === '' && opAt(items, i + 1) === '(') return inside?.piped === false ? inside.words.map(one => one.text) : undefined
  if (text === '$' && opAt(items, i + 1) === '(') return inside === undefined ? undefined : printed(inside.words, inside.piped)
  if (word.runs === undefined) return [text]

  const [run = ''] = word.runs
  const inner = text === `$(${run})` ? cut(run) : []

  return inner.some(item => 'op' in item) ? undefined : printed(inner as Word[])
}

/** What a block of a line is: brackets, `{…}`, the keywords of a POSIX shell, and what stands behind `&&` and `||`. `body`: that of a function. */
type Block = { kind: 'line' | '(' | '{' | 'if' | 'branch' | 'loop' | 'case' | '&&' | '||'; id: number; body?: true }

/** A command while it is read. `sets`: its assignments. `alone`: nothing else stands in it so far. `sure`: it is no part of a pipe and does not begin behind a bracket (`a) D=1`, `for x (a b) D=1`). */
type Reading = { sets: number[]; alone: boolean; front: boolean; sure: boolean }

/** What opens a block of a POSIX shell, and what closes it. */
const OPENS: Readonly<Record<string, Block['kind']>> = { if: 'if', while: 'loop', until: 'loop', for: 'loop', foreach: 'loop', select: 'loop', repeat: 'loop', case: 'case' }
const CLOSES: Readonly<Record<string, Block['kind']>> = { fi: 'if', done: 'loop', end: 'loop', esac: 'case' }

/**
 * The blocks of a line: for each item the one it stands in, for each block the item where it ends, for each `(…)` that a
 * `{…}` follows that one (`foreach (…) {…}`), and the assignments that run whenever their block does, in the shell of the
 * line. `later`: the assignments and the like in the body of a function, which run whenever it is called. Where a keyword or
 * a bracket is missing, a block ends too late: only for a line that no shell takes.
 */
function blocksOf(items: readonly Item[], ps: boolean): { block: number[]; ends: number[]; body: ReadonlyMap<number, number>; runs: ReadonlySet<number>; later: ReadonlySet<number> } {
  const block: number[] = []
  const ends: number[] = [items.length]
  const body = new Map<number, number>()
  const runs = new Set<number>()
  const later = new Set<number>()
  // How many bodies of functions (`f() {…}`, `function f {…}`) and how many `case` are open here.
  let bodies = 0
  let cases = 0
  const open: Block[] = [{ kind: 'line', id: 0 }]
  const outer: Reading[] = []
  const fresh = (sure = true): Reading => ({ sets: [], alone: true, front: true, sure })
  let command = fresh()
  let closed = -1
  // The pattern of a `case` stands here: behind its `in`, and behind the `;;` of the branch before.
  let pattern = false
  // The body of a function comes next, in this line or a later one: `f()`, `function f`, `function f ($x)`.
  let header: '' | 'f()' | 'function' = ''

  const top = (): Block => open.at(-1) ?? { kind: 'line', id: 0 }
  const begin = (kind: Block['kind'], isBody = false): void => {
    ends.push(items.length)
    open.push({ kind, id: ends.length - 1, ...(isBody ? { body: true } : {}) })
    if (isBody) bodies += 1
    if (kind === 'case') cases += 1
  }
  const pop = (i: number): void => {
    const last = open.pop()

    if (last === undefined) return

    ends[last.id] = i
    closed = last.id
    if (last.body === true) bodies -= 1
    if (last.kind === 'case') cases -= 1
  }
  const unchain = (i: number): void => {
    while (top().kind === '&&' || top().kind === '||') pop(i)
  }
  /** Ends the nearest block of this kind and all in it; nothing where there is none. */
  const leave = (i: number, kind: Block['kind'], itself = true): boolean => {
    const at = open.findLastIndex(one => one.kind === kind)

    if (at < 1) return false

    while (open.length > (itself ? at : at + 1)) pop(i)

    return true
  }
  const over = (op: string, next: Item | undefined): void => {
    const piped = op === '|' || op === '&' || (ps && op === '\n' && next !== undefined && 'op' in next && next.op === '|')

    if (command.sure && !piped && (ps || command.alone)) for (const one of command.sets) runs.add(one)
  }

  items.forEach((item, i) => {
    const before = items[i - 1]
    const behind = before === undefined ? '\n' : 'op' in before ? before.op : ''

    if (bodies > 0) later.add(i)

    if (!('op' in item)) {
      if (!ps && command.front && !item.quoted) {
        const [opens, closes] = [OPENS[item.text], CLOSES[item.text]]

        if (opens !== undefined) begin(opens, header === 'f()')
        else if (closes !== undefined) leave(i, closes)
        else if (item.text === 'then') begin('branch')
        else if (/^(?:elif|else)$/.test(item.text) && leave(i, 'if', false)) begin('branch')
      }

      block[i] = top().id

      if (!ps && item.text === 'in' && top().kind === 'case') {
        pattern = true
        command = fresh()
        return
      }

      if (item.text === 'esac' && !item.quoted) pattern = false
      if (command.front && !item.quoted && (ps ? /^(?:function|filter)$/i : /^function$/).test(item.text)) header = 'function'
      else if (header === 'f()') header = ''

      if (ps ? item.sets !== undefined : command.front && SH_SET.test(item.text)) command.sets.push(i)
      else if (ps || (!item.redirect && item.heredoc !== true && !FRONT.test(item.text))) {
        command.front = command.front && !ps && (OPENS[item.text] !== undefined || CLOSES[item.text] !== undefined)
        command.alone = command.front
      }

      return
    }

    const { op } = item

    // A line that ends behind `&&`, `||` or `|` goes on in the next one; `|&` is a pipe; `& $git push` begins a command.
    const goesOn = (op === '\n' && /^(?:&&|\|\|?)$/.test(behind)) || (op === '&' && (behind === '|' || (ps && behind !== '')))

    // Each branch of a `case` is a block of its own, from the bracket of its pattern to the next one.
    const branch = op === ')' && cases > 0 && (pattern || open.findLastIndex(one => one.kind === 'case') > open.findLastIndex(one => one.kind === '('))

    if (branch) {
      leave(i, 'case', false)
      begin('branch')
      command = fresh(false)
      pattern = false
    }

    if (goesOn || pattern || branch) {
      block[i] = top().id
      return
    }

    const isBody = header !== '' && (op === '{' || (op === '(' && header === 'f()'))

    if (isBody || !/^[\n()]$/.test(op)) header = ''
    if (op === ')' && behind === '(' && !ps) header = 'f()'

    if (op === '(') {
      begin('(', isBody)
      outer.push(command)
      command = fresh()
    } else if (op === ')') {
      over(op, undefined)
      unchain(i)

      command = leave(i, '(') ? (outer.pop() ?? fresh(false)) : fresh(false)
      if (header === 'f()') command = fresh(false)

      if (command.alone && command.sets.length === 0) command.sure = false
    } else if (op === '{') {
      over(op, undefined)
      begin('{', isBody)

      if (behind === ')') body.set(closed, top().id)

      command = fresh()
    } else if (op === '}') {
      over(op, undefined)
      leave(i, '{')
      command = fresh(false)
    } else {
      over(op, items[i + 1])

      const mixed = top().kind === '||'

      if (op !== '&&' && op !== '|') unchain(i)
      if (op === '&&' && mixed) pop(i)
      if (op === '&&') begin(mixed ? '||' : '&&')
      if (op === '||') begin('||')

      command = fresh(op !== '|')

      if (cases > 0 && behind === ';' && op !== '\n') pattern = true
    }

    block[i] = top().id
  })
  over('\n', undefined)

  return { block, ends, body, runs, later }
}

/** What the variables of a line hold. */
export function heldIn(items: readonly Item[], ps: boolean, cut: (text: string) => readonly Item[]): Vars {
  const names = new Map<string, Held>()
  const written = new Map<string, number>()
  const write = (name: string): void => void written.set(name, (written.get(name) ?? 0) + 1)
  const { block, ends, body, runs, later } = blocksOf(items, ps)
  const fill = (name: string, from: number, values: string[][], surely: boolean): void => {
    const own = block[from] ?? 0
    const inside = body.get(own) ?? own
    const one = names.get(name) ?? { fills: [], loose: false }

    one.fills.push({ from, until: surely ? (ends[inside] ?? from) : from, block: inside, values })
    names.set(name, one)
    write(name)
  }
  // Only assignments, or a word that declares one, stand between here and the start of the command.
  let front = true
  // Names that keep what they hold, whatever comes: `readonly D=x`.
  const kept = new Set<string>()
  let keeps = false
  const stirs: number[] = []
  // Nothing but what starts a command stands in front: `builtin eval`, `>x . ./env`.
  let leads = true

  items.forEach((item, i) => {
    if ('op' in item) {
      if (item.reads === true) stirs.push(i)

      front = true
      leads = true
      keeps = false
      return
    }

    if (front && item.text === 'readonly') keeps = true
    if (leads && /^(?:\.|source|eval|iex|invoke-expression)$/i.test(item.text)) stirs.push(i)

    leads = leads && (item.redirect || STARTS.test(item.text) || FRONT.test(item.text) || SH_SET.test(item.text))

    const left = ps && item.sets !== undefined ? item.text.slice(0, item.sets - 1) : undefined
    const typed = !ps && front ? SH_SET.exec(item.text) : null
    const name = left === undefined ? typed?.[1] : PS_NAME.exec(left)?.[1]?.toLowerCase()

    if (name !== undefined) {
      const value = left === undefined ? valueSh(items, i, item, typed?.[2] ?? '', cut) : valuePs(items, i, item, item.sets ?? 0)

      fill(name, i, value === undefined ? [] : [value], runs.has(i))
      if (keeps) kept.add(name)
    }

    // `for V in status diff`, `foreach ($v in 'status', 'diff')`: one after the other.
    const loops = /^in$/i.test(wordAt(items, i + 1)?.text ?? '') && (wordAt(items, i - 1)?.text === 'for' || (ps && PS_REF.test(item.text)))

    if (loops) {
      const list: Word[] = []

      for (let j = i + 2; wordAt(items, j) !== undefined && list.length <= MAX_LOOP; j++) list.push(wordAt(items, j) as Word)

      const values = list.flatMap(word => word.parts?.filter(text => text !== '') ?? [word.text]).map(text => [text])

      fill(ps ? (refOf(item, ps) ?? item.text.toLowerCase()) : item.text, i, values, values.length > 0 && list.length <= MAX_LOOP && !values.some(([text = '']) => /[$`*?[{]/.test(text)))
    }

    // Another place that fills it: `$a, $b = …`, `$x += …`, `foreach ($x in …)`, `$x++`; `for V in …`, `read V`, `V+=x`, `Set-Variable V`.
    const more = name !== undefined || loops ? [] : ps && (left !== undefined || /(?:\+\+|--)$/.test(item.text) || /^in$/i.test(wordAt(items, i + 1)?.text ?? '')) ? namesIn(left ?? item.text, ps) : [/^([A-Za-z_]\w*)(?:\+?=|\[|$)/.exec(item.text)?.[1] ?? '']

    for (const one of more) write(ps ? one.toLowerCase() : one)

    if (typed === null && !FRONT.test(item.text)) front = false
  })

  // What else in the line may fill one: a name that stands there and is no plain `$V` (`printf -v V`, `read -rV`,
  // `declare -n r=V`, `${V:=x}`), and a new rule for where words end. In a POSIX shell each place that fills it holds the
  // name once.
  const named = new Map<string, number>()
  const mention = (one: string): void => void named.set(ps ? one.toLowerCase() : one, (named.get(ps ? one.toLowerCase() : one) ?? 0) + 1)

  for (const item of items) {
    if ('op' in item) continue

    for (const [one] of item.text.replace(/[$@](?:\w+|\{\w+\})/g, ' ').matchAll(/[A-Za-z_]\w*/g)) mention(one)
    if (/^-\w{2,40}$/.test(item.text)) for (let i = 2; i < item.text.length; i++) mention(item.text.slice(i))
  }

  for (const [one, { fills }] of names) {
    if ((written.get(one) ?? 0) > fills.length || (named.get(one) ?? 0) > (ps ? 0 : fills.length) || written.has('IFS') || (kept.has(one) && fills.length > 1)) names.set(one, { fills, loose: true })
  }

  // What a function fills or reads in may come at any time.
  for (const [one, { fills }] of names) if (fills.length > 1 && fills.some(fill => later.has(fill.from))) names.set(one, { fills, loose: true })
  if (stirs.some(i => later.has(i))) for (const [one, { fills }] of names) names.set(one, { fills, loose: true })

  return { names, block, stirs }
}

/** How many of `count` places, which stand in order, lie in front of `at`. */
function countBefore(at: number, count: number, place: (i: number) => number): number {
  let [low, high] = [0, count]

  while (low < high) {
    const mid = (low + high) >> 1

    if (place(mid) < at) low = mid + 1
    else high = mid
  }

  return low
}

/**
 * What a variable may hold in the command whose last item is `at`. `sure`: that and nothing else. The last place that
 * surely ran before it takes away what the places in front of that one filled in; one further down in the line counts
 * where the two stand in different blocks, since a loop or a function may bring it back.
 */
function reaches({ fills, loose }: Held, at: number, block: number | undefined, stirs: readonly number[]): { values: string[][]; sure: boolean } {
  const low = countBefore(at, fills.length, i => fills[i]?.from ?? at)
  let last = loose ? -1 : low - 1

  while (last >= 0 && (fills[last]?.until ?? 0) <= at) last -= 1

  const found = fills.slice(Math.max(0, last), last >= 0 && fills[last]?.block === block ? low : fills.length)
  const seen = new Set<string>()
  const values = found.flatMap(one => one.values).filter(value => {
    const text = value.join('\0')

    return !seen.has(text) && seen.add(text)
  })

  // A file that is read in behind it, or anywhere behind it where a loop or a function may bring the command back.
  const from = fills[last]?.from ?? 0
  const stirred = stirs[(fills[last]?.block === block ? countBefore(at, stirs.length, i => stirs[i] ?? at) : stirs.length) - 1] ?? -1

  return { values, sure: last >= 0 && stirred < from && found.every(one => one.values.length > 0) }
}

/** The words that stand in a command where `$V` stood. Which shell runs the line is not known: bash cuts what is not quoted at each blank and takes the first of a list for `$V`, zsh does neither (`other`). In both an empty one is no word. An older PowerShell hands an empty one to no program (`other`). */
function shown(word: Word, value: readonly string[], ps: boolean, other: boolean): string[] {
  const filled = (texts: readonly string[]): string[] => texts.filter(text => text !== '')
  const split = (texts: readonly string[]): string[] => filled(texts.flatMap(text => text.split(/\s+/)))

  if (ps) return word.quoted && value.length > 1 ? [value.join(' ')] : other ? filled(value) : [...value]

  const all = /\[[@*]\]\}$/.exec(word.text)?.[0]

  if (word.quoted) return all === '[@]}' ? [...value] : all === undefined && !other ? [value[0] ?? ''] : [value.join(' ')]

  return other ? filled(value) : split(all === undefined ? value.slice(0, 1) : value)
}

/** A word that is one variable and nothing else. */
const WHOLE = /^\$(?:\w+|[@*]|\{[^{}]*\})$/

/** What matters of a command here: whether what stands behind it decides what it does (`rest`), and whether it does more where a variable holds nothing (`unset`: `npm $D publish`). */
export type Asks = { rest: (words: Word[]) => boolean; unset: (words: Word[]) => boolean }

/** The command as it stands, and as it is where its variables hold nothing: an empty one is no word. */
function unfilled(words: Word[], at: number, ps: boolean): Word[][] {
  const less = words.filter((word, i) => i <= at || word.redirect || (word.quoted && !ps) || !WHOLE.test(word.text))

  return less.length === words.length ? [words] : [words, less]
}

/**
 * The command with what its variables hold in their place: what reaches it, as each shell takes it, and the words as they
 * stand too unless that is known for sure. The command word `at` is filled, and the words behind it where they decide.
 * `end`: the last item of the command in its line. Undefined: it would be more than a line anybody types (`spent` counts
 * for a whole text).
 */
export function fillings(words: Word[], at: number, { names, block, stirs }: Vars, ps: boolean, spent: { chars: number }, { rest, unset }: Asks, end: number): Word[][] | undefined {
  const refs = names.size === 0 ? [] : words.map((word, i) => (i >= at && /^[$@]/.test(word.text) ? refOf(word, ps) : undefined))
  const slots = refs.flatMap((name, i) => (name !== undefined && names.has(name) ? [i] : []))

  if (slots.length === 0 || (slots[0] !== at && !rest(words))) return words.some((word, i) => i > at && WHOLE.test(word.text)) && unset(words) ? unfilled(words, at, ps) : [words]

  const used = [...new Set(slots.map(i => refs[i] ?? ''))]
  const held = used.map(name => reaches(names.get(name) ?? { fills: [], loose: true }, end, block[end], stirs))
  const counts = held.map(one => Math.max(1, one.values.length))
  const ways = counts.reduce((product, count) => Math.min(product * count, MAX_WAYS + 1), 1)

  if (ways > MAX_WAYS) return undefined

  const out = held.every(one => one.sure) ? [] : unset(words) ? unfilled(words, at, ps) : [words]

  for (let way = 0; way < ways; way++) {
    let left = way
    const values = new Map(used.map((name, k) => {
      const count = counts[k] ?? 1
      const pick = left % count

      left = Math.floor(left / count)

      return [name, held[k]?.values[pick]]
    }))
    const fill = (other: boolean): Word[] => {
      const put = (word: Word): Word[] => {
        const value = values.get(refOf(word, ps) ?? '')

        if (value === undefined || !/^[$@]/.test(word.text)) return [word]

        const texts = shown(word, value, ps, other)

        spent.chars += texts.reduce((sum, text) => sum + text.length + 1, 1)

        return spent.chars > MAX_FILLED ? [word] : texts.map(text => ({ text, quoted: ps || word.quoted, redirect: false, out: false }))
      }
      const front = [...words.slice(0, at), ...words.slice(at, at + 1).flatMap(put)]
      const behind = words.slice(at + 1)

      return [...front, ...(rest([...front, ...behind]) ? behind.flatMap(put) : behind)]
    }
    const [one, two] = [fill(false), fill(true)]

    out.push(one)
    if (two.length !== one.length || two.some((word, i) => word.text !== one[i]?.text)) out.push(two)
    if (spent.chars > MAX_FILLED) return undefined
  }

  return out
}
