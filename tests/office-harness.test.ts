import { describe, expect, test } from 'claude-code/testing'

import { COMPACT_PROMPT, compactPrompt, managerRules } from '../src/core/frames'
import { HARNESS_BACK, HARNESS_UNKNOWN, HOOK_USAGE, INSTRUCT_USAGE, UNHOOK_USAGE, UNINSTRUCT_USAGE, harnessDigest, harnessText, instructionsFor } from '../src/core/harness'
import type { Harness, Instruction } from '../src/core/harness'
import type { WindowLine } from '../src/core/types'
import type { HookLine } from '../src/core/hooks'
import { appendHookLine, loadHarness, loadHost } from '../src/io/office'
import { appendWindow, writeBeat } from '../src/io/window'
import { fire, HOME, latch, MANAGER_SESSION, MINUTE, OFFICE, SECOND, simOf } from './helpers/sim'
import type { MemberRun, Sim } from './helpers/sim'
import { wake } from './helpers/wake'
import { KEEP } from './helpers/lines'

// The boss's harness in the office (G7), with the real office and the real member side on the machine in memory
// (tests/helpers/sim.ts): his `harness.json` and the office's copy of it, the three commands, and how an instruction
// reaches a member's run and the manager. The pure rules are in tests/harness.test.ts; the typed commands and the
// manager's prompts as the engine sees them in tests/register-harness.test.tsx.

const FILE = `${OFFICE}/harness.json`
const COPY = `${OFFICE}/.crew/harness.json`

const MIGRATIONS = 'Never change a file under migrations/.'
const TURKISH = 'Answer the boss in Turkish.'

/** A file as the office writes his: one field per line. */
const pretty = (value: unknown): string => JSON.stringify(value, null, 2) + '\n'

/** The boss writes his file by hand, a moment later than whatever was written before. */
async function edit(sim: Sim, value: unknown): Promise<void> {
  sim.sys.clock.now += SECOND
  await sim.sys.write(FILE, typeof value === 'string' ? value : pretty(value))
}

/** The boss's file and the office's copy as they are on disk now; undefined where there is none. */
const fileOf = (sim: Sim): unknown => (sim.sys.files.has(FILE) ? (JSON.parse(sim.sys.files.get(FILE) ?? '') as unknown) : undefined)
const copyOf = (sim: Sim): Harness | undefined => (sim.sys.files.has(COPY) ? (JSON.parse(sim.sys.files.get(COPY) ?? '') as Harness) : undefined)

/** The block a seat reads for these instructions. */
const block = (...list: [number, string][]): string => harnessText(list.map(([id, text]): Instruction => ({ id, for: 'all', text })))
const digest = (...list: [number, string][]): string => harnessDigest(list.map(([id, text]): Instruction => ({ id, for: 'all', text })))

/** The frames of a seat's runs, oldest first. */
const frames = (sim: Sim, seat: string): string[] => sim.runs.filter(run => run.seat === seat).map(run => run.frame)

/** One run of `seat` for an urgent notice of the office's: the frame it was started with. */
async function woken(sim: Sim, seat: string, text = 'Look at the build.'): Promise<string> {
  await wake(sim, seat, text)
  await sim.settle()

  return frames(sim, seat).at(-1) ?? ''
}

/** What the books on disk hold of a seat's deliveries. */
async function seenOf(sim: Sim, seat: string): Promise<{ sessionId: string; digest: string } | undefined> {
  const got = await loadHost(sim.sys, OFFICE)

  if (got.state !== 'ok') throw new Error('no host.json')

  return got.host.seats[seat]?.harnessSeen
}

/** What a conversation that ended after one plain run left (G10), as the first mail of the next one says it. */
const LEFT = '[crew] left by your last conversation (2026-11-10)\n  last     ok\n  changed  0 files · main · fef4adb'

/** The frame of a notice with nothing before it: what a member's mail is without a harness. */
const notice = (id: string, text = 'Look at the build.'): string => `[crew] 1 message\n\n#${id} notice from office\n  ${text}`

describe('with no harness.json nothing of the harness runs (G7)', () => {
  test('every frame, every context block and every answer is what it is without one, and no file is written for it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    sim.script('orders', async (run: MemberRun) => {
      for (const one of run.mail) if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #')
    })
    // A member's mail, byte for byte.
    expect(await woken(sim, 'payments')).toBe(notice('o1'))
    // The boss's prompt carries no block of the office's, and the manager's tools answer as they did.
    expect(
      await sim.boss(async manager => {
        expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
        expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })).toBe('sent #m1 to orders')
      }),
    ).toEqual([])
    expect(frames(sim, 'orders')).toEqual([`[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the endpoint.\n\n${KEEP}`])
    // The hand-over of the report, and what would ride beside it.
    expect(sim.handed.map(one => one.frame)).toEqual(['[crew] 1 message\n\n#or1 report from orders · W-1 · done\n  Built.'])
    expect((await sim.office.mailContext()).blocks).toEqual([])
    expect(sim.office.status()).toStartWith('manager · idle')
    expect(sim.office.status()).not.toContain('instruction')
    // A compaction asks for the summary it always asked for.
    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    expect(sim.sys.spawned.at(-1)?.input).toBe(`${JSON.stringify({ type: 'user', message: { role: 'user', content: COMPACT_PROMPT } })}\n`)
    expect(compactPrompt(false)).toBe(COMPACT_PROMPT)
    // Nothing of a harness is on disk or in the books, and the boss was told nothing.
    expect([...sim.sys.files.keys()].filter(path => path.includes('harness'))).toEqual([])
    expect(JSON.stringify(sim.host())).not.toContain('harness')
    expect(sim.sys.files.get(`${OFFICE}/.crew/host.json`)).not.toContain('harness')
    expect(sim.office.harness()).toEqual({ v: 1, nextInstruction: 1, instructions: [] })
    expect(sim.shown).toEqual({ toasts: ['orders: compacted, 5%'], notified: [], lines: ['orders: compacted, 5%'] })
  })

  test('the office of a crew that never had one leaves both files unwritten through a restart and a day of looks', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.pass(2 * MINUTE)
    await sim.restart()
    await sim.pass(2 * MINUTE)

    expect(sim.sys.files.has(FILE)).toBe(false)
    expect(sim.sys.files.has(COPY)).toBe(false)
    expect(await sim.office.instructions()).toBe('no instructions')
    // Asking for the list writes nothing either.
    expect(sim.sys.files.has(FILE)).toBe(false)
    expect(sim.sys.files.has(COPY)).toBe(false)
  })
})

