import { describe, expect, test } from 'claude-code/testing'

import { guardTool } from '../src/core/guard'
import { rescueFile, rescueText } from '../src/core/live'
import { launcherFile, launcherPlugin, launcherText } from '../src/core/window'
import { initOffice, knownCrews, officeLauncher, openOffice } from '../src/host/setup'
import { held, loadCrew, registerCrew } from '../src/io/office'
import { pluginFlag, syncLauncher } from '../src/io/window'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

// The office folder and its launcher (design E22 and E23): the file the boss double-clicks to get the manager's
// terminal back, the folders `/crew init` makes, who takes the seat, and the list of the crews a machine knows.
// Windows cannot be run here: the launcher's bytes and the paths are held as text.

const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const HOME = '/Users/b'
const OFFICE = '/Users/b/crew/shop'
const PLUGIN = '/Users/b/tools/crew'
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002'
// The live folder as a launcher names it: from the `manager` folder, so it moves with the office.
const LIVE = "--plugin-dir '../.crew/live'"
const WIN_LIVE = '--plugin-dir "..\\.crew\\live"'
const WIN_IF = 'if exist "..\\.crew\\live\\hooks\\hooks.json" ('
const SH_IF = 'if [ -f ../.crew/live/hooks/hooks.json ]; then'

/** A machine on which `claude --version` answers like the CLI and `uname -sr` names `kind`; every command it ran is in `ran`. */
function machine(kind: 'Darwin 25.2.0' | 'Linux 6.8.0' | 'Linux 5.15.167.4-microsoft-standard-WSL2' | null = 'Darwin 25.2.0', home: string = HOME): FakeSys & { ran: { argv: string[]; cwd: string | undefined }[] } {
  const sys = fakeSys({ now: NOON, home })
  const ran: { argv: string[]; cwd: string | undefined }[] = []

  sys.onExec((argv, opts) => {
    ran.push({ argv, cwd: opts?.cwd })

    if (argv[0] === 'uname') return kind === null ? { code: 1, stdout: '', stderr: 'no uname' } : { code: 0, stdout: `${kind}\n`, stderr: '' }
    if (argv.includes('--version')) return { code: 0, stdout: '2.1.322 (Claude Code)\n', stderr: '' }

    return { code: 0, stdout: '', stderr: '' }
  })

  return Object.assign(sys, { ran })
}

async function made(sys: FakeSys, input: { cwd?: string; office?: string; product?: string } = {}): Promise<{ office: string; seated?: false }> {
  const done = await initOffice(sys, { product: input.product ?? 'shop', office: input.office ?? OFFICE, sessionId: SID, pluginRoot: PLUGIN, ...(input.cwd === undefined ? {} : { cwd: input.cwd }) })

  if ('error' in done) throw new Error(done.error)

  return done
}

