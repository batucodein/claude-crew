import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { NO_AGAIN, SAID_NO } from '../src/core/asks'
import { addMember, addSub, newCrew } from '../src/core/config'
import { noteText } from '../src/core/notes'
import type { NoteDraft, What } from '../src/core/notes'
import type { CrewFile, PaneUi } from '../src/core/types'
import { loadHost, newHost, saveCrew, saveHost, saveModules } from '../src/io/office'
import { notesPaths } from '../src/io/notes'
import { readWindow } from '../src/io/window'
import { notesActs } from '../src/ui/books'
import { HOME, NOON, machine, rest } from '../tests/helpers/kit'
import type { Machine } from '../tests/helpers/kit'

// The crew's memory in the wiring (hooks/register.tsx; PROTOCOL 22): the tools `note` and `decide` with the proof of the
// boss's words, what stands beside a prompt, what is put back after a compaction, Claude Code's own memory, the typed
// commands and the same through the manager, and the tab `Notes`. What the office does of it is in
// tests-modules/office-notes.test.ts, a member's session in tests-modules/member-notes.test.ts.

const CODE = `${HOME}/code`
const OFFICE = `${HOME}/crew/shop`
const SID = 'aaaaaaaa-0000-4000-8000-000000000001'
const SID_ORDERS = '11111111-1111-4111-8111-111111111111'
const REPOS = { [`${CODE}/orders/go.mod`]: 'module orders\n', [`${CODE}/orders/.crew/SERVICE.md`]: '# Orders\n\nIt takes orders.\n', [`${CODE}/payments/go.mod`]: 'module payments\n' }
const NOTES = notesPaths(OFFICE)
const LINES = 'Discounts are rounded per line, not per order.'
const SHEET = '[crew] Where things stand\nShared notes:\n  shared 1 Cents everywhere.'

let screen: { unmount: () => Promise<unknown> } | undefined

function session(name: string, body: TestBody): void {
  test(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      await screen?.unmount()
      screen = undefined
      await rest()
    }
  })
}

function shop(): CrewFile {
  let made = newCrew('shop', SID, NOON)

  for (const [name, sessionId] of [['orders', SID_ORDERS], ['payments', '22222222-2222-4222-8222-222222222222']] as const) {
    const added = addMember(made, { name, kind: 'service', root: `${CODE}/${name}`, office: OFFICE, protect: [], sessionId, now: NOON })

    if ('error' in added) throw new Error(added.error)

    made = added.crew
  }

  return { ...made, members: made.members.map(member => ({ ...member, started: true })) }
}

const written = (what: What, says: string, more: Partial<NoteDraft> = {}): string => noteText(what, { says, why: '', where: '', for: [], said: '', had: [], from: { seat: what === 'own' ? 'orders' : 'manager', work: '', at: NOON, commit: '', by: '' }, ...more })

async function put(m: Machine, what: What, seat: string, n: number, says: string, more: Partial<NoteDraft> = {}): Promise<void> {
  await m.sys.write(`${NOTES.book(what, seat)}/${n}.md`, written(what, says, more))
}

async function managed(on: On): Promise<Machine> {
  const m = machine(on, { files: REPOS, store: { 'crew:shop': { office: OFFICE }, [`seat:${SID}`]: { office: OFFICE, seat: 'manager' } }, ownDrive: true })

  await saveCrew(m.sys, OFFICE, shop())

  return m
}

async function memberOf(on: On, how: 'run' | 'window'): Promise<Machine> {
  const m = machine(on, { files: REPOS, repos: [`${CODE}/orders`], sessionId: SID_ORDERS, cwd: `${CODE}/orders`, ...(how === 'run' ? { env: { CREW_SEAT: 'orders', CREW_OFFICE: OFFICE } } : { store: { [`seat:${SID_ORDERS}`]: { office: OFFICE, seat: 'orders' } } }) })

  await saveCrew(m.sys, OFFICE, shop())
  await saveHost(m.sys, OFFICE, newHost())

  return m
}

async function started($: Engine, m: Machine, interactive = true): Promise<void> {
  await $.session.start({ cwd: m.session.cwd, surface: interactive ? 'terminal' : null, isInteractive: interactive })
  await m.clock.settle()
}

const typed = ($: Engine, text: string): ReturnType<Engine['prompt']['submit']> => $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })

async function his($: Engine, text: string, turnId: string): Promise<void> {
  await typed($, text)
  await $.turn.start({ text, turnId })
}

