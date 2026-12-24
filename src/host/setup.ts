// Making an office, and taking the manager's seat of one that exists (PROTOCOL 1). Both leave this session registered
// as the manager; the wiring then starts the office.

import { newCrew, productNameError } from '../core/config'
import { isLiveFolder } from '../core/live'
import { expandHome, isAbs, isUnc, isUnder, join, key, norm, resolve } from '../core/paths'
import { isCrewTrash } from '../core/remove'
import { MANAGER } from '../core/types'
import type { Sys } from '../core/types'
import { terminalArgv } from '../core/window'
import { resolveClaude } from '../io/claude'
import { deliveredAt } from '../io/code'
import { forgetSeat, loadCrew, lookupCrew, lookupSeat, registerCrew, registeredCrews, registerSeat, saveCrew, seatedOffices, storedCrews } from '../io/office'
import { realOf } from '../io/real'
import { platformOf, pluginFlag, syncLauncher } from '../io/window'

/** `<home>/crew/<product>`; undefined when the environment names no home folder. */
export function defaultOffice(sys: Sys, product: string): string | undefined {
  return sys.home === undefined ? undefined : join(sys.home, 'crew', product)
}

// A write the machine refuses (a folder that cannot be made, a registry row that cannot be written) is one more answer for
// the boss, in the words of the office's own actions: the command that asked shows a line instead of failing.
function failed(error: unknown): { error: string } {
  return { error: `failed: ${error instanceof Error ? error.message : String(error)}` }
}

/** Where Crew keeps what all crews of this computer share: the registry, and the boss's changes to Crew. No office may hold it or lie in it. */
export async function commonFolder(sys: Sys): Promise<string | undefined> {
  return sys.home === undefined ? undefined : join((await realOf(sys, sys.home)) ?? sys.home, '.crew')
}

/** A deletion of the crew in this folder was cut off after its books had gone (PROTOCOL 20): what is left there belongs to it. */
async function halfDeleted(sys: Sys, folder: string): Promise<boolean> {
  return (await sys.list(folder)).some(entry => entry.kind === 'dir' && isCrewTrash(entry.name))
}

function beingDeleted(product: string): string {
  return `${product} is not deleted whole yet · /crew delete ${product} goes on`
}

/** Whether `folder` is `root` or lies inside it: as both are written, or once the links on the way are followed. */
async function inside(sys: Sys, root: string, folder: string): Promise<boolean> {
  if (isUnder(root, folder)) return true

  const realRoot = await realOf(sys, root)
  const realFolder = await realOf(sys, folder)

  return realRoot !== undefined && realFolder !== undefined && isUnder(realRoot, realFolder)
}

/** Where the manager's terminal of an office starts (design E22). */
function managerFolder(office: string): string {
  return join(office, 'manager')
}

/** Whether a session that started in `cwd` stands in the manager's folder of `office`: as both are written, or once the links on the way are followed. */
async function standsIn(sys: Sys, office: string, cwd: string): Promise<boolean> {
  const seat = managerFolder(office)

  if (key(cwd) === key(seat)) return true

  const real = await sys.real(cwd)

  return real !== undefined && key(real.path) === key((await sys.real(seat))?.path ?? seat)
}

/**
 * A new office: the folder with its `crew.json`, `manager/` and `members/` (design E22). The folder is kept as its
 * real path: the heartbeat, the launcher and every member's folder are spelled from it. `cwd` is where the session
 * that asks was started. One that stands in `<office>/manager` takes the manager's seat at once; any other stays what
 * it is (`seated: false`), and the office has no manager until a session starts in that folder. A caller that names
 * no `cwd` takes the seat.
 *
 * Refuses a bad product name, a folder that is no full path or lies on the network, one that already holds a crew, and
 * one inside the plugin folder (`pluginRoot`, when the caller names it) or the folder Crew is delivered from.
 */
