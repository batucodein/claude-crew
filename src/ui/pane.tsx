// The pane's drawing (PROTOCOL 10 Pane): a function of the view and of where the boss is in it. Nothing here reads or
// writes state: every press, pick and submit leaves through `PaneActions`, and the caller draws again with what changed.
// This file is the frame: the tabs, and where the details of what is open stand. What a tab shows is a file of its own.
// The rules for this surface: labels, actions and numbers only; an empty state is one short line; whoever needs the boss
// stands first; every agent looks alike, and its sign says its state; no view hides the list.

import type { RenderElement } from 'claude-code'

import { firstLine, usd } from '../core/text'
import type { GearRow, OpenBook, PaneUi, View } from '../core/types'
import { cutStart, plain, size } from './cells'
import type { Seg } from './cells'
import { kitOf } from './kit'
import type { Ctx, Kit, PaneElements, Sheet } from './kit'
import { hooksSheet, instructionsSheet, mailLines, mailSheet, workSheet } from './lists'
import { notesSheet } from './notes'
import { permissionsSheet } from './permissions'
import { teamSheet } from './team'

export type { PaneElements } from './kit'

export type PaneActions = {
  tab: (tab: PaneUi['tab']) => void
  pick: (seat: string) => void
  pickWork: (work: string) => void
  /** An instruction's row, by its id. */
  pickInstruction: (id: number) => void
  /** Drops an instruction of the boss's harness (G7): what `/crew uninstruct <id>` does. */
  drop: (id: number) => void
  /** A hook's row, by its id. */
  pickHook: (id: number) => void
  /** Drops a hook of the boss's harness (G8): what `/crew unhook <id>` does. */
  dropHook: (id: number) => void
  set: (seat: string, key: 'model' | 'effort' | 'compactat' | 'ask', value: string) => void
  /** Opens the field in which an amount of the open seat is typed, in the place of that picker; '' closes it. */
  typing: (what: PaneUi['typing']) => void
  /** What was typed in that field: an amount the setting cannot have leaves the field open and says why. */
  typed: (seat: string, what: 'limit' | 'compactat', text: string) => void
  run: (seat: string) => void
  pause: (seat: string, on: boolean) => void
  halt: (seat: string) => void
  /** A value of `LIMITS`, or an amount as it is typed (`$12.50`). */
  limit: (seat: string, value: string) => void
  open: (seat: string) => void
  /** The caller asks the boss before it compacts or clears (design E10, E12): the pane only says which seat. */
  compact: (seat: string) => void
  clear: (seat: string) => void
  /** The button `Sync` of an open seat: the caller asks the boss how (now, with the seat's next mail, or not at all) before it orders a sync of the seat's core. */
  sync: (seat: string) => void
  /** The button `No sync`: takes an ordered sync of the seat's core back, what `/crew sync <name> off` does. It asks nothing. */
  noSync: (seat: string) => void
  hire: (path: string) => void
  budget: (work: string, extra: number) => void
  close: (work: string) => void
  /** The button `Now` beside a change to Crew that waits: what `/crew now` does. It asks nothing. */
  changeNow: () => void
  /** Puts a member under a submanager, or back under the manager ('manager'). Nothing is lost by it, so nothing is asked. */
  under: (seat: string, lead: string) => void
  /** A box of a submanager's members: puts that member under it, or, where it stands there, back to `was`. */
  tick: (seat: string, sub: string, was: string) => void
  /** `new…` in that picker opens the field for a name in its place, and `Cancel` closes it. */
  naming: (on: boolean) => void
  /** What was typed in that field: a submanager of that name, with this member under it. A name that cannot be leaves the field open and says why. */
  named: (seat: string, name: string) => void
  /** The line `Members` of a submanager: opens the list in which they are ticked, and closes it. It keeps whom each stands under at that moment (`PaneUi.picking`). */
  pickTeam: () => void
  /** Fires a submanager, after a question: its members and its work go to the manager, or to another one. */
  fireSub: (seat: string) => void
  /** Hands a work item that a member does for somebody else to the one it stands under. */
  handOver: (seat: string, work: string) => void
  /** A book of the tab `notes`: `*shared`, `*decisions`, or a member's name. A second press closes it. */
  pickBook: (book: string) => void
  /**
   * A note of the open book, or its document by the file's name. `ref` as in `LatestRow`: its number (`14`), in the book of a
   * submanager with `s` (a note) or `d` (a decision) before it; a proposal is `payments 9`, or `spayments 9` there. `page`: the page
   * of notes that is drawn (`PaneUi.older`): it stays, whether the note opens or closes. `last`: the key of the last button an
   * opening note gets: it is brought into view, or a note at the lower edge would open below it.
   */
  pickNote: (ref: string, page: number, last?: string) => void
  /** One of the newest notes, or a seat's line `Notes` (`ref` ''): that book, open in the tab `notes`, with that note open. */
  openNote: (book: string, ref: string) => void
  /** A member's note, by the number it has in that member's own book, goes into a shared list: what the member proposed, or what the boss wants others to know. */
  shareNote: (member: string, id: string) => void
  /** What the member proposed stays its own. */
  refuseNote: (member: string, id: string) => void
  /** Takes a note out of its book, after a question. `ref` as in `pickNote`. */
  dropNote: (book: string, ref: string) => void
  /** `More` and `Back` under the notes of the open book (`older`) or under its document (`leaf`): the page that is drawn next, 0 being the first. With `older` no note stays open. */
  turnNotes: (what: 'older' | 'leaf', page: number) => void
  /** A member's row in the tab `permissions`. */
  pickRights: (seat: string) => void
  /** The lines `May` and `Refused` of an open seat: that member, open in the tab `permissions`. */
  showRights: (seat: string) => void
  /** A line with a box, or a name of a list (`listed`): what is off is given and what is on is taken away. `word` is the item as it is typed (`pr`, `skill:ux`), in one piece whatever stands in it. */
  pressRight: (seat: string, word: string, listed?: boolean) => void
  /** `add a skill` and its like: opens the list of that kind, or closes it. */
  pickGear: (kind: GearRow['kind']) => void
  /** The next page of the open list (1) or the one before (-1). `last`: the last page it has, 0 being the first. */
  pageGear: (step: 1 | -1, last: number) => void
}

