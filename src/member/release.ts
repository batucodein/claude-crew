// The release of a change to Crew itself, in a session of the member that makes it: what it has in its clone is
// committed, checked and put on the branch `live` of the store. The office does the rest (it puts the version on). The
// store is src/io/code.ts, the checks are src/io/checks.ts; here is who may release, what for, and the words of the
// tool's answers.

import { WISH_TITLE, findMember, wishName, workOf } from '../core/config'
import { noteText, wishLine } from '../core/change'
import { devClone, leftNote } from '../core/frames'
import { join } from '../core/paths'
import type { CrewFile, Member, Sys } from '../core/types'
import type { Checks } from '../io/checks'
import { resolveClaude } from '../io/claude'
import type { Code } from '../io/code'
import { loadCrew, officePaths } from '../io/office'

export type ReleaserDeps = {
  sys: Sys
  office: string
  seat: string
  /** The folder this session loaded Crew from. The engine lays its declarations there. */
  pluginRoot: string
  /** A run the office started; else the member's own window. */
  hosted: boolean
  /** A run: the work item of the wish it works on (`CREW_CHANGE`). */
  change?: string
  /** The store; undefined where the environment names no home folder. */
  code: Code | undefined
  /** The checks with this `claude`. Asked for once: a check waits only for a baseline of the same pair. */
  checks: (claude: string[]) => Checks
}

export type Releaser = {
  /** The tool `release`. `agent`: a subagent called it. Never rejects: what went wrong is the answer. */
  release: (input: Record<string, unknown>, agent: boolean) => Promise<string>
  /**
   * The boss typed a prompt in the member's own window, in the conversation `sessionId`. The first one there gets the
   * clone ready, before the model reads the prompt; the answer is what the model has to know of it, as context
   * beside the prompt. Undefined afterwards, and in a run. Never rejects.
   */
  typed: (sessionId: string) => Promise<string | undefined>
  /** The tests of the released version are run ahead, for `release` to compare with. Awaited by nobody. */
  begin: () => void
}

