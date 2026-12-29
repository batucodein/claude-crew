// The details of the seat that is open in the tab `Team`: why it needs the boss, what it did and what it holds, what it
// costs, what it is set to and what it may do. The manager is the boss's own session: it has no model to pick, and nothing
// to open, hold, stop or clear.

import type { RenderElement } from 'claude-code'

import { comparedParts } from '../core/behind'
import { reached } from '../core/books'
import { branchParts } from '../core/head'
import { DECISIONS_BOOK } from '../core/notes'
import { age, clock, tokensText, usd } from '../core/text'
import type { SeatRow } from '../core/types'
import { LABEL, WARMTH, cutName, cutStart, cutText, fold, meter, plain, size, widthOf } from './cells'
import type { Seg } from './cells'
import { OTHER, askChoices, compactChoices, effortChoices, limitChoices, modelChoices, raised } from './choices'
import type { Choices } from './choices'
import { fieldKey, nameKey, pickerKey, titleKey } from './keys'
import type { Ctx } from './kit'
import { broken, fact, facts, names, pressRows, presses, pressesWidth, tells, title, valueRoom } from './parts'
import type { Press } from './parts'
import { noteParts } from './notes'
import { assignedLines, mayParts, refusedLines } from './permissions'
import { rightsOfRow } from './rights'

/** Cells of the bar, and of the one that is drawn where that does not fit beside its figures. */
const BAR = 12
const BAR_NARROW = 5
/** The most lines a text of the boss's own work takes (what a seat was told, said, owes and waits on). */
const TEXT_LINES = 4
/** Cells between two columns. */
const BETWEEN = 2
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

