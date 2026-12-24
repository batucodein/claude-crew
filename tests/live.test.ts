import { describe, expect, test } from 'claude-code/testing'

import { LIVE_PLUGIN, TRIED_KEPT, isId, isLiveFolder, readState, readTried, rescueFile, rescueText, shortId, slotOf, slotText, stateText, triedText, withTried } from '../src/core/live'
import type { LiveState } from '../src/core/live'
import { createOffice } from '../src/host/host'
import { initOffice } from '../src/host/setup'
import { liveOf } from '../src/io/live'
import type { Fill } from '../src/io/live'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// The live folder of an office: which version of Crew its sessions load, how one is switched on, and the way back. The
// disk is the stand-in; the rescue script's text was run for real on macOS (sh), its Windows text is held as bytes.

const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const LIVE = `${OFFICE}/.crew/live`
const HOOKS = `${LIVE}/hooks/hooks.json`

/** A commit whose id begins with this digit, twelve times. */
const commit = (digit: string): string => digit.repeat(40)
const id = (digit: string): string => digit.repeat(12)
const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map(commit) as [string, string, string, string, string]

/** Fills a version as the store does: a few files, the module among them. */
function filler(sys: FakeSys): Fill & { asked: string[] } {
  const asked: string[] = []

  return Object.assign(
    async (what: string, folder: string) => {
      asked.push(what)
      await sys.write(`${folder}/hooks/register.tsx`, `// ${what}`)
      await sys.write(`${folder}/src/core/a.ts`, 'a')

      return undefined
    },
    { asked },
  )
}

async function ready(...commits: string[]): Promise<{ sys: FakeSys; live: ReturnType<typeof liveOf>; fill: Fill & { asked: string[] } }> {
  const sys = fakeSys({ home: HOME })
  const live = liveOf(sys, OFFICE)
  const fill = filler(sys)

  for (const one of commits) expect(await live.put(one, fill)).toBeUndefined()

  return { sys, live, fill }
}

const NONE = { before: [], state: {} }

describe('the texts of the live folder', () => {
  test('a version is named by the first twelve digits of its commit; anything else names none', () => {
    expect(shortId(A)).toBe(id('a'))
    expect([isId(id('a')), isId(A), isId(''), isId('..'), isId('a'.repeat(11))]).toEqual([true, false, false, false, false])
  })

  test('the switch: the exact text, and what of a text is read back', () => {
    expect(slotText(id('a'))).toBe('{"modules":["../v/aaaaaaaaaaaa/hooks/register.tsx"]}\n')
    expect(slotOf(slotText(id('a')))).toBe(id('a'))
    // As `type` or an editor on Windows may leave it.
    expect(slotOf('\uFEFF{ "modules": [ "../v/aaaaaaaaaaaa/hooks/register.tsx" ] }\r\n')).toBe(id('a'))

    for (const other of [undefined, '', '{', 'null', '[]', '{}', '{"modules":[]}', '{"modules":"x"}', '{"modules":["./register.tsx"]}', '{"modules":["../v/aaaaaaaaaaaa/hooks/register.tsx","./b.tsx"]}', '{"modules":["../v/aaaaaaaaaaaa/hooks/register.tsx"],"hooks":{}}', '{"modules":["../v/../../x/hooks/register.tsx"]}']) {
      expect(slotOf(other)).toBeUndefined()
    }
  })

  test('state.json comes back as it was written; a part that names no version is left out, and a text that is none of ours is {}', () => {
    const state: LiveState = { trying: { to: id('b'), from: id('a'), at: 5, say: ['Crew changed · one'], note: 'one' }, say: ['two'], failed: { id: id('c'), note: 'three', reason: 'no start', at: 7, told: true } }

    expect(readState(stateText(state))).toEqual(state)
    expect(readState(stateText({ trying: { to: id('b'), at: 5, say: [] } }))).toEqual({ trying: { to: id('b'), at: 5, say: [] } })

    for (const other of [undefined, '', '{"tr', 'null', '7', '[]', '{"trying":null,"failed":[],"say":{}}', '{"trying":{"to":"../x","at":1}}', '{"failed":{"note":"x"}}']) expect(readState(other)).toEqual({})

    expect(readState(`{"trying":{"to":"${id('b')}","from":"x","at":"soon","say":["a",1]},"failed":{"id":"${id('c')}","told":"yes"},"say":[2]}`)).toEqual({
      trying: { to: id('b'), at: 0, say: ['a'] },
      failed: { id: id('c'), note: '', reason: '', at: 0 },
    })
  })

  test('tried.json: what a version showed last counts, the newest are kept, and a text that is none of ours says nothing', () => {
    const one = withTried({ ran: [], failed: [] }, id('a'), 'failed')

    expect(one).toEqual({ ran: [], failed: [id('a')] })
    expect(withTried(one, id('a'), 'failed')).toBe(one)
    expect(withTried(one, id('a'), 'ran')).toEqual({ ran: [id('a')], failed: [] })
    expect(readTried(triedText(one))).toEqual(one)
    for (const other of [undefined, '', '{"r', '[]', '{"ran":"x","failed":[1,"../x"]}']) expect(readTried(other)).toEqual({ ran: [], failed: [] })

    let many = one

    for (let n = 0; n <= TRIED_KEPT; n++) many = withTried(many, n.toString(16).padStart(12, '0'), 'ran')
    expect(many.ran).toHaveLength(TRIED_KEPT)
    expect(many.ran.at(-1)).toBe(TRIED_KEPT.toString(16).padStart(12, '0'))
  })

  test('a live folder is told by where it lies, any office’s, under any spelling', () => {
    for (const folder of [LIVE, `${LIVE}/`, 'C:\\Users\\b\\crew\\shop\\.crew\\live', 'c:/users/b/crew/shop/.Crew/Live', `${LIVE}/v/${id('a')}`]) expect(isLiveFolder(folder)).toBe(true)
    for (const folder of ['', '/Users/b/tools/crew', '/Users/b/live', '/Users/b/.crew/lively', '/Users/b/x.crew/live']) expect(isLiveFolder(folder)).toBe(false)
  })
})

