import { describe, expect, test } from 'claude-code/testing'

import { addMember, launchArgv, newCrew, normalizeCrew, setMember, windowArgv } from '../src/core/config'
import { bossContext, renderBatch } from '../src/core/frames'
import { fold, newLedger, statsOf } from '../src/core/ledger'
import { able, plan, rideAlong, startable } from '../src/core/schedule'
import { MANAGER, OFFICE } from '../src/core/types'
import type { CrewFile, Envelope, WindowLine } from '../src/core/types'
import { phaseOf } from '../src/core/view'
import { answerHead, beatKey, beatOf, isOpen, noteOf, noteText, platformOfUname, scriptFile, scriptText, TERMINAL_MS, terminalArgv, terminalStarted, windowLines, withWindowLine } from '../src/core/window'
import { loadHost, newHost, saveHost } from '../src/io/office'
import { appendWindow, platformOf, readBeat, readWindow, windowCursor, writeBeat, writeScript } from '../src/io/window'
import { fakeSys } from './helpers/fakesys'
import { advance, inputOf, MINUTE, newWorld, post, SECOND, settle, written } from './helpers/world'
import type { Step, World } from './helpers/world'

// A member's own window (design E19 to E21): the shapes the office and the member's session share, the script and
// the terminal's start as text, and what the rules make of an open window and of the note about it. The office at
// work with windows is tests/office-window.test.ts.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const OFFICE_DIR = '/Users/b/crew/shop'
const SID = '11111111-1111-4111-8111-111111111111'

const turn = (more: Partial<WindowLine> = {}): Omit<WindowLine, 'n'> => ({ ts: NOON, sessionId: SID, usd: 0.1, total: 0.5, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null, ...more })

function tweak(world: World, change: (draft: World) => void): World {
  const next = JSON.parse(JSON.stringify(world)) as World

  change(next)

  return next
}

describe('the beat of a member’s window', () => {
  test('its store key is spelled with the office’s key, so two spellings of one folder share it', () => {
    expect(beatKey('/Users/b/crew/shop/', 'orders')).toBe('window:/Users/b/crew/shop:orders')
    expect(beatKey('C:\\Crew\\Shop', 'orders')).toBe(beatKey('c:/crew/shop', 'orders'))
  })

  test('open means `open` and younger than 90 s', () => {
    expect(isOpen({ sessionId: SID, at: NOON, open: true }, NOON + 89_999)).toBe(true)
    expect(isOpen({ sessionId: SID, at: NOON, open: true }, NOON + 90_000)).toBe(false)
    expect(isOpen({ sessionId: SID, at: NOON, open: false }, NOON + 1000)).toBe(false)
    expect(isOpen(undefined, NOON)).toBe(false)
    // A clock that was set back keeps no dead window open.
    expect(isOpen({ sessionId: SID, at: NOON + 90_000, open: true }, NOON)).toBe(false)
  })

  test('a stored value that is no beat reads as none', () => {
    expect(beatOf({ sessionId: SID, at: NOON, open: true })).toEqual({ sessionId: SID, at: NOON, open: true })
    expect(beatOf({ sessionId: SID, at: '12', open: true })).toBeUndefined()
    expect(beatOf(null)).toBeUndefined()
  })

  test('what waits for the window’s next start is read where it is there; anything else in its place is left out, and the beat still counts', () => {
    const beat = { sessionId: SID, at: NOON, open: true }

    expect(beatOf({ ...beat, later: ['push', 'skill:ux'] })).toEqual({ ...beat, later: ['push', 'skill:ux'] })
    expect(beatOf({ ...beat, later: ['push', 7, ''] })).toEqual({ ...beat, later: ['push'] })
    for (const later of [[], 'push', { push: true }, null]) expect(beatOf({ ...beat, later })).toEqual(beat)
  })

  test('the conversation a moved window went on from is read where it is there', () => {
    const beat = { sessionId: SID, at: NOON, open: true }

    expect(beatOf({ ...beat, from: 'before' })).toEqual({ ...beat, from: 'before' })
    for (const from of ['', 7, null]) expect(beatOf({ ...beat, from })).toEqual(beat)
  })

  test('written and read through the store; a store that fails reads as no window', async () => {
    const sys = fakeSys()

    expect(await readBeat(sys, OFFICE_DIR, 'orders')).toBeUndefined()
    await writeBeat(sys, OFFICE_DIR, 'orders', { sessionId: SID, at: NOON, open: true })
    expect(sys.store.get('window:/Users/b/crew/shop:orders')).toEqual({ sessionId: SID, at: NOON, open: true })
    expect(await readBeat(sys, OFFICE_DIR, 'orders')).toEqual({ sessionId: SID, at: NOON, open: true })
    expect(await readBeat({ ...sys, storeGet: async () => Promise.reject(new Error('locked')) }, OFFICE_DIR, 'orders')).toBeUndefined()
  })
})