/** The width drawn at when the surface has not measured the pane, and the least a row is laid out in. */
const UNMEASURED = 40
const NARROWEST = 12
/** The lines a pane is taken to have where the surface does not say. */
const UNKNOWN_ROWS = 40
/** From this width on the details stand beside the list, which then has `LEFT` cells. */
export const SIDE = 84
export const LEFT = 42
const BETWEEN = 4
/** What the list leaves free for the details under it, open or not: a share of the lines, within these. Where it cannot leave the least, the details move into the list. */
const DETAILS_SHARE = 0.4
const DETAILS = 12
const LEAST_DETAILS = 8

const SHEETS: Record<PaneUi['tab'], (ctx: Ctx) => Sheet> = {
  team: teamSheet,
  work: workSheet,
  mail: mailSheet,
  notes: notesSheet,
  permissions: permissionsSheet,
  instructions: instructionsSheet,
  hooks: hooksSheet,
}

/** The tabs that stand together under `Rules`: what each member may do, and what the boss tells and watches. */
const RULES: readonly PaneUi['tab'][] = ['permissions', 'instructions', 'hooks']

type Tab = { key: string; to: PaneUi['tab']; label: string; count: number; on: boolean }

/** `notes unreadable: <path>`: which file it is stands at the end of the path, so the start of it is what goes. */
function cutReason(text: string, width: number): string {
  const [what = '', ...path] = text.split(': ')

  return path.length === 0 ? text : `${what}: ${cutStart(path.join(': '), width - size([{ text: what }]) - 2)}`
}

function tabWidth(tab: Tab): number {
  return tab.label.length + (tab.count > 0 ? 1 + String(tab.count).length : 0)
}

/** How many lines a row of such widths takes, two cells between two of them. */
function linesOf(widths: readonly number[], width: number): number {
  let lines = 1
  let used = 0

  for (const one of widths) {
    if (used > 0 && used + 2 + one > width) {
      lines += 1
      used = one
    } else {
      used += (used > 0 ? 2 : 0) + one
    }
  }

  return lines
}

function tabRow(kit: Kit, tabs: readonly Tab[], width: number, press: (tab: PaneUi['tab']) => void): RenderElement {
  const { Box } = kit.els

  return (
    <Box columnGap={2} flexWrap="wrap">
      {tabs.map(tab => {
        const label: Seg = tab.on ? { text: tab.label, bold: true, underline: true } : { text: tab.label, dim: true }

        return kit.row(tab.key, [[label, ...(tab.count > 0 ? [{ text: ` ${tab.count}`, dim: true }] : [])]], Math.min(width, tabWidth(tab)), false, () => press(tab.to))
      })}
    </Box>
  )
}

/** What a wide pane shows beside the team while nobody is open: the newest mail. */
function latest(ctx: Ctx, room: number, lines: number): RenderElement {
  const { Box } = ctx.kit.els

  return (
    <Box flexDirection="column" width={room}>
      {ctx.kit.lines([[{ text: 'Mail', bold: true }], [{ text: ' ' }], ...mailLines(ctx, room, Math.max(0, lines - 2))], room)}
    </Box>
  )
}

/**
 * `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns), every line cut to it here, and to `rows` (its
 * bodyRows): with many agents the list stands closer, so that all of them and the details of one stay in one screen.
 * `viewOnly` (design E16) is what a session draws that does not run the team, a member's own window and a second
 * terminal that looks on: nothing to set or press but tabs and rows, and why the office is not working is the first
 * line. `gear`: what the boss has that can be given to a member; null while it was never read.
 */