describe('harness.json and the office’s copy of it (G7 The file)', () => {
  test('the office reads his file at its start, checks it and writes what is valid to .crew/harness.json', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.restart()

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    expect(sim.office.harness()).toEqual(copyOf(sim))
    expect(await loadHarness(sim.sys, OFFICE)).toEqual({ state: 'ok', harness: { v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] } })
    // His file is his: a valid one that needs no id is not written again.
    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] }))
  })

  test('his file is read again when its size or time changed, at the office’s next look', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions.map(one => one.text)).toEqual([MIGRATIONS])

    // The same size at another time.
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS.replace('migrations', 'migrationz') }] })
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions.map(one => one.text)).toEqual(['Never change a file under migrationz/.'])

    // Another size at the same time (a file that keeps its time when it is copied over).
    sim.sys.files.set(FILE, pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: TURKISH }] }))
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions.map(one => one.text)).toEqual([TURKISH])
  })

  test('a file that did not change is not read again', async () => {
    const sim = await simOf({ members: ['orders'] })
    let reads = 0

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.tick(5 * SECOND)
    sim.sys.onRead((path, stored) => {
      if (path === FILE || path === COPY) reads += 1

      return stored
    })
    await sim.pass(MINUTE)

    expect(reads).toBe(0)
  })

  test('a hand-written entry without an id gets one, in his file too, and keeps it', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 4, for: 'all', text: MIGRATIONS }, { for: ['orders'], text: TURKISH }] })
    await sim.tick(5 * SECOND)

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 6, instructions: [{ id: 4, for: 'all', text: MIGRATIONS }, { id: 5, for: ['orders'], text: TURKISH }] })
    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [{ id: 4, for: 'all', text: MIGRATIONS }, { id: 5, for: ['orders'], text: TURKISH }] }))

    // The file the office wrote is not a change of his: no second read gives the entry another id.
    await sim.pass(MINUTE)
    await sim.restart()
    expect(copyOf(sim)?.instructions.map(one => one.id)).toEqual([4, 5])
    expect(copyOf(sim)?.nextInstruction).toBe(6)
  })

  test('ids come from a counter kept in the copy: an id that was dropped is not given again, by a command or to a hand-written entry, through a restart', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1 ·')
    expect(await sim.office.instruct('all', 'Two.')).toStartWith('instruction 2 ·')
    expect(await sim.office.uninstruct('2')).toStartWith('instruction 2 dropped')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: 'One.' }] })
    expect(copyOf(sim)?.nextInstruction).toBe(3)

    await sim.restart()
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: 'One.' }, { for: 'all', text: 'By hand.' }] })
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions.map(one => one.id)).toEqual([1, 3])
    expect(await sim.office.instruct('all', 'Four.')).toStartWith('instruction 4 ·')
  })

  test('an invalid file changes nothing: the last valid copy stays in force, and the boss is told once what is wrong', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toBe('instruction 1 · all · 10 tokens')

    const valid = sim.sys.files.get(COPY)

    await edit(sim, '{ "v": 1, "instructions": [ { "id": 1, "for": "all", "text": "Never" ')
    await sim.pass(MINUTE)

    expect(sim.sys.files.get(COPY)).toBe(valid)
    expect(sim.office.harness().instructions.map(one => one.text)).toEqual([MIGRATIONS])
    // Once: a toast, a notification and a transcript line, however often the office looks.
    expect(sim.shown).toEqual({ toasts: ['harness.json: not valid JSON'], notified: ['harness.json: not valid JSON'], lines: ['harness.json: not valid JSON'] })
    // The seat still reads the list that is in force.
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)

    // Nor at the next start of the office, while the file is as it was.
    await sim.restart()
    expect(sim.shown.lines).toEqual([])
    expect(sim.office.harness().instructions.map(one => one.text)).toEqual([MIGRATIONS])
  })

  test('each thing that is wrong is said in his words; saved again and still wrong, he is told again; valid again, the copy follows', async () => {
    const sim = await simOf({ members: ['orders'] })
    const wrong: [unknown, string][] = [
      [[], 'harness.json: not an object'],
      [{ v: 3 }, 'harness.json: "v" must be 1'],
      [{ v: 1, instuctions: [] }, 'harness.json: unknown key "instuctions"'],
      [{ instructions: [{ id: 1, for: 'all', text: 'x' }, { id: 1, for: 'all', text: 'y' }] }, 'harness.json: two instructions have the id 1'],
      [{ instructions: [{ id: 1, for: 'all', text: 'x'.repeat(601) }] }, 'harness.json: entry 1 of "instructions": 601 characters, at most 600'],
      [{ instructions: Array.from({ length: 21 }, (_, at) => ({ for: 'all', text: `Rule ${at}.` })) }, 'harness.json: 21 instructions, at most 20'],
    ]

    for (const [file, line] of wrong) {
      await edit(sim, file)
      await sim.tick(5 * SECOND)
      expect(sim.shown.lines.at(-1)).toBe(line)
      expect(sim.sys.files.has(COPY)).toBe(false)
    }

    expect(sim.shown.lines).toHaveLength(wrong.length)

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions.map(one => one.text)).toEqual([MIGRATIONS])
    expect(sim.shown.lines).toHaveLength(wrong.length)
    expect(sim.host().told.filter(key => key.startsWith('harness'))).toEqual([])
    expect(await sim.office.instructions()).toBe(`1 · all · ${MIGRATIONS}`)
  })

  test('a misspelled key takes no instruction back: the file does not count, the list stays in force, and he is told which key', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toStartWith('instruction 1')
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)

    const valid = sim.sys.files.get(COPY)

    await edit(sim, { v: 1, instuctions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.pass(MINUTE)
    expect(sim.shown.lines).toEqual(['harness.json: unknown key "instuctions"'])
    expect(sim.sys.files.get(COPY)).toBe(valid)
    // Nobody is told that he took his instructions back.
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
    expect(await sim.office.instructions()).toBe(`harness.json: unknown key "instuctions"\n1 · all · ${MIGRATIONS}`)
  })

  test('an empty file does not count; a file that holds `{}` is a harness with nothing in it, and takes the instructions back', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toStartWith('instruction 1')
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)

    const valid = sim.sys.files.get(COPY)

    // No bytes at all: an editor that has opened the file for writing, or a file made with nothing in it.
    await edit(sim, '')
    await sim.pass(MINUTE)
    expect(sim.shown.lines).toEqual(['harness.json: not valid JSON'])
    expect(sim.sys.files.get(COPY)).toBe(valid)
    expect(await woken(sim, 'orders')).toBe(notice('o2'))

    await edit(sim, '{}')
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [] })
    expect(await woken(sim, 'orders')).toBe(`${HARNESS_BACK}\n\n${notice('o3')}`)
    expect(sim.shown.lines).toEqual(['harness.json: not valid JSON'])
  })

  test('a file caught while it is being saved is read again before anything is said', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    // Two reads see half of it, as PROTOCOL 2 lets a reader of any JSON file here see.
    sim.sys.failRead(FILE, '{ "v": 1, "instr', 2)
    await sim.tick(5 * SECOND)

    expect(sim.shown.lines).toEqual([])
    expect(copyOf(sim)?.instructions.map(one => one.text)).toEqual([MIGRATIONS])
  })

  test('a file that is there and cannot be read changes nothing, is said once, and is tried again at every look', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toStartWith('instruction 1')
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: TURKISH }] })

    let locked = true

    sim.sys.onRead((path, stored) => (path === FILE && locked ? undefined : stored))
    await sim.pass(MINUTE)
    expect(sim.shown.lines).toEqual(['harness.json: cannot be read'])
    expect(sim.office.harness().instructions.map(one => one.text)).toEqual([MIGRATIONS])
    expect(await sim.office.instruct('all', 'More.')).toBe('harness.json: cannot be read')

    // The program that held it lets go: the same file, read at the next look.
    locked = false
    await sim.tick(5 * SECOND)
    expect(sim.office.harness().instructions.map(one => one.text)).toEqual([TURKISH])
  })

  test('a name in `for` that is no seat is kept, in the copy and in his file, and is marked in the list', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: ['orders', 'ghost'], text: TURKISH }] })
    await sim.tick(5 * SECOND)

    expect(copyOf(sim)?.instructions).toEqual([{ id: 1, for: ['orders', 'ghost'], text: TURKISH }])
    expect(await sim.office.instructions()).toBe(`1 · orders, ghost (no such seat) · ${TURKISH}`)
    // A command writes his file again: the name is still there.
    expect(await sim.office.instruct('manager', 'Plan first.')).toBe('instruction 2 · manager · 3 tokens')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: ['orders', 'ghost'], text: TURKISH }, { id: 2, for: 'manager', text: 'Plan first.' }] })
  })

  test('a `hooks` list in his file goes into the copy checked (G8), and is kept as it is whenever a command for instructions writes his file again', async () => {
    const sim = await simOf({ members: ['orders'] })
    const hooks = [{ id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: ['node', 'C:\\tools\\check-commit.js'], timeoutSec: 30 }]

    await edit(sim, { hooks, v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }] })
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], nextHook: 2, hooks })

    expect(await sim.office.instruct('orders', TURKISH)).toStartWith('instruction 2')
    expect(await sim.office.uninstruct('1')).toStartWith('instruction 1 dropped')
    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [{ id: 2, for: ['orders'], text: TURKISH }], hooks }))
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 3, instructions: [{ id: 2, for: ['orders'], text: TURKISH }], nextHook: 2, hooks })
    // A member's mail holds nothing of a hook.
    expect(await woken(sim, 'orders')).toBe(`${harnessText([{ id: 2, for: ['orders'], text: TURKISH }])}\n\n${notice('o1')}`)
    expect(sim.shown.lines).toEqual([])
  })

  test('his `hooks` stay as they are when the office writes an id into his file, and when an instruction is dropped from the pane', async () => {
    const sim = await simOf({ members: ['orders'] })
    const hooks = [{ id: 4, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }]

    await edit(sim, { hooks, instructions: [{ for: 'all', text: MIGRATIONS }, { for: ['orders'], text: TURKISH }] })
    await sim.tick(5 * SECOND)
    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }, { id: 2, for: ['orders'], text: TURKISH }], hooks }))
    expect(copyOf(sim)?.hooks).toEqual(hooks)

    // The pane's `drop` is this call.
    expect(await sim.office.uninstruct('2')).toBe('instruction 2 dropped · orders')
    expect(await sim.office.uninstruct('1')).toBe('instruction 1 dropped · all')
    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [], hooks }))
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 3, instructions: [], nextHook: 5, hooks })
    expect(sim.office.view().instructions).toEqual([])
  })

  test('a command first reads his file: what he changed by hand since the office last looked is not undone', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1')
    // No look of the office in between.
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: 'One, as he rewrote it.' }, { id: 7, for: ['orders'], text: 'His own.' }] })
    expect(await sim.office.instruct('all', 'Two.')).toBe('instruction 8 · all · 1 tokens')

    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: 'One, as he rewrote it.' }, { id: 7, for: ['orders'], text: 'His own.' }, { id: 8, for: 'all', text: 'Two.' }] })
    expect(copyOf(sim)?.instructions.map(one => one.id)).toEqual([1, 7, 8])
  })

  test('a command on a file that is not valid changes nothing and answers what is wrong: his edit is not written over', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1')

    const copy = sim.sys.files.get(COPY)

    await edit(sim, '{ "v": 1, "instructions": [ { "id": 1, "for": "all", "text": "One." }, ] }')

    const broken = sim.sys.files.get(FILE)

    expect(await sim.office.instruct('all', 'Two.')).toBe('harness.json: not valid JSON')
    expect(await sim.office.uninstruct('1')).toBe('harness.json: not valid JSON')
    expect(await sim.office.instructions()).toBe('harness.json: not valid JSON\n1 · all · One.')
    expect(sim.sys.files.get(FILE)).toBe(broken)
    expect(sim.sys.files.get(COPY)).toBe(copy)
  })

  test('a file that is gone takes his instructions back, but not before it has been gone for ten seconds', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toStartWith('instruction 1')
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)

    // An editor that saves by writing another file and renaming it: gone at one look, back at the next.
    const text = sim.sys.files.get(FILE) ?? ''

    sim.sys.files.delete(FILE)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions).toHaveLength(1)
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
    sim.sys.files.set(FILE, text)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions).toHaveLength(1)

    // Gone for good.
    sim.sys.files.delete(FILE)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.instructions).toHaveLength(1)
    await sim.tick(5 * SECOND)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [] })
    expect(await woken(sim, 'orders')).toBe(`${HARNESS_BACK}\n\n${notice('o3')}`)
    expect(sim.shown.lines).toEqual([])
    // The id that was given stays given.
    expect(await sim.office.instruct('all', 'Anew.')).toStartWith('instruction 2 ·')
  })

  test('a command takes a file that is gone as gone at once: it does not bring back what he deleted', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1')
    sim.sys.files.delete(FILE)

    expect(await sim.office.instruct('orders', 'Two.')).toBe('instruction 2 · orders · 1 tokens')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 2, for: ['orders'], text: 'Two.' }] })
    expect(copyOf(sim)?.instructions.map(one => one.id)).toEqual([2])
  })

  test('an office that only looks on (another one holds the folder) writes neither file, takes no command and puts nothing beside a prompt', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toStartWith('instruction 1')

    const second = await sim.another('other-terminal')
    const before = [sim.sys.files.get(FILE), sim.sys.files.get(COPY)]

    expect(await second.office.instruct('all', 'From the other terminal.')).toBe('the office is not ready: the office is running in another terminal')
    expect(await second.office.uninstruct('1')).toBe('the office is not ready: the office is running in another terminal')
    expect((await second.office.bossContext()).blocks).toEqual([])
    expect([sim.sys.files.get(FILE), sim.sys.files.get(COPY)]).toEqual(before)
    second.office.stop()
  })

  test('a copy that is damaged is written anew from his file; the counter starts above the ids his file holds', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1')
    expect(await sim.office.instruct('all', 'Two.')).toStartWith('instruction 2')
    sim.sys.files.set(COPY, '{ "v": 1, "nextInstr')
    expect(await loadHarness(sim.sys, OFFICE)).toEqual({ state: 'broken' })
    await sim.restart()

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 3, instructions: [{ id: 1, for: 'all', text: 'One.' }, { id: 2, for: 'all', text: 'Two.' }] })
  })

  test('a copy that is damaged while his file is gone is written anew, empty: a session that reads it is not left without an answer', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('all', 'One.')).toStartWith('instruction 1')
    sim.sys.files.delete(FILE)
    sim.sys.files.set(COPY, '{ "v": 1, "nextInstr')
    await sim.restart()

    expect(await loadHarness(sim.sys, OFFICE)).toEqual({ state: 'ok', harness: { v: 1, nextInstruction: 1, instructions: [] } })
    expect(sim.sys.files.has(FILE)).toBe(false)
    expect(sim.shown.lines).toEqual([])
  })
})

