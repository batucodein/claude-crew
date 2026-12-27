import { describe, expect, test } from 'claude-code/testing'

import { cut, cutName, cutStart, cutText, fold, fullCells, joined, meter, plain, runs, size, spread, whole, widthOf, wrap } from '../src/ui/cells'
import type { Seg } from '../src/ui/cells'

const text = (segs: readonly Seg[]): string => segs.map(seg => seg.text).join('')
const one = (word: string): Seg[] => [{ text: word }]
const WIDTHS = Array.from({ length: 60 }, (_, n) => n)

describe('cutting', () => {
  test('a text that fits stays; what is cut ends in one sign for it, with no space before', () => {
    expect(cutText('checkout', 8)).toBe('checkout')
    expect(cutText('checkout', 7)).toBe('checko…')
    expect(cutText('discount codes', 10)).toBe('discount…')
    expect(cutText('checkout', 1)).toBe('…')
    expect(cutText('checkout', 0)).toBe('')
  })

  test('the end of a path says more than its start', () => {
    expect(cutStart('/code/shop/orders', 10)).toBe('…op/orders')
    expect(cutStart('/code', 10)).toBe('/code')
    expect(cutStart('/code', 0)).toBe('')
  })

  test('a name loses its middle, so that names that begin or end alike are told apart', () => {
    expect(cutName('payments', 8)).toBe('payments')
    expect(['payments-frontend-svc-1', 'payments-frontend-svc-2', 'billing-frontend-svc-1'].map(name => cutName(name, 12))).toEqual(['paymen…svc-1', 'paymen…svc-2', 'billin…svc-1'])
    expect([4, 3, 2, 1, 0].map(width => cutName('payments', width))).toEqual(['pa…s', 'p…s', 'p…', '…', ''])

    for (const width of WIDTHS) expect(widthOf(cutName('payments-frontend-svc-1', width))).toBe(Math.min(23, width))
  })

  test('runs keep their looks, and the sign stands in the last of them', () => {
    const segs: Seg[] = [{ text: 'orders', bold: true }, { text: '  Edit src/a.ts', dim: true }]

    expect(cut(segs, 40)).toEqual(segs)
    expect(cut(segs, 12)).toEqual([{ text: 'orders', bold: true }, { text: '  Edi…', dim: true }])
    expect(text(cut(segs, 6))).toBe('order…')
  })

  test('never wider than asked, at any width', () => {
    for (const width of WIDTHS) {
      expect(cutText('a word and another', width).length).toBeLessThanOrEqual(width)
      expect(size(cut([{ text: 'a word ' }, { text: 'and another', bold: true }], width))).toBeLessThanOrEqual(width)
    }
  })
})

describe('what a line takes in a terminal', () => {
  test('a character of East Asia and a picture take two cells, a mark over another one none', () => {
    for (const [word, cells] of [['orders', 6], ['', 0], ['注文', 4], ['🚀 ship', 7], ['e\u0301', 1], ['👩\u200d💻', 4], ['❤\ufe0f', 2], ['▌ ● ━─…', 7]] as const) expect(widthOf(word)).toBe(cells)
  })

  test('no wide character is cut in half, and nothing gets wider than the room', () => {
    const wide = '注文サービスの再試行を一回追加'

    expect(cutText(wide, 6)).toBe('注文…')
    expect(cutText(wide, 5)).toBe('注文…')
    expect(cutStart(wide, 6)).toBe('…追加')
    expect(wrap(wide, 5)).toEqual(['注文', 'サー', 'ビス', 'の再', '試行', 'を一', '回追', '加'])
    expect(wrap(wide, 1).join('')).toBe(wide)

    for (const width of WIDTHS.slice(1)) for (const word of [wide, '🚀 ship it now 🎉🎉🎉🎉🎉🎉🎉🎉', 'x'.repeat(90)]) {
      expect(size(spread(width, one(word), one('ok')))).toBe(width)
      expect(widthOf(cutText(word, width))).toBeLessThanOrEqual(width)
      expect(widthOf(cutStart(word, width))).toBeLessThanOrEqual(width)
    }
  })

  test('what is no text is not drawn: it would move the cursor, or hide or turn round what stands beside it', () => {
    expect(plain('\n\n  \tta\tb\u0007ell \u001b[31mred\u202e\u200b\nmore')).toBe('ta bell [31mred')
    expect(whole('one\r\n\r\n  two\u2028three\u0000')).toBe('one\ntwo\nthree')
    expect(plain('')).toBe('')
    expect(plain('x'.repeat(3000)).length).toBe(1000)
    expect(plain('x'.repeat(3000), Infinity).length).toBe(3000)
  })
})

