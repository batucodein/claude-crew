// What every tab of the pane draws with: lines, rows that can be pressed, buttons. One place, so that they look alike.

import type { Elements, RenderElement } from 'claude-code'

import type { GearRow, OpenBook, PaneUi, View } from '../core/types'
import { cut, runs } from './cells'
import type { Seg } from './cells'
import type { PaneActions } from './pane'

/** The five elements the pane draws with. Every surface's table (`$.ui.resolve(e)`) carries them with these props. */
export type PaneElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select'>

/** The ground of the row that is open. A terminal's theme knows it; a surface that does not draws the row without. */
export const OPEN = 'userMessageBackground'

export type Kit = {
  els: PaneElements
  /** One line, cut at its end. */
  line: (segs: readonly Seg[], room: number) => RenderElement
  /** Lines one under the other, each cut to the room. */
  lines: (all: readonly (readonly Seg[])[], room: number) => RenderElement[]
  gap: () => RenderElement
  /**
   * A row that can be pressed anywhere on it, of one line or of more; `open`: it stands on the ground of the open row.
   * `off`: what it stands for is off, so it is dim until it has the keyboard.
   */
  row: (key: string, all: readonly (readonly Seg[])[], room: number, open: boolean, press: () => void, off?: boolean) => RenderElement
  /** `[ label ]`. `dim`: it does nothing now, but keeps its place. `main`: the one that solves it. */
  button: (key: string, label: string, press: () => void, look?: { dim?: boolean; main?: boolean }) => RenderElement
}

export function kitOf(els: PaneElements): Kit {
  const { Text, Button } = els

  const words = (segs: readonly Seg[], open: boolean, how: 'wrap' | 'truncate-end'): RenderElement[] =>
    runs(segs).map(seg => (
      <Text
        mono
        wrap={how}
        {...(open ? { backgroundColor: OPEN } : {})}
        {...(seg.color === undefined ? {} : { color: seg.color })}
        {...(seg.dim === true ? { dimColor: true } : {})}
        {...(seg.bold === true ? { bold: true } : {})}
        {...(seg.underline === true ? { underline: true } : {})}
      >
        {seg.text}
      </Text>
    ))

  const line: Kit['line'] = (segs, room) => (
    <Text mono wrap="truncate-end">
      {words(cut(segs, room), false, 'truncate-end')}
    </Text>
  )

  return {
    els,
    line,
    lines: (all, room) => all.map(segs => line(segs, room)),
    gap: () => <Text mono> </Text>,
    // A Button holds strings and Texts only, and a line ends in a line break. Each line is cut to the room by itself, so
    // nothing is left for the surface to wrap.
    row: (key, all, room, open, press, off = false) => (
      <Button key={key} plain {...(off ? { dimColor: true } : {})} onPress={press}>
        {words(
          all.flatMap((segs, at) => [...(at === 0 ? [] : [{ text: '\n' }]), ...cut(segs, room)]),
          open,
          all.length > 1 ? 'wrap' : 'truncate-end',
        )}
      </Button>
    ),
    button: (key, label, press, look = {}) => <Button key={key} label={label} {...(look.dim === true ? { dimColor: true } : {})} {...(look.main === true ? { variant: 'primary' as const } : {})} onPress={press} />,
  }
}

/** What a tab is drawn from. `width`: the cells of the pane. `viewOnly`: a session that does not run the team, which sets and presses nothing. `notes`: the open book of the tab `Notes`; null while it is read. */
export type Ctx = { kit: Kit; view: View; ui: PaneUi; act: PaneActions; width: number; viewOnly: boolean; gear: readonly GearRow[] | null; notes: OpenBook | null }

/**
 * A tab: a list, and the details of what is open in it. The frame (src/ui/pane.tsx) decides where the details stand: beside
 * the list, under it, or, in a pane too low for both, right under the open row.
 */
export type Sheet = {
  /** The least lines the list can stand in at this width. */
  least: (room: number) => number
  /**
   * The list, as roomy as fits into `lines` lines, else as close as it can stand. The same `lines` give the same list
   * whether something is open or not, so that no row moves when one opens. `under`: drawn right under the open row. `most`: the
   * lines it may take at the cost of the details under it, before it stands closer than who works in it can be read.
   */
  list: (room: number, lines: number, under?: RenderElement, most?: number) => RenderElement
  /** The details, their title line first (`title` below); undefined while nothing is open. `lines`: how many the pane has for them where it can only scroll as a whole, beside the list. */
  detail?: (room: number, lines?: number) => RenderElement
}