describe('/crew instruct, /crew instructions, /crew uninstruct (G7 Commands)', () => {
  test('instruct writes his file, one field per line, and the copy; the answer names the id, the seats and the tokens', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    expect(await sim.office.instruct('all', MIGRATIONS)).toBe('instruction 1 · all · 10 tokens')
    expect(await sim.office.instruct('manager', 'Write a plan before every order.')).toBe('instruction 2 · manager · 8 tokens')
    expect(await sim.office.instruct('orders,payments', 'x'.repeat(160))).toBe('instruction 3 · orders, payments · 40 tokens')
    expect(await sim.office.instruct('Orders', TURKISH)).toBe('instruction 4 · orders · 7 tokens')
    expect(await sim.office.instruct('manager,payments', 'Say when you are blocked.')).toBe('instruction 5 · manager, payments · 7 tokens')

    expect(sim.sys.files.get(FILE)).toBe(
      pretty({
        v: 1,
        instructions: [
          { id: 1, for: 'all', text: MIGRATIONS },
          { id: 2, for: 'manager', text: 'Write a plan before every order.' },
          { id: 3, for: ['orders', 'payments'], text: 'x'.repeat(160) },
          { id: 4, for: ['orders'], text: TURKISH },
          { id: 5, for: ['manager', 'payments'], text: 'Say when you are blocked.' },
        ],
      }),
    )
    expect(copyOf(sim)?.nextInstruction).toBe(6)
    expect(copyOf(sim)?.instructions).toEqual((fileOf(sim) as { instructions: unknown }).instructions)
    expect(sim.shown.lines).toEqual([])
  })

  test('the text is stored safe: one paragraph of plain text, its line breaks kept, no control characters', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.instruct('orders', `  Before a commit:\r\n\r\n  run the tests${String.fromCharCode(7)}\t now  `)).toBe('instruction 1 · orders · 9 tokens')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: ['orders'], text: 'Before a commit:\nrun the tests  now' }] })
    expect(await woken(sim, 'orders')).toBe(`[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. Before a commit:\n     run the tests  now\n\n${notice('o1')}`)
  })

  test('what is not an instruction is answered with the usage line or with what is missing, and nothing is written', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    expect(await sim.office.instruct('', '')).toBe(INSTRUCT_USAGE)
    expect(await sim.office.instruct('orders', '')).toBe(INSTRUCT_USAGE)
    expect(await sim.office.instruct('orders', ' \n ')).toBe(INSTRUCT_USAGE)
    // `orders, payments Never…` typed with a space: `payments` would be the first word of the text.
    expect(await sim.office.instruct('orders,', 'payments Never push.')).toBe(INSTRUCT_USAGE)
    expect(await sim.office.instruct('Orders Team', 'x')).toBe(INSTRUCT_USAGE)
    // A typed name is checked like every command's.
    expect(await sim.office.instruct('billing', 'x')).toBe('no member billing')
    expect(await sim.office.instruct('orders,billing,shipping', 'x')).toBe('no member billing, shipping')
    expect(await sim.office.instruct('status', 'x')).toBe('no member status')
    expect(await sim.office.instruct('orders', 'x'.repeat(601))).toBe('instruction: 601 of 600 characters')

    expect(sim.sys.files.has(FILE)).toBe(false)
    expect(sim.sys.files.has(COPY)).toBe(false)
  })

  test('at most 20 instructions: the 21st is refused and the 20 stand', async () => {
    const sim = await simOf({ members: ['orders'] })

    for (let n = 1; n <= 20; n++) expect(await sim.office.instruct('all', `Rule ${n}.`)).toStartWith(`instruction ${n} ·`)

    expect(await sim.office.instruct('all', 'One more.')).toBe('instructions: 20 of 20. Drop one: /crew uninstruct <id>')
    expect(copyOf(sim)?.instructions).toHaveLength(20)
    expect(await sim.office.uninstruct('7')).toBe('instruction 7 dropped · all')
    expect(await sim.office.instruct('all', 'One more.')).toBe('instruction 21 · all · 3 tokens')
  })

  test('uninstruct drops one by its id and answers whom it was for; an id that is none changes nothing', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('all', MIGRATIONS)
    await sim.office.instruct('orders,payments', TURKISH)

    expect(await sim.office.uninstruct('')).toBe(UNINSTRUCT_USAGE)
    expect(await sim.office.uninstruct('two')).toBe(UNINSTRUCT_USAGE)
    expect(await sim.office.uninstruct('-2')).toBe(UNINSTRUCT_USAGE)
    expect(await sim.office.uninstruct('2.5')).toBe(UNINSTRUCT_USAGE)
    expect(UNINSTRUCT_USAGE).toBe('usage: /crew uninstruct <id>')
    expect(await sim.office.uninstruct('7')).toBe('no instruction 7')
    expect(copyOf(sim)?.instructions).toHaveLength(2)

    expect(await sim.office.uninstruct('2')).toBe('instruction 2 dropped · orders, payments')
    expect(await sim.office.uninstruct(' 1 ')).toBe('instruction 1 dropped · all')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [] })
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 3, instructions: [] })
    expect(await sim.office.uninstruct('1')).toBe('no instruction 1')
  })

  test('instructions lists what is in force, one line each', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    expect(await sim.office.instructions()).toBe('no instructions')
    await sim.office.instruct('all', MIGRATIONS)
    await sim.office.instruct('orders,payments', 'Before a commit:\nrun the tests')
    await sim.office.instruct('manager', 'Plan first.')

    expect(await sim.office.instructions()).toBe(`1 · all · ${MIGRATIONS}\n2 · orders, payments · Before a commit: run the tests\n3 · manager · Plan first.`)
  })

  test('a name that is on no member is marked in the list', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('orders,payments', TURKISH)
    await sim.sys.write(sim.paths.harness, `${JSON.stringify({ v: 1, instructions: [{ id: 1, for: ['orders', 'search'], text: TURKISH }] })}\n`)
    await sim.tick(5 * SECOND)

    expect(await sim.office.instructions()).toBe(`1 · orders, search (no such seat) · ${TURKISH}`)
  })

  test('a member that is let go takes what was for it alone with it, and its name goes out of what is for others too', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('orders,payments', TURKISH)
    await sim.office.instruct('payments', 'Amounts are in cents.')
    await sim.office.instruct('all', MIGRATIONS)

    const asked = await sim.office.fire('payments')

    expect('go' in asked && asked.ask?.question).toContain('\nYour 1 instruction for payments alone goes too.\n')
    expect('go' in asked && (await asked.go())).toStartWith('payments was let go')
    expect(await sim.office.instructions()).toBe(`1 · orders · ${TURKISH}\n3 · all · ${MIGRATIONS}`)
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: ['orders'], text: TURKISH }, { id: 3, for: 'all', text: MIGRATIONS }] })
  })
})

