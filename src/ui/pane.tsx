// The pane's drawing (PROTOCOL 10 Pane): a function of the view and of where the boss is in it. Nothing here reads or
// writes state: every press, pick and submit leaves through `PaneActions`, and the caller draws again with what changed.
// The rules for this surface: labels, actions and numbers only; an empty state is one short line; a row is one line.

import type { Color, Elements, RenderElement } from 'claude-code'

import { EFFORTS } from '../core/config'
import { clip, clock, firstLine, usd } from '../core/text'
import type { MailLine, PaneUi, Phase, SeatRow, View, WorkRow } from '../core/types'

/** The five elements the pane draws with. Every surface's table (`$.ui.resolve(e)`) carries them with these props. */
export type PaneElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Select'>

export type PaneActions = {
  tab: (tab: PaneUi['tab']) => void
  pick: (seat: string) => void
  pickWork: (work: string) => void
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

const TABS: readonly PaneUi['tab'][] = ['team', 'work', 'mail']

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

/** A figure at the right end of a row; when the row is too narrow, the lowest `keep` leaves first. */
type Figure = { text: string; keep: number }

/**
 * One row of at most `width` chars: `head`, then `text` cut to the room that is left, then the figures flush right.
 * Figures give way before `text` is cut below its share of the row. `whole`: the text is why the row needs the boss
 * (`limit reached ($5.00)`), so every figure gives way before one char of it is cut.
 */
function rowLine(width: number, head: string, text: string, figures: Figure[], whole = false): string {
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

  if (right === '') return clip(left, width)

  return clip(left + ' '.repeat(Math.max(2, width - left.length - right.length)) + right, width)
}

/** A limit as its picker shows it and as `/crew limit` reads it back: `none`, `$5`, `$12.50`. Never shortened (`$1.5k` is no amount). */
function limitText(limitUsd: number | null): string {
  return limitUsd === null ? 'none' : `$${Number.isInteger(limitUsd) ? limitUsd : limitUsd.toFixed(2)}`
}

/** `text` cut to its last `max` chars: a path's end says more than its start. */
function clipStart(text: string, max: number): string {
  return text.length <= max ? text : '… ' + text.slice(text.length - Math.max(0, max - 2)).trimStart()
}

function seatLine(row: SeatRow, width: number, pad: { name: number; phase: number }): string {
  const mark = (GLYPHS[row.phase] ?? GLYPHS.idle).mark
  const head = `${mark} ${row.name.padEnd(pad.name)} ${row.phase.padEnd(pad.phase)}`

  return rowLine(width, head, firstLine(row.note, width), [
    { text: [row.model, row.effort].filter(part => part !== '').join('·'), keep: 1 },
    { text: row.pending > 0 ? `${row.pending} pending` : '', keep: 2 },
    { text: usd(row.monthUsd), keep: 3 },
    { text: row.contextPercent === null ? '' : `${row.contextPercent}%`, keep: 4 },
  ], row.phase === 'needs you')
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

/** `owes  #pa2 ask from payments`, the lines after the first set in under it. */
function labelled(label: string, lines: string[]): string[] {
  return lines.map((text, at) => `${(at === 0 ? label : '').padEnd(7)}${firstLine(text, 400)}`)
}

/** The longest of `texts`, or 0 below the width where rows are padded into columns. */
function padFor(texts: string[], width: number): number {
  return width >= COLUMNS_FROM ? Math.max(0, ...texts.map(text => text.length)) : 0
}

/**
 * `els` = `$.ui.resolve(e)`. Sized to `columns` (the pane's bodyColumns): every row one line, `wrap="truncate-end"`.
 * `viewOnly` (design E16) is what a session draws that does not run the team, a member's own window and a second
 * terminal that looks on: the pickers, the buttons and the hire line are left out, tabs and rows still open, and why
 * the office is not working is the first line above the rows.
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

  // An open row (design E15): the pickers, the buttons, what the seat owes and waits on, its folder and the path of
  // its window script. The manager is the boss's own session: no model to pick, nothing to open, hold, stop or clear.
  // View only: nothing to set or press. The one button between `open` and `stop` reads the seat's state (design E13):
  // `retry` and `resume` run it, `pause` holds it.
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
          </Box>
        )}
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
    }

    return (
      <Box flexDirection="column">
        {view.rows.length === 0 && line('no seats', width, true)}
        {view.rows.map(row => {
          const glyph = GLYPHS[row.phase] ?? GLYPHS.idle
          const tone = glyph.color === undefined ? { dimColor: QUIET.includes(row.phase) } : { color: glyph.color }
          const text = seatLine(row, width, pad)
          const open = ui.seat === row.name

          // A row is one Button, so a press anywhere on it opens its detail; the key never holds text that changes.
          return [
            <Button key={`seat:${row.name}`} plain onPress={() => act.pick(row.name)}>
              <Text mono {...tone}>
                {glyph.mark}
              </Text>
              <Text mono bold={open} wrap="truncate-end">
                {text.slice(glyph.mark.length)}
              </Text>
            </Button>,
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

  return (
    <Box flexDirection="column" width={width}>
      {view.halted !== '' && (
        <Text mono color="warning" wrap="truncate-end">
          {firstLine(view.halted, width)}
        </Text>
      )}
      {tabs}
      {ui.tab === 'work' ? works() : ui.tab === 'mail' ? mail() : team()}
    </Box>
  )
}