export function drawPane(
  els: PaneElements,
  view: View | undefined,
  ui: PaneUi,
  act: PaneActions,
  columns: number,
  rows: number,
  viewOnly = false,
  gear: readonly GearRow[] | null = null,
  notes: OpenBook | null = null,
): RenderElement {
  const { Box } = els
  const kit = kitOf(els)
  const width = Number.isFinite(columns) && columns >= 1 ? Math.max(NARROWEST, Math.floor(columns)) : UNMEASURED
  const height = Number.isFinite(rows) && rows >= 1 ? Math.floor(rows) : UNKNOWN_ROWS

  if (view === undefined || (view.halted !== '' && !viewOnly)) {
    return (
      <Box flexDirection="column" width={width}>
        {kit.line([view === undefined ? { text: 'no crew in this session', dim: true } : { text: firstLine(view.halted, 400), color: 'warning' }], width)}
      </Box>
    )
  }

  const ctx: Ctx = { kit, view, ui, act, width, viewOnly, gear, notes }
  const rules = RULES.includes(ui.tab)
  const top: Tab[] = [
    { key: 'tab:team', to: 'team', label: 'Team', count: 0, on: ui.tab === 'team' },
    { key: 'tab:work', to: 'work', label: 'Work', count: view.works.filter(work => work.open).length, on: ui.tab === 'work' },
    { key: 'tab:mail', to: 'mail', label: 'Mail', count: 0, on: ui.tab === 'mail' },
    { key: 'tab:notes', to: 'notes', label: 'Notes', count: 0, on: ui.tab === 'notes' },
    { key: 'tab:rules', to: 'permissions', label: 'Rules', count: 0, on: rules },
  ]
  const below: Tab[] = [
    { key: 'tab:permissions', to: 'permissions', label: 'Permissions', count: 0, on: ui.tab === 'permissions' },
    { key: 'tab:instructions', to: 'instructions', label: 'Instructions', count: view.instructions.length, on: ui.tab === 'instructions' },
    { key: 'tab:hooks', to: 'hooks', label: 'Hooks', count: view.hooks.length, on: ui.tab === 'hooks' },
  ]
  // What the team spent this month stands at the end of the tabs where it fits beside them, in words where they fit too.
  const taken = top.reduce((sum, tab) => sum + tabWidth(tab), 0) + 2 * (top.length - 1)
  const sums: Seg[][] = [[{ text: usd(view.monthUsd) }, { text: ' this month', dim: true }], [{ text: usd(view.monthUsd) }]]
  const sum = sums.find(one => taken + 2 + size(one) <= width)
  const head = (
    <Box flexDirection="column" width={width}>
      {view.halted !== '' && kit.line([{ text: firstLine(view.halted, 400), color: 'warning' }], width)}
      {view.broken !== undefined && kit.line([{ text: cutReason(plain(view.broken), width), color: 'warning' }], width)}
      <Box width={width} justifyContent="space-between">
        {tabRow(kit, top, width, act.tab)}
        {sum !== undefined && kit.line(sum, size(sum))}
      </Box>
      {rules && tabRow(kit, below, width, act.tab)}
      {kit.gap()}
    </Box>
  )
  const used = (view.halted === '' ? 0 : 1) + (view.broken === undefined ? 0 : 1) + linesOf(top.map(tabWidth), width) + (rules ? linesOf(below.map(tabWidth), width) : 0) + 1
  const free = height - used
  const sheet = SHEETS[ui.tab](ctx)
  const detail = sheet.detail

  // Beside each other. The team and the permissions keep that width while nothing is open: in a wider list their rows would stand elsewhere.
  if (width >= SIDE && (detail !== undefined || ui.tab === 'team' || ui.tab === 'permissions')) {
    const room = width - LEFT - BETWEEN

    return (
      <Box flexDirection="column" width={width}>
        {head}
        <Box columnGap={BETWEEN}>
          <Box flexDirection="column" width={LEFT}>
            {sheet.list(LEFT, free)}
          </Box>
          {detail !== undefined ? detail(room, free) : ui.tab === 'team' && latest(ctx, room, free)}
        </Box>
      </Box>
    )
  }

  // Under each other. How close the list stands is the same whether something is open or not, so that no row moves.
  const both = width < SIDE && sheet.least(width) <= free - 1 - LEAST_DETAILS
  const most = both ? free - 1 - LEAST_DETAILS : undefined
  const lines = both ? free - 1 - Math.min(DETAILS, Math.max(LEAST_DETAILS, Math.floor(free * DETAILS_SHARE))) : free

  if (detail === undefined || !both) {
    return (
      <Box flexDirection="column" width={width}>
        {head}
        {sheet.list(width, lines, detail?.(width), most)}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" width={width}>
      {head}
      {sheet.list(width, lines, undefined, most)}
      {kit.line([{ text: '─'.repeat(width), dim: true }], width)}
      <Box flexDirection="column" overflowY="scroll">
        {detail(width)}
      </Box>
    </Box>
  )
}
