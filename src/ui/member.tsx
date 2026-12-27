// The details of the seat that is open in the tab `Team`: why it needs the boss, what it did and what it holds, what it
// costs, what it is set to and what it may do. The manager is the boss's own session: it has no model to pick, and nothing
// to open, hold, stop or clear.

import type { RenderElement } from 'claude-code'

import { comparedParts } from '../core/behind'
import { reached } from '../core/books'
import { branchParts } from '../core/head'
import { age, clock, tokensText, usd } from '../core/text'
import type { SeatRow } from '../core/types'
import { LABEL, WARMTH, cutStart, cutText, fold, meter, plain, size } from './cells'
import type { Seg } from './cells'
import { OTHER, askChoices, compactChoices, effortChoices, limitChoices, modelChoices, raised } from './choices'
import type { Choices } from './choices'
import { fieldKey, pickerKey, titleKey } from './keys'
import type { Ctx } from './kit'
import { broken, fact, facts, pressRows, presses, pressesWidth, tells, title, valueRoom } from './parts'
import type { Press } from './parts'
import { assignedLines, mayParts, refusedLines } from './permissions'
import { rightsOfRow } from './rights'

/** Cells of the bar, and of the one that is drawn where that does not fit beside its figures. */
const BAR = 12
const BAR_NARROW = 5
/** The most lines a text of the boss's own work takes (what a seat was told, said, owes and waits on). */
const TEXT_LINES = 4
/** The least a folder's name keeps in the step `pull in <folder>`, in cells. */
const NAME_ROOM = 8
/** Cells the field of an amount of dollars takes with its whole label, `$ a month: 12.50`; in a narrower room the label is `$`. */
const MONEY = 16

// ---------------------------------------------------------------------------------------------------------------
// What the list shows of a seat too
// ---------------------------------------------------------------------------------------------------------------

/** The seat may spend nothing more this month: judged as the office judges it, or a row that says so would have no way out. */
export function atLimit(row: Pick<SeatRow, 'limitUsd' | 'monthUsd'>): row is { limitUsd: number; monthUsd: number } {
  return row.limitUsd !== null && reached(row.limitUsd, row.monthUsd)
}

/** Why a seat needs the boss, or what its last run failed with: its note with a capital. */
export function why(row: SeatRow): string {
  const note = plain(row.note) || row.phase

  return row.phase === 'needs you' && atLimit(row) ? `Limit reached, ${usd(row.monthUsd)} of ${usd(row.limitUsd)}` : note.slice(0, 1).toUpperCase() + note.slice(1)
}

/** What a seat does at this moment, in words: `Bash npm test`, `waits on orders #or7`, `queued · 2 waiting`, `window open`, or its state alone. */
export function doing(row: Pick<SeatRow, 'phase' | 'note'>): string {
  const note = plain(row.note)

  if (note === '') return row.phase

  return row.phase === 'waiting' ? `waits ${note}` : row.phase === 'queued' ? `queued · ${note}` : note
}

/** `Raise to $10`, the way out for a seat at its limit, or the amount alone where that is too wide; none above the last step. */
export function raise(ctx: Ctx, row: SeatRow, key: string): Press[] {
  const next = atLimit(row) ? raised(row) : undefined

  return next === undefined ? [] : [{ key, labels: [`Raise to ${next}`, next], press: () => ctx.act.limit(row.name, next), main: true }]
}

/** The button that a seat's state asks for: `Retry` and `Resume` run it, `Pause` holds it. None at its limit. */
export function stateOf(ctx: Ctx, row: SeatRow, key: string): Press[] {
  const { act } = ctx

  switch (row.action) {
    case 'retry':
      return [{ key, labels: ['Retry'], press: () => act.run(row.name) }]
    case 'resume':
      return [{ key, labels: ['Resume'], press: () => act.run(row.name) }]
    case 'pause':
      return [{ key, labels: ['Pause'], press: () => act.pause(row.name, true) }]
    default:
      return []
  }
}

/** The button that opens a seat's own window: dim while it cannot be opened, and never left out, or another button would come to stand where it was. */
export function opener(ctx: Ctx, row: SeatRow, key: string): Press {
  return { key, labels: ['Open'], press: () => ctx.act.open(row.name), dim: !row.canOpen }
}

