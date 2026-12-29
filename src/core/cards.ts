// Cards: the few lines a seat publishes about itself. A card is all that colleagues and the manager know about a seat,
// and its text is put into other sessions' prompts, so every field is one line and capped. Pure.

import { isSub } from './circles'
import { teamOf } from './config'
import { clip, parseJson } from './text'
import { MANAGER } from './types'
import type { Card, CrewFile } from './types'

const MAX_PURPOSE = 200
const MAX_STACK = 240
const MAX_ITEMS = 12
const MAX_ITEM = 160

/** The list fields in the order they are rendered: the card's key, the tool input's key, the section label. */
const LISTS = [
  { key: 'owns', input: 'owns', label: 'owns' },
  { key: 'provides', input: 'provides', label: 'provides' },
  { key: 'consumes', input: 'consumes', label: 'consumes' },
  { key: 'askMe', input: 'ask_me', label: 'ask me' },
] as const

// Card text always sits after a prefix of our own (`name — `, `stack: `, `- `). Kept on one line, it can never start a
// line of a prompt and pass for a frame header (`#m4 order from manager`) or a section of its own.
function oneLine(text: string): string {
  return text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
}

// `clip` counts UTF-16 units; a cut in the middle of a two-unit character (an emoji) would leave half of it behind.
function cut(text: string, max: number): string {
  return clip(text, max).replace(/\s*[\ud800-\udbff](?= …$)/, '')
}

// Models type a stack as one line or as a list of names; both are one line here. undefined = neither.
function stackOf(value: unknown): string | undefined {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return oneLine(value)
  if (!Array.isArray(value) || value.some(part => typeof part !== 'string')) return undefined

  return (value as string[])
    .map(oneLine)
    .filter(part => part !== '')
    .join(', ')
}

// A list field: an array of strings, or one string with an item per line. Bullets a model typed are dropped (the
// renderer adds its own), then blanks and repeats, then everything above the caps. undefined = neither shape.
function listOf(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return []

  const raw: unknown[] | undefined = typeof value === 'string' ? value.split('\n') : Array.isArray(value) ? value : undefined

  if (raw === undefined) return undefined

  const items: string[] = []

  for (const entry of raw) {
    if (typeof entry !== 'string') return undefined

    const item = oneLine(entry).replace(/^(?:[-*•](?:\s+|$))+/, '')

    if (item !== '' && !items.includes(item)) items.push(item)
  }

  return items.slice(0, MAX_ITEMS).map(item => cut(item, MAX_ITEM))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function tooLong(field: string, text: string, max: number): string {
  return `${field} is ${text.length} chars; keep it within ${max}.`
}

/**
 * A card from tool input `{ purpose, stack?, owns?, provides?, consumes?, ask_me? }`. Lists are cut to 12 items of 160
 * chars without a word. Purpose (required, 200 chars) and stack (240: the stack, how the service is started and on
 * which port) are refused when too long: purpose is the line every colleague reads in the directory, and a sentence
 * cut in half there would stay cut.
 */
export function normalizeCard(input: Record<string, unknown>, who: { name: string; kind: 'service' | 'custom' }, now: number): { card: Card } | { error: string } {
  const purpose = typeof input.purpose === 'string' ? oneLine(input.purpose) : ''

  if (purpose === '') return { error: 'purpose is required: one sentence on what this seat does.' }
  if (purpose.length > MAX_PURPOSE) return { error: tooLong('purpose', purpose, MAX_PURPOSE) }

  const stack = stackOf(input.stack)

  if (stack === undefined) return { error: 'stack must be one line of text.' }
  if (stack.length > MAX_STACK) return { error: tooLong('stack', stack, MAX_STACK) }

  const lists: Record<(typeof LISTS)[number]['key'], string[]> = { owns: [], provides: [], consumes: [], askMe: [] }

  for (const field of LISTS) {
    // `askMe` is the card's own spelling; taking it too lets a stored card be handed back in.
    const items = listOf(input[field.input] ?? input[field.key])

    if (items === undefined) return { error: `${field.input} must be a list of short strings.` }

    lists[field.key] = items
  }

  return { card: { name: who.name, kind: who.kind, purpose, stack, ...lists, updatedAt: now } }
}

/**
 * The card in the text of `cards/<seat>.json`; undefined when the text is missing, is not JSON, or has no name or
 * purpose. Never refuses on size: a file edited by hand is cut to the caps, and a wrongly typed field takes its default.
 */
export function parseCard(text: string | undefined): Card | undefined {
  const raw = parseJson<unknown>(text)

  if (!isRecord(raw)) return undefined

  const name = typeof raw.name === 'string' ? oneLine(raw.name) : ''
  const purpose = typeof raw.purpose === 'string' ? oneLine(raw.purpose) : ''

  if (name === '' || purpose === '') return undefined

  return {
    name,
    kind: raw.kind === 'custom' ? 'custom' : 'service',
    purpose: cut(purpose, MAX_PURPOSE),
    stack: cut(stackOf(raw.stack) ?? '', MAX_STACK),
    owns: listOf(raw.owns) ?? [],
    provides: listOf(raw.provides) ?? [],
    consumes: listOf(raw.consumes) ?? [],
    askMe: listOf(raw.askMe) ?? [],
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  }
}

/**
 * The text colleagues and the manager read: the name and purpose line, then `stack: …` on one line and the `owns:`,
 * `provides:`, `consumes:`, `ask me:` sections that have entries, as `- item` lines. No markdown headings, no blank
 * lines, no trailing newline.
 */
export function renderCard(card: Card): string {
  const lines = [cardLine(card.name, card)]

  if (card.stack !== '') lines.push(`stack: ${card.stack}`)

  for (const field of LISTS) {
    const items = card[field.key]

    if (items.length > 0) lines.push(`${field.label}:`, ...items.map(item => `- ${item}`))
  }

  return lines.join('\n')
}

/** `orders — handles checkout and order state` or `orders — (no card yet)`. */
export function cardLine(name: string, card: Card | undefined): string {
  return `${name} — ${card === undefined || card.purpose === '' ? '(no card yet)' : card.purpose}`
}

/** One `cardLine` per member of the product's team in roster order, then `manager — plans and coordinates`. A submanager without a card is told by what it is: it writes none before its first work. */
export function directoryText(crew: CrewFile, cards: Record<string, Card>): string {
  // `constructor` is a valid seat name and every plain object answers to it, so only own keys count as cards.
  const lines = teamOf(crew).map(({ name }) => {
    const card = Object.hasOwn(cards, name) ? cards[name] : undefined

    return card === undefined && isSub(crew, name) ? `${name} — submanager` : cardLine(name, card)
  })

  return [...lines, `${MANAGER} — plans and coordinates`].join('\n')
}
