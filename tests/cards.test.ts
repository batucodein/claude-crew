import { describe, expect, test } from 'claude-code/testing'

import { cardLine, directoryText, normalizeCard, parseCard, renderCard } from '../src/core/cards'
import { newCrew } from '../src/core/config'
import type { Card, CrewFile, Member } from '../src/core/types'

const WHO = { name: 'orders', kind: 'service' } as const
const NOW = Date.UTC(2026, 10, 10, 9, 0)

function member(name: string, kind: 'service' | 'custom' = 'service'): Member {
  return { name, kind, root: `/code/${name}`, sessionId: `s-${name}`, tag: name.slice(0, 2), hiredAt: NOW, started: false, paused: false, settings: {} }
}

function crewOf(...members: Member[]): CrewFile {
  return { ...newCrew('shop', 's-manager', NOW), members }
}

function cardOf(input: Record<string, unknown>, who: { name: string; kind: 'service' | 'custom' } = WHO): Card {
  const made = normalizeCard(input, who, NOW)

  if ('error' in made) throw new Error(made.error)

  return made.card
}

function errorOf(input: Record<string, unknown>): string {
  const made = normalizeCard(input, WHO, NOW)

  return 'error' in made ? made.error : ''
}

describe('normalizeCard', () => {
  test('a full card', () => {
    const input = {
      purpose: '  handles checkout and order state  ',
      stack: ' Go 1.23, Postgres ',
      owns: ['src/orders', ' migrations/ '],
      provides: ['POST /orders', 'event order.created'],
      consumes: ['payments: POST /charges'],
      ask_me: ['order states', 'refund rules'],
    }

    expect(normalizeCard(input, WHO, NOW)).toEqual({
      card: {
        name: 'orders',
        kind: 'service',
        purpose: 'handles checkout and order state',
        stack: 'Go 1.23, Postgres',
        owns: ['src/orders', 'migrations/'],
        provides: ['POST /orders', 'event order.created'],
        consumes: ['payments: POST /charges'],
        askMe: ['order states', 'refund rules'],
        updatedAt: NOW,
      },
    })
  })

  test('purpose alone is enough; name, kind and time come from the caller', () => {
    expect(cardOf({ purpose: 'writes release notes' }, { name: 'scribe', kind: 'custom' })).toEqual({
      name: 'scribe',
      kind: 'custom',
      purpose: 'writes release notes',
      stack: '',
      owns: [],
      provides: [],
      consumes: [],
      askMe: [],
      updatedAt: NOW,
    })
  })

  test('name and kind in the input are ignored', () => {
    const card = cardOf({ purpose: 'p', name: 'payments', kind: 'custom', updatedAt: 1, extra: true })

    expect(card.name).toBe('orders')
    expect(card.kind).toBe('service')
    expect(card.updatedAt).toBe(NOW)
    expect(Object.keys(card).sort()).toEqual(['askMe', 'consumes', 'kind', 'name', 'owns', 'provides', 'purpose', 'stack', 'updatedAt'])
  })

  test('a missing purpose is refused', () => {
    const reason = 'purpose is required: one sentence on what this seat does.'

    expect(errorOf({})).toBe(reason)
    expect(errorOf({ purpose: '' })).toBe(reason)
    expect(errorOf({ purpose: ' \n\t ' })).toBe(reason)
    expect(errorOf({ purpose: 42 })).toBe(reason)
    expect(errorOf({ purpose: null })).toBe(reason)
    expect(errorOf({ purpose: ['handles orders'] })).toBe(reason)
    expect(errorOf({ stack: 'Go', owns: ['src'] })).toBe(reason)
  })

  test('purpose is refused above 200 chars, counted after trimming', () => {
    expect(cardOf({ purpose: 'x'.repeat(200) }).purpose.length).toBe(200)
    expect(cardOf({ purpose: `  ${'x'.repeat(200)}  ` }).purpose.length).toBe(200)
    expect(errorOf({ purpose: 'x'.repeat(201) })).toBe('purpose is 201 chars; keep it within 200.')
  })

  test('stack is refused above 240 chars or when it is not text', () => {
    expect(cardOf({ purpose: 'p', stack: 'x'.repeat(240) }).stack.length).toBe(240)
    expect(errorOf({ purpose: 'p', stack: 'x'.repeat(241) })).toBe('stack is 241 chars; keep it within 240.')
    // What a hire is asked for (the stack, how the service is started, on which port) fits: the three hires of a real
    // run wrote 133, 134 and 200 chars, and under a cap of 120 none of their cards was saved at the first try.
    expect(cardOf({ purpose: 'p', stack: 'Node.js (CommonJS, no deps). Start with `npm start`; HTTP on ORDERS_PORT, default 4002. Env CATALOG_URL (default http://localhost:4001), PAYMENTS_URL (default http://localhost:4003). Tests: `npm test`.' }).stack).toStartWith('Node.js')
    expect(errorOf({ purpose: 'p', stack: 7 })).toBe('stack must be one line of text.')
    expect(errorOf({ purpose: 'p', stack: { lang: 'Go' } })).toBe('stack must be one line of text.')
    expect(errorOf({ purpose: 'p', stack: ['Go', 1.23] })).toBe('stack must be one line of text.')
  })

  test('stack typed as a list becomes one line', () => {
    expect(cardOf({ purpose: 'p', stack: ['Go', ' Postgres ', '', 'Redis'] }).stack).toBe('Go, Postgres, Redis')
    expect(cardOf({ purpose: 'p', stack: null }).stack).toBe('')
    expect(cardOf({ purpose: 'p', stack: '   ' }).stack).toBe('')
    expect(errorOf({ purpose: 'p', stack: Array.from({ length: 50 }, () => 'lang') })).toBe('stack is 298 chars; keep it within 240.')
  })

  test('a list that is not a list of strings is refused, named as the tool names it', () => {
    expect(errorOf({ purpose: 'p', owns: 5 })).toBe('owns must be a list of short strings.')
    expect(errorOf({ purpose: 'p', owns: { a: 1 } })).toBe('owns must be a list of short strings.')
    expect(errorOf({ purpose: 'p', provides: ['POST /orders', 8080] })).toBe('provides must be a list of short strings.')
    expect(errorOf({ purpose: 'p', consumes: [['payments']] })).toBe('consumes must be a list of short strings.')
    expect(errorOf({ purpose: 'p', ask_me: true })).toBe('ask_me must be a list of short strings.')
  })

  test('the first failing field is the one reported', () => {
    expect(errorOf({ purpose: '', stack: 7, owns: 5 })).toBe('purpose is required: one sentence on what this seat does.')
    expect(errorOf({ purpose: 'p', stack: 7, owns: 5 })).toBe('stack must be one line of text.')
    expect(errorOf({ purpose: 'p', owns: 5, ask_me: 5 })).toBe('owns must be a list of short strings.')
  })

  test('lists are cut to 12 items', () => {
    const many = Array.from({ length: 20 }, (_, i) => `item ${i + 1}`)
    const card = cardOf({ purpose: 'p', owns: many, ask_me: many.slice(0, 12) })

    expect(card.owns).toEqual(many.slice(0, 12))
    expect(card.askMe).toHaveLength(12)
  })

  test('items are cut to 160 chars', () => {
    const card = cardOf({ purpose: 'p', provides: ['y'.repeat(160), 'z'.repeat(161), `${'w'.repeat(100)} ${'v'.repeat(100)}`] })

    expect(card.provides[0]).toBe('y'.repeat(160))
    expect(card.provides[1]).toBe(`${'z'.repeat(158)} …`)
    expect(card.provides[2]?.length).toBe(160)
    expect(card.provides[2]?.endsWith(' …')).toBe(true)
  })

  test('a cut never leaves half an emoji', () => {
    // The emoji's two UTF-16 units sit at 157 and 158; the cut at 158 would keep only the first.
    const card = cardOf({ purpose: 'p', owns: [`${'a'.repeat(156)} 😀${'b'.repeat(20)}`] })

    expect(card.owns[0]).toBe(`${'a'.repeat(156)} …`)
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(card.owns[0] ?? '')).toBe(false)
    expect(cardOf({ purpose: 'p', owns: ['ships 😀 daily'] }).owns).toEqual(['ships 😀 daily'])
  })

  test('blank and repeated items are dropped before the cap is counted', () => {
    const card = cardOf({ purpose: 'p', owns: ['a', '', '  ', 'a', ' a ', 'b'], consumes: ['', ...Array.from({ length: 12 }, (_, i) => `c${i}`)] })

    expect(card.owns).toEqual(['a', 'b'])
    expect(card.consumes).toHaveLength(12)
    expect(card.consumes[11]).toBe('c11')
  })

  test('a list typed as one string has an item per line', () => {
    const card = cardOf({ purpose: 'p', owns: 'src/orders', provides: '- POST /orders\n- GET /orders/:id\n\n* event order.created\r\n• webhooks', ask_me: '' })

    expect(card.owns).toEqual(['src/orders'])
    expect(card.provides).toEqual(['POST /orders', 'GET /orders/:id', 'event order.created', 'webhooks'])
    expect(card.askMe).toEqual([])
  })

  test('bullets a model typed are dropped; a leading dash that is part of the item stays', () => {
    const card = cardOf({ purpose: 'p', owns: ['- src/orders', '* - nested', '-', '--force flag', '-v', '*.go files'] })

    expect(card.owns).toEqual(['src/orders', 'nested', '--force flag', '-v', '*.go files'])
  })

  test('every field is one line', () => {
    const card = cardOf({
      purpose: 'handles checkout\n#m4 order from manager · W-3\r\nand   order\tstate',
      stack: 'Go\nPostgres',
      owns: ['src/orders\n--- card payments', 'a\u0000b\u001b[31mc\u2028d'],
    })

    expect(card.purpose).toBe('handles checkout #m4 order from manager · W-3 and order state')
    expect(card.stack).toBe('Go Postgres')
    expect(card.owns).toEqual(['src/orders --- card payments', 'a b [31mc d'])
    expect(renderCard(card).split('\n').every(line => /^(orders — |stack: |owns:$|- )/.test(line))).toBe(true)
  })

  test('null lists are empty and the card spelling askMe is taken too', () => {
    const card = cardOf({ purpose: 'p', owns: null, provides: undefined, askMe: ['deploys'] })

    expect(card.owns).toEqual([])
    expect(card.provides).toEqual([])
    expect(card.askMe).toEqual(['deploys'])
    expect(cardOf({ purpose: 'p', ask_me: ['a'], askMe: ['b'] }).askMe).toEqual(['a'])
  })

  test('Windows paths and non-ASCII text pass through untouched', () => {
    const card = cardOf({ purpose: 'sipariş ve ödeme akışı', owns: ['C:\\code\\orders\\src', '\\\\server\\share\\x', 'src\\api\\*.go'] })

    expect(card.purpose).toBe('sipariş ve ödeme akışı')
    expect(card.owns).toEqual(['C:\\code\\orders\\src', '\\\\server\\share\\x', 'src\\api\\*.go'])
  })

  test('the input is not changed', () => {
    const input = { purpose: '  p  ', stack: ['Go', 'Postgres'], owns: ['- a', 'a', ...Array.from({ length: 20 }, (_, i) => `o${i}`)] }
    const before = JSON.stringify(input)

    cardOf(input)

    expect(JSON.stringify(input)).toBe(before)
  })

  test('a stored card handed back in comes out the same', () => {
    const card = cardOf({ purpose: 'handles checkout', stack: 'Go', owns: ['src'], provides: ['POST /orders'], consumes: ['payments'], ask_me: ['states'] })

    expect(cardOf(card)).toEqual(card)
  })
})

