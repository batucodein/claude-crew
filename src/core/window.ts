// A member's own window (direct talk): the shapes the office and a member's own session share, and the texts the
// office writes for it. Pure. The session keeps a beat and writes one line per turn of the boss; the office reads
// both. The script that opens the window and the way a terminal is started for it are worked out here as text.

import { isLiveFolder } from './live'
import { key } from './paths'
import { clip, completeLines, parseJson } from './text'
import type { HostFile, Platform, WindowBeat, WindowLine } from './types'

// ---------------------------------------------------------------------------------------------------------------
// The beat
// ---------------------------------------------------------------------------------------------------------------

/** A window counts as open while its beat is younger than this: three of its own ticks. One that died is forgotten by itself. */
export const WINDOW_FRESH_MS = 90_000
/** How often a member's own session writes its beat. */
export const WINDOW_BEAT_MS = 30_000

/** The registry's key of a seat's beat. Spelled with `key(office)`, so two spellings of one folder share it. */
export function beatKey(office: string, seat: string): string {
  return `window:${key(office)}:${seat}`
}

/** A beat as it was stored, or undefined when the value is not one. */
export function beatOf(raw: unknown): WindowBeat | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined

  const { sessionId, at, open, later, from } = raw as Record<string, unknown>

  if (typeof sessionId !== 'string' || typeof at !== 'number' || !Number.isFinite(at) || typeof open !== 'boolean') return undefined

  const words = Array.isArray(later) ? later.filter((one): one is string => typeof one === 'string' && one !== '') : []

  return { sessionId, at, open, ...(words.length === 0 ? {} : { later: words }), ...(typeof from === 'string' && from !== '' ? { from } : {}) }
}

/** Open means `open` and younger than 90 s. A beat from the future is as stale as an old one: a clock set back keeps no dead window open. */
export function isOpen(beat: WindowBeat | undefined, now: number): boolean {
  return beat !== undefined && beat.open && Math.abs(now - beat.at) < WINDOW_FRESH_MS
}

// ---------------------------------------------------------------------------------------------------------------
// The lines of `<office>/.crew/window/<seat>.jsonl`
// ---------------------------------------------------------------------------------------------------------------

/** How much of the member's answer a line carries. */
export const WINDOW_TEXT_CHARS = 600

/** The start of a member's answer as a line carries it; half of a two-unit character left at the cut is dropped. */
export function answerHead(text: string): string {
  return clip(text.trim(), WINDOW_TEXT_CHARS).replace(/[\ud800-\udbff](?= …$)/, '')
}

function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function memoryOf(r: Record<string, unknown>): Pick<WindowLine, 'notesAt' | 'asked'> {
  const asked = Array.isArray(r.asked) ? r.asked.filter((one): one is string => typeof one === 'string') : []

  return { ...(amount(r.notesAt) === 0 ? {} : { notesAt: amount(r.notesAt) }), ...(asked.length === 0 ? {} : { asked }) }
}

/** A line with exactly the fields of the type, or undefined when it has no `n`, time or session. A wrongly typed figure reads as 0. */
export function windowLineOf(raw: unknown): WindowLine | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined

  const r = raw as Record<string, unknown>

  if (typeof r.n !== 'number' || !Number.isSafeInteger(r.n) || r.n <= 0 || typeof r.ts !== 'number' || !Number.isFinite(r.ts) || typeof r.sessionId !== 'string') return undefined

  return {
    n: r.n,
    ts: r.ts,
    sessionId: r.sessionId,
    usd: amount(r.usd),
    total: amount(r.total),
    in: amount(r.in),
    out: amount(r.out),
    model: typeof r.model === 'string' ? r.model : '',
    context: amount(r.context),
    window: amount(r.window),
    changed: r.changed === true,
    text: typeof r.text === 'string' ? answerHead(r.text) : '',
    branch: typeof r.branch === 'string' ? r.branch : '',
    commit: typeof r.commit === 'string' ? r.commit : '',
    files: typeof r.files === 'number' && Number.isSafeInteger(r.files) && r.files >= 0 ? r.files : null,
    // Absent is not '': '' says that the conversation was told its instructions are gone (G7).
    ...(typeof r.harness === 'string' ? { harness: r.harness } : {}),
    ...(r.arrival === true ? { arrival: true as const } : {}),
    ...(typeof r.notes === 'string' && r.notes !== '' ? { notes: r.notes, ...memoryOf(r) } : {}),
  }
}

