import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew, openWork, removeMember, setMember } from '../src/core/config'
import { MEMBER_RULES, NOT_SENT } from '../src/core/frames'
import { fold } from '../src/core/ledger'
import { NO_CARD_REFUSAL, TRIAGE_LABELS, TRIAGE_REFUSAL } from '../src/core/policy'
import type { CrewFile, Envelope, HostFile, Kind, Sys } from '../src/core/types'
import { appendOutbox, newHost, officePaths, readOutbox, saveCrew, saveHost } from '../src/io/office'
import { createMember } from '../src/member/member'
import type { MemberSide } from '../src/member/member'
import { fakeSys } from './helpers/fakesys'
import type { FakeSys } from './helpers/fakesys'

const OFFICE = '/Users/b/crew/shop'
const PLUGIN_ROOT = '/Users/b/tools/crew'
const HOME = '/Users/b'
const NOON = Date.UTC(2026, 10, 10, 12, 0, 0)
const DAY = '2026-11-10'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const SID_PAYMENTS = '22222222-2222-4222-8222-222222222222'
const PATHS = officePaths(OFFICE)

function crewOf(): CrewFile {
  let crew = newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', NOON)

  for (const [name, sessionId] of [
    ['orders', SID_ORDERS],
    ['payments', SID_PAYMENTS],
  ] as const) {
    const made = addMember(crew, { name, kind: 'service', root: `/code/${name}`, office: OFFICE, protect: [PLUGIN_ROOT, HOME], sessionId, now: NOON })

    if ('error' in made) throw new Error(made.error)

    crew = made.crew
  }

  return openWork(crew, 'checkout', NOON).crew
}

function mail(id: string, from: string, to: string, kind: Kind, more: Partial<Envelope> = {}): Envelope {
  return { id, n: Number(/\d+$/.exec(id)?.[0] ?? 0), ts: NOON - 60_000, from, to, kind, text: `${kind} ${id}`, ...more }
}

/** An office on disk: crew.json, the repos, and a host whose ledger has folded `envs` (the manager's and the members'). */
async function officeOf(envs: Envelope[] = [], change: (host: HostFile) => void = () => {}): Promise<{ sys: FakeSys; crew: CrewFile; host: HostFile }> {
  const sys = fakeSys({ home: HOME, files: { '/code/orders/go.mod': 'module orders\n', '/code/payments/go.mod': 'module payments\n', [`${PLUGIN_ROOT}/package.json`]: '{}\n' } })
  const crew = crewOf()
  const host = newHost()

  for (const env of envs) host.ledger = fold(host.ledger, env, crew, env.auto === true ? 'office' : env.from)

  change(host)
  await saveCrew(sys, OFFICE, crew)
  await saveHost(sys, OFFICE, host)

  return { sys, crew, host }
}

function memberOf(sys: Sys, seat = 'orders', more: { hosted?: boolean; sessionId?: string; cwd?: string } = {}): MemberSide {
  return createMember({
    sys,
    office: OFFICE,
    seat,
    cwd: more.cwd ?? `/code/${seat}`,
    pluginRoot: PLUGIN_ROOT,
    sessionId: more.sessionId ?? (seat === 'orders' ? SID_ORDERS : SID_PAYMENTS),
    hosted: more.hosted ?? true,
  })
}

async function started(sys: Sys, seat = 'orders', more: { hosted?: boolean } = {}): Promise<MemberSide> {
  const side = memberOf(sys, seat, more)

  if (!(await side.start())) throw new Error(`${seat} did not start`)

  return side
}

const outbox = (sys: FakeSys, seat = 'orders'): Promise<Envelope[]> => readOutbox(sys, OFFICE, seat, [DAY])

