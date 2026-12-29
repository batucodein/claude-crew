// The keyboard in the pane. The engine keeps it by its place: after a redraw it is on the n-th button, whichever that is
// now. The seats change their places all the time, since who works stands above who rests, and a seat that needs the boss
// has buttons under it. So the keyboard would go to another seat by itself, and the next Enter with it. Here stands where
// it belongs; hooks/register.tsx puts it there. Pure.

import type { RenderNode } from 'claude-code'

import { rowKey, titleKey } from './keys'
import type { RowKind } from './keys'

/** The button the keyboard is on: its key, and its place among the buttons of the drawing (0 = the first). */
export type Ring = { key: string; at: number }

/** The keys of all that can have the keyboard in a drawing, in the order Tab goes through them. */
export function keysIn(node: RenderNode): string[] {
  if (typeof node === 'string') return []

  const own = node.type === 'Button' || node.type === 'Input' || node.type === 'Select' ? [node.props.key] : []

  return [...own, ...('children' in node ? (node.children ?? []).flatMap(keysIn) : [])]
}

/** The buttons under a row of the list: they come and go with what the seat needs. */
const CARD: readonly string[] = ['raise', 'card-state', 'card-open']
/** The buttons in the details of a seat, and of a work item. */
const SEAT: readonly string[] = ['title-raise', 'state', 'stop', 'open', 'sync', 'nosync', 'compact', 'clear', 'model', 'effort', 'compactat', 'limit', 'ask', 'cancel', 'may', 'refused', 'under', 'team']
const WORK: readonly string[] = ['budget', 'close']
const ROWS: readonly string[] = ['seat', 'work', 'rights', 'instruction', 'hook', 'book'] satisfies RowKind[]
/** The rows of the tab `Notes` that belong to a book, and the buttons under an open one. Behind the kind stand the book and the note: `orders-14`. */
const NOTE: readonly string[] = ['note', 'latest', 'sharenote', 'refusenote', 'dropnote']
/** `More` and `Back` under the notes and under a document, each with its page. */
const PAGE = /^(more|back)(older|leaf)$/

const rows = (kind: RowKind, id: string): string[] => [rowKey(kind, id, true), rowKey(kind, id, false)]

/** `orders-api-14` → itself, `orders-api`, `orders`: a name can hold a `-` itself, so the longest one that is there counts. */
const names = (joined: string): string[] => joined.split('-').map((_, at, all) => all.slice(0, all.length - at).join('-'))

/**
 * The buttons that stand for one that is gone, the first that is there: a row for itself, open or closed; the row for a
 * button under it; the other one of `sync` and `no sync`; for any other button of the details the name at their top, and
 * the row where they are closed. For a button under a note the note, then the name of its book; for the end of the pages the
 * way back. None for the lists of the tab `Permissions`, whose lines keep their places.
 */
export function heirsOf(key: string): string[] {
  const [what = '', first = '', second = ''] = key.split(':')

  if (ROWS.includes(what)) return rows(what as RowKind, first)
  if (what === 'title') return rows(first as RowKind, second)
  if (what === 'field') return [titleKey('seat', second), ...rows('seat', second)]
  // The field for a new submanager and its `Cancel`, a box and `Hand to …`: the name at the top.
  if (what === 'naming' || what === 'unname') return [titleKey('seat', first), ...rows('seat', first)]
  if (what === 'hand' || what === 'tick') return names(first).flatMap(seat => [titleKey('seat', seat), ...rows('seat', seat)])
  // The seat that was let go has neither: the tab, which does nothing by itself, and no neighbour.
  if (what === 'fire') return [titleKey('seat', first), ...rows('seat', first), 'tab:team']
  // An instruction or a hook that is dropped has nothing left but its tab.
  if (what === 'drop') return [titleKey('instruction', first), ...rows('instruction', first), 'tab:instructions']
  if (what === 'unhook') return [titleKey('hook', first), ...rows('hook', first), 'tab:hooks']
  // From the details of a seat into its book.
  if (what === 'notes') return [titleKey('seat', first), ...rows('seat', first), titleKey('book', first === 'manager' ? '*decisions' : first)]
  if (NOTE.includes(what)) return [...rows('note', first), ...names(first).map(book => titleKey('book', book))]

  const page = PAGE.exec(what)

  if (page !== null) {
    const [, way = '', list = ''] = page
    const next = Number(first) + (way === 'more' ? 1 : -1)

    return [`${way}${list}:${next}`, `${way === 'more' ? 'back' : 'more'}${list}:${next}`]
  }

  if (CARD.includes(what)) return rows('seat', first)
  if (WORK.includes(what)) return [titleKey('work', first), ...rows('work', first)]
  if (!SEAT.includes(what)) return []

  return [...(what === 'sync' ? [`nosync:${first}`] : what === 'nosync' ? [`sync:${first}`] : []), titleKey('seat', first), ...rows('seat', first)]
}

/** Where the keyboard belongs in a new drawing: on the same button, else on the one that stands for it, else where it is. `at` is the place it has until it is moved. */
export function ringIn(ring: Ring, keys: readonly string[]): Ring | undefined {
  const key = [ring.key, ...heirsOf(ring.key)].find(one => keys.includes(one)) ?? keys[ring.at]

  return key === undefined ? undefined : { key, at: ring.at }
}