/** The lines of a window file: complete lines only (one still being written is left for the next read), in order of `n`. */
export function windowLines(text: string | undefined): WindowLine[] {
  const lines: WindowLine[] = []

  for (const one of completeLines(text ?? '')) {
    const line = windowLineOf(parseJson<unknown>(one))

    if (line !== undefined) lines.push(line)
  }

  return lines.sort((a, b) => a.n - b.n)
}

/**
 * A window file with one more line, as its writer writes it whole: the lines the office has booked (`n <= cursor`)
 * are dropped, so the file stays small. `n` only grows: the larger of the last `n` plus one and the clock. The clock
 * alone could repeat a number (two turns in one millisecond, a clock set back); the last `n` alone would start over
 * in a file that was emptied, below a cursor the books already hold.
 */
export function withWindowLine(text: string | undefined, cursor: number, turn: Omit<WindowLine, 'n'>, clock: number): { text: string; line: WindowLine } {
  const have = windowLines(text)
  const last = have[have.length - 1]?.n ?? 0
  const line: WindowLine = { ...turn, n: Math.max(last + 1, Math.floor(clock), cursor + 1), text: answerHead(turn.text) }
  const kept = [...have.filter(one => one.n > cursor), line]

  return { text: kept.map(one => `${JSON.stringify(one)}\n`).join(''), line }
}

/** What the lines above the office's cursor cost together: what a window has spent that the books do not hold yet. */
export function unbookedUsd(lines: WindowLine[], cursor: number): number {
  return lines.reduce((sum, line) => (line.n > cursor ? sum + line.usd : sum), 0)
}

/**
 * What a conversation has read of the boss's instructions by the lines above the office's cursor (G7): the `harness`
 * of the newest such line of that conversation that names one ('' = it was told that he took them back). Undefined
 * when none does: then the books say what it holds.
 */
export function toldInWindow(lines: WindowLine[], cursor: number, sessionId: string): string | undefined {
  return lines.reduce<string | undefined>((told, line) => (line.n > cursor && line.sessionId === sessionId && line.harness !== undefined ? line.harness : told), undefined)
}

/**
 * Whether a line above the office's cursor says that a conversation was given what a new one is given (G9, G10): the
 * window told it, and the office has not booked that yet.
 */
export function arrivedInWindow(lines: WindowLine[], cursor: number, sessionId: string): boolean {
  return lines.some(line => line.n > cursor && line.sessionId === sessionId && line.arrival === true)
}

/**
 * How many entries `git status --porcelain -z` lists, what git does not track too (a file the turn made is a change).
 * The second name of a rename or a copy is no entry of its own.
 */
export function statusCount(stdout: string): number {
  const entries = stdout.split('\0')
  let count = 0

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? ''

    if (entry.length < 4) continue

    count += 1

    if (/[RC]/.test(entry.slice(0, 2))) i += 1
  }

  return count
}

// ---------------------------------------------------------------------------------------------------------------
// Whom the office is using
// ---------------------------------------------------------------------------------------------------------------

/**
 * The seats the office is using, as its books name them: a run (`inflight`, a batch per seat) and a compaction
 * (`compacting`). A member's own window reads this where a process list was asked before: one writer per session.
 * No books (they could not be read) name nobody.
 */
export function officeUse(host: HostFile | undefined): { running: string[]; compacting: string[] } {
  return host === undefined ? { running: [], compacting: [] } : { running: Object.keys(host.inflight), compacting: [...host.compacting] }
}

// ---------------------------------------------------------------------------------------------------------------
// The note to the manager
// ---------------------------------------------------------------------------------------------------------------

const NOTE = /^(\S+) worked with the boss directly \((\d+) turns?\)/

/**
 * What the manager reads about work the boss did with a member himself: `orders worked with the boss directly (3
 * turns): <text> · branch crew/orders/direct, commit 1a2b3c4`. The ending says where the work is: on a branch with
 * its commit, in files that are not committed, or (no git) only that files changed.
 */
export function noteText(seat: string, turns: number, line: Pick<WindowLine, 'text' | 'branch' | 'commit' | 'files'>): string {
  const text = line.text.trim()
  const where =
    line.files === null || line.branch === ''
      ? 'files changed'
      : line.files > 0
        ? `${line.files} ${line.files === 1 ? 'file' : 'files'} changed, not committed`
        : `branch ${line.branch}${line.commit === '' ? '' : `, commit ${line.commit}`}`

  return `${seat} worked with the boss directly (${turns} ${turns === 1 ? 'turn' : 'turns'})${text === '' ? '' : `: ${text}`} · ${where}`
}

/** Whose note a text is and how many turns it stands for: a newer note takes the place of one that still waits, and counts its turns too. */
export function noteOf(text: string): { seat: string; turns: number } | undefined {
  const found = NOTE.exec(text)

  return found === null ? undefined : { seat: found[1] ?? '', turns: Number(found[2]) }
}

