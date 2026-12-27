// What a model's word stands for. A member is started with a word (`opus`), and which model that is depends on the Claude
// Code that is installed, on the account and on the company's own settings. So nothing here knows a version: the installed
// Claude Code is asked (src/io/models.ts), and a member's last run says what it got. Pure.

import { effective, launchKey } from './config'
import type { CrewFile, HostFile, ModelName, Runtime } from './types'

/** Words longer than this, and more of them than this, are no list of models. */
const WORD_MOST = 64
const WORDS_MOST = 40
/** A word is what stands behind `--model` and in a picker: one with anything else in it could not be drawn, and the whole pane with it. */
const WORD = /^[!-~]+$/

/**
 * An id as a person reads it: `claude-opus-5-6` → `opus 5.6`, `claude-haiku-5-5-20261001` → `haiku 5.5`,
 * `us.anthropic.claude-sonnet-4-20250514-v1:0` → `sonnet 4`, `claude-3-5-haiku-20241022` → `haiku 3.5`. A window of a
 * million tokens is part of the name (`claude-opus-5-6[1m]` → `opus 5.6 1M`). '' for a text of any other shape.
 */
export function modelName(id: string): string {
  const text = id.trim().toLowerCase()
  const big = /\[1m\]$/.test(text) ? ' 1M' : ''
  // The date behind the version has eight digits, a part of the version one or two.
  const now = /(?:^|[^a-z0-9])claude-([a-z]+)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/.exec(text)
  const old = /(?:^|[^a-z0-9])claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)/.exec(text)

  if (now !== null) return `${now[1]} ${now[2]}${now[3] === undefined ? '' : `.${now[3]}`}${big}`
  if (old !== null) return `${old[3]} ${old[1]}${old[2] === undefined ? '' : `.${old[2]}`}${big}`

  return ''
}

function rec(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

/**
 * The models in Claude Code's answer to the question of src/io/models.ts, in its own order. A row is `{ value, resolvedModel,
 * description }`: the word, the id it stands for, and a text that begins with the name (`Opus 5.6 · …`), which is read only
 * where there is no id. The answer also names the account: nothing but the models is taken out of it. Undefined for an
 * answer that has no list.
 */
export function modelsFrom(stdout: string): ModelName[] | undefined {
  for (const line of stdout.split('\n')) {
    let event: Record<string, unknown> | undefined

    try {
      event = rec(JSON.parse(line))
    } catch {
      continue
    }

    const models = event?.type === 'control_response' ? rec(rec(event.response)?.response)?.models : undefined

    if (!Array.isArray(models)) continue

    const names = models.slice(0, WORDS_MOST).flatMap((one): ModelName[] => {
      const row = rec(one)
      const word = typeof row?.value === 'string' ? row.value.trim() : ''
      const said = typeof row?.description === 'string' ? /\b(opus|sonnet|haiku|fable) (\d+(?:\.\d+)?)\b/i.exec(row.description) : null
      const name = (typeof row?.resolvedModel === 'string' ? modelName(row.resolvedModel) : '') || (said === null ? '' : `${said[1]?.toLowerCase()} ${said[2]}`)

      return word.length > WORD_MOST || !WORD.test(word) || name === '' ? [] : [{ word, name, listed: true }]
    })

    return names.length === 0 ? undefined : names
  }

  return undefined
}

/**
 * What the words stand for now: Claude Code's own answer, and over it what a member's last run got, where that run is
 * newer (Claude Code may have been updated since it was asked) and had the settings the member has now.
 */
export function modelNames(crew: CrewFile, host: Pick<HostFile, 'seats'>, asked: Runtime['models']): ModelName[] {
  const names = new Map((asked?.names ?? []).map(one => [one.word, one] as const))
  const since = new Map<string, number>()

  for (const member of crew.members) {
    const settings = effective(crew, member)
    const stats = host.seats[member.name]
    const word = settings.model === null || settings.model.trim() === '' ? 'default' : settings.model.trim()
    const name = modelName(stats?.model ?? '')
    const at = stats?.lastRequestAt ?? 0

    if (stats === undefined || name === '' || at <= Math.max(asked?.at ?? 0, since.get(word) ?? 0) || stats.launchKey !== launchKey(settings)) continue
    // A word that is an id already names itself.
    if (modelName(word) !== '') continue

    names.set(word, { word, name, listed: names.get(word)?.listed === true })
    since.set(word, at)
  }

  return [...names.values()]
}

/** A model's word as a line shows it: `opus` → `opus 5.6`, an id by its name, and the word itself while nobody knows more. */
export function modelShown(word: string, names: readonly ModelName[]): string {
  return names.find(one => one.word === word)?.name ?? (modelName(word) || word)
}
