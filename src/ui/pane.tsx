// The pane's drawing (PROTOCOL 10 Pane): a function of the view and of where the boss is in it. Nothing here reads or
// writes state: every press, pick and submit leaves through `PaneActions`, and the caller draws again with what changed.
// The rules for this surface: labels, actions and numbers only; an empty state is one short line; a row is one line.

import type { Color, Elements, RenderElement } from 'claude-code'

import { EFFORTS } from '../core/config'
import { comparedParts, secondParts } from '../core/behind'
import { branchParts } from '../core/head'
import { age, clip, clock, count, firstLine, usd } from '../core/text'
import type { HookRow, InstructionRow, MailLine, PaneUi, Phase, SeatRow, View, WorkRow } from '../core/types'

/** The five elements the pane draws with. Every surface's table (`$.ui.resolve(e)`) carries them with these props. */
export type PaneElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select'>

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
  set: (seat: string, key: 'model' | 'effort' | 'compactat', value: string) => void
  run: (seat: string) => void
  pause: (seat: string, on: boolean) => void
  halt: (seat: string) => void
  /** A value of `LIMITS`, or the set one as the picker shows it (`$12.50`). */
  limit: (seat: string, value: string) => void
  open: (seat: string) => void
  /** The caller asks the boss before it compacts or clears (design E10, E12): the pane only says which seat. */
  compact: (seat: string) => void
  clear: (seat: string) => void
  /** The button `sync` of a seat's open row: the caller asks the boss how (now, with the seat's next mail, or not at all) before it orders a sync of the seat's core. */
  sync: (seat: string) => void
  /** The button `no sync`: takes an ordered sync of the seat's core back, what `/crew sync <name> off` does. It asks nothing. */
  noSync: (seat: string) => void
  hire: (path: string) => void
  budget: (work: string, extra: number) => void
  close: (work: string) => void
}

/** What the model picker offers; `default` removes the override. */
export const MODELS: readonly string[] = Object.freeze(['default', 'haiku', 'sonnet', 'opus', 'fable'])
/** What the `compact at` picker offers (design E15); `default` leaves it to the team's rule. */
export const COMPACT_ATS: readonly string[] = Object.freeze(['default', '20%', '40%', '60%', '80%'])
/** What the `limit` picker offers, in US dollars a month (design E15); `default` removes the seat's own limit. */
export const LIMITS: readonly string[] = Object.freeze(['default', 'none', '$1', '$2', '$5', '$10', '$20', '$50', '$100'])

// not run: the four names and their gaps take 25 cells (16 before `harness`); what the row of tabs draws in a pane
// narrower than that was never looked at in a terminal.
const TABS: readonly PaneUi['tab'][] = ['team', 'work', 'mail', 'harness']

/** One mark per phase, a single cell wide in a terminal; the phase word stands beside it. */
const GLYPHS: Record<Phase, { mark: string; color?: Color }> = {
  working: { mark: '●', color: 'success' },
  queued: { mark: '○' },
  waiting: { mark: '~' },
  idle: { mark: '◌' },
  'needs you': { mark: '!', color: 'warning' },
  paused: { mark: '‖' },
  elsewhere: { mark: '»' },
  retrying: { mark: '×', color: 'error' },
}

/** Phases with nothing going on: their mark is drawn dim. */
const QUIET: readonly Phase[] = ['idle', 'paused']

/**
 * The colours of the words `warm` and `cold` (G2): the theme's own colour for Claude, which follows the person's
 * theme, and a grey blue that no theme names. The word is always written, so the colour is never the only sign.
 *
 * not run: neither was looked at in a terminal. What a terminal of 16 colours or a light theme draws for the raw
 * colour is the surface's own, and it was never drawn on Windows.
 */
const WARMTH: Record<'warm' | 'cold', Color> = { warm: 'claude', cold: '#5f87af' }

/** A seat's bar (G3) has 8 cells in a row at least this wide, and 5 in a narrower one. */
const BAR_WIDE_FROM = 64
const BAR_WIDE = 8
const BAR_NARROW = 5