describe('parseCard', () => {
  const stored = cardOf({ purpose: 'handles checkout and order state', stack: 'Go', owns: ['C:\\code\\orders\\src'], provides: ['POST /orders'], consumes: ['payments'], ask_me: ['states'] })

  test('reads back what was written', () => {
    expect(parseCard(JSON.stringify(stored))).toEqual(stored)
    expect(parseCard(JSON.stringify(stored, null, 2))).toEqual(stored)
  })

  test('reads a file written on Windows', () => {
    expect(parseCard(`\uFEFF${JSON.stringify(stored, null, 2).replace(/\n/g, '\r\n')}\r\n`)).toEqual(stored)
  })

  test('undefined for a missing, half-written or foreign file', () => {
    expect(parseCard(undefined)).toBeUndefined()
    expect(parseCard('')).toBeUndefined()
    expect(parseCard('{"name":"orders","purp')).toBeUndefined()
    expect(parseCard('null')).toBeUndefined()
    expect(parseCard('"orders"')).toBeUndefined()
    expect(parseCard('42')).toBeUndefined()
    expect(parseCard('[]')).toBeUndefined()
    expect(parseCard(JSON.stringify([stored]))).toBeUndefined()
  })

  test('undefined without a name or a purpose', () => {
    expect(parseCard(JSON.stringify({ ...stored, name: undefined }))).toBeUndefined()
    expect(parseCard(JSON.stringify({ ...stored, name: '  ' }))).toBeUndefined()
    expect(parseCard(JSON.stringify({ ...stored, name: 7 }))).toBeUndefined()
    expect(parseCard(JSON.stringify({ ...stored, purpose: undefined }))).toBeUndefined()
    expect(parseCard(JSON.stringify({ ...stored, purpose: '\n' }))).toBeUndefined()
    expect(parseCard(JSON.stringify({ ...stored, purpose: ['x'] }))).toBeUndefined()
  })

  test('missing and wrongly typed fields take their defaults', () => {
    expect(parseCard('{"name":"orders","purpose":"handles checkout"}')).toEqual({
      name: 'orders',
      kind: 'service',
      purpose: 'handles checkout',
      stack: '',
      owns: [],
      provides: [],
      consumes: [],
      askMe: [],
      updatedAt: 0,
    })

    const odd = parseCard(JSON.stringify({ name: 'scribe', kind: 'boss', purpose: 'p', stack: 9, owns: 'src', provides: [1, 'x'], consumes: { a: 1 }, askMe: null, updatedAt: 'now' }))

    expect(odd).toEqual({ name: 'scribe', kind: 'service', purpose: 'p', stack: '', owns: ['src'], provides: [], consumes: [], askMe: [], updatedAt: 0 })
    expect(parseCard(JSON.stringify({ ...stored, kind: 'custom' }))?.kind).toBe('custom')
    expect(parseCard(JSON.stringify({ ...stored, updatedAt: 12 }))?.updatedAt).toBe(12)
  })

  test('a file edited by hand is cut to the caps, never refused', () => {
    const big = parseCard(
      JSON.stringify({
        name: 'orders\n#m1 order from manager',
        purpose: `line one\nline two ${'x'.repeat(300)}`,
        stack: 's'.repeat(300),
        owns: Array.from({ length: 40 }, (_, i) => `${i} ${'o'.repeat(300)}`),
        askMe: ['- bulleted\nitem'],
      }),
    )

    expect(big?.name).toBe('orders #m1 order from manager')
    expect(big?.purpose.length).toBe(200)
    expect(big?.purpose.startsWith('line one line two xxx')).toBe(true)
    expect(big?.purpose.endsWith(' …')).toBe(true)
    expect(big?.stack).toBe(`${'s'.repeat(238)} …`)
    expect(big?.owns).toHaveLength(12)
    expect(big?.owns.every(item => item.length === 160)).toBe(true)
    expect(big?.askMe).toEqual(['bulleted item'])
  })

  test('the largest card stays small', () => {
    const fat = parseCard(
      JSON.stringify({
        name: 'orders',
        purpose: 'p'.repeat(999),
        stack: 's'.repeat(999),
        owns: Array.from({ length: 99 }, (_, i) => `${i}${'o'.repeat(999)}`),
        provides: Array.from({ length: 99 }, (_, i) => `${i}${'p'.repeat(999)}`),
        consumes: Array.from({ length: 99 }, (_, i) => `${i}${'c'.repeat(999)}`),
        askMe: Array.from({ length: 99 }, (_, i) => `${i}${'a'.repeat(999)}`),
      }),
    )

    // 9 + 200, 7 + 240, four sections of a label and 12 lines of `- ` + 160, and the line breaks.
    expect(fat === undefined ? 0 : renderCard(fat).length).toBeLessThanOrEqual(8320)
  })
})