describe('the launcher’s text (E23)', () => {
  test('its name: open-<name>.cmd on Windows, .command on macOS, .sh on Linux', () => {
    expect([launcherFile('shop', 'windows'), launcherFile('shop', 'mac'), launcherFile('shop', 'linux'), launcherFile('shop', 'wsl')]).toEqual(['open-shop.cmd', 'open-shop.command', 'open-shop.sh', 'open-shop.sh'])
  })

  test('Windows: the exact bytes, CRLF and no BOM; it enters the manager folder beside itself, takes the live folder when it is there, tries --resume, then --session-id', () => {
    const got = launcherText('windows', { claude: ['C:\\Users\\Ada K\\.local\\bin\\claude.exe'], plugin: 'D:\\Araçlar ı\\crew', sessionId: SID })
    const claude = '"C:\\Users\\Ada K\\.local\\bin\\claude.exe"'
    const flag = '--plugin-dir "D:\\Araçlar ı\\crew"'

    expect(got).toEqual({
      text: [
        '@echo off',
        'chcp 65001 >nul',
        'cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)',
        WIN_IF,
        `call ${claude} --resume ${SID} ${WIN_LIVE}`,
        `if errorlevel 1 call ${claude} --session-id ${SID} ${WIN_LIVE}`,
        'if errorlevel 1 pause',
        'exit /b',
        ')',
        '(',
        `call ${claude} --resume ${SID} ${flag}`,
        `if errorlevel 1 call ${claude} --session-id ${SID} ${flag}`,
        'if errorlevel 1 pause',
        'exit /b',
        ')',
        '',
      ].join('\r\n'),
    })
  })

  test('Windows: before the manager has a conversation the two tries are one line without an id', () => {
    const got = launcherText('windows', { claude: ['claude.exe'], plugin: 'C:\\tools\\crew', sessionId: '' })

    expect('text' in got ? got.text.split('\r\n') : []).toEqual(['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)', WIN_IF, `call "claude.exe" ${WIN_LIVE}`, 'if errorlevel 1 pause', 'exit /b', ')', '(', 'call "claude.exe" --plugin-dir "C:\\tools\\crew"', 'if errorlevel 1 pause', 'exit /b', ')', ''])
  })

  test('an installed mod is not named: the manager reads the user’s settings; the live folder is, since nothing else would load it', () => {
    expect(launcherText('windows', { claude: ['claude.exe'], sessionId: SID })).toEqual({
      text: ['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)', WIN_IF, `call "claude.exe" --resume ${SID} ${WIN_LIVE}`, `if errorlevel 1 call "claude.exe" --session-id ${SID} ${WIN_LIVE}`, 'if errorlevel 1 pause', 'exit /b', ')', '(', `call "claude.exe" --resume ${SID}`, `if errorlevel 1 call "claude.exe" --session-id ${SID}`, 'if errorlevel 1 pause', 'exit /b', ')', ''].join('\r\n'),
    })
    expect(launcherText('linux', { claude: ['claude'], sessionId: '' })).toEqual({ text: '#!/bin/sh\ncd "$(dirname "$0")/manager" || exit 1\n' + `${SH_IF} 'claude' ${LIVE}; else 'claude'; fi; exit\n` })
  })

  test('Windows: the script rules of a member’s window hold on the call lines (% four times, a closing \\ doubled, a " refused)', () => {
    const got = launcherText('windows', { claude: ['C:\\100% tools\\claude.exe'], plugin: 'D:\\crew\\', sessionId: '' })

    expect('text' in got ? got.text.split('\r\n')[9] : '').toBe('call "C:\\100%%%% tools\\claude.exe" --plugin-dir "D:\\crew\\\\"')
    expect(launcherText('windows', { claude: ['claude.exe'], plugin: 'D:\\cr"ew', sessionId: SID })).toEqual({ error: 'D:\\cr"ew holds a " or a line break' })
  })

  test('sh: the exact text; the folder is found from the file itself, the two tries are joined by ||', () => {
    const claude = "'/Users/b/.local/bin/claude'"
    const flag = "--plugin-dir '/Users/b/it'\\''s here/crew'"

    expect(launcherText('mac', { claude: ['/Users/b/.local/bin/claude'], plugin: "/Users/b/it's here/crew", sessionId: SID })).toEqual({
      text: ['#!/bin/sh', 'cd "$(dirname "$0")/manager" || exit 1', `${SH_IF} ${claude} --resume ${SID} ${LIVE} || ${claude} --session-id ${SID} ${LIVE}; else ${claude} --resume ${SID} ${flag} || ${claude} --session-id ${SID} ${flag}; fi; exit`, ''].join('\n'),
    })
    expect(launcherText('linux', { claude: ['claude'], plugin: '/opt/crew', sessionId: '' })).toEqual({ text: '#!/bin/sh\ncd "$(dirname "$0")/manager" || exit 1\n' + `${SH_IF} 'claude' ${LIVE}; else 'claude' --plugin-dir '/opt/crew'; fi; exit\n` })
  })

  test('a launcher is written again while it runs (its first session takes the seat, and the file then names that conversation): nothing of the file is read once claude was started', () => {
    const HEAD = ['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0manager" || (echo Crew: no manager folder beside this file & pause & exit /b 1)']

    for (const sessionId of ['', SID]) {
      const win = launcherText('windows', { claude: ['claude.exe'], plugin: 'C:\\tools\\crew', sessionId })
      const lines = 'text' in win ? win.text.split('\r\n') : []

      // cmd reads a batch file again after every command, from the place where it stood: what stands before the tries
      // is the same in every launcher, each way is one block (read whole), and each block ends the file itself.
      expect(lines.slice(0, 4)).toEqual([...HEAD, WIN_IF])
      expect(lines.filter(line => line === ')' || line === '(' || line === WIN_IF)).toEqual([WIN_IF, ')', '(', ')'])
      expect(lines[lines.indexOf(')') - 1]).toBe('exit /b')
      expect(lines[lines.indexOf(')') + 1]).toBe('(')
      expect(lines.slice(-3)).toEqual(['exit /b', ')', ''])

      // sh reads on where it stood too: the tries and the `exit` are one line, the last.
      const sh = launcherText('linux', { claude: ['claude'], plugin: '/opt/crew', sessionId })
      const last = 'text' in sh ? sh.text.split('\n').slice(2) : []

      expect(last).toEqual([expect.stringMatching(/; exit$/), ''])
    }
  })

  test('an id that is more than a plain word (a hand edit of crew.json) is not written into a command line: the launcher is the one without an id', () => {
    for (const odd of ['x & calc', 'a b', '$(id)', '%PATH%', '-rf']) {
      expect(launcherText('windows', { claude: ['claude.exe'], sessionId: odd })).toEqual(launcherText('windows', { claude: ['claude.exe'], sessionId: '' }))
      expect(launcherText('linux', { claude: ['claude'], sessionId: odd })).toEqual(launcherText('linux', { claude: ['claude'], sessionId: '' }))
    }
  })
})