describe('the rescue script', () => {
  test('its name: crew-back, with the launcher’s ending', () => {
    expect([rescueFile('windows'), rescueFile('mac'), rescueFile('linux'), rescueFile('wsl')]).toEqual(['crew-back.cmd', 'crew-back.command', 'crew-back.sh', 'crew-back.sh'])
  })

  test('Windows: the exact bytes; ASCII, CRLF, the text typed and never copied, the mark before the switch, a key waited for at each end', () => {
    const none = 'echo nothing to take back& pause & exit /b 1'
    const stuck = 'echo Crew could not be switched& pause & exit /b 1'
    const back = 'echo Crew back - open crew: type /crew - closed crew: open it& pause & exit /b 0'

    expect(rescueText('windows')).toBe(
      [
        '@echo off',
        'setlocal',
        `cd /d "%~dp0.crew\\live" 2>nul || (${none})`,
        `(echo rescued>rescued) || (${stuck})`,
        `if not exist back2.json if exist back3.json (move /y back3.json back2.json>nul & ${back})`,
        'if exist back1.json (',
        `(type back1.json>hooks\\hooks.json) || (${stuck})`,
        'if exist back2.json (move /y back2.json back1.json>nul) else (del /f /q back1.json)',
        'if not exist back2.json if exist back3.json move /y back3.json back2.json>nul',
        back,
        ')',
        'if exist hooks\\hooks.json del /f /q hooks\\hooks.json',
        `if exist hooks\\hooks.json (${stuck})`,
        'echo Crew as delivered - close this crew and open it again& pause & exit /b 0',
        '',
      ].join('\r\n'),
    )
    expect(rescueText('windows')).toMatch(/^[\x20-\x7e\r\n]*$/)
    expect(rescueText('windows')).not.toMatch(/\bcopy\b/)
  })

  test('sh: the exact text; a double click on macOS waits for Enter, elsewhere the script just ends', () => {
    const body = [
      '#!/bin/sh',
      'code=0',
      `if ! CDPATH= cd "$(dirname "$0")/.crew/live" 2>/dev/null; then echo 'nothing to take back'; code=1`,
      `elif ! echo rescued > rescued; then echo 'Crew could not be switched'; code=1`,
      `elif [ -f back3.json ] && [ ! -f back2.json ]; then mv -f back3.json back2.json; echo 'Crew back - open crew: type /crew - closed crew: open it'`,
      'elif [ -f back1.json ]; then',
      '  if cat back1.json > hooks/hooks.json; then',
      '    if [ -f back2.json ]; then mv -f back2.json back1.json; else rm -f back1.json; fi',
      '    if [ -f back3.json ] && [ ! -f back2.json ]; then mv -f back3.json back2.json; fi',
      `    echo 'Crew back - open crew: type /crew - closed crew: open it'`,
      `  else echo 'Crew could not be switched'; code=1; fi`,
      `elif rm -f hooks/hooks.json; then echo 'Crew as delivered - close this crew and open it again'`,
      `else echo 'Crew could not be switched'; code=1; fi`,
    ].join('\n')

    expect(rescueText('mac')).toBe(`${body}\nprintf 'Press Enter to close '; read -r key; exit "$code"\n`)
    expect(rescueText('linux')).toBe(`${body}\nexit "$code"\n`)
    expect(rescueText('wsl')).toBe(rescueText('linux'))
  })
})