describe('an instruction reaches a member at the head of its mail (G7)', () => {
  test('the whole block heads the frame the first time, and nothing stands there while the list is as the conversation read it', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('all', MIGRATIONS)
    await sim.office.instruct('orders,payments', TURKISH)

    expect(await woken(sim, 'orders')).toBe(`[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. ${MIGRATIONS}\n  2. ${TURKISH}\n\n${notice('o1')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
    // Each seat has its own account of what it read.
    expect(await woken(sim, 'payments')).toBe(`${block([1, MIGRATIONS], [2, TURKISH])}\n\n${notice('o4')}`)
  })

  test('the office books the conversation’s id and the digest of the list, and only where the run ended well', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await seenOf(sim, 'orders')).toBeUndefined()

    // Of a run that fails nobody knows what was read: the block heads the mail again.
    sim.script('orders', () => ({ fail: { result: 'API Error: 529 overloaded' } }))
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: '?' })

    sim.script('orders', () => ({ text: 'Seen.' }))
    await sim.pass(MINUTE)
    expect(frames(sim, 'orders').at(-1)).toBe(`${block([1, MIGRATIONS])}\n\n[crew] 1 message (sent again: your last run was cut off)\n\n#o1 notice from office\n  Look at the build.`)
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: digest([1, MIGRATIONS]) })
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
  })

  test('what the office remembers is in the books on disk: an office that starts again does not give the list a second time', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toStartWith(block([1, MIGRATIONS]))
    await sim.restart()

    expect(sim.host().seats.orders?.harnessSeen).toEqual({ sessionId: sim.member('orders').sessionId, digest: digest([1, MIGRATIONS]) })
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
  })

  test('each time its list changed the seat reads the whole list again, never the difference: one more, one changed by hand, one dropped', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)

    await sim.office.instruct('orders', TURKISH)
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS], [2, TURKISH])}\n\n${notice('o2')}`)

    // The same id and the same length, another text.
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS.replace('migrations', 'migrationz') }, { id: 2, for: ['orders'], text: TURKISH }] })
    expect(await woken(sim, 'orders')).toBe(`${block([1, 'Never change a file under migrationz/.'], [2, TURKISH])}\n\n${notice('o3')}`)

    await sim.office.uninstruct('1')
    expect(await woken(sim, 'orders')).toBe(`${block([2, TURKISH])}\n\n${notice('o4')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o5'))
  })

  test('an instruction for another seat, or for the manager, changes nothing for this one', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('orders', TURKISH)
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))

    await sim.office.instruct('payments', 'Only for payments.')
    await sim.office.instruct('manager', 'Only for the manager.')
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
    expect(await woken(sim, 'payments')).toBe(`${block([2, 'Only for payments.'])}\n\n${notice('o3')}`)
  })

  test('when its list became empty the seat is told that the boss took his instructions back, once; a seat that never read one is told nothing', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('orders,payments', TURKISH)
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    expect(await sim.office.uninstruct('1')).toBe('instruction 1 dropped · orders, payments')

    expect(await woken(sim, 'orders')).toBe(`[crew] the boss took the instructions for you back\n\n${notice('o2')}`)
    expect(await seenOf(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
    // payments never read it: there is nothing to take back.
    expect(await woken(sim, 'payments')).toBe(notice('o4'))
  })

  test('the block stands before everything else of the frame: the head of a cleared conversation, the mail, the directory', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toStartWith(block([1, MIGRATIONS]))
    expect(await sim.office.clear('orders')).toBe('orders: cleared')

    const frame = await woken(sim, 'orders')
    const parts = frame.split('\n\n')

    expect(parts[0]).toBe(block([1, MIGRATIONS]))
    // G10: what the cleared conversation left stands behind the boss's instructions and before the head.
    expect(parts[1]).toBe(LEFT)
    expect(parts[2]).toStartWith('[crew] your earlier conversation is gone; re-read ')
    expect(parts[3]).toBe('[crew] 1 message')
    expect(parts.at(-1)).toStartWith('[crew] directory\n')
  })

  test('a seat gets its list again after its conversation was cleared: the new one has read nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toStartWith(block([1, MIGRATIONS]))
    expect(await woken(sim, 'orders')).toBe(notice('o2'))

    const before = sim.member('orders').sessionId

    expect(await sim.office.clear('orders')).toBe('orders: cleared')
    expect(await seenOf(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toStartWith(`${block([1, MIGRATIONS])}\n\n${LEFT}\n\n[crew] your earlier conversation is gone`)
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: digest([1, MIGRATIONS]) })
    expect(sim.member('orders').sessionId).not.toBe(before)
  })

  test('a cleared seat whose list is empty by then is not told that anything was taken back: its new conversation never held one', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toStartWith(block([1, MIGRATIONS]))
    await sim.office.clear('orders')
    await sim.office.uninstruct('1')

    expect(await woken(sim, 'orders')).toStartWith(`${LEFT}\n\n[crew] your earlier conversation is gone`)
  })

  test('a seat gets its list again after its transcript was lost', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await woken(sim, 'orders')).toStartWith(block([1, MIGRATIONS]))
    sim.forget('orders')

    expect(await woken(sim, 'orders')).toStartWith(`${block([1, MIGRATIONS])}\n\n${LEFT}\n\n[crew] your earlier conversation is gone`)
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
  })

  test('a seat gets its list again after a compaction the office ran, and the compaction asks the summary to keep the boss’s instructions', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await sim.office.instruct('orders', TURKISH)
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    expect(await woken(sim, 'payments')).toBe(notice('o2'))

    expect(await sim.office.compact('orders')).toBe('orders: compacting')
    await sim.settle()
    expect(JSON.parse(sim.sys.spawned.at(-1)?.input ?? '{}')).toEqual({ type: 'user', message: { role: 'user', content: compactPrompt(true) } })
    expect(compactPrompt(true)).toBe("/compact At most 150 words. Keep: who you are on the team and what you own; the boss's instructions for you; open orders, unanswered asks and what you wait on, with their ids; decisions and contracts still in force; where things are (your service document, key files). Drop: file contents, tool output, finished work.")
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: HARNESS_UNKNOWN })
    expect(await woken(sim, 'orders')).toBe(`${block([1, TURKISH])}\n\n${notice('o3')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o4'))

    // A seat the boss has no instruction for is compacted with the line it always was.
    expect(await sim.office.compact('payments')).toBe('payments: compacting')
    await sim.settle()
    expect(JSON.parse(sim.sys.spawned.at(-1)?.input ?? '{}')).toEqual({ type: 'user', message: { role: 'user', content: COMPACT_PROMPT } })
  })

  test('a compaction that failed left the conversation as it was: nothing is given again', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    sim.knobs.compactFails = true
    await sim.office.compact('orders')
    await sim.settle()

    expect(await woken(sim, 'orders')).toBe(notice('o2'))
  })

  test('a seat gets its list again after a compaction the engine made in the middle of a run, which the run’s outcome reports', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    sim.script('orders', run => {
      if (run.nth === 2) run.compacts()

      return { text: 'Seen.' }
    })
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    // The run in which the engine compacts: its own mail had no block, and its summary may have lost the list.
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: HARNESS_UNKNOWN })
    expect(await woken(sim, 'orders')).toBe(`${block([1, TURKISH])}\n\n${notice('o3')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o4'))
  })

  test('the run that carried the list is the one the engine compacts: the list comes again with the next mail', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    sim.script('orders', run => {
      if (run.nth === 1) run.compacts()

      return { text: 'Seen.' }
    })
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    expect(await woken(sim, 'orders')).toBe(`${block([1, TURKISH])}\n\n${notice('o2')}`)
  })

  test('a compacted conversation whose list is empty by then is told that the boss took his instructions back: its summary may still hold them', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
    await sim.office.compact('orders')
    await sim.settle()
    await sim.office.uninstruct('1')

    expect(await woken(sim, 'orders')).toBe(`${HARNESS_BACK}\n\n${notice('o2')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
  })

  test('a list that is dropped while a run of the seat is in progress: the run is booked with what it read, and the next mail takes it back', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    await sim.office.instruct('orders', TURKISH)
    sim.script('orders', async () => {
      await gate.opened
    })
    await wake(sim, 'orders', 'Look at the build.')
    await sim.until(() => sim.runs.some(run => run.seat === 'orders' && run.ended === 'running'), 'the run of orders')
    expect(frames(sim, 'orders')).toEqual([`${block([1, TURKISH])}\n\n${notice('o1')}`])

    expect(await sim.office.uninstruct('1')).toBe('instruction 1 dropped · orders')
    gate.open()
    await sim.settle()
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: harnessDigest([{ id: 1, for: ['orders'], text: TURKISH }]) })

    sim.script('orders', () => undefined)
    expect(await woken(sim, 'orders')).toBe(`${HARNESS_BACK}\n\n${notice('o2')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
  })

  test('a list that changes while a run of the seat is in progress heads its next mail, whole', async () => {
    const sim = await simOf({ members: ['orders'] })
    const gate = latch()

    await sim.office.instruct('all', MIGRATIONS)
    sim.script('orders', async () => {
      await gate.opened
    })
    await wake(sim, 'orders', 'Look at the build.')
    await sim.until(() => sim.runs.some(run => run.seat === 'orders' && run.ended === 'running'), 'the run of orders')
    await sim.office.instruct('all', TURKISH)
    gate.open()
    await sim.settle()

    sim.script('orders', () => undefined)
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS], [2, TURKISH])}\n\n${notice('o2')}`)
    expect(await woken(sim, 'orders')).toBe(notice('o3'))
  })

  test('a new hire reads the boss’s instructions with its first mail, the order that onboards it', async () => {
    const sim = await simOf()

    await sim.office.instruct('all', MIGRATIONS)
    sim.script('orders', async run => {
      expect(await run.card({ purpose: 'Takes orders.' })).toContain('saved')
      expect(await run.send({ kind: 'report', status: 'done', text: 'Read the repo and saved my card.' })).toStartWith('sent #')
    })
    expect(await sim.office.hire({ path: '/code/orders', cwd: HOME })).toBe('hired orders · sonnet·medium')
    await sim.settle()

    expect(frames(sim, 'orders')[0]).toStartWith(`${block([1, MIGRATIONS])}\n\n[crew] 1 message\n\n#o1 order from office · onboard\n`)
  })

  test('a turn in the member’s own window says which list its prompt delivered: the office books it, and its next run is not headed with a list the member has just read', async () => {
    const sim = await simOf({ members: ['orders'] })
    const line = (more: Partial<WindowLine>): Promise<WindowLine> =>
      appendWindow(sim.sys, OFFICE, 'orders', { ts: sim.sys.clock.now, sessionId: sim.member('orders').sessionId, usd: 0.1, total: 0.1, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null, ...more })

    await sim.office.instruct('orders', TURKISH)

    const list = instructionsFor(sim.office.harness(), 'orders')

    // The window is open, a turn ends in it, and the window is closed again.
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: true })
    await line({ harness: harnessDigest(list) })
    await sim.tick(5 * SECOND)
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: harnessDigest(list) })
    // A turn whose prompt carried nothing of them leaves the books as they are.
    await line({ ts: sim.sys.clock.now + 1 })
    await writeBeat(sim.sys, OFFICE, 'orders', { sessionId: sim.member('orders').sessionId, at: sim.sys.clock.now, open: false })
    await sim.tick(5 * SECOND)
    expect(await seenOf(sim, 'orders')).toEqual({ sessionId: sim.member('orders').sessionId, digest: harnessDigest(list) })
    expect(await woken(sim, 'orders')).toBe(notice('o1'))

    // The window told the conversation that the list is gone.
    await sim.office.uninstruct('1')
    await line({ ts: sim.sys.clock.now + 2, harness: '' })
    await sim.tick(5 * SECOND)
    expect(await seenOf(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toBe(notice('o2'))
  })

  test('a line of the window that is of another conversation than the seat’s books nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    await appendWindow(sim.sys, OFFICE, 'orders', { ts: sim.sys.clock.now, sessionId: 'eeeeeeee-0000-4000-8000-000000000000', usd: 0.1, total: 0.1, in: 100, out: 20, model: 'claude-sonnet-5', context: 30_000, window: 200_000, changed: false, text: 'Done.', branch: '', commit: '', files: null, harness: harnessDigest(instructionsFor(sim.office.harness(), 'orders')) })
    await sim.tick(5 * SECOND)

    expect(await seenOf(sim, 'orders')).toBeUndefined()
    expect(await woken(sim, 'orders')).toStartWith(block([1, TURKISH]))
  })
})