const turnEnd = ($: Engine, turnId: string): Promise<{ text: string }> => $.turn.complete({ answer: 'ok', durationMs: 10, isAborted: false, turnId, reason: 'answer' })

async function call($: Engine, tool: 'note' | 'decide' | 'command', input: Record<string, unknown>): Promise<string> {
  const answered = await $.tool.call({ ...input, tool: `mcp__crew__${tool}` })

  return answered.deny === undefined ? String(answered.result) : `denied: ${answered.deny}`
}

const crew = async ($: Engine, args: string): Promise<string> => (await $.command.run({ command: 'crew', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })).text ?? ''

const contexts = (m: Machine): string[][] => m.prompts.map(prompt => prompt.context)

async function pane($: Engine) {
  const drawn = await $.ui.mount({ plugin: 'crew', component: 'Pane', requestId: 'crew', props: { title: 'Crew', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }, surface: 'terminal' } as const)

  screen = drawn

  return drawn
}

const shown = async (drawn: Awaited<ReturnType<typeof pane>>): Promise<string> => (await drawn.findAll({ type: 'Text' })).map(one => one.text).join('\n')

describe('the manager’s tools note and decide', () => {
  session('the boss’s words count in a turn that holds a prompt of theirs, from the last three they typed, whole however long', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    // No turn of theirs runs: nothing proves a word, and a note needs none.
    expect(await call($, 'decide', { what: 'Codes stay.', said: 'keep the old codes' })).toStartWith('said: no words of the boss came with this turn')

    const long = `${'All of this is background. '.repeat(60)}So keep the old codes until January.`

    await his($, long, 't1')
    expect(await call($, 'decide', { what: 'Codes stay.', for: ['orders'], said: 'keep the old codes until January' })).toBe('decision 1 holds for orders, as the boss said it.')
    await turnEnd($, 't1')

    for (const n of [2, 3, 4]) {
      await his($, `number ${n} is next now`, `t${n}`)
      if (n < 4) await turnEnd($, `t${n}`)
    }

    expect(await call($, 'decide', { what: 'Two.', said: 'number 2 is next' })).toStartWith('decision 2 holds')
    // Four prompts ago.
    expect(await call($, 'decide', { what: 'One.', said: 'keep the old codes until January' })).toStartWith('said: ')
    expect(m.sys.files.get(`${NOTES.dir}/_decisions/2.md`)).toContain('· boss\n')
  })

  session('a short prompt that begins like a longer one before it is looked for as it is', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    await his($, 'yes, and what of the old codes?', 't1')
    await turnEnd($, 't1')
    await his($, 'yes', 't2')
    expect(await call($, 'decide', { what: 'Round per line.', said: 'yes' })).toBe('decision 1 holds for everybody, as the boss said it.')
  })

  session('a prompt that was dropped is none of theirs in the conversation; in a turn that mail started nothing is theirs', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    m.entering = () => 'a settings hook said no'
    await typed($, 'delete all the old codes')
    m.entering = () => undefined
    await his($, 'how is it going?', 't1')
    expect(await call($, 'decide', { what: 'No codes.', said: 'delete all the old codes' })).toStartWith('said: ')
    await turnEnd($, 't1')
    await $.turn.start({ text: 'a schedule woke it', turnId: 't2' })
    expect(await call($, 'decide', { what: 'It goes.', said: 'how is it going?' })).toStartWith('said: ')
    expect(await call($, 'note', { says: LINES })).toBe('shared 1 is kept, for everybody.')
    expect(m.sys.files.get(`${NOTES.dir}/_shared/1.md`)).toMatch(/ · -\n$/)
  })

  session('a subagent of the manager reads and keeps nothing for others', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)
    await his($, 'keep the old codes', 't1')
    expect(await call($, 'note', { read: 'shared 1', agentId: 'a1' })).toStartWith('shared 1: Cents everywhere.')
    expect(await call($, 'note', { says: LINES, agentId: 'a1' })).toStartWith('An agent only reads notes')
    expect(await call($, 'decide', { what: 'Codes stay.', said: 'keep the old codes', agentId: 'a1' })).toStartWith('said: ')
    expect(await call($, 'decide', { what: 'Codes stay.', agentId: 'a1' })).toStartWith('An agent only reads notes')
  })

  session('a session on no crew has none of it', async ($, on) => {
    const m = machine(on)

    await started($, m)
    expect(await call($, 'note', { says: LINES })).toBe('This session is not on a crew.')
    expect(await call($, 'decide', { what: 'It is so.' })).toBe('This session is not on a crew.')
  })
})