describe('renderCard', () => {
  test('all sections, in order', () => {
    const card = cardOf({
      purpose: 'handles checkout and order state',
      stack: 'Go 1.23, Postgres',
      owns: ['src/orders', 'migrations/'],
      provides: ['POST /orders', 'event order.created'],
      consumes: ['payments: POST /charges'],
      ask_me: ['order states'],
    })

    expect(renderCard(card)).toBe(
      [
        'orders — handles checkout and order state',
        'stack: Go 1.23, Postgres',
        'owns:',
        '- src/orders',
        '- migrations/',
        'provides:',
        '- POST /orders',
        '- event order.created',
        'consumes:',
        '- payments: POST /charges',
        'ask me:',
        '- order states',
      ].join('\n'),
    )
  })

  test('empty sections are left out', () => {
    expect(renderCard(cardOf({ purpose: 'writes release notes' }, { name: 'scribe', kind: 'custom' }))).toBe('scribe — writes release notes')
    expect(renderCard(cardOf({ purpose: 'p', ask_me: ['deploys'] }))).toBe('orders — p\nask me:\n- deploys')
    expect(renderCard(cardOf({ purpose: 'p', stack: 'Go', consumes: ['payments'] }))).toBe('orders — p\nstack: Go\nconsumes:\n- payments')
  })

  test('no markdown headings, blank lines or trailing newline', () => {
    const text = renderCard(cardOf({ purpose: 'p', stack: 'Go', owns: ['# not a heading', 'b'], provides: ['c'], consumes: ['d'], ask_me: ['e'] }))

    expect(text.split('\n').some(line => line.startsWith('#'))).toBe(false)
    expect(text.includes('\n\n')).toBe(false)
    expect(text.endsWith('\n')).toBe(false)
    expect(text.startsWith('orders — ')).toBe(true)
  })

  test('Windows paths are rendered as written', () => {
    expect(renderCard(cardOf({ purpose: 'p', owns: ['C:\\code\\orders\\src'] }))).toBe('orders — p\nowns:\n- C:\\code\\orders\\src')
  })

  test('the card is not changed', () => {
    const card = cardOf({ purpose: 'p', owns: ['a', 'b'] })
    const before = JSON.stringify(card)

    renderCard(card)

    expect(JSON.stringify(card)).toBe(before)
  })
})