/** What the budget button adds to a work item's message budget. */
const BUDGET_STEP = 20
/** Cells a detail is set in from its row. */
const INDENT = 2
/** From this width on, names, phases and ids are padded so the rows read as columns. */
const COLUMNS_FROM = 48
/** The share of a row that its free text (a note, a title) keeps before a figure at the right end gives way. */
const TEXT_SHARE = 0.25
/** That share's bounds, in chars. */
const TEXT_LEAST = 8
const TEXT_MOST = 24
/** The width drawn at when the surface has not measured the pane, and the least a row is laid out in. */
const UNMEASURED = 40
const NARROWEST = 12

/** Cells the label of a line in a seat's detail takes: the longest label and two spaces (`context  `). */
const LABEL = 9
/** The least a folder's name keeps in the step `pull in <folder>` of the line `base`, in chars. */
const NAME_ROOM = 8
/** The share of an instruction's row that whom it is for may take, and the least it gets, in chars. */
const WHOM_SHARE = 0.4
const WHOM_LEAST = 8

/** A run of text in one colour; no colour = the surface's own. */
type Seg = { text: string; color?: Color }

/** A figure at the right end of a row; when the row is too narrow, the lowest `keep` leaves first. */
type Figure = { text: string; keep: number; color?: Color }

/**
 * One row of at most `width` chars: `head`, then `text` cut to the room that is left, then the figures flush right.
 * Figures give way before `text` is cut below its share of the row. `whole`: the text is why the row needs the boss
 * (`limit reached ($5.00)`), so every figure gives way before one char of it is cut.
 *
 * Answers the row in two pieces: `lead` (the head, the text and the gap) and the figures that stayed, which stand two
 * spaces apart. With a figure left the two are never wider than `width`: a figure leaves before that.
 */
function layRow(width: number, head: string, text: string, figures: Figure[], whole = false): { lead: string; kept: Figure[] } {
  const wanted = whole ? Math.min(text.length, Math.max(0, width - head.length - 1)) : Math.min(text.length, TEXT_MOST, Math.max(TEXT_LEAST, Math.floor(width * TEXT_SHARE)))
  const size = (parts: Figure[]): number => parts.reduce((sum, part) => sum + part.text.length + 2, 0)
  let kept = figures.filter(part => part.text !== '')

  while (kept.length > 0 && head.length + (wanted > 0 ? wanted + 1 : 0) + size(kept) > width) {
    const least = Math.min(...kept.map(part => part.keep))

    kept = kept.filter(part => part.keep !== least)
  }

  const right = kept.map(part => part.text).join('  ')
  const room = width - head.length - 1 - (right === '' ? 0 : right.length + 2)
  const shown = text !== '' && room >= Math.min(text.length, 4) ? clip(text, room) : ''
  const left = (shown === '' ? head : `${head} ${shown}`).trimEnd()

  if (right === '') return { lead: clip(left, width), kept: [] }

  return { lead: left + ' '.repeat(Math.max(2, width - left.length - right.length)), kept }
}

function rowLine(width: number, head: string, text: string, figures: Figure[], whole = false): string {
  const row = layRow(width, head, text, figures, whole)

  return clip(row.lead + row.kept.map(part => part.text).join('  '), width)
}

/** Neighbours of one colour as one run; a run with no text is left out. */
function runs(segs: Seg[]): Seg[] {
  return segs.reduce<Seg[]>((out, seg) => {
    const last = out[out.length - 1]

    if (seg.text === '') return out

    return last !== undefined && last.color === seg.color ? [...out.slice(0, -1), { ...last, text: last.text + seg.text }] : [...out, seg]
  }, [])
}

/** `segs` cut to at most `max` chars in all, as `clip` cuts one text: what is cut ends in ` …`, which has no colour. */
function cut(segs: Seg[], max: number): Seg[] {
  const whole = segs.map(seg => seg.text).join('')
  const shown = clip(whole, max)

  if (shown === whole) return segs

  const out: Seg[] = []
  let left = shown.length - 2

  for (const seg of segs) {
    out.push({ ...seg, text: seg.text.slice(0, Math.max(0, left)) })
    left -= seg.text.length
  }

  return [...out, { text: ' …' }]
}

/**
 * `label  part · part · part` as lines of at most `room` chars: a part that does not fit starts the next line, set in
 * under the first. A part is never split here (one that is wider than a line by itself is cut where it is drawn).
 * No parts, no line.
 */
