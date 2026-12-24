// The live folder of an office on the machine: its versions, the one line that says which of them is on, and the files
// that lead back when one does not work. The texts are in src/core/live.ts. An office that runs the delivered Crew has
// no such folder; the first switch makes it.
//
// One writer: the office that holds the folder (and the rescue script, when Crew does not start). Inside this process
// the calls that write wait for each other. What a switch does to a session that was loaded from the folder: the engine
// loads the code anew and ends the old code without any clean-up, so `point` is the last thing a caller does.
//
// How soon it does is not ours to say. Measured with Claude Code 2.1.355 on macOS: 0.4 to 0.9 s most times, 8.4 s for
// every second switch when they follow each other within seconds, 11 s after five quiet minutes, 30 s when there is one
// a minute, and up to 70 s after several in a few minutes. A new version that does not answer at once is therefore no sign that it failed.

import { isCommit } from '../core/change'
import { BACKS, LIVE_PLUGIN, isId, readState, readTried, shortId, slotOf, slotText, stateText, triedText, withTried } from '../core/live'
import type { LiveState, Tried } from '../core/live'
import { basename, dirname, isUnder, join, key } from '../core/paths'
import { parseJson } from '../core/text'
import type { Sys } from '../core/types'
import { locked } from './office'

/** Writes the files of a commit into a folder; undefined when done, else the reason. */
export type Fill = (commit: string, folder: string) => Promise<string | undefined>

export type Live = {
  /** `<office>/.crew/live`. */
  folder: string
  /**
   * The id of the version hooks.json names, complete or not. Undefined when there is no such file or it holds any other
   * text; a file that cannot be read or holds no JSON is read again first (three times, 50 ms apart: another program may
   * hold it, or it is half written). Never rejects.
   */
  on: () => Promise<string | undefined>
  /** The folder of a version. Only a path: nothing is looked at. */
  room: (id: string) => string
  /** Whether that version's folder is complete. False for a text that is no version's id. Never rejects. */
  ready: (id: string) => Promise<boolean>
  /**
   * Fills the folder of a commit and marks it complete: undefined when it is (at once, with nothing written, when it was
   * complete already), else the reason. It makes the folders it needs, and switches nothing. What an earlier try left
   * there is removed first, except in the folder that is on, which is only written over. Refuses a text that is no full
   * commit id and a version without hooks/register.tsx. Never rejects.
   */
  put: (commit: string, fill: Fill) => Promise<string | undefined>
  /**
   * Switches a complete version on, and makes the live folder when there is none. In this order, each file replaced in
   * one step: plugin.json when it is missing, state.json (`state`, whole), the files of the way back, hooks.json.
   *
   * `before`: the versions under this one, newest first. The first three that are complete become back1.json to
   * back3.json, which the rescue script goes through; `to` itself and a version named twice are passed over. A file of an
   * earlier, longer list is removed.
   *
   * hooks.json is written in every case, also when it names the version already: a session that did not notice the first
   * time gets another chance. One that did loads the same code once more, which ends its child processes: a caller that
   * only wants to know what is on asks `on`. Rejects when the version is not complete (`put` it first), when a file that
   * is there cannot be read (nothing is written then: it could not be put back) and when one cannot be written; the
   * files are then as they were, as far as the disk allows. Stopped halfway, the version that was on is still on, and
   * the call can be made again.
   */
  point: (to: string, about: { before: string[]; state: LiveState }) => Promise<void>
  /**
   * state.json; {} when there is none or it cannot be read. `trying.to` that is not the version `on` names: either the
   * rescue script took that version out (`rescued` says so: ask it first), or the switch was cut off between its files
   * and that version was never on. Never rejects.
   */
  state: () => Promise<LiveState>
  /** Writes state.json whole. Rejects when it cannot. */
  settle: (state: LiveState) => Promise<void>
  /** Which versions were at work in this office, and which did not start here (tried.json). Never rejects. */
  tried: () => Promise<Tried>
  /** Notes what a version showed here. Writes only what is new. Never rejects: false when it could not be written, and what is not noted counts as never at work. */
  note: (id: string, how: keyof Tried) => Promise<boolean>
  /** Where the rescue script leads, run after run: the ids of back1.json to back3.json, without those that cannot be read. Never rejects. */
  before: () => Promise<string[]>
  /**
   * Whether the rescue script ran since the mark was last taken; with `take` the mark is removed. It ran, no more: a run
   * that could not switch leaves the mark too, so what is on now is `on`'s to say. Never rejects.
   */
  rescued: (take?: boolean) => Promise<boolean>
  /**
   * Once for each run of the rescue script: whether this run takes `commit` off, which is on top of the store. The first
   * call notes it in the mark, before the store is asked; when another one is on top later, that is done: the start was
   * cut off before the mark was gone, or the mark cannot be removed. The script writes over the note when it runs again.
   * Rejects when it cannot be noted.
   */
  takes: (commit: string) => Promise<boolean>
  /**
   * Removes the versions nobody needs any more. Kept: the one that is on, those of the way back, both versions of a
   * switch that is being tried, and the ids in `keep`. A version that was just left without being in the way back is not
   * kept by itself: name it in `keep` while a session may still start from it. Does nothing while one of the files that
   * say what is needed (hooks.json, the way back, state.json) is there and does not say it. A file that cannot be
   * removed (open in another program) stays for the next time. Never rejects.
   */
  tidy: (keep: string[]) => Promise<void>
}

