// A member's own window on the machine (direct talk): its beat in the store, its lines on disk, the script that opens
// it. The pure rules are in `src/core/window.ts`. The beat and the lines have one writer, the member's own session;
// the script has one, the office.

import { join } from '../core/paths'
import { clean, parseJson } from '../core/text'
import type { Platform, Sys, WindowBeat, WindowLine } from '../core/types'
import { beatKey, beatOf, launcherFile, launcherText, platformOfUname, windowLines, withWindowLine } from '../core/window'
import { isWindowsHome } from './claude'
import { loadHost, locked, officePaths } from './office'

/** A seat's beat; undefined when there is none or the store cannot be read (the window then counts as closed). Never rejects. */
export async function readBeat(sys: Sys, office: string, seat: string): Promise<WindowBeat | undefined> {
  try {
    return beatOf(await sys.storeGet(beatKey(office, seat)))
  } catch (error) {
    sys.log(`store read of ${beatKey(office, seat)} failed: ${error instanceof Error ? error.message : String(error)}`)

    return undefined
  }
}

/** Written by a member's own session: when it takes its role, every 30 s, and with `open: false` when it leaves. Never rejects. */
export async function writeBeat(sys: Sys, office: string, seat: string, beat: WindowBeat): Promise<void> {
  try {
    await sys.storeSet(beatKey(office, seat), beat)
  } catch (error) {
    sys.log(`store write of ${beatKey(office, seat)} failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The lines of a seat's window file in order of `n`; undefined when the file is there and cannot be read (which is not an empty file). */
export async function readWindow(sys: Sys, office: string, seat: string): Promise<WindowLine[] | undefined> {
  const paths = officePaths(office)
  const text = await sys.read(paths.windowFile(seat))

  if (text === undefined && (await sys.real(paths.windowFile(seat))) !== undefined) return undefined

  return windowLines(text)
}

/** How far the office has booked a seat's window lines (`host.windows[seat]` on disk); 0 when the books cannot be read. */
export async function windowCursor(sys: Sys, office: string, seat: string): Promise<number> {
  const got = await loadHost(sys, office)

  return got.state === 'ok' && Object.hasOwn(got.host.windows, seat) ? (got.host.windows[seat] ?? 0) : 0
}

/**
 * One more line for a turn the boss had in a member's window, written by that session at the turn's end. There is no
 * append: the file is read and written whole, less the lines the office has booked. Rejects, and writes nothing, when
 * the file is there but cannot be read: writing then would lose turns the office has yet to book.
 */
export function appendWindow(sys: Sys, office: string, seat: string, turn: Omit<WindowLine, 'n'>): Promise<WindowLine> {
  const file = officePaths(office).windowFile(seat)

  return locked(`${file}|window`, async () => {
    const text = await sys.read(file)

    if (text === undefined && (await sys.real(file)) !== undefined) throw new Error(`Could not read ${file}`)

    const next = withWindowLine(text, await windowCursor(sys, office, seat), turn, await sys.now())

    await sys.write(file, next.text)

    return next.line
  })
}

/**
 * Which kind of machine this is: Windows by the shape of the home folder, else by what `uname -sr` prints (one
 * process: the caller asks once, at its first need, and never where a session starts). Undefined when it cannot be told.
 */
export async function platformOf(sys: Sys): Promise<Platform | undefined> {
  if (sys.home !== undefined && isWindowsHome(sys.home)) return 'windows'

  const asked = await sys.exec(['uname', '-sr'], { timeoutMs: 5000 })

  return asked.code === 0 ? platformOfUname(asked.stdout) : undefined
}

/**
 * Writes a window script when the file does not hold this text already, and makes it executable where that is a thing
 * (`Sys` has no file mode: one `chmod`). True when it was written. Rejects when it cannot be written or made executable.
 */
export async function writeScript(sys: Sys, path: string, text: string, platform: Platform): Promise<boolean> {
  // `read` answers the text with `\n` line ends: the `.cmd` file is compared that way.
  if ((await sys.read(path)) === clean(text)) return false

  await sys.write(path, text)

  if (platform !== 'windows') {
    const made = await sys.exec(['chmod', '+x', path], { timeoutMs: 5000 })

    if (made.code !== 0) throw new Error(`chmod +x ${path}: ${made.stderr.trim() || `exit ${made.code}`}`)
  }

  return true
}

/**
 * An office's launcher (design E23), `<office>/open-<product>.cmd|command|sh`: written when the file does not hold its
 * text already. Only an office with a `manager` folder gets one (undefined otherwise: an office made before that
 * folder was, whose manager's conversation lives wherever it was started). `error`: a text that cannot be written
 * into a `.cmd` file. Rejects when the file cannot be written or made executable.
 */
export async function syncLauncher(
  sys: Sys,
  input: { office: string; product: string; sessionId: string; claude: string[]; plugin?: string; platform: Platform },
): Promise<{ path: string } | { error: string } | undefined> {
  if ((await sys.real(join(input.office, 'manager')))?.kind !== 'dir') return undefined

  const made = launcherText(input.platform, { claude: input.claude, sessionId: input.sessionId, ...(input.plugin === undefined ? {} : { plugin: input.plugin }) })

  if ('error' in made) return made

  const path = join(input.office, launcherFile(input.product, input.platform))

  await writeScript(sys, path, made.text, input.platform)

  return { path }
}
