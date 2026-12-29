// Which prompts the boss typed are in the turn that runs (docs/PROTOCOL.md 6, 21, 22). Two things have to say so
// together: a prompt entered where prompts enter, with an origin the engine attests as theirs, and the engine carried it
// into the turn. It either begins a turn with it, and then the turn's text is that prompt; or it folds it into the turn
// that runs, and stores a row that holds it. A text of anybody else's that only has their words in it proves nothing.

/** A text and when it was seen. */
export type Seen = { text: string; at: number }

/** How long a typed prompt and the turn, or the row, that carries it are looked for in each other: the engine folds a prompt in at the turn's next tool round, seconds after Enter. */
export const JOIN_WINDOW_MS = 5 * 60_000

/** How much earlier than the note of a prompt the engine's row of the same prompt can be stored: with `-p` both happen in one moment. */
export const SAME_MOMENT_MS = 2000

/** How many of each are remembered. */
const MOST = 8

export const plain = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The last ones seen within the window, with one more. */
export function seen(list: readonly Seen[], text: string, now: number): Seen[] {
  return [...list.filter(one => now - one.at < JOIN_WINDOW_MS), { text, at: now }].slice(-MOST)
}

/** The row holds the prompt: its first line stands on a line of its own (as the engine writes a prompt it folds in), and all of it is there. */
export function holds(row: string, text: string): boolean {
  const first = text.split('\n')[0]?.trim() ?? ''

  return first !== '' && row.split('\n').some(line => line.trim() === first) && plain(row).includes(plain(text))
}

/** The prompts a turn with this text began with: the one it is, or several in a row that make up all of it. The newest where two are the same. None: nobody typed it. */
function made(fresh: readonly Seen[], whole: string): Seen[] {
  if (whole === '') return []

  for (let count = 1; count <= fresh.length; count++) {
    for (let from = fresh.length - count; from >= 0; from--) {
      const some = fresh.slice(from, from + count)

      if (plain(some.map(one => one.text).join(' ')) === whole) return some
    }
  }

  return []
}

/**
 * The prompts the turn that begins with `text` holds. `rows`: the prompts the engine stored since the turn before began.
 * What was typed while that one ran and was not folded into it enters together: the engine stores a row for each, and
 * names the last one alone as the turn's text (measured in the terminal). One that was taken back has no row.
 */
export function begunWith(typed: readonly Seen[], text: string, now: number, rows: readonly Seen[] = []): Seen[] {
  const fresh = typed.filter(one => now - one.at < JOIN_WINDOW_MS && plain(one.text) !== '')
  const last = made(fresh, plain(text))
  const held = rows.reduceRight<Seen[]>((some, row) => {
    const one = fresh.findLast(other => !some.includes(other) && plain(other.text) === plain(row.text))

    return one === undefined ? some : [...some, one]
  }, [])
  // The row of the prompt the turn is named after, and that prompt again: one of the two.
  const all = last.every(one => held.some(other => plain(other.text) === plain(one.text))) ? held : [...held, ...last]

  return fresh.filter(one => all.includes(one))
}