describe('a version’s folder', () => {
  test('put fills it and marks it complete, once: a complete one is never written again', async () => {
    const { sys, live, fill } = await ready(A)

    expect(live.folder).toBe(LIVE)
    expect(live.room(id('a'))).toBe(`${LIVE}/v/${id('a')}`)
    expect(await live.ready(id('a'))).toBe(true)
    expect(sys.files.get(`${live.room(id('a'))}/.complete`)).toBe(`${A}\n`)

    sys.files.set(`${live.room(id('a'))}/src/core/a.ts`, 'his')
    expect(await live.put(A, fill)).toBeUndefined()
    expect(fill.asked).toEqual([A])
    expect(sys.files.get(`${live.room(id('a'))}/src/core/a.ts`)).toBe('his')
    // Nothing was switched by it.
    expect(await live.on()).toBeUndefined()
  })

  test('one that an earlier try left half done is filled again from the start', async () => {
    const { sys, live, fill } = await ready()

    await sys.write(`${live.room(id('a'))}/src/old.ts`, 'half')
    expect(await live.ready(id('a'))).toBe(false)
    expect(await live.put(A, fill)).toBeUndefined()
    expect([...sys.files.keys()].map(path => path.slice(live.room(id('a')).length + 1)).sort()).toEqual(['.complete', 'hooks/register.tsx', 'src/core/a.ts'])
  })

  test('two calls at once fill it once', async () => {
    const { live, fill } = await ready()

    expect(await Promise.all([live.put(A, fill), live.put(A, fill), live.put(A, fill)])).toEqual([undefined, undefined, undefined])
    expect(fill.asked).toEqual([A])
  })

  test('the reason when it cannot: the store’s own, no commit, no module, a disk that refuses; it is then not complete', async () => {
    const { sys, live, fill } = await ready()

    expect(await live.put(A, async () => 'the store is gone')).toBe('the store is gone')
    expect(await live.put('../../../etc', fill)).toBe('not a commit: ../../../etc')
    expect(await live.put(A, async () => undefined)).toBe(`version ${id('a')} has no hooks/register.tsx`)

    const write = sys.write

    sys.write = async (path, text) => {
      if (path.endsWith('.complete')) throw new Error('ENOSPC')

      await write(path, text)
    }
    expect(await live.put(A, fill)).toBe(`version ${id('a')} could not be written: ENOSPC`)
    expect(await live.put(B, () => Promise.reject(new Error('killed')))).toBe(`version ${id('b')} could not be written: killed`)
    expect([await live.ready(id('a')), await live.ready(id('b')), await live.ready('..')]).toEqual([false, false, false])
  })

  test('the folder that is on is written over and never emptied first: a session may be loaded from it', async () => {
    const { sys, live, fill } = await ready(A)

    await live.point(id('a'), NONE)
    sys.files.delete(`${live.room(id('a'))}/.complete`)
    sys.files.set(`${live.room(id('a'))}/src/extra.ts`, 'x')

    let seen = false

    expect(
      await live.put(A, async (what, folder) => {
        seen = sys.files.has(`${folder}/hooks/register.tsx`)

        return fill(what, folder)
      }),
    ).toBeUndefined()
    expect(seen).toBe(true)
  })
})

