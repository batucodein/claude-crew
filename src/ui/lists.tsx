// The tabs beside the team: work, mail, and two of the three under `Rules`, instructions and hooks. The third is
// src/ui/permissions.tsx.

import type { RenderElement } from 'claude-code'

import { clock, usd } from '../core/text'
import type { HookRow, InstructionRow, MailLine, WorkRow } from '../core/types'
import { cut, cutText, joined, plain, size, widthOf } from './cells'
import type { Seg } from './cells'
import { rowKey, titleKey } from './keys'
import type { Ctx, Sheet } from './kit'
import { broken, empty, facts, flush, padded, stack, tells, title } from './parts'
import type { Press } from './parts'

/** What the budget button adds to a work item's message budget. */
const BUDGET_STEP = 20
/** The most cells the second line of a work item is set in, under its title. */
const SET_IN = 8
/** The share of a row that whom an instruction or a hook is for may take, and the least it gets, in cells. */
const WHOM_SHARE = 0.4
const WHOM_LEAST = 8
/** From this width on whom they are for stands in a column; in a narrower list those cells go to the text. */
const COLUMNS_FROM = 48
/** What a mail says stands under its time, set in as far as that is wide, in at most so many lines: the view carries 80 characters of it. */
const MAIL_IN = 6
const MAIL_TEXT = 2

// ---------------------------------------------------------------------------------------------------------------
// Work
// ---------------------------------------------------------------------------------------------------------------

/** What is blocked first, then the other open work, then what is closed; in each the newest first. */
function inOrder(works: readonly WorkRow[]): WorkRow[] {
  const rank = (work: WorkRow): number => (!work.open ? 2 : work.blocked > 0 ? 0 : 1)

  return [...works].reverse().sort((a, b) => rank(a) - rank(b))
}

const blocked = (work: WorkRow): Seg[] => (work.blocked > 0 ? [{ text: `${work.blocked} blocked`, color: 'warning' }] : [])
const paused = (work: WorkRow): Seg[] => (work.paused ? [{ text: 'paused', color: 'warning' }] : [])
// Once an item is closed nobody knows any more which of its orders had been reported on.
const reported = (work: WorkRow): Seg[] => (work.orders > 0 && work.open ? [{ text: `${work.reported}/${work.orders}` }] : [])

/**
 * `W-3 Add discount codes to checkout   1/3`, and roomy under it `1 blocked · 11 of 80 messages · $5.50`. On one line
 * what is blocked and paused stands before the count, since both ask for the boss.
 */
function workLines(work: WorkRow, room: number, pad: number, roomy: boolean): Seg[][] {
  const head: Seg[] = [{ text: work.id.padEnd(pad), bold: true }]
  const text: Seg = { text: plain(work.title) }

  if (!work.open) return [flush(room, head, text, [{ segs: [{ text: 'closed', dim: true }], keep: 1 }])]
  if (!roomy) return [flush(room, head, text, [{ segs: blocked(work), keep: 2 }, { segs: paused(work), keep: 3 }, { segs: reported(work), keep: 1 }])]

  const set = Math.min(pad, SET_IN)
  const said: { segs: Seg[]; keep: number }[] = [
    { segs: blocked(work), keep: 3 },
    { segs: [{ text: `${work.messages} of ${work.budget} messages`, dim: true }], keep: 2 },
    { segs: [{ text: usd(work.costUsd), dim: true }], keep: 1 },
    { segs: paused(work), keep: 4 },
  ].filter(one => size(one.segs) > 0)

  // What matters least leaves as a whole; the last one that is left is cut.
  while (said.length > 1 && size(joined(said.map(one => one.segs))) > room - set) {
    const lowest = Math.min(...said.map(one => one.keep))

    said.splice(said.findIndex(one => one.keep === lowest), 1)
  }

  return [flush(room, head, text, [{ segs: reported(work), keep: 1 }]), flush(room, [{ text: ' '.repeat(set) }, ...joined(said.map(one => one.segs))], { text: '' }, [])]
}

