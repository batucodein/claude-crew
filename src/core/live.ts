// The live folder of an office (`<office>/.crew/live`), as text: the plugin folder its sessions load. It holds several
// complete versions of Crew side by side, and one line in its hooks/hooks.json says which of them is on. Pure. The
// files themselves are written and read in src/io/live.ts.

import { key } from './paths'
import { parseJson } from './text'
import type { Platform } from './types'

/** How many versions the way back reaches: back1.json is the version under the one that is on, back3.json the oldest. */
export const BACKS = 3

/** The commit a version's folder is named after, as it is written: 12 hex digits. */
const ID = /^[0-9a-f]{12}$/
const MODULE = /^\.\.\/v\/([0-9a-f]{12})\/hooks\/register\.tsx$/

/** A version's id: the first 12 digits of its commit. It answers for any text; `isCommit` (src/core/change.ts) says whether it was one. */
export function shortId(commit: string): string {
  return commit.slice(0, 12).toLowerCase()
}

/** Whether a text is a version's id, which is also the name of its folder. */
export function isId(id: string): boolean {
  return ID.test(id)
}

/**
 * Whether a session that was loaded from `folder` runs from an office's live folder, any office's. Such a folder is
 * never named as the place Crew comes from: it is made from there.
 */
export function isLiveFolder(folder: string): boolean {
  return /(?:^|\/)\.crew\/live(?:\/|$)/.test(key(folder))
}

/** The live folder's plugin.json. Never changed once it is written: the engine loads the code again when it is. */
export const LIVE_PLUGIN = `${JSON.stringify({ name: 'crew', version: '0.0.0', description: 'Crew as this office runs it' }, null, 2)}\n`

/** The text of hooks/hooks.json that switches the version `id` on. The files of the way back hold the same text. */
export function slotText(id: string): string {
  return `${JSON.stringify({ modules: [`../v/${id}/hooks/register.tsx`] })}\n`
}

/**
 * The version a text of hooks/hooks.json (or of a back file) switches on; undefined for every text that is not exactly
 * that: no JSON, another key, a second module, another path. Line ends and blanks do not count, since the rescue script
 * and an editor may write them differently.
 */
export function slotOf(text: string | undefined): string | undefined {
  const raw = parseJson<unknown>(text)

  if (typeof raw !== 'object' || raw === null || Object.keys(raw).length !== 1) return undefined

  const { modules } = raw as Record<string, unknown>
  const one: unknown = Array.isArray(modules) && modules.length === 1 ? modules[0] : undefined

  return typeof one === 'string' ? MODULE.exec(one)?.[1] : undefined
}

/**
 * What state.json holds. `trying`: a version that was switched on and has not proved itself; `from` is the one that was
 * on before it (absent when the delivered Crew ran), `say` the lines for the screen once it has, `note` what it is called
 * when it does not start, `halted` why the office stood still before the switch, if it did: the same reason afterwards is
 * no fault of the version. `say`: lines the version that ran wrote for the next one to show. `failed`: a version that did
 * not start in this office, with what he is told about it; `told` once he was.
 */
export type LiveState = {
  trying?: { to: string; from?: string; at: number; say: string[]; note?: string; halted?: string }
  say?: string[]
  failed?: { id: string; note: string; reason: string; at: number; told?: boolean }
}