// ---------------------------------------------------------------------------------------------------------------
// The script that opens a window, and the terminal it is started in
// ---------------------------------------------------------------------------------------------------------------

/** Told from what `uname -sr` prints. Linux under Windows names Microsoft in its release: no terminal can be started from there. */
export function platformOfUname(printed: string): Platform | undefined {
  const text = printed.trim()

  if (text === '') return undefined
  if (/^Darwin\b/.test(text)) return 'mac'

  return /microsoft/i.test(text) ? 'wsl' : 'linux'
}

/** `orders.cmd` on Windows, `orders.command` on macOS (a double click opens it in Terminal), `orders.sh` elsewhere. */
export function scriptFile(name: string, platform: Platform): string {
  return `${name}${platform === 'windows' ? '.cmd' : platform === 'mac' ? '.command' : '.sh'}`
}

/** What the script is written from: the folder the member's runs start in, the window's command without its conversation, the variables it sets, the conversation. */
export type ScriptParts = { root: string; argv: string[]; env: Record<string, string>; sessionId: string }

// A flag is written bare; everything else is a value and is quoted.
const FLAG = /^--?[A-Za-z][A-Za-z-]*$/

/**
 * The text of a member's window script. It changes into the member's folder (transcripts are kept per start folder)
 * and stops when that fails, sets the no-push variables, then tries `--resume <id>` and, when that ends in an error,
 * `--session-id <id>`: it does not depend on what the office knows about the conversation.
 *
 * Windows (`.cmd`): CRLF and no BOM; `chcp 65001` because cmd reads a batch file in the console's code page; every
 * value in double quotes with `%` doubled; `call` before `claude` (npm's `claude.cmd` would otherwise never come
 * back). `call` reads its line a second time, so on those lines a `%` is written four times to arrive as one. A value
 * that ends in `\` gets it doubled where a program reads the quote (`\"` would be a quote to it). No value may hold a
 * `"` or a line break: cmd has no way to write one inside quotes. Elsewhere (`sh`): single quotes, `'` as `'\''`.
 *
 * The file is written again while its window may run (a changed setting, the layout becoming known). cmd and sh both
 * read a script piece by piece and go on, after `claude` ends, at the place where they stood, which in the new text is
 * the middle of a line. So everything that differs between two scripts is read in one piece that ends the file itself:
 * on Windows one block (cmd reads a block whole) that ends with `exit /b`, after three lines that are the same in
 * every script (`chcp` has to run before cmd reads a path); in sh one line that ends with `exit`.
 *
 * `setlocal`: what the block sets and the folder it enters leave with the script. A window the office started stays
 * at a prompt when `claude` ends (`cmd /k`), and a `git push` he types there himself must not meet the member's
 * no-push variables.
 */