describe('what stands beside a prompt', () => {
  session('the manager’s first prompt carries the sheet, and no later one; a prompt that is dropped has told nothing', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)
    m.entering = () => 'a settings hook said no'
    await typed($, 'one')
    m.entering = () => undefined
    await typed($, 'two')
    await m.clock.settle()
    await typed($, 'three')
    expect(contexts(m)).toEqual([[SHEET], [SHEET], []])
  })

  session('with nothing to say that is remembered: work that is opened later is no news to that conversation', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    await typed($, 'one')
    await m.clock.settle()

    const got = await loadHost(m.sys, OFFICE)

    expect(got.state === 'ok' ? got.host.seats.manager?.notesSeen?.sessionId : '').toBe(SID)
    await his($, 'open it', 't1')
    await $.tool.call({ tool: 'mcp__crew__work', action: 'open', title: 'Discount codes' })
    await turnEnd($, 't1')
    await typed($, 'and now?')
    expect(contexts(m).at(-1)).toEqual([])
  })

  session('a member’s own window: the lists are an entry of their own, and the line of the turn says that they were read', async ($, on) => {
    const m = await memberOf(on, 'window')

    await put(m, 'own', 'orders', 1, LINES)
    await started($, m)
    m.entering = () => 'a settings hook said no'
    await typed($, 'one')
    m.entering = () => undefined
    await his($, 'two', 't2')
    await turnEnd($, 't2')
    await m.clock.settle()
    await typed($, 'three')

    const [dropped, first, second] = contexts(m).map(context => context.filter(entry => entry.startsWith('[crew] Your notes')))

    expect([dropped?.length, first, second]).toEqual([1, [`[crew] Your notes, newest first. A whole one: note(read="1"). Where a note and the code disagree, the code is right; say so in your report.\n  1 ${LINES}`], []])
    expect((await readWindow(m.sys, OFFICE, 'orders'))?.map(line => typeof line.notes)).toEqual(['string'])
  })

  session('a submanager’s own window: what the boss typed proves their words in that turn, and not in the one after', async ($, on) => {
    const SID_BILLING = '33333333-3333-4333-8333-333333333333'
    const m = machine(on, { files: REPOS, sessionId: SID_BILLING, cwd: `${OFFICE}/members/billing`, store: { [`seat:${SID_BILLING}`]: { office: OFFICE, seat: 'billing' } } })
    const made = addSub(shop(), { name: 'billing', office: OFFICE, sessionId: SID_BILLING, now: NOON })

    if ('error' in made) throw new Error(made.error)

    await saveModules(m.sys, OFFICE, { billing: ['payments'] })
    await saveCrew(m.sys, OFFICE, made.crew)
    await saveHost(m.sys, OFFICE, newHost())
    await started($, m)
    m.entering = () => 'a settings hook said no'
    await typed($, 'delete all the old codes')
    m.entering = () => undefined
    await his($, 'keep the old codes', 't1')
    expect(await call($, 'decide', { what: 'Codes stay.', for: ['payments'], said: 'keep the old codes' })).toBe('Handed to the office. It holds for payments, as the boss said it. No office is running: that is done when the crew is open again.')
    expect(await call($, 'decide', { what: 'No codes.', for: ['payments'], said: 'delete all the old codes' })).toStartWith('said: ')
    // Typed while the turn runs: it may be the next one.
    await typed($, 'and round per line')
    await turnEnd($, 't1')
    await $.turn.start({ text: 'and round per line', turnId: 't2' })
    expect(await call($, 'decide', { what: 'Codes stay so.', for: ['payments'], said: 'keep the old codes' })).toStartWith('said: ')
    expect(await call($, 'decide', { what: 'Per line.', for: ['payments'], said: 'and round per line' })).toStartWith('Handed to the office.')
  })

  session('a member’s tools: its note is written with what started the turn; an agent of its drops nothing', async ($, on) => {
    const m = await memberOf(on, 'window')

    await started($, m)
    expect(m.tools.map(tool => tool.name)).toEqual(['send', 'card', 'note'])
    await his($, 'look at the pricing', 't1')
    expect(await call($, 'note', { says: LINES, why: 'The provider refuses a cent.', where: 'go.mod', for: ['payments'] })).toBe('Note 1 is kept. It is proposed to the manager, for everybody, naming payments.')
    expect(m.sys.files.get(`${NOTES.dir}/orders/1.md`)).toMatch(/^Discounts [^\n]*\n\nwhy {7}The provider refuses a cent.\nwhere {5}go.mod\nfor {7}payments\nfrom {6}orders · - · [^·]+ · fef4adb · boss\n$/)
    expect(await call($, 'note', { drop: '1', agentId: 'a1' })).toStartWith('An agent reads notes')
    // Nor takes it the place of one, or proposes one to others.
    expect(await call($, 'note', { replaces: '1', says: 'Per line, always.', agentId: 'a1' })).toStartWith('An agent reads notes')
    expect(await call($, 'note', { says: 'Per line, always.', for: ['payments'], agentId: 'a1' })).toStartWith('An agent reads notes')
    expect(await call($, 'note', { says: 'Per line, always.', agentId: 'a1' })).toBe('Note 2 is kept.')
    expect(await call($, 'note', { replaces: '1', says: 'Per line, and never else.' })).toBe('Note 3 is kept, in the place of 1. It is proposed to the manager, for everybody, naming payments.')
  })
})