describe('the lines of a window file', () => {
  test('complete lines only, in order of n; a line that is none is left out', () => {
    const text = [JSON.stringify({ ...turn(), n: 7 }), 'not json', JSON.stringify({ ...turn({ changed: true }), n: 3 }), JSON.stringify({ n: 9 }), JSON.stringify({ ...turn(), n: 12 }).slice(0, 40)].join('\n')

    expect(windowLines(text).map(line => [line.n, line.changed])).toEqual([
      [3, true],
      [7, false],
    ])
    expect(windowLines(undefined)).toEqual([])
  })

  test('a line has exactly the fields of its type; a wrongly typed figure reads as 0, and the text is cut to 600 chars', () => {
    const [line] = windowLines(`${JSON.stringify({ n: 5, ts: NOON, sessionId: SID, usd: '1', total: -2, text: 'x'.repeat(900), files: 2.5, extra: true })}\n`)

    expect(line).toEqual({ n: 5, ts: NOON, sessionId: SID, usd: 0, total: 0, in: 0, out: 0, model: '', context: 0, window: 0, changed: false, text: `${'x'.repeat(598)} …`, branch: '', commit: '', files: null })
    expect(answerHead(`${'x'.repeat(597)}😀 tail`)).toBe(`${'x'.repeat(597)} …`)
  })

  test('one more line: n is the larger of the last n plus one and the clock, and the lines the office booked are dropped', () => {
    const first = withWindowLine(undefined, 0, turn(), 1000)

    expect(first.line.n).toBe(1000)

    // The clock stood still, then went back: n grows all the same.
    const second = withWindowLine(first.text, 0, turn(), 1000)
    const third = withWindowLine(second.text, 0, turn(), 400)

    expect([second.line.n, third.line.n]).toEqual([1001, 1002])
    expect(windowLines(third.text).map(line => line.n)).toEqual([1000, 1001, 1002])

    // The office booked up to 1001: those lines leave with the next rewrite.
    const fourth = withWindowLine(third.text, 1001, turn(), 500)

    expect(windowLines(fourth.text).map(line => line.n)).toEqual([1002, 1003])
    // An emptied file under a clock that went back does not start below what the books hold.
    expect(withWindowLine('', 5000, turn(), 10).line.n).toBe(5001)
    expect(fourth.text.endsWith('\n')).toBe(true)
  })

  test('the session’s writer reads the cursor from the books and rewrites the file whole', async () => {
    const sys = fakeSys({ now: 2000 })
    const file = `${OFFICE_DIR}/.crew/window/orders.jsonl`

    expect((await appendWindow(sys, OFFICE_DIR, 'orders', turn())).n).toBe(2000)
    expect((await appendWindow(sys, OFFICE_DIR, 'orders', turn({ changed: true }))).n).toBe(2001)
    expect(await windowCursor(sys, OFFICE_DIR, 'orders')).toBe(0)

    await saveHost(sys, OFFICE_DIR, { ...newHost(), windows: { orders: 2000 } })
    expect(await windowCursor(sys, OFFICE_DIR, 'orders')).toBe(2000)
    expect(await windowCursor(sys, OFFICE_DIR, 'payments')).toBe(0)

    await appendWindow(sys, OFFICE_DIR, 'orders', turn())
    expect((await readWindow(sys, OFFICE_DIR, 'orders'))?.map(line => line.n)).toEqual([2001, 2002])
    expect(windowLines(sys.files.get(file)).map(line => line.n)).toEqual([2001, 2002])
  })

  test('a file that is there and cannot be read is not an empty file: nothing is written over it, and the reader says so', async () => {
    const sys = fakeSys({ now: 2000 })
    const file = `${OFFICE_DIR}/.crew/window/orders.jsonl`

    await appendWindow(sys, OFFICE_DIR, 'orders', turn())

    const before = sys.files.get(file)

    sys.onRead(path => (path === file ? undefined : sys.files.get(path)))
    expect(await readWindow(sys, OFFICE_DIR, 'orders')).toBeUndefined()

    let refused = ''

    await appendWindow(sys, OFFICE_DIR, 'orders', turn()).catch((error: Error) => void (refused = error.message))
    expect(refused).toBe(`Could not read ${file}`)
    expect(sys.files.get(file)).toBe(before)
    expect(await readWindow(sys, OFFICE_DIR, 'payments')).toEqual([])
  })

  test('the cursor is kept in the books: host.json holds it and reads it back', async () => {
    const sys = fakeSys()

    await saveHost(sys, OFFICE_DIR, { ...newHost(), windows: { orders: 1_762_776_000_123 } })

    const got = await loadHost(sys, OFFICE_DIR)

    expect(got.state === 'ok' ? got.host.windows : undefined).toEqual({ orders: 1_762_776_000_123 })
  })
})

