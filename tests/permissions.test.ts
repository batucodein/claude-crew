import { describe, expect, test } from 'claude-code/testing'

import {
  CATALOG,
  EVERY,
  PERMISSION_IDS,
  REMOTE_IDS,
  RIGHTS_HEAD,
  TOOL_IDS,
  allowed,
  beyondStart,
  denied,
  differs,
  everyItem,
  givenWith,
  hostOf,
  isPermission,
  itemLabel,
  itemOf,
  itemWord,
  mayUseServer,
  mayUseSkill,
  needLabel,
  openThrough,
  permissionOf,
  pluginName,
  reachesRemote,
  readGrants,
  readItems,
  rightsLine,
  rightsText,
  serverInTool,
  serverKey,
  serverOfTool,
  startRights,
  takenWith,
  toolInTool,
} from '../src/core/permissions'
import type { Item, PermissionId, Rights } from '../src/core/permissions'

const may = (...ids: PermissionId[]): Item[] => ids.map(id => ({ kind: 'may', id }))
const rights = (over: Partial<Omit<Rights, 'may'>> & { may?: Partial<Rights['may']> } = {}): Rights => {
  const start = startRights('service')

  return { ...start, ...over, may: { ...start.may, ...over.may } }
}
const USAGE = 'usage'

describe('the catalog', () => {
  test('every id once, in the order it is listed in; a label that reads behind "may", on one line', () => {
    expect(PERMISSION_IDS).toEqual(['edit', 'run', 'push', 'push-any', 'read-remote', 'pr', 'merge', 'issues', 'pipelines', 'publish', 'admin', 'web', 'agents', 'settings'])
    expect(new Set(PERMISSION_IDS).size).toBe(PERMISSION_IDS.length)

    for (const one of CATALOG) {
      expect(one.label).toMatch(/^[a-z][^\n.]+$/)
      expect(permissionOf(one.id)).toBe(one)
      for (const other of [...one.needs, ...one.holds]) expect(isPermission(other)).toBe(true)
    }
  })

  test('at the start nothing of the remote side and no settings; a member without a repository may use the web and helper agents', () => {
    const on = (kind: 'service' | 'custom'): string[] => PERMISSION_IDS.filter(id => startRights(kind).may[id])

    expect(on('service')).toEqual(['edit', 'run'])
    expect(on('custom')).toEqual(['edit', 'run', 'web', 'agents'])
    expect(startRights('custom')).toMatchObject({ skills: [], servers: [], plugins: [] })
    // Written to by nobody who got it before.
    startRights('service').may.push = true
    expect(startRights('service').may.push).toBe(false)
    expect(TOOL_IDS).toEqual(['edit', 'run', 'web', 'agents'])
    expect(reachesRemote(startRights('custom'))).toBe(false)
    for (const id of REMOTE_IDS) expect(reachesRemote(rights({ may: { [id]: true } }))).toBe(true)
  })
})

describe('what is typed', () => {
  test('an id, one of the other words for it, or a name behind its kind', () => {
    expect(itemOf('pr')).toEqual({ kind: 'may', id: 'pr' })
    expect(itemOf(' PRs ')).toEqual({ kind: 'may', id: 'pr' })
    expect(['pull-requests', 'work-items', 'boards', 'ci', 'release', 'subagents', 'user', 'read', 'shell', 'force-push'].map(word => itemOf(word))).toEqual(may('pr', 'issues', 'issues', 'pipelines', 'publish', 'agents', 'settings', 'read-remote', 'run', 'push-any'))
    expect(itemOf('skill:products-manual')).toEqual({ kind: 'skill', name: 'products-manual' })
    expect(itemOf('Skills:manual:wording')).toEqual({ kind: 'skill', name: 'manual:wording' })
    expect(itemOf('mcp:claude.ai Gmail')).toEqual({ kind: 'mcp', name: 'claude.ai Gmail' })
    expect(itemOf('mcp:plugin:gitkit:github')).toEqual({ kind: 'mcp', name: 'plugin:gitkit:github' })
    expect(itemOf('plugin:manual')).toEqual({ kind: 'plugin', name: 'manual' })
    expect(itemOf('mcp:*')).toEqual({ kind: 'mcp', name: EVERY })
    for (const none of ['', 'prr', 'skill:', 'skill: ', ':x', 'mcp', 'tool:Bash']) expect(itemOf(none)).toBeUndefined()
  })

  test('as it is typed and as it reads behind "may"', () => {
    const items = ['pr', 'skill:x', 'mcp:*', 'plugin:manual'].map(word => itemOf(word) as Item)

    expect(items.map(itemWord)).toEqual(['pr', 'skill:x', 'mcp:*', 'plugin:manual'])
    expect(items.map(itemLabel)).toEqual(['open, change and comment on pull requests', 'skill x', 'every MCP server', 'plugin manual'])
    expect(['merge', 'skill:x', 'mcp:github', 'claude', 'something'].map(needLabel)).toEqual(['approve and merge pull requests', 'skill x', 'MCP server github', "Claude Code's own check", 'something'])
  })

  test('several items: spaces or commas between them, each once; the first word that is none is named', () => {
    expect(readItems(['push,pr', 'PR', ',', 'skill:x'])).toEqual({ items: [...may('push', 'pr'), { kind: 'skill', name: 'x' }], everything: false })
    expect(readItems(['everything'])).toEqual({ items: [], everything: true })
    expect(readItems(['*', 'edit'])).toEqual({ items: may('edit'), everything: true })
    expect(readItems(['pr', 'tests'])).toEqual({ error: 'no permission or item "tests" · /crew catalog' })
  })

  test('several members in one line, a stroke that stands alone between them', () => {
    expect(readGrants(['orders', 'pr', '/', 'payments,docs', 'skill:a', 'web', '/', 'all', 'read'], USAGE)).toEqual({
      grants: [
        { who: ['orders'], items: may('pr'), everything: false },
        { who: ['payments', 'docs'], items: [{ kind: 'skill', name: 'a' }, ...may('web')], everything: false },
        { who: ['all'], items: may('read-remote'), everything: false },
      ],
    })

    for (const none of [[], ['orders'], ['orders', 'pr', '/'], ['/', 'orders', 'pr'], [',', 'pr']]) expect(readGrants(none, USAGE)).toEqual({ error: USAGE })
    expect(readGrants(['orders', 'nonsense'], USAGE)).toEqual({ error: 'no permission or item "nonsense" · /crew catalog' })
  })
})

