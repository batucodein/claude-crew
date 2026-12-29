import { describe, expect, test } from 'claude-code/testing'

import { ALL, keeperOf, leadOf } from '../src/core/circles'
import type { Kept } from '../src/core/circles'
import { MANAGER as M } from '../src/core/types'
import type { OpenItem } from '../src/core/types'
import { answered, caughtUp, closeItem, decide, fire, givenTo, hand, hire, later, letGo, make, move, newOffice, openItem, PART_BUDGET, pause, propose, refusal, send, share } from '../tests/helpers/circles'
import type { Item, Office, Told } from '../tests/helpers/circles'

// Random days of a crew, and after every step what must hold (PROTOCOL 21): every report has a reader and every question
// an answer, there is a line of orders up to the manager, everybody is given what concerns it and nothing else, each note
// is kept by the right one, everybody is told, and there and back is the same.
//
// The checks keep books of their own (who stands where, who had what on the day it was decided) and never ask the rules
// whether the rules are right. What the office does around the rules stands in tests/helpers/circles.ts.

const NAMES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon']
const STEPS = 160
const CREWS = 8

type Books = {
  /** Under whom each member stands. */
  stand: Record<string, string>
  /** Who stood in a module at its end. */
  last: Record<string, Set<string>>
  /** Who had a decision of the boss on its day. */
  day: Record<string, Set<string>>
  /** The list a shared note was written into, and whom it named. */
  note: Record<string, { book: string; whom: string[] }>
  /** The order a question is about. */
  piece: Record<string, string | undefined>
  /** The submanagers that ever got a part, by work item. */
  parts: Record<string, Set<string>>
}

const seen: Record<string, number> = {}