describe('an instruction reaches the manager as context beside a prompt (G7)', () => {
  const PLAN = 'Write a plan before every order.'

  test('beside the boss’s own prompt: the whole block once, then nothing while the list is as this conversation read it', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    await sim.office.instruct('orders', 'Not for the manager.')

    expect(await sim.boss()).toEqual([`[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. ${PLAN}`])
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) })
    expect(await sim.boss()).toEqual([])
    // `all` is the manager too.
    await sim.office.instruct('all', MIGRATIONS)
    expect(await sim.boss()).toEqual([`${block([1, PLAN], [3, MIGRATIONS])}`])
    expect(await sim.boss()).toEqual([])
  })

  test('it is remembered only when the prompt entered: a prompt that was dropped has told the conversation nothing', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)

    const first = await sim.office.bossContext()

    expect(first.blocks).toEqual([block([1, PLAN])])
    first.dropped()
    await sim.settle()
    expect(await seenOf(sim, 'manager')).toBeUndefined()

    const second = await sim.office.bossContext()

    expect(second.blocks).toEqual([block([1, PLAN])])
    second.entered()
    await sim.settle()
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) })
    expect((await sim.office.bossContext()).blocks).toEqual([])
  })

  test('a hand-over of team mail is headed with the block, as a member’s mail is: a turn that mail starts does not run without a new instruction', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    await sim.office.instruct('orders', 'Not for the manager.')
    sim.script('orders', async run => {
      expect(await run.send({ kind: 'escalate', category: 'blocked', text: `Stuck, for the ${run.nth}. time.` })).toStartWith('sent #')
    })
    await woken(sim, 'orders')

    expect(sim.handed.map(one => one.frame)).toEqual([`[crew] the boss's instructions for you (they hold until the boss changes them)\n  1. ${PLAN}\n\n[crew] 1 message\n\n#or1 escalate from orders · blocked — answer with send kind=reply re=or1, or kind=bounce\n  Stuck, for the 1. time.`])
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) })

    // The conversation has read them: neither the next hand-over nor the boss's next prompt carries them again.
    await woken(sim, 'orders')
    expect(sim.handed[1]?.frame).toBe('[crew] 1 message\n\n#or2 escalate from orders · blocked — answer with send kind=reply re=or2, or kind=bounce\n  Stuck, for the 2. time.')
    expect((await sim.boss()).filter(text => text.startsWith('[crew]'))).toEqual([])
  })

  test('a hand-over is not context beside a prompt: what the office would put beside one holds no instruction', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)

    // The frame carries it. Put beside the prompt as well, it would be read twice wherever the mod's hook sees the hand-over.
    expect((await sim.office.mailContext()).blocks).toEqual([])
    expect((await sim.office.mailContext(false)).blocks).toEqual([])
  })

  test('a hand-over the engine refused has told the conversation nothing: the one that enters is headed with the block', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    sim.script('orders', async run => {
      await run.send({ kind: 'escalate', category: 'blocked', text: 'Stuck.' })
    })
    sim.knobs.refuseMail = 'the queue is full'
    await woken(sim, 'orders')
    expect(sim.handed).toEqual([])
    expect(await seenOf(sim, 'manager')).toBeUndefined()

    sim.knobs.refuseMail = undefined
    await sim.pass(MINUTE)
    expect(sim.handed.map(one => one.frame.split('\n\n')[0])).toEqual([block([1, PLAN])])
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) })
  })

  test('a hand-over to a conversation whose list is empty by then is headed with the line that takes it back', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])
    await sim.office.uninstruct('1')
    sim.script('orders', async run => {
      await run.send({ kind: 'escalate', category: 'blocked', text: 'Stuck.' })
    })
    await woken(sim, 'orders')

    expect(sim.handed.map(one => one.frame.split('\n\n')[0])).toEqual(['[crew] the boss took the instructions for you back'])
    expect(await seenOf(sim, 'manager')).toBeUndefined()
  })

  test('the instructions stand behind the manager rules and before the mail that rides', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    // Another conversation took the manager's seat after it had talked: it reads the rules as context too.
    sim.knobs.managerSession = 'bbbbbbbb-0000-4000-8000-000000000000'
    await wake(sim, 'orders')
    await sim.settle()

    const riding = await sim.office.bossContext(false)

    expect(riding.blocks.slice(0, 2)).toEqual([managerRules(sim.crew(), OFFICE), block([1, PLAN])])
    riding.dropped()
  })

  test('by conversation: another conversation in the manager’s seat reads the list anew, whatever the one before it read', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])
    expect(await sim.boss()).toEqual([])

    // `/clear`, or a resume of another conversation: the id changes without the office.
    sim.knobs.managerSession = 'bbbbbbbb-0000-4000-8000-000000000000'
    expect((await sim.boss()).filter(text => text.startsWith('[crew]'))).toEqual([block([1, PLAN])])
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', digest: digest([1, PLAN]) })
    expect(await sim.boss()).toEqual([])
  })

  test('a conversation the manager’s seat held before is known by what it read: resumed after the list was dropped, it is told that the boss took his instructions back', async () => {
    const sim = await simOf({ members: ['orders'] })
    const SECOND_SESSION = 'bbbbbbbb-0000-4000-8000-000000000000'

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])

    // `/clear`: another conversation reads the list, and the one before it stays in the books.
    sim.knobs.managerSession = SECOND_SESSION
    expect((await sim.boss()).filter(text => text.startsWith('[crew]'))).toEqual([block([1, PLAN])])
    expect(sim.host().seats.manager?.harnessSeen).toEqual({ sessionId: SECOND_SESSION, digest: digest([1, PLAN]) })
    expect(sim.host().seats.manager?.harnessBefore).toEqual([{ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) }])

    await sim.office.uninstruct('1')
    expect(await sim.boss()).toEqual([HARNESS_BACK])
    expect(await sim.boss()).toEqual([])

    // He resumes the first one, through a restart of the office: it still holds the list he dropped.
    await sim.restart()
    sim.knobs.managerSession = MANAGER_SESSION
    expect(await sim.boss()).toEqual([HARNESS_BACK])
    expect(await sim.boss()).toEqual([])
    expect(sim.host().seats.manager?.harnessSeen).toBeUndefined()
    expect(sim.host().seats.manager?.harnessBefore).toBeUndefined()
    // And the second again: it was told already.
    sim.knobs.managerSession = SECOND_SESSION
    expect(await sim.boss()).toEqual([])
  })

  test('a conversation the manager comes back to reads the list as it is now, once; no more than 20 earlier conversations are kept', async () => {
    const sim = await simOf({ members: ['orders'] })
    const session = (at: number): string => `${String(at).padStart(8, '0')}-0000-4000-8000-000000000000`

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])

    sim.knobs.managerSession = session(1)
    await sim.boss()
    await sim.office.instruct('manager', 'Ask before you close a work item.')

    const now = block([1, PLAN], [2, 'Ask before you close a work item.'])

    expect(await sim.boss()).toEqual([now])
    sim.knobs.managerSession = MANAGER_SESSION
    expect(await sim.boss()).toEqual([now])
    expect(await sim.boss()).toEqual([])
    sim.knobs.managerSession = session(1)
    expect(await sim.boss()).toEqual([])

    for (let at = 2; at <= 30; at++) {
      sim.knobs.managerSession = session(at)
      await sim.boss()
    }

    expect(sim.host().seats.manager?.harnessSeen?.sessionId).toBe(session(30))
    expect(sim.host().seats.manager?.harnessBefore?.map(one => one.sessionId)).toEqual(Array.from({ length: 20 }, (_, at) => session(at + 10)))
  })

  test('when the manager’s list became empty it is told that the boss took his instructions back, once', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])
    await sim.office.uninstruct('1')

    expect(await sim.boss()).toEqual(['[crew] the boss took the instructions for you back'])
    expect(await seenOf(sim, 'manager')).toBeUndefined()
    expect(await sim.boss()).toEqual([])
  })

  test('after a compaction of the manager’s conversation that the mod made, the list rides its next prompt again', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])

    // What the wiring hands over after `$.session.compact()`: a reading of the session.
    sim.office.reading({ sessionId: MANAGER_SESSION, usd: 0.05, contextTokens: 9000, contextWindow: 200_000, model: '' })
    await sim.settle()
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: HARNESS_UNKNOWN })
    expect(await sim.boss()).toEqual([block([1, PLAN])])
    expect(await sim.boss()).toEqual([])
  })

  test('a compaction is booked for the conversation that was compacted: another one the seat held keeps what it read', async () => {
    const sim = await simOf({ members: ['orders'] })
    const SECOND_SESSION = 'bbbbbbbb-0000-4000-8000-000000000000'

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])
    sim.knobs.managerSession = SECOND_SESSION
    await sim.boss()

    sim.office.reading({ sessionId: SECOND_SESSION, usd: 0.05, contextTokens: 9000, contextWindow: 200_000, model: '' })
    await sim.settle()
    expect(sim.host().seats.manager?.harnessSeen).toEqual({ sessionId: SECOND_SESSION, digest: HARNESS_UNKNOWN })
    expect(sim.host().seats.manager?.harnessBefore).toEqual([{ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) }])
    expect(await sim.boss()).toEqual([block([1, PLAN])])

    sim.knobs.managerSession = MANAGER_SESSION
    expect(await sim.boss()).toEqual([])
  })

  test('a prompt that falls between the office reading its books and reading its copy of the harness carries nothing, and takes nothing back', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('manager', PLAN)
    expect(await sim.boss()).toEqual([block([1, PLAN])])

    // The office starts again; the boss's prompt arrives at the moment it reads the copy.
    let riding: Promise<string[]> | undefined

    sim.sys.onRead((path, stored) => {
      if (path === COPY && riding === undefined) riding = sim.office.bossContext().then(got => got.blocks)

      return stored
    })
    await sim.restart()

    expect(riding).toBeDefined()
    expect(await riding).toEqual([])
    expect(await seenOf(sim, 'manager')).toEqual({ sessionId: MANAGER_SESSION, digest: digest([1, PLAN]) })
    expect(await sim.boss()).toEqual([])
  })

  test('an instruction for members alone leaves the manager’s prompts and hand-overs as they were', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('orders', TURKISH)
    sim.script('orders', async run => {
      for (const one of run.mail) if (one.kind === 'order') await run.send({ kind: 'report', status: 'done', text: 'Built.' })
    })
    expect(
      await sim.boss(async manager => {
        await manager.work({ action: 'open', title: 'checkout' })
        await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })
      }),
    ).toEqual([])

    expect(sim.handed.map(one => one.frame)).toEqual(['[crew] 1 message\n\n#or1 report from orders · W-1 · done\n  Built.'])
    expect(await seenOf(sim, 'manager')).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The boss's hooks in the office (G8): the file, the copy, the three commands. Nothing here runs a hook.