describe('the launcher on disk (E23)', () => {
  test('only an office with a manager folder gets one', async () => {
    const sys = machine()

    await sys.write(`${OFFICE}/crew.json`, '{}')
    expect(await syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], platform: 'mac' })).toBeUndefined()
    expect([...sys.files.keys()]).toEqual([`${OFFICE}/crew.json`])
  })

  test('written when its text differs, made executable where that is a thing, and left alone when it holds the text already', async () => {
    const sys = machine()

    await made(sys)
    sys.ran.length = 0

    const text = launcherText('mac', { claude: ['claude'], plugin: PLUGIN, sessionId: SID })

    expect(await syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], plugin: PLUGIN, platform: 'mac' })).toEqual({ path: `${OFFICE}/open-shop.command` })
    expect(sys.files.get(`${OFFICE}/open-shop.command`)).toBe('text' in text ? text.text : '')
    expect(sys.ran.map(one => one.argv)).toEqual([
      ['chmod', '+x', `${OFFICE}/crew-back.command`],
      ['chmod', '+x', `${OFFICE}/open-shop.command`],
    ])

    // The same text again: no write, no chmod.
    await syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], plugin: PLUGIN, platform: 'mac' })
    expect(sys.ran).toHaveLength(2)

    // The manager's conversation changed: the file follows.
    await syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: OTHER, claude: ['claude'], plugin: PLUGIN, platform: 'mac' })
    expect(sys.files.get(`${OFFICE}/open-shop.command`)).toContain(`--resume ${OTHER}`)
  })

  test('Windows: beside crew.json, with the office’s own separator; a text that cannot be written is an answer', async () => {
    const sys = machine(null, 'C:\\Users\\b')

    await made(sys, { office: 'C:\\Users\\b\\crew\\shop' })
    expect(await syncLauncher(sys, { office: 'C:\\Users\\b\\crew\\shop', product: 'shop', sessionId: '', claude: ['claude.exe'], platform: 'windows' })).toEqual({ path: 'C:\\Users\\b\\crew\\shop\\open-shop.cmd' })
    expect(sys.files.get('C:\\Users\\b\\crew\\shop\\open-shop.cmd')).toContain('call "claude.exe"\r\n')
    expect(await syncLauncher(sys, { office: 'C:\\Users\\b\\crew\\shop', product: 'shop', sessionId: '', claude: ['C:\\a"b\\claude.exe'], platform: 'windows' })).toEqual({ error: 'C:\\a"b\\claude.exe holds a " or a line break' })
  })

  test('beside it, the rescue script: written when it is missing; written anew by the delivered Crew alone', async () => {
    const sys = machine()
    const file = `${OFFICE}/crew-back.command`
    const sync = (delivered?: boolean): Promise<unknown> => syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], platform: 'mac', ...(delivered === undefined ? {} : { delivered }) })

    await made(sys)
    await sync()
    expect(sys.files.get(file)).toBe(rescueText('mac'))

    // Another text: an older Crew's, or one a changed Crew would like to write. Only the delivered one replaces it.
    for (const delivered of [undefined, false]) {
      sys.files.set(file, '#!/bin/sh\n# as delivered\n')
      await sync(delivered)
      expect(sys.files.get(file)).toBe('#!/bin/sh\n# as delivered\n')
    }

    await sync(true)
    expect(sys.files.get(file)).toBe(rescueText('mac'))
  })

  test('a rescue script that cannot be written does not cost the launcher; an office without a manager folder gets neither', async () => {
    const sys = machine()
    const write = sys.write

    await made(sys)
    sys.write = async (path, text) => {
      if (path.includes('crew-back')) throw new Error('EPERM')

      await write(path, text)
    }

    expect(await syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], platform: 'mac' })).toEqual({ path: `${OFFICE}/open-shop.command` })
    expect(sys.logs).toEqual([`${OFFICE}/crew-back.command could not be written: EPERM`])

    const old = machine()

    await old.write(`${OFFICE}/crew.json`, '{}')
    await syncLauncher(old, { office: OFFICE, product: 'shop', sessionId: SID, claude: ['claude'], platform: 'mac', delivered: true })
    expect([...old.files.keys()]).toEqual([`${OFFICE}/crew.json`])
  })

  test('the folder the launcher names when there is no live folder: the one Crew was loaded from; for a session out of a live folder the source; never a live folder, and nothing for an installed Crew', () => {
    const sys = machine()
    const live = `${OFFICE}/.crew/live`

    expect(pluginFlag(sys, { pluginRoot: PLUGIN })).toEqual({ plugin: PLUGIN })
    expect(pluginFlag(sys, { pluginRoot: PLUGIN, source: '/elsewhere' })).toEqual({ plugin: PLUGIN })
    expect(pluginFlag(sys, { pluginRoot: `${HOME}/.claude/plugins/crew` })).toEqual({})
    expect(pluginFlag(sys, { pluginRoot: live, source: PLUGIN })).toEqual({ plugin: PLUGIN })
    expect(pluginFlag(sys, { pluginRoot: live, source: `${HOME}/.claude/plugins/crew` })).toEqual({})
    expect(pluginFlag(sys, { pluginRoot: live, source: '' })).toEqual({})
    // Nobody knows: what the file names already stays.
    expect(pluginFlag(sys, { pluginRoot: live, source: live })).toEqual({ keep: true })
    expect(pluginFlag(sys, { pluginRoot: live })).toEqual({ keep: true })
    // Another office's live folder is one too.
    expect(pluginFlag(sys, { pluginRoot: '/srv/crew/billing/.crew/live', source: PLUGIN })).toEqual({ plugin: PLUGIN })
    expect(pluginFlag(machine(null, 'C:\\Users\\b'), { pluginRoot: 'c:/Users/b/crew/shop/.Crew/LIVE', source: 'D:\\crew' })).toEqual({ plugin: 'D:\\crew' })
  })

  test('the folder a launcher names is read back out of its text, as it was handed in; none for an installed Crew, and never the live folder', () => {
    for (const platform of ['windows', 'mac'] as const) {
      const claude = ['C:\\100% x\\claude.exe']

      for (const plugin of ['D:\\crew', 'D:\\', "/Users/b/it's here/100% & ş '", '/x --plugin-dir y', undefined]) {
        for (const sessionId of [SID, '']) {
          const made = launcherText(platform, { claude, sessionId, ...(plugin === undefined ? {} : { plugin }) })

          expect(launcherPlugin(platform, 'text' in made ? made.text : '')).toBe(plugin)
        }
      }

      expect(launcherPlugin(platform, undefined)).toBeUndefined()
      expect(launcherPlugin(platform, 'his own')).toBeUndefined()
    }

    // One of an older Crew, with one way.
    expect(launcherPlugin('mac', `#!/bin/sh\n'claude' --resume ${SID} --plugin-dir '/opt/crew' || 'claude' --session-id ${SID} --plugin-dir '/opt/crew'; exit\n`)).toBe('/opt/crew')
  })

  test('a session out of the live folder that does not know the source leaves the folder the launcher names: the way to the delivered Crew is not lost', async () => {
    const sys = machine()
    const sync = (sessionId: string, from: { pluginRoot: string; source?: string }): Promise<unknown> => syncLauncher(sys, { office: OFFICE, product: 'shop', sessionId, claude: ['claude'], platform: 'mac', ...pluginFlag(sys, from) })
    const otherwise = (): string => (sys.files.get(`${OFFICE}/open-shop.command`) ?? '').split('; else ')[1] ?? ''
    const pluginRoot = `${OFFICE}/.crew/live`

    await made(sys)
    await sync(SID, { pluginRoot: PLUGIN })
    await sync(OTHER, { pluginRoot })
    expect(otherwise()).toBe(`'claude' --resume ${OTHER} --plugin-dir '${PLUGIN}' || 'claude' --session-id ${OTHER} --plugin-dir '${PLUGIN}'; fi; exit\n`)
    await sync(OTHER, { pluginRoot, source: '/elsewhere' })
    expect(otherwise()).toContain("--plugin-dir '/elsewhere'")
    // Known to be installed.
    await sync(OTHER, { pluginRoot, source: '' })
    expect(otherwise()).not.toContain('--plugin-dir')
  })

  test('the guard: the rescue script is a file only the boss changes, like the launcher', async () => {
    for (const platform of ['windows', 'mac', 'linux'] as const) {
      const file = `${OFFICE}/${rescueFile(platform)}`
      const ctx = { role: 'manager' as const, seat: 'manager', cwd: `${OFFICE}/manager`, office: OFFICE, home: HOME, pluginRoot: PLUGIN, roots: [], sealed: [file], readRepos: false, mailTurn: false, sessionNames: [] }

      expect(guardTool(ctx, 'Write', { file_path: file, content: '' })).toBe("That file is the office's own; the boss changes the team with /crew.")
      expect(guardTool(ctx, 'Bash', { command: `cd .. && sed -i s/a/b/ ${rescueFile(platform)}` })).toBe("That file is the office's own; the boss changes the team with /crew.")
    }
  })

  test('the guard: the launcher’s real name, on every kind of machine, is a file only the boss changes', async () => {
    for (const platform of ['windows', 'mac', 'linux', 'wsl'] as const) {
      const file = `${OFFICE}/${launcherFile('shop', platform)}`
      const ctx = { role: 'manager' as const, seat: 'manager', cwd: `${OFFICE}/manager`, office: OFFICE, home: HOME, pluginRoot: PLUGIN, roots: [], sealed: [file], readRepos: false, mailTurn: false, sessionNames: [] }

      expect(guardTool(ctx, 'Write', { file_path: file, content: '' })).toBe("That file is the office's own; the boss changes the team with /crew.")
      expect(guardTool(ctx, 'Bash', { command: `cd .. && sed -i s/a/b/ ${launcherFile('shop', platform)}` })).toBe("That file is the office's own; the boss changes the team with /crew.")

      // A member needs no list for it: the file lies in the office, outside its own folder.
      const copy = `${OFFICE}/members/orders/repo`
      const member = { role: 'member' as const, seat: 'orders', cwd: copy, office: OFFICE, home: HOME, pluginRoot: PLUGIN, ownRoot: `${OFFICE}/members/orders`, writes: [copy], roots: [], readRepos: false, mailTurn: false, sessionNames: [] }

      expect(guardTool(member, 'Write', { file_path: file, content: '' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    }
  })
})

describe('/crew init makes the office folder (E22)', () => {
  test('the office is kept as its real path: one typed through a link is registered, and answered, where it really lies', async () => {
    const sys = machine()

    await sys.write('/Volumes/disk/crews/keep.txt', '')
    sys.links.set('/Users/b/crews', '/Volumes/disk/crews')

    const done = await made(sys, { office: '~/crews/shop' })

    expect(done.office).toBe('/Volumes/disk/crews/shop')
    expect(sys.store.get('crew:shop')).toEqual({ office: '/Volumes/disk/crews/shop' })
    expect(sys.store.get(`seat:${SID}`)).toEqual({ office: '/Volumes/disk/crews/shop', seat: 'manager' })
  })

  test('the manager’s folder and the members’ folder are there from the start', async () => {
    const sys = machine()

    await made(sys)
    expect((await sys.real(`${OFFICE}/manager`))?.kind).toBe('dir')
    expect((await sys.real(`${OFFICE}/members`))?.kind).toBe('dir')
  })

  test('a session whose start folder is <office>/manager takes the seat at once; so does a caller that names no folder', async () => {
    for (const cwd of [`${OFFICE}/manager`, `${OFFICE}/manager/`, undefined]) {
      const sys = machine()
      const done = await made(sys, cwd === undefined ? {} : { cwd })
      const crew = await loadCrew(sys, OFFICE)

      expect(done).toEqual({ office: OFFICE })
      expect(crew.state === 'ok' ? crew.crew.manager.sessionId : '').toBe(SID)
      expect(sys.store.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })
    }
  })

  test('any other session stays what it is: the office has no manager yet, and the session has no seat', async () => {
    for (const cwd of ['/Users/b/code', OFFICE, `${OFFICE}/manager/deeper`, '/Users/b/other/manager']) {
      const sys = machine()
      const done = await made(sys, { cwd })
      const crew = await loadCrew(sys, OFFICE)

      expect(done).toEqual({ office: OFFICE, seated: false })
      expect(crew.state === 'ok' ? crew.crew.manager.sessionId : 'x').toBe('')
      expect(sys.store.has(`seat:${SID}`)).toBe(false)
      expect(sys.store.get('crew:shop')).toEqual({ office: OFFICE })
    }
  })

  test('a start folder spelled through a link is the manager’s folder all the same', async () => {
    const sys = machine()

    await sys.write('/Volumes/disk/shop/manager/.keep', '')
    sys.links.set('/Users/b/shop', '/Volumes/disk/shop')
    expect(await made(sys, { office: '/Volumes/disk/shop', cwd: '/Users/b/shop/manager' })).toEqual({ office: '/Volumes/disk/shop' })
  })
})

