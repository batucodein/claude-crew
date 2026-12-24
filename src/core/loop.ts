// A loop of a session's own for work that must not be cut off. Esc in the prompt ends every call to the engine that a typed
// command or a tool call began, also those another part of Crew makes for it (measured with Claude Code 2.1.358). Work in a
// loop that began with the session goes on: whoever asked for it only waits.

/** Runs work in that loop and answers what it answers. One after the other, in the order they came. */
export type OwnLoop = <T>(work: () => Promise<T>) => Promise<T>

/** Starts such a loop. It belongs to whoever calls this, so it is called where a session begins, never in a command. */
export function ownLoop(): OwnLoop {
  const jobs: (() => Promise<unknown>)[] = []
  let wake = (): void => undefined

  void (async () => {
    for (;;) {
      for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) await job()

      await new Promise<void>(resolve => {
        wake = resolve
      })
    }
  })()

  return work =>
    new Promise((resolve, reject) => {
      jobs.push(() => work().then(resolve, reject))
      wake()
    })
}