// ---------------------------------------------------------------------------------------------------------------
// The lines
// ---------------------------------------------------------------------------------------------------------------

function texts(all: readonly string[]): Seg[][] {
  return all.map(text => [{ text }])
}

/** `Needs you  Limit reached, $5.02 of $5.00`, `Now        Bash npm test`: what its row says of the seat, whole, since a row may have to cut it, and in words where a row has the sign alone. */
function state(row: SeatRow, room: number): Seg[][] {
  switch (row.phase) {
    case 'needs you':
      return tells('Needs you', why(row), room, { color: 'warning' })
    case 'retrying':
      return tells('Retrying', why(row), room, { color: 'error' })
    // What waits for one at rest has a line of its own.
    case 'idle':
    case 'paused':
      return tells('Now', row.phase, room)
    default:
      return tells('Now', doing(row), room)
  }
}

/**
 * The parts of the line `Base` from the row's own text (`coreBase.line`): the base's name, how it lies to its target, and
 * the step `pull in <folder>` where the row has one. The folder is the owner's own, as it was written; wider than the room it
 * is cut at its start, since its end names the repository.
 */
function baseParts(base: SeatRow['coreBase'], room: number): string[] {
  if (base === null) return []

  const step = base.pull === '' ? '' : ` · pull in ${base.pull}`
  const body = plain(step !== '' && base.line.endsWith(step) ? base.line.slice(0, -step.length) : base.line)
  const lead = `${base.base} · `
  const said = base.base !== '' && body.startsWith(lead) ? [base.base, body.slice(lead.length)] : [body]

  return [...said, ...(step === '' ? [] : [`pull in ${cutStart(plain(base.pull, Infinity), Math.max(NAME_ROOM, valueRoom(room) - 'pull in '.length))}`])].filter(part => part !== '')
}

/**
 * What git said of the folder when the seat last ran: how many files, the commit, and the files it named. The branch of
 * that run is named only where the folder stands on another one now, which the line `Branch` says. A row whose folder git was not
 * asked about has no such line.
 */
function changed(row: SeatRow, room: number): Seg[][] {
  if (row.files === null) return []

  const inner = valueRoom(room)
  const branch = plain(row.branch)
  const names = row.names.map(name => plain(name)).filter(name => name !== '')
  const more = row.files - names.length
  const said = fold(texts([`${row.files} ${row.files === 1 ? 'file' : 'files'}`, branch === row.head?.branch ? '' : cutStart(branch, inner), plain(row.commit)]), inner)

  return fact('Changed', [...said, ...texts(names.map(name => cutStart(name, inner))), ...(names.length > 0 && more > 0 ? [[{ text: `+${more} more`, dim: true }]] : [])], room)
}

/** `━━━━──────── 31% of 200k`, then `warm 12m`, then what the next prompt costs; a part that is not known is left out. */
function context(row: SeatRow, room: number): Seg[][] {
  const figure = row.contextPercent === null ? '' : `${row.contextPercent}%${row.contextBase === null ? '' : ` of ${tokensText(row.contextBase)}`}`
  const bar = [BAR, BAR_NARROW].find(one => one + 1 + figure.length <= valueRoom(room))
  const filled = bar === undefined ? [] : [...meter(row, bar).slice(0, 2), { text: ' ' }]

  return facts(
    'Context',
    [
      figure === '' ? [] : [...filled, { text: figure }],
      row.warmth === '' ? [] : [{ text: row.warmth, color: WARMTH[row.warmth] }, { text: row.warmMin === null ? '' : ` ${row.warmMin < 1 ? '0m' : age(row.warmMin * 60_000)}` }],
      row.nextUsd === null ? [] : [{ text: `next prompt ~${usd(row.nextUsd)}` }],
    ],
    room,
  )
}

/** Buttons under a value: set in as far as the value is. */
function under(ctx: Ctx, all: readonly Press[], room: number): RenderElement[] {
  const { Box } = ctx.kit.els

  return pressRows(ctx.kit, all, valueRoom(room)).map(row => <Box paddingLeft={room - valueRoom(room)}>{row}</Box>)
}