function fold(label: string, parts: Seg[][], room: number): Seg[][] {
  const lines: Seg[][] = []
  let line: Seg[] = []
  let used = 0

  for (const part of parts) {
    const size = part.reduce((sum, seg) => sum + seg.text.length, 0)

    if (line.length > 0 && used + 3 + size > room) {
      lines.push(line)
      line = []
    }

    if (line.length === 0) {
      line = [{ text: (lines.length === 0 ? label : '').padEnd(LABEL) }, ...part]
      used = LABEL + size
    } else {
      line = [...line, { text: ' · ' }, ...part]
      used += 3 + size
    }
  }

  return line.length > 0 ? [...lines, line] : lines
}

/**
 * How full a conversation is, as `cells` cells (G3): one full cell for each full share of 100%, at least one from 1%,
 * never more than all. It has no colour.
 *
 * not run: the block characters were never drawn on Windows, nor in a terminal that draws them two cells wide.
 */
function bar(percent: number, cells: number): string {
  const full = percent >= 1 ? Math.min(cells, Math.max(1, Math.floor((percent * cells) / 100))) : 0

  return '█'.repeat(full) + '░'.repeat(cells - full)
}

/** A seat's bar at this width of the pane. */
function barAt(percent: number, width: number): string {
  return bar(percent, width >= BAR_WIDE_FROM ? BAR_WIDE : BAR_NARROW)
}

/** `200k`, `1M`, `12.5k`: a count of tokens as the `autocompact` setting writes one. */
function tokens(n: number): string {
  return count(n).replace(/\.0(?=[kM]$)/, '')
}

/** A limit as its picker shows it and as `/crew limit` reads it back: `none`, `$5`, `$12.50`. Never shortened (`$1.5k` is no amount). */
function limitText(limitUsd: number | null): string {
  return limitUsd === null ? 'none' : `$${Number.isInteger(limitUsd) ? limitUsd : limitUsd.toFixed(2)}`
}

/** `text` cut to its last `max` chars: a path's end says more than its start. */
function clipStart(text: string, max: number): string {
  return text.length <= max ? text : '… ' + text.slice(text.length - Math.max(0, max - 2)).trimStart()
}

/**
 * A seat's row as the runs it is drawn in: the word `warm` or `cold` is a run of its own, in its colour. What a row
 * gives up when it is narrow, first to last (G3): model and effort, pending, the spend, the word, the bar, the
 * percentage. The branch its folder stands on has a line of its own under the row (`secondParts`). `pad.percent` sets the percentages of all rows flush right, so their
 * bars stand under each other.
 */
function seatLine(row: SeatRow, width: number, pad: { name: number; phase: number; percent: number }): Seg[] {
  const mark = (GLYPHS[row.phase] ?? GLYPHS.idle).mark
  const head = `${mark} ${row.name.padEnd(pad.name)} ${row.phase.padEnd(pad.phase)}`
  const percent = row.contextPercent
  const laid = layRow(width, head, firstLine(row.note, width), [
    { text: [row.model, row.effort].filter(part => part !== '').join('·'), keep: 1 },
    { text: row.pending > 0 ? `${row.pending} pending` : '', keep: 3 },
    { text: usd(row.monthUsd), keep: 4 },
    { text: row.warmth, keep: 5, ...(row.warmth === '' ? {} : { color: WARMTH[row.warmth] }) },
    { text: percent === null ? '' : barAt(percent, width), keep: 6 },
    { text: percent === null ? '' : `${percent}%`.padStart(pad.percent), keep: 7 },
  ], row.phase === 'needs you')

  return runs([{ text: laid.lead }, ...laid.kept.flatMap((part, at) => [{ text: at === 0 ? '' : '  ' }, part.color === undefined ? { text: part.text } : { text: part.text, color: part.color }])])
}

/**
 * The parts of the line `base` in a seat's open row, from the row's own text (`coreBase.line`): the base's name, how
 * it lies to its target, and the step `pull in <folder>` where the row has one. The folder is the owner's own, as he
 * wrote it; wider than `room` it is cut at its start, since its end names the repository. No row, no parts.
 */
