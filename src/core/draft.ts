// A crew tool call's input as a draft. Pure. Shared by the office (the manager's send) and the member side.

import type { Draft, Kind } from './types'

const KINDS: readonly Kind[] = ['order', 'report', 'ask', 'reply', 'tell', 'escalate', 'bounce', 'nudge', 'notice']

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function list(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string' && one.trim() !== '').map(one => one.trim()) : undefined
}

/**
 * What the model handed the send tool, as a draft from `from`. Only fields of the right type are taken; an id typed with
 * its `#` loses it. An unknown kind is kept as an empty kind, which validation refuses with the list of kinds.
 */
export function draftOf(from: string, input: Record<string, unknown>): Draft {
  const kind = KINDS.find(one => one === input.kind) ?? ('' as Kind)
  const draft: Draft = { from, kind, text: typeof input.text === 'string' ? input.text.trim() : '' }
  const to = text(input.to)
  const re = text(input.re)
  const work = text(input.work)
  const colleague = text(input.colleague)
  const attach = list(input.attach)
  const withCards = list(input.with)

  if (to !== undefined) draft.to = to
  if (re !== undefined) draft.re = re.replace(/^#/, '')
  if (work !== undefined) draft.work = work
  if (colleague !== undefined) draft.colleague = colleague
  if (input.status === 'done' || input.status === 'blocked' || input.status === 'partial') draft.status = input.status
  if (input.category === 'architecture' || input.category === 'contract' || input.category === 'blocked' || input.category === 'scope') draft.category = input.category
  if (input.force === true) draft.force = true
  if (attach !== undefined && attach.length > 0) draft.attach = attach
  if (withCards !== undefined && withCards.length > 0) draft.with = withCards

  return draft
}