function core(ctx: Ctx, row: SeatRow, room: number): RenderElement[] {
  if (row.core === null) return []

  const { kit, act, viewOnly } = ctx
  const { Box } = kit.els
  const { offer, warn } = row.core
  const lines = tells('Core', row.core.line, room, warn ? { color: 'warning' } : {})
  const all: Press[] =
    viewOnly || offer === null ? [] : offer === 'sync' ? [{ key: `sync:${row.name}`, labels: ['Sync'], press: () => act.sync(row.name) }] : [{ key: `nosync:${row.name}`, labels: ['No sync'], press: () => act.noSync(row.name) }]
  const last = lines[lines.length - 1]

  if (all.length === 0 || last === undefined || size(last) + 2 + pressesWidth(all, room) > room) return [...kit.lines(lines, room), ...under(ctx, all, room)]

  return [
    ...kit.lines(lines.slice(0, -1), room),
    <Box columnGap={2}>
      {kit.line(last, size(last))}
      {presses(kit, all, room)}
    </Box>,
  ]
}

// ---------------------------------------------------------------------------------------------------------------
// The settings
// ---------------------------------------------------------------------------------------------------------------

type Setting = { what: 'model' | 'effort' | 'compactat' | 'limit' | 'ask'; label: string; choices: Choices }

function settings(ctx: Ctx, row: SeatRow): Setting[] {
  const member = row.kind !== 'manager'

  return [
    ...(member ? [{ what: 'model' as const, label: 'Model', choices: modelChoices(row, ctx.view.models) }, { what: 'effort' as const, label: 'Effort', choices: effortChoices(row) }] : []),
    { what: 'compactat', label: 'Compact at', choices: compactChoices(row) },
    { what: 'limit', label: 'Limit', choices: limitChoices(row) },
    ...(row.asks === undefined ? [] : [{ what: 'ask' as const, label: 'Ask', choices: askChoices(row) }]),
  ]
}

/** A label with an element of the surface's own beside it, or under it where the room is too narrow for both. */
function beside(ctx: Ctx, label: string, element: RenderElement, room: number): RenderElement[] {
  const { kit } = ctx
  const { Box } = kit.els

  if (valueRoom(room) === room) return [kit.line([{ text: label, dim: true }], room), element]

  return [
    <Box>
      {kit.line([{ text: label.padEnd(LABEL), dim: true }], LABEL)}
      {element}
    </Box>,
  ]
}

/** One setting: its picker, or the field in which its amount is typed, or, for who only looks on, its value. */
function setting(ctx: Ctx, row: SeatRow, one: Setting, room: number): RenderElement[] {
  const { kit, ui, act, viewOnly } = ctx
  const { Box, Input, Select } = kit.els
  const { what, label, choices } = one
  const seat = row.name

  if (viewOnly) return kit.lines(tells(label, choices.options.find(option => option.value === choices.value)?.label ?? choices.value, room), room)

  if (ui.typing === what && (what === 'limit' || what === 'compactat')) {
    return [
      // The field grows with what is typed: in a Box of its own width it goes on under itself.
      ...beside(
        ctx,
        label,
        <Box width={valueRoom(room)}>
          <Input
            key={fieldKey(seat, what)}
            autoFocus
            label={what !== 'limit' ? '%' : valueRoom(room) < MONEY ? '$' : '$ a month'}
            placeholder={what === 'limit' ? '12.50' : '10 to 95'}
            submitLabel="set"
            {...(ui.amount === '' ? {} : { value: ui.amount })}
            onSubmit={text => act.typed(seat, what, text)}
          />
        </Box>,
        room,
      ),
      ...under(ctx, [{ key: `cancel:${seat}`, labels: ['Cancel'], press: () => act.typing('') }], room),
    ]
  }

  const pick = (value: string): void => {
    if (value === OTHER && (what === 'limit' || what === 'compactat')) act.typing(what)
    else if (what === 'limit') act.limit(seat, value)
    else act.set(seat, what, value)
  }

  // The surface draws ` ▾` behind the value and does not cut it.
  return beside(
    ctx,
    label,
    <Select key={pickerKey(seat, what, what === 'limit' || what === 'compactat' ? ui.turn : 0)} value={choices.value} options={choices.options.map(option => ({ value: option.value, label: cutText(plain(option.label), valueRoom(room) - 2) }))} onSelect={pick} />,
    room,
  )
}