export function scriptText(platform: Platform, parts: ScriptParts): { text: string } | { error: string } {
  if (platform !== 'windows') {
    const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`
    const command = parts.argv.map(word => (FLAG.test(word) ? word : quote(word))).join(' ')
    const steps = [
      `cd ${quote(parts.root)} || exit 1`,
      ...Object.entries(parts.env).map(([name, value]) => `export ${name}=${quote(value)}`),
      `${command} --resume ${quote(parts.sessionId)} || ${command} --session-id ${quote(parts.sessionId)}`,
      'exit',
    ]

    return { text: `#!/bin/sh\n${steps.join('; ')}\n` }
  }

  const bad = [parts.root, ...parts.argv, ...Object.entries(parts.env).flat(), parts.sessionId].find(value => /["\r\n]/.test(value))

  if (bad !== undefined) return { error: `${bad.replace(/[\r\n]+/g, ' ')} holds a " or a line break` }

  const quote = (value: string): string => `"${value.replace(/%/g, '%%')}"`
  // An argument of a program on a `call` line.
  const arg = (value: string): string => `"${value.replace(/%/g, '%%%%').replace(/\\+$/, tail => tail + tail)}"`
  const command = parts.argv.map(word => (FLAG.test(word) ? word : arg(word))).join(' ')
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    '(',
    `cd /d ${quote(parts.root)} || (echo crew: the folder of this member cannot be entered & pause & exit /b 1)`,
    ...Object.entries(parts.env).map(([name, value]) => `set "${name}=${value.replace(/%/g, '%%')}"`),
    `call ${command} --resume ${arg(parts.sessionId)}`,
    `if errorlevel 1 call ${command} --session-id ${arg(parts.sessionId)}`,
    'if errorlevel 1 pause',
    'exit /b',
    ')',
  ]

  return { text: lines.map(line => `${line}\r\n`).join('') }
}

/** How long the start of a terminal is waited for. */
export const TERMINAL_MS = 5000

/**
 * Whether a terminal start counts as made: `code` is what the command answered (-1: `Sys.exec` could not start it,
 * or the engine ended it at its time limit), `tookMs` how long the call lasted. A start that the limit ended is no
 * failed start: on Windows `cmd /c start` hands the call's pipes on to the new window, so the call lasts as long as
 * the window does, and a terminal program of the boss's own choice may not come back either. Whether a window came
 * of it is known by its beat. Failed is a command that came back by itself with an error, or could not start at all
 * (-1 well before the limit).
 */
export function terminalStarted(code: number, tookMs: number, limitMs: number): boolean {
  return code === 0 || (code === -1 && tookMs >= limitMs * 0.9)
}

// One `sh -c`: the first terminal program that is there is started in a session of its own, in the background, with
// all three streams closed, so nothing of it hangs on the office. `$1` is the script. Exit 1: none was found.
const LINUX_START = [
  'for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal xterm; do',
  '  command -v "$t" >/dev/null 2>&1 || continue',
  '  case "$t" in gnome-terminal) f=--;; xfce4-terminal) f=-x;; *) f=-e;; esac',
  '  setsid "$t" "$f" "$1" </dev/null >/dev/null 2>&1 &',
  '  exit 0',
  'done',
  'exit 1',
].join('\n')

/**
 * How a terminal is started for a member's window: the command, run in the scripts' folder with the script named from
 * that folder (`.\orders.cmd`, `./orders.sh`; `open` takes the file's name alone), so no full path stands on a cmd
 * line (cmd strips the quotes around `& ( ) @ ^ |`). `custom` (crew.json `terminal`) takes the table's place: an
 * argument list in which `{script}` is the script's full path, `{dir}` its folder and `{name}` the member. Undefined
 * where none can be started (Linux under Windows, with no `terminal` set).
 *
 * Why `.\` on Windows: cmd looks for a command typed as a name alone in the current folder first, and it stops doing
 * that where the variable `NoDefaultCurrentDirectoryInExePath` is set. A window started with `/k orders.cmd` then
 * answers `'orders.cmd' is not recognized` in the very folder that holds the file. A name with a folder in front is
 * no search: cmd takes the file from where the name says. The folder has to be written with a `\`: with `./` the
 * search stays, and cmd reads a `/` as the start of a switch. A script's name is a seat's or a product's name with
 * `.cmd`, so `.\` adds none of the characters above.
 *
 * Seen in the first real start on Windows (11, with that variable set): the window opened in the office folder and
 * answered `'open-shop.cmd' is not recognized`. Measured there in plain cmd: `cmd /d /c t.cmd` is refused and `cmd /d
 * /c .\t.cmd` runs.
 * not run: the form with `start` (`cmd.exe /d /c start cmd.exe /k .\orders.cmd`) was not started on Windows yet.
 */
export function terminalArgv(input: { platform: Platform; name: string; dir: string; script: string; custom?: string[] | null }): string[] | undefined {
  const { platform, name } = input

  if (input.custom !== undefined && input.custom !== null && input.custom.length > 0) {
    return input.custom.map(word => word.replace(/\{(script|dir|name)\}/g, (_all, what: string) => (what === 'script' ? input.script : what === 'dir' ? input.dir : name)))
  }

  if (platform === 'windows') return ['cmd.exe', '/d', '/c', 'start', 'cmd.exe', '/k', `.\\${scriptFile(name, platform)}`]
  if (platform === 'mac') return ['open', scriptFile(name, platform)]
  if (platform === 'linux') return ['sh', '-c', LINUX_START, 'sh', `./${scriptFile(name, platform)}`]

  return undefined
}

// ---------------------------------------------------------------------------------------------------------------
// The launcher: the file that opens the manager's own terminal (design E23)
// ---------------------------------------------------------------------------------------------------------------

/** `open-shop.cmd` on Windows, `open-shop.command` on macOS, `open-shop.sh` elsewhere; it lies in the office folder. */
export function launcherFile(product: string, platform: Platform): string {
  return scriptFile(`open-${product}`, platform)
}

// A conversation id is written bare. One that is more than a plain word is not written at all.
const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/**
 * The text of an office's launcher. It changes into the `manager` folder beside itself (the office may be moved), then
 * tries `--resume <id>` and, when that ends in an error, `--session-id <id>`: the second starts the seat's
 * conversation anew when the engine has removed the old one, and is refused harmlessly when it has not. Before the
 * manager has a conversation the two tries are one, without an id: the session that starts in that folder takes the
 * seat by it.
 *
 * Which Crew it loads is looked up at the moment it is started: the office's live folder when that is there (told by
 * its hooks/hooks.json, which is written last), else `plugin`: the mod's folder, when it is not installed (the manager
 * reads the user's settings, so an installed mod loads by itself). The live folder is named from the `manager` folder,
 * so it moves with the office. Both ways always stand in the file: there is one text, whoever writes it and whether or
 * not a live folder is there yet, and an office whose live folder was thrown away starts as it did without one.
 *
 * Written by the rules of a member's window script (`scriptText`): CRLF, `chcp 65001`, `call`, values in double
 * quotes with `%` four times and a closing `\` doubled on a `call` line, no `"` and no line break; `sh` with single
 * quotes. An id that a hand edit of crew.json made more than a plain word is left out: it would stand unquoted.
 *
 * The file is written again while it runs: the session its first run starts takes the seat, and the office then
 * writes the conversation into it. cmd and sh both read a script piece by piece and go on, after `claude` ends, at
 * the place where they stood, which in the new text is the middle of a line. So nothing is read after the tries were
 * started: on Windows each of the two ways is one block (cmd reads a block whole) that ends the file itself with `exit
 * /b`, and what stands before the first block is the same in every launcher; in sh both ways are one line with `exit`.
 *
 * not run: the .cmd text with its two blocks was never started on Windows.
 */
export function launcherText(platform: Platform, parts: { claude: string[]; plugin?: string; sessionId: string }): { text: string } | { error: string } {
  const live = platform === 'windows' ? '..\\.crew\\live' : '../.crew/live'
  const sign = platform === 'windows' ? '..\\.crew\\live\\hooks\\hooks.json' : '../.crew/live/hooks/hooks.json'
  const ways = [live, parts.plugin].map(plugin => [...parts.claude, ...(plugin === undefined ? [] : ['--plugin-dir', plugin])])
  const id = PLAIN_ID.test(parts.sessionId) ? parts.sessionId : ''

  if (platform !== 'windows') {
    const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`
    const [first, second] = ways.map(values => {
      const [claude, ...flags] = values.map(word => (FLAG.test(word) ? word : quote(word)))
      const start = (how: string): string => [claude, ...(id === '' ? [] : [how, id]), ...flags].join(' ')

      return id === '' ? start('') : `${start('--resume')} || ${start('--session-id')}`
    })

    return { text: ['#!/bin/sh', 'cd "$(dirname "$0")/manager" || exit 1', `if [ -f ${sign} ]; then ${first}; else ${second}; fi; exit`].map(line => `${line}\n`).join('') }
  }

  const bad = ways.flat().find(value => /["\r\n]/.test(value))

  if (bad !== undefined) return { error: `${bad.replace(/[\r\n]+/g, ' ')} holds a " or a line break` }

  const arg = (value: string): string => `"${value.replace(/%/g, '%%%%').replace(/\\+$/, tail => tail + tail)}"`
  const [first = [], second = []] = ways.map(values => {
    const [claude, ...flags] = values.map(word => (FLAG.test(word) ? word : arg(word)))
    const start = (how: string): string => ['call', claude, ...(id === '' ? [] : [how, id]), ...flags].join(' ')

    return [...(id === '' ? [start('')] : [start('--resume'), `if errorlevel 1 ${start('--session-id')}`]), 'if errorlevel 1 pause', 'exit /b', ')']
  })
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    // `%~dp0` is the folder of this file, with its closing `\`.
    'cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)',
    `if exist "${sign}" (`,
    ...first,
    '(',
    ...second,
  ]

  return { text: lines.map(line => `${line}\r\n`).join('') }
}

/**
 * The folder a launcher's text names for an office without a live folder: what was handed to `launcherText` as `plugin`.
 * Undefined for an installed Crew and for a text that is no launcher's. It is the last one named, also in the text of
 * an older Crew, which has one way only.
 */
export function launcherPlugin(platform: Platform, text: string | undefined): string | undefined {
  const words = [...(text ?? '').matchAll(platform === 'windows' ? / --plugin-dir "([^"\n]*)"/g : / --plugin-dir ((?:'[^']*'|\\')+)/g)]
  const word = words[words.length - 1]?.[1]

  if (word === undefined) return undefined

  const plugin = platform === 'windows' ? word.replace(/%{4}/g, '%').replace(/\\+$/, tail => tail.slice(tail.length / 2)) : word.replace(/'([^']*)'|\\'/g, (_all, inner?: string) => inner ?? "'")

  return isLiveFolder(plugin) ? undefined : plugin
}