describe('/crew open and the manager’s folder (E22)', () => {
  test('an office with a manager folder is opened from that folder only: a session elsewhere takes no seat, and nothing in crew.json changes', async () => {
    const sys = machine()

    await made(sys, { cwd: `${OFFICE}/manager` })

    expect(await openOffice(sys, { target: 'shop', sessionId: OTHER, cwd: '/Users/b/code' })).toEqual({ office: OFFICE, product: 'shop', seated: false })

    const crew = await loadCrew(sys, OFFICE)

    expect(crew.state === 'ok' ? crew.crew.manager.sessionId : '').toBe(SID)
    expect(sys.store.has(`seat:${OTHER}`)).toBe(false)
    expect(sys.store.get(`seat:${SID}`)).toEqual({ office: OFFICE, seat: 'manager' })

    expect(await openOffice(sys, { target: OFFICE, sessionId: OTHER, cwd: `${OFFICE}/manager` })).toEqual({ office: OFFICE, product: 'shop' })
    expect(sys.store.get(`seat:${OTHER}`)).toEqual({ office: OFFICE, seat: 'manager' })
  })

  test('an office made before this has no manager folder and keeps today’s behaviour: the session that opens it takes the seat', async () => {
    const sys = machine()

    await made(sys)
    sys.files.delete(`${OFFICE}/manager/.keep`)

    expect(await openOffice(sys, { target: 'shop', sessionId: OTHER, cwd: '/Users/b/code' })).toEqual({ office: OFFICE, product: 'shop' })
    expect(sys.store.get(`seat:${OTHER}`)).toEqual({ office: OFFICE, seat: 'manager' })
  })
})