// ---------------------------------------------------------------------------------------------------------------
// All of it
// ---------------------------------------------------------------------------------------------------------------

/** The details of a seat, its title line first. A group without a line is left out, and an empty line stands between two groups. */
export function memberDetails(ctx: Ctx, row: SeatRow, room: number): RenderElement {
  const { kit, view, act, viewOnly } = ctx
  const { Box } = kit.els
  const member = row.kind !== 'manager'
  const seat = row.name
  const inner = valueRoom(room)
  const lines = (all: readonly (readonly Seg[])[]): RenderElement[] => kit.lines(all, room)
  const told = (label: string, all: readonly string[]): Seg[][] => fact(label, all.flatMap(text => broken(plain(text), inner, {}, TEXT_LINES)), room)
  const rights = member ? view.rights.find(one => one.name === seat) : undefined
  // What it may do and what it was refused lead to the tab where that is changed.
  const pressed = (key: string, all: Seg[][]): RenderElement[] => (all.length === 0 ? [] : viewOnly ? lines(all) : [kit.row(key, all, room, false, () => act.showRights(seat))])
  const branch = branchParts(row.head, Infinity).map((part, at) => (at === 0 ? cutStart(plain(part), inner) : part))
  const figures = context(row, room)
  const holds: Press[] = viewOnly ? [] : [{ key: `compact:${seat}`, labels: ['Compact'], press: () => act.compact(seat) }, ...(member ? [{ key: `clear:${seat}`, labels: ['Clear'], press: () => act.clear(seat) }] : [])]
  const place = (label: string, text: string): Seg[][] => facts(label, [[{ text: cutStart(plain(text, Infinity), inner) }]], room)
  // Another key than the same button has in the list: the keyboard is found again by the key, and both can be drawn at once.
  const buttons: Press[] = [
    ...raise(ctx, row, `title-raise:${seat}`),
    ...(member ? [...stateOf(ctx, row, `state:${seat}`), { key: `stop:${seat}`, labels: ['Stop'], press: () => act.halt(seat) }, opener(ctx, row, `open:${seat}`)] : []),
  ]

  const groups: RenderElement[][] = [
    title(ctx, room, titleKey('seat', seat), seat, () => act.pick(seat), buttons),
    lines([...state(row, room), ...(member ? [...told('Task', [row.task]), ...told('Last', [row.last])] : []), ...told('Owes', row.owes), ...told('Waits', row.waits), ...facts('Pending', row.pending > 0 ? [[{ text: String(row.pending) }]] : [], room)]),
    [
      ...lines([...(member ? changed(row, room) : []), ...facts('Branch', texts([...branch, ...comparedParts(row.behind, clock).map(part => plain(part))]), room)]),
      ...core(ctx, row, room),
      ...lines(facts('Base', texts(baseParts(row.coreBase, room)), room)),
    ],
    [
      // The buttons stay where nothing is known of the conversation yet, under their label alone.
      ...lines(figures.length === 0 && holds.length > 0 ? [[{ text: 'Context', dim: true }]] : figures),
      ...under(ctx, holds, room),
      ...lines(facts('Spent', texts([`${usd(row.monthUsd)} this month`, `${usd(row.costUsd)} in all`]), room)),
    ],
    settings(ctx, row).flatMap(one => setting(ctx, row, one, room)),
    [
      ...(rights === undefined ? [] : [...pressed(`may:${seat}`, [...facts('May', texts(mayParts(rightsOfRow(rights))), room), ...assignedLines(rights, room)]), ...pressed(`refused:${seat}`, refusedLines(rights.refused, room))]),
      ...lines([...(member ? place('Folder', row.root) : []), ...place('Window', member ? view.script.replace('{name}', seat) : '')]),
    ],
  ]

  return (
    <Box flexDirection="column" width={room}>
      {groups.filter(group => group.length > 0).flatMap((group, at) => (at === 0 ? group : [kit.gap(), ...group]))}
    </Box>
  )
}