describe('switching', () => {
  test('the first switch makes the folder: plugin.json, the state, the files of the way back, hooks.json last', async () => {
    const { sys, live } = await ready(A, B, C, D, E)
    const order: string[] = []
    const rename = sys.rename

    sys.rename = async (from, to) => {
      order.push(to.slice(LIVE.length + 1))
      await rename(from, to)
    }

    const state: LiveState = { trying: { to: id('e'), from: id('d'), at: 1, say: ['Crew changed'] } }

    await live.point(id('e'), { before: [id('e'), id('d'), id('d'), 'f'.repeat(12), id('c'), id('b'), id('a')], state })

    expect(order).toEqual(['.claude-plugin/plugin.json', 'state.json', 'back1.json', 'back2.json', 'back3.json', 'hooks/hooks.json'])
    expect(await live.on()).toBe(id('e'))
    // Without the version itself, one named twice, and one that is not complete here.
    expect(await live.before()).toEqual([id('d'), id('c'), id('b')])
    expect(await live.state()).toEqual(state)
    expect(sys.files.get(`${LIVE}/.claude-plugin/plugin.json`)).toBe(LIVE_PLUGIN)
    expect(sys.files.get(`${LIVE}/back1.json`)).toBe(slotText(id('d')))
    expect([...sys.files.keys()].filter(path => path.endsWith('.new'))).toEqual([])
  })

  test('plugin.json is never touched again; a shorter way back takes the files of the longer one away, the last first', async () => {
    const { sys, live } = await ready(A, B, C, D)

    await live.point(id('d'), { before: [id('c'), id('b'), id('a')], state: {} })
    sys.files.set(`${LIVE}/.claude-plugin/plugin.json`, '{"name":"crew","version":"0.0.0"}')

    const gone: string[] = []
    const remove = sys.remove

    sys.remove = async path => {
      gone.push(path.slice(LIVE.length + 1))

      return remove(path)
    }
    await live.point(id('c'), { before: [id('b')], state: { say: ['Crew back'] } })

    expect(gone).toEqual(['back3.json', 'back2.json'])
    expect(await live.before()).toEqual([id('b')])
    expect(await live.state()).toEqual({ say: ['Crew back'] })
    expect(sys.files.get(`${LIVE}/.claude-plugin/plugin.json`)).toBe('{"name":"crew","version":"0.0.0"}')
  })

  test('the same version again: hooks.json gets a new time, also where the clock is too coarse to give one', async () => {
    const { sys, live } = await ready(A)
    const time = async (): Promise<number> => (await sys.list(`${LIVE}/hooks`))[0]?.mtimeMs ?? 0

    await live.point(id('a'), NONE)

    const first = await time()

    // The clock of the test stands still: two writes would carry the same time.
    await live.point(id('a'), NONE)
    expect(await time()).toBeGreaterThan(first)
  })

  test('a version that is not complete is refused, and nothing is written', async () => {
    const { sys, live } = await ready()

    await expect(live.point(id('a'), NONE)).rejects.toThrow(`version ${id('a')} is not complete: put it first`)
    await expect(live.point('../x', NONE)).rejects.toThrow('is not complete')
    expect(sys.files.size).toBe(0)
  })

  test('where a file cannot be moved over another it is written in place', async () => {
    const { sys, live } = await ready(A, B)

    sys.rename = () => Promise.reject(new Error('EPERM'))
    await live.point(id('b'), { before: [id('a')], state: {} })
    expect([await live.on(), await live.before()]).toEqual([id('b'), [id('a')]])
    expect([...sys.files.keys()].filter(path => path.endsWith('.new'))).toEqual([])
  })

  test('a switch that fails leaves every file as it was', async () => {
    const { sys, live } = await ready(A, B, C, D)

    await live.point(id('c'), { before: [id('b')], state: { say: ['x'] } })

    const was = [...sys.files.entries()].filter(([path]) => !path.includes('/v/')).sort()
    const { rename, write } = sys

    sys.rename = async (from, to) => (to === HOOKS ? Promise.reject(new Error('EPERM')) : rename(from, to))
    sys.write = async (path, text) => (path === HOOKS ? Promise.reject(new Error('EBUSY')) : write(path, text))
    await expect(live.point(id('d'), { before: [id('c'), id('b'), id('a')], state: { trying: { to: id('d'), at: 1, say: [] } } })).rejects.toThrow('EBUSY')
    expect([...sys.files.entries()].filter(([path]) => !path.includes('/v/')).sort()).toEqual(was)
  })

  test('a move that is refused for a moment is tried again: hooks.json is not written in place for it', async () => {
    const { sys, live } = await ready(A, B)

    await live.point(id('a'), NONE)

    const { rename, write } = sys
    const written: string[] = []
    let refused = 0

    sys.write = async (path, text) => {
      written.push(path)
      await write(path, text)
    }
    sys.rename = async (from, to) => (to === HOOKS && refused++ < 2 ? Promise.reject(new Error('EPERM')) : rename(from, to))
    await live.point(id('b'), { before: [id('a')], state: {} })
    expect(await live.on()).toBe(id('b'))
    expect(written).not.toContain(HOOKS)
  })

  test('a disk that takes no new file: the files that are there are not touched, so none is left half written', async () => {
    const { sys, live } = await ready(A, B)

    await live.point(id('a'), { before: [], state: { say: ['x'] } })

    const was = [...sys.files.entries()].sort()

    // A write on a full disk: the file is emptied, and then there is no room for the text.
    sys.write = async path => {
      sys.files.set(path, '')

      throw new Error('ENOSPC')
    }
    await expect(live.point(id('b'), { before: [id('a')], state: {} })).rejects.toThrow('ENOSPC')
    await expect(live.settle({})).rejects.toThrow('ENOSPC')
    expect([...sys.files.entries()].sort()).toEqual(was)
  })

  test('a file that is there and cannot be read: the switch is refused before anything is written (it could not be put back)', async () => {
    const { sys, live } = await ready(A, B)

    await live.point(id('a'), { before: [], state: { say: ['x'] } })

    const was = [...sys.files.entries()].sort()

    for (const file of [HOOKS, `${LIVE}/state.json`, `${LIVE}/.claude-plugin/plugin.json`]) {
      sys.onRead((path, stored) => (path === file ? undefined : stored))
      await expect(live.point(id('b'), { before: [id('a')], state: {} })).rejects.toThrow(`${file} cannot be read`)
      expect([...sys.files.entries()].sort()).toEqual(was)
    }

    // For a moment only: it goes on.
    let reads = 0

    sys.onRead((path, stored) => (path === HOOKS && reads++ < 2 ? undefined : stored))
    await live.point(id('b'), { before: [id('a')], state: {} })
    expect(await live.on()).toBe(id('b'))
  })

  test('on: a hooks.json caught half-written is read again; any other text names nothing', async () => {
    const { sys, live } = await ready(A)

    await live.point(id('a'), NONE)
    sys.failRead(HOOKS, '{"modu', 2)
    expect(await live.on()).toBe(id('a'))

    // One that another program holds for a moment is no missing one: that would mean the delivered Crew.
    let reads = 0

    sys.onRead((path, stored) => (path === HOOKS && reads++ < 2 ? undefined : stored))
    expect(await live.on()).toBe(id('a'))
    sys.files.set(HOOKS, '{"modu')
    expect(await live.on()).toBeUndefined()
    sys.files.set(HOOKS, '{"modules":["./register.tsx"]}')
    expect(await live.on()).toBeUndefined()
  })

  test('Windows spellings: the paths carry the office’s separator', async () => {
    const sys = fakeSys({ home: 'C:\\Users\\b' })
    const live = liveOf(sys, 'C:\\Users\\b\\crew\\shop')
    const room = `C:\\Users\\b\\crew\\shop\\.crew\\live\\v\\${id('a')}`

    expect(
      await live.put(A, async (_what, folder) => {
        expect(folder).toBe(room)
        await sys.write(`${folder}\\hooks\\register.tsx`, 'x')

        return undefined
      }),
    ).toBeUndefined()
    await live.point(id('a'), NONE)
    expect(sys.files.get('C:\\Users\\b\\crew\\shop\\.crew\\live\\hooks\\hooks.json')).toBe(slotText(id('a')))
    // The name in the file itself is written with `/`: it is the engine's, not the system's.
    expect(await live.on()).toBe(id('a'))
  })
})

