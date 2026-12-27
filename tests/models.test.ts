import { describe, expect, test } from 'claude-code/testing'

import { effective, launchKey } from '../src/core/config'
import { modelName, modelNames, modelShown, modelsFrom } from '../src/core/models'
import type { SeatStats, Sys } from '../src/core/types'
import { askModels } from '../src/io/models'
import { ACCOUNT, MODELS, answerOf, asksModels } from './helpers/models'
import { simOf } from './helpers/sim'
import type { Sim } from './helpers/sim'
import { newWorld, setMember } from './helpers/world'
import type { World } from './helpers/world'

const NAMES = [
  { word: 'default', name: 'opus 5.6', listed: true },
  { word: 'opus', name: 'opus 5.6', listed: true },
  { word: 'fable', name: 'fable 5.2', listed: true },
  { word: 'sonnet', name: 'sonnet 5.6', listed: true },
  { word: 'haiku', name: 'haiku 5.5', listed: true },
]

describe('a model’s id as a person reads it', () => {
  for (const [id, name] of [
    ['claude-opus-5-6', 'opus 5.6'],
    ['claude-haiku-5-5-20261001', 'haiku 5.5'],
    ['claude-sonnet-4-20250514', 'sonnet 4'],
    ['claude-sonnet-5', 'sonnet 5'],
    ['claude-opus-5-6[1m]', 'opus 5.6 1M'],
    ['  Claude-Opus-5-6  ', 'opus 5.6'],
    // As other providers write it.
    ['us.anthropic.claude-sonnet-5-6-v1:0', 'sonnet 5.6'],
    ['anthropic/claude-opus-4-8@20260101', 'opus 4.8'],
    // As models were named before.
    ['claude-3-5-haiku-20241022', 'haiku 3.5'],
    ['claude-3-opus-20240229', 'opus 3'],
    // No id of a model: nothing is made up.
    ['opus', ''],
    ['', ''],
    ['claude-opus', ''],
    ['notclaude-opus-5-6', ''],
    ['gpt-5', ''],
  ] as const) {
    test(`${JSON.stringify(id)} → ${JSON.stringify(name)}`, () => {
      expect(modelName(id)).toBe(name)
    })
  }
})

describe('what is read of Claude Code’s answer', () => {
  test('each word with the model it stands for, in its order; nothing else of the answer, the account least of all', () => {
    const names = modelsFrom(answerOf(MODELS))

    expect(names).toEqual(NAMES)
    expect(JSON.stringify(names)).not.toContain(ACCOUNT.email)
    expect(JSON.stringify(names)).not.toContain(ACCOUNT.organization)
  })

  test('other lines may stand around it, and a line that is no JSON is passed over', () => {
    expect(modelsFrom(`warning: something\n{"type":"system","subtype":"init","model":"claude-haiku-5-5"}\n${answerOf(MODELS)}{"type":"x"}\n`)).toEqual(NAMES)
  })

  test('an answer without ids: the name at the start of the description', () => {
    expect(modelsFrom(answerOf(MODELS.map(({ resolvedModel: _id, ...rest }) => rest)))).toEqual(NAMES)
  })

  test('a row that names no model, a word with a space, a row that is no object: left out, the others stay', () => {
    expect(modelsFrom(answerOf([null, 7, {}, { value: 'a b', resolvedModel: 'claude-opus-5-6' }, { value: 'x'.repeat(65), resolvedModel: 'claude-opus-5-6' }, { value: 'best', resolvedModel: 'something-else' }, MODELS[1]]))).toEqual([{ word: 'opus', name: 'opus 5.6', listed: true }])
  })

  test('no list, an empty one, one that is no list, no answer at all: nothing is known', () => {
    for (const text of ['', 'claude: unknown option', answerOf([]), answerOf('opus'), answerOf(undefined), '{"type":"control_response","response":{"subtype":"error","error":"unknown"}}', '{"type":"control_response"}', 'null', '[]']) expect(modelsFrom(text)).toBeUndefined()
  })
})