const NOT_RELEASED = 'NOT RELEASED: '

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createReleaser(deps: ReleaserDeps): Releaser {
  const { sys, office, seat, pluginRoot, hosted, code } = deps
  const paths = officePaths(office)
  let pair: { claude: string[]; checks: Checks } | undefined
  let busy = false
  // A window: the conversation the clone is ready for. '' = he has typed nothing here that got it ready.
  let ready = ''

  async function team(): Promise<{ crew: CrewFile; me: Member } | undefined> {
    const got = await loadCrew(sys, office)
    const me = got.state === 'ok' ? findMember(got.crew, seat) : undefined

    return got.state !== 'ok' || me === undefined ? undefined : { crew: got.crew, me }
  }

  async function tools(crew: CrewFile): Promise<{ claude: string[]; checks: Checks } | undefined> {
    if (pair === undefined) {
      const claude = await resolveClaude(sys, crew)

      // Asked twice at one moment, the first answer stays: a second pair would not know of the first one's baseline.
      if (claude !== undefined) pair ??= { claude, checks: deps.checks(claude) }
    }

    return pair
  }

  /** What this session releases for, by the books as they are now; or why it may not. */
  function wishOf(crew: CrewFile): { wish: string } | { refused: string } {
    if (!hosted) return ready === '' ? { refused: 'in this window only what the boss typed here is released.' } : { wish: windowWish(ready) }

    const work = deps.change === undefined ? undefined : workOf(crew, deps.change)

    if (work === undefined || !work.title.startsWith(WISH_TITLE)) return { refused: 'this run has no wish about Crew. Report that.' }
    if (work.closedAt !== null) return { refused: `${work.id} is closed: the wish was taken back. End your turn.` }

    return { wish: wishName(crew, work.id) }
  }

  function windowWish(sessionId: string): string {
    return `window-${sessionId.slice(0, 8)}`
  }

  async function released(input: Record<string, unknown>): Promise<string> {
    if (code === undefined) return `${NOT_RELEASED}this session knows no home folder, so there is no store of Crew's code. Report that.`

    const now = await team()

    if (now === undefined) return `${NOT_RELEASED}the team file cannot be read right now; call release again.`

    const asked = wishOf(now.crew)

    if ('refused' in asked) return NOT_RELEASED + asked.refused

    const candidate = await code.candidate(devClone(now.me), typeof input.note === 'string' ? input.note : '')

    if (candidate === 'same') {
      const change = (await code.changes()).find(one => one.wish === wishLine(asked.wish))

      return change === undefined ? `${NOT_RELEASED}nothing is changed in code/.` : `Already in: ${noteText(change)}.${hosted ? ' Report done.' : ''}`
    }

    if ('refused' in candidate) return NOT_RELEASED + candidate.refused

    const kit = await tools(now.crew)
    const base = await code.version(candidate.base)

    if (kit === undefined) return `${NOT_RELEASED}claude was not found, so nothing can be checked. Report blocked.`
    if (base === undefined) return `${NOT_RELEASED}the released version cannot be read from the store right now; call release again.`

    // The office's books as they are on disk: the trial start works with a copy of them.
    const [host, ledger] = [await sys.read(paths.hostFile), await sys.read(paths.ledger)]
    const checked = await kit.checks.check({
      home: code.home,
      fill: code.fill,
      base,
      next: { commit: candidate.commit, tree: candidate.tree },
      books: { crew: now.crew, ...(host === undefined ? {} : { host }), ...(ledger === undefined ? {} : { ledger }) },
      dev: seat,
    })

    if ('refused' in checked) return NOT_RELEASED + checked.refused

    // The checks take minutes: the manager may have closed the wish meanwhile, which is how one is stopped.
    const after = await team()
    const still = after === undefined ? { refused: 'the team file cannot be read right now; call release again.' } : wishOf(after.crew)

    if ('refused' in still) return NOT_RELEASED + still.refused

    const done = await code.release(candidate, { removed: checked.removed, wish: asked.wish })

    if ('refused' in done) return NOT_RELEASED + done.refused

    const { known } = checked

    return `Released: ${noteText(done.change)}. The office puts it on when nobody works; the first change of a crew shows after its terminal is opened again.${known > 0 ? ` ${known} ${known === 1 ? 'fault' : 'faults'} the version before has too ${known === 1 ? 'was' : 'were'} passed over.` : ''}`
  }

  async function release(input: Record<string, unknown>, agent: boolean): Promise<string> {
    // What an agent hands back is still to be read by the one who answers for the change.
    if (agent) return `${NOT_RELEASED}an agent releases nothing. End, and let the one who started you call release.`
    if (busy) return `${NOT_RELEASED}a release is under way. Wait for its answer.`

    busy = true

    try {
      return await released(input)
    } catch (error) {
      return `${NOT_RELEASED}${reason(error)}. Call release again.`
    } finally {
      busy = false
    }
  }

  async function ahead(): Promise<void> {
    const now = await team()
    const kit = now === undefined ? undefined : await tools(now.crew)
    const live = await code?.live()
    const base = live === undefined ? undefined : await code?.version(live)

    if (code !== undefined && kit !== undefined && base !== undefined) await kit.checks.baseline({ home: code.home, fill: code.fill, base })
  }

  function begin(): void {
    void ahead().catch(error => sys.log(`the tests of the released version were not run ahead: ${reason(error)}`))
  }

  async function typed(sessionId: string): Promise<string | undefined> {
    if (hosted || ready === sessionId) return undefined

    try {
      const now = await team()

      if (code === undefined) throw new Error('this session knows no home folder')
      if (now === undefined) throw new Error('the team file cannot be read')

      if ((await code.live()) === undefined) {
        const kit = await tools(now.crew)

        if (kit === undefined) throw new Error('claude is not found')

        const made = await code.prepare({ root: pluginRoot, live: join(office, '.crew', 'live'), claude: kit.claude })

        if ('error' in made) throw new Error(made.error)
      }

      const folder = devClone(now.me)
      const clone = await code.clone(folder, { wish: windowWish(sessionId), types: join(pluginRoot, '.claude-plugin', 'types') })

      if ('error' in clone) throw new Error(clone.error)

      ready = sessionId
      begin()

      // A window that is opened again goes on with what it had: that may lie beside the released version.
      const at = (await sys.read(join(folder, '.git', 'refs', 'heads', 'work')))?.trim()
      const isOn = at !== undefined && at === (await code.live())

      return [
        isOn ? 'code/ stands on the version that is released.' : 'code/ holds what you began here before: release joins it with the version that is released.',
        ...(clone.left.length === 0 ? [] : [`${leftNote(clone.left)}: merge it when the boss wants to go on with that.`]),
      ].join('\n')
    } catch (error) {
      sys.log(`the clone of Crew's code is not ready: ${reason(error)}`)

      return `code/ is not ready: ${reason(error)}. Tell the boss; their next prompt tries again.`
    }
  }

  return { release, typed, begin }
}