function baseParts(base: SeatRow['coreBase'], room: number): string[] {
  if (base === null) return []

  const step = base.pull === '' ? '' : ` · pull in ${base.pull}`
  const body = firstLine(step !== '' && base.line.endsWith(step) ? base.line.slice(0, -step.length) : base.line, 400)
  const lead = `${base.base} · `
  const parts = base.base !== '' && body.startsWith(lead) ? [base.base, body.slice(lead.length)] : [body]

  return [...parts, ...(step === '' ? [] : [`pull in ${clipStart(firstLine(base.pull, 400), Math.max(NAME_ROOM, room - 'pull in '.length))}`])].filter(part => part !== '')
}

/**
 * The lines of a seat's detail that say what it last did and what it holds (G6), each a list of runs:
 *
 *   task     W-3 Add discount codes to checkout
 *   last     Discount codes are validated in checkout.ts; tests pass
 *   branch   crew/orders/W-3 · 3 behind origin/main · fetched 09:50
 *   core     2 commits behind origin/main
 *   base     main · 3 behind origin/main · pull in C:\code\orders
 *   changed  3 files · crew/orders/W-3 · bff67ce
 *            src/checkout.ts  src/discount.ts  tests/discount.test.ts
 *   context  ███░░░░░  45% of 200k · warm 12m
 *   spent    $0.42 this month · $1.10 in all
 *
 * A line with nothing to say is left out. A cold seat's context line ends `· cold`, and with a price
 * `· cold · next prompt ~$3.68`. The manager has `branch`, `context` and `spent` only. Where the pane is narrower
 * than a line, its parts go on under each other (`fold`), so that the price is not what is cut.
 *
 * `branch` is where the seat's folder stands now (G11), read at every look; `changed` is what git said when the seat
 * last ran, and the two may name different branches. On no branch the line reads `branch   none · 1a2b3c4`. A name
 * wider than the pane is cut at its start: its end is the part that differs. Behind the name stand what the branch is
 * compared with and when that was fetched (`comparedParts`), each a part of its own that goes under the name where
 * the pane is narrow.
 *
 * `core` is what the row says of the seat's core, its service document (`row.core.line`), and `base` how the owner's
 * own local base lies to the branch of the remote it follows (`row.coreBase`), with the step `pull in <his folder>`
 * where that helps. Both are drawn as the row gives them: the pane decides nothing about a core. A row without them
 * has no such line. The parts of `base` go under each other where the pane is narrow, and a folder wider than a line
 * is cut at its start.
 */
function recordLines(row: SeatRow, width: number, room: number): Seg[][] {
  const member = row.kind !== 'manager'
  // A row is one line whatever the view holds: a text of the record is drawn as its first line, like a note.
  const one = (text: string): string => firstLine(text, 400)
  const said = (label: string, text: string): Seg[][] => (text === '' ? [] : [[{ text: label.padEnd(LABEL) + text }]])
  const changed = row.files === null ? [] : [`${row.files} ${row.files === 1 ? 'file' : 'files'}`, one(row.branch), one(row.commit)].filter(part => part !== '')
  const names = row.names.map(one).filter(name => name !== '')
  const size = row.contextPercent === null ? [] : [[{ text: `${barAt(row.contextPercent, width)}  ${row.contextPercent}%${row.contextBase === null ? '' : ` of ${tokens(row.contextBase)}`}` }]]
  const word: Seg[][] = row.warmth === '' ? [] : [[{ text: row.warmth, color: WARMTH[row.warmth] }, { text: row.warmMin === null ? '' : ` ${row.warmMin < 1 ? '0m' : age(row.warmMin * 60_000)}` }]]
  const price = row.nextUsd === null ? [] : [[{ text: `next prompt ~${usd(row.nextUsd)}` }]]
  // A view that was stored by a build without these keys has none of them: read as no line.
  const core = row.core ?? null

  return [
    ...(member ? said('task', one(row.task)) : []),
    ...(member ? said('last', one(row.last)) : []),
    ...fold('branch', [...branchParts(row.head, room - LABEL), ...comparedParts(row.behind, clock)].map(text => [{ text }]), room),
    ...(core === null ? [] : said('core', one(core.line))),
    ...fold('base', baseParts(row.coreBase ?? null, room - LABEL).map(text => [{ text }]), room),
    ...(member ? fold('changed', changed.map(text => [{ text }]), room) : []),
    ...(member && changed.length > 0 && names.length > 0 ? [[{ text: ' '.repeat(LABEL) + names.join('  ') }]] : []),
    ...fold('context', [...size, ...word, ...price], room),
    ...fold('spent', [[{ text: `${usd(row.monthUsd)} this month` }], [{ text: `${usd(row.costUsd)} in all` }]], room),
  ]
}

