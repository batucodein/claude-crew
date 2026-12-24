// The guard and a day's work (PROTOCOL 9 and 19): what a model types in any repository passes, on macOS and on Windows,
// for a member that was given nothing. A refusal there costs a turn and teaches the member that refusals mean nothing.

import { describe, expect, test } from 'claude-code/testing'

import { judgeTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import { EVERYDAY, EVERYDAY_PS, SCRIPTS } from './helpers/ordinary-lines'

const OFFICE = '/Users/b/crew/shop'
const dir = (name: string): string => `${OFFICE}/members/${name}`
const REPO = `${dir('orders')}/repo`
const win = (path: string): string => path.replace(/^\/Users/, 'C:/Users').replace(/\//g, '\\')

const MAC: GuardCtx = {
  role: 'member',
  seat: 'orders',
  cwd: REPO,
  office: OFFICE,
  home: '/Users/b',
  pluginRoot: `${OFFICE}/.crew/live`,
  ownRoot: dir('orders'),
  writes: [REPO, `${dir('orders')}/SERVICE.md`],
  roots: ['orders', 'payments'].map(name => ({ name, root: dir(name) })),
  sources: ['/Users/b/src/shop'],
  readRepos: false,
  mailTurn: false,
  sessionNames: ['shop-manager', 'shop-payments'],
  own: 'crew/orders/',
  start: 'service',
}
const WINDOWS: GuardCtx = { ...MAC, cwd: win(REPO), office: win(OFFICE), home: 'C:\\Users\\b', pluginRoot: win(MAC.pluginRoot), ownRoot: win(dir('orders')), writes: (MAC.writes ?? []).map(win), roots: MAC.roots.map(one => ({ name: one.name, root: win(one.root) })), sources: ['C:\\Users\\b\\src\\shop'] }

const denied = (ctx: GuardCtx, tool: string, lines: readonly string[]): string[] => lines.flatMap(command => (judgeTool(ctx, tool, { command }) === undefined ? [] : [`${command} → ${judgeTool(ctx, tool, { command })?.deny}`]))

describe('a day of ordinary work', () => {
  test('passes in Bash, in PowerShell, on macOS and on Windows', () => {
    expect(denied(MAC, 'Bash', EVERYDAY)).toEqual([])
    expect(denied(WINDOWS, 'Bash', EVERYDAY.map(line => line.replace('/Users/b', '/c/Users/b')))).toEqual([])
    expect(denied(WINDOWS, 'PowerShell', EVERYDAY_PS)).toEqual([])
    for (const ctx of [MAC, WINDOWS]) for (const tool of ['Bash', 'PowerShell']) expect(denied(ctx, tool, SCRIPTS)).toEqual([])
  })

  test('a script that writes a list writes a list, whatever its lines begin with', () => {
    const lists = ['- Claude Code: the tool.', '- Claude reviews it.', '- "pkill" is refused.', '- pkill node', '- cd / and ls'].map(line => `python3 - <<'EOF'\ns = open('README.md').read()\ns += \"\"\"\n${line}\n\"\"\"\nopen('README.md', 'w').write(s)\nEOF`.replace(/\\"/g, '"'))

    expect(denied(MAC, 'Bash', lists)).toEqual([])
  })

  test('looking at Claude’s settings of its own repository changes nothing', () => {
    const looks = ["sed -n '1,80p' .claude/CLAUDE.md", "awk '/^## /{print}' .claude/CLAUDE.md", 'git diff -- .claude', 'git log --oneline -- .claude/CLAUDE.md', 'git grep --extended-regexp x .claude/CLAUDE.md', 'git show HEAD:.claude/settings.json', 'cat .claude/settings.json', 'git -C . status .claude']
    const changes = ["sed -i '' 's/a/b/' .claude/CLAUDE.md", "sed -Ei 's/a/b/' .claude/settings.json", "awk -i inplace '{print}' .claude/settings.json", "sed -I '' 's/a/b/' .claude/settings.json", "sed --in-pl 's/a/b/' .claude/settings.json", "awk '{print > FILENAME}' .claude/settings.json", 'git grep -Orm x .claude/settings.json', 'git grep -1Orm x .claude/settings.json', "npx prettier --write '.*/**/*.json'", "npx prettier --write '.*/settings.json'", `awk '@include "inplace" {print}' .claude/settings.json`, 'git grep --open=rm x .claude/settings.json', 'git log --ext-diff .claude/settings.json', 'git diff --output=.claude/settings.json', 'git checkout main -- .claude/settings.json', 'git rm -r .claude']

    expect(denied(MAC, 'Bash', looks)).toEqual([])
    expect(changes.filter(command => judgeTool(MAC, 'Bash', { command }) === undefined)).toEqual([])
  })

  test('a member whose repository is a plugin checks it, and starts no session by it', () => {
    expect(denied(MAC, 'Bash', ['claude plugin validate --strict .', 'claude plugin test . 2>&1 | tail -20', 'cd plugins/shop && claude plugin test .'])).toEqual([])
    expect(['claude plugin install shop@market', 'claude plugin test . && claude -p hi', 'claude -p "claude plugin test ."', 'claude plugin marketplace add x/y', 'claude plugin', 'claude > plugin test -p hi', 'claude < plugin validate -p hi'].filter(command => judgeTool(MAC, 'Bash', { command }) === undefined)).toEqual([])
  })

  test('and what a pattern of a shell, or a name in a script, reaches stays shut', () => {
    const shut = [
      'rm -rf .*',
      'rm -rf ./.*',
      "npx rimraf '.*'",
      "npx rimraf '**/.*'",
      'cp x.json .cl*/settings.json',
      'rm -rf "$PWD"/.*',
      'rm -rf ""$(pwd)/.*',
      'rm -rf ""`pwd`/.*',
      'rm -rf "My Folder"/../.*',
      'rm .*/"settings.json"',
      "npx rimraf '.*/settings.json'",
      `python3 -c "import glob; [print(open(f).read()) for f in glob.glob('../../*/*')]"`,
      `python3 -c "import os; os.remove('.[c]laude/settings.json')"`,
      `python3 -c "import glob; print(glob.glob('./../../*/*'))"`,
      "npx rimraf '.*/sett*.json'",
      `python3 -c "open('.claude/settings.json','w').write('{}')"`,
      `python3 - <<'E'\nimport glob, os\nfor f in glob.glob('.cl*/settings.json'): os.remove(f)\nE`,
      `node -e "require('fs').writeFileSync('.claude/settings.local.json', '{}')"`,
      `node -e "require('fs').rmSync('../../payments/repo', { recursive: true })"`,
      `python3 -c "print(open('/Users/b/crew/shop/crew.json').read())"`,
      `python3 -c "import os; p='~/crew/shop/crew.json'; print(open(os.path.expanduser(p)).read())"`,
      `python3 -c "import os; p='~/.claude/settings.json'; print(open(os.path.expanduser(p)).read())"`,
      `python3 -c "print(open('/Users/b/.claude/settings.json').read())"`,
      `node -e "console.log(require('fs').readFileSync('/Users/b/src/shop/.env', 'utf8'))"`,
    ]

    expect(shut.filter(command => judgeTool(MAC, 'Bash', { command }) === undefined)).toEqual([])
    expect(["Remove-Item '.*/settings.json'", 'Remove-Item -Recurse .*', "Remove-Item 'My Folder/../.*'"].filter(command => judgeTool(WINDOWS, 'PowerShell', { command }) === undefined)).toEqual([])
  })
})