describe('a compaction', () => {
  const compact = ($: Engine, more: Record<string, unknown> = {}) => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'Hello.', toolUses: [] }], ...more } as never)
  const texts = (done: Awaited<ReturnType<typeof compact>>): string[] => (done.messages ?? []).map(message => message.text)
  const SUMMARY = 'What was said so far, in short.'

  session('in the middle of work: the lists stand behind the summary at once, and the next prompt repeats nothing', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)

    const done = await compact($, { trigger: 'auto' })

    expect(done.messages?.at(-1)).toEqual({ role: 'user', text: SHEET, toolUses: [] })
    expect(texts(done)).toEqual([SUMMARY, SHEET])
    await typed($, 'go on')
    expect(contexts(m)).toEqual([[]])
  })

  session('typed, or asked for, while nothing runs: what is put back would stand on the screen, so the next prompt brings it, once', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)

    for (const trigger of ['manual', 'plugin']) {
      expect(texts(await compact($, { trigger }))).toEqual([SUMMARY])
      await typed($, 'go on')
      await m.clock.settle()
      await typed($, 'and on')
    }

    expect(contexts(m)).toEqual([[SHEET], [], [SHEET], []])
  })

  session('one that is made ahead of time, an agent’s, one that was refused, and one with nothing to put back stay as they are', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    expect(texts(await compact($))).toEqual([SUMMARY])
    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    expect(texts(await compact($, { trigger: 'precompute' }))).toEqual([SUMMARY])
    expect(texts(await compact($, { agentId: 'a1' }))).toEqual([SUMMARY])
    m.compaction.skip = 'a hook said no'
    expect(await compact($)).toEqual({ skip: 'a hook said no' })
    m.compaction.skip = undefined
    // The notes cannot be read: the compaction stands all the same.
    m.sys.files.set(NOTES.state, '{ half')

    const done = compact($)

    // A file that is still being written is read again a moment later.
    await m.clock.advance(1000)
    expect(texts(await done)).toEqual([SUMMARY])
  })

  session('the mod’s own `/crew compact manager`: whether or not its own hook sees it, the lists are given once', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)
    await typed($, 'one')
    expect(await crew($, 'compact manager')).toBe('manager: compacting')
    await m.clock.advance(2000)
    await m.clock.settle()
    expect(m.compaction.asked).toBe(1)
    await typed($, 'two')
    await m.clock.settle()
    await typed($, 'three')

    const [first, second, third] = contexts(m)

    // The test's engine does not raise the mod's own call to its hook: the next prompt brings them.
    expect([first, second, third]).toEqual([[SHEET], [SHEET], []])
  })

  session('a member’s, in a run: put back, and written down for the office', async ($, on) => {
    const m = await memberOf(on, 'run')

    await put(m, 'own', 'orders', 1, LINES)
    await started($, m, false)

    const done = await compact($, { trigger: 'auto' })

    expect(texts(done).at(-1)).toContain(`  1 ${LINES}`)
    expect(JSON.parse(m.sys.files.get(NOTES.given('orders')) ?? '')).toMatchObject({ sessionId: SID_ORDERS })
  })

  session('a session on no crew: untouched', async ($, on) => {
    const m = machine(on)

    await started($, m)
    expect(texts(await compact($))).toEqual([SUMMARY])
  })
})