function workDetail(ctx: Ctx, work: WorkRow, room: number): RenderElement {
  const { kit, act } = ctx
  const { Box } = kit.els
  const buttons: Press[] = work.open
    ? [
        { key: `budget:${work.id}`, labels: [`+${BUDGET_STEP} messages`, `+${BUDGET_STEP}`], press: () => act.budget(work.id, BUDGET_STEP) },
        { key: `close:${work.id}`, labels: ['Close'], press: () => act.close(work.id) },
      ]
    : []
  const orders: Seg[][] = [[{ text: String(work.orders) }], work.orders > 0 && work.open ? [{ text: `${work.reported} reported` }] : [], blocked(work)]
  const name = broken(work.title, room)

  return (
    <Box flexDirection="column" width={room}>
      {title(ctx, room, titleKey('work', work.id), work.id, () => act.pickWork(work.id), buttons)}
      {name.length > 0 && kit.gap()}
      {kit.lines(name, room)}
      {kit.gap()}
      {kit.lines([...facts('Orders', orders, room), ...facts('Messages', [[{ text: `${work.messages} of ${work.budget}` }], paused(work)], room), ...facts('Spent', [[{ text: usd(work.costUsd) }]], room)], room)}
    </Box>
  )
}

export function workSheet(ctx: Ctx): Sheet {
  const { kit, view, ui, act } = ctx
  const works = inOrder(view.works)
  const picked = works.find(work => work.id === ui.work)
  const pad = Math.max(0, ...works.map(work => work.id.length)) + 1

  return {
    least: () => Math.max(1, works.length),
    list: (room, lines, under) => {
      if (works.length === 0) return empty(kit, room, 'no work')

      const roomy = works.reduce((sum, work) => sum + (work.open ? 2 : 1), 0) <= lines

      return stack(
        kit,
        room,
        works.map(work => ({ row: kit.row(rowKey('work', work.id, work === picked), workLines(work, room, pad, roomy), room, work === picked, () => act.pickWork(work.id)), open: work === picked })),
        under,
      )
    },
    ...(picked === undefined ? {} : { detail: (room: number) => workDetail(ctx, picked, room) }),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Mail
// ---------------------------------------------------------------------------------------------------------------

/** `07:05 orders → manager  report`, and under it what it says. */
function mailEntry(mail: MailLine, room: number): Seg[][] {
  const head = cut([{ text: `${clock(mail.ts)} `, dim: true }, { text: `${plain(mail.from)} → ${plain(mail.to)}`, bold: true }, { text: `  ${mail.kind}`, dim: true }], room)

  return [head, ...broken(plain(mail.first), room - MAIL_IN, {}, MAIL_TEXT).map(segs => [{ text: ' '.repeat(MAIL_IN) }, ...segs])]
}

/** The mail as lines of at most `room` cells, of whole entries only where `lines` is not enough for all. The pane's window opens at the top, so the newest one stands first. */
export function mailLines(ctx: Ctx, room: number, lines = Infinity): Seg[][] {
  const out: Seg[][] = []

  for (const mail of [...ctx.view.mail].reverse()) {
    const entry = mailEntry(mail, room)

    if (out.length + entry.length > lines) break

    out.push(...entry)
  }

  return ctx.view.mail.length === 0 ? [[{ text: 'no mail', dim: true }]] : out
}

export function mailSheet(ctx: Ctx): Sheet {
  const { Box } = ctx.kit.els

  return {
    least: room => mailLines(ctx, room).length,
    list: room => (
      <Box flexDirection="column" width={room}>
        {ctx.kit.lines(mailLines(ctx, room), room)}
      </Box>
    ),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Instructions and hooks: what the boss tells the seats, and what runs beside their tools
// ---------------------------------------------------------------------------------------------------------------

/** Whom an instruction or a hook is for as its row shows it: cut where it would take more than its share of the row. */
function whomShown(row: { whom: string }, room: number): string {
  return cutText(plain(row.whom), Math.max(WHOM_LEAST, Math.floor(room * WHOM_SHARE)))
}

/** `guard before Bash`. */
function hookWhat(row: HookRow): string {
  return plain(`${row.kind} ${row.when} ${row.tool}`)
}

/** ` 3  orders, payments  Answer the boss in Turkish.`: a row for each, with its id, whom it is for and what it says. */
function ruleSheet<Row extends { id: number; whom: string }>(ctx: Ctx, kind: 'instruction' | 'hook', rows: readonly Row[], openId: number, none: string, says: (row: Row) => Seg[], pick: (id: number) => void, detail: (row: Row, room: number) => RenderElement): Sheet {
  const { kit } = ctx
  const picked = rows.find(row => row.id === openId)

  return {
    least: () => Math.max(1, rows.length),
    list: (room, _lines, under) => {
      if (rows.length === 0) return empty(kit, room, none)

      const id = Math.max(...rows.map(row => String(row.id).length))
      const whom = room < COLUMNS_FROM ? 0 : Math.max(...rows.map(row => widthOf(whomShown(row, room))))
      const line = (row: Row): Seg[] => {
        const shown = whomShown(row, room)

        return flush(room, [{ text: String(row.id).padStart(id), bold: true }, { text: `  ${padded(shown, whom)}  ` }, ...says(row)], { text: '' }, [])
      }

      return stack(
        kit,
        room,
        rows.map(row => ({ row: kit.row(rowKey(kind, row.id, row === picked), [line(row)], room, row === picked, () => pick(row.id)), open: row === picked })),
        under,
      )
    },
    ...(picked === undefined ? {} : { detail: (room: number) => detail(picked, room) }),
  }
}

function instructionDetail(ctx: Ctx, row: InstructionRow, room: number): RenderElement {
  const { kit, act } = ctx
  const { Box } = kit.els

  return (
    <Box flexDirection="column" width={room}>
      {title(ctx, room, titleKey('instruction', row.id), `Instruction ${row.id}`, () => act.pickInstruction(row.id), [{ key: `drop:${row.id}`, labels: ['Drop'], press: () => act.drop(row.id) }])}
      {kit.gap()}
      {kit.lines(tells('For', row.whom, room), room)}
      {kit.gap()}
      {kit.lines(broken(row.text, room), room)}
    </Box>
  )
}

export function instructionsSheet(ctx: Ctx): Sheet {
  return ruleSheet(ctx, 'instruction', ctx.view.instructions, ctx.ui.instruction, 'no instructions', row => [{ text: plain(row.text) }], ctx.act.pickInstruction, (row, room) => instructionDetail(ctx, row, room))
}

function hookDetail(ctx: Ctx, row: HookRow, room: number): RenderElement {
  const { kit, act } = ctx
  const { Box } = kit.els

  return (
    <Box flexDirection="column" width={room}>
      {title(ctx, room, titleKey('hook', row.id), `Hook ${row.id}`, () => act.pickHook(row.id), [{ key: `unhook:${row.id}`, labels: ['Drop'], press: () => act.dropHook(row.id) }])}
      {kit.gap()}
      {kit.lines([...tells('For', row.whom, room), ...tells('Runs', `${hookWhat(row)} · ${row.timeoutSec}s`, room), ...tells('Match', row.match, room)], room)}
      {kit.gap()}
      {kit.lines(broken(row.run, room), room)}
    </Box>
  )
}

export function hooksSheet(ctx: Ctx): Sheet {
  return ruleSheet(ctx, 'hook', ctx.view.hooks, ctx.ui.hook, 'no hooks', row => [{ text: hookWhat(row), dim: true }, { text: `  ${plain(row.run)}` }], ctx.act.pickHook, (row, room) => hookDetail(ctx, row, room))
}