describe('the question', () => {
  const asked = (code: number, stdout: string): { sys: Sys; calls: { argv: string[]; opts: unknown }[] } => {
    const calls: { argv: string[]; opts: unknown }[] = []

    return { calls, sys: { exec: async (argv: string[], opts: unknown) => (calls.push({ argv, opts }), { code, stdout, stderr: '' }) } as unknown as Sys }
  }

  test('is one line on standard input and no prompt; the session has no settings, neither the boss’s nor those of the folder, whose hooks would run, and it is not kept', async () => {
    const { sys, calls } = asked(0, answerOf(MODELS))

    expect(await askModels(sys, ['/bin/claude'], '/office')).toEqual(NAMES)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.argv).toEqual(['/bin/claude', '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--no-chrome'])
    expect(calls[0]?.opts).toEqual({ cwd: '/office', stdin: '{"type":"control_request","request_id":"models","request":{"subtype":"initialize"}}\n', timeoutMs: 20_000 })
    expect(asksModels(calls[0]?.argv ?? [])).toBe(true)
  })

  test('a program that ends with an error, or answers something else, says nothing', async () => {
    expect(await askModels(asked(1, answerOf(MODELS)).sys, ['claude'], '/x')).toBeUndefined()
    expect(await askModels(asked(0, 'hello').sys, ['claude'], '/x')).toBeUndefined()
  })
})

describe('what the words stand for now', () => {
  const AT = 1_000_000
  /** `orders` last ran at `at` on `model`, with the settings it has now unless another key is named. */
  const ran = (world: World, at: number, model: string, key?: string): World => {
    const member = world.crew.members.find(one => one.name === 'orders')
    const stats = { ...(world.host.seats.orders ?? {}), lastRequestAt: at, model, launchKey: key ?? (member === undefined ? '' : launchKey(effective(world.crew, member))) } as SeatStats

    return { ...world, host: { ...world.host, seats: { ...world.host.seats, orders: stats } } }
  }
  const names = (world: World, asked?: { at: number; names: typeof NAMES }) => modelNames(world.crew, world.host, asked)

  test('nobody asked and nobody ran: nothing', () => {
    expect(names(newWorld())).toEqual([])
  })

  test('Claude Code’s own answer; a run that is older than it changes nothing', () => {
    expect(names(newWorld(), { at: AT, names: NAMES })).toEqual(NAMES)
    expect(names(ran(newWorld(), AT - 1, 'claude-sonnet-5-5'), { at: AT, names: NAMES })).toEqual(NAMES)
  })

  test('a run that is newer says what the word stands for since: Claude Code was updated meanwhile', () => {
    expect(names(ran(newWorld(), AT + 1, 'claude-sonnet-5-7'), { at: AT, names: NAMES }).find(one => one.word === 'sonnet')).toEqual({ word: 'sonnet', name: 'sonnet 5.7', listed: true })
  })

  test('no answer: the last run alone is known', () => {
    expect(names(ran(newWorld(), AT, 'claude-sonnet-5-6'))).toEqual([{ word: 'sonnet', name: 'sonnet 5.6', listed: false }])
  })

  test('a run with other settings than the member has now says nothing about its word', () => {
    expect(names(ran(newWorld(), AT, 'claude-opus-5-6', 'opus|high'))).toEqual([])
  })

  test('a member whose model is an id names no word; one that leaves the model to Claude Code names `default`', () => {
    expect(names(ran(setMember(newWorld(), 'orders', { settings: { model: 'claude-opus-5-5' } }), AT, 'claude-opus-5-5'))).toEqual([])
    expect(names(ran(setMember(newWorld(), 'orders', { settings: { model: null } }), AT, 'claude-opus-5-6'))).toEqual([{ word: 'default', name: 'opus 5.6', listed: false }])
  })

  test('a word as a line shows it: by its name, an id by its own, and the word itself while nobody knows more', () => {
    expect(modelShown('opus', NAMES)).toBe('opus 5.6')
    expect(modelShown('claude-opus-5-5', NAMES)).toBe('opus 5.5')
    expect(modelShown('opus', [])).toBe('opus')
    expect(modelShown('my-own-model', NAMES)).toBe('my-own-model')
  })
})