describe('start (PROTOCOL 1 Role of a session)', () => {
  test('true for a seat of the crew whose session id is this session’s', async () => {
    const { sys } = await officeOf()

    expect(await memberOf(sys).start()).toBe(true)
    expect(await memberOf(sys, 'payments').start()).toBe(true)
  })

  test('false for a name that is no member, a session id that is not the seat’s, and an office with no crew', async () => {
    const { sys } = await officeOf()

    expect(await memberOf(sys, 'billing', { sessionId: SID_ORDERS }).start()).toBe(false)
    expect(await memberOf(sys, 'orders', { sessionId: SID_PAYMENTS }).start()).toBe(false)
    expect(await memberOf(sys, 'manager', { sessionId: 'mmmmmmmm-0000-4000-8000-000000000000' }).start()).toBe(false)
    expect(await memberOf(fakeSys({ home: HOME })).start()).toBe(false)
  })

  test('the sections: the shared rules, and the identity of this seat', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    expect(side.sections().rules).toBe(MEMBER_RULES)
    expect(side.sections().identity).toContain('You are orders')
    expect(side.sections().identity).toContain('/code/orders')
    expect(memberOf(sys).sections().identity).toBe('')
  })
})

describe('guard (PROTOCOL 9: member guards fail closed)', () => {
  test('Claude Code’s own folder where CLAUDE_CONFIG_DIR puts it is closed like the one at home; one that holds the office too closes its file alone', async () => {
    const CLOSED = "That is the team's office or the crew tool itself; use the crew tools."
    const { sys } = await officeOf()
    const side = await started({ ...sys, claude: { folder: '/code/claude', file: '/code/claude/.claude.json' } })

    for (const path of ['/code/claude/.claude.json', '/code/claude/settings.json', '/code/claude/skills/looks/SKILL.md', '~/.claude/settings.json']) expect(await side.guard('Read', { file_path: path })).toBe(CLOSED)
    expect(await side.guard('Bash', { command: 'cat /code/claude/.claude.json' })).toBe(CLOSED)
    expect(await side.guard('Write', { file_path: '/code/claude/CLAUDE.md', content: 'x' })).toBe(CLOSED)
    // The boss's own instructions, which its session is started with anyway.
    expect(await side.guard('Read', { file_path: '/code/claude/CLAUDE.md' })).toBeUndefined()

    const wide = await started({ ...sys, claude: { folder: HOME, file: `${HOME}/.claude.json` } })

    expect(await wide.guard('Read', { file_path: `${HOME}/notes/todo.md` })).toBeUndefined()
    for (const name of ['.claude.json', '.credentials.json', 'settings.json', 'skills/looks/SKILL.md', 'plugins/cache/x.json', 'commands/ship.md']) expect([name, await wide.guard('Read', { file_path: `${HOME}/${name}` })]).toEqual([name, CLOSED])
    expect(await wide.guard('Write', { file_path: `${HOME}/CLAUDE.md`, content: 'x' })).toBe(CLOSED)
    expect(await wide.guard('Read', { file_path: `${HOME}/CLAUDE.md` })).toBeUndefined()
  })

  test('the same where a link leads to it, at home and where the variable points, and for a name that is no whole path', async () => {
    const CLOSED = "That is the team's office or the crew tool itself; use the crew tools."
    const { sys } = await officeOf()

    for (const path of ['/dotfiles/claude/settings.json', '/dotfiles/claude/CLAUDE.md', '/dotfiles/servers.json', '/other/claude/settings.json', '/dotfiles/zshrc']) sys.files.set(path, 'x')
    sys.links.set(`${HOME}/.claude`, '/dotfiles/claude')
    sys.links.set(`${HOME}/.claude.json`, '/dotfiles/servers.json')
    sys.links.set('/code/claude', '/other/claude')

    const side = await started({ ...sys, claude: { folder: '/code/claude', file: '/code/claude/.claude.json' } })

    for (const path of ['/dotfiles/claude/settings.json', '/dotfiles/servers.json', '/other/claude/settings.json', '/code/claude/settings.json', '~/.claude/settings.json']) expect([path, await side.guard('Read', { file_path: path })]).toEqual([path, CLOSED])
    expect(await side.guard('Bash', { command: 'cat /dotfiles/servers.json' })).toBe(CLOSED)
    // The boss's own instructions there, and what is no part of it.
    for (const path of ['/dotfiles/claude/CLAUDE.md', '/dotfiles/zshrc']) expect([path, await side.guard('Read', { file_path: path })]).toEqual([path, undefined])

    // A folder of its own with a link for each file, as some programs lay them.
    sys.links.delete(`${HOME}/.claude`)
    sys.files.set(`${HOME}/.claude/history.jsonl`, 'x')
    sys.links.set(`${HOME}/.claude/settings.json`, '/dotfiles/claude/settings.json')

    const each = await started({ ...sys, claude: { folder: `${HOME}/.claude`, file: `${HOME}/.claude.json` } })

    expect(await each.guard('Write', { file_path: '/dotfiles/claude/settings.json', content: '{}' })).toBe(CLOSED)
    expect(await each.guard('Read', { file_path: '/dotfiles/zshrc' })).toBeUndefined()

    const near = await started({ ...sys, claude: { folder: 'cfg', file: 'cfg/.claude.json' } })

    expect(await near.guard('Read', { file_path: '/code/orders/cfg/.claude.json' })).toBe(CLOSED)
  })

  test('its own repo passes; a colleague’s root, the office and the crew tool are refused with the words of the guard', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
    expect(await side.guard('Write', { file_path: '/code/orders/src/new.go', content: 'x' })).toBeUndefined()
    expect(await side.guard('Bash', { command: 'go test ./...' })).toBeUndefined()
    expect(await side.guard('Read', { file_path: '/code/payments/go.mod' })).toBe('/code/payments/go.mod belongs to payments. Ask payments with the crew send tool (kind=ask).')
    expect(await side.guard('Read', { file_path: `${OFFICE}/crew.json` })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    // A home spelling is resolved under the home folder before it is judged.
    expect(await side.guard('Read', { file_path: '~/.claude/settings.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(await side.guard('Read', { file_path: '~/crew/shop/cards/payments.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    expect(await side.guard('Read', { file_path: '~/notes/todo.md' })).toBeUndefined()
    expect(await side.guard('Bash', { command: 'git push origin main' })).toBe('You may not push to another branch, with force or tags, or delete branches here. Do the rest, and say in your report what is left for the boss.')
    expect(await side.guard('SendMessage', { to: 'shop-payments', message: 'hi' })).toBe('Use the crew send tool to reach payments.')
  })

  test('the boss’s harness.json and the office’s copy of it are closed to a member by the office zone: no read, no write, no command (G7)', async () => {
    const { sys } = await officeOf()

    sys.files.set(PATHS.harness, '{"v":1,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n')
    sys.files.set(PATHS.harnessCopy, '{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}]}\n')

    for (const side of [await started(sys), await started(sys, 'orders', { hosted: false })]) {
      for (const path of [PATHS.harness, PATHS.harnessCopy]) {
        expect(await side.guard('Read', { file_path: path })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
        expect(await side.guard('Write', { file_path: path, content: '{}' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
        expect(await side.guard('Edit', { file_path: path, old_string: 'Never', new_string: 'Always' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
        expect(await side.guard('Bash', { command: `cat ${path}` })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
        expect(await side.guard('Grep', { pattern: 'text', path })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
      }

      expect(await side.guard('Read', { file_path: '~/crew/shop/harness.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
      // A link in its own repo that leads there is judged by where it ends.
      sys.links.set('/code/orders/h.json', PATHS.harnessCopy)
      expect(await side.guard('Read', { file_path: '/code/orders/h.json' })).toBe("That is the team's office or the crew tool itself; use the crew tools.")
    }
  })

  test('local commits only, unless the boss lets this member push (settings.push)', async () => {
    const { sys, crew } = await officeOf()
    const side = await started(sys)

    expect(await side.guard('Bash', { command: 'git commit -m x && git push' })).toBe('You may not push here. Do the rest, and say in your report what is left for the boss.')

    const allowed = setMember(crew, 'orders', { may: { push: true, 'push-any': true, 'read-remote': true, pr: true } })

    if ('error' in allowed) throw new Error(allowed.error)

    await saveCrew(sys, OFFICE, allowed)
    sys.clock.now += 31_000

    expect(await side.guard('Bash', { command: 'git commit -m x && git push' })).toBeUndefined()
    expect(await side.guard('Bash', { command: 'gh pr create --fill' })).toBeUndefined()
    expect(await side.guard('Bash', { command: 'git -C /code/payments push' })).toBe('/code/payments belongs to payments. Ask payments with the crew send tool (kind=ask).')
    // The colleague's setting is its own.
    expect(await (await started(sys, 'payments')).guard('Bash', { command: 'git push' })).toBe('You may not push here. Do the rest, and say in your report what is left for the boss.')
  })

  test('a file tool’s path is resolved through links first: a link in its own repo that leads into a colleague’s is refused', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    sys.links.set('/code/orders/vendor/pay', '/code/payments')

    expect(await side.guard('Read', { file_path: '/code/orders/vendor/pay/go.mod' })).toBe('/code/payments/go.mod belongs to payments. Ask payments with the crew send tool (kind=ask).')
    // A file that is not there yet: the real path of its deepest existing ancestor decides.
    expect(await side.guard('Write', { file_path: '/code/orders/vendor/pay/internal/new.go', content: 'x' })).toBe('/code/payments/internal/new.go belongs to payments. Ask payments with the crew send tool (kind=ask).')
    expect(await side.guard('Read', { file_path: 'vendor/pay/go.mod' })).toBe('/code/payments/go.mod belongs to payments. Ask payments with the crew send tool (kind=ask).')
  })

  test('a session whose crew.json was never read denies every call', async () => {
    const { sys } = await officeOf()
    const stranger = memberOf(sys, 'orders', { sessionId: SID_PAYMENTS })

    await stranger.start()

    expect(await stranger.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not read the team file; nothing was run.')
    expect(await memberOf(fakeSys({ home: HOME })).guard('Bash', { command: 'ls' })).toBe('The crew guard could not read the team file; nothing was run.')
  })

  test('crew.json cannot be read when the guard looks again: the call is denied, not judged by what was read earlier', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()

    // Later both copies are unreadable (a hand edit gone wrong).
    sys.clock.now += 60_000
    sys.files.set(PATHS.crew, '{ "v": 1, "product": ')
    sys.files.set(PATHS.crewBak, '')

    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not read the team file; nothing was run.')
    expect(await side.guard('Bash', { command: 'go test ./...' })).toBe('The crew guard could not read the team file; nothing was run.')

    // Readable again: the guard judges again.
    await saveCrew(sys, OFFICE, crewOf())
    sys.clock.now += 60_000
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
  })

  test('crew.json gone when the guard looks again: denied', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    sys.clock.now += 60_000
    sys.files.delete(PATHS.crew)
    sys.files.delete(PATHS.crewBak)

    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not read the team file; nothing was run.')
  })

  test('a member that was let go since: denied', async () => {
    const { sys, crew } = await officeOf()
    const side = await started(sys)
    const without = removeMember(crew, 'orders')

    if ('error' in without) throw new Error(without.error)

    await saveCrew(sys, OFFICE, without)
    sys.clock.now += 60_000

    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not read the team file; nothing was run.')
  })

  test('a new colleague is known to the guard within its 30 seconds', async () => {
    const { sys, crew } = await officeOf()
    const side = await started(sys)

    sys.files.set('/code/search/go.mod', 'module search\n')
    expect(await side.guard('Read', { file_path: '/code/search/go.mod' })).toBeUndefined()

    const hired = addMember(crew, { name: 'search', kind: 'service', root: '/code/search', office: OFFICE, protect: [], sessionId: '33333333-3333-4333-8333-333333333333', now: NOON })

    if ('error' in hired) throw new Error(hired.error)

    await saveCrew(sys, OFFICE, hired.crew)
    sys.clock.now += 31_000

    expect(await side.guard('Read', { file_path: '/code/search/go.mod' })).toBe('/code/search/go.mod belongs to search. Ask search with the crew send tool (kind=ask).')
  })

  test('a guard that throws denies the call', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)
    const broken: FakeSys = { ...sys, real: async () => Promise.reject(new Error('EIO')) }
    const other = createMember({ sys: broken, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_ORDERS, hosted: true })

    expect(await other.start()).toBe(true)
    expect(await other.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not check this call; nothing was run.')
    // The same call with a machine that answers.
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBeUndefined()
  })

  test('a path whose real place cannot be found is denied', async () => {
    const { sys } = await officeOf()
    const nowhere: FakeSys = { ...sys, real: async () => undefined }
    const side = createMember({ sys: nowhere, office: OFFICE, seat: 'orders', cwd: '/code/orders', pluginRoot: PLUGIN_ROOT, sessionId: SID_ORDERS, hosted: true })

    expect(await side.start()).toBe(true)
    expect(await side.guard('Read', { file_path: '/code/orders/go.mod' })).toBe('The crew guard could not resolve /code/orders/go.mod; nothing was run.')
  })
})

describe('send', () => {
  const ORDER = mail('m1', 'manager', 'orders', 'order', { work: 'W-1' })

  test('an accepted send is appended to its own outbox and answered with the receipt', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    expect(await side.send({ kind: 'ask', to: 'payments', text: 'Which currency do you settle in?' })).toBe('sent #or1 to payments; the answer wakes you — end your turn')
    expect(await outbox(sys)).toMatchObject([{ id: 'or1', n: 1, from: 'orders', to: 'payments', kind: 'ask', work: 'W-1', text: 'Which currency do you settle in?' }])
  })

  test('a refused send is answered NOT SENT with the reason, and nothing is written', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    expect(await side.send({ kind: 'ask', to: 'manager', text: 'What now?' })).toBe(`${NOT_SENT}a member reaches the manager with report or escalate: use kind=escalate with a category, or ask the colleague who owns it.`)
    expect(await side.send({ kind: 'tell', to: 'nobody', text: 'x' })).toBe(`${NOT_SENT}no seat named "nobody". The team: payments.`)
    expect(await outbox(sys)).toEqual([])
  })

  test('PROTOCOL 4: its own envelopes the office has not read yet are folded first', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    expect(await side.send({ kind: 'ask', to: 'payments', text: 'one' })).toContain('sent #or1')
    expect(await side.send({ kind: 'ask', to: 'payments', text: 'two' })).toContain('sent #or2')
    // maxOpenAsksPerPair is 2: the ledger file still knows of none.
    expect(await side.send({ kind: 'ask', to: 'payments', text: 'three' })).toBe(
      `${NOT_SENT}payments still owes you 2 answers in W-1: end your turn and wait, or decide with what you have and state the assumption in your report, or escalate.`,
    )
    expect(await side.send({ kind: 'ask', to: 'payments', text: 'one' })).toContain(NOT_SENT)
    expect((await outbox(sys)).map(env => env.id)).toEqual(['or1', 'or2'])
  })

  test('PROTOCOL 3 Reports: re is filled by the tool with the order this run read', async () => {
    const { sys } = await officeOf([ORDER], host => void (host.inflight = { orders: ['m1'] }))
    const side = await started(sys)

    expect(await side.send({ kind: 'report', status: 'done', text: 'Done.' })).toBe('sent #or1 to manager; nothing else is open — end your turn with the word done')
    expect(await outbox(sys)).toMatchObject([{ id: 'or1', kind: 'report', to: 'manager', work: 'W-1', status: 'done', re: 'm1' }])
  })

  test('PROTOCOL 4 rule 8: an onboarding report `done` waits for the card (a refused card beside it went unseen); `blocked` does not', async () => {
    const HIRED = mail('o1', 'office', 'orders', 'order', { work: 'onboard' })
    const { sys } = await officeOf([HIRED], host => void (host.inflight = { orders: ['o1'] }))
    const side = await started(sys)

    // The model called the card tool and this one in one step: the card was refused, which it has not read yet.
    expect(await side.card({ purpose: 'Takes orders', stack: 'x'.repeat(300) })).toBe('Card not saved: stack is 300 chars; keep it within 240.')
    expect(await side.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toBe(NOT_SENT + NO_CARD_REFUSAL)
    expect(await outbox(sys)).toEqual([])
    // Nothing was sent, so nothing ends the turn: the model reads both answers.
    expect(side.ending()).toBe(false)

    expect(await side.card({ purpose: 'Takes orders', stack: 'Go' })).toBe('Card saved.')
    expect(await side.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #or1 to manager')
    expect(await outbox(sys)).toMatchObject([{ id: 'or1', kind: 'report', work: 'onboard', status: 'done', re: 'o1' }])

    // A hire that cannot finish says so without a card.
    const stuck = await officeOf([HIRED], host => void (host.inflight = { orders: ['o1'] }))

    expect(await (await started(stuck.sys)).send({ kind: 'report', status: 'blocked', text: 'No README and no tests: I cannot tell what this service does.' })).toStartWith('sent #or1 to manager')

    // Only the onboarding order asks for a card: an ordinary order is reported on as before.
    const working = await officeOf([ORDER], host => void (host.inflight = { orders: ['m1'] }))

    expect(await (await started(working.sys)).send({ kind: 'report', status: 'done', text: 'Done.' })).toStartWith('sent #or1 to manager')
  })

  test('ending: true once after a report that left a hosted run nothing to work on; the wiring then ends the turn without another model request', async () => {
    const { sys } = await officeOf([ORDER], host => void (host.inflight = { orders: ['m1'] }))
    const side = await started(sys)

    expect(side.ending()).toBe(false)
    // An ask does not end the run's work by itself: the member may ask a second colleague in the same turn.
    await side.send({ kind: 'ask', to: 'payments', text: 'Which currency do you price in?' })
    expect(side.ending()).toBe(false)

    await side.send({ kind: 'report', status: 'done', text: 'Done.' })
    expect(side.ending()).toBe(true)
    // Once: the next step of any later turn is the model's again.
    expect(side.ending()).toBe(false)
  })

  test('ending: not when another order is open, not in a session opened by hand, not for a refused send', async () => {
    // Another order took the place of the one this run read: the member goes on with it.
    const replaced = await officeOf([ORDER, mail('m7', 'manager', 'orders', 'order', { work: 'W-1' })], state => void (state.inflight = { orders: ['m1'] }))
    const second = await started(replaced.sys)

    await second.send({ kind: 'report', status: 'done', text: 'Done (the first task).' })
    expect(second.ending()).toBe(false)

    // The boss's own terminal: the conversation is his.
    const byHand = await officeOf([ORDER], host => void (host.inflight = { orders: ['m1'] }))
    const third = await started(byHand.sys, 'orders', { hosted: false })

    await third.send({ kind: 'report', status: 'done', text: 'Done.' })
    expect(third.ending()).toBe(false)

    // Nothing was sent: nothing ends.
    const none = await officeOf([], host => void (host.inflight = { orders: [] }))
    const fourth = await started(none.sys)

    expect(await fourth.send({ kind: 'report', status: 'done', text: 'Done.' })).toStartWith('NOT SENT')
    expect(fourth.ending()).toBe(false)
  })

  test('PROTOCOL 3 Reports: an order that replaced it while the run worked is not the one the report answers', async () => {
    // The run was started with m1 (host.json inflight); m7 replaced it since, and the office saved its files.
    const { sys, crew, host } = await officeOf([ORDER, mail('m7', 'manager', 'orders', 'order', { work: 'W-1' })], state => void (state.inflight = { orders: ['m1'] }))
    const side = await started(sys)

    expect(host.ledger.open.map(item => item.id)).toEqual(['m7'])
    // The order that took its place is still open: the receipt does not tell the member to end its turn.
    expect(await side.send({ kind: 'report', status: 'done', text: 'Done (the first task).' })).toBe('sent #or1 to manager')

    const [report] = await outbox(sys)

    expect(report).toMatchObject({ kind: 'report', work: 'W-1', status: 'done', re: 'm1' })
    // The office folds it: the replacing order stays open.
    expect(fold(host.ledger, report as Envelope, crew, 'orders').open.map(item => item.id)).toEqual(['m7'])
  })

  test('a session opened by hand has no batch: its report answers the open order', async () => {
    const { sys } = await officeOf([ORDER, mail('m7', 'manager', 'orders', 'order', { work: 'W-1' })], state => void (state.inflight = { orders: ['m1'] }))
    const side = await started(sys, 'orders', { hosted: false })

    expect(await side.send({ kind: 'report', status: 'done', text: 'Done.' })).toBe('sent #or1 to manager; nothing else is open — end your turn with the word done')
    expect(await outbox(sys)).toMatchObject([{ re: 'm7' }])
  })

  test('a hosted run whose host.json cannot be read still reports: re is the open order', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    sys.files.set(PATHS.hostFile, '{')
    sys.files.set(PATHS.hostBak, '{')

    expect(await side.send({ kind: 'report', status: 'partial', text: 'Half.' })).toBe('sent #or1 to manager; nothing else is open — end your turn with the word done')
    expect(await outbox(sys)).toMatchObject([{ re: 'm1', status: 'partial' }])
  })

  test('PROTOCOL 4 rule 7: an escalate that reads as an implementation question is refused; force goes past it', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)
    const seen: string[][] = []

    sys.onClassify((_text, labels) => {
      seen.push(labels)

      return TRIAGE_LABELS[1]
    })

    expect(await side.send({ kind: 'escalate', category: 'contract', text: 'Should the handler return 404 or 410?' })).toBe(NOT_SENT + TRIAGE_REFUSAL)
    expect(seen).toEqual([[...TRIAGE_LABELS]])
    expect(await outbox(sys)).toEqual([])
    expect(await side.send({ kind: 'escalate', category: 'contract', force: true, text: 'Should the handler return 404 or 410? It changes the public contract.' })).toContain('sent #or1 to manager')
    expect(seen).toHaveLength(1)
  })

  test('PROTOCOL 4 rule 7: a decision passes, and so does a classifier that fails', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    sys.onClassify(() => TRIAGE_LABELS[0])
    expect(await side.send({ kind: 'escalate', category: 'scope', text: 'Is the refund flow in scope?' })).toContain('sent #or1 to manager')

    sys.onClassify(() => {
      throw new Error('no model')
    })
    expect(await side.send({ kind: 'escalate', category: 'architecture', text: 'One database or two?' })).toContain('sent #or2 to manager')
  })

  test('a seat that is no longer on the team sends nothing', async () => {
    const { sys, crew } = await officeOf([ORDER])
    const side = await started(sys)
    const without = removeMember(crew, 'orders')

    if ('error' in without) throw new Error(without.error)

    await saveCrew(sys, OFFICE, without)

    expect(await side.send({ kind: 'tell', to: 'payments', text: 'x' })).toBe(`${NOT_SENT}this session is not on the team any more.`)
    expect(await outbox(sys)).toEqual([])
  })

  test('a team file that cannot be read is said so: the seat is not told it was let go', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    sys.files.set(PATHS.crew, '{')
    sys.files.set(PATHS.crewBak, '{')

    expect(await side.send({ kind: 'tell', to: 'payments', text: 'x' })).toBe(`${NOT_SENT}the team file cannot be read right now; send it again.`)
    expect(await outbox(sys)).toEqual([])
  })

  test('an append that fails is answered NOT SENT', async () => {
    const { sys } = await officeOf([ORDER])
    const side = await started(sys)

    await appendOutbox(sys, OFFICE, 'orders', 'or', { from: 'orders', to: 'payments', kind: 'tell', text: 'first' })
    sys.onRead((path, stored) => (path === PATHS.outboxFile('orders', DAY) ? undefined : stored))

    expect(await side.send({ kind: 'tell', to: 'payments', text: 'second' })).toContain(NOT_SENT)
  })
})

describe('card', () => {
  test('writes its own card, reads a colleague’s and the directory', async () => {
    const { sys } = await officeOf()
    const orders = await started(sys)
    const payments = await started(sys, 'payments')

    expect(await orders.card({ purpose: 'Handles checkout and order state.', stack: 'Go, Postgres', ask_me: ['order states'] })).toBe('Card saved.')
    expect(await payments.card({ of: 'orders' })).toBe('orders — Handles checkout and order state.\nstack: Go, Postgres\nask me:\n- order states')
    expect(await payments.card({})).toBe('orders — Handles checkout and order state.\npayments — (no card yet)\nmanager — plans and coordinates')
    expect(await orders.card({ of: 'payments' })).toBe('payments — (no card yet)')
    expect(await orders.card({ of: 'billing' })).toBe('No member billing. The team: orders, payments.')
    expect(await orders.card({ purpose: '' })).toBe('Card not saved: purpose is required: one sentence on what this seat does.')
    // A card is written for the caller, whatever `of` says.
    expect(sys.files.has(PATHS.card('orders'))).toBe(true)
    expect(sys.files.has(PATHS.card('payments'))).toBe(false)
  })
})

// `busyElsewhere` reads the office's books (design E21): tests/member-window.test.ts.

describe('guard: a link that leads nowhere (PROTOCOL 9: where a file tool’s path leads is known before it is touched)', () => {
  const UNKNOWN = 'The crew guard could not resolve /code/orders/out.md; nothing was run.'

  test('a link in its own repo whose target is not there yet is refused: the write would make the file where the link points', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    // As written the path is the member's own; the file it names would be a colleague's.
    sys.links.set('/code/orders/out.md', '/code/payments/NOTES.md')

    expect(await side.guard('Write', { file_path: '/code/orders/out.md', content: 'x' })).toBe(UNKNOWN)
    expect(await side.guard('Edit', { file_path: 'out.md', old_string: 'a', new_string: 'b' })).toBe(UNKNOWN)
    expect(await side.guard('Read', { file_path: '/code/orders/out.md' })).toBe(UNKNOWN)
    // Nothing was written through it.
    expect(sys.files.has('/code/payments/NOTES.md')).toBe(false)

    // Once the file is there the link is judged by where it leads, like any other.
    sys.files.set('/code/payments/NOTES.md', 'theirs\n')
    expect(await side.guard('Write', { file_path: '/code/orders/out.md', content: 'x' })).toBe('/code/payments/NOTES.md belongs to payments. Ask payments with the crew send tool (kind=ask).')
  })

  test('the same for a link into the office, and for a name below a folder link that leads nowhere', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    sys.links.set('/code/orders/out.md', `${OFFICE}/work/W-1/PLAN.md`)
    sys.links.set('/code/orders/mnt', '/Volumes/unplugged')

    expect(await side.guard('Write', { file_path: '/code/orders/out.md', content: 'x' })).toBe(UNKNOWN)
    expect(await side.guard('Write', { file_path: '/code/orders/mnt/a/b.txt', content: 'x' })).toBe('The crew guard could not resolve /code/orders/mnt/a/b.txt; nothing was run.')
    // The rest of its repo is its own as before.
    expect(await side.guard('Write', { file_path: '/code/orders/notes/out.md', content: 'x' })).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Shown here, to be made true in another file
// ---------------------------------------------------------------------------------------------------------------

/**
 * The kit's `test` has no `todo`. A case that another file has to make true is written out with this, checked by the
 * compiler and not run, beside a comment that says what is wrong and where. Make it a `test` once it holds.
 */
const todo = (_name: string, _body: () => unknown): void => undefined

describe('guard: prose is not a path (PROTOCOL 9: "every string argument that is path-shaped")', () => {
  // NOT RUN. Where: src/core/guard.ts, `toolPaths` (its last branch, "any other tool"), with `shaped` and `placed`.
  // What is wrong: the Bash and PowerShell tools take a `description`, prose the model writes for every call, and it
  // is read as a path whenever it starts like one. One that starts with `~` and is no home spelling (`~2 min: …`,
  // `~ approximate …`) comes back from `placed` as it was written; no real place can be found for it (src/io/real.ts
  // answers undefined, and rightly: it is no path), and the member's guard, which refuses a call whose path it cannot
  // resolve, refuses the whole command: "The crew guard could not resolve ~2 min: run the whole test suite; nothing
  // was run." Today both calls below are refused that way; the command was the member's own business.
  todo('a Bash description that starts with ~ does not get the command refused', async () => {
    const { sys } = await officeOf()
    const side = await started(sys)

    expect(await side.guard('Bash', { command: 'go test ./...', description: '~2 min: run the whole test suite' })).toBeUndefined()
    expect(await side.guard('PowerShell', { command: 'go test ./...', description: '~ approximate count of rows' })).toBeUndefined()
    // A path in the command is still judged, whatever the description says.
    expect(await side.guard('Bash', { command: 'cat /code/payments/go.mod', description: '~2 min' })).toBe('/code/payments/go.mod belongs to payments. Ask payments with the crew send tool (kind=ask).')
  })
})