function time(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function lines(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
}

function fields(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined
}

/** state.json as it was read, field by field. A part that names no version is left out; a text that is none of ours is {}. */
export function readState(read: string | undefined): LiveState {
  const raw = fields(parseJson<unknown>(read))
  const trying = fields(raw?.trying)
  const failed = fields(raw?.failed)
  const say = lines(raw?.say)
  const to = text(trying?.to)
  const from = text(trying?.from)
  const halted = text(trying?.halted)
  const note = text(trying?.note)
  const id = text(failed?.id)

  return {
    ...(isId(to) ? { trying: { to, ...(isId(from) ? { from } : {}), at: time(trying?.at), say: lines(trying?.say), ...(note === '' ? {} : { note }), ...(halted === '' ? {} : { halted }) } } : {}),
    ...(say.length === 0 ? {} : { say }),
    ...(isId(id) ? { failed: { id, note: text(failed?.note), reason: text(failed?.reason), at: time(failed?.at), ...(failed?.told === true ? { told: true } : {}) } } : {}),
  }
}

/** The text of state.json. */
export function stateText(state: LiveState): string {
  return `${JSON.stringify(state)}\n`
}

/**
 * What this office knows of the versions it met (tried.json), oldest first: those of which a look got to its end here, and
 * those that did not start here. It outlives state.json, which is about the newest switch alone: a version that did not
 * start stays below the one that repaired it, and the way back must not lead there. A version in neither list was
 * never at work in this office.
 */
export type Tried = { ran: string[]; failed: string[] }

/** The most of each that are kept. One that is forgotten counts as never at work: it is put on trial again. */
export const TRIED_KEPT = 200

export function readTried(read: string | undefined): Tried {
  const raw = fields(parseJson<unknown>(read))

  return { ran: lines(raw?.ran).filter(isId), failed: lines(raw?.failed).filter(isId) }
}

/** With what a version showed now: that counts, whatever it did before. The same object when nothing is new. */
export function withTried(was: Tried, id: string, how: keyof Tried): Tried {
  const other = how === 'ran' ? 'failed' : 'ran'

  if (was[how].includes(id) && !was[other].includes(id)) return was

  return { ...was, [how]: [...was[how].filter(one => one !== id), id].slice(-TRIED_KEPT), [other]: was[other].filter(one => one !== id) }
}

/** The text of tried.json. */
export function triedText(tried: Tried): string {
  return `${JSON.stringify(tried)}\n`
}

// ---------------------------------------------------------------------------------------------------------------
// The rescue script: the way back for a Crew that does not start
// ---------------------------------------------------------------------------------------------------------------

/** `crew-back.cmd` on Windows, `crew-back.command` on macOS, `crew-back.sh` elsewhere; it lies in the office folder beside the launcher. */
export function rescueFile(platform: Platform): string {
  return `crew-back${platform === 'windows' ? '.cmd' : platform === 'mac' ? '.command' : '.sh'}`
}

/**
 * The text of the rescue script: every run takes one more change out, without any Crew at work. The version of
 * back1.json is switched on and the other back files move up; when there is none left, hooks/hooks.json goes, and the
 * launcher starts the delivered Crew. The mark `rescued` tells the office that starts next. The text is the same for
 * every office: the script finds the folder from its own place, so nothing of a path is written into it, and it holds
 * ASCII alone, so no code page matters.
 *
 * It may be stopped anywhere and run again. The mark is written first: the other way round, a script stopped in between
 * would leave the older version on with nobody to know, and the office would switch the change on again. A back file is
 * moved over the one before it, never removed first, so back1.json is missing only when no version is left; and none is
 * moved while the one before it is still there, since a move that was refused would then cost a version. What a
 * stopped run can leave is a back3.json without a back2.json (`point` never does): then the version was switched
 * already, and this run only finishes that one.
 *
 * `type` and `cat`, never `copy` and `cp -p`: those keep the old modification time, and a session that is open then
 * does not notice the new text.
 *
 * Windows: `%~dp0` is this file's folder with its closing `\`. It is expanded once and stands in quotes, so a blank, a
 * `%`, a `&` or a letter outside ASCII in it is a letter like any other; `setlocal` gives a prompt he typed it at its
 * folder back; `del` reports no failure, so the file is looked for afterwards. The last line of each way is read whole
 * before it waits: the file may be written again meanwhile.
 * not run: the .cmd text was never run on Windows, neither by a double click nor at a prompt. A folder whose name holds
 * a whole variable (`%TEMP%`) is not expected to work there: the shell that starts a .cmd by its path expands it.
 */
export function rescueText(platform: Platform): string {
  // Each says what he does next. An open session loads the version that is on when a command of Crew's is typed in it;
  // with the last step there is none to load, and the delivered Crew starts with the launcher.
  const back = 'Crew back - open crew: type /crew - closed crew: open it'
  const delivered = 'Crew as delivered - close this crew and open it again'
  const none = 'nothing to take back'
  const stuck = 'Crew could not be switched'

  if (platform !== 'windows') {
    // A window that Terminal opened for a double click may close with the script, before the line was read.
    const wait = platform === 'mac' ? `printf 'Press Enter to close '; read -r key; ` : ''

    // With a CDPATH of his own, `cd` would look for `shop/.crew/live` in other places than here.
    return [
      '#!/bin/sh',
      'code=0',
      `if ! CDPATH= cd "$(dirname "$0")/.crew/live" 2>/dev/null; then echo '${none}'; code=1`,
      `elif ! echo rescued > rescued; then echo '${stuck}'; code=1`,
      `elif [ -f back3.json ] && [ ! -f back2.json ]; then mv -f back3.json back2.json; echo '${back}'`,
      'elif [ -f back1.json ]; then',
      '  if cat back1.json > hooks/hooks.json; then',
      '    if [ -f back2.json ]; then mv -f back2.json back1.json; else rm -f back1.json; fi',
      '    if [ -f back3.json ] && [ ! -f back2.json ]; then mv -f back3.json back2.json; fi',
      `    echo '${back}'`,
      `  else echo '${stuck}'; code=1; fi`,
      `elif rm -f hooks/hooks.json; then echo '${delivered}'`,
      `else echo '${stuck}'; code=1; fi`,
      `${wait}exit "$code"`,
    ]
      .map(line => `${line}\n`)
      .join('')
  }

  const end = (line: string, code: number): string => `echo ${line}& pause & exit /b ${code}`

  return [
    '@echo off',
    'setlocal',
    `cd /d "%~dp0.crew\\live" 2>nul || (${end(none, 1)})`,
    `(echo rescued>rescued) || (${end(stuck, 1)})`,
    `if not exist back2.json if exist back3.json (move /y back3.json back2.json>nul & ${end(back, 0)})`,
    'if exist back1.json (',
    `(type back1.json>hooks\\hooks.json) || (${end(stuck, 1)})`,
    'if exist back2.json (move /y back2.json back1.json>nul) else (del /f /q back1.json)',
    'if not exist back2.json if exist back3.json move /y back3.json back2.json>nul',
    end(back, 0),
    ')',
    'if exist hooks\\hooks.json del /f /q hooks\\hooks.json',
    `if exist hooks\\hooks.json (${end(stuck, 1)})`,
    end(delivered, 0),
  ]
    .map(line => `${line}\r\n`)
    .join('')
}