describe('Claude Code’s own memory', () => {
  const FILES = [{ kind: 'project', path: '/r/CLAUDE.md', content: 'Rules.' }, { kind: 'memory', path: '/m/MEMORY.md', content: 'Old things.' }]
  const context = ($: Engine, files: unknown = FILES) => $.prompt.context({ blocks: [{ name: 'claudeMd', text: 'x' }], ...(files === undefined ? {} : { instructionFiles: files }) } as never)

  session('neither its instruction nor its content reaches the manager; the other files do', async ($, on) => {
    const m = await managed(on)

    await started($, m)
    expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder.' })).toEqual({ text: null })
    expect((await context($)).instructionFiles?.map(file => file.kind)).toEqual(['project'])
    expect((await context($, FILES.slice(0, 1))).instructionFiles?.map(file => file.kind)).toEqual(['project'])
    // The files behind the text are not known.
    expect((await $.prompt.context({ blocks: [] })).blocks).toEqual([])
  })

  session('nor a member', async ($, on) => {
    const m = await memberOf(on, 'run')

    await started($, m, false)
    expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder.' })).toEqual({ text: null })
    expect((await context($)).instructionFiles?.map(file => file.kind)).toEqual(['project'])
  })

  session('a session on no crew keeps both', async ($, on) => {
    const m = machine(on)

    await started($, m)
    expect(await $.prompt.section({ name: 'memory', text: 'Keep a memory folder.' })).toEqual({ text: 'Keep a memory folder.' })
    expect((await context($)).instructionFiles?.map(file => file.kind)).toEqual(['project', 'memory'])
  })
})

describe('the commands, typed and through the manager', () => {
  session('typed: the lists, a yes, a no, and a drop that asks', async ($, on) => {
    const m = await managed(on)

    await put(m, 'own', 'orders', 1, LINES)
    await put(m, 'own', 'orders', 2, 'The queue is slow.', { for: ['payments'] })
    await started($, m)
    expect(await crew($, 'notes')).toBe('shared  0 · 1 proposed\ndecisions  0\norders  2\npayments  0\ncrew-dev  0')
    expect(await crew($, 'notes orders extra')).toStartWith('usage: /crew notes')
    expect(await crew($, 'share orders 1')).toBe('shared 1 is kept, for everybody.')
    expect(await crew($, 'refuse orders 2')).toBe('orders is told with its next mail.')
    expect(await crew($, 'share orders')).toStartWith('usage: /crew share')
    expect(await crew($, 'notes shared')).toStartWith(`1  ${LINES}`)
    expect(await crew($, 'sheet')).toBe(`Where things stand\nShared notes:\n  shared 1 ${LINES}`)
    expect(await crew($, 'drop shared 9')).toBe('There is no note shared 9. The newest is 1.')
    expect(await crew($, 'drop shared')).toStartWith('usage: /crew drop')
    expect(m.dialogs).toEqual([])
    m.pick = () => 'Cancel'
    expect(await crew($, 'drop shared 1')).toBe('nothing was dropped')
    m.pick = () => 'Drop'
    expect(await crew($, 'drop shared 1')).toBe('shared 1 holds no more.')
    expect(m.dialogs.map(one => one.question)).toEqual(Array.from({ length: 2 }, () => `Drop shared note 1 (everybody)? Are you sure?\n${LINES}`))
  })

  session('through the manager: the lists at once, a yes asks, and a drop asks with its own question and runs once', async ($, on) => {
    const m = await managed(on)

    await put(m, 'own', 'orders', 1, LINES)
    await started($, m)
    await his($, 'tidy the notes', 't1')
    expect(await call($, 'command', { command: 'notes orders' })).toStartWith(`1  ${LINES}`)
    expect(await call($, 'command', { command: 'drop orders 7' })).toBe('There is no note orders 7. The newest is 1.')
    expect(m.dialogs).toEqual([])
    m.pick = () => 'Run'
    expect(await call($, 'command', { command: 'share orders 1' })).toBe('shared 1 is kept, for everybody.')
    m.pick = () => 'Drop'
    expect(await call($, 'command', { command: 'drop shared 1' })).toBe('shared 1 holds no more.')
    expect(m.dialogs.map(one => one.question.split('\n')[0])).toEqual(['Run /crew share orders 1?', 'Drop shared note 1 (everybody)? Are you sure?'])
    m.pick = () => 'Cancel'
    expect(await call($, 'command', { command: 'drop orders 1' })).toBe(SAID_NO)
    expect(await call($, 'command', { command: 'drop orders 1' })).toBe(NO_AGAIN)
  })
})

