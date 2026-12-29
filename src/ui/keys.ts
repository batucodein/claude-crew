// The keys of the buttons that a press hands the keyboard to (PROTOCOL 10 Pane, Where the keyboard stands).
//
// The engine keeps the keyboard of a pane by place: after a redraw it stands on the button that is now the n-th one.
// A press that adds or removes buttons above its own would leave it on another button, and the next Enter would press
// that one. So such a press asks for the button by its key. The engine waits for a key that only the next drawing has;
// a key that is drawn already is looked up in the old drawing, and that is the wrong place again. Therefore each of
// these keys says what the press changes: whether the row is open, or which page of the list is drawn.

/** The rows that open under themselves, one at a time, so that opening one closes another above it. */
export type RowKind = 'seat' | 'work' | 'instruction' | 'hook' | 'rights' | 'book' | 'note' | 'latest'

export function rowKey(kind: RowKind, id: string | number, open: boolean): string {
  return `${kind}:${id}${open ? ':open' : ''}`
}

/**
 * The name at the top of the details, a button that closes them. The keyboard goes there from the row that was opened, since
 * Tab would walk through every row below it first; a second Enter closes again and hands it back to the row.
 */
export function titleKey(kind: RowKind, id: string | number): string {
  return `title:${kind}:${id}`
}

/** The field in which an amount of the open seat is typed, in the place of the picker. */
export function fieldKey(seat: string, what: 'limit' | 'compactat'): string {
  return `field:${what}:${seat}`
}

/** The field in which the name of a new submanager is typed, in the place of the picker `Under` of the open seat. */
export function nameKey(seat: string): string {
  return `naming:${seat}`
}

/**
 * A picker of the open seat. `turn`: how often a field was opened in the place of one. The engine shows what was picked last until another
 * value is drawn, so a picker that comes back under its old key would read `other…`.
 */
export function pickerKey(seat: string, what: 'model' | 'effort' | 'limit' | 'compactat' | 'ask' | 'under', turn = 0): string {
  return `${what}:${seat}${turn > 0 ? `:${turn}` : ''}`
}

/** `add a skill` and its like under an open member. */
export function addKey(member: string, kind: string, open: boolean): string {
  return `add:${member}:${kind}${open ? ':open' : ''}`
}

/** `back` and `more` under page `page` of an open list (0 = the first). */
export function pageKey(way: 'back' | 'more', member: string, page: number): string {
  return `${way}:${member}:${page}`
}

/**
 * Which of the two has the keyboard once page `page` is drawn: the one that was pressed, so that Enter goes on through
 * the pages, or the other one where the pages end. `last`: the last page.
 */
export function turnedKey(member: string, page: number, last: number, onward: boolean): string {
  return pageKey(onward ? (page < last ? 'more' : 'back') : page > 0 ? 'back' : 'more', member, page)
}
