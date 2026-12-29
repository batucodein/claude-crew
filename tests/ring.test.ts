import { describe, expect, test } from 'claude-code/testing'

import { heirsOf, ringIn } from '../src/ui/ring'

const LIST = ['tab:team', 'seat:manager', 'seat:orders', 'seat:payments', 'hire']
const CARD = ['tab:team', 'seat:payments', 'raise:payments', 'card-open:payments', 'seat:manager', 'seat:orders', 'hire']

describe('where the keyboard belongs after a drawing', () => {
  test('on the same button, wherever that stands now; `at` stays the place the engine has it on', () => {
    expect(ringIn({ key: 'seat:orders', at: 2 }, CARD)).toEqual({ key: 'seat:orders', at: 2 })
    expect(ringIn({ key: 'seat:orders', at: 5 }, LIST)).toEqual({ key: 'seat:orders', at: 5 })
  })

  test('a button under a row that is gone leads to that row, open or closed, and never to another seat', () => {
    const second = ['tab:team', 'seat:refunds', 'raise:refunds', 'card-open:refunds', 'seat:orders', 'seat:payments:open', 'title:seat:payments']

    // One seat was raised, another one that needs the boss stands where it stood.
    for (const key of ['raise:payments', 'card-open:payments', 'card-state:payments']) expect(ringIn({ key, at: 2 }, second)?.key).toBe('seat:payments:open')
    expect(ringIn({ key: 'raise:payments', at: 2 }, LIST)?.key).toBe('seat:payments')
  })

  test('a button of the details that is gone leads to the name at their top, and where they are closed to the row', () => {
    const details = ['seat:orders:open', 'title:seat:orders', 'state:orders', 'stop:orders', 'open:orders', 'nosync:orders', 'clear:orders']

    for (const key of ['title-raise:orders', 'may:orders', 'refused:orders', 'limit:orders:3', 'cancel:orders', 'field:limit:orders']) expect(ringIn({ key, at: 4 }, details)?.key).toBe('title:seat:orders')
    // The other one of the pair does the opposite of what was pressed.
    expect(ringIn({ key: 'sync:orders', at: 5 }, details)?.key).toBe('nosync:orders')
    expect(ringIn({ key: 'stop:orders', at: 4 }, LIST)?.key).toBe('seat:orders')
    expect(ringIn({ key: 'close:W-3', at: 9 }, ['work:W-3:open', 'title:work:W-3'])?.key).toBe('title:work:W-3')
  })

  test('a row that opened or closed is still that row, and the name at the top of closed details is their row', () => {
    for (const kind of ['seat', 'work', 'rights', 'instruction', 'hook']) {
      expect(ringIn({ key: `${kind}:7`, at: 1 }, ['x', `${kind}:7:open`])?.key).toBe(`${kind}:7:open`)
      expect(ringIn({ key: `${kind}:7:open`, at: 1 }, ['x', `${kind}:7`])?.key).toBe(`${kind}:7`)
      expect(ringIn({ key: `title:${kind}:7`, at: 4 }, ['x', `${kind}:7`])?.key).toBe(`${kind}:7`)
    }
  })

  test('for a button that nothing stands for it stays at its place, and past the end it is nowhere', () => {
    // The lines of an open member in `Permissions` keep their places by themselves (src/ui/rights.ts).
    for (const key of ['right:orders:pr', 'give:orders:skill:ux', 'add:orders:skill', 'tab:mail', 'hire', 'change:now']) expect(heirsOf(key)).toEqual([])
    expect(ringIn({ key: 'change:now', at: 2 }, LIST)).toEqual({ key: 'seat:orders', at: 2 })
    expect(ringIn({ key: 'change:now', at: 5 }, LIST)).toBeUndefined()
  })

  test('an instruction or a hook that was dropped leads to its tab, and to no other row', () => {
    for (const [button, kind] of [['drop', 'instruction'], ['unhook', 'hook']] as const) {
      const left = ['tab:team', `tab:${kind}s`, `${kind}:1`, `${kind}:4`]

      expect(ringIn({ key: `${button}:3`, at: 3 }, left)?.key).toBe(`tab:${kind}s`)
      expect(ringIn({ key: `${button}:4`, at: 3 }, left)?.key).toBe(`${kind}:4`)
      expect(ringIn({ key: `${button}:4`, at: 5 }, [...left, `title:${kind}:4`])?.key).toBe(`title:${kind}:4`)
    }
  })
})