describe('the mark of the rescue script, and the state', () => {
  test('seen as often as it is asked for, until it is taken', async () => {
    const { sys, live } = await ready()

    expect(await live.rescued(true)).toBe(false)
    await sys.write(`${LIVE}/rescued`, 'rescued \r\n')
    expect([await live.rescued(), await live.rescued(true), await live.rescued()]).toEqual([true, true, false])
  })

  test('what one run of the script takes off is noted in the mark: another commit on top is no second one, until the script runs again', async () => {
    const { sys, live } = await ready()
    const [two, one] = ['2'.repeat(40), '1'.repeat(40)]

    await sys.write(`${LIVE}/rescued`, 'rescued \r\n')
    expect([await live.takes(two), await live.takes(two), await live.takes(one), await live.rescued()]).toEqual([true, true, false, true])
    await sys.write(`${LIVE}/rescued`, 'rescued\n')
    expect([await live.takes(one), await live.takes(two)]).toEqual([true, false])
  })

  test('settle writes the state whole', async () => {
    const { live } = await ready()

    expect(await live.state()).toEqual({})
    await live.settle({ failed: { id: id('b'), note: 'n', reason: 'r', at: 1 } })
    await live.settle({ say: ['x'] })
    expect(await live.state()).toEqual({ say: ['x'] })
  })
})