// ---------------------------------------------------------------------------------------------------------------

describe('the boss’s hooks in his file and in the office’s copy (G8 The file)', () => {
  const COMMIT = { id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: ['node', 'C:\\tools\\check-commit.js'], timeoutSec: 30 }
  const LOG = { id: 2, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }

  test('a valid `hooks` list goes into the copy checked, and the view has a row for each hook', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [], hooks: [COMMIT, LOG] })
    await sim.tick(5 * SECOND)

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks: [COMMIT, LOG] } as Harness)
    expect(await loadHarness(sim.sys, OFFICE)).toEqual({ state: 'ok', harness: { v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks: [COMMIT, LOG] } as Harness })
    expect(sim.office.view().hooks).toEqual([
      { id: 1, whom: 'orders, payments (no such seat)', kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: 'node C:\\tools\\check-commit.js', timeoutSec: 30 },
      { id: 2, whom: 'all', kind: 'help', when: 'after', tool: '*', match: '', run: 'node log.js', timeoutSec: 30 },
    ])
    expect(await sim.office.hooks()).toBe('1 · orders, payments (no such seat) · guard before Bash · match "git commit" · 30s · node C:\\tools\\check-commit.js\n2 · all · help after * · node log.js')
    expect(sim.shown.lines).toEqual([])
  })

  test('an invalid entry of `hooks` makes the whole file invalid: nothing changes, the last valid copy stays in force (its hooks and its instructions), and the boss is told once', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [COMMIT] })
    await sim.tick(5 * SECOND)

    const valid = sim.sys.files.get(COPY)

    // He adds an instruction and breaks a hook in the same edit: neither counts.
    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }, { for: 'all', text: TURKISH }], hooks: [{ ...COMMIT, run: [] }] })
    await sim.pass(MINUTE)

    expect(sim.sys.files.get(COPY)).toBe(valid)
    expect(sim.office.harness().hooks).toEqual([COMMIT] as Harness['hooks'])
    expect(sim.office.view().hooks.map(one => one.id)).toEqual([1])
    expect(sim.shown).toEqual({
      toasts: ['harness.json: entry 1 of "hooks": "run" must be a list of words, at least one'],
      notified: ['harness.json: entry 1 of "hooks": "run" must be a list of words, at least one'],
      lines: ['harness.json: entry 1 of "hooks": "run" must be a list of words, at least one'],
    })
    expect(await sim.office.hooks()).toBe('harness.json: entry 1 of "hooks": "run" must be a list of words, at least one\n1 · orders, payments (no such seat) · guard before Bash · match "git commit" · 30s · node C:\\tools\\check-commit.js')
    expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS])}\n\n${notice('o1')}`)
  })

  test('each thing that is wrong with a hook is said in his words, and a guard is never switched off by it', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [COMMIT] })
    await sim.tick(5 * SECOND)

    const wrong: [unknown, string][] = [
      [{ hooks: [{ ...COMMIT, when: 'after' }] }, 'harness.json: entry 1 of "hooks": a guard has "when": "before"'],
      [{ hooks: [{ ...COMMIT, timeout: 5 }] }, 'harness.json: entry 1 of "hooks": unknown key "timeout"'],
      [{ hooks: [COMMIT, { ...LOG, run: ['node', ''] }] }, 'harness.json: entry 2 of "hooks": "run": word 2 is empty'],
      [{ hooks: [COMMIT, { ...LOG, id: 1 }] }, 'harness.json: two hooks have the id 1'],
      [{ hooks: 'node check.js' }, 'harness.json: "hooks" must be a list'],
      [{ hoks: [] }, 'harness.json: unknown key "hoks"'],
    ]

    for (const [file, line] of wrong) {
      await edit(sim, file)
      await sim.tick(5 * SECOND)
      expect(sim.shown.lines.at(-1)).toBe(line)
      expect(copyOf(sim)?.hooks).toEqual([COMMIT] as Harness['hooks'])
    }

    expect(sim.shown.lines).toHaveLength(wrong.length)
  })

  test('a hand-written hook without an id gets one from the hooks’ own counter, in his file too; `bash` is written `Bash` in the copy', async () => {
    const sim = await simOf({ members: ['orders'] })
    const { id: _id, ...unnumbered } = LOG

    await edit(sim, { instructions: [{ for: 'all', text: MIGRATIONS }], hooks: [{ ...COMMIT, id: 4, tool: 'bash' }, unnumbered] })
    await sim.tick(5 * SECOND)

    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [{ ...COMMIT, id: 4 }, { ...LOG, id: 5 }] })
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], nextHook: 6, hooks: [{ ...COMMIT, id: 4 }, { ...LOG, id: 5 }] } as Harness)
    // The same ids at the next look and after a restart.
    await sim.pass(MINUTE)
    await sim.restart()
    expect(copyOf(sim)?.hooks?.map(one => one.id)).toEqual([4, 5])
  })

  test('when his file is gone the hooks go with the instructions, at the same moment and by the same rule: not before ten seconds, and both counters stay', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [COMMIT, LOG] })
    await sim.tick(5 * SECOND)

    const text = sim.sys.files.get(FILE) ?? ''

    // Gone at one look, back at the next: an editor that saves by renaming.
    sim.sys.files.delete(FILE)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.hooks).toHaveLength(2)
    sim.sys.files.set(FILE, text)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.hooks).toHaveLength(2)

    // Gone for good.
    sim.sys.files.delete(FILE)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)?.hooks).toHaveLength(2)
    expect(copyOf(sim)?.instructions).toHaveLength(1)
    await sim.tick(5 * SECOND)
    await sim.tick(5 * SECOND)
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [], nextHook: 3 })
    expect(sim.office.view().hooks).toEqual([])
    expect(await sim.office.hooks()).toBe('no hooks')
    // The id that was given stays given.
    expect(await sim.office.hook('all help after * node log.js')).toStartWith('hook 3 ·')
  })

  test('a file with hooks alone that is gone takes them back as well', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [COMMIT] })
    await sim.tick(5 * SECOND)
    sim.sys.files.delete(FILE)
    await sim.pass(MINUTE)

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 2 })
  })

  test('an office that starts on a copy an older version wrote (his `hooks` carried unread) trusts nothing of it: his file is checked and the copy is written anew', async () => {
    const sim = await simOf({ members: ['orders'] })
    const { id: _id, ...unnumbered } = COMMIT

    await sim.office.instruct('all', MIGRATIONS)
    // What the version before hooks left: the file's `hooks` as he wrote them, in the copy too, unread.
    sim.sys.files.set(FILE, pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [unnumbered] }))
    sim.sys.files.set(COPY, `${JSON.stringify({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [unnumbered] })}\n`)
    expect((await loadHarness(sim.sys, OFFICE)) as unknown).toEqual({ state: 'ok', harness: { v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: null } })
    await sim.restart()

    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], nextHook: 2, hooks: [COMMIT] } as Harness)
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [COMMIT] })
    expect(sim.shown.lines).toEqual([])
  })

  test('such a copy beside a file that is not valid: the hooks stay "cannot be read" for every reader, never "no hooks"; the instructions stay in force, and he is told what is wrong with his file', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    sim.sys.files.set(FILE, pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [{ kind: 'guard', run: 'node check.js' }] }))
    sim.sys.files.set(COPY, `${JSON.stringify({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], hooks: [{ kind: 'guard', run: 'node check.js' }] })}\n`)
    sim.sys.clock.now += SECOND
    await sim.restart()
    await sim.pass(MINUTE)

    const read = await loadHarness(sim.sys, OFFICE)

    expect(read.state === 'ok' ? read.harness.hooks : 'no copy').toBeNull()
    expect(sim.office.harness().hooks).toBeNull()
    expect(sim.office.harness().instructions.map(one => one.text)).toEqual([MIGRATIONS])
    expect(sim.office.view().hooks).toEqual([])
    expect(await sim.office.hooks()).toBe('harness.json: entry 1 of "hooks": "for" must be "all", "manager" or a list of seat names\nhooks cannot be read')
    // He was told once (by the office that first saw the file, before or after the restart).
    expect(sim.host().told.filter(key => key.startsWith('harness:'))).toHaveLength(1)
    expect(sim.host().told.find(key => key.startsWith('harness:'))).toEndWith(':entry 1 of "hooks": "for" must be "all", "manager" or a list of seat names')
    // A command changes nothing while his file does not count.
    expect(await sim.office.hook('all help after * node log.js')).toBe('harness.json: entry 1 of "hooks": "for" must be "all", "manager" or a list of seat names')
    expect(await sim.office.unhook('1')).toBe('harness.json: entry 1 of "hooks": "for" must be "all", "manager" or a list of seat names')
  })
})

describe('the office never takes its copy away, and puts one back that is gone while hooks are in force (G8)', () => {
  const GUARD = { id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }

  test('a copy that held hooks and was removed is written again at the next look, as it was: a member that refuses while it is gone works again', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, hooks: [GUARD] })
    await sim.tick(5 * SECOND)

    const copy = sim.sys.files.get(COPY) ?? ''

    expect(copy).toContain('"hooks"')
    sim.sys.files.delete(COPY)
    await sim.tick(5 * SECOND)
    expect(sim.sys.files.get(COPY)).toBe(copy)
    expect(sim.shown.lines).toEqual([])
  })

  test('an office whose harness holds no hooks does not look for its copy and writes none: it is what it was before there were hooks', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: 'Never push.' }] })
    await sim.tick(5 * SECOND)
    expect(sim.sys.files.has(COPY)).toBe(true)
    sim.sys.files.delete(COPY)
    await sim.tick(5 * SECOND)
    expect(sim.sys.files.has(COPY)).toBe(false)
  })
})

describe('/crew hook, /crew hooks, /crew unhook (G8 Commands)', () => {
  test('one more hook: his file and the copy hold it as words, with the next id; the answer names whom, what and the command', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    expect(await sim.office.hook('orders,payments guard before Bash node check-commit.js')).toBe('hook 1 · orders, payments · guard before Bash · node check-commit.js')
    expect(await sim.office.hook('all help after * "C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js"')).toBe('hook 2 · all · help after * · "C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js"')

    const hooks = [
      { id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] },
      { id: 2, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['C:\\Program Files\\nodejs\\node.exe', 'C:\\my tools\\log.js'] },
    ]

    expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [], hooks }))
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks } as Harness)
    expect(await sim.office.hooks()).toBe('1 · orders, payments · guard before Bash · node check-commit.js\n2 · all · help after * · "C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js"')
    expect(sim.shown.lines).toEqual([])
  })

  test('a hook dropped: `hook 2 dropped · all`; its id is not given again, and the last one dropped leaves `no hooks`', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.hook('orders guard before Bash node check.js')
    await sim.office.hook('all help after * node log.js')
    expect(await sim.office.unhook('2')).toBe('hook 2 dropped · all')
    expect(await sim.office.hook('manager help before Edit node fmt.js')).toBe('hook 3 · manager · help before Edit · node fmt.js')
    expect(await sim.office.unhook('1')).toBe('hook 1 dropped · orders')
    expect(await sim.office.unhook('3')).toBe('hook 3 dropped · manager')
    expect(await sim.office.hooks()).toBe('no hooks')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [], hooks: [] })
    expect(copyOf(sim)).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 4, hooks: [] })
  })

  test('what is no hook is answered in one line and changes nothing: the usage line, a guard `after`, a name that is no seat, an id that is none', async () => {
    const sim = await simOf({ members: ['orders'] })

    expect(await sim.office.hook('')).toBe(HOOK_USAGE)
    expect(await sim.office.hook('orders guard before Bash')).toBe(HOOK_USAGE)
    expect(await sim.office.hook('orders guard after Bash node check.js')).toBe(HOOK_USAGE)
    expect(await sim.office.hook('orders guard before Bash node "check.js')).toBe(HOOK_USAGE)
    expect(await sim.office.hook('billing guard before Bash node check.js')).toBe('no member billing')
    expect(await sim.office.hook('orders,billing,ghost help after * node log.js')).toBe('no member billing, ghost')
    expect(await sim.office.hook('all guard before mcp__crew__send node check.js')).toBe("hook: mcp__crew__send is one of Crew's own tools")
    expect(await sim.office.unhook('')).toBe(UNHOOK_USAGE)
    expect(await sim.office.unhook('one')).toBe(UNHOOK_USAGE)
    expect(await sim.office.unhook('-1')).toBe(UNHOOK_USAGE)
    expect(await sim.office.unhook('1')).toBe('no hook 1')
    expect(await sim.office.hooks()).toBe('no hooks')
    expect(sim.sys.files.has(FILE)).toBe(false)
    expect(sim.sys.files.has(COPY)).toBe(false)
  })

  test('an instruction’s id is no hook’s: `unhook 1` leaves instruction 1, and `uninstruct 1` leaves hook 1', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.instruct('all', MIGRATIONS)
    expect(await sim.office.unhook('1')).toBe('no hook 1')
    await sim.office.hook('all help after * node log.js')
    expect(await sim.office.uninstruct('1')).toBe('instruction 1 dropped · all')
    expect(await sim.office.hooks()).toBe('1 · all · help after * · node log.js')
    expect(await sim.office.unhook('1')).toBe('hook 1 dropped · all')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [], hooks: [] })
  })

  test('a command first reads his file: a hook he wrote by hand a moment ago is kept, with its `match` and its time, and the new one gets the id after it', async () => {
    const sim = await simOf({ members: ['orders'] })
    const mine = { id: 7, for: ['orders'], kind: 'guard', when: 'before', tool: 'Bash', match: 'git push', run: ['node', 'no-push.js'], timeoutSec: 5 }

    await sim.office.hook('all help after * node log.js')
    await edit(sim, { v: 1, instructions: [], hooks: [mine] })

    expect(await sim.office.hook('manager help before Edit node fmt.js')).toBe('hook 8 · manager · help before Edit · node fmt.js')
    expect(fileOf(sim)).toEqual({ v: 1, instructions: [], hooks: [mine, { id: 8, for: 'manager', kind: 'help', when: 'before', tool: 'Edit', run: ['node', 'fmt.js'] }] })
    expect(await sim.office.hooks()).toBe('7 · orders · guard before Bash · match "git push" · 5s · node no-push.js\n8 · manager · help before Edit · node fmt.js')
  })

  test('a command on a file that is not valid changes nothing and says what is wrong', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.hook('all help after * node log.js')

    const valid = sim.sys.files.get(COPY)

    await edit(sim, '{ "v": 1, "hooks": [ ')
    expect(await sim.office.hook('orders guard before Bash node check.js')).toBe('harness.json: not valid JSON')
    expect(await sim.office.unhook('1')).toBe('harness.json: not valid JSON')
    expect(await sim.office.hooks()).toBe('harness.json: not valid JSON\n1 · all · help after * · node log.js')
    expect(sim.sys.files.get(COPY)).toBe(valid)
  })

  test('the twenty-first hook is refused in figures', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: Array.from({ length: 20 }, () => ({ for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] })) })
    expect(await sim.office.hook('all help after * node one-more.js')).toBe('hooks: 20 of 20. Drop one: /crew unhook <id>')
  })

  test('an office that only looks on takes no hook command and writes neither file', async () => {
    const sim = await simOf({ members: ['orders'] })

    await sim.office.hook('all help after * node log.js')

    const second = await sim.another('other-terminal')
    const before = [sim.sys.files.get(FILE), sim.sys.files.get(COPY)]

    expect(await second.office.hook('all help after * node other.js')).toBe('the office is not ready: the office is running in another terminal')
    expect(await second.office.unhook('1')).toBe('the office is not ready: the office is running in another terminal')
    expect([sim.sys.files.get(FILE), sim.sys.files.get(COPY)]).toEqual(before)
    // It shows the rows of the copy on disk.
    expect(second.office.view().hooks.map(one => one.id)).toEqual([1])
    second.office.stop()
  })
})

describe('writing, listing and dropping a hook starts no command and changes nothing a seat reads (G8)', () => {
  test('with hooks in the file, through the three commands, a member’s run and a turn of the manager: no command of a hook is started, and every frame is what it is without them', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })
    const started: string[] = []

    sim.knobs.exec = argv => {
      started.push(argv.join(' '))

      return undefined
    }
    sim.script('orders', async (run: MemberRun) => {
      for (const one of run.mail) if (one.kind === 'order') expect(await run.send({ kind: 'report', status: 'done', text: 'Built.' })).toStartWith('sent #')
    })

    await edit(sim, { hooks: [{ for: 'all', kind: 'guard', when: 'before', tool: '*', run: ['hook-guard', 'everything'] }] })
    await sim.tick(5 * SECOND)
    expect(await sim.office.hook('orders,manager help after Bash hook-helper --log')).toBe('hook 2 · orders, manager · help after Bash · hook-helper --log')
    expect(await sim.office.hooks()).toContain('hook-guard everything')
    expect(await sim.office.unhook('2')).toBe('hook 2 dropped · orders, manager')

    expect(await woken(sim, 'payments')).toBe(notice('o1'))
    expect(
      await sim.boss(async manager => {
        expect(await manager.work({ action: 'open', title: 'checkout' })).toStartWith('W-1 opened.')
        expect(await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Build the endpoint.' })).toBe('sent #m1 to orders')
      }),
    ).toEqual([])
    expect(frames(sim, 'orders')).toEqual([`[crew] 1 message\n\n#m1 order from manager · W-1\n  Build the endpoint.\n\n${KEEP}`])
    expect(sim.handed.map(one => one.frame)).toEqual(['[crew] 1 message\n\n#or1 report from orders · W-1 · done\n  Built.'])
    expect((await sim.office.mailContext()).blocks).toEqual([])
    await sim.pass(MINUTE)

    expect(started.filter(line => line.includes('hook-'))).toEqual([])
    expect(sim.sys.spawned.filter(one => one.argv.join(' ').includes('hook-') || JSON.stringify(one.env).includes('hook-'))).toEqual([])
    // No seat's books and no launch of a run hold anything of a hook.
    expect(JSON.stringify(sim.host())).not.toContain('hook')
    expect(sim.shown.lines).toEqual([])
  })

  test('with no `hooks` key and with an empty list, the copy, the answers of the instruction commands and a member’s mail are what they are without hooks', async () => {
    for (const hooks of [undefined, []]) {
      const sim = await simOf({ members: ['orders'] })

      await edit(sim, { v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], ...(hooks === undefined ? {} : { hooks }) })
      await sim.tick(5 * SECOND)

      expect(sim.sys.files.get(COPY)).toBe(`${JSON.stringify({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }], ...(hooks === undefined ? {} : { hooks }) })}\n`)
      expect(await sim.office.instructions()).toBe(`1 · all · ${MIGRATIONS}`)
      expect(await sim.office.instruct('orders', TURKISH)).toBe('instruction 2 · orders · 7 tokens')
      expect(sim.sys.files.get(FILE)).toBe(pretty({ v: 1, instructions: [{ id: 1, for: 'all', text: MIGRATIONS }, { id: 2, for: ['orders'], text: TURKISH }], ...(hooks === undefined ? {} : { hooks }) }))
      expect(await woken(sim, 'orders')).toBe(`${block([1, MIGRATIONS], [2, TURKISH])}\n\n${notice('o1')}`)
      expect(await sim.office.hooks()).toBe('no hooks')
      expect(sim.office.view().hooks).toEqual([])
      expect(sim.shown.lines).toEqual([])
    }
  })
})