/** Plays `crews` crews from one seed; what broke, with the first case of each kind. */
function play(from: number, crews: number): Record<string, string> {
  let seed = (from * 7919) >>> 0
  const rnd = (n: number): number => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  const pick = <T>(all: readonly T[]): T => all[rnd(all.length)] as T
  const some = <T>(all: readonly T[]): T | undefined => (all.length === 0 ? undefined : pick(all))
  const bad: Record<string, string> = {}
  const fail = (what: string, more: unknown): void => void (bad[what] ??= JSON.stringify(more).slice(0, 400))
  const hit = (what: string): void => void (seen[what] = (seen[what] ?? 0) + 1)

  let s: Office
  let b: Books

  // The roster by name, made once for each roster: it is asked for at every turn.
  let roster: { of: Office['crew']['members']; by: Map<string, Office['crew']['members'][number]> } = { of: [], by: new Map() }
  const seat = (one: string): Office['crew']['members'][number] | undefined => {
    if (roster.of !== s.crew.members) roster = { of: s.crew.members, by: new Map(s.crew.members.map(member => [member.name, member])) }

    return roster.by.get(one)
  }
  const here = (one: string): boolean => one === M || seat(one) !== undefined
  const leads = (): string[] => NAMES.filter(here)
  const mems = (): string[] => Object.keys(b.stand).filter(here)
  const can = (one: string): boolean => here(one) && seat(one)?.paused !== true
  const under = (one: string): string => b.stand[one] ?? M
  const items = (): OpenItem[] => s.host.ledger.open
  const orders = (): OpenItem[] => items().filter(item => item.kind === 'order')
  const asks = (): OpenItem[] => items().filter(item => item.kind === 'escalate')
  const has = (to: string, work: string | undefined): OpenItem | undefined => orders().find(o => o.to === to && o.work === work)
  const works = (): string[] => s.crew.works.filter(work => work.closedAt === null).map(work => work.id)
  const kept = (): Item[] => Object.values(s.items).filter(item => !item.gone)
  const means = (name: string): string[] => {
    if (name === ALL) return mems()
    if (leads().includes(name)) return mems().filter(m => under(m) === name)
    if (NAMES.includes(name)) return [...(b.last[name] ?? [])].filter(here)

    return here(name) ? [name] : []
  }
  /** Whom an item is for: a shared note for its list, as it was on the day it was written, and for the members it names. */
  const names = (id: string, whom: readonly string[]): readonly string[] => {
    const note = b.note[id]

    return note === undefined ? whom : [note.book, ...note.whom]
  }
  const wants = (m: string, id: string, whom: readonly string[]): boolean =>
    (b.day[id]?.has(m) ?? false) || names(id, whom).some(name => means(name).includes(m) || (leads().includes(name) && orders().some(o => o.to === m && o.from === name)))
  const holder = (id: string, whom: readonly string[]): string => {
    const note = b.note[id]

    if (note !== undefined && (note.book === ALL || here(note.book))) return note.book === ALL ? M : note.book

    const about = note === undefined ? whom : [note.book]

    if (about.includes(ALL)) return M

    const all = new Set(about.flatMap(name => (leads().includes(name) ? [name] : means(name).map(under))))

    return all.size === 1 ? ([...all][0] as string) : M
  }
  const may = (giver: string, to: string, work: string): boolean => {
    if (!works().includes(work) || !here(giver) || !here(to) || giver === to || to === M) return false

    const cur = has(to, work)
    const lead = b.stand[to]

    if (giver === M) return lead === undefined || lead === M || !can(lead) || (has(lead, work) === undefined && !mems().some(m => m !== to && under(m) === lead && has(m, work) !== undefined))

    return leads().includes(giver) && lead !== undefined && has(giver, work) !== undefined && (cur === undefined ? lead === giver : cur.from === giver)
  }
  const order = (giver: string, to: string, work: string): { from: string; draft: Parameters<typeof send>[2] } => ({ from: giver, draft: { kind: 'order', to, work, text: `part ${s.n++}` } })
  const picture = (): string => JSON.stringify([mems().map(m => [m, leadOf(s.crew, m), givenTo(s, m)]), Object.values(s.items).map(i => [i.id, keeperOf(s.crew, i), i.for, i.had]), items()])

  /** What `wants` says, for every member and item of one moment: each name is looked up once. */
  function wanted(): (m: string, i: Item) => boolean {
    const sub = new Set(leads())
    const works = new Set(orders().map(o => `${o.to} ${o.from}`))
    const meaning = new Map<string, Set<string>>()
    const of = (name: string): Set<string> => {
      const known = meaning.get(name)

      if (known !== undefined) return known

      const made = new Set(means(name))

      meaning.set(name, made)

      return made
    }

    return (m, i) => (b.day[i.id]?.has(m) ?? false) || names(i.id, i.for).some(name => of(name).has(m) || (sub.has(name) && works.has(`${m} ${name}`)))
  }

  function holds(): void {
    const twice = new Set<string>()
    const mine = mems()
    const now = kept()
    const due = wanted()

    for (const o of orders()) {
      if (!here(o.to)) fail('an open order at a seat that is gone', o)
      if (!here(o.from)) fail('a report nobody gets', o)
      if (!works().includes(o.work ?? '')) fail('an open order in closed work', o)
      if (o.from !== M && has(o.from, o.work)?.from !== M) fail('no line up to the manager', o)

      const key = `${o.to} ${o.work ?? ''}`

      if (twice.has(key)) fail('two givers for one member in one work item', o)

      twice.add(key)
    }

    for (const a of asks()) {
      if (!here(a.to) || !here(a.from) || a.to === a.from) fail('a question nobody answers', a)

      const o = has(a.from, a.work)

      if (o !== undefined && o.id === b.piece[a.id] && a.to !== M && a.to !== o.from) fail('a question at the wrong one', a)
      // It is read where it is open: an unread one lies in that queue and in no other.
      const at = Object.keys(s.host.pending).filter(one => s.host.pending[one]?.some(env => env.id === a.id))

      if (at.join() !== (a.deliveredAt === undefined ? a.to : '')) fail('a question in the wrong queue', [a, at])
    }

    for (const one of Object.keys(s.host.pending)) if (!here(one) && s.host.pending[one]?.length !== 0) fail('mail for a seat that is gone', [one, s.host.pending[one]])

    for (const m of mine) {
      if (leadOf(s.crew, m) !== b.stand[m]) fail('a member stands elsewhere', [m, leadOf(s.crew, m), b.stand[m]])

      const got = new Set(givenTo(s, m))

      for (const i of now) if (due(m, i) !== got.has(i.id)) fail(got.has(i.id) ? 'a member is given what does not concern it' : `a member is not given a ${i.what}`, [m, i])

      if (under(m) !== M && !can(under(m))) for (const w of works()) if (refusal(s, M, order(M, m, w).draft) !== '') fail('nobody can step in for a submanager that cannot run', [m, w, refusal(s, M, order(M, m, w).draft)])
    }

    const judged: (Kept & { id: string })[] = [...now, ...Object.values(s.proposals).filter(p => p.open).map(p => ({ id: p.id, what: 'proposal' as const, for: p.for }))]

    for (const i of judged) if (keeperOf(s.crew, i) !== holder(i.id, i.for)) fail('kept by the wrong one', [i, keeperOf(s.crew, i), holder(i.id, i.for)])
    for (const p of Object.values(s.proposals)) if (p.open && !s.told.some(t => t.to === holder(p.id, p.for) && t.item === p.id)) fail('a proposal its judge does not know of', p)

    for (const w of s.crew.works) if (w.extraBudget !== PART_BUDGET * (b.parts[w.id]?.size ?? 0)) fail('the messages of an item do not fit the submanagers with a part', [w, [...(b.parts[w.id] ?? [])]])

    if (givenTo(s, 'crew-dev').length > 0 || leadOf(s.crew, 'crew-dev') !== M) fail('the member that changes Crew is drawn into the product', s.crew.modules)
  }

  /** The parts of the submanagers, noted after each step from who has an order: no rule is asked. */
  function noteParts(): void {
    for (const o of orders()) if (NAMES.includes(o.to) && o.work !== undefined) (b.parts[o.work] ??= new Set()).add(o.to)
  }

  const told = (since: number, to: string, what: string, more: (line: Told) => boolean = () => true): void => {
    if (here(to) && !s.told.slice(since).some(line => line.to === to && line.what === what && more(line))) fail(`not told: ${what}`, [to, s.told.slice(since)])
  }

  /** Everybody can run again and finishes: from any day, all work can be brought to its end, and each report has a reader. */
  function drains(): void {
    for (const member of s.crew.members) pause(s, member.name, false)
    s.host = { ...s.host, ledger: { ...s.host.ledger, open: orders() }, pending: {} }

    const done = (o: OpenItem): Parameters<typeof send>[2] => ({ kind: 'report', status: 'done', work: o.work, text: 'done' })

    for (let round = 0; round < 60; round++) {
      const left = orders()

      if (left.length === 0) return

      const ready = left.filter(o => refusal(s, o.to, done(o)) === '')

      if (ready.length === 0) return fail('work that can never end', left)

      for (const o of ready) {
        if (!items().some(item => item.id === o.id)) continue

        const env = send(s, o.to, done(o))

        if (typeof env === 'string' || !here(env.to)) fail('a report nobody gets', [o, env])
      }
    }
  }

  const whom = (): string[] => {
    const m = mems()
    const l = NAMES.filter(one => b.last[one] !== undefined || here(one))

    return [...new Set(pick([[ALL], [pick(m)], [pick(m), pick(m)], l.length > 0 ? [pick(l)] : [ALL], l.length > 0 ? [pick(l), pick(m)] : [ALL]]))]
  }

  /** Orders a step may have moved: whose giver is another one now is told, and so is the member. */
  const taken = (since: number, before: OpenItem, to: string): void => {
    told(since, before.from, 'work taken over', line => line.name === before.to && line.work === before.work)
    told(since, to, 'work given', line => line.name === before.to && line.work === before.work)
    told(since, before.to, 'your work is led by', line => line.work === before.work && line.by === to)
  }

  for (let crew = 0; crew < crews && Object.keys(bad).length === 0; crew++) {
    b = { stand: {}, last: {}, day: {}, note: {}, piece: {}, parts: {} }
    for (let i = 0; i < 8; i++) b.stand[`m${i}`] = M
    s = newOffice(Object.keys(b.stand))

    for (let step = 0; step < STEPS && Object.keys(bad).length === 0; step++) {
      const mem = mems()
      const sub = leads()
      const all = [M, ...sub]
      const open = orders()
      const what = rnd(108)
      const t = s.told.length

      if (what < 6) {
        const name = pick(NAMES)

        if (!here(name)) {
          if (b.last[name] !== undefined) hit('make again')
          make(s, name)
          hit('make')
        }
      } else if (what < 20) {
        const m = pick(mem)
        const to = pick(all)
        const was = under(m)
        const before = picture()
        const busy = open.filter(o => o.to === m)
        const rules = kept().filter(i => i.what === 'decision' && was !== M && i.for.includes(was) && b.day[i.id]?.has(m) !== true && !i.for.includes(m) && !i.for.includes(ALL)).map(i => i.id)

        move(s, [m], to)
        b.stand[m] = to
        hit(busy.length > 0 ? 'move, busy' : 'move, free')

        if (was !== to) {
          told(t, was, 'left', line => line.name === m)
          told(t, m, 'you stand under', line => line.lead === to)
          told(t, to, 'joined', line => line.name === m && rules.every(i => line.held?.includes(i) === true))
        }

        if (JSON.stringify(orders()) !== JSON.stringify(open)) fail('a move touches running work', busy)

        const keep = { ...s }

        move(s, [m], was)
        b.stand[m] = was
        if (picture() !== before) fail('there and back is not as before', [m, was, to])
        s = keep
        b.stand[m] = to
      } else if (what < 25) {
        const o = some(open.filter(one => !sub.includes(one.to) && one.from !== under(one.to)))

        if (o !== undefined) {
          const to = under(o.to)

          hand(s, o.to, o.work ?? '')
          hit(to === M ? 'hand over to the manager' : 'hand over')
          if (has(o.to, o.work)?.from !== to) fail('work handed over half', o)
          if (has(o.to, o.work)?.id !== o.id) fail('a hand-over sends a new order', o)
          taken(t, o, to)
        }
      } else if (what < 28 && sub.length > 0) {
        const x = pick(sub)
        const to = pick(all.filter(one => one !== x))
        const team = mem.filter(m => under(m) === x)
        const had = Object.fromEntries(team.map(m => [m, givenTo(s, m)]))
        const gave = open.filter(o => o.from === x)
        const asked = asks().filter(a => a.to === x).map(a => a.id)
        const parts = open.filter(o => o.to === x).map(o => o.work)
        const unread = (s.host.pending[x] ?? []).filter(env => env.kind === 'report').map(env => env.id)

        fire(s, x, to)
        b.last[x] = new Set(team)
        for (const m of team) b.stand[m] = to
        hit('fire a submanager')

        for (const m of team) {
          for (const i of had[m] ?? []) if (!givenTo(s, m).includes(i)) fail('a fire takes something from its members', [m, s.items[i]])
          told(t, m, 'you stand under', line => line.lead === to)
        }

        for (const o of gave) {
          if (items().find(one => one.id === o.id)?.from !== to) fail('work of a fired submanager is lost', o)
          taken(t, o, to)
        }

        for (const a of asked) if (!asks().some(one => one.id === a)) fail('a question to a fired submanager is lost', a)
        for (const w of parts) if (to !== M && has(to, w)?.from !== M) fail('the part of a fired submanager is lost', [x, to, w])
        for (const id of unread) if (s.host.pending[to]?.some(env => env.id === id) !== true) fail('a report to a fired submanager is lost', id)

        told(t, to, 'took over', line => line.name === x && kept().filter(i => i.for.includes(x)).every(i => line.about?.includes(i.id) === true))
        told(t, M, 'took over', line => line.name === x)
      } else if (what < 30 && mem.length > 3) {
        const x = pick(mem)
        const had = open.filter(o => o.to === x)
        const lead = under(x)

        letGo(s, x)
        hit('let a member go')
        for (const o of had) told(t, o.from, 'let go', line => line.work === o.work)
        if (lead !== M) told(t, lead, 'let go')
      } else if (what < 33) {
        const to = pick(all)

        hire(s, `n${step}`, to)
        b.stand[`n${step}`] = to
        hit('hire')
        if (to !== M) told(t, to, 'joined')
      } else if (what < 39) {
        openItem(s)
        hit('open')
      } else if (what < 62 && works().length > 0) {
        // Half of them where a submanager has a part and gives one of its own work, or tries to give it to somebody else's.
        const part = rnd(2) === 1 ? some(open.filter(o => sub.includes(o.to))) : undefined
        const own = part === undefined ? [] : mem.filter(m => under(m) === part.to || has(m, part.work) !== undefined)
        const w = part?.work ?? pick(works())
        const giver = part === undefined ? pick(all) : pick([part.to, part.to, part.to, M])
        const to = pick(own.length > 0 ? own : [...mem, ...sub, ...sub])
        const before = has(to, w)
        const direct = giver === M && sub.includes(to) ? open.filter(o => o.work === w && o.from === M && b.stand[o.to] === to) : []
        const about = before === undefined ? [] : asks().filter(a => a.from === to && a.work === w && a.to === before.from)
        // Asked before it is sent: an order that was let through is one the books then agree with.
        const allowed = may(giver, to, w)
        const sent = send(s, giver, order(giver, to, w).draft)

        if ((typeof sent !== 'string') !== allowed) fail(typeof sent !== 'string' ? 'an order that must be refused' : 'an order that must be allowed', [giver, to, w, sent])
        else if (typeof sent !== 'string') {
          hit(giver === M ? (sub.includes(to) ? 'order to a submanager' : under(to) !== M ? 'order past a submanager' : 'order') : 'order of a submanager')

          for (const o of open) if (o.id !== before?.id && !direct.includes(o) && items().find(one => one.id === o.id)?.from !== o.from) fail('an order takes along what is not its own', o)
          for (const a of about) if (asks().find(one => one.id === a.id)?.to !== giver) fail('a question stays with the one that no longer leads the piece', a)

          if (before !== undefined && before.from !== giver) {
            taken(t, before, giver)
            hit('the manager steps in')
          }

          if (giver === M && b.stand[to] !== undefined && b.stand[to] !== M) told(t, under(to), 'the manager ordered your member', line => line.name === to && line.work === w)

          for (const o of direct) {
            hit('a piece goes along')
            if (has(o.to, w)?.from !== to || has(o.to, w)?.id !== o.id) fail('a piece stays beside its submanager', o)
            taken(t, o, to)
          }
        } else if (sent.length > 0) hit('refused, with the reason')
      } else if (what < 78 && open.length > 0) {
        const o = pick(open)
        const how = pick(['done', 'done', 'done', 'partial', 'blocked'] as const)
        const under1 = open.filter(one => one.from === o.to && one.work === o.work)
        const sent = send(s, o.to, { kind: 'report', status: how, work: o.work, text: how })
        const ok = typeof sent !== 'string'

        if (ok === (how === 'done' && under1.some(one => one.state === undefined))) fail('done before its members, or never done', [o, sent])
        else if (typeof sent !== 'string') {
          if (!here(sent.to)) fail('a report nobody gets', o)
          if (sent.to !== o.from) fail('a report at the wrong one', [o, sent])
          if (how === 'done' && [o, ...under1].some(one => items().some(item => item.id === one.id))) fail('done leaves a piece open', [o, under1])
          if (how !== 'done' && has(o.to, o.work)?.state !== how) fail('a piece that is not done is closed', o)
          hit(`report ${how}`)
        }
      } else if (what < 84) {
        const m = pick([...mem, ...sub])
        const mine = [...new Set(open.filter(o => o.to === m).map(o => o.work))]
        const w = rnd(3) > 0 ? some(mine) : undefined
        const sent = send(s, m, { kind: 'escalate', category: 'scope', ...(w === undefined ? {} : { work: w }), text: `question ${s.n++}` })

        // Without a work item the tool names the only one the seat works on, and asks which one it is where there are more.
        if (typeof sent === 'string') {
          if (w !== undefined || mine.length < 2) fail('a question that is refused', [m, w, sent])
          else hit('a question about one of several')
        } else {
          const about = has(m, w ?? mine[0])
          const to = about?.from ?? b.stand[m] ?? M

          b.piece[sent.id] = about?.id
          if (sent.to !== to) fail('a question at the wrong one', [sent, to])
          hit('question')
        }
      } else if (what < 88) {
        const a = some(asks())

        if (a !== undefined) {
          const sent = send(s, a.to, { kind: 'reply', re: a.id, text: 'answer' })

          if (typeof sent === 'string' || sent.to !== a.from || asks().some(one => one.id === a.id)) fail('a question that cannot be answered', [a, sent])
          hit('answer')
        }
      } else if (what < 90) {
        // One it was reminded of, or whose reader cannot run. A reader that asked somebody else after it read the
        // question waits for that answer first.
        const waits = (a: OpenItem): boolean => can(a.to) && asks().some(one => one.from === a.to && one.ts > (a.deliveredAt ?? Infinity))
        const up = asks().filter(a => a.to !== M && (a.reminded || !can(a.to)) && !waits(a))
        const still = asks().filter(a => a.to !== M && !up.includes(a) && can(a.to) && !waits(a))

        later(s)
        for (const a of up) if (asks().find(one => one.id === a.id)?.to !== M) fail('a question that is never answered', a)
        for (const a of up) if (s.host.pending[M]?.find(env => env.id === a.id)?.passed !== a.to) fail('the manager does not read who did not answer', a)
        for (const a of still) if (asks().find(one => one.id === a.id)?.to !== a.to) fail('a question passed on without a reminder', a)
        if (up.length > 0) hit('a question goes up')
        if (still.length > 0) hit('a question is reminded of')
      } else if (what < 98) {
        const kind = rnd(4)
        const f = whom()
        const old = some(kept().filter(i => i.boss))

        if (kind === 0) {
          const lead = holder('', f)

          b.note[share(s, f)] = { book: lead === M ? ALL : lead, whom: f }
          hit(lead === M ? 'a note for everybody' : 'a note for a module')
        } else if (kind === 1) {
          const p = propose(s, f)

          hit('proposal')
          if (rnd(2) === 1) answered(s, p)
        } else {
          const boss = kind === 2
          const replaced = boss && old !== undefined && rnd(3) === 0 ? old : undefined
          const had = replaced === undefined ? [] : mem.filter(m => wants(m, replaced.id, replaced.for))
          const id = decide(s, f, boss, replaced?.id)

          if (boss) b.day[id] = new Set([...mem.filter(m => wants(m, id, f)), ...had])
          if (replaced !== undefined) hit('a decision replaced')
        }

        hit('note or decision')
      } else if (what < 102 && works().length > 0) {
        const w = pick(works())
        const left = open.filter(o => o.work === w && o.state === undefined).map(o => o.to)
        const named = closeItem(s, w)

        if ([...named].sort().join() !== [...left].sort().join()) fail('closed over somebody who works', [w, left, named])
        if (named.length > 0 && works().includes(w) !== true) fail('closed over somebody who works', [w, left, named])

        if (named.length > 0 && rnd(4) === 0) {
          closeItem(s, w, true)
          hit('close anyway')
        } else if (named.length === 0) hit('close')
      } else if (what < 106) {
        const x = pick([...mem, ...sub])

        pause(s, x, can(x))
        hit('pause or resume')
      } else if (sub.length > 0) {
        const before = { ...b.stand }
        const m = pick(mem)
        const to = pick(sub)
        const modules = Object.fromEntries(Object.entries(s.crew.modules ?? {}).map(([name, list]) => [name, sub.includes(name) ? list.filter(one => one !== m) : list]))

        s.crew = { ...s.crew, modules: { ...modules, [to]: [...(modules[to] ?? []), m] } }
        b.stand[m] = to
        caughtUp(s, before)
        hit('the file changed by hand')

        if (before[m] !== to) {
          told(t, before[m] ?? M, 'left')
          told(t, to, 'joined')
          told(t, m, 'you stand under')
        }
      }

      noteParts()
      holds()
    }

    drains()
  }

  return bad
}