describe('what a version showed in this office', () => {
  test('is noted beside the state, written only when it is new, and a disk that refuses stops nothing', async () => {
    const { sys, live } = await ready()

    expect(await live.tried()).toEqual({ ran: [], failed: [] })
    expect(await live.note(id('a'), 'ran')).toBe(true)
    await live.note(id('b'), 'failed')
    expect(await live.tried()).toEqual({ ran: [id('a')], failed: [id('b')] })

    const { write } = sys

    sys.write = async () => Promise.reject(new Error('no space left'))
    expect(await live.note(id('a'), 'ran')).toBe(true)
    expect(sys.logs).toEqual([])
    expect(await live.note(id('b'), 'ran')).toBe(false)
    expect(sys.logs.join('\n')).toContain('tried.json could not be written: no space left')
    sys.write = write
    expect(await live.tried()).toEqual({ ran: [id('a')], failed: [id('b')] })
  })
})

describe('old versions', () => {
  const names = async (sys: FakeSys): Promise<string[]> => (await sys.list(`${LIVE}/v`)).map(entry => entry.name)

  test('kept: the one that is on, the way back, both of a switch being tried, those the caller names, and what is not a version', async () => {
    const all = ['1', '2', '3', '4', '5', '6', '7'].map(commit)
    const { sys, live } = await ready(...all)

    await live.point(id('7'), { before: [id('6'), id('5')], state: { trying: { to: id('7'), from: id('4'), at: 1, say: [] } } })
    await sys.write(`${LIVE}/v/notes/a.txt`, 'his')
    await live.tidy([id('1')])
    expect(await names(sys)).toEqual([id('1'), id('4'), id('5'), id('6'), id('7'), 'notes'])
  })

  test('nothing is removed while hooks.json is there and cannot be read; where it is gone, the delivered Crew runs and the rest is tidied', async () => {
    const { sys, live } = await ready(A, B)

    await live.point(id('b'), { before: [id('a')], state: {} })
    await sys.remove(`${LIVE}/back1.json`)
    sys.files.set(HOOKS, '{')
    await live.tidy([])
    expect(await names(sys)).toEqual([id('a'), id('b')])
    await sys.remove(HOOKS)
    await live.tidy([id('b')])
    expect(await names(sys)).toEqual([id('b')])
  })

  test('nothing is removed while a file of the way back or the state is there and does not say which version it means', async () => {
    const { sys, live } = await ready(A, B, C)

    await live.point(id('c'), { before: [id('b')], state: { trying: { to: id('c'), from: id('a'), at: 1, say: [] } } })

    for (const file of [`${LIVE}/back1.json`, `${LIVE}/state.json`]) {
      sys.onRead((path, stored) => (path === file ? undefined : stored))
      await live.tidy([])
      sys.onRead((path, stored) => (path === file ? '{"mod' : stored))
      await live.tidy([])
      expect(await names(sys)).toEqual([id('a'), id('b'), id('c')])
    }

    sys.onRead((_path, stored) => stored)
    await live.settle({})
    await live.tidy([])
    expect(await names(sys)).toEqual([id('b'), id('c')])
  })

  test('the mark of completeness goes first; where it cannot, the version stays whole; a link’s target is not touched', async () => {
    const { sys, live } = await ready(A, B, C)

    await live.point(id('c'), NONE)
    await sys.write('/elsewhere/keep.txt', 'x')
    sys.links.set(`${live.room(id('b'))}/out`, '/elsewhere')

    const remove = sys.remove
    const gone: string[] = []

    sys.remove = async path => {
      gone.push(path)

      return path === `${live.room(id('a'))}/.complete` ? false : remove(path)
    }
    await live.tidy([])
    expect(await live.ready(id('a'))).toBe(true)
    expect(sys.files.has(`${live.room(id('a'))}/hooks/register.tsx`)).toBe(true)
    expect(gone.filter(path => path.startsWith(live.room(id('b'))))[0]).toBe(`${live.room(id('b'))}/.complete`)
    expect(sys.files.has('/elsewhere/keep.txt')).toBe(true)
    expect(sys.logs.some(line => line.includes(`${live.room(id('a'))} could not be removed whole`))).toBe(true)
  })
})