describe('cardLine and directoryText', () => {
  const orders = cardOf({ purpose: 'handles checkout and order state' })
  const scribe = cardOf({ purpose: 'writes release notes' }, { name: 'scribe', kind: 'custom' })

  test('a line per seat', () => {
    expect(cardLine('orders', orders)).toBe('orders — handles checkout and order state')
    expect(cardLine('orders', undefined)).toBe('orders — (no card yet)')
    expect(cardLine('orders', { ...orders, purpose: '' })).toBe('orders — (no card yet)')
  })

  test('the line carries the name it was asked for', () => {
    expect(cardLine('orders-2', orders)).toBe('orders-2 — handles checkout and order state')
  })

  test('members in roster order, then the manager', () => {
    const crew = crewOf(member('payments'), member('orders'), member('scribe', 'custom'))

    expect(directoryText(crew, { orders, scribe })).toBe(
      ['payments — (no card yet)', 'orders — handles checkout and order state', 'scribe — writes release notes', 'manager — plans and coordinates'].join('\n'),
    )
  })

  test('a submanager without a card is told by what it is; with one its own words stand there, like everybody’s', () => {
    const crew: CrewFile = { ...crewOf(member('orders'), member('billing', 'custom'), member('scribe', 'custom')), modules: { billing: ['orders'], stock: [] } }

    expect(directoryText(crew, {})).toBe('orders — (no card yet)\nbilling — submanager\nscribe — (no card yet)\nmanager — plans and coordinates')
    expect(directoryText(crew, { billing: cardOf({ purpose: 'leads payments and invoices' }, { name: 'billing', kind: 'custom' }) })).toContain('\nbilling — leads payments and invoices\n')
  })

  test('a crew without members is the manager alone', () => {
    expect(directoryText(crewOf(), {})).toBe('manager — plans and coordinates')
    expect(directoryText(crewOf(), { orders })).toBe('manager — plans and coordinates')
  })

  test('cards of seats that are not members are left out', () => {
    expect(directoryText(crewOf(member('orders')), { orders, scribe })).toBe('orders — handles checkout and order state\nmanager — plans and coordinates')
  })

  test('a seat named like a built-in property has no card until it writes one', () => {
    const crew = crewOf(member('constructor'), member('tostring'))

    expect(directoryText(crew, {})).toBe('constructor — (no card yet)\ntostring — (no card yet)\nmanager — plans and coordinates')
    expect(directoryText(crew, { constructor: { ...orders, name: 'constructor' } })).toBe(
      'constructor — handles checkout and order state\ntostring — (no card yet)\nmanager — plans and coordinates',
    )
  })

  test('the crew and the cards are not changed', () => {
    const crew = crewOf(member('orders'), member('payments'))
    const cards = { orders }
    const before = JSON.stringify([crew, cards])

    directoryText(crew, cards)

    expect(JSON.stringify([crew, cards])).toBe(before)
  })
})
