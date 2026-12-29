// What a submanager may touch (PROTOCOL 21): the folders of its members and of whoever works for it, the work items it has
// a part in, and one folder of its own in each of those. The rules every member has are in tests/guard.test.ts and
// tests/guard-copies.test.ts; which places it has is `leadPlaces` in src/core/config.ts, asked here as it is there.

import { describe, expect, test } from 'claude-code/testing'

import { findMember, leadPlaces, memberDir, rightsOf } from '../src/core/config'
import { granted, guardTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import type { CrewFile, Ledger } from '../src/core/types'
import { OFFICE, WIN_OFFICE, books, modular, order, placed, withSub } from '../tests/helpers/modules'
import { EVERYTHING } from '../tests/helpers/rights'

const CREW = modular()
/** `billing` leads a part of W-3 and has given `payments` its piece; `orders` works on W-3 for `sales`, and on W-4 for `billing`, from before it was moved. */
const OPEN = books(order('manager', 'billing', 'W-3'), order('billing', 'payments', 'W-3'), order('manager', 'sales', 'W-3'), order('sales', 'orders', 'W-3'), order('billing', 'orders', 'W-4'), order('manager', 'catalog', 'W-9'))

/** The context as src/member/member.ts builds it for a member at a desk, with the places of a submanager. */
function ctx(seat = 'billing', crew: CrewFile = CREW, ledger: Pick<Ledger, 'open'> = OPEN, over: Partial<GuardCtx> = {}): GuardCtx {
  const office = over.office ?? OFFICE
  const me = findMember(crew, seat)
  const lead = leadPlaces(crew, ledger, office, seat)

  if (me === undefined) throw new Error(`no ${seat}`)

  return {
    role: 'member',
    seat,
    cwd: me.root,
    office,
    home: '/Users/b',
    pluginRoot: '/Users/b/tools/crew',
    ownRoot: me.root,
    ...(lead === undefined ? {} : { lead }),
    roots: crew.members.filter(one => one.name !== seat).map(one => ({ name: one.name, root: one.worktree === undefined ? one.root : memberDir(office, one.name) })),
    sources: crew.members.flatMap(one => (one.source === undefined ? [] : [one.source])),
    readRepos: false,
    mailTurn: false,
    sessionNames: crew.members.map(one => `shop-${one.name}`),
    rights: rightsOf(crew, me),
    start: 'custom',
    ...over,
  }
}

const at = (path: string): string => (path.startsWith('/') || path.startsWith('~') ? path : `${OFFICE}/${path}`)
type Way = 'read' | 'write' | 'edit' | 'grep' | 'glob'
const CALLS: Record<Way, (path: string) => [string, Record<string, unknown>]> = {
  read: path => ['Read', { file_path: path }],
  write: path => ['Write', { file_path: path, content: 'x' }],
  edit: path => ['Edit', { file_path: path, old_string: 'a', new_string: 'b' }],
  grep: path => ['Grep', { pattern: 'x', path }],
  glob: path => ['Glob', { pattern: `${path}/**/*.md` }],
}
const call = (way: Way, path: string, on: GuardCtx = ctx()): string | undefined => guardTool(on, ...CALLS[way](at(path)))

const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const PLACES = 'Beside your own folder you read these, each by itself: work/W-3, work/W-4, work/modules, members/orders, members/payments, /Users/b/code/invoices.'
const ONLY_ORDER = (name: string): string => `You read ${name}'s folder and change nothing in it. Order ${name} with the crew send tool (kind=order).`
const IN_WORK = (work: string, name = 'billing'): string => `In work/${work} you write work/${work}/modules/${name}/ and nothing else.`
const NO_PART = (work: string): string => `You have no part in ${work}. Ask the manager with the crew send tool (kind=escalate).`
const KEPT = 'work/modules is kept by the office. You write in your own folder, members/billing.'
const belongs = (path: string, owner: string): string => `${at(path)} belongs to ${owner}. Ask ${owner} with the crew send tool (kind=ask).`

describe('what passes', () => {
  test('it reads, searches and lists the folders of its members, in a copy and in the boss’s own folder, and of whoever works for it', () => {
    const rows: [Way, string][] = [
      ['read', 'members/payments/SERVICE.md'],
      ['read', 'members/payments/repo/src/pricing.ts'],
      ['grep', 'members/payments'],
      ['grep', 'members/payments/repo/src'],
      ['glob', 'members/payments/repo'],
      ['read', '/Users/b/code/invoices/go.mod'],
      ['grep', '/Users/b/code/invoices'],
      // `orders` stands under `sales`, and still does W-4 for it.
      ['read', 'members/orders/repo/a.ts'],
      ['grep', 'members/orders/repo'],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows.map(([way, path]) => [way, path, undefined]))
  })

  test('it reads the work items it has a part in, whole, and the texts of modules that are gone', () => {
    const rows: [Way, string][] = [
      ['read', 'work/W-3/PLAN.md'],
      ['read', 'work/W-3/orders/billing-m4.md'],
      ['read', 'work/W-3/reports/payments-pa4.md'],
      ['read', 'work/W-3/contracts/refunds.md'],
      ['read', 'work/W-3/modules/sales/split.md'],
      ['grep', 'work/W-3'],
      ['glob', 'work/W-3'],
      ['read', 'work/W-4/reports/orders-or9.md'],
      ['read', 'work/modules/stock.md'],
      ['grep', 'work/modules'],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows.map(([way, path]) => [way, path, undefined]))
  })

  test('it writes its own folder, and in a work item the folder with its name below `modules`', () => {
    const rows: [Way, string][] = [
      ['write', 'members/billing/MODULE.md'],
      ['edit', 'members/billing/MODULE.md'],
      ['write', 'members/billing/drafts/W-3.md'],
      ['write', 'work/W-3/modules/billing/refunds.md'],
      ['edit', 'work/W-3/modules/billing/a/b.md'],
      ['write', 'work/W-4/modules/billing/refunds.md'],
      ['grep', 'members/billing'],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows.map(([way, path]) => [way, path, undefined]))
    expect(guardTool(ctx(), 'Write', { file_path: 'MODULE.md', content: 'x' })).toBeUndefined()
    expect(guardTool(ctx(), 'Grep', { pattern: 'x' })).toBeUndefined()
  })
})

describe('what is refused, and what it reads instead', () => {
  test('a member’s copy and document, whoever it stands under', () => {
    const rows: [Way, string, string][] = [
      ['write', 'members/payments/repo/src/pricing.ts', ONLY_ORDER('payments')],
      ['edit', 'members/payments/SERVICE.md', ONLY_ORDER('payments')],
      ['write', 'members/payments/new.md', ONLY_ORDER('payments')],
      ['write', '/Users/b/code/invoices/go.mod', ONLY_ORDER('invoices')],
      ['write', 'members/orders/repo/a.ts', ONLY_ORDER('orders')],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows)
  })

  test('the office’s and other modules’ files in a work item it has a part in', () => {
    const rows: [Way, string, string][] = (['orders/payments-bi3.md', 'reports/payments-pa4.md', 'contracts/refunds.md', 'PLAN.md', 'modules/sales/split.md', 'modules/billing.md', 'modules/billing-2/a.md', 'billing/a.md'] as const).map(path => ['write', `work/W-3/${path}`, IN_WORK('W-3')])

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows)
    expect(call('write', 'work/modules/billing.md')).toBe(KEPT)
    expect(call('edit', 'work/modules/stock.md')).toBe(KEPT)
  })

  test('a submanager called `orders`, `reports` or `contracts` has its own folder and not the office’s of that name', () => {
    for (const name of ['orders', 'reports', 'contracts']) {
      const crew = withSub({ ...CREW, members: CREW.members.filter(one => one.name !== 'orders') }, name)
      const on = ctx(name, crew, books(order('manager', name, 'W-3')))

      expect([name, call('write', `work/W-3/${name}/payments-m4.md`, on)]).toEqual([name, IN_WORK('W-3', name)])
      expect([name, call('write', `work/W-3/modules/${name}/plan.md`, on)]).toEqual([name, undefined])
    }
  })

  test('members that are neither its own nor at work for it: their folder in the office, and the boss’s own repositories', () => {
    const rows: [Way, string, string][] = [
      ['read', 'members/catalog/SERVICE.md', belongs('members/catalog/SERVICE.md', 'catalog')],
      ['grep', 'members/catalog', belongs('members/catalog', 'catalog')],
      ['write', 'members/catalog/repo/a.ts', belongs('members/catalog/repo/a.ts', 'catalog')],
      ['read', 'members/sales/MODULE.md', belongs('members/sales/MODULE.md', 'sales')],
      ['read', 'members/crew-dev/code/a.ts', belongs('members/crew-dev/code/a.ts', 'crew-dev')],
      ['read', '/Users/b/code/payments/a.ts', "That folder is the owner's own copy."],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows)
  })

  test('a work item without a part', () => {
    const rows: [Way, string, string][] = [
      ['read', 'work/W-9/PLAN.md', NO_PART('W-9')],
      ['grep', 'work/W-9', NO_PART('W-9')],
      ['write', 'work/W-9/modules/billing/a.md', NO_PART('W-9')],
      ['read', 'work/onboard/orders/payments-o1.md', NO_PART('onboard')],
      // Begins like the one it has a part in.
      ['read', 'work/W-31/PLAN.md', NO_PART('W-31')],
    ]

    expect(rows.map(([way, path]) => [way, path, call(way, path)])).toEqual(rows)
  })

  test('the rest of the office', () => {
    for (const path of ['crew.json', 'crew.bak.json', 'harness.json', '.crew/modules.json', '.crew/notes/payments/1.md', '.crew/ledger.json', '.crew/outbox/billing/2026-11-10.jsonl', 'cards/orders.json', 'manager/notes.md', 'ARCHITECTURE.md', 'CLAUDE.md']) {
      for (const way of ['read', 'write'] as const) expect([way, path, call(way, path)]).toEqual([way, path, OFFICE_DENY])
    }
    expect(call('read', '/Users/b/.crew/registry/x.json')).toBe(OFFICE_DENY)
    expect(call('write', '/Users/b/tools/crew/src/a.ts')).toBe(OFFICE_DENY)
  })

  test('its own Claude settings, as for every member', () => {
    expect(call('write', 'members/billing/.claude/settings.json')).toBe("Ask the boss to change this repo's Claude settings.")
    expect(call('write', 'work/W-3/modules/billing/.claude/settings.json')).toBe("Ask the boss to change this repo's Claude settings.")
  })

  test('a search from above: it is told the places it can search one by one', () => {
    for (const [way, path] of [['grep', ''], ['grep', 'members'], ['glob', 'members'], ['grep', 'work'], ['glob', 'desks'], ['read', 'members/nobody/a.md']] as [Way, string][]) {
      expect([way, path, call(way, path === '' ? OFFICE : path)]).toEqual([way, path, PLACES])
    }
    expect(guardTool(ctx(), 'Glob', { pattern: '../*/SERVICE.md' })).toBe(PLACES)
    expect(guardTool(ctx(), 'Glob', { pattern: `${OFFICE}/members/*/repo/**` })).toBe(PLACES)
    // The outermost place it meets is named: from the home folder those are Crew's and Claude's own.
    expect(call('grep', '/Users/b/crew')).toBe(`/Users/b/crew reaches into the office's. ${PLACES}`)
    expect(call('grep', '/Users/b')).toEndWith(PLACES)
  })

  test('a search in a place it may read stops at one inside it that is closed to every member', () => {
    // The boss's own working tree of a colleague's repository, made below the folder `invoices` works in.
    const on = ctx('billing', CREW, OPEN, { sources: ['/Users/b/code/invoices/trees/catalog'] })

    expect(call('grep', '/Users/b/code/invoices', on)).toBe("That folder is the owner's own copy.")
    expect(call('glob', '/Users/b/code/invoices', on)).toBe("That folder is the owner's own copy.")
    expect(call('grep', '/Users/b/code/invoices/src', on)).toBeUndefined()
    expect(call('read', '/Users/b/code/invoices/go.mod', on)).toBeUndefined()
  })

  test('of many places eight are named, the work items first', () => {
    const crew = ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg'].reduce((all, name) => ({ ...all, members: [...all.members, { ...(findMember(CREW, 'payments') ?? CREW.members[0]!), name, sessionId: name, worktree: `${OFFICE}/members/${name}/repo` }] }), CREW)

    expect(call('grep', 'members', ctx('billing', placed(crew, ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg'], 'billing')))).toBe('Beside your own folder you read these, each by itself: work/W-3, work/W-4, work/modules, members/orders, members/payments, /Users/b/code/invoices, members/aa, members/bb +5 more.')
  })
})

describe('the other spelling of a place', () => {
  test('a link in a member’s copy, or in its own folder, is judged by where it leads', () => {
    const on = ctx()
    const real = (from: string, to: string): Record<string, string> => ({ [at(from)]: at(to) })
    const read = (from: string, to: string): string | undefined => guardTool(on, 'Read', { file_path: at(from) }, real(from, to))
    const write = (from: string, to: string): string | undefined => guardTool(on, 'Write', { file_path: at(from), content: 'x' }, real(from, to))

    expect(read('members/payments/repo/link/a', 'members/catalog/repo/a')).toBe(belongs('members/catalog/repo/a', 'catalog'))
    expect(read('members/payments/repo/link', '.crew/host.json')).toBe(OFFICE_DENY)
    expect(read('members/payments/repo/link', 'members/payments/repo/other')).toBeUndefined()
    expect(write('members/billing/link/a', 'members/payments/repo/a')).toBe(ONLY_ORDER('payments'))
    expect(write('work/W-3/modules/billing/x', 'work/W-3/orders/payments-bi3.md')).toBe(IN_WORK('W-3'))
  })

  test('capitals, dots and a climb out of its own folder', () => {
    expect(call('write', 'Members/Payments/repo/a.ts')).toBe(ONLY_ORDER('payments'))
    expect(call('write', 'work/W-3/modules/billing/../sales/a.md')).toBe(IN_WORK('W-3'))
    expect(call('read', 'work/W-3/../W-9/PLAN.md')).toBe(NO_PART('W-9'))
    expect(guardTool(ctx(), 'Read', { file_path: '../payments/SERVICE.md' })).toBeUndefined()
    expect(guardTool(ctx(), 'Read', { file_path: '../catalog/SERVICE.md' })).toBe(belongs('members/catalog/SERVICE.md', 'catalog'))
    expect(guardTool(ctx(), 'Write', { file_path: '~/crew/shop/work/w-3/modules/billing/a.md', content: 'x' })).toBeUndefined()
  })

  test('an office on Windows', () => {
    const win = modular(WIN_OFFICE, 'D:\\code')
    const on = ctx('billing', win, OPEN, { office: WIN_OFFICE, home: 'C:\\Users\\b', pluginRoot: 'C:\\tools\\crew' })
    const file = (path: string): string => `${WIN_OFFICE}\\${path}`

    expect(guardTool(on, 'Read', { file_path: file('members\\payments\\repo\\a.go') })).toBeUndefined()
    expect(guardTool(on, 'Read', { file_path: '/c/Users/b/crew/shop/work/W-3/PLAN.md' })).toBeUndefined()
    expect(guardTool(on, 'Write', { file_path: file('work\\W-3\\modules\\billing\\a.md'), content: 'x' })).toBeUndefined()
    expect(guardTool(on, 'Write', { file_path: file('work\\W-3\\orders\\a.md'), content: 'x' })).toBe(IN_WORK('W-3'))
    expect(guardTool(on, 'Read', { file_path: file('work\\W-9\\PLAN.md') })).toBe(NO_PART('W-9'))
    expect(guardTool(on, 'Grep', { pattern: 'x', path: file('members') })).toBe('Beside your own folder you read these, each by itself: work/W-3, work/W-4, work/modules, members/orders, members/payments, D:\\code\\invoices.')
  })
})

describe('what it has follows the books, not what it once had', () => {
  test('a member that moved away is closed when its work is reported; the item closes when its own part is over', () => {
    const later = books(order('manager', 'billing', 'W-3'))

    expect(call('read', 'members/orders/repo/a.ts', ctx('billing', CREW, later))).toBe(belongs('members/orders/repo/a.ts', 'orders'))
    expect(call('read', 'work/W-4/PLAN.md', ctx('billing', CREW, later))).toBe(NO_PART('W-4'))
    expect(call('read', 'work/W-3/PLAN.md', ctx('billing', CREW, books()))).toBe(NO_PART('W-3'))
  })

  test('one that no file of positions names any more is a member at a desk', () => {
    const on = ctx('billing', { ...CREW, modules: {} })

    expect(call('read', 'members/payments/SERVICE.md', on)).toBe(belongs('members/payments/SERVICE.md', 'payments'))
    expect(call('read', 'work/W-3/PLAN.md', on)).toBe(OFFICE_DENY)
    expect(call('write', 'members/billing/MODULE.md', on)).toBeUndefined()
  })

  test('an ordinary member has none of it, whoever it works for', () => {
    expect(call('read', 'work/W-3/PLAN.md', ctx('payments'))).toBe(OFFICE_DENY)
    expect(call('read', 'members/billing/MODULE.md', ctx('payments'))).toBe(belongs('members/billing/MODULE.md', 'billing'))
    expect(call('read', 'members/invoices/a', ctx('payments'))).toBe(OFFICE_DENY)
  })
})

describe('the shell, where the boss gave it one', () => {
  const on = ctx('billing', CREW, OPEN, { rights: EVERYTHING })
  const run = (command: string): string | undefined => guardTool(on, 'Bash', { command })

  test('without that it has none', () => {
    expect(guardTool(ctx(), 'Bash', { command: 'ls' })).toBe('You may not run commands or programs here. Do the rest, and say in your report what is left for the boss.')
    expect(guardTool(ctx(), 'WebSearch', { query: 'x' })).toBe("You may not search the web or read pages with Claude's own tools here. Do the rest, and say in your report what is left for the boss.")
    expect(guardTool(ctx(), 'Task', { prompt: 'x' })).toBe('You may not start helper agents here. Do the rest, and say in your report what is left for the boss.')
  })

  test('it reads what it may read, by its path', () => {
    for (const command of [`cat ${at('members/payments/SERVICE.md')}`, 'grep -rn total ../payments/repo/src', `ls ${at('work/W-3/reports')}`, `rg refund ${at('members/orders/repo')}`, 'cat ../../work/modules/stock.md', `diff ${at('members/payments/repo/a')} /Users/b/code/invoices/a`]) expect([command, run(command)]).toEqual([command, undefined])
  })

  test('nor does it hand what it finds there to a command that changes it', () => {
    for (const command of [
      "find ../payments/repo -name '*.ts' | xargs rm",
      "find ../payments/repo -name '*.ts' -exec rm {} \\;",
      'find ../payments/repo -name a.ts -delete',
      'grep -rl total ../payments/repo/src | xargs sed -i s/a/b/',
      'ls ../payments/repo | parallel rm',
      'cat ../payments/repo/setup.sh | sh',
      'cat ../payments/repo/setup.py | python3',
      'cat ../payments/repo/x | /bin/bash -s',
      'rm $(ls ../payments/repo/a.ts)',
      'rm `ls ../payments/repo/a.ts`',
      'ls ../payments/repo | while read f; do rm "$f"; done',
      'for f in $(ls ../payments/repo); do rm $f; done',
      'cat ../payments/repo/setup.sh | env sh',
      'cat ../payments/repo/setup.sh | sudo -u x tee /tmp/a',
      'cat ../payments/repo/list | awk \'{ system("rm " $1) }\'',
      'sort -o ../payments/repo/a ../payments/repo/a',
      'xargs rm < ../payments/repo/list',
      // What can be read in two ways, or writes by a flag or by its second word.
      '2>/dev/null rm ../payments/repo/a.ts',
      '>/dev/null rm ../payments/repo/a.ts',
      'uniq ../payments/repo/a ../payments/repo/b',
      'sort -oout ../payments/repo/a',
      'less ../payments/repo/a',
      'tree -o x ../payments/repo',
      "echo \\' ; rm ../payments/repo/a.ts \\'",
      'echo "it\'s" ; rm ../payments/repo/a.ts "\'"',
      "cat ../payments/repo/a # '\nrm ../payments/repo/a.ts",
      'cat ../payments/repo/a\nrm ../payments/repo/a.ts',
      'rg --pre ./run.sh x ../payments/repo',
      'rg --host"name-bin"=./run.sh x ../payments/repo',
      "find ../payments/repo -ex'ec' rm {} +",
      'find ../payments/repo -name a.ts -del"ete"',
      'echo “ ; rm ../payments/repo/a.ts ”',
      'find ../payments/repo -name a.ts -d[e]lete',
      'PATH=. cat ../payments/repo/a',
      '/tmp/cat ../payments/repo/a',
    ]) expect([command, run(command)]).toEqual([command, ONLY_ORDER('payments')])
    // Without such a hand-over the same words are a look.
    for (const command of ["find ../payments/repo -name '*.ts'", 'grep -rl total ../payments/repo/src | head', "grep -E 'a|b;c' ../payments/repo/x 2>/dev/null | wc -l", 'cat ../payments/repo/x && echo ok', 'ls ../payments/repo/xargs', 'grep "a b" ../payments/repo/x']) expect([command, run(command)]).toEqual([command, undefined])
  })

  test('it changes nothing there, and does not go there: a line that stands in a copy changes it without naming it', () => {
    const rows: [string, string][] = [
      ['rm ../payments/repo/a.ts', ONLY_ORDER('payments')],
      ['echo x > ../payments/SERVICE.md', ONLY_ORDER('payments')],
      ['cd ../payments/repo && git commit -am x', ONLY_ORDER('payments')],
      ['cd ../payments/repo', ONLY_ORDER('payments')],
      ['pushd ../payments/repo && npm test', ONLY_ORDER('payments')],
      ['git -C ../payments/repo commit -am x', ONLY_ORDER('payments')],
      ['cd ../../work/W-3 && rm -rf orders', IN_WORK('W-3')],
      [`cp a ${at('work/W-3/orders/payments-bi3.md')}`, IN_WORK('W-3')],
      ['cat ../catalog/SERVICE.md', belongs('members/catalog/SERVICE.md', 'catalog')],
      [`cat ${at('.crew/ledger.json')}`, OFFICE_DENY],
      ['ls ..', PLACES],
    ]

    expect(rows.map(([command]) => [command, run(command)])).toEqual(rows)
    expect(run('cd drafts && ls')).toBeUndefined()
    expect(run('cat ../../work/W-9/PLAN.md')).toBe(NO_PART('W-9'))
    expect(run('touch ../../work/modules/stock.md')).toBe(KEPT)
    expect(run(`cd ${at('work/W-3/modules/billing')} && touch a.md`)).toBeUndefined()
  })

  test('the web it was given is granted: it had none from the start, and nobody sits at a run to say yes', () => {
    expect(granted(on, 'WebSearch', { query: 'x' })).toBe(true)
    // A custom member had it all along: the engine judges, as it always did.
    const { lead: _lead, ...desk } = on

    expect(granted(desk, 'WebSearch', { query: 'x' })).toBe(false)
  })
})