describe('giving and taking', () => {
  test('a permission is given with what it holds and with what it is of no use without', () => {
    expect(givenWith('push-any')).toEqual(['push-any', 'push'])
    expect(givenWith('pr')).toEqual(['pr', 'push', 'read-remote'])
    expect(givenWith('web')).toEqual(['web'])

    const { rights: next, added } = allowed(rights(), may('pr'))

    expect(added).toEqual(may('push', 'read-remote', 'pr'))
    expect(PERMISSION_IDS.filter(id => next.may[id])).toEqual(['edit', 'run', 'push', 'read-remote', 'pr'])
    // Given again: nothing is new.
    expect(allowed(next, may('pr', 'push'))).toEqual({ rights: next, added: [] })
  })

  test('taken away with it: what holds it and what is of no use without it; what had come along stays and is named', () => {
    expect(takenWith('push').sort()).toEqual(['pr', 'push', 'push-any'])
    expect(takenWith('read-remote').sort()).toEqual(['admin', 'issues', 'merge', 'pipelines', 'pr', 'read-remote'])
    expect(takenWith('edit')).toEqual(['edit'])

    const given = allowed(rights(), may('pr')).rights
    const without = denied(given, may('pr'))

    expect(without.removed).toEqual(may('pr'))
    expect(without.still).toEqual(['push', 'read-remote'])
    // Both named: nothing is left of what `allow pr` gave.
    expect(denied(given, may('pr', 'push', 'read-remote'))).toMatchObject({ rights: rights(), removed: may('push', 'read-remote', 'pr'), still: [] })
    expect(denied(given, may('push'))).toMatchObject({ removed: may('push', 'pr'), still: ['read-remote'] })
    expect(denied(rights(), may('merge'))).toEqual({ rights: rights(), removed: [], still: [], stuck: [] })
  })

  test('every permission that is on has what it needs, whatever was given and taken in whatever order', () => {
    let now = rights()

    for (let turn = 0; turn < 400; turn++) {
      const id = PERMISSION_IDS[(turn * 7 + Math.floor(turn / 5)) % PERMISSION_IDS.length] as PermissionId

      now = turn % 3 === 0 ? denied(now, may(id)).rights : allowed(now, may(id)).rights
      for (const one of PERMISSION_IDS) if (now.may[one]) for (const other of [...permissionOf(one).needs, ...permissionOf(one).holds]) expect(now.may[other]).toBe(true)
    }
  })

  test('names: sorted, each once; every one stands for all; what is had with something wider has to be named itself', () => {
    const skill = (name: string): Item => ({ kind: 'skill', name })
    const given = allowed(rights(), [skill('b'), skill('a'), skill('b'), { kind: 'plugin', name: 'manual@market' }]).rights

    expect(given.skills).toEqual(['a', 'b'])
    expect(allowed(given, [skill(EVERY)])).toMatchObject({ rights: { skills: [EVERY] }, added: [skill(EVERY)] })
    expect(denied(given, [skill('a')])).toMatchObject({ rights: { skills: ['b'] }, removed: [skill('a')], stuck: [] })
    // A skill of an assigned plugin, one of `*`, and one it never had.
    expect(denied(given, [skill('manual:wording')]).stuck).toEqual([{ item: skill('manual:wording'), through: { kind: 'plugin', name: 'manual@market' } }])
    expect(denied(rights({ servers: [EVERY] }), [{ kind: 'mcp', name: 'github' }]).stuck).toEqual([{ item: { kind: 'mcp', name: 'github' }, through: { kind: 'mcp', name: EVERY } }])
    expect(denied(given, [skill('zzz')])).toMatchObject({ removed: [], stuck: [] })

    // Named by itself and had with its plugin too: out of its own list, and still had, so it is told as that and not as gone.
    const both = rights({ skills: ['manual:wording'], plugins: ['manual@market'], servers: ['github', EVERY] })

    expect(denied(both, [skill('manual:wording')])).toMatchObject({ rights: { skills: [], plugins: ['manual@market'] }, removed: [], stuck: [{ item: skill('manual:wording'), through: { kind: 'plugin', name: 'manual@market' } }] })
    expect(denied(both, [{ kind: 'mcp', name: 'github' }])).toMatchObject({ rights: { servers: [EVERY] }, removed: [], stuck: [{ item: { kind: 'mcp', name: 'github' }, through: { kind: 'mcp', name: EVERY } }] })
    // Told by the names it had.
    expect(denied(given, [skill(EVERY)])).toMatchObject({ rights: { skills: [] }, removed: [skill('a'), skill('b')] })
    expect(denied(rights({ skills: [EVERY] }), [skill(EVERY)])).toMatchObject({ rights: { skills: [] }, removed: [skill(EVERY)] })
  })

  test('everything: all there is, and back to the start of the kind', () => {
    const all = allowed(rights(), everyItem()).rights

    expect(PERMISSION_IDS.every(id => all.may[id])).toBe(true)
    expect(all).toMatchObject({ skills: [EVERY], servers: [EVERY], plugins: [EVERY] })
    expect(denied(all, beyondStart(all, 'service')).rights).toEqual(startRights('service'))
    expect(denied(all, beyondStart(all, 'custom')).rights).toEqual(startRights('custom'))
    // What was taken from the start is not given back by taking everything.
    expect(denied(rights({ may: { edit: false } }), beyondStart(rights({ may: { edit: false } }), 'service')).rights.may.edit).toBe(false)
  })

  test('nothing given is written to: both answer with new rights', () => {
    const before = rights({ skills: ['a'] })
    const copy = JSON.stringify(before)

    allowed(before, [...may('admin'), { kind: 'skill', name: 'b' }])
    denied(before, [...may('edit'), { kind: 'skill', name: 'a' }])
    expect(JSON.stringify(before)).toBe(copy)
  })
})