describe('one line with something at its end', () => {
  test('is exactly as wide as the room, and the left side is cut before the right one', () => {
    expect(text(spread(24, one('orders'), one('31%')))).toBe('orders               31%')
    expect(text(spread(14, one('orders and more'), one('31%')))).toBe('orders a…  31%')

    for (const width of WIDTHS.slice(1)) expect(size(spread(width, one('orders and more'), one('31%')))).toBe(width)
  })

  test('where the right side would leave nothing it goes as a whole', () => {
    expect(text(spread(5, one('orders'), one('31%')))).toBe('orde…')
    expect(text(spread(6, one('orders'), one('31%')))).toBe('…  31%')
  })
})

describe('breaking', () => {
  test('parts go on in the next line, each line set in by the same cells', () => {
    expect(fold([one('edit'), one('run'), one('push')], 10).map(text)).toEqual(['edit · run', 'push'])
    expect(fold([one('edit'), one('run'), one('push')], 14, 4).map(text)).toEqual(['    edit · run', '    push'])
    expect(fold([one('merge 2×,'), one('web 1×')], 40, 0, { text: ' ' }).map(text)).toEqual(['merge 2×, web 1×'])
    expect(fold([], 40)).toEqual([])
    expect(fold([one('')], 40)).toEqual([])
  })

  test('a part that is wider than a line is cut, and no line is wider than the room', () => {
    for (const width of WIDTHS.slice(3)) for (const line of fold([one('crew/orders/W-3'), one('3 behind origin/main'), one('fetched 09:50')], width, 2)) expect(size(line)).toBeLessThanOrEqual(width)
  })

  test('a text is broken between words, and nothing of it is lost', () => {
    const said = 'Discount codes are validated in checkout.ts; tests pass'

    expect(wrap(said, 20)).toEqual(['Discount codes are', 'validated in', 'checkout.ts; tests', 'pass'])
    expect(wrap('one\n\ntwo', 20)).toEqual(['one', 'two'])
    expect(wrap('abcdefgh', 3)).toEqual(['abc', 'def', 'gh'])
    expect(wrap('', 10)).toEqual([])

    for (const width of WIDTHS.slice(1)) {
      expect(wrap(said, width).join('').replaceAll(' ', '')).toBe(said.replaceAll(' ', ''))
      expect(wrap(said, width).every(line => line.length <= width)).toBe(true)
    }
  })

  test('what stands between parts', () => {
    expect(text(joined([one('idle'), one(''), one('2 behind')]))).toBe('idle · 2 behind')
    expect(joined([])).toEqual([])
  })
})

describe('how full a conversation is', () => {
  test('the bar has the colour of warm or cold, and the percentage stands flush right in five cells', () => {
    expect(meter({ contextPercent: 31, warmth: 'warm' }, 5)).toEqual([{ text: '━━', color: 'claude' }, { text: '───', dim: true }, { text: '  31%' }])
    expect(meter({ contextPercent: 62, warmth: 'cold' }, 5)[0]).toEqual({ text: '━━━', color: '#5f87af' })
    expect(meter({ contextPercent: 5, warmth: '' }, 5)[0]).toEqual({ text: '━' })
    expect(meter({ contextPercent: null, warmth: 'warm' }, 5)).toEqual([])
  })

  test('from 1% there is a cell, and never more than all', () => {
    for (const [percent, cells] of [[0, 0], [1, 1], [9, 1], [29, 1], [30, 2], [50, 3], [89, 4], [90, 5], [100, 5], [140, 5]] as const) expect(fullCells(percent, 5)).toBe(cells)

    for (const percent of [0, 7, 100, 140]) expect(size(meter({ contextPercent: percent, warmth: 'warm' }, 5))).toBe(10)
  })
})

describe('runs of one look', () => {
  test('neighbours that look alike are one; a run without text is none', () => {
    expect(runs([{ text: 'a' }, { text: '' }, { text: 'b' }, { text: 'c', dim: true }, { text: 'd', dim: true }, { text: 'e', dim: false }])).toEqual([{ text: 'ab' }, { text: 'cd', dim: true }, { text: 'e', dim: false }])
  })
})