const COMPLETE = '.complete'
/** Reader rule (PROTOCOL 2): a JSON file that does not parse may be half written. */
const RETRIES = 3
const RETRY_MS = 50
/** A volume whose clock is coarse gives two writes one time: a file is then written again until its time is another. */
const TIME_TRIES = 5
const TIME_MS = 500

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The live folder of an office. Only paths are made here: nothing is read or written before a call. */
export function liveOf(sys: Sys, office: string): Live {
  const folder = join(office, '.crew', 'live')
  const rooms = join(folder, 'v')
  const plugin = join(folder, '.claude-plugin', 'plugin.json')
  const hooks = join(folder, 'hooks', 'hooks.json')
  // Newest first: the version under the one that is on, the one under that, and so on.
  const backs = Array.from({ length: BACKS }, (_one, i) => join(folder, `back${i + 1}.json`))
  const stateFile = join(folder, 'state.json')
  const triedFile = join(folder, 'tried.json')
  const mark = join(folder, 'rescued')
  const alone = <T>(task: () => Promise<T>): Promise<T> => locked(`${key(folder)}|live`, task)

  const room = (id: string): string => join(rooms, id)

  async function on(): Promise<string | undefined> {
    for (let attempt = 0; ; attempt++) {
      const text = await sys.read(hooks)
      const settled = text === undefined ? (await sys.real(hooks)) === undefined : parseJson<unknown>(text) !== undefined

      if (settled || attempt >= RETRIES) return slotOf(text)

      await sys.sleep(RETRY_MS)
    }
  }

  async function ready(id: string): Promise<boolean> {
    return isId(id) && (await sys.real(join(room(id), COMPLETE)))?.kind === 'file'
  }

  // A file's text; undefined only when there is no such file. One that is there and cannot be read (another program holds
  // it for a moment) is asked for again, then it is a failure: whoever took it for missing would remove it.
  async function textOf(path: string): Promise<string | undefined> {
    for (let attempt = 0; ; attempt++) {
      const text = await sys.read(path)

      if (text !== undefined || (await sys.real(path)) === undefined) return text
      if (attempt >= RETRIES) throw new Error(`${path} cannot be read`)

      await sys.sleep(RETRY_MS)
    }
  }

  async function timeOf(path: string): Promise<number | undefined> {
    return (await sys.list(dirname(path))).find(entry => entry.name === basename(path))?.mtimeMs
  }

  // The text is written beside the file and moved over it: whoever reads meanwhile (a session that starts, the engine
  // that watches) finds the old text or the new one. A refusal may last only a moment, so it is tried again. Where the
  // move stays refused, the file is written in place; where not even the new file can be written (a full disk), the old
  // one is left alone: writing it in place would empty it first.
  // not run: on Windows the move may be refused while another program reads the file; both ways were run on macOS only.
  async function replace(path: string, text: string): Promise<void> {
    const next = join(folder, `${basename(path)}.new`)
    const old = await timeOf(path)

    for (let attempt = 0; ; attempt++) {
      let written = false

      try {
        await sys.write(next, text)
        written = true

        // The engine tells a change by the file's time: a new text with the old time would not be noticed.
        for (let again = 0; again < TIME_TRIES && old !== undefined && (await timeOf(next)) === old; again++) {
          await sys.sleep(TIME_MS)
          await sys.write(next, text)
        }

        return await sys.rename(next, path)
      } catch (error) {
        if (attempt < RETRIES) {
          await sys.sleep(RETRY_MS)
          continue
        }

        await sys.remove(next)

        if (!written) throw error

        sys.log(`live: ${path} is written in place: ${reason(error)}`)

        return await sys.write(path, text)
      }
    }
  }

  // A text that was there before, or its absence, after a switch that failed.
  async function restore(path: string, text: string | undefined): Promise<void> {
    try {
      if (text === undefined) await sys.remove(path)
      else if ((await sys.read(path)) !== text) await sys.write(path, text)
    } catch (error) {
      sys.log(`live: ${path} could not be put back: ${reason(error)}`)
    }
  }

  // Everything below a folder of `v`, then the folder. The mark goes first and stops the rest when it cannot: half a
  // version must never count as a complete one. Nothing is followed out of the folder: a name that leads elsewhere (a
  // file called `..\x` on a system where `\` is a letter) is left alone, and of a folder that is really a link (a
  // junction on Windows) only the link goes. False when something is still there.
  // not run: on Windows a file another program has open stays, and the folder with it; the next `tidy` or `put` goes on.
  async function clear(at: string): Promise<boolean> {
    const marked = join(at, COMPLETE)

    if ((await sys.real(marked)) !== undefined && !(await sys.remove(marked))) return false

    const here = (await sys.real(at))?.path

    for (const entry of await sys.list(at)) {
      const path = join(at, entry.name)

      if (basename(path) !== entry.name || !isUnder(at, path)) continue
      if (entry.kind === 'dir' && here !== undefined && key((await sys.real(path))?.path ?? '') === key(join(here, entry.name))) await clear(path)
      else await sys.remove(path)
    }

    await sys.remove(at)

    return (await sys.real(at)) === undefined
  }

  async function fillRoom(commit: string, fill: Fill): Promise<string | undefined> {
    if (!isCommit(commit)) return `not a commit: ${String(commit).slice(0, 80)}`

    const id = shortId(commit)

    try {
      if (await ready(id)) return undefined

      // The files of a folder that is on are only written over, never taken away first: a session may be loaded from
      // it, and they are the same files. What cannot be removed is written over as well.
      if ((await on()) !== id) await clear(room(id))

      const why = await fill(commit, room(id))

      if (why !== undefined) return why
      if ((await sys.real(join(room(id), 'hooks', 'register.tsx')))?.kind !== 'file') return `version ${id} has no hooks/register.tsx`

      await sys.write(join(room(id), COMPLETE), `${commit}\n`)

      return undefined
    } catch (error) {
      return `version ${id} could not be written: ${reason(error)}`
    }
  }

  return {
    folder,
    on,
    room,
    ready,

    put: (commit, fill) => alone(() => fillRoom(commit, fill)),

    point: (to, about) =>
      alone(async () => {
        if (!(await ready(to))) throw new Error(`version ${to.slice(0, 80)} is not complete: put it first`)

        const under: string[] = []

        for (const id of about.before) if (under.length < BACKS && id !== to && !under.includes(id) && (await ready(id))) under.push(id)

        // hooks.json first: when they are put back, it alone decides what the next session loads.
        const old: { path: string; text: string | undefined }[] = []

        for (const path of [hooks, ...backs, stateFile]) old.push({ path, text: await textOf(path) })

        // Any JSON will do: the file is never changed once it is there, and an older Crew may have worded it otherwise.
        const named = parseJson<unknown>(await textOf(plugin)) !== undefined

        try {
          if (!named) await replace(plugin, LIVE_PLUGIN)

          await replace(stateFile, stateText(about.state))

          for (const [i, id] of under.entries()) await replace(backs[i] ?? '', slotText(id))

          // From the last one down: stopped in between, no gap is left, which to the rescue script means something else.
          for (const path of backs.slice(under.length).reverse()) {
            if ((await sys.real(path)) !== undefined && !(await sys.remove(path))) throw new Error(`${path} could not be removed`)
          }

          await replace(hooks, slotText(to))
        } catch (error) {
          for (const one of old) await restore(one.path, one.text)

          throw error
        }
      }),

    state: async () => readState(await sys.read(stateFile)),

    settle: state => alone(() => replace(stateFile, stateText(state))),

    tried: async () => readTried(await sys.read(triedFile)),

    note: (id, how) =>
      alone(async () => {
        try {
          const was = readTried(await textOf(triedFile))
          const next = withTried(was, id, how)

          if (next !== was) await replace(triedFile, triedText(next))

          return true
        } catch (error) {
          sys.log(`live: ${triedFile} could not be written: ${reason(error)}`)

          return false
        }
      }),

    before: async () => {
      const ids: string[] = []

      for (const path of backs) {
        const id = slotOf(await sys.read(path))

        if (id !== undefined) ids.push(id)
      }

      return ids
    },

    rescued: async take => {
      if ((await sys.real(mark)) === undefined) return false
      if (take === true && !(await sys.remove(mark))) sys.log(`live: ${mark} could not be removed`)

      return true
    },

    takes: commit =>
      alone(async () => {
        const noted = (await sys.read(mark))?.trim() ?? ''

        if (isCommit(noted)) return noted === commit

        await replace(mark, `${commit}\n`)

        return true
      }),

    tidy: keep =>
      alone(async () => {
        try {
          const needed = new Set<string | undefined>(keep)

          // A file that is not there names nothing: without hooks.json the delivered Crew runs. One that is there and
          // does not say which version it means may mean any of them, so none is given up.
          for (const path of [hooks, ...backs]) {
            const text = await textOf(path)
            const id = slotOf(text)

            if (text !== undefined && id === undefined) return

            needed.add(id)
          }

          const said = await textOf(stateFile)

          if (said !== undefined && parseJson<unknown>(said) === undefined) return

          const { trying } = readState(said)

          needed.add(trying?.to).add(trying?.from)

          for (const entry of await sys.list(rooms)) {
            // A folder that is not named like a version is not ours.
            if (entry.kind !== 'dir' || !isId(entry.name) || needed.has(entry.name)) continue
            if (!(await clear(room(entry.name)))) sys.log(`live: ${room(entry.name)} could not be removed whole`)
          }
        } catch (error) {
          sys.log(`live: old versions could not be removed: ${reason(error)}`)
        }
      }),
  }
}