/** Everything a day can hold: a kind that is never played is never looked at. */
const PLAYED = [
  'make',
  'make again',
  'move, busy',
  'move, free',
  'hand over',
  'hand over to the manager',
  'fire a submanager',
  'let a member go',
  'hire',
  'open',
  'order',
  'order to a submanager',
  'order past a submanager',
  'order of a submanager',
  'the manager steps in',
  'a piece goes along',
  'refused, with the reason',
  'report done',
  'report partial',
  'report blocked',
  'question',
  'a question about one of several',
  'answer',
  'a question is reminded of',
  'a question goes up',
  'a note for everybody',
  'a note for a module',
  'proposal',
  'a decision replaced',
  'note or decision',
  'close',
  'close anyway',
  'pause or resume',
  'the file changed by hand',
]

describe('random days of crews with submanagers', () => {
  for (let seed = 1; seed <= 25; seed++) {
    test(`seed ${seed}: ${CREWS} crews of ${STEPS} steps, and what must hold after each`, () => {
      expect(play(seed, CREWS)).toEqual({})
    })
  }

  test('every kind of step was played', () => {
    expect(PLAYED.filter(what => (seen[what] ?? 0) < 5)).toEqual([])
    expect(Object.keys(seen).filter(what => !PLAYED.includes(what))).toEqual([])
  })
})