describe('the launcher of an office, for a session that is not its manager (E22, E23)', () => {
  test('written with no conversation for a new office, and the way a terminal is started for it: in the office folder, by the bare file name', async () => {
    const sys = machine('Darwin 25.2.0')

    await made(sys, { cwd: '/Users/b/code' })

    const way = await officeLauncher(sys, { office: OFFICE, pluginRoot: PLUGIN })

    expect(way).toEqual({ path: `${OFFICE}/open-shop.command`, argv: ['open', 'open-shop.command'] })
    expect(sys.files.get(`${OFFICE}/open-shop.command`)).toBe(`#!/bin/sh\ncd "$(dirname "$0")/manager" || exit 1\n${SH_IF} '${HOME}/.local/bin/claude' ${LIVE}; else '${HOME}/.local/bin/claude' --plugin-dir '${PLUGIN}'; fi; exit\n`)
  })

  test('typed in a session out of a live folder: the same text as from the source, and the rescue script is left as it is', async () => {
    const texts: (string | undefined)[] = []

    for (const input of [{ pluginRoot: PLUGIN }, { pluginRoot: '/srv/crew/billing/.crew/live', source: PLUGIN }]) {
      const sys = machine()

      await made(sys, { cwd: '/Users/b/code' })
      await sys.write(`${OFFICE}/crew-back.command`, 'older')
      await officeLauncher(sys, { office: OFFICE, ...input })
      texts.push(sys.files.get(`${OFFICE}/open-shop.command`), sys.files.get(`${OFFICE}/crew-back.command`))
    }

    expect(texts[2]).toBe(texts[0])
    expect([texts[1], texts[3]]).toEqual([rescueText('mac'), 'older'])
  })

  test('an installed mod is not named; an office that has a manager names its conversation', async () => {
    const sys = machine('Linux 6.8.0')

    await made(sys, { cwd: `${OFFICE}/manager` })

    const way = await officeLauncher(sys, { office: OFFICE, pluginRoot: `${HOME}/.claude/plugins/crew` })

    expect('path' in way ? way.path : '').toBe(`${OFFICE}/open-shop.sh`)
    expect('argv' in way ? way.argv?.slice(-1) : []).toEqual(['./open-shop.sh'])
    expect(sys.files.get(`${OFFICE}/open-shop.sh`)).toBe(`#!/bin/sh\ncd "$(dirname "$0")/manager" || exit 1\n${SH_IF} '${HOME}/.local/bin/claude' --resume ${SID} ${LIVE} || '${HOME}/.local/bin/claude' --session-id ${SID} ${LIVE}; else '${HOME}/.local/bin/claude' --resume ${SID} || '${HOME}/.local/bin/claude' --session-id ${SID}; fi; exit\n`)
  })

  test('Windows, as text: the .cmd file and `cmd.exe /d /c start cmd.exe /k .\\open-shop.cmd`; crew.terminal takes the table’s place', async () => {
    const sys = machine(null, 'C:\\Users\\b')
    const office = 'C:\\Users\\b\\crew\\shop'

    await made(sys, { office, cwd: 'C:\\code' })
    expect(await officeLauncher(sys, { office, pluginRoot: 'C:\\tools\\crew' })).toEqual({ path: `${office}\\open-shop.cmd`, argv: ['cmd.exe', '/d', '/c', 'start', 'cmd.exe', '/k', '.\\open-shop.cmd'] })
    expect(sys.files.get(`${office}\\open-shop.cmd`)).toContain('call "C:\\Users\\b\\.local\\bin\\claude.exe" --plugin-dir "C:\\tools\\crew"\r\nif errorlevel 1 pause\r\nexit /b\r\n)\r\n')

    const crew = JSON.parse(sys.files.get(`${office}\\crew.json`) ?? '{}') as Record<string, unknown>

    await sys.write(`${office}\\crew.json`, JSON.stringify({ ...crew, terminal: ['wt.exe', '-d', '{dir}', 'cmd.exe', '/k', '.\\{name}.cmd'] }))
    expect(await officeLauncher(sys, { office, pluginRoot: 'C:\\tools\\crew' })).toMatchObject({ argv: ['wt.exe', '-d', office, 'cmd.exe', '/k', '.\\open-shop.cmd'] })
  })

  test('Linux under Windows: the file is written and no terminal is started', async () => {
    const sys = machine('Linux 5.15.167.4-microsoft-standard-WSL2')

    await made(sys, { cwd: '/Users/b/code' })
    expect(await officeLauncher(sys, { office: OFFICE, pluginRoot: PLUGIN })).toEqual({ path: `${OFFICE}/open-shop.sh` })
    expect(sys.files.has(`${OFFICE}/open-shop.sh`)).toBe(true)
  })

  test('no launcher: a machine that cannot be told, a claude that is not found, an office with no manager folder', async () => {
    const untold = machine(null)

    await made(untold, { cwd: '/Users/b/code' })
    expect(await officeLauncher(untold, { office: OFFICE, pluginRoot: PLUGIN })).toEqual({ error: 'cannot tell which kind of machine this is (`uname` fails)' })

    const bare = machine()

    await made(bare, { cwd: '/Users/b/code' })
    bare.onExec(argv => (argv[0] === 'uname' ? { code: 0, stdout: 'Darwin 25.2.0\n', stderr: '' } : { code: 1, stdout: '', stderr: '' }))
    expect(await officeLauncher(bare, { office: OFFICE, pluginRoot: PLUGIN })).toEqual({ error: 'claude not found — set claudePath in crew.json' })

    const old = machine()

    await made(old)
    old.files.delete(`${OFFICE}/manager/.keep`)
    expect(await officeLauncher(old, { office: OFFICE, pluginRoot: PLUGIN })).toEqual({ error: 'no manager folder' })
  })
})

