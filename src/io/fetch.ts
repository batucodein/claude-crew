// The office's own fetch, run: what a base follows, and one fetch of one branch of one repository. Every call is a
// command through `Sys.exec`: no shell, an argument per word. The words, the variables and the reading of git's
// answers are src/core/fetch.ts, where each word of the fetch command has its reason.
//
// Only the office that holds the folder calls anything here. A session that only looks starts no git process for
// this: it draws what the office wrote (`.crew/sync.json`, src/io/refs.ts).
//
// Nothing here may be awaited inside the office's cycle or under its mutex: a fetch runs for up to its time limit,
// and the three short questions in front of it for up to 5 s each.
//
// not run: never on a real system through Crew. The commands were run by hand with git 2.50.1 on macOS, against a
// remote that was a folder on the same disk; nothing was run on Windows and nothing went to a remote on a network.
// Whether a process the engine starts keeps the terminal, and whether the engine's time limit stops git's own
// helpers (ssh, `git-remote-https`) with it, is not known: the limits inside the command and its variables are what
// makes those end.

import { addressSkip, failed, fetchArgv, fetchEnv, followsWords, parseFollows, parseSshConfig, readFetch, readSettings, settingsSkip, settingsWords, skipped, sshOf } from '../core/fetch'
import type { FetchEnd, Follows } from '../core/fetch'
import type { Sys } from '../core/types'

const GIT = 'git'
/** What a short question to git may take. */
const ASK_MS = 5000

/**
 * What a base follows, asked from the owner's repository: one process, 5 s at most. Undefined when git did not
 * answer (it is not there, it took too long, the folder is no repository any more): nothing is known then, and that
 * is not "follows nothing". Never rejects.
 */
export async function followsOf(sys: Sys, source: string, base: string): Promise<Follows | undefined> {
  const out = await sys.exec([GIT, '-C', source, ...followsWords(base)], { timeoutMs: ASK_MS }).catch(() => undefined)

  return out === undefined || out.code !== 0 ? undefined : parseFollows(out.stdout, base)
}

/**
 * One fetch of one base of one repository, with everything that has to be known first. Never rejects.
 *
 * 1. What the base follows is asked (`followsOf`), at every call: the owner may have changed it since the last one.
 * 2. Only a base that follows a branch of a remote is fetched. For any other `end` is undefined: no fetch was made,
 *    and there is nothing to tell.
 * 3. The remote's address is asked with `git remote get-url`, which applies his own rewrites of addresses. An
 *    address that starts a program is not fetched (`skip`).
 * 4. The settings through which a fetch starts a program that no word of the command switches off are asked, each
 *    value with the place it comes from (one `git config --show-scope -z --get-regexp`), and the two variables of
 *    the environment that name git's ssh program are read. No fetch is made (`skip`) where the remote has a `vcs`
 *    setting, where the repository's own config names a credential helper or, for an address that reads `git://`,
 *    a proxy program, where his ssh program is not OpenSSH, and where the repository's own config names an ssh
 *    command that is not a plain one (the owner's own ssh command, of his environment or of his own config, is
 *    kept as it is). A git that does not know the question's switches is too old for the fetch as well (`old`),
 *    and an answer of which the engine handed on only the first part is no answer (`failed`): a setting could
 *    stand in what is missing.
 * 5. The fetch, with the variables that keep git and ssh from asking anybody, stopped by the engine after
 *    `timeoutMs`.
 *
 * So a call is one process for a base that follows nothing, and four for one that is fetched. `follows` is what
 * step 1 learnt (undefined: git did not answer, and `end` is then `failed`).
 */
export async function fetchBase(sys: Sys, input: { source: string; base: string; timeoutMs: number }): Promise<{ follows: Follows | undefined; end: FetchEnd | undefined }> {
  const { source, base, timeoutMs } = input
  const run = (words: string[]): Promise<{ code: number; stdout: string; stderr: string; cut?: true }> => sys.exec([GIT, '-C', source, ...words], { timeoutMs: ASK_MS }).catch((error: unknown) => ({ code: -1, stdout: '', stderr: String(error) }))

  const asked = await run(followsWords(base))
  const follows = asked.code === 0 ? parseFollows(asked.stdout, base) : undefined

  if (follows === undefined) return { follows, end: failed(source, asked) }
  if (follows.kind !== 'remote') return { follows, end: undefined }

  const address = await run(['remote', 'get-url', follows.remote])

  if (address.code !== 0 || address.stdout.trim() === '') return { follows, end: failed(source, address) }

  const program = addressSkip(address.stdout)

  if (program !== undefined) return { follows, end: skipped(source, program) }

  const settings = readSettings(source, await run(settingsWords()))

  if (!Array.isArray(settings)) return { follows, end: settings }

  const starts = settingsSkip(settings, follows.remote, address.stdout)

  if (starts !== undefined) return { follows, end: skipped(source, starts) }

  const ssh = sshOf(await sys.sshEnv().catch(() => ({})), parseSshConfig(settings), source)

  if ('skip' in ssh) return { follows, end: skipped(source, ssh.skip) }

  const out = await sys.exec(fetchArgv(source, follows), { timeoutMs, env: fetchEnv(ssh.command, ssh.behind) }).catch((error: unknown) => ({ code: -1, stdout: '', stderr: String(error), failed: 'start' as const }))

  return { follows, end: readFetch(out, { source, remote: follows.remote, remoteRef: follows.remoteRef, timeoutMs }) }
}