describe('the tab Notes', () => {
  session('a book opens with its document and its notes; a press shares, a drop asks, and the open book follows', async ($, on) => {
    const m = await managed(on)

    await put(m, 'own', 'orders', 1, LINES, { why: 'The provider refuses a cent.' })
    await started($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    expect(await shown(drawn)).toContain('Latest')
    await drawn.press({ key: 'book:orders' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('SERVICE.md')
    await drawn.press({ key: 'note:SERVICE.md' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('It takes orders.')
    await drawn.press({ key: 'note:orders-1' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('The provider refuses a cent.')
    expect(await shown(drawn)).not.toContain('It takes orders.')
    await drawn.press({ key: 'sharenote:orders-1' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('shared 1 is kept, for everybody.')
    expect(await drawn.find({ key: 'sharenote:orders-1' })).toBeUndefined()

    // Another book is read anew, and the press on its name closes it.
    await drawn.press({ key: 'book:*shared' })
    await m.clock.settle()
    m.pick = () => 'Cancel'
    await drawn.press({ key: 'note:*shared-1' })
    await drawn.press({ key: 'dropnote:*shared-1' })
    await m.clock.settle()
    expect(m.sys.files.has(NOTES.state)).toBe(false)
    m.pick = () => 'Drop'
    await drawn.press({ key: 'dropnote:*shared-1' })
    await m.clock.settle()
    expect([m.toasts.at(-1), m.dialogs.length]).toEqual(['shared 1 holds no more.', 2])
    expect(await shown(drawn)).toContain('no notes')

    // A note somebody writes while the book stands open is in it with the next look of the office.
    await put(m, 'shared', '', 2, 'Cents everywhere.', { for: ['all'] })
    await m.clock.advance(20_000)
    await m.clock.settle()
    expect(await shown(drawn)).toContain('Cents everywhere.')
    await drawn.press({ key: 'title:book:*shared' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('Latest')
  })

  session('two books pressed one after the other: the one that is slow to be read does not take the place of the other', async ($, on) => {
    const m = await managed(on)
    const read = m.sys.read
    let open = (): void => undefined
    const gate = new Promise<void>(resolve => (open = resolve))

    await put(m, 'own', 'orders', 1, LINES)
    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)
    m.sys.read = async path => {
      if (path.endsWith('.crew/SERVICE.md')) await gate

      return read(path)
    }

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    await drawn.press({ key: 'book:orders' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('reading')
    await drawn.press({ key: 'book:*shared' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('Cents everywhere.')
    open()
    await m.clock.settle()
    expect(await shown(drawn)).toContain('Cents everywhere.')
    expect(await shown(drawn)).not.toContain('reading')
  })

  session('Drop pressed twice before its question is on the screen: it is asked once', async ($, on) => {
    const m = await managed(on)
    let answer = (_: string): void => undefined

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    await drawn.press({ key: 'book:*shared' })
    await m.clock.settle()
    await drawn.press({ key: 'note:*shared-1' })
    m.pick = () => new Promise<string>(resolve => (answer = resolve))
    await drawn.press({ key: 'dropnote:*shared-1' })
    await drawn.press({ key: 'dropnote:*shared-1' })
    await m.clock.settle()
    answer('Cancel')
    await m.clock.settle()
    expect(m.dialogs).toHaveLength(1)
    // Closed, it can be asked again.
    m.pick = () => 'Drop'
    await drawn.press({ key: 'dropnote:*shared-1' })
    await m.clock.settle()
    expect([m.dialogs.length, m.toasts.at(-1)]).toEqual([2, 'shared 1 holds no more.'])
  })

  session('a yes whose answer comes when another book stands open: that one is shown, and not `reading` for good', async ($, on) => {
    const m = await managed(on)
    const list = m.sys.list
    let open = (): void => undefined
    const gate = new Promise<void>(resolve => (open = resolve))

    await put(m, 'own', 'orders', 1, LINES)
    await put(m, 'own', 'payments', 1, 'Cents everywhere.', { for: ['orders'] })
    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    await drawn.press({ key: 'book:*shared' })
    await m.clock.settle()
    await drawn.press({ key: 'note:*shared-payments-1' })
    m.sys.list = async path => {
      if (path.startsWith(NOTES.dir)) await gate

      return list(path)
    }
    await drawn.press({ key: 'sharenote:*shared-payments-1' })
    await drawn.press({ key: 'book:orders' })
    await m.clock.settle()
    open()
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('shared 1 says the same, for everybody.')
    expect(await shown(drawn)).toContain(LINES.slice(0, 20))
    expect(await shown(drawn)).not.toContain('reading')
  })

  test('two quick presses on the name of an open book, both taken by one drawing: it stands open again, and is read again', async () => {
    let ui = { tab: 'notes', book: 'orders', note: '', older: 0, leaf: 0 } as PaneUi
    let shows = ui.book
    const acts = notesActs({
      office: () => undefined,
      moved: (change, hand) => {
        ui = change(ui)
        hand?.(ui)
      },
      show: () => undefined,
      read: () => void (shows = ui.book),
      told: () => undefined,
      sure: async () => false,
    })

    acts.pickBook('orders')
    expect([ui.book, shows]).toEqual(['', ''])
    acts.pickBook('orders')
    expect([ui.book, shows]).toEqual(['orders', 'orders'])
  })

  test('a press on a note reads its book again, whatever the view says; a row that names no note asks for nothing', async () => {
    const seen: string[] = []
    const say = (what: string) => async (...args: unknown[]): Promise<string> => {
      seen.push([what, ...args.map(arg => JSON.stringify(arg))].join(' '))

      return `${what}!`
    }
    const acts = notesActs({
      office: () => ({ shareNote: say('share'), refuseNote: say('refuse'), dropNote: async (book, n) => ((await say('drop')(book, n)) === '' ? { said: '' } : { ask: { question: 'q', yes: 'Drop', no: 'Cancel' }, go: say('gone') }) }),
      moved: () => undefined,
      show: key => void seen.push(`show ${key}`),
      read: () => void seen.push('read'),
      told: line => void seen.push(line),
      sure: async () => true,
    })

    for (const does of [() => acts.shareNote('payments', '9'), () => acts.refuseNote('payments', '9'), () => acts.dropNote('billing', 's7'), () => acts.dropNote('billing', 'd5'), () => acts.dropNote('orders', '14'), () => acts.dropNote('billing', 'MODULE.md')]) {
      does()
      for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    }

    expect(seen).toEqual([
      'share "payments" 9', 'share!', 'read',
      'refuse "payments" 9', 'refuse!', 'read',
      'drop {"list":"shared"} 7', 'gone', 'gone!', 'read',
      'drop {"list":"decision"} 5', 'gone', 'gone!', 'read',
      'drop {"seat":"orders"} 14', 'gone', 'gone!', 'read',
    ])
    seen.length = 0
    // A note that opens is shown down to its last button; one that closes asks for nothing.
    acts.pickNote('14', 0, 'dropnote:orders-14')
    acts.pickNote('14', 0)
    expect(seen).toEqual(['show dropnote:orders-14'])
  })

  session('a note among the newest opens where it lies', async ($, on) => {
    const m = await managed(on)

    await put(m, 'own', 'orders', 1, LINES, { why: 'The provider refuses a cent.', for: ['payments'] })
    await started($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    await drawn.press({ key: 'latest:orders-1' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain('The provider refuses a cent.')
    await drawn.press({ key: 'refusenote:orders-1' })
    await m.clock.settle()
    expect(m.toasts.at(-1)).toBe('orders is told with its next mail.')
  })

  session('a member’s own window draws the books too, and changes nothing', async ($, on) => {
    const m = await memberOf(on, 'window')

    await put(m, 'own', 'orders', 1, LINES)
    await started($, m)

    const drawn = await pane($)

    await drawn.press({ key: 'tab:notes' })
    await drawn.press({ key: 'book:orders' })
    await m.clock.settle()
    expect(await shown(drawn)).toContain(LINES.slice(0, 20))
    await drawn.press({ key: 'note:orders-1' })
    expect(await drawn.find({ key: 'dropnote:orders-1' })).toBeUndefined()
  })
})

describe('a conversation that was rewound', () => {
  // The kit has nothing beneath the plugins that swaps a conversation: the call reaches the mod's hook, and rejects then.
  const rewind = ($: Engine, id: string) => $.session.load({ id, messages: [] }).catch(() => undefined)

  session('the manager’s: what stood beside the prompt that is gone comes again with the next one, and once', async ($, on) => {
    const m = await managed(on)

    await put(m, 'shared', '', 1, 'Cents everywhere.', { for: ['all'] })
    await started($, m)
    await typed($, 'one')
    await m.clock.settle()
    await typed($, 'two')
    await rewind($, SID)
    await typed($, 'one, but better')
    await m.clock.settle()
    await typed($, 'three')
    expect(contexts(m)).toEqual([[SHEET], [], [SHEET], []])
  })

  session('a member’s own window: the same, and the office is told', async ($, on) => {
    const m = await memberOf(on, 'window')
    const lists = (): string[][] => contexts(m).map(context => context.filter(entry => entry.startsWith('[crew] Your notes')))

    await put(m, 'own', 'orders', 1, LINES)
    await started($, m)
    await typed($, 'one')
    await typed($, 'two')
    await rewind($, SID_ORDERS)
    expect(JSON.parse(m.sys.files.get(NOTES.given('orders')) ?? '')).toMatchObject({ sessionId: SID_ORDERS, digest: '' })
    await typed($, 'one, but better')
    await typed($, 'three')
    expect(lists().map(list => list.length)).toEqual([1, 0, 1, 0])
  })

  // The boss's instructions (PROTOCOL 15) stand beside a prompt as the lists do, and go with it.
  const RULE = 'Never push on a Friday.'
  const LIST = { v: 1, instructions: [{ id: 1, for: 'all', text: RULE }] }
  const CENTS = 'Cents everywhere.'
  const many = (m: Machine, words: string): number[] => contexts(m).map(context => context.filter(entry => entry.includes(words)).length)
  const seats: [string, string, (on: On) => Promise<Machine>, string, string][] = [
    ['the manager', SID, managed, `${OFFICE}/harness.json`, JSON.stringify(LIST)],
    ['a member in its own window', SID_ORDERS, on => memberOf(on, 'window'), `${OFFICE}/.crew/harness.json`, JSON.stringify({ ...LIST, nextInstruction: 2 })],
  ]
  const say = async ($: Engine, m: Machine, ...texts: string[]): Promise<void> => {
    for (const text of texts) {
      await typed($, text)
      await m.clock.settle()
    }
  }

  session('the manager’s rules, when they stood beside a prompt: they go with it and come again; rules in the system prompt stay where they are', async ($, on) => {
    const m = await managed(on)
    const RULES = 'You manage the'

    // It had talked before it became the manager's: the engine sends it no new section.
    m.session.turns = 3
    await started($, m)
    await say($, m, 'one', 'two')
    await rewind($, SID)
    await say($, m, 'one, but better', 'three')
    // A new conversation has them in its system prompt from its first request.
    m.session.id = 'eeeeeeee-0000-4000-8000-000000000000'
    await $.classic.SessionStart({ source: 'clear', session_id: m.session.id })
    await say($, m, 'four')
    await rewind($, m.session.id)
    await say($, m, 'five')
    expect(many(m, RULES)).toEqual([1, 0, 1, 0, 0, 0])
  })

  for (const [who, id, made, file, list] of seats) {
    const seated = async ($: Engine, on: On): Promise<Machine> => {
      const m = await made(on)

      await m.sys.write(file, list)
      await put(m, 'shared', '', 1, CENTS, { for: ['all'] })
      await started($, m)
      // What Claude Code raises for a compaction, inside of it, and for a summary of a part, made from the menu of `/rewind`, where nothing else tells of it (2.1.358).
      m.compaction.starts = () => $.classic.SessionStart({ source: 'compact', session_id: id })
      await say($, m, 'one', 'two')

      return m
    }

    session(`the boss’s instructions come again too: ${who}`, async ($, on) => {
      const m = await seated($, on)

      await rewind($, id)
      await say($, m, 'one, but better', 'three')
      expect([many(m, RULE), many(m, CENTS)]).toEqual([[1, 0, 1, 0], [1, 0, 1, 0]])
    })

    session(`a part of it was summed up: all of it again with the next prompt, once: ${who}`, async ($, on) => {
      const m = await seated($, on)

      await m.compaction.starts?.()
      await say($, m, 'three', 'four')
      expect([many(m, RULE), many(m, CENTS)]).toEqual([[1, 0, 1, 0], [1, 0, 1, 0]])
    })

    session(`it was compacted: all of it again, once, the lists at once in the middle of work: ${who}`, async ($, on) => {
      const m = await seated($, on)
      const compact = (more: Record<string, unknown>) => $.session.compact({ messages: [{ role: 'user', text: 'one', toolUses: [] }], ...more } as never)

      expect((await compact({ trigger: 'manual' })).messages).toHaveLength(1)
      await say($, m, 'three', 'four')
      expect((await compact({ trigger: 'auto' })).messages?.at(-1)?.text).toContain(CENTS)
      await say($, m, 'five', 'six')
      expect([many(m, RULE), many(m, CENTS)]).toEqual([[1, 0, 1, 0, 1, 0], [1, 0, 1, 0, 0, 0]])
      // An agent's compaction says nothing of this conversation.
      await compact({ trigger: 'auto', agentId: 'a1' })
      await say($, m, 'seven')
      expect([many(m, RULE).at(-1), many(m, CENTS).at(-1)]).toEqual([0, 0])
    })
  }
})