describe('names in use', () => {
  test('a skill: by its own name, with its plugin, with every one; the stroke somebody types before it is no part of it', () => {
    expect(mayUseSkill({ skills: ['ux'], plugins: [] }, '/ux')).toBe(true)
    expect(mayUseSkill({ skills: ['ux'], plugins: [] }, 'uxx')).toBe(false)
    expect(mayUseSkill({ skills: ['manual:ux'], plugins: [] }, 'ux')).toBe(false)
    expect(mayUseSkill({ skills: [], plugins: ['manual@market'] }, 'manual:ux')).toBe(true)
    expect(mayUseSkill({ skills: [], plugins: ['manual@market'] }, 'manually:ux')).toBe(false)
    expect(mayUseSkill({ skills: [EVERY], plugins: [] }, 'anything')).toBe(true)
    expect(pluginName('manual@market')).toBe('manual')
  })

  test('a server by the name of its tools: every sign but letters, digits, _ and - reads as _', () => {
    expect(serverKey('claude.ai Gmail')).toBe('claude_ai_Gmail')
    expect(mayUseServer({ servers: ['claude.ai Gmail'], plugins: [] }, 'claude_ai_Gmail')).toBe(true)
    expect(mayUseServer({ servers: [], plugins: ['gitkit@market'] }, 'plugin:gitkit:github')).toBe(true)
    expect(mayUseServer({ servers: ['git'], plugins: [] }, 'github')).toBe(false)
    expect(serverInTool('mcp__github__create_issue')).toBe('github')
    expect(serverInTool('Bash')).toBeUndefined()
    expect(toolInTool('mcp__github__create_issue')).toBe('create_issue')

    const some = { servers: ['a', 'a__b'], plugins: ['gitkit@market'] }

    expect(serverOfTool(some, 'mcp__a__b__run')).toBe('a__b')
    expect(serverOfTool(some, 'mcp__a__run')).toBe('a')
    expect(serverOfTool(some, 'mcp__ab__run')).toBeUndefined()
    expect(serverOfTool(some, 'mcp__plugin_gitkit_github__run')).toBe('plugin:gitkit')
    expect(serverOfTool(some, 'Read')).toBeUndefined()
    expect(serverOfTool({ servers: [EVERY], plugins: [] }, 'mcp__x__y')).toBe('')
  })
})