describe('the office that runs out of its live folder', () => {
  test('its launcher names the source once that is known, never the live folder; a changed Crew leaves the rescue script, the delivered one writes it anew', async () => {
    const sys = fakeSys({ home: HOME })

    sys.onExec(argv => (argv[0] === 'uname' ? { code: 0, stdout: 'Darwin 25.2.0\n', stderr: '' } : { code: 0, stdout: argv.includes('--version') ? '2.1.355 (Claude Code)\n' : '', stderr: '' }))
    await initOffice(sys, { product: 'shop', office: OFFICE, sessionId: 'mmmmmmmm-0000-4000-8000-000000000000' })
    await sys.write(`${OFFICE}/crew-back.command`, 'as delivered')

    let source: string | undefined
    let delivered = false
    const office = createOffice({
      sys,
      office: OFFICE,
      pluginRoot: LIVE,
      nonce: 'one',
      sessionId: async () => 'mmmmmmmm-0000-4000-8000-000000000000',
      submit: async () => undefined,
      ui: { changed: () => undefined, toast: () => undefined, notify: () => undefined, line: () => undefined },
      autoTick: false,
      source: () => source,
      delivered: () => delivered,
    })
    const otherwise = (): string => (sys.files.get(`${OFFICE}/open-shop.command`) ?? '').split('; else ')[1] ?? ''
    const look = async (): Promise<void> => {
      office.kick()
      await office.settled()
    }

    await office.start()
    await office.settled()
    expect(otherwise()).not.toContain('--plugin-dir')
    expect(otherwise()).toContain('/.local/bin/claude')

    source = '/Users/b/tools/crew'
    await look()
    expect(otherwise()).toContain("--plugin-dir '/Users/b/tools/crew'")
    expect(otherwise()).not.toContain('.crew/live')
    expect(sys.files.get(`${OFFICE}/crew-back.command`)).toBe('as delivered')

    delivered = true
    await look()
    expect(sys.files.get(`${OFFICE}/crew-back.command`)).toBe(rescueText('mac'))
    office.stop()
  })
})
