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
const SEAT: readonly string[] = ['title-raise', 'state', 'stop', 'open', 'sync', 'nosync', 'compact', 'clear', 'model', 'effort', 'compactat', 'limit', 'ask', 'cancel', 'may', 'refused']
const WORK: readonly string[] = ['budget', 'close']
const ROWS: readonly string[] = ['seat', 'work', 'rights', 'instruction', 'hook'] satisfies RowKind[]

const rows = (kind: RowKind, id: string): string[] => [rowKey(kind, id, true), rowKey(kind, id, false)]

/**
 * The buttons that stand for one that is gone, the first that is there: a row for itself, open or closed; the row for a
 * button under it; the other one of `sync` and `no sync`; for any other button of the details the name at their top, and
 * the row where they are closed. None for the lists of the tab `Permissions`, whose lines keep their places.
 */
export function heirsOf(key: string): string[] {
  const [what = '', first = '', second = ''] = key.split(':')

  if (ROWS.includes(what)) return rows(what as RowKind, first)
  if (what === 'title') return rows(first as RowKind, second)
  if (what === 'field') return [titleKey('seat', second), ...rows('seat', second)]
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