describe('what is shown and told', () => {
  test('one line, and what differs from the start', () => {
    const now = rights({ may: { pr: true, push: true, edit: false }, skills: ['ux'], servers: ['github'], plugins: ['manual@market'] })

    expect(rightsLine(now)).toBe('run · push · pr · skill ux · mcp github · plugin manual')
    expect(differs(now, 'service')).toEqual({ more: [...may('push', 'pr'), { kind: 'skill', name: 'ux' }, { kind: 'mcp', name: 'github' }, { kind: 'plugin', name: 'manual' }], less: may('edit') })
    expect(openThrough(now, 'edit')).toBe('run')
    expect(openThrough(rights({ may: { edit: false, run: false } }), 'edit')).toBeUndefined()
    expect(openThrough(now, 'pr')).toBeUndefined()
  })

  test('the member reads nothing of it as long as it was given nothing beyond its own folder', () => {
    expect(rightsText(startRights('service'), { own: 'crew/orders/' })).toBe('')
    expect(rightsText(startRights('custom'), { own: 'crew/notes/', host: 'GitHub' })).toBe('')
  })

  test('what it may do, one line each, and the server its repository lies on', () => {
    const now = allowed(rights(), [...may('pr', 'issues'), { kind: 'skill', name: 'ux' }, { kind: 'plugin', name: 'manual@market' }]).rights

    expect(rightsText(now, { own: 'crew/orders/', host: 'GitHub' })).toBe(
      [RIGHTS_HEAD, '  push your own branches, each by its name and without force: git push -u origin crew/orders/<work>', '  read pull requests, issues, work items and pipelines', '  open, change and comment on pull requests', '  create, change and close issues and work items', '  skill ux', '  plugin manual', 'Type such a command as a line of its own, at the top of your repository.', 'The repository lies on GitHub: gh pr, gh issue, gh run.', "An answer to a comment on a line of a pull request: gh api 'repos/{owner}/{repo}/pulls/<number>/comments/<id>/replies' -f 'body=<text>'."].join('\n'),
    )
    expect(rightsText(allowed(rights(), may('issues')).rights, { own: 'crew/orders/', host: 'GitHub' })).not.toContain('gh api')
    // On Azure DevOps `az repos pr` has no word for a comment: the way is named.
    expect(rightsText(now, { own: 'crew/orders/', host: 'Azure DevOps' })).toContain('az devops invoke --area git --resource pullRequestThreads')
    expect(rightsText(now, { own: 'crew/orders/', host: 'Azure DevOps' })).toContain('Claude Code may refuse that one: then say in your report what it was to say.')
    // At a desk of its own no form of a command passes by itself, so none is asked for.
    expect(rightsText(now, { own: 'crew/notes/', desk: true })).not.toContain('Type such a command')
    // Pushing anywhere says it all: the narrower line is not beside it.
    expect(rightsText(allowed(rights(), may('push-any')).rights, { own: 'crew/orders/' })).toBe([RIGHTS_HEAD, '  push to any branch, with force, delete branches, push tags', 'Type such a command as a line of its own, at the top of your repository.'].join('\n'))
  })

  test('what works from the next start only is not told as something it can do now', () => {
    const now = allowed(rights(), [...may('push'), { kind: 'skill', name: 'ux' }]).rights

    expect(rightsText(now, { own: 'crew/orders/', later: [...may('push'), { kind: 'skill', name: 'ux' }] })).toBe([RIGHTS_HEAD, '  from your next start: push, skill:ux'].join('\n'))
  })
})

test('the server a repository lies on, by the address of its remote', () => {
  for (const address of ['https://github.com/a/b.git', 'git@github.com:a/b.git', 'ssh://git@github.com/a/b', 'ssh://git@ssh.github.com:443/a/b.git', 'https://acme.ghe.com/a/b']) expect(hostOf(address)).toBe('GitHub')
  for (const address of ['https://dev.azure.com/org/project/_git/repo', 'https://org@dev.azure.com/org/project/_git/repo', 'git@ssh.dev.azure.com:v3/org/project/repo', 'https://org.visualstudio.com/project/_git/repo', 'org@vs-ssh.visualstudio.com:v3/org/project/repo', 'https://tfs.acme.local/tfs/Coll/project/_git/repo']) expect(hostOf(address)).toBe('Azure DevOps')
  for (const address of ['https://gitlab.com/a/b.git', '/Users/b/code/x.git', 'C:\\code\\x.git', '', 'https://notgithub.com/a/b', 'https://example.com/github.com/a']) expect(hostOf(address)).toBeUndefined()
})