describe('the crews this machine knows (E22: `/crew open` with no name)', () => {
  test('the row `crews` is kept at init and at open, name to folder', async () => {
    const sys = machine()

    await made(sys)
    expect(sys.store.get('crews')).toEqual({ shop: OFFICE })
    await made(sys, { product: 'billing', office: '/srv/crew/billing' })
    expect(sys.store.get('crews')).toEqual({ shop: OFFICE, billing: '/srv/crew/billing' })

    sys.store.delete('crews')
    await openOffice(sys, { target: '/srv/crew/billing', sessionId: OTHER, cwd: '/' })
    expect(sys.store.get('crews')).toEqual({ billing: '/srv/crew/billing' })
  })

  test('a row that cannot be read or written does not stand in the way of an office', async () => {
    const sys = machine()
    const set = sys.storeSet

    sys.storeSet = async (name, value) => {
      if (name === 'crews') throw new Error('store is read-only')

      await set(name, value)
    }

    await registerCrew(sys, 'shop', OFFICE)
    expect(sys.store.get('crew:shop')).toEqual({ office: OFFICE })
  })

  test('the row and the folders under the default place, each once, by the name its crew.json holds; a folder that holds no crew any more is left out', async () => {
    const sys = machine()

    expect(await knownCrews(sys)).toEqual([])

    await made(sys)
    await made(sys, { product: 'billing', office: '/srv/crew/billing' })
    // One under the default place that the row does not know (the registry was lost), and a folder there that is no office.
    await made(sys, { product: 'atlas', office: `${HOME}/crew/atlas` })
    await sys.write(`${HOME}/crew/notes/todo.md`, 'x')
    sys.store.set('crews', { shop: OFFICE, billing: '/srv/crew/billing', gone: '/srv/crew/gone' })

    expect(await knownCrews(sys)).toEqual([
      { name: 'atlas', office: `${HOME}/crew/atlas` },
      { name: 'billing', office: '/srv/crew/billing' },
      { name: 'shop', office: OFFICE },
    ])
  })
})