describe('the office asks', () => {
  /** An office on a machine whose Claude Code answers `text`, and how often it was asked. */
  const office = async (text: string | undefined): Promise<{ sim: Sim; asked: () => number }> => {
    const sim = await simOf({ members: ['orders'] })
    let asked = 0

    sim.knobs.exec = argv => {
      if (!asksModels(argv)) return undefined

      asked += 1

      return text === undefined ? { code: 1, stdout: '', stderr: 'no' } : { code: 0, stdout: text, stderr: '' }
    }
    // The office of a session that starts now.
    await sim.restart('later')
    await sim.settle()

    return { sim, asked: () => asked }
  }

  test('once, when it starts, and the view has the names', async () => {
    const { sim, asked } = await office(answerOf(MODELS))

    expect(sim.office.view().models).toEqual(NAMES)

    for (let n = 0; n < 5; n++) await sim.tick(60_000)

    expect(asked()).toBe(1)
  })

  test('an answer that comes at the second time is taken', async () => {
    const sim = await simOf({ members: ['orders'] })
    let asked = 0

    sim.knobs.exec = argv => (asksModels(argv) ? ((asked += 1), asked === 1 ? { code: -1, stdout: '', stderr: 'too slow' } : { code: 0, stdout: answerOf(MODELS), stderr: '' }) : undefined)
    await sim.restart('later')
    await sim.settle()
    expect(sim.office.view().models).toEqual([])
    await sim.tick(180_000)
    await sim.settle()
    expect(sim.office.view().models).toEqual(NAMES)
    await sim.tick(600_000)
    expect(asked).toBe(2)
  })

  test('where nothing comes back the words stand alone, it is asked three times in all, and the office works', async () => {
    const { sim, asked } = await office(undefined)

    expect(sim.office.view().models).toEqual([])
    expect(sim.office.view().halted).toBe('')
    expect(asked()).toBe(1)

    const often: number[] = []

    for (let n = 0; n < 12; n++) {
      await sim.tick(60_000)
      often.push(asked())
    }

    expect(often).toEqual([1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3])
  })
})

test('what the installed Claude Code answers counts more than a run from before it was asked: after an update the picker does not go back to the old number', async () => {
  const sim = await simOf({ members: ['orders'] })

  // A member of the sim runs on `claude-sonnet-5`.
  await sim.boss(async manager => {
    await manager.work({ action: 'open', title: 'retries' })
    await manager.send({ kind: 'order', to: 'orders', work: 'W-1', text: 'Add one retry.' })
  })
  await sim.settle()
  expect(sim.office.view().models).toEqual([{ word: 'sonnet', name: 'sonnet 5', listed: false }])

  sim.knobs.exec = argv => (asksModels(argv) ? { code: 0, stdout: answerOf(MODELS), stderr: '' } : undefined)
  await sim.tick(60_000)
  await sim.restart('later')
  await sim.settle()
  expect(sim.office.view().models).toEqual(NAMES)
})

test('crew.json was edited by hand, so it may name another `claude`: that one is asked too', async () => {
  const sim = await simOf({ members: ['orders'] })
  let sonnet = 'claude-sonnet-5-6'

  sim.knobs.exec = argv => (asksModels(argv) ? { code: 0, stdout: answerOf([{ value: 'sonnet', resolvedModel: sonnet }]), stderr: '' } : undefined)
  await sim.restart('later')
  await sim.settle()
  expect(sim.office.view().models).toEqual([{ word: 'sonnet', name: 'sonnet 5.6', listed: true }])

  sonnet = 'claude-sonnet-5-7'
  await sim.sys.write(sim.paths.crew, `${sim.sys.files.get(sim.paths.crew) ?? ''}\n`)
  await sim.tick(60_000)
  await sim.settle()
  expect(sim.office.view().models).toEqual([{ word: 'sonnet', name: 'sonnet 5.7', listed: true }])
})

test('of two members on the same word the one that ran last says what it stands for, whichever stands first in the team', () => {
  for (const [first, second] of [['claude-sonnet-5-7', 'claude-sonnet-5-6'], ['claude-sonnet-5-6', 'claude-sonnet-5-7']] as const) {
    const world = newWorld()
    const [one, two] = world.crew.members
    const stats = (member: typeof one, model: string): SeatStats => ({ lastRequestAt: model.endsWith('7') ? 20 : 10, model, launchKey: member === undefined ? '' : launchKey(effective(world.crew, member)) }) as SeatStats

    expect(modelNames(world.crew, { seats: { [one?.name ?? '']: stats(one, first), [two?.name ?? '']: stats(two, second) } }, undefined)).toEqual([{ word: 'sonnet', name: 'sonnet 5.7', listed: false }])
  }
})

test('a word that could not be drawn is no word: the engine refuses a whole pane for one control character in a picker', () => {
  const said = [{ value: 'opus', resolvedModel: 'claude-opus-5-6' }, { value: 'so\u001b[31mnnet', resolvedModel: 'claude-sonnet-5-6' }, { value: 'haiku\u0000', resolvedModel: 'claude-haiku-5-5' }, { value: '\u202eeblaf', resolvedModel: 'claude-fable-5-2' }, { value: 'sonnet[1m]', resolvedModel: 'claude-sonnet-5-6[1m]' }]

  expect(modelsFrom(answerOf(said))?.map(one => one.word)).toEqual(['opus', 'sonnet[1m]'])
})
