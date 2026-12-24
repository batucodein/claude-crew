// A changed Crew goes live in an open crew: when the office may switch, how long it keeps new runs back for it, and every
// line the boss and the manager's model read about a change. Pure. The steps themselves are src/host/change.ts; what
// a change says of itself is `noteText` (src/core/change.ts).
//
// The words: a change **waits** when the store's `live` names another version than the one that is on in this office. The
// office **switches** when nothing is in the way, and the engine then loads the new code into the open session.

import { noteText, wishLine } from './change'
import type { Change } from './change'
import { WISH_TITLE, wishName } from './config'
import { clip, dayMonth } from './text'
import type { CrewFile, TurnNote, TypedPrompt } from './types'

// ---------------------------------------------------------------------------------------------------------------
// When to switch
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a switch would run into now: the load of the new code ends every process the old code started.
 * - `runs`: the members at work, or whose run is being prepared. `released`: that run's own work is what the change that
 *   waits was made for (the member that changes Crew has released and has yet to end).
 * - `turn`: a turn of the manager runs, or mail is on its way into one.
 * - `busy`: the books are not at rest, a process or a fetch is under way, a command or a question of Crew's is open.
 * - `brief`: something that is over in a moment is out: a reading of the branches, the change being got ready.
 */
export type Way = { runs: { seat: string; released?: boolean }[]; turn: boolean; busy: boolean; brief: boolean }

/**
 * `switch`: nothing is in the way. `soon`: only something that is over in a moment is, so this look starts nothing and hands
 * nothing over, and looks again. `wait`: the crew works. Urgent (`/crew back`, `/crew now`): runs are not waited for;
 * they end with the switch and their mail is sent again. One that has released is waited for all the same: its order
 * would be worked on twice.
 */
export function due(way: Way, urgent = false): 'switch' | 'soon' | 'wait' {
  if (way.turn || way.busy || way.runs.some(run => !urgent || run.released === true)) return 'wait'

  return way.brief ? 'soon' : 'switch'
}

/** How long new runs are kept back for a change that is ready, in one go. */
export const HOLD_MS = 10 * 60_000

/** New runs are kept back since `since`; with `past`, they start again until everything named there is over. */
export type Hold = { since: number; past?: string[] }

/** What is in the way, by name. No member's name holds a bracket. */
function names(way: Way): string[] {
  return [...way.runs.map(run => run.seat), ...(way.turn ? ['(turn)'] : []), ...(way.busy ? ['(busy)'] : [])]
}

/**
 * Whether new runs are kept back at this look for a change that is ready. From the moment it is, for ten minutes. When
 * something is still in the way then (a long run, a turn, a question nobody answers), runs start again; once all that was
 * in the way at that moment is over they are kept back again, for another ten. So a change never stops the team for an
 * hour, and a crew that is always busy takes the change too.
 */
export function holding(hold: Hold | undefined, way: Way, now: number): { hold: Hold; keep: boolean } {
  const still = names(way)

  if (hold === undefined || hold.past?.some(name => still.includes(name)) === false) return { hold: { since: now }, keep: true }
  if (hold.past !== undefined) return { hold, keep: false }
  // A clock that was set back does not make the ten minutes longer.
  if ((now - hold.since < HOLD_MS && now >= hold.since) || still.length === 0) return { hold, keep: true }

  return { hold: { since: hold.since, past: still }, keep: false }
}

// ---------------------------------------------------------------------------------------------------------------
// What a switch brings and takes away
// ---------------------------------------------------------------------------------------------------------------

/** What the way from the version that is on to the one that waits brings and takes away, newest first (`line` of src/io/code.ts). */
export type Step = { added: Change[]; removed: Change[] }

/** Whether a work item is a wish about Crew itself, by its title. */
export function isWish(title: string | undefined): boolean {
  return title?.startsWith(WISH_TITLE) === true
}

/** What a change that was made for a work item of this crew carries as its wish (`Change.wish`). */
export function wishOf(crew: Pick<CrewFile, 'product' | 'createdAt'>, work: string): string {
  return wishLine(wishName(crew, work))
}

/** The lines the new code shows once it runs, oldest first. `told`: commits he has read a line about already (`/crew back` answered with it). */
export function switchedLines(step: Step, told: ReadonlySet<string> = new Set()): string[] {
  return [
    ...[...step.removed].filter(one => !told.has(one.commit)).map(backLine),
    ...[...step.added].reverse().map(one => `${CHANGED}${noteText(one)}`),
  ]
}

const CHANGED = 'Crew changed · '

export function backLine(change: Change): string {
  return `Crew back · removed: ${noteText(change)}`
}

/** What a version that is being tried is called when it does not start, with no store asked: its own note, or those in the lines it was to show. */
export function notesOf(trying: { say: string[]; note?: string }): string {
  return trying.note ?? trying.say.flatMap(line => (line.startsWith(CHANGED) ? [line.slice(CHANGED.length)] : [])).join(' · ')
}