/** What a seat does at this moment, in words: `Bash npm test`, `waits on orders #or7`, `queued · 2 waiting`, `paused · 2 waiting`, `window open`, or its state alone. */
export function doing(row: Pick<SeatRow, 'phase' | 'note'>): string {
  const note = plain(row.note)

  if (note === '') return row.phase

  return row.phase === 'waiting' ? `waits ${note}` : row.phase === 'queued' || row.phase === 'paused' ? `${row.phase} · ${note}` : note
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

/** A line of a label and its text with buttons behind it, or under it where they do not fit. */
function withPresses(ctx: Ctx, lines: Seg[][], all: readonly Press[], room: number): RenderElement[] {
  const { kit } = ctx
  const { Box } = kit.els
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

function core(ctx: Ctx, row: SeatRow, room: number): RenderElement[] {
  if (row.core === null) return []

  const { act, viewOnly } = ctx
  const { offer, warn } = row.core
  const lines = tells('Core', row.core.line, room, warn ? { color: 'warning' } : {})
  const all: Press[] =
    viewOnly || offer === null ? [] : offer === 'sync' ? [{ key: `sync:${row.name}`, labels: ['Sync'], press: () => act.sync(row.name) }] : [{ key: `nosync:${row.name}`, labels: ['No sync'], press: () => act.noSync(row.name) }]

  return withPresses(ctx, lines, all, room)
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
// Whom it stands under, and who stands under it
// ---------------------------------------------------------------------------------------------------------------

/** A submanager stands under the manager alone, and so does the member that changes Crew itself. */
function movable(row: SeatRow): boolean {
  return (row.kind === 'service' || row.kind === 'custom') && row.dev !== true
}

/** The value of the last option of `Under`, which no name can have: a field opens in which the name of a new submanager is typed. */
const NEW = '*new'
/** Cells the field for that name takes with its whole label, `Submanager: name`; in a narrower room the label is `Name`. */
const NAMED = 16

/** `Under      billing ▾`: the manager and every submanager. A pick moves the member at once. */
function standsUnder(ctx: Ctx, row: SeatRow, room: number): RenderElement[] {
  const { kit, view, ui, act, viewOnly } = ctx
  const { Box, Input, Select } = kit.els
  const now = row.lead === '' ? 'manager' : row.lead
  const all = ['manager', ...view.rows.filter(one => one.kind === 'submanager').map(one => one.name)]

  if (viewOnly) return kit.lines(tells('Under', now, room), room)
  if (ui.naming) {
    return [
      ...beside(
        ctx,
        'Under',
        <Box width={valueRoom(room)}>
          <Input key={nameKey(row.name)} autoFocus label={valueRoom(room) < NAMED ? 'Name' : 'Submanager'} placeholder="name" submitLabel="make" {...(ui.amount === '' ? {} : { value: ui.amount })} onSubmit={text => act.named(row.name, text)} />
        </Box>,
        room,
      ),
      ...under(ctx, [{ key: `unname:${row.name}`, labels: ['Cancel'], press: () => act.naming(false) }], room),
    ]
  }

  const pick = (value: string): void => {
    if (value === NEW) act.naming(true)
    else if (value !== now) act.under(row.name, value)
  }

  return beside(
    ctx,
    'Under',
    <Select key={pickerKey(row.name, 'under', ui.turn)} value={now} options={[...all.map(one => ({ value: one, label: cutText(plain(one), valueRoom(room) - 2) })), { value: NEW, label: 'new…' }]} onSelect={pick} />,
    room,
  )
}

/** What a name is cut to in the boxes, where that gives a second column, and the cells of the box before it. */
const BOX_NAME = 12
const TICK = 4

/**
 * `Members    orders · cart · refunds`; a press opens every member of the crew with a box, ticked where it stands under this
 * one, in columns filled downwards. Where a member stands now is seen in the list, which stays. A box that is unticked again
 * brings the member back to where it stood when the boxes were opened.
 */
function teamLines(ctx: Ctx, row: SeatRow, room: number): RenderElement[] {
  const { kit, view, ui, act, viewOnly } = ctx
  const { Box } = kit.els
  const lines = names('Members', row.team.length === 0 ? ['none'] : row.team, room)

  if (viewOnly) return kit.lines(lines, room)

  const head = kit.row(`team:${row.name}`, lines, room, ui.picking !== null, act.pickTeam)

  if (ui.picking === null) return [head]

  // Its own first, then the others, in the order of the list when the boxes were opened: a tick moves a member in the list, and
  // no box may move while they are ticked. Who joined since stands at the end.
  const stood = Object.keys(ui.picking)
  const at = (one: SeatRow): number => (stood.includes(one.name) ? stood.indexOf(one.name) - (ui.picking?.[one.name] === row.name ? stood.length : 0) : stood.length)
  const all = view.rows.filter(movable).sort((a, b) => at(a) - at(b))
  const longest = Math.max(1, ...all.map(one => widthOf(plain(one.name))))
  const across = (name: number): number => Math.max(1, Math.floor((room + BETWEEN) / (TICK + name + BETWEEN)))
  const name = across(longest) > 1 ? longest : across(BOX_NAME) > 1 ? BOX_NAME : Math.min(longest, Math.max(1, room - TICK))
  const down = Math.max(1, Math.ceil(all.length / across(name)))
  const leads = view.rows.filter(one => one.kind === 'submanager' && one !== row).map(one => one.name)
  const box = (one: SeatRow): RenderElement => {
    const on = one.lead === row.name
    // Where it stood can be a submanager that was let go since.
    const was = leads.find(lead => lead === ui.picking?.[one.name]) ?? 'manager'

    return kit.row(`tick:${row.name}-${one.name}`, [[{ text: `${on ? '[x]' : '[ ]'} ${cutName(plain(one.name), name)}` }]], TICK + name, false, () => act.tick(one.name, row.name, was))
  }

  return [
    head,
    <Box columnGap={BETWEEN}>
      {Array.from({ length: Math.ceil(all.length / down) }, (_, at) => (
        <Box flexDirection="column" width={TICK + name}>
          {all.slice(at * down, (at + 1) * down).map(box)}
        </Box>
      ))}
    </Box>,
  ]
}

/** `Given by   sales · W-3  [ Hand to billing ]`: work that somebody else gave than whom the seat stands under. That one gets the report, and the button changes it. */
function givenBy(ctx: Ctx, row: SeatRow, room: number): RenderElement[] {
  const over = row.lead === '' ? 'manager' : row.lead

  return row.given
    .filter(one => one.from !== over)
    .flatMap((one, at) =>
      withPresses(
        ctx,
        tells(at === 0 ? 'Given by' : '', `${plain(one.from)} · ${plain(one.work)}`, room),
        ctx.viewOnly ? [] : [{ key: `hand:${row.name}-${one.work}`, labels: [`Hand to ${over}`, 'Hand over'], press: () => ctx.act.handOver(row.name, one.work) }],
        room,
      ),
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
  const sub = row.kind === 'submanager'
  const seat = row.name
  const inner = valueRoom(room)
  const lines = (all: readonly (readonly Seg[])[]): RenderElement[] => kit.lines(all, room)
  const told = (label: string, all: readonly string[]): Seg[][] => fact(label, all.flatMap(text => broken(plain(text), inner, {}, TEXT_LINES)), room)
  // A submanager has such a row only while it was given or refused something.
  const rights = member ? view.rights.find(one => one.name === seat) : undefined
  // What it may do and what it was refused lead to the tab where that is changed.
  const pressed = (key: string, all: Seg[][]): RenderElement[] => (all.length === 0 ? [] : viewOnly ? lines(all) : [kit.row(key, all, room, false, () => act.showRights(seat))])
  const branch = branchParts(row.head, Infinity).map((part, at) => (at === 0 ? cutStart(plain(part), inner) : part))
  const figures = context(row, room)
  const noted = facts('Notes', noteParts(view.books, seat, !member), room)
  const holds: Press[] = viewOnly ? [] : [{ key: `compact:${seat}`, labels: ['Compact'], press: () => act.compact(seat) }, ...(member ? [{ key: `clear:${seat}`, labels: ['Clear'], press: () => act.clear(seat) }] : [])]
  const place = (label: string, text: string): Seg[][] => facts(label, [[{ text: cutStart(plain(text, Infinity), inner) }]], room)
  // Another key than the same button has in the list: the keyboard is found again by the key, and both can be drawn at once.
  const buttons: Press[] = [
    ...raise(ctx, row, `title-raise:${seat}`),
    ...(member ? [...stateOf(ctx, row, `state:${seat}`), { key: `stop:${seat}`, labels: ['Stop'], press: () => act.halt(seat) }, opener(ctx, row, `open:${seat}`)] : []),
    ...(sub ? [{ key: `fire:${seat}`, labels: ['Fire'], press: () => act.fireSub(seat) }] : []),
  ]

  const groups: RenderElement[][] = [
    title(ctx, room, titleKey('seat', seat), seat, () => act.pick(seat), buttons),
    // Whom it leads stands first: with the boxes open there, all of them are seen without scrolling.
    sub ? teamLines(ctx, row, room) : [],
    [
      ...lines([...state(row, room), ...(member ? told('Task', [row.task]) : [])]),
      ...givenBy(ctx, row, room),
      ...lines([...(member ? told('Last', [row.last]) : []), ...told('Owes', row.owes), ...told('Waits', row.waits), ...facts('Pending', row.pending > 0 ? [[{ text: String(row.pending) }]] : [], room)]),
    ],
    [
      ...lines([...(member ? changed(row, room) : []), ...facts('Branch', texts([...branch, ...comparedParts(row.behind, clock).map(part => plain(part))]), room)]),
      ...core(ctx, row, room),
      ...lines(facts('Base', texts(baseParts(row.coreBase, room)), room)),
    ],
    noted.length === 0 ? [] : viewOnly ? lines(noted) : [kit.row(`notes:${seat}`, noted, room, false, () => act.openNote(member ? seat : DECISIONS_BOOK, ''))],
    [
      // The buttons stay where nothing is known of the conversation yet, under their label alone.
      ...lines(figures.length === 0 && holds.length > 0 ? [[{ text: 'Context', dim: true }]] : figures),
      ...under(ctx, holds, room),
      ...lines(facts('Spent', texts([`${usd(row.monthUsd)} this month`, `${usd(row.costUsd)} in all`, ...(sub ? [`its module ${usd(row.teamUsd)} this month`] : [])]), room)),
    ],
    [...(movable(row) ? standsUnder(ctx, row, room) : []), ...settings(ctx, row).flatMap(one => setting(ctx, row, one, room))],
    [
      ...(rights === undefined ? [] : [...pressed(`may:${seat}`, [...facts('May', texts(mayParts(rightsOfRow(rights))), room), ...assignedLines(rights, room)]), ...pressed(`refused:${seat}`, refusedLines(rights.refused, room))]),
      ...lines([...(member && !sub ? place('Folder', row.root) : []), ...place('Window', member ? view.script.replace('{name}', seat) : '')]),
    ],
  ]

  return (
    <Box flexDirection="column" width={room}>
      {groups.filter(group => group.length > 0).flatMap((group, at) => (at === 0 ? group : [kit.gap(), ...group]))}
    </Box>
  )
}