describe('the note to the manager', () => {
  test('its three endings: a branch with its commit, files not committed, files changed without git', () => {
    expect(noteText('orders', 3, { text: 'Added the retry.', branch: 'crew/orders/direct', commit: '1a2b3c4', files: 0 })).toBe('orders worked with the boss directly (3 turns): Added the retry. · branch crew/orders/direct, commit 1a2b3c4')
    expect(noteText('orders', 1, { text: 'Added the retry.', branch: 'crew/orders/direct', commit: '1a2b3c4', files: 2 })).toBe('orders worked with the boss directly (1 turn): Added the retry. · 2 files changed, not committed')
    expect(noteText('orders', 2, { text: 'Added the retry.', branch: 'main', commit: '1a2b3c4', files: 1 })).toBe('orders worked with the boss directly (2 turns): Added the retry. · 1 file changed, not committed')
    expect(noteText('orders', 2, { text: '', branch: '', commit: '', files: null })).toBe('orders worked with the boss directly (2 turns) · files changed')
  })

  test('a note says whose it is and how many turns it stands for', () => {
    expect(noteOf(noteText('orders', 3, { text: 'x · y', branch: '', commit: '', files: null }))).toEqual({ seat: 'orders', turns: 3 })
    expect(noteOf(noteText('pay-eu', 1, { text: '', branch: 'b', commit: 'c', files: 0 }))).toEqual({ seat: 'pay-eu', turns: 1 })
    expect(noteOf('the team’s cards changed')).toBeUndefined()
  })
})

