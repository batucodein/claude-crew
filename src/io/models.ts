// Which models the installed Claude Code knows, and which one each word stands for (`opus` → `claude-opus-5-6`). One
// question to the program itself, the one its own SDK opens a session with. No prompt is sent, so no model is asked and
// nothing is spent; it takes about half a second.

import { modelsFrom } from '../core/models'
import type { ModelName, Sys } from '../core/types'

const QUESTION = `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`

/**
 * With no settings at all, and without servers. The user's own may make a word stand for another model than it does for a
 * member, which is started without them (`launchArgv` in src/core/config.ts); those of the folder could run a hook of theirs.
 */
const FLAGS: readonly string[] = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--setting-sources',
  '',
  '--strict-mcp-config',
  '--no-chrome',
]

/**
 * `cwd`: any folder that is there. Undefined when the program did not answer, or not with a list: an
 * older one may not know the question. The answer holds the name of the account too, so no word of it goes into a log.
 */
export async function askModels(sys: Sys, claude: string[], cwd: string): Promise<ModelName[] | undefined> {
  const out = await sys.exec([...claude, ...FLAGS], { cwd, stdin: QUESTION, timeoutMs: 20_000 })

  return out.code === 0 ? modelsFrom(out.stdout) : undefined
}