/** What waits, in few words: the newest note, and how many more there are. */
export function stepText(step: Step): string {
  const [first] = step.added.length > 0 ? step.added : step.removed
  const count = Math.max(step.added.length, 1) - 1

  if (first === undefined) return 'the version before'

  return `${step.added.length > 0 ? '' : 'back · removed: '}${noteText(first)}${count > 0 ? ` · ${count} more` : ''}`
}

/** Why a change is not on: the launcher he has to open the crew with, or whom it waits for (possibly nobody by name). */
export type Until = { launcher: string } | { names: string[] }

function untilText(until: Until): string {
  if ('launcher' in until) return ` · reopen with ${until.launcher}`

  return until.names.length === 0 ? '' : ` · waits for ${until.names.join(', ')}`
}

/** The pane's last line and that of `/crew status` while a change waits; `until`: its end. */
export function waitLine(step: Step, until: Until): { text: string; until: string } {
  return { text: `change · ${stepText(step)}${untilText(until)}`, until: untilText(until) }
}

/** The least of the note that a narrow pane keeps, `change · ` included; below it the line is cut at its end like any other. */
const HEAD_LEAST = 14

/** That line in so many cells: the note gives way first, since what he looks for is whom it waits for. */
export function fitted(line: { text: string; until: string }, room: number): string {
  const left = room - line.until.length

  return left < HEAD_LEAST ? clip(line.text, room) : clip(line.text.slice(0, line.text.length - line.until.length), left) + line.until
}

export function readyLine(launcher: string): string {
  return `Crew change ready · reopen with ${launcher}`
}

export function failedLine(failed: { note: string; reason: string }): string {
  return ['Crew change did not start', failed.note, failed.reason].filter(part => part !== '').join(' · ')
}

/** Crew's own way out when its commands or its start fail: `script` is the name of the rescue script beside the launcher. */
export function wayOut(script: string): string {
  return `${script} takes the last change out`
}

/** What `/crew` answers in a session whose start failed. */
export function brokenLine(reason: string, way: string): string {
  return ['the crew did not start', reason, way].filter(part => part !== '').join(' · ')
}

// ---------------------------------------------------------------------------------------------------------------
// What the manager's model reads about a wish
// ---------------------------------------------------------------------------------------------------------------

/** What became of a wish: every change that was released for it since its newest order, newest first, and where the newest stands in this crew. */
export type Outcome = { changes: Change[]; at: 'on' | 'back' | { failed: string } | Until }

/**
 * What the office says in front of a report about a wish: from the store and the live folder, never from the report. The
 * first line is the office's own; under it, one line each and set in, stand the notes. A note is a model's text, and at
 * column zero it would pass for the office's word. All of them, not the newest alone: tests that the first of two
 * releases took out would stay unsaid.
 */
export function outcomeText(work: string, outcome: Outcome): string {
  const { changes, at } = outcome

  if (changes.length === 0) return `Nothing was released for ${work}.`

  const notes = changes.map(change => `\n  ${noteText(change)}`).join('')

  if (at === 'on') return `Released, on now:${notes}`
  if (at === 'back') return `Released and taken back:${notes}`
  if ('failed' in at) return `Released, did not start here: ${at.failed}${notes}`
  if ('launcher' in at) return `Released, not on yet, the boss reopens with ${at.launcher}:${notes}`

  return `Released, not on yet${at.names.length === 0 ? '' : `, waits for ${at.names.join(', ')}`}:${notes}`
}

/** The same when the store does not answer. Not knowing is said too: the report alone would pass for the truth. */
export function unknownLine(work: string): string {
  return `Whether ${work} is on cannot be read right now.`
}

/** The line at the head of the next order about Crew itself when the version released last did not start in this crew. */
export function toldLine(reason: string): string {
  return `The version released last did not start here: ${reason}. Repair that first.`
}

// ---------------------------------------------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------------------------------------------

/**
 * `/crew changes`: his changes newest first, numbered, with the time in his zone; behind one that is not on, why. Then
 * the delivered version they stand on, then `notes` (an update that waits, one that was not taken in).
 */
export function changesText(input: { changes: Change[]; off: ReadonlySet<string>; why: string; delivered: Change | undefined; notes: string[]; zone: (at: number) => number }): string {
  const { changes, off, why, delivered, notes, zone } = input
  const pad = String(changes.length).length
  const row = (head: string, change: Change, tail = ''): string => `${head.padStart(pad)}  ${dayMonth(change.at, zone(change.at))}  ${noteText(change)}${tail}`

  return [
    ...(changes.length === 0 ? ['no changes'] : changes.map((change, at) => row(String(at + 1), change, off.has(change.commit) ? why : ''))),
    ...(delivered === undefined ? [] : [row('', delivered, off.has(delivered.commit) ? why : '')]),
    ...notes,
  ].join('\n')
}

/** Behind a change in that list that is not on. */
export function whyOff(at: { failed: string } | Until): string {
  return 'failed' in at ? ` · did not start: ${at.failed}` : untilText(at)
}

/** What the question before `/crew back` or `/crew now` says under it: what goes, what comes, and whose run ends. */
export function commandFacts(step: Step, stops: string[]): string[] {
  return [
    ...step.removed.map(one => `removes: ${noteText(one)}`),
    ...(step.added.length === 0 ? [] : [`puts on: ${stepText(step)}`]),
    ...(stops.length === 0 ? [] : [`stops: ${stops.join(', ')}`]),
  ]
}