function workLine(work: WorkRow, width: number, pad: number): string {
  return rowLine(width, work.id.padEnd(pad), firstLine(work.title, width), [
    { text: `${work.reported}/${work.orders} reported`, keep: 3 },
    { text: work.blocked > 0 ? `${work.blocked} blocked` : '', keep: 4 },
    { text: `${work.messages}/${work.budget} msgs`, keep: 2 },
    { text: usd(work.costUsd), keep: 1 },
    { text: work.paused ? 'paused' : '', keep: 5 },
    { text: work.open ? '' : 'closed', keep: 6 },
  ])
}

/** `07:05 orders → manager report done: retries once`. */
function mailLine(mail: MailLine, width: number): string {
  const text = `${clock(mail.ts)} ${mail.from} → ${mail.to} ${mail.kind} ${firstLine(mail.first, width)}`

  return clip(text.trimEnd(), width)
}

/** `owes     #pa2 ask from payments`, the lines after the first set in under it. */
function labelled(label: string, lines: string[]): string[] {
  return lines.map((text, at) => `${(at === 0 ? label : '').padEnd(LABEL)}${firstLine(text, 400)}`)
}

/**
 * `text` as lines of at most `room` chars: its own lines kept, each broken between words, a word longer than a line
 * broken inside. Nothing of the text is left out.
 */
function wrap(text: string, room: number): string[] {
  const out: string[] = []

  for (const paragraph of text.split('\n')) {
    let line = ''

    for (const word of paragraph.split(' ').filter(part => part !== '')) {
      let rest = word

      if (line !== '' && line.length + 1 + rest.length <= room) {
        line = `${line} ${rest}`
        continue
      }

      if (line !== '') out.push(line)

      for (; rest.length > room; rest = rest.slice(room)) out.push(rest.slice(0, room))

      line = rest
    }

    if (line !== '') out.push(line)
  }

  return out
}

/** Whom an instruction or a hook is for as its row shows it: cut where it would take more than its share of the row. */
function whomShown(row: { whom: string }, width: number): string {
  return clip(row.whom, Math.max(WHOM_LEAST, Math.floor(width * WHOM_SHARE)))
}

/** `3  orders, payments  Answer the boss in Turkish.`: an instruction's id, whom it is for and the start of its text, two spaces apart. */
function instructionLine(row: InstructionRow, width: number, pad: { id: number; whom: number }): string {
  return rowLine(width, `${String(row.id).padStart(pad.id)}  ${whomShown(row, width).padEnd(pad.whom)} `, firstLine(row.text, width), [])
}

/** `guard before Bash`. */
function hookWhat(row: HookRow): string {
  return `${row.kind} ${row.when} ${row.tool}`
}

/** `2  orders, payments  guard before Bash  node check-commit.js`: a hook's id, whom it is for, what it is and the start of its command. */
function hookLine(row: HookRow, width: number, pad: { id: number; whom: number }): string {
  return rowLine(width, `${String(row.id).padStart(pad.id)}  ${whomShown(row, width).padEnd(pad.whom)} `, firstLine(`${hookWhat(row)}  ${row.run}`, width), [])
}

/** The longest of `texts`, or 0 below the width where rows are padded into columns. */
function padFor(texts: string[], width: number): number {
  return width >= COLUMNS_FROM ? Math.max(0, ...texts.map(text => text.length)) : 0
}

/**
 * `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns): every row one line, `wrap="truncate-end"`.
 * `viewOnly` (design E16) is what a session draws that does not run the team, a member's own window and a second
 * terminal that looks on: the pickers, the buttons (the `drop` of an instruction and of a hook too) and the hire line are left out, tabs
 * and rows still open, and why the office is not working is the first line above the rows.
 */
