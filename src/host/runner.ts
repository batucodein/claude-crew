// One member run: a child process that reads one prompt, streams its events and ends with the turn (PROTOCOL 6 Failures,
// PROTOCOL 8). Takes a `Sys`, so tests script the child.

import { finishRun, lineReader, newRunState, reduceRun } from '../core/stream'
import type { RunOutcome, Sys } from '../core/types'

/**
 * `answeredAt`: when the last answer of the run's own model arrived, by this machine's clock; 0 when none did. A run
 * can end long after it (a command that hangs until the time limit ends the run), so the end of the run is not when
 * the provider last heard of the conversation.
 */
export type RunEnd = RunOutcome & { compacted?: { pre: number; post: number }; firstContext: number; answeredAt: number }

export type RunHandle = {
  /** Resolves once the child has exited: never rejects. */
  done: Promise<RunEnd>
  /** Ends the child; the run is then a failed one with this reason. */
  stop: (reason: 'stopped' | 'timeout') => void
}

export type RunRequest = {
  argv: string[]
  env: Record<string, string>
  cwd: string
  /** The one stdin line. */
  input: string
  pluginName: string
  onActivity: (line: string) => void
  onToolResult: () => void
  /** Once, when the model begins to answer the run's first request. */
  onAnswer: () => void
}

/**
 * Starts one run and reads its stream. A run is finished at its `result` event: the child then has 2 s to exit by itself
 * and is ended (a `-p` run may otherwise stay up to wait for background work the model started), and nothing it writes
 * in that time is the run's any more. A child whose init does not list the mod is ended at once: a member must never run
 * without its guards. So is a child whose stream can no longer be read. An observer that throws is logged and changes
 * nothing about the run. The office enforces the time limit by calling `stop('timeout')`.
 */
export function startRun(sys: Sys, req: RunRequest): RunHandle {
  const child = sys.spawn({ argv: req.argv, cwd: req.cwd, env: req.env, input: req.input })
  const reader = lineReader()
  let state = newRunState()
  let stderr = ''
  let reason: 'stopped' | 'timeout' | undefined
  let answeredAt = 0

  // What the office does with an activity line or a tool result is its own business: a failure there (a pane that is
  // gone) is logged and must not cut the reading of a member's stream short.
  const tell = (observer: () => void): void => {
    try {
      observer()
    } catch (error) {
      sys.log(`run observer failed: ${String(error)}`)
    }
  }

  const done = (async (): Promise<RunEnd> => {
    try {
      for await (const chunk of child.chunks) {
        if (chunk.stream === 'stderr') {
          stderr = (stderr + chunk.text).slice(-2000)
          continue
        }

        for (const event of reader.push(chunk.text)) {
          // The run has its result (PROTOCOL 6). A child that outlives it may start a turn of its own (background work
          // the model started has ended) and close it with a second `result`, which counts its spend from the first one
          // on: taken as the run's, it would put that turn's text and cost in place of the run's own.
          if (state.outcome !== undefined) break

          const before = state

          state = reduceRun(state, event, req.pluginName)

          if (state.activity !== before.activity) tell(() => req.onActivity(state.activity))
          if (state.toolResults !== before.toolResults) tell(() => req.onToolResult())
          if (state.answered && !before.answered) tell(() => req.onAnswer())
          if (state.sawInit && !before.sawInit && !state.modLoaded) child.stop()
          // The run has its result: the child gets 2 s to exit, and is ended at once when the wait itself is cancelled.
          if (state.outcome !== undefined && before.outcome === undefined) {
            void sys.sleep(2000).then(
              () => child.stop(),
              () => child.stop(),
            )
          }

          // The run's own model answered: the clock is read here, at the line's arrival, before the next line is
          // looked at. A clock that does not answer leaves the stamp of the answer before it: the run is read on.
          if (state.answers !== before.answers) answeredAt = await sys.now().catch(() => answeredAt)
        }
      }
    } catch (error) {
      stderr = (stderr + String(error)).slice(-2000)

      // Nobody reads this child's stream any more, so it can be held to neither rule above (the mod, the 2 s after the
      // result): it is ended here, not left to run unwatched until it exits by itself.
      try {
        child.stop()
      } catch {
        // A child that cannot be stopped either: its own exit is all there is left to wait for.
      }
    }

    const end = await child.exit.catch(() => ({ code: null }))

    return { ...finishRun(state, { code: end.code, stderr, reason }), compacted: state.compacted, firstContext: state.firstContext, answeredAt }
  })()

  return {
    done,
    stop: why => {
      reason ??= why
      child.stop()
    },
  }
}