export async function initOffice(
  sys: Sys,
  input: { product: string; office: string; sessionId: string; pluginRoot?: string; cwd?: string },
): Promise<{ office: string; seated?: false } | { error: string }> {
  const bad = productNameError(input.product)

  if (bad !== undefined) return { error: bad }

  let folder = norm(expandHome(input.office, sys.home))

  if (!isAbs(folder)) return { error: `give the office as a full path, not ${input.office}` }
  if (isUnc(folder)) return { error: 'network folders are not supported; map a drive letter' }

  try {
    // PROTOCOL 1 Roots: no member's root may lie inside the plugin folder, and a custom member's desk lies inside the
    // office. An office in the plugin folder could never give one a desk.
    // The same goes for the folder Crew is delivered from, which is another one in a session that runs from a live folder.
    for (const plugin of [input.pluginRoot?.trim() ?? '', (await deliveredAt(sys))?.folder ?? '']) if (isAbs(plugin) && (await inside(sys, plugin, folder))) return { error: `the office cannot be inside the crew plugin's own folder (${norm(plugin)}); give another folder` }

    // One spelling per office, from its first moment: a folder typed through a link is where the link leads.
    folder = (await realOf(sys, folder)) ?? folder

    // There an office's own state would lie among what all crews share, and go with it when the crew is deleted (PROTOCOL 20).
    const common = await commonFolder(sys)

    if (common !== undefined && (isUnder(folder, common) || isUnder(common, folder))) return { error: `${folder} holds what all your crews share (${common}); give another folder` }

    const there = await loadCrew(sys, folder)

    if (there.state !== 'none') return { error: `${folder} already holds a crew; use /crew open ${folder}` }
    if (await halfDeleted(sys, folder)) return { error: beingDeleted(input.product) }

    const seated = input.cwd === undefined || (await standsIn(sys, folder, input.cwd))

    await saveCrew(sys, folder, newCrew(input.product, seated ? input.sessionId : '', await sys.now()))
    // `Sys` makes a folder only by writing a file into it: an empty one each.
    await sys.write(join(managerFolder(folder), '.keep'), '')
    await sys.write(join(folder, 'members', '.keep'), '')
    await registerCrew(sys, input.product, folder)

    if (seated) await registerSeat(sys, input.sessionId, folder, MANAGER)

    return seated ? { office: folder } : { office: folder, seated: false }
  } catch (error) {
    return failed(error)
  }
}

/**
 * Whether the registry entry of `sessionId` is a manager's seat nobody stands behind any more: the office it names has
 * another session as its manager by now, or holds no crew. A member's seat is never that, and neither is the seat of an
 * office whose crew.json cannot be read (nothing says who its manager is).
 */
async function staleSeat(sys: Sys, sessionId: string): Promise<boolean> {
  const held = await lookupSeat(sys, sessionId)

  if (held === undefined || held.seat !== MANAGER) return false

  const there = await loadCrew(sys, held.office)

  return there.state === 'none' || (there.state === 'ok' && there.crew.manager.sessionId !== sessionId)
}

/**
 * Takes the manager's seat of an existing office. `target` is a product name this machine has seen, or the office
 * folder. The session that held the seat before loses its registry entry, so two sessions never both claim it; an entry
 * that is by now its seat in another office stays.
 *
 * An office that has a `manager` folder is opened from that folder only (design E22): a session that started anywhere
 * else is answered `seated: false`, and nothing but the registry's note of where the office lies is written. An office
 * made before that folder was has none, and is taken by the session that asks.
 */
export async function openOffice(sys: Sys, input: { target: string; sessionId: string; cwd: string }): Promise<{ office: string; product: string; seated?: false } | { error: string }> {
  const known = await lookupCrew(sys, input.target)
  const typed = known ?? resolve(input.cwd, expandHome(input.target, sys.home))
  // One spelling per office: the heartbeat that keeps two offices off one folder is keyed by it, and a folder typed
  // in another letter case (macOS) or through a link is the same folder.
  const folder = (await sys.real(typed))?.path ?? typed

  try {
    const loaded = await loadCrew(sys, folder)

    if (loaded.state === 'none') return { error: (await halfDeleted(sys, folder)) ? beingDeleted(input.target) : `no crew at ${folder}` }
    if (loaded.state === 'broken') return { error: `${loaded.path} cannot be read` }

    if ((await sys.real(managerFolder(folder)))?.kind === 'dir' && !(await standsIn(sys, folder, input.cwd))) {
      await registerCrew(sys, loaded.crew.product, folder)

      return { office: folder, product: loaded.crew.product, seated: false }
    }

    const before = loaded.crew.manager.sessionId

    if (before !== input.sessionId) {
      // crew.json first: when it cannot be written nothing else has changed, and the session that holds the seat keeps it.
      await saveCrew(sys, folder, { ...loaded.crew, manager: { ...loaded.crew.manager, sessionId: input.sessionId } })

      // One session can make or open several offices, one after the other, and the registry has one entry per session:
      // the entry of the session named here may by now be its seat in another office, which is not ours to remove.
      // Asked after the write above, so this office, under whatever spelling the entry names it, no longer vouches for it.
      if (before !== '' && (await staleSeat(sys, before))) await forgetSeat(sys, before)
    }

    await registerCrew(sys, loaded.crew.product, folder)
    await registerSeat(sys, input.sessionId, folder, MANAGER)

    return { office: folder, product: loaded.crew.product }
  } catch (error) {
    return failed(error)
  }
}