export function drawPane(
  els: PaneElements,
  view: View | undefined,
  ui: PaneUi,
  act: PaneActions,
  columns: number,
  viewOnly = false,
): RenderElement {
  const { Box, Text, Button, Input, Select } = els
  const width = Number.isFinite(columns) && columns >= 1 ? Math.max(NARROWEST, Math.floor(columns)) : UNMEASURED
  const inner = width - INDENT

  // A Text wraps by default; a row here is one line, cut at its end. The cut is made here too (`clip`), so a row is
  // within `columns` on a surface that would wrap it anyway.
  const line = (text: string, room: number, dim = false): RenderElement => (
    <Text mono dimColor={dim} wrap="truncate-end">
      {clip(text, room)}
    </Text>
  )

  // A line of several runs: the coloured ones are Texts inside the line's own, so the line is still one element.
  const painted = (segs: Seg[], room: number): RenderElement => (
    <Text mono wrap="truncate-end">
      {runs(cut(segs, room)).map(seg =>
        seg.color === undefined ? (
          seg.text
        ) : (
          <Text mono color={seg.color}>
            {seg.text}
          </Text>
        ),
      )}
    </Text>
  )

  if (view === undefined || (view.halted !== '' && !viewOnly)) {
    return (
      <Box flexDirection="column" width={width}>
        {view === undefined ? (
          line('no crew in this session', width, true)
        ) : (
          <Text mono color="warning" wrap="truncate-end">
            {firstLine(view.halted, width)}
          </Text>
        )}
      </Box>
    )
  }

  const tabs = (
    <Box columnGap={2}>
      {TABS.map(tab => (
        <Button key={`tab:${tab}`} label={tab} plain dimColor={tab !== ui.tab} onPress={() => act.tab(tab)}>
          <Text bold={tab === ui.tab} underline={tab === ui.tab}>
            {tab}
          </Text>
        </Button>
      ))}
    </Box>
  )

  // A Select must hold its drawn value among its options: a value set by hand (`/crew set x model=…`) joins the list.
  const picker = (seat: string, key: string, label: string, known: readonly string[], current: string, pick: (picked: string) => void): RenderElement => {
    const value = current === '' ? 'default' : current
    const values = known.includes(value) ? known : [...known, value]

    return <Select key={`${key}:${seat}`} label={label} value={value} options={values.map(one => ({ value: one }))} onSelect={pick} />
  }

  // An open row (design E15): the pickers, the buttons, what the seat last did and what it holds (G6), what it owes
  // and waits on, its folder and the path of its window script. The manager is the boss's own session: no model to
  // pick, nothing to open, hold, stop or clear.
  // View only: nothing to set or press. The one button between `open` and `stop` reads the seat's state (design E13):
  // `retry` and `resume` run it, `pause` holds it. `sync` and `no sync` stand last, only where the row offers them
  // (`row.core.offer`), and never in a pane that only looks: it draws the lines `core` and `base` and no button.
  const seatDetail = (row: SeatRow): RenderElement => {
    const items = [...labelled('owes', row.owes), ...labelled('waits', row.waits)]
    const seat = row.name
    const member = row.kind !== 'manager'
    const action = row.action

    return (
      <Box flexDirection="column" paddingLeft={INDENT}>
        {!viewOnly && (
          <Box columnGap={2} flexWrap="wrap">
            {member && picker(seat, 'model', 'model', MODELS, row.model, picked => act.set(seat, 'model', picked))}
            {member && picker(seat, 'effort', 'effort', ['default', ...EFFORTS], row.effort, picked => act.set(seat, 'effort', picked))}
            {picker(seat, 'compactat', 'compact at', COMPACT_ATS, row.compactAt === null ? '' : `${row.compactAt}%`, picked => act.set(seat, 'compactat', picked))}
            {picker(seat, 'limit', 'limit', LIMITS, limitText(row.limitUsd), picked => act.limit(seat, picked))}
          </Box>
        )}
        {!viewOnly && (
          <Box columnGap={1} flexWrap="wrap">
            {member && row.canOpen && <Button key={`open:${seat}`} label="open" onPress={() => act.open(seat)} />}
            {member && action !== '' && (
              <Button key={`state:${seat}`} label={action} onPress={() => (action === 'pause' ? act.pause(seat, true) : act.run(seat))} />
            )}
            {member && <Button key={`stop:${seat}`} label="stop" onPress={() => act.halt(seat)} />}
            <Button key={`compact:${seat}`} label="compact" onPress={() => act.compact(seat)} />
            {member && <Button key={`clear:${seat}`} label="clear" onPress={() => act.clear(seat)} />}
            {row.core?.offer === 'sync' && <Button key={`sync:${seat}`} label="sync" onPress={() => act.sync(seat)} />}
            {row.core?.offer === 'no sync' && <Button key={`nosync:${seat}`} label="no sync" onPress={() => act.noSync(seat)} />}
          </Box>
        )}
        {recordLines(row, width, inner).map(segs => painted(segs, inner))}
        {!member && items.length === 0 ? line('nothing open', inner, true) : items.map(item => line(item, inner))}
        {member && line(clipStart(row.root, inner), inner, true)}
        {member && view.script !== '' && line(clipStart(view.script.replace('{name}', seat), inner), inner, true)}
      </Box>
    )
  }

  const team = (): RenderElement => {
    const pad = {
      name: padFor(view.rows.map(row => row.name), width),
      phase: padFor(view.rows.map(row => row.phase), width),
      // At every width: the figures are flush right, so this alone sets the bars under each other.
      percent: Math.max(0, ...view.rows.map(row => (row.contextPercent === null ? 0 : `${row.contextPercent}%`.length))),
    }

    return (
      <Box flexDirection="column">
        {view.rows.length === 0 && line('no seats', width, true)}
        {view.rows.map(row => {
          const glyph = GLYPHS[row.phase] ?? GLYPHS.idle
          const tone = glyph.color === undefined ? { dimColor: QUIET.includes(row.phase) } : { color: glyph.color }
          const [first, ...rest] = seatLine(row, width, pad)
          const open = ui.seat === row.name
          const under = secondParts(row, inner)

          // A row is one Button, so a press anywhere on it opens its detail; the key never holds text that changes.
          // A Button holds strings and Texts only, so each colour of the row is a Text of its own, side by side.
          // not run: a row of more than two Texts was never looked at in a terminal (the test kit draws it on both
          // surfaces; together the runs are never wider than the pane, so none has to give way to another).
          return [
            <Button key={`seat:${row.name}`} plain onPress={() => act.pick(row.name)}>
              <Text mono {...tone}>
                {glyph.mark}
              </Text>
              {[{ text: (first?.text ?? '').slice(glyph.mark.length) }, ...rest].map(seg => (
                <Text mono bold={open} wrap="truncate-end" {...(seg.color === undefined ? {} : { color: seg.color })}>
                  {seg.text}
                </Text>
              ))}
            </Button>,
            // The second line: the branch the seat's folder stands on, how far that is behind, and the sign of the
            // seat's core. It starts under the seat's name and is a button that opens the row as the first line
            // does. The branch and the number are dim; the sign is a Text of its own beside them that is not dim,
            // and `core behind` and `core ?` stand in the theme's warning colour. No line when nothing is known.
            // not run: two buttons for one row were never looked at in a terminal, nor where the focus goes between them.
            // not run: whether a Button that is drawn dim also dims a Text inside it that has a colour of its own was
            // never looked at in a terminal: the Button is dim only where the line has no sign, and the dim text is
            // dim by itself either way. Together the two texts are never wider than the pane (`secondParts`).
            (under.lead !== '' || under.sign !== '') && (
              <Button key={`branch:${row.name}`} plain dimColor={under.sign === ''} onPress={() => act.pick(row.name)}>
                <Text mono dimColor wrap="truncate-end">
                  {' '.repeat(INDENT) + under.lead}
                </Text>
                {under.sign !== '' && (
                  <Text mono wrap="truncate-end" {...(under.warn ? { color: 'warning' as const } : {})}>
                    {under.sign}
                  </Text>
                )}
              </Button>
            ),
            open && seatDetail(row),
          ]
        })}
        {!viewOnly && (
          <Input
            key="hire"
            label="hire"
            placeholder="path"
            submitLabel="hire"
            onSubmit={text => {
              if (text.trim() !== '') act.hire(text.trim())
            }}
          />
        )}
      </Box>
    )
  }

  // `title` is given when the row had to cut it.
  const workDetail = (work: WorkRow, title: string): RenderElement => (
    <Box flexDirection="column" paddingLeft={INDENT}>
      {title !== '' && line(title, inner)}
      {work.open && !viewOnly && (
        <Box columnGap={1} flexWrap="wrap">
          <Button
            key={`budget:${work.id}`}
            label={`+${BUDGET_STEP}`}
            onPress={() => act.budget(work.id, BUDGET_STEP)}
          />
          <Button key={`close:${work.id}`} label="close" onPress={() => act.close(work.id)} />
        </Box>
      )}
    </Box>
  )

  const works = (): RenderElement => {
    const pad = padFor(view.works.map(work => work.id), width)

    return (
      <Box flexDirection="column">
        {view.works.length === 0 && line('no work', width, true)}
        {view.works.map(work => {
          const text = workLine(work, width, pad)
          const title = firstLine(work.title, 400)
          const cut = text.includes(title) ? '' : title
          const open = ui.work === work.id && ((work.open && !viewOnly) || cut !== '')

          return [
            <Button key={`work:${work.id}`} plain dimColor={!work.open} onPress={() => act.pickWork(work.id)}>
              <Text mono bold={open} wrap="truncate-end">
                {text}
              </Text>
            </Button>,
            open && workDetail(work, cut),
          ]
        })}
      </Box>
    )
  }

  // The pane's window opens at the top of the tree, so the newest line is drawn first.
  const mail = (): RenderElement => (
    <Box flexDirection="column">
      {view.mail.length === 0 && line('no mail', width, true)}
      {[...view.mail].reverse().map(one => line(mailLine(one, width), width))}
    </Box>
  )

  // The boss's harness (G7, G8): one row for each instruction, then one for each hook under the line `hooks` (the two
  // are numbered apart). An open row shows whom it is for where the row had to cut that, the whole text or the whole
  // hook, and `drop`. View only: nothing to press.
  const harness = (): RenderElement => {
    const listed = [...view.instructions, ...view.hooks]
    const pad = {
      id: Math.max(0, ...listed.map(row => String(row.id).length)),
      whom: padFor(listed.map(row => whomShown(row, width)), width),
    }

    return (
      <Box flexDirection="column">
        {view.instructions.length === 0 && line('no instructions', width, true)}
        {view.instructions.map(row => {
          const open = ui.instruction === row.id

          return [
            <Button key={`instruction:${row.id}`} plain onPress={() => act.pickInstruction(row.id)}>
              <Text mono bold={open} wrap="truncate-end">
                {instructionLine(row, width, pad)}
              </Text>
            </Button>,
            open && (
              <Box flexDirection="column" paddingLeft={INDENT}>
                {whomShown(row, width) !== row.whom && wrap(row.whom, inner).map(text => line(text, inner, true))}
                {wrap(row.text, inner).map(text => line(text, inner))}
                {!viewOnly && (
                  <Box>
                    <Button key={`drop:${row.id}`} label="drop" onPress={() => act.drop(row.id)} />
                  </Box>
                )}
              </Box>
            ),
          ]
        })}
        {view.hooks.length > 0 && line('hooks', width, true)}
        {view.hooks.map(row => {
          const open = ui.hook === row.id

          return [
            <Button key={`hook:${row.id}`} plain onPress={() => act.pickHook(row.id)}>
              <Text mono bold={open} wrap="truncate-end">
                {hookLine(row, width, pad)}
              </Text>
            </Button>,
            open && (
              <Box flexDirection="column" paddingLeft={INDENT}>
                {whomShown(row, width) !== row.whom && wrap(row.whom, inner).map(text => line(text, inner, true))}
                {wrap(`${hookWhat(row)} · ${row.timeoutSec}s`, inner).map(text => line(text, inner, true))}
                {row.match !== '' && wrap(`match ${row.match}`, inner).map(text => line(text, inner, true))}
                {wrap(row.run, inner).map(text => line(text, inner))}
                {!viewOnly && (
                  <Box>
                    <Button key={`unhook:${row.id}`} label="drop" onPress={() => act.dropHook(row.id)} />
                  </Box>
                )}
              </Box>
            ),
          ]
        })}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" width={width}>
      {view.halted !== '' && (
        <Text mono color="warning" wrap="truncate-end">
          {firstLine(view.halted, width)}
        </Text>
      )}
      {tabs}
      {ui.tab === 'work' ? works() : ui.tab === 'mail' ? mail() : ui.tab === 'harness' ? harness() : team()}
    </Box>
  )
}