describe('the crews this machine knows: offices made before the row `crews`', () => {
  test('an office outside the default place that only its own row `crew:<name>` names is listed; a row that was emptied or names no crew is not', async () => {
    const sys = machine()

    // Made and registered before this: `crew:<name>` is there, the row `crews` does not hold it.
    await made(sys, { product: 'legacy', office: '/srv/old/legacy' })
    await made(sys)
    sys.store.delete('crews')
    sys.store.set('crew:gone', { office: '/srv/old/gone' })
    sys.store.set('crew:odd', null)
    sys.store.set(`seat:${SID}`, { office: '/srv/old/other', seat: 'manager' })

    expect(await knownCrews(sys)).toEqual([
      { name: 'legacy', office: '/srv/old/legacy' },
      { name: 'shop', office: OFFICE },
    ])
  })

  test('two crews of one name, both outside the default place: the rows by name know the last one, its seat names the other', async () => {
    const sys = machine()

    await made(sys, { product: 'shop', office: '/srv/first/shop' })
    await made(sys, { product: 'shop', office: '/srv/second/shop' })
    sys.store.set('seat:cccccccc-0000-4000-8000-000000000000', { office: '/srv/first/shop', seat: 'manager' })
    expect([sys.store.get('crew:shop'), sys.store.get('crews')]).toEqual([{ office: '/srv/second/shop' }, { shop: '/srv/second/shop' }])
    expect(await knownCrews(sys)).toEqual([
      { name: 'shop', office: '/srv/second/shop' },
      { name: 'shop', office: '/srv/first/shop' },
    ])
  })

  test('a store whose keys cannot be listed: the row and the default place are listed all the same', async () => {
    const sys = machine()

    await made(sys)

    expect(await knownCrews({ ...sys, storeKeys: async () => Promise.reject(new Error('locked')) })).toEqual([{ name: 'shop', office: OFFICE }])
  })
})

describe('whether an office beats for a folder (E22: a look that writes nothing)', () => {
  test('held while another office’s beat is fresh; not by an old beat, a stopped office, or this process’s own', async () => {
    const sys = machine()

    expect(await held(sys, OFFICE, 'mine', NOON)).toBe(false)
    sys.store.set(`office:${OFFICE}`, { nonce: 'other', beat: NOON - 10_000 })
    expect(await held(sys, OFFICE, 'mine', NOON)).toBe(true)
    expect(await held(sys, OFFICE, 'other', NOON)).toBe(false)
    expect(await held(sys, OFFICE, 'mine', NOON + 45_000)).toBe(false)
    sys.store.set(`office:${OFFICE}`, { nonce: 'other', beat: 0 })
    expect(await held(sys, OFFICE, 'mine', NOON)).toBe(false)
    // Nothing was written by looking.
    expect(sys.store.get(`office:${OFFICE}`)).toEqual({ nonce: 'other', beat: 0 })
  })
})