/** An update of Crew that is not in his changes: why, and what he says to get it. Without a `why` it is being joined with them, here or in another crew. */
export function updateLine(version: string, why?: 'conflicts' | 'tests' | 'back'): string {
  const reason = { conflicts: 'conflicts', tests: 'its tests fail with your changes', back: 'taken back' }

  return `Crew ${version} waits${why === undefined ? '' : ` · ${reason[why]} · say: take in the update`}`
}

/** The store of Crew's code is there and does not say what is on it: never "no changes". `script`: the way out that needs no store, where a change is on that it could take out. */
export function unreadLine(reason: string, script?: string): string {
  return `Crew's changes cannot be read now · ${reason}${script === undefined ? '' : ` · ${wayOut(script)}`}`
}

/** `/crew back` would lead to a version that does not start in this crew, and there is none below it to go to. */
export function deadEndLine(to: Change): string {
  return `not taken back · ${to.update === undefined ? noteText(to) : `Crew ${to.update}`} does not start here`
}

export function notTakenLine(reason: string): string {
  return `Crew update not taken in · ${reason}`
}

/** How long another crew on this computer is given to join a waiting update before this one tries it. */
export const JOINING_MS = 15 * 60_000

/** How long another crew may still be at it, by the small file it wrote (`joining.json` below `<home>/.crew`); 0: nobody is. */
export function joiningFor(text: unknown, version: string, now: number): number {
  if (typeof text !== 'object' || text === null) return 0

  const { version: of, at } = text as { version?: unknown; at?: unknown }

  return of === version && typeof at === 'number' && now >= at ? Math.max(0, at + JOINING_MS - now) : 0
}

// ---------------------------------------------------------------------------------------------------------------
// The turn he typed, across a load of the code
// ---------------------------------------------------------------------------------------------------------------

/** How many of his prompts a turn's note keeps, and how much of each. */
export const TYPED_KEPT = 3
export const TYPED_CHARS = 1000

const promptOf = (text: string): string => [...text.trim()].slice(0, TYPED_CHARS).join('')

/** One more prompt of his; one he takes back and sends again unchanged is one prompt, but not one that went with a wish: he asks for it again. */
export function withTyped(note: TurnNote, text: string, at: number): TurnNote {
  const cut = promptOf(text)

  if (cut === '') return note

  const last = note.typed.at(-1)
  const kept = last?.text === cut && last.wish === undefined ? note.typed.slice(0, -1) : note.typed

  return { ...note, typed: [...kept, { text: cut }].slice(-TYPED_KEPT), at }
}

/** A prompt of his that was stopped on its way in is off the record again. `before`: what was on it then; what became of those since stays. */
export function withoutTyped(note: TurnNote, before: readonly TypedPrompt[], text: string): TurnNote {
  const cut = promptOf(text)
  const since = note.typed.filter(one => one.text !== cut && before.every(was => was.text !== one.text))

  return { ...note, typed: [...before.map(was => note.typed.find(one => one.text === was.text) ?? was), ...since].slice(-TYPED_KEPT) }
}

/**
 * The order for `wish` took these prompts along, and the next one for another wish says so of them: as new words they
 * would be asked for a second time. Only what an order held is marked, never what he typed since: that may be his next
 * wish already ("great, that is done. Now …"). None is dropped: one prompt can hold two wishes, and he may type another
 * before the second of them is handed over.
 */
export function withOrdered(note: TurnNote, texts: readonly string[], wish: string): TurnNote {
  return { ...note, typed: note.typed.map(one => (one.wish === undefined && texts.includes(one.text) ? { ...one, wish } : one)) }
}

/** What he typed last, oldest first, for an order: `before` went with another wish (`withOrdered`). */
export type Typed = { before: string[]; now: string[] }

/** `wish`: the one the order goes on with; what he typed for it before is his word for it still. */
export function typedOf(typed: readonly TypedPrompt[], wish?: string): Typed {
  const others = typed.filter(one => one.wish !== undefined && one.wish !== wish)

  return { before: others.map(one => one.text), now: typed.filter(one => !others.includes(one)).map(one => one.text) }
}

/** How much of a piece of mail is kept: enough to know it again in the text of the turn it starts. */
export const MAIL_CHARS = 200

/** A turn begins (who started it, and whether it holds a prompt of his) or ends (undefined). */
export function withTurn(note: TurnNote, turn: { by: 'boss' | 'office'; his: boolean } | undefined): TurnNote {
  const { his: _his, turn: _turn, ...rest } = note

  return turn === undefined ? rest : { ...rest, turn: turn.by, ...(turn.his ? { his: true as const } : {}) }
}

/** The mail that was handed over and whose turn has not begun, as it is now. */
export function withMail(note: TurnNote, mail: readonly string[]): TurnNote {
  const { mail: _was, ...rest } = note

  return mail.length === 0 ? rest : { ...rest, mail: mail.map(text => text.slice(0, MAIL_CHARS)) }
}