/**
 * The launcher of an office, for a session that is not its manager (`/crew init` and `/crew open` typed outside the
 * manager's folder, design E22): the file is written when its text differs, and `argv` is how a terminal is started
 * for it, in the office folder (absent where none can be: Linux under Windows). `error`: why there is no launcher.
 * While an office runs for the folder the file is that office's to write; the caller asks only when none does.
 *
 * `source`: the folder Crew is delivered from, for a session that was itself loaded from a live folder (`pluginRoot`
 * then says nothing about it), '' for an installed Crew; left out when it is not known, and the folder the launcher
 * names already stays then. `delivered`: the code of this session is the delivered Crew, which alone may write the
 * rescue script anew; left out, it is when the session was not loaded from a live folder.
 */
export async function officeLauncher(sys: Sys, input: { office: string; pluginRoot: string; source?: string; delivered?: boolean }): Promise<{ path: string; argv?: string[] } | { error: string }> {
  try {
    const loaded = await loadCrew(sys, input.office)

    if (loaded.state !== 'ok') return { error: `no crew at ${input.office}` }

    const platform = await platformOf(sys)

    if (platform === undefined) return { error: 'cannot tell which kind of machine this is (`uname` fails)' }

    const claude = await resolveClaude(sys, loaded.crew)

    if (claude === undefined) return { error: 'claude not found — set claudePath in crew.json' }

    const { product } = loaded.crew
    const written = await syncLauncher(sys, { office: input.office, product, sessionId: loaded.crew.manager.sessionId, claude, platform, delivered: input.delivered ?? !isLiveFolder(input.pluginRoot), ...pluginFlag(sys, input) })

    if (written === undefined) return { error: 'no manager folder' }
    if ('error' in written) return written

    const argv = terminalArgv({ platform, name: `open-${product}`, dir: input.office, script: written.path, custom: loaded.crew.terminal ?? null })

    return argv === undefined ? written : { path: written.path, argv }
  } catch (error) {
    return failed(error)
  }
}

/** Every office folder a row of the registry names, whether it is there or not. One folder may stand in it more than once. */
async function officeRows(sys: Sys): Promise<string[]> {
  return [...Object.values(await storedCrews(sys)), ...(await registeredCrews(sys)), ...(await seatedOffices(sys))]
}

/** The folders of crews that are not there any more, deleted by hand or on a disk that is not connected: the registry still names them. */
export async function goneOffices(sys: Sys): Promise<string[]> {
  const gone: string[] = []

  for (const folder of await officeRows(sys)) if (!gone.some(one => key(one) === key(folder)) && (await sys.there(folder)) === false) gone.push(folder)

  return gone
}

/**
 * The crews this machine knows (`/crew open` with no name): what the registry's row `crews` names, what the rows
 * `crew:<name>` name (an office registered before the row `crews` was kept), what the rows of the seats name (a crew
 * whose name another one bears since) and the folders under the default place, each once, by the name its own crew.json
 * holds. A folder that holds no crew is left out.
 */
export async function knownCrews(sys: Sys): Promise<{ name: string; office: string }[]> {
  const folders = await officeRows(sys)
  const place = sys.home === undefined ? undefined : join(sys.home, 'crew')

  if (place !== undefined) for (const entry of await sys.list(place)) if (entry.kind === 'dir') folders.push(join(place, entry.name))

  const found = new Map<string, { name: string; office: string }>()

  for (const folder of folders) {
    const office = (await sys.real(folder))?.path ?? folder

    if (found.has(key(office))) continue

    const loaded = await loadCrew(sys, office)

    if (loaded.state === 'ok') found.set(key(office), { name: loaded.crew.product, office })
  }

  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