describe('the window’s command', () => {
  const base = newCrew('shop', 'mmmm', NOON)
  const hired = addMember(base, { name: 'orders', kind: 'service', root: '/code/orders', office: OFFICE_DIR, protect: [], sessionId: SID, now: NOON })

  if ('error' in hired) throw new Error(hired.error)

  const settings = (crew: CrewFile, words: Parameters<typeof setMember>[2]): CrewFile => {
    const next = setMember(crew, 'orders', words)

    if ('error' in next) throw new Error(next.error)

    return next
  }
  const HEADLESS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none']

  test('the two flag lists are held together: a window’s flags are a run’s, less the headless ones and the conversation', () => {
    const crews = [hired.crew, settings(hired.crew, { model: 'opus', effort: 'high', autocompact: '120k' }), settings(hired.crew, { may: { settings: true }, servers: ['*'], tools: 'Read,Bash' })]

    for (const crew of crews) {
      const member = crew.members[0]

      if (member === undefined) throw new Error('no member')

      const run = launchArgv({ claude: ['/bin/claude'], crew, member, pluginRoot: '/tools/crew', office: OFFICE_DIR, fresh: false }).argv
      const window = windowArgv({ claude: ['/bin/claude'], crew, member, pluginRoot: '/tools/crew', office: OFFICE_DIR }).argv
      const left = [...run]

      // Taken out of the run's list one by one, in the order they stand there.
      for (const word of [...HEADLESS, '--resume', SID]) expect(left.splice(left.indexOf(word), 1)).toEqual([word])

      expect(window).toEqual(left)
      for (const flag of ['-p', '--input-format', '--output-format', '--verbose', '--permission-prompts', '--resume', '--session-id']) expect(window).not.toContain(flag)
    }
  })

  test('always `--plugin-dir`, and the settings file of the window that was laid ready', () => {
    const member = hired.member
    const plain = windowArgv({ claude: ['claude'], crew: hired.crew, member, pluginRoot: '/Users/b/.claude/plugins/crew', office: OFFICE_DIR }).argv
    const full = windowArgv({ claude: ['claude'], crew: hired.crew, member, pluginRoot: '/Users/b/.claude/plugins/crew', office: OFFICE_DIR, kit: { file: '/kit/orders.json', settings: '/kit/orders.window.json', strict: true } }).argv

    expect(plain.slice(plain.indexOf('--plugin-dir'), plain.indexOf('--plugin-dir') + 2)).toEqual(['--plugin-dir', '/Users/b/.claude/plugins/crew'])
    expect(plain).not.toContain('--settings')
    expect(full.slice(full.indexOf('--settings'), full.indexOf('--settings') + 2)).toEqual(['--settings', '/kit/orders.window.json'])
    expect(full.filter(word => word !== '--settings' && word !== '/kit/orders.window.json')).toEqual(plain)
  })

  test('the no-push variables, unless push is on; never the mark of a run', () => {
    const off = windowArgv({ claude: ['claude'], crew: hired.crew, member: hired.member, pluginRoot: '/tools/crew', office: OFFICE_DIR }).env
    const pushing = settings(hired.crew, { may: { push: true, 'push-any': true } })
    const on = windowArgv({ claude: ['claude'], crew: pushing, member: pushing.members[0] ?? hired.member, pluginRoot: '/tools/crew', office: OFFICE_DIR }).env

    expect(off).toEqual(Object.fromEntries(Object.entries(launchArgv({ claude: ['claude'], crew: hired.crew, member: hired.member, pluginRoot: '/tools/crew', office: OFFICE_DIR, fresh: false }).env).filter(([name]) => !name.startsWith('CREW_') && !name.startsWith('CLAUDE_'))))
    expect(Object.keys(off)).toContain('GIT_CONFIG_COUNT')
    expect(on).toEqual({})
  })

  test('an office on Windows: git is told of long paths in every member session, push on or off (the copy lies deeper than his clone)', () => {
    const WIN = 'C:\\Users\\b\\crew\\shop'
    const pushing = settings(hired.crew, { may: { push: true, 'push-any': true } })
    const on = windowArgv({ claude: ['claude'], crew: pushing, member: pushing.members[0] ?? hired.member, pluginRoot: 'C:\\tools\\crew', office: WIN }).env
    const off = windowArgv({ claude: ['claude'], crew: hired.crew, member: hired.member, pluginRoot: 'C:\\tools\\crew', office: WIN }).env

    expect(on).toEqual({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.longpaths', GIT_CONFIG_VALUE_0: 'true' })
    expect(off).toMatchObject({ GIT_CONFIG_COUNT: '6', GIT_CONFIG_KEY_4: 'url.crew-no-push://blocked/.pushInsteadOf', GIT_CONFIG_KEY_5: 'core.longpaths', GIT_CONFIG_VALUE_5: 'true', GH_TOKEN: 'crew-no-push' })
    expect(Object.keys(off).filter(name => name.startsWith('GIT_CONFIG_'))).toHaveLength(13)
  })

  test('a terminal start that the time limit ended is no failed start: only a command that came back by itself with an error, or could not start, is', () => {
    expect(terminalStarted(0, 40, TERMINAL_MS)).toBe(true)
    // `cmd /c start` hands its pipes on to the new window, so the call lasts until the limit ends it (-1).
    expect(terminalStarted(-1, TERMINAL_MS, TERMINAL_MS)).toBe(true)
    expect(terminalStarted(-1, TERMINAL_MS + 30, TERMINAL_MS)).toBe(true)
    // No such program: -1 at once.
    expect(terminalStarted(-1, 12, TERMINAL_MS)).toBe(false)
    expect(terminalStarted(1, 12, TERMINAL_MS)).toBe(false)
    expect(terminalStarted(1, TERMINAL_MS, TERMINAL_MS)).toBe(false)
  })

  test('crew.json `terminal`: a list of words is kept, anything else is the platform’s own way', () => {
    expect(normalizeCrew({ ...hired.crew, terminal: ['wt.exe', '-d', '{dir}', 'cmd.exe', '/k', '.\\{name}.cmd'] })?.terminal).toEqual(['wt.exe', '-d', '{dir}', 'cmd.exe', '/k', '.\\{name}.cmd'])
    expect(normalizeCrew({ ...hired.crew, terminal: null })?.terminal).toBeUndefined()
    expect(normalizeCrew({ ...hired.crew, terminal: 'wt.exe' })?.terminal).toBeUndefined()
    expect(normalizeCrew({ ...hired.crew, terminal: [3, ''] })?.terminal).toBeUndefined()
  })
})

describe('the script that opens a window', () => {
  const ENV = { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_VALUE_0: 'https://' }

  test('Windows: the exact bytes for a path that holds ı, a space, % and &', () => {
    const made = scriptText('windows', {
      root: 'C:\\Kodlar ı\\50% & more\\orders',
      argv: ['C:\\Users\\Ada K\\.local\\bin\\claude.exe', '-n', 'shop-orders', '--model', 'opus', '--plugin-dir', 'D:\\Araçlar ı\\100% & crew\\', '--setting-sources', 'project,local'],
      env: { ...ENV, ODD: '50%' },
      sessionId: SID,
    })
    const command = '"C:\\Users\\Ada K\\.local\\bin\\claude.exe" -n "shop-orders" --model "opus" --plugin-dir "D:\\Araçlar ı\\100%%%% & crew\\\\" --setting-sources "project,local"'

    expect(made).toEqual({
      text: [
        '@echo off',
        'chcp 65001 >nul',
        'setlocal',
        '(',
        'cd /d "C:\\Kodlar ı\\50%% & more\\orders" || (echo crew: the folder of this member cannot be entered & pause & exit /b 1)',
        'set "GIT_TERMINAL_PROMPT=0"',
        'set "GIT_CONFIG_VALUE_0=https://"',
        'set "ODD=50%%"',
        `call ${command} --resume "${SID}"`,
        `if errorlevel 1 call ${command} --session-id "${SID}"`,
        'if errorlevel 1 pause',
        'exit /b',
        ')',
        '',
      ].join('\r\n'),
    })

    const text = 'text' in made ? made.text : ''

    // No byte-order mark, and no line end that is not CRLF.
    expect(text.charCodeAt(0)).toBe('@'.charCodeAt(0))
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
  })

  test('Windows: with push on no variable is set', () => {
    const made = scriptText('windows', { root: 'C:\\code\\orders', argv: ['claude'], env: {}, sessionId: SID })

    expect('text' in made ? made.text.split('\r\n') : []).toEqual(['@echo off', 'chcp 65001 >nul', 'setlocal', '(', 'cd /d "C:\\code\\orders" || (echo crew: the folder of this member cannot be entered & pause & exit /b 1)', `call "claude" --resume "${SID}"`, `if errorlevel 1 call "claude" --session-id "${SID}"`, 'if errorlevel 1 pause', 'exit /b', ')', ''])
  })

  test('Windows: a value that holds a " is refused', () => {
    expect(scriptText('windows', { root: 'C:\\code\\or"ders', argv: ['claude'], env: {}, sessionId: SID })).toEqual({ error: 'C:\\code\\or"ders holds a " or a line break' })
    expect(scriptText('windows', { root: 'C:\\code\\orders', argv: ['claude', '--model', 'o"pus'], env: {}, sessionId: SID })).toEqual({ error: 'o"pus holds a " or a line break' })
    expect(scriptText('windows', { root: 'C:\\code\\orders', argv: ['claude'], env: { A: 'x"y' }, sessionId: SID })).toEqual({ error: 'x"y holds a " or a line break' })
  })

  test('sh: single quotes with \' written \'\\\'\', the folder or nothing, the two tries joined by ||, all on one line that ends with exit', () => {
    const made = scriptText('mac', { root: "/Users/b/it's here/orders", argv: ['/Users/b/.local/bin/claude', '-n', 'shop-orders', '--plugin-dir', '/Users/b/my tools/crew'], env: ENV, sessionId: SID })
    const command = "'/Users/b/.local/bin/claude' -n 'shop-orders' --plugin-dir '/Users/b/my tools/crew'"

    expect(made).toEqual({
      text: ['#!/bin/sh', ["cd '/Users/b/it'\\''s here/orders' || exit 1", "export GIT_TERMINAL_PROMPT='0'", "export GIT_CONFIG_VALUE_0='https://'", `${command} --resume '${SID}' || ${command} --session-id '${SID}'`, 'exit'].join('; '), ''].join('\n'),
    })
    expect(scriptText('linux', { root: '/code/orders', argv: ['claude'], env: {}, sessionId: SID })).toEqual({ text: `#!/bin/sh\ncd '/code/orders' || exit 1; 'claude' --resume '${SID}' || 'claude' --session-id '${SID}'; exit\n` })
  })

  test('a script is written again while its window runs (a changed setting, the layout becoming known): cmd and sh read nothing of the file once they started on what differs', () => {
    // Two texts of one member, of different lengths: the place where a shell stood in the old one is no line start in the new.
    const texts = (platform: 'windows' | 'linux'): string[] =>
      [['claude'], ['claude', '--model', 'opus']].map(argv => {
        const made = scriptText(platform, { root: platform === 'windows' ? 'C:\\code\\orders' : '/code/orders', argv, env: ENV, sessionId: SID })

        return 'text' in made ? made.text : ''
      })

    for (const text of texts('windows')) {
      const lines = text.split('\r\n')

      // cmd reads a batch file again after every command, from the place where it stood: what stands before the block
      // is the same in every script, the block is read whole, and it ends the file itself.
      // `setlocal`: what the block sets (the no-push variables) and the folder it enters leave with the script; a
      // window started by the office stays at a prompt afterwards (`cmd /k`), and it is his own again.
      expect(lines.slice(0, 4)).toEqual(['@echo off', 'chcp 65001 >nul', 'setlocal', '('])
      expect(lines.slice(-3)).toEqual(['exit /b', ')', ''])
    }

    // sh reads on where it stood too: everything is one line, and its last word is `exit`.
    for (const text of texts('linux')) expect(text.split('\n')).toEqual(['#!/bin/sh', expect.stringMatching(/^cd .*; exit$/), ''])
  })

  test('its name: .cmd on Windows, .command on macOS, .sh on Linux', () => {
    expect([scriptFile('orders', 'windows'), scriptFile('orders', 'mac'), scriptFile('orders', 'linux'), scriptFile('orders', 'wsl')]).toEqual(['orders.cmd', 'orders.command', 'orders.sh', 'orders.sh'])
  })

  test('written when its text differs, and made executable where that is a thing', async () => {
    const sys = fakeSys()
    const ran: string[][] = []

    sys.onExec(argv => {
      ran.push(argv)

      return { code: 0, stdout: '', stderr: '' }
    })

    expect(await writeScript(sys, '/o/.crew/open/orders.command', '#!/bin/sh\necho\n', 'mac')).toBe(true)
    expect(await writeScript(sys, '/o/.crew/open/orders.command', '#!/bin/sh\necho\n', 'mac')).toBe(false)
    expect(await writeScript(sys, '/o/.crew/open/orders.command', '#!/bin/sh\necho 2\n', 'mac')).toBe(true)
    expect(ran).toEqual([
      ['chmod', '+x', '/o/.crew/open/orders.command'],
      ['chmod', '+x', '/o/.crew/open/orders.command'],
    ])

    // A `.cmd` file keeps its CRLF on disk, is compared as the machine reads it back, and needs no mode.
    expect(await writeScript(sys, 'C:\\o\\.crew\\open\\orders.cmd', '@echo off\r\npause\r\n', 'windows')).toBe(true)
    expect(sys.files.get('C:\\o\\.crew\\open\\orders.cmd')).toBe('@echo off\r\npause\r\n')
    expect(await writeScript(sys, 'C:\\o\\.crew\\open\\orders.cmd', '@echo off\r\npause\r\n', 'windows')).toBe(false)
    expect(ran).toHaveLength(2)
  })
})

describe('the platform and the terminal', () => {
  test('Windows by the shape of the home folder, with no process; else one `uname -sr`', async () => {
    const asked: string[][] = []
    const machine = (home: string, printed: string | undefined) => {
      const sys = fakeSys({ home })

      sys.onExec(argv => {
        asked.push(argv)

        return printed === undefined ? { code: -1, stdout: '', stderr: 'no uname' } : { code: 0, stdout: printed, stderr: '' }
      })

      return sys
    }

    expect(await platformOf(machine('C:\\Users\\b', 'Linux 6.1'))).toBe('windows')
    expect(asked).toEqual([])
    expect(await platformOf(machine('/Users/b', 'Darwin 25.2.0\n'))).toBe('mac')
    expect(await platformOf(machine('/home/b', 'Linux 6.8.0-45-generic\n'))).toBe('linux')
    expect(await platformOf(machine('/home/b', 'Linux 5.15.153.1-microsoft-standard-WSL2\n'))).toBe('wsl')
    expect(await platformOf(machine('/home/b', undefined))).toBeUndefined()
    expect(asked).toEqual([
      ['uname', '-sr'],
      ['uname', '-sr'],
      ['uname', '-sr'],
      ['uname', '-sr'],
    ])
    expect(platformOfUname('')).toBeUndefined()
  })

  test('the start table: the script named from its own folder, never a full path', () => {
    const at = { name: 'orders', dir: '/o/.crew/open', script: '/o/.crew/open/orders.sh' }

    // `.\` on Windows: where `NoDefaultCurrentDirectoryInExePath` is set, cmd does not look in the current folder for
    // a name alone, and `/k orders.cmd` answers `'orders.cmd' is not recognized` in the folder that holds the file.
    expect(terminalArgv({ ...at, platform: 'windows' })).toEqual(['cmd.exe', '/d', '/c', 'start', 'cmd.exe', '/k', '.\\orders.cmd'])
    expect(terminalArgv({ ...at, platform: 'mac' })).toEqual(['open', 'orders.command'])

    const linux = terminalArgv({ ...at, platform: 'linux' }) ?? []

    expect([linux[0], linux[1], linux[3], linux[4]]).toEqual(['sh', '-c', 'sh', './orders.sh'])
    // One `sh -c` that tries each terminal in turn, in a session of its own, in the background, all three streams closed.
    expect(linux[2]).toContain('for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal xterm; do')
    expect(linux[2]).toContain('gnome-terminal) f=--;; xfce4-terminal) f=-x;; *) f=-e;;')
    expect(linux[2]).toContain('setsid "$t" "$f" "$1" </dev/null >/dev/null 2>&1 &')
    expect(linux[2]?.endsWith('exit 1')).toBe(true)
  })

  test('Linux under Windows: no terminal can be started', () => {
    expect(terminalArgv({ platform: 'wsl', name: 'orders', dir: '/o/.crew/open', script: '/o/.crew/open/orders.sh' })).toBeUndefined()
  })

  test('crew.terminal takes the table’s place: {script}, {dir} and {name} are filled in', () => {
    const at = { name: 'orders', dir: 'C:\\o\\.crew\\open', script: 'C:\\o\\.crew\\open\\orders.cmd' }

    expect(terminalArgv({ ...at, platform: 'windows', custom: ['wt.exe', '-d', '{dir}', 'cmd.exe', '/k', '.\\{name}.cmd'] })).toEqual(['wt.exe', '-d', 'C:\\o\\.crew\\open', 'cmd.exe', '/k', '.\\orders.cmd'])
    expect(terminalArgv({ ...at, platform: 'wsl', custom: ['my-term', '{script}'] })).toEqual(['my-term', 'C:\\o\\.crew\\open\\orders.cmd'])
    expect(terminalArgv({ ...at, platform: 'windows', custom: null })).toEqual(['cmd.exe', '/d', '/c', 'start', 'cmd.exe', '/k', '.\\orders.cmd'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
// What the rules make of an open window, and of a note that rides
// ---------------------------------------------------------------------------------------------------------------

const actionsOf = (world: World): Step[] => plan(inputOf(world))
const windowOf = (world: World, seat: string, state: 'open' | 'opening'): World => tweak(world, w => void (w.runtime.windows[seat] = state))
const note = (world: World, seat = 'orders', turns = 1): World => post(world, OFFICE, { from: OFFICE, to: MANAGER, kind: 'notice', ride: true, text: noteText(seat, turns, { text: 'Added the retry.', branch: '', commit: '', files: null }) })

describe('a seat whose window is open or opening', () => {
  test('is not able, whatever else holds for it, and is not started: its mail waits', () => {
    const world = post(newWorld(), MANAGER, { kind: 'order', to: 'orders', work: 'W-1', text: 'build it' })

    expect(actionsOf(world).map(step => step.do)).toEqual(['run'])

    for (const state of ['open', 'opening'] as const) {
      const held = windowOf(world, 'orders', state)

      expect(able(inputOf(held), 'orders')).toBe(false)
      expect(actionsOf(held)).toEqual([])
      // Nobody could be started: the office asks no `claude agents` for it.
      expect(startable(inputOf(held))).toEqual([])
    }
  })

  test('the pane’s row: elsewhere, with `window open` or `window opening`, and behind it how much waits', () => {
    const world = newWorld()
    const mail = post(world, MANAGER, { kind: 'order', to: 'orders', work: 'W-1', text: 'build it' })

    expect(phaseOf(inputOf(windowOf(world, 'orders', 'open')), 'orders')).toEqual({ phase: 'elsewhere', note: 'window open' })
    expect(phaseOf(inputOf(windowOf(world, 'orders', 'opening')), 'orders')).toEqual({ phase: 'elsewhere', note: 'window opening' })
    expect(phaseOf(inputOf(windowOf(mail, 'orders', 'open')), 'orders')).toEqual({ phase: 'elsewhere', note: 'window open · 1 waiting' })
    // Before a pause of the boss's own and before an error hold: the window is read first.
    expect(phaseOf(inputOf(windowOf(tweak(world, w => void ((w.host.seats.orders as { hold?: string }).hold = 'no mod')), 'orders', 'open')), 'orders').phase).toBe('elsewhere')
  })

  test('an order that does not reach it: the boss alone is told, the manager gets no urgent notice; a colleague’s ask is still answered in its name', () => {
    const patience = 15 * MINUTE
    const waiting = post(post(windowOf(newWorld(), 'orders', 'open'), 'payments', { kind: 'ask', to: 'orders', text: 'which queue?' }), MANAGER, { kind: 'order', to: 'orders', work: 'W-1', text: 'build it' })

    expect(actionsOf(advance(waiting, patience - 3 * SECOND))).toEqual([])

    const actions = actionsOf(advance(waiting, patience))

    expect(written(actions).map(draft => [draft.to, draft.text])).toEqual([['payments', 'orders is open in another terminal; decide without it and state the assumption']])
    expect(actions.filter(step => step.do === 'tell')).toEqual([{ do: 'tell', key: 'stuck:m1', text: 'orders is open in another terminal: order #m1 (W-1) waits' }])

    // A session that is only seen in the liveness list (no window of ours) still raises the notice.
    const elsewhere = tweak(waiting, w => {
      w.runtime.windows = {}
      w.runtime.elsewhere = ['orders']
    })

    expect(written(actionsOf(advance(elsewhere, patience))).map(draft => draft.to)).toEqual(['payments', MANAGER])
  })
})

describe('a note that rides (`ride: true`)', () => {
  test('never makes a hand-over due, however long it waits; it goes with the next one', () => {
    const world = note(newWorld())

    expect(actionsOf(world)).toEqual([])
    expect(actionsOf(advance(world, 24 * 60 * MINUTE))).toEqual([])

    // Mail that is due takes it along.
    const due = post(world, 'orders', { kind: 'tell', to: 'payments', text: 'fyi' })
    const report = tweak(due, w => void (w.host.pending[MANAGER] = [...(w.host.pending[MANAGER] ?? []), { id: 'or9', n: 9, ts: w.now, from: 'orders', to: MANAGER, kind: 'report', status: 'blocked', work: 'W-1', text: 'stuck' }]))

    expect(actionsOf(report).flatMap(step => (step.do === 'manager' ? [step.batch.map(env => env.id)] : []))).toEqual([['o1', 'or9']])
  })

  test('rides on the boss’s next prompt', () => {
    const world = note(newWorld())

    expect(rideAlong(world.host.pending[MANAGER] ?? []).map(env => env.id)).toEqual(['o1'])
  })

  test('is outside every count, the day’s budget too', () => {
    const crew = newWorld().crew
    const env: Envelope = { id: 'o1', n: 1, ts: NOON, from: OFFICE, to: MANAGER, kind: 'notice', text: 'x', ride: true }
    const day = 'day:2026-11-10'

    expect(statsOf(fold(newLedger(), env, crew, OFFICE), day).total).toBe(0)
    expect(statsOf(fold(newLedger(), { ...env, ride: undefined as unknown as boolean }, crew, OFFICE), day).total).toBe(1)
    // The cursor of the office's outbox moves all the same.
    expect(fold(newLedger(), env, crew, OFFICE).seq[OFFICE]).toBe(1)
  })

  test('stands under its own heading in the frame the manager reads, outside the count of messages', () => {
    const world = settle(note(newWorld()))
    const rides = world.host.pending[MANAGER] ?? []
    const report: Envelope = { id: 'or9', n: 9, ts: NOON, from: 'orders', to: MANAGER, kind: 'reply', re: 'm3', text: 'did it' }
    const ctx = { seat: MANAGER, crew: world.crew, ledger: world.host.ledger, cards: {}, files: {}, directory: false, again: false }
    const text = 'orders worked with the boss directly (1 turn): Added the retry. · files changed'

    expect(renderBatch([...rides, report], ctx)).toBe(['[crew] 1 message', '#or9 reply from orders · re m3\n  did it', '[crew] Work the boss did with a member directly', `#o1 notice from office\n  ${text}`].join('\n\n'))
    expect(bossContext([...rides, report], [], ctx)).toEqual([
      ['Team mail the boss has not seen; their message does not answer it.', '#or9 reply from orders · re m3\n  did it'].join('\n\n'),
      ['Work the boss did with a member directly', `#o1 notice from office\n  ${text}`].join('\n\n'),
    ])
    expect(bossContext(rides, [], ctx)).toEqual([['Work the boss did with a member directly', `#o1 notice from office\n  ${text}`].join('\n\n')])
  })
})