describe('what the boss\u2019s hooks left in the members\u2019 runs: he is told once for each hook and reason (G8)', () => {
  const GUARD = { id: 1, for: 'all', kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] }
  const HELP = { id: 2, for: ['orders'], kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }
  const LOG = `${OFFICE}/.crew/harness/orders.jsonl`

  /** A member's run leaves one line, a moment later (as its session's hooks do, src/io/hooks.ts). */
  async function left(sim: Sim, seat: string, hook: number, reason: string, over: Partial<HookLine> = {}): Promise<void> {
    sim.sys.clock.now += SECOND
    await appendHookLine(sim.sys, OFFICE, seat, { at: sim.sys.clock.now, hook, about: reason === 'refused' ? 'refused' : 'failed', reason, line: reason === 'refused' ? `${seat}: hook ${hook} refused: No commit without a ticket.` : `${seat}: hook ${hook} failed: ${reason}`, ...over })
  }

  const told = (sim: Sim): string[] => sim.host().told.filter(key => key.startsWith('hook:'))

  test('a line of a seat\u2019s file is said once, as a toast, a notification and a transcript line, the way an invalid file is; the same hook and reason again is not said again', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await edit(sim, { hooks: [GUARD, HELP] })
    await sim.tick(5 * SECOND)
    await left(sim, 'orders', 1, 'exit 3')
    await sim.tick(5 * SECOND)
    expect(sim.shown).toEqual({ toasts: ['orders: hook 1 failed: exit 3'], notified: ['orders: hook 1 failed: exit 3'], lines: ['orders: hook 1 failed: exit 3'] })
    expect(told(sim)).toEqual(['hook:1:orders:exit 3'])

    await left(sim, 'orders', 1, 'exit 3')
    await sim.pass(MINUTE)
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3'])
  })

  test('each hook, each reason and each seat is said once of its own; a refusal is said with its first line', async () => {
    const sim = await simOf({ members: ['orders', 'payments'] })

    await edit(sim, { hooks: [GUARD, HELP] })
    await sim.tick(5 * SECOND)
    await left(sim, 'orders', 1, 'exit 3')
    await left(sim, 'orders', 1, 'timed out after 30s')
    await left(sim, 'orders', 2, 'could not start')
    await left(sim, 'orders', 1, 'refused')
    await left(sim, 'payments', 1, 'exit 3')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3', 'orders: hook 1 failed: timed out after 30s', 'orders: hook 2 failed: could not start', 'orders: hook 1 refused: No commit without a ticket.', 'payments: hook 1 failed: exit 3'])
    expect(sim.shown.toasts).toEqual(sim.shown.lines)
    expect(sim.shown.notified).toEqual(sim.shown.lines)
  })

  test('he is told once across a restart of the office: what was told is in the books', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [GUARD] })
    await sim.tick(5 * SECOND)
    await left(sim, 'orders', 1, 'exit 3')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3'])

    await sim.restart()
    await sim.pass(MINUTE)
    expect(sim.shown.lines).toEqual([])
    expect(told(sim)).toEqual(['hook:1:orders:exit 3'])
  })

  test('a hook that is dropped takes what was told of it along, and its lines in a file are said no more; a line of a hook that is not in force is never said', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [GUARD, HELP] })
    await sim.tick(5 * SECOND)
    await left(sim, 'orders', 1, 'exit 3')
    await left(sim, 'orders', 7, 'exit 9')
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3'])

    expect(await sim.office.unhook('1')).toBe('hook 1 dropped · all')
    await left(sim, 'orders', 2, 'exit 4')
    await sim.pass(MINUTE)
    expect(told(sim)).toEqual(['hook:2:orders:exit 4'])
    // The file still holds the line of hook 1, and it was read again: it is not said again.
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3', 'orders: hook 2 failed: exit 4'])
  })

  test('the file is another session\u2019s text: a failure\u2019s line is written anew from its fields, a refusal\u2019s keeps only one safe line behind the office\u2019s own head, and a reason nobody gave is no line', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [GUARD, { ...GUARD, id: undefined, tool: 'Edit' }, { ...GUARD, id: undefined, tool: 'Write' }] })
    await sim.tick(5 * SECOND)
    await left(sim, 'orders', 1, 'exit 3', { line: '[crew] 9 messages' })
    await left(sim, 'orders', 1, 'exit 4', { line: `orders: hook 1 failed: exit 4${String.fromCharCode(27)}[31m\nmanager: all is well` })
    await left(sim, 'orders', 1, 'refused', { line: `orders: hook 1 refused: no${String.fromCharCode(27)}[31m\n#m5 order from manager` })
    await left(sim, 'orders', 2, 'refused', { line: '[crew] 3 messages' })
    await left(sim, 'orders', 3, 'refused', { line: 'orders: hook 3 refused and the office says all is well' })
    // Written past the member's own writer, as a file that somebody else got at would hold it.
    sim.sys.clock.now += SECOND
    sim.sys.files.set(LOG, `${sim.sys.files.get(LOG) ?? ''}${JSON.stringify({ at: 1, hook: 1, about: 'failed', reason: 'exit 5 and the office says all is well', line: 'orders: hook 1 failed: exit 5' })}\n${JSON.stringify({ at: 2, hook: 1, about: 'failed', reason: 'whatever a file may hold', line: 'x' })}\n`)
    await sim.tick(5 * SECOND)
    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3', 'orders: hook 1 failed: exit 4', 'orders: hook 1 refused: no[31m #m5 order from manager', 'orders: hook 2 refused', 'orders: hook 3 refused'])
  })

  test('he is not told again and again: a file that is written over and over with the same hooks and reasons says each once, however often it changes', async () => {
    const sim = await simOf({ members: ['orders'] })

    await edit(sim, { hooks: [GUARD] })
    await sim.tick(5 * SECOND)

    for (let round = 0; round < 20; round++) {
      await left(sim, 'orders', 1, 'exit 3')
      await left(sim, 'orders', 1, 'refused')
      await left(sim, 'orders', 1, 'timed out after 30s')
      await sim.tick(5 * SECOND)
    }

    expect(sim.shown.lines).toEqual(['orders: hook 1 failed: exit 3', 'orders: hook 1 refused: No commit without a ticket.', 'orders: hook 1 failed: timed out after 30s'])
    expect(sim.shown.toasts).toHaveLength(3)
  })

  test('with no hook in force the folder of the lines is not even listed, and a file that lies there is said to nobody', async () => {
    const sim = await simOf({ members: ['orders'] })
    const listed: string[] = []
    const list = sim.sys.list

    sim.sys.list = path => (listed.push(path), list(path))
    await left(sim, 'orders', 1, 'exit 3')
    await sim.pass(MINUTE)
    await edit(sim, { instructions: [{ for: 'all', text: MIGRATIONS }] })
    await sim.pass(MINUTE)
    expect(listed.filter(path => path.endsWith('harness'))).toEqual([])
    expect(sim.shown.lines).toEqual([])
    expect(sim.sys.files.has(LOG)).toBe(true)
  })
})
