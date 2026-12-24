// A member's own window on the machine (direct talk): its beat in the registry, its lines on disk, the script that opens
// it. The pure rules are in `src/core/window.ts`. The beat and the lines have one writer, the member's own session;
// the script has one, the office.

import { isLiveFolder, rescueFile, rescueText } from '../core/live'
import { isUnder, join } from '../core/paths'
import { clean, parseJson } from '../core/text'
import type { Platform, Sys, WindowBeat, WindowLine } from '../core/types'
import { beatKey, beatOf, launcherFile, launcherPlugin, launcherText, platformOfUname, windowLines, withWindowLine } from '../core/window'
import { isWindowsHome } from './claude'
import { loadHost, locked, officePaths } from './office'

/** A seat's beat; undefined when there is none or it cannot be read (the window then counts as closed). Never rejects. */
export async function readBeat(sys: Sys, office: string, seat: string): Promise<WindowBeat | undefined> {
  try {
    return beatOf(await sys.storeGet(beatKey(office, seat)))
  } catch (error) {
    sys.log(`registry read of ${beatKey(office, seat)} failed: ${error instanceof Error ? error.message : String(error)}`)

    return undefined
  }
}

/** Written by a member's own session: when it takes its role, every 30 s, and with `open: false` when it leaves. Never rejects. */
export async function writeBeat(sys: Sys, office: string, seat: string, beat: WindowBeat): Promise<void> {
  try {
    await sys.storeSet(beatKey(office, seat), beat)
  } catch (error) {
    sys.log(`registry write of ${beatKey(office, seat)} failed: ${error instanceof Error ? error.message : String(error)}`)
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
 * How a launcher names the mod for an office without a live folder: with the folder Crew was loaded from, unless it is
 * installed (it then lies under `<home>/.claude` and the manager's session, which reads the user's settings, loads it
 * by itself). A session that was itself loaded from a live folder cannot tell: `source` is then the folder Crew is
 * delivered from, as the store's note says, '' for an installed one. Left out, nobody knows: `keep`, the folder the
 * launcher names already stays, or the office would lose the only way back to a Crew that is not installed. The live
 * folder is never named here. Both writers of a launcher ask this, so both write the same text.
 */
export function pluginFlag(sys: Sys, input: { pluginRoot: string; source?: string }): { plugin?: string; keep?: true } {
  const from = isLiveFolder(input.pluginRoot) ? input.source : input.pluginRoot

  if (from === undefined || isLiveFolder(from)) return { keep: true }

  return from === '' || (sys.home !== undefined && isUnder(join(sys.home, '.claude'), from)) ? {} : { plugin: from }
}

/**
 * An office's launcher (design E23), `<office>/open-<product>.cmd|command|sh`: written when the file does not hold its
 * text already. Only an office with a `manager` folder gets one (undefined otherwise: an office made before that
 * folder was, whose manager's conversation lives wherever it was started). `error`: a text that cannot be written
 * into a `.cmd` file. Rejects when the file cannot be written or made executable. `keep` (from `pluginFlag`): the folder
 * the file names already is written into it again.
 *
 * Beside it lies the rescue script, `crew-back.cmd|command|sh` (src/core/live.ts). It is written when it is missing,
 * and written anew only when `delivered` says that the code at work is the delivered Crew: it is there for the day a
 * changed Crew does not start, so no changed Crew may touch it. One that cannot be written is logged and passed.
 */
export async function syncLauncher(
  sys: Sys,
  input: { office: string; product: string; sessionId: string; claude: string[]; plugin?: string; keep?: boolean; platform: Platform; delivered?: boolean },
): Promise<{ path: string } | { error: string } | undefined> {
  if ((await sys.real(join(input.office, 'manager')))?.kind !== 'dir') return undefined

  const rescue = join(input.office, rescueFile(input.platform))

  try {
    if (input.delivered === true || (await sys.real(rescue)) === undefined) await writeScript(sys, rescue, rescueText(input.platform), input.platform)
  } catch (error) {
    sys.log(`${rescue} could not be written: ${error instanceof Error ? error.message : String(error)}`)
  }

  const path = join(input.office, launcherFile(input.product, input.platform))
  const plugin = input.keep === true ? launcherPlugin(input.platform, await sys.read(path)) : input.plugin
  const made = launcherText(input.platform, { claude: input.claude, sessionId: input.sessionId, ...(plugin === undefined ? {} : { plugin }) })

  if ('error' in made) return made

  await writeScript(sys, path, made.text, input.platform)

  return { path }
}
