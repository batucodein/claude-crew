import { describe, expect, test } from 'claude-code/testing'

import {
  HOOKS_UNREAD,
  HOOK_SECONDS,
  HOOK_USAGE,
  MAX_HOOKS,
  MAX_HOOK_SECONDS,
  MAX_HOOK_WORDS,
  MAX_HOOK_WORD_CHARS,
  MAX_MATCH_CHARS,
  UNHOOK_USAGE,
  addHook,
  addInstruction,
  checkHarness,
  commandLine,
  commandWords,
  copyOf,
  dropHook,
  dropInstruction,
  emptied,
  emptyHarness,
  hookTyped,
  hookedLine,
  hooksOf,
  hooksText,
  isBlank,
  ownerFile,
  secondsOf,
  toolOf,
  unhookedLine,
} from '../src/core/harness'
import type { Harness, Hook, HookTyped } from '../src/core/harness'

// The boss's hooks as his file and the office's copy hold them, and the three commands for them (G8), in their pure
// part. Which hooks apply to a call and what a command's end means is tests/hooks.test.ts; what the office does with
// the file is tests/office-harness.test.ts.

/** A character by its code: the ones below are not typed into a source file. */
const ch = (code: number): string => String.fromCharCode(code)

const SEATS = ['manager', 'orders', 'payments']

/** The plan's own example. */
const COMMIT: Hook = { id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', match: 'git commit', run: ['node', 'C:\\tools\\check-commit.js'], timeoutSec: 30 }
const LOG: Hook = { id: 2, for: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }

/** What `checkHarness` answers for a file, as the copy or as the one line that says what is wrong. */
function checked(file: unknown, before: Harness = emptyHarness()): Harness | string {
  const got = checkHarness(file, before)

  return 'error' in got ? got.error : got.harness
}

/** What is wrong with a file whose first hook is `COMMIT` with `over` laid over it. */
function wrong(over: Record<string, unknown>): Harness | string {
  return checked({ hooks: [{ ...COMMIT, ...over }] })
}

const typed = (text: string): HookTyped | string => {
  const got = hookTyped(text)

  return 'error' in got ? got.error : got
}

describe('an entry of `hooks` in his file is checked field by field (G8)', () => {
  test('the plan’s example is valid as it stands, and goes into the copy as it is, with the hooks’ own counter', () => {
    expect(checked({ v: 1, instructions: [{ id: 1, for: 'all', text: 'Never push.' }], hooks: [COMMIT] })).toEqual({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'Never push.' }], nextHook: 2, hooks: [COMMIT] })
  })

  test('`match` and `timeoutSec` may be left out, and are then not in the copy; the time is 30 seconds', () => {
    const got = checked({ hooks: [LOG] })

    expect(got).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks: [LOG] })
    expect(HOOK_SECONDS).toBe(30)
    expect(secondsOf(LOG)).toBe(30)
    expect(secondsOf({ ...LOG, timeoutSec: 600 })).toBe(600)
  })

  test('every field that is wrong is an error with the entry’s number, in the form the instructions use', () => {
    const rows: [Record<string, unknown>, string][] = [
      [{ note: 'mine' }, 'unknown key "note"'],
      [{ timeout: 5 }, 'unknown key "timeout"'],
      [{ mach: 'git commit' }, 'unknown key "mach"'],
      [{ text: 'an instruction' }, 'unknown key "text"'],
      [{ id: 0 }, '"id" must be a whole number from 1'],
      [{ id: '1' }, '"id" must be a whole number from 1'],
      [{ id: 1.5 }, '"id" must be a whole number from 1'],
      [{ for: undefined }, '"for" must be "all", "manager" or a list of seat names'],
      [{ for: [] }, '"for" must be "all", "manager" or a list of seat names'],
      [{ for: 'orders payments' }, '"for" must be "all", "manager" or a list of seat names'],
      [{ kind: undefined }, '"kind" must be "guard" or "help"'],
      [{ kind: 'Guard' }, '"kind" must be "guard" or "help"'],
      [{ kind: 'helper' }, '"kind" must be "guard" or "help"'],
      [{ when: undefined }, '"when" must be "before" or "after"'],
      [{ when: 'pre' }, '"when" must be "before" or "after"'],
      [{ kind: 'guard', when: 'after' }, 'a guard has "when": "before"'],
      [{ tool: undefined }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: '' }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: 'Bash Edit' }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: 'Bash|Edit' }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: ['Bash'] }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: '**' }, '"tool" must be a tool\'s name or "*"'],
      [{ tool: 'mcp__crew__send' }, '"tool" is one of Crew\'s own tools'],
      [{ match: '' }, '"match" must be a text'],
      [{ match: 7 }, '"match" must be a text'],
      [{ match: ['git'] }, '"match" must be a text'],
      [{ match: 'git\ncommit' }, '"match" holds a character that is no text'],
      [{ match: `git${ch(0x200b)}commit` }, '"match" holds a character that is no text'],
      [{ match: 'x'.repeat(MAX_MATCH_CHARS + 1) }, `"match" has ${MAX_MATCH_CHARS + 1} characters, at most ${MAX_MATCH_CHARS}`],
      [{ run: undefined }, '"run" must be a list of words, at least one'],
      [{ run: [] }, '"run" must be a list of words, at least one'],
      [{ run: 'node check.js' }, '"run" must be a list of words, at least one'],
      [{ run: ['node', 7] }, '"run" must be a list of words, at least one'],
      [{ run: ['node', ['check.js']] }, '"run" must be a list of words, at least one'],
      [{ run: ['node', ''] }, '"run": word 2 is empty'],
      [{ run: ['', 'x'] }, '"run": word 1 is empty'],
      [{ run: ['node', `a${ch(0x00)}b`] }, '"run": word 2 holds a character that is no text'],
      [{ run: ['node', 'a\nb'] }, '"run": word 2 holds a character that is no text'],
      [{ run: ['node', 'a\tb'] }, '"run": word 2 holds a character that is no text'],
      [{ run: ['node', `a${ch(0x1b)}[2J`] }, '"run": word 2 holds a character that is no text'],
      [{ run: [`node${ch(0x202e)}`] }, '"run": word 1 holds a character that is no text'],
      [{ run: ['node', `a${ch(0xd800)}`] }, '"run": word 2 holds a character that is no text'],
      [{ run: ['node', 'x'.repeat(MAX_HOOK_WORD_CHARS + 1)] }, `"run": word 2 has ${MAX_HOOK_WORD_CHARS + 1} characters, at most ${MAX_HOOK_WORD_CHARS}`],
      [{ run: Array.from({ length: MAX_HOOK_WORDS + 1 }, () => 'x') }, `"run": ${MAX_HOOK_WORDS + 1} words, at most ${MAX_HOOK_WORDS}`],
      [{ timeoutSec: 0 }, '"timeoutSec" must be a whole number from 1 to 600'],
      [{ timeoutSec: 601 }, '"timeoutSec" must be a whole number from 1 to 600'],
      [{ timeoutSec: 1.5 }, '"timeoutSec" must be a whole number from 1 to 600'],
      [{ timeoutSec: '30' }, '"timeoutSec" must be a whole number from 1 to 600'],
      [{ timeoutSec: null }, '"timeoutSec" must be a whole number from 1 to 600'],
    ]

    for (const [over, error] of rows) expect([over, wrong(over)]).toEqual([over, `entry 1 of "hooks": ${error}`])

    expect(MAX_HOOK_SECONDS).toBe(600)
    expect(checked({ hooks: [COMMIT, 'node check.js'] })).toBe('entry 2 of "hooks": not an object')
    expect(checked({ hooks: [COMMIT, LOG, null] })).toBe('entry 3 of "hooks": not an object')
    expect(checked({ hooks: {} })).toBe('"hooks" must be a list')
    expect(checked({ hooks: null })).toBe('"hooks" must be a list')
    expect(checked({ hooks: 'node check.js' })).toBe('"hooks" must be a list')
  })

  test('what is at its limit is valid: a word and a match at their longest, 32 words, 1 and 600 seconds, a word with spaces, quotes and a backslash', () => {
    const rows: Record<string, unknown>[] = [
      { match: 'x'.repeat(MAX_MATCH_CHARS) },
      { run: ['node', 'x'.repeat(MAX_HOOK_WORD_CHARS)] },
      { run: Array.from({ length: MAX_HOOK_WORDS }, () => 'x') },
      { timeoutSec: 1 },
      { timeoutSec: 600 },
      { run: ['C:\\Program Files\\nodejs\\node.exe', '-e', 'console.log("a b"); process.exit(2)', ' ', "it's", 'ünïcödé 😀'] },
      { kind: 'help', when: 'after' },
      { kind: 'help', when: 'before' },
      { tool: '*' },
      { tool: 'mcp__github__create_issue' },
      { for: 'manager' },
      { for: 'orders' },
    ]

    for (const over of rows) expect([over, typeof wrong(over)]).toEqual([over, 'object'])
  })

  test('nothing of an entry is repaired: a word is stored as he wrote it, spaces at its ends too', () => {
    const got = wrong({ run: [' node ', '--msg= x '], match: ' git commit ' })

    expect(typeof got === 'object' && got.hooks?.[0]).toMatchObject({ run: [' node ', '--msg= x '], match: ' git commit ' })
  })

  test('an invalid entry makes the whole file invalid: its instructions and its other hooks do not count either', () => {
    expect(checked({ instructions: [{ id: 1, for: 'all', text: 'Never push.' }], hooks: [COMMIT, { ...LOG, kind: 'log' }] })).toBe('entry 2 of "hooks": "kind" must be "guard" or "help"')
  })

  test('a tool’s name is stored as the engine writes it: `bash` is `Bash`, so a guard is not one that never runs; any other name stays as written', () => {
    expect(toolOf('bash')).toBe('Bash')
    expect(toolOf('BASH')).toBe('Bash')
    expect(toolOf('powershell')).toBe('PowerShell')
    expect(toolOf('notebookedit')).toBe('NotebookEdit')
    expect(toolOf('webfetch')).toBe('WebFetch')
    expect(toolOf('Edit')).toBe('Edit')
    expect(toolOf('*')).toBe('*')
    expect(toolOf('mcp__GitHub__create_issue')).toBe('mcp__GitHub__create_issue')
    expect(toolOf('MyTool')).toBe('MyTool')
    expect(toolOf('')).toBeUndefined()
    expect(toolOf('a b')).toBeUndefined()
    expect(toolOf('x'.repeat(101))).toBeUndefined()

    const got = wrong({ tool: 'bash' })

    expect(typeof got === 'object' && got.hooks?.[0]?.tool).toBe('Bash')
  })

  test('at most 20 hooks', () => {
    const many = (count: number): unknown[] => Array.from({ length: count }, (_, at) => ({ ...LOG, id: at + 1 }))

    expect(MAX_HOOKS).toBe(20)
    expect(typeof checked({ hooks: many(20) })).toBe('object')
    expect(checked({ hooks: many(21) })).toBe('21 hooks, at most 20')
  })

  test('a misspelled `hooks` key is an error and switches nothing off', () => {
    expect(checked({ hook: [COMMIT] }, { ...emptyHarness(), nextHook: 2, hooks: [COMMIT] })).toBe('unknown key "hook"')
    expect(checked({ Hooks: [] })).toBe('unknown key "Hooks"')
  })
})

describe('the ids of hooks come from a counter of their own, kept in the copy (G8)', () => {
  test('a hand-written entry without an id gets the next one, and the file is to be written again', () => {
    const { id: _a, ...first } = COMMIT
    const { id: _b, ...second } = LOG
    const got = checkHarness({ hooks: [first, { ...LOG, id: 5 }, second] }, { ...emptyHarness(), nextHook: 3 })

    if ('error' in got) throw new Error(got.error)

    expect(got.numbered).toBe(true)
    expect(got.harness.hooks?.map(one => one.id)).toEqual([6, 5, 7])
    expect(got.harness.nextHook).toBe(8)
    // The id is the first key of the entry the office writes into his file.
    expect(Object.keys((ownerFile(got.harness).hooks as Hook[])[0] ?? {})).toEqual(['id', 'for', 'kind', 'when', 'tool', 'match', 'run', 'timeoutSec'])
  })

  test('a file whose entries all have ids is not written again', () => {
    const got = checkHarness({ instructions: [{ id: 1, for: 'all', text: 'x' }], hooks: [COMMIT, LOG] }, emptyHarness())

    expect('error' in got ? got.error : got.numbered).toBe(false)
  })

  test('an id that was dropped is not given again: the counter never goes back, and a hand-written 40 moves it to 41', () => {
    expect(checked({ hooks: [] }, { ...emptyHarness(), nextHook: 9 })).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 9, hooks: [] })
    expect(checked({}, { ...emptyHarness(), nextHook: 9 })).toEqual({ v: 1, nextInstruction: 1, instructions: [], nextHook: 9 })
    expect(checked({ hooks: [{ ...LOG, id: 40 }] }, { ...emptyHarness(), nextHook: 9 })).toMatchObject({ nextHook: 41 })
  })

  test('two hooks with one id are an error; a hook and an instruction may have the same number', () => {
    expect(checked({ hooks: [COMMIT, { ...LOG, id: 1 }] })).toBe('two hooks have the id 1')
    expect(typeof checked({ instructions: [{ id: 1, for: 'all', text: 'x' }], hooks: [COMMIT] })).toBe('object')
  })

  test('the two counters are apart: a new hook does not move the instructions’ counter, and a new instruction not the hooks’', () => {
    const got = checked({ instructions: [{ for: 'all', text: 'x' }], hooks: [{ ...LOG, id: undefined }] }, { v: 1, nextInstruction: 5, instructions: [], nextHook: 2 })

    expect(got).toMatchObject({ nextInstruction: 6, nextHook: 3, instructions: [{ id: 5 }], hooks: [{ id: 2 }] })
  })
})

describe('with no `hooks` key, and with an empty list, the copy is what it was before there were hooks (G8)', () => {
  test('no key: the copy has neither `hooks` nor `nextHook`, byte for byte', () => {
    expect(JSON.stringify(checked({ v: 1, instructions: [{ id: 1, for: 'all', text: 'Never push.' }] }))).toBe('{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}]}')
    expect(JSON.stringify(checked({}))).toBe('{"v":1,"nextInstruction":1,"instructions":[]}')
    expect(JSON.stringify(copyOf({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'Never push.' }] }))).toBe('{"v":1,"nextInstruction":2,"instructions":[{"id":1,"for":"all","text":"Never push."}]}')
    expect(JSON.stringify(ownerFile(emptyHarness()))).toBe('{"v":1,"instructions":[]}')
  })

  test('an empty list: the copy holds `"hooks":[]` and no counter, as it did when the list was carried unread', () => {
    expect(JSON.stringify(checked({ v: 1, instructions: [], hooks: [] }))).toBe('{"v":1,"nextInstruction":1,"instructions":[],"hooks":[]}')
    expect(JSON.stringify(copyOf({ v: 1, nextInstruction: 1, instructions: [], hooks: [] }))).toBe('{"v":1,"nextInstruction":1,"instructions":[],"hooks":[]}')
    expect(JSON.stringify(ownerFile({ ...emptyHarness(), hooks: [] }))).toBe('{"v":1,"instructions":[],"hooks":[]}')
  })

  test('a copy is blank only when it has no hooks and no hook ever got an id', () => {
    expect(isBlank(emptyHarness())).toBe(true)
    expect(isBlank({ ...emptyHarness(), nextHook: 1 })).toBe(true)
    expect(isBlank({ ...emptyHarness(), nextHook: 2 })).toBe(false)
    expect(isBlank({ ...emptyHarness(), hooks: [] })).toBe(false)
    expect(isBlank({ ...emptyHarness(), hooks: null })).toBe(false)
  })

  test('the instruction commands leave the hooks and their counter as they are', () => {
    const held: Harness = { v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks: [COMMIT, LOG] }
    const added = addInstruction(held, 'all', 'Never push.')

    if ('error' in added) throw new Error(added.error)

    expect(added.harness).toMatchObject({ nextHook: 3, hooks: [COMMIT, LOG] })

    const dropped = dropInstruction(added.harness, 1)

    expect('error' in dropped ? dropped.error : dropped.harness).toEqual({ ...held, nextInstruction: 2 })
  })
})

describe('a reader of the office’s copy checks `hooks` itself and never trusts it (G8)', () => {
  const COPY = { v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'Never push.' }] }

  test('a list of whole hooks is the list', () => {
    const got = copyOf({ ...COPY, nextHook: 3, hooks: [COMMIT, LOG] })

    expect(got).toEqual({ ...COPY, nextHook: 3, hooks: [COMMIT, LOG] } as Harness)
    expect(got === undefined ? undefined : hooksOf(got)).toEqual([COMMIT, LOG])
  })

  test('no `hooks` key is no hooks: the list is empty, and that is a usable answer', () => {
    const got = copyOf(COPY)

    expect(got).not.toHaveProperty('hooks')
    expect(got === undefined ? undefined : hooksOf(got)).toEqual([])
    expect(hooksOf(emptyHarness())).toEqual([])
    expect(hooksOf({ ...emptyHarness(), hooks: [] })).toEqual([])
  })

  test('a `hooks` value that is not a list of whole hooks is "cannot be read", never "no hooks": one bad entry does not thin the list out, a guard may be the one that is missing', () => {
    const { id: _id, ...unnumbered } = COMMIT
    const rows: unknown[] = [
      'anything',
      null,
      7,
      {},
      [COMMIT, 'not a hook'],
      [COMMIT, { broken: true }],
      [unnumbered],
      [COMMIT, { ...LOG, id: 1 }],
      [{ ...COMMIT, when: 'after' }],
      [{ ...COMMIT, run: [] }],
      [{ ...COMMIT, run: ['node', `a${ch(0x00)}`] }],
      [{ ...COMMIT, run: 'node check.js' }],
      [{ ...COMMIT, tool: 'mcp__crew__send' }],
      [{ ...COMMIT, extra: 1 }],
      [{ ...COMMIT, timeoutSec: 9999 }],
      Array.from({ length: MAX_HOOKS + 1 }, (_, at) => ({ ...LOG, id: at + 1 })),
    ]

    for (const hooks of rows) {
      const got = copyOf({ ...COPY, hooks })

      expect([hooks, got?.hooks]).toEqual([hooks, null])
      expect(got === undefined ? [] : hooksOf(got)).toBeUndefined()
      // Its instructions are read all the same: what cannot be read is the hooks, not the copy.
      expect(got?.instructions).toEqual(COPY.instructions)
      expect(got?.nextInstruction).toBe(2)
    }
  })

  test('a copy an older version wrote, with his `hooks` carried unread: valid hooks without ids are not trusted either', () => {
    const { id: _a, ...first } = COMMIT

    expect(copyOf({ ...COPY, hooks: [first] })?.hooks).toBeNull()
  })

  test('"cannot be read" stays what it is when the copy is written and read again', () => {
    const got = copyOf({ ...COPY, hooks: 'anything' })

    expect(copyOf(JSON.parse(JSON.stringify(got)))).toEqual(got)
    expect(got === undefined ? [] : hooksOf(got)).toBeUndefined()
  })

  test('the hooks’ counter is read from the copy and is never below an id it holds; a counter that is none reads as 1', () => {
    expect(copyOf({ ...COPY, nextHook: 9, hooks: [COMMIT] })?.nextHook).toBe(9)
    expect(copyOf({ ...COPY, nextHook: 1, hooks: [{ ...LOG, id: 12 }] })?.nextHook).toBe(13)
    expect(copyOf({ ...COPY, hooks: [COMMIT] })?.nextHook).toBe(2)
    expect(copyOf({ ...COPY, nextHook: 'many' })).not.toHaveProperty('nextHook')
    expect(copyOf({ ...COPY, nextHook: 7 })?.nextHook).toBe(7)
  })

  test('a valid file read against a copy whose hooks cannot be read gives a list again, and the counter the copy held', () => {
    expect(checked({ hooks: [{ ...LOG, id: undefined }] }, { ...emptyHarness(), nextHook: 6, hooks: null })).toMatchObject({ nextHook: 7, hooks: [{ id: 6 }] })
  })

  test('when his file is gone the hooks go with the instructions, and both counters stay', () => {
    expect(emptied({ v: 1, nextInstruction: 4, instructions: [{ id: 3, for: 'all', text: 'x' }], nextHook: 3, hooks: [COMMIT, LOG] })).toEqual({ v: 1, nextInstruction: 4, instructions: [], nextHook: 3 })
    expect(emptied({ v: 1, nextInstruction: 4, instructions: [], hooks: null })).toEqual({ v: 1, nextInstruction: 4, instructions: [] })
    expect(JSON.stringify(emptied({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'x' }] }))).toBe('{"v":1,"nextInstruction":2,"instructions":[]}')
  })
})

describe('a typed command is split into words without a shell (G8)', () => {
  test('white space separates, double quotes group, and every other character is itself', () => {
    const rows: [string, string[] | undefined][] = [
      ['node check-commit.js', ['node', 'check-commit.js']],
      ['  node   check.js  ', ['node', 'check.js']],
      ['node\tcheck.js\nmore', ['node', 'check.js', 'more']],
      ['"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\check.js"', ['C:\\Program Files\\nodejs\\node.exe', 'C:\\my tools\\check.js']],
      ['node C:\\tools\\check.js', ['node', 'C:\\tools\\check.js']],
      ["sh -c 'exit 2'", ['sh', '-c', "'exit", "2'"]],
      ['sh -c "exit 2"', ['sh', '-c', 'exit 2']],
      ['echo $HOME | cat > out.txt && rm *', ['echo', '$HOME', '|', 'cat', '>', 'out.txt', '&&', 'rm', '*']],
      ['node a\\ b', ['node', 'a\\', 'b']],
      ['', []],
      ['   ', []],
    ]

    for (const [text, words] of rows) expect([text, commandWords(text)]).toEqual([text, words])
  })

  test('a quote inside a word groups from there on and is not part of the word; `""` is an empty word', () => {
    expect(commandWords('--name="a b" x')).toEqual(['--name=a b', 'x'])
    expect(commandWords('a"b c"d')).toEqual(['ab cd'])
    expect(commandWords('"a""b"')).toEqual(['ab'])
    expect(commandWords('node "" x')).toEqual(['node', '', 'x'])
    // A backslash does not escape a quote: there is no way to type a word that holds one.
    expect(commandWords('say \\"hi\\"')).toEqual(['say', '\\hi\\'])
  })

  test('a quote that is never closed is no command', () => {
    expect(commandWords('node "check.js')).toBeUndefined()
    expect(commandWords('node check.js"')).toBeUndefined()
    expect(commandWords('"')).toBeUndefined()
  })

  test('a command as one line: a word that holds white space stands in double quotes, and the line splits back into the same words', () => {
    const run = ['C:\\Program Files\\nodejs\\node.exe', 'check.js', '--msg=a b']

    expect(commandLine(run)).toBe('"C:\\Program Files\\nodejs\\node.exe" check.js "--msg=a b"')
    expect(commandWords(commandLine(run))).toEqual(run)
    expect(commandLine(['node', 'check-commit.js'])).toBe('node check-commit.js')
  })
})

describe('/crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command> (G8)', () => {
  test('the first four words are whom, the kind, when and the tool; the rest is the command, split into words', () => {
    expect(typed('orders,payments guard before Bash node check-commit.js')).toEqual({ whom: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] })
    expect(typed('all help after * "C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\log.js"')).toEqual({ whom: 'all', kind: 'help', when: 'after', tool: '*', run: ['C:\\Program Files\\nodejs\\node.exe', 'C:\\my tools\\log.js'] })
    expect(typed('manager help before Edit ./fmt.sh --check')).toEqual({ whom: 'manager', kind: 'help', when: 'before', tool: 'Edit', run: ['./fmt.sh', '--check'] })
    expect(typed('  Orders  GUARD  Before  bash   node  check.js ')).toEqual({ whom: ['orders'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check.js'] })
  })

  test('a guard with `after` is refused with the usage line', () => {
    expect(typed('all guard after Bash node check.js')).toBe(HOOK_USAGE)
    expect(HOOK_USAGE).toBe('usage: /crew hook <all|manager|name[,name]> <guard|help> <before|after> <tool|*> <command>')
  })

  test('anything that is not the five parts is answered with the usage line: a word missing, a wrong word, no command, a quote left open, an empty word', () => {
    for (const text of [
      '',
      'all',
      'all guard before Bash',
      'all guard before Bash   ',
      'all guards before Bash node x.js',
      'all guard pre Bash node x.js',
      'orders, payments guard before Bash node x.js',
      'all guard before Bash|Edit node x.js',
      'all guard before Bash node "x.js',
      'all guard before Bash node "" x.js',
      `all guard before Bash node x${ch(0x00)}.js`,
      `all guard before Bash node x${ch(0x200b)}.js`,
      'guard before Bash node x.js',
    ]) {
      expect([text, typed(text)]).toEqual([text, HOOK_USAGE])
    }
  })

  test('what is over a limit is said in figures, and one of Crew’s own tools by its name', () => {
    expect(typed(`all guard before Bash node ${'x'.repeat(MAX_HOOK_WORD_CHARS + 1)}`)).toBe(`hook: word 2 has ${MAX_HOOK_WORD_CHARS + 1} characters, at most ${MAX_HOOK_WORD_CHARS}`)
    expect(typed(`all guard before Bash ${Array.from({ length: MAX_HOOK_WORDS + 1 }, () => 'x').join(' ')}`)).toBe(`hook: ${MAX_HOOK_WORDS + 1} words, at most ${MAX_HOOK_WORDS}`)
    expect(typed('all guard before mcp__crew__send node x.js')).toBe("hook: mcp__crew__send is one of Crew's own tools")
  })

  test('the manager’s `mcp__crew__command` may be named, typed and in the file: it changes the team, so his guards hold for it', () => {
    expect(typed('manager guard before mcp__crew__command node check.js')).toEqual({ whom: 'manager', kind: 'guard', when: 'before', tool: 'mcp__crew__command', run: ['node', 'check.js'] })
    const file = wrong({ tool: 'mcp__crew__command' })

    expect(typeof file === 'string' ? file : file.hooks?.[0]?.tool).toBe('mcp__crew__command')
    for (const tool of ['mcp__crew__send', 'mcp__crew__card', 'mcp__crew__work', 'mcp__crew__status', 'mcp__crew__spend']) {
      expect([tool, typed(`manager guard before ${tool} node x.js`)]).toEqual([tool, `hook: ${tool} is one of Crew's own tools`])
      expect([tool, wrong({ tool })]).toEqual([tool, 'entry 1 of "hooks": "tool" is one of Crew\'s own tools'])
    }
  })

  test('one more hook, with the next id of the hooks’ own counter; `match` and `timeoutSec` are set in the file only', () => {
    const first = addHook({ v: 1, nextInstruction: 8, instructions: [] }, { whom: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] })

    if ('error' in first) throw new Error(first.error)

    expect(first.hook).toEqual({ id: 1, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] })
    expect(first.harness).toEqual({ v: 1, nextInstruction: 8, instructions: [], nextHook: 2, hooks: [first.hook] })

    const second = addHook({ ...first.harness, nextHook: 5 }, { whom: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] })

    expect('error' in second ? second.error : second.harness.hooks?.map(one => one.id)).toEqual([1, 5])
    expect('error' in second ? second.error : second.harness.nextHook).toBe(6)
  })

  test('the harness and the typed words are not changed', () => {
    const held: Harness = { v: 1, nextInstruction: 1, instructions: [], nextHook: 2, hooks: [COMMIT] }
    const words: HookTyped = { whom: 'all', kind: 'help', when: 'after', tool: '*', run: ['node', 'log.js'] }
    const before = JSON.stringify([held, words])
    const added = addHook(held, words)

    if ('error' in added) throw new Error(added.error)

    added.hook.run.push('changed')
    dropHook(held, 1)
    expect(JSON.stringify([held, words])).toBe(before)
  })

  test('at most 20: the twenty-first is refused in figures', () => {
    const full: Harness = { v: 1, nextInstruction: 1, instructions: [], nextHook: 21, hooks: Array.from({ length: 20 }, (_, at) => ({ ...LOG, id: at + 1 })) }

    expect(addHook(full, { whom: 'all', kind: 'help', when: 'after', tool: '*', run: ['x'] })).toEqual({ error: 'hooks: 20 of 20. Drop one: /crew unhook <id>' })
  })

  test('the answers: `hook 2 · orders, payments · guard before Bash · node check-commit.js`, a word with a space in quotes, a long command cut', () => {
    expect(hookedLine({ id: 2, for: ['orders', 'payments'], kind: 'guard', when: 'before', tool: 'Bash', run: ['node', 'check-commit.js'] })).toBe('hook 2 · orders, payments · guard before Bash · node check-commit.js')
    expect(hookedLine({ ...LOG, id: 3, run: ['C:\\Program Files\\node.exe', 'log.js'] })).toBe('hook 3 · all · help after * · "C:\\Program Files\\node.exe" log.js')
    expect(hookedLine({ ...LOG, run: ['node', 'x'.repeat(400)] })).toBe(`hook 2 · all · help after * · node ${'x'.repeat(193)} …`)
  })
})

describe('/crew unhook <id> and /crew hooks (G8)', () => {
  const held: Harness = { v: 1, nextInstruction: 1, instructions: [], nextHook: 3, hooks: [COMMIT, LOG] }

  test('the hook is dropped and the counter stays: its id is not given again', () => {
    const dropped = dropHook(held, 1)

    if ('error' in dropped) throw new Error(dropped.error)

    expect(dropped.hook).toEqual(COMMIT)
    expect(dropped.harness).toEqual({ ...held, hooks: [LOG] })
    expect(unhookedLine(dropped.hook)).toBe('hook 1 dropped · orders, payments')
    expect(UNHOOK_USAGE).toBe('usage: /crew unhook <id>')
  })

  test('the last hook dropped leaves an empty list, not a missing one', () => {
    const dropped = dropHook({ ...held, hooks: [LOG] }, 2)

    expect('error' in dropped ? dropped.error : dropped.harness.hooks).toEqual([])
  })

  test('an id that is no hook is said: an instruction’s id is no hook’s', () => {
    expect(dropHook(held, 7)).toEqual({ error: 'no hook 7' })
    expect(dropHook({ v: 1, nextInstruction: 2, instructions: [{ id: 1, for: 'all', text: 'x' }] }, 1)).toEqual({ error: 'no hook 1' })
  })

  test('one line for each hook; a `match` and a time of its own stand before the command; a name that is no seat is marked', () => {
    expect(hooksText({ ...held, hooks: [COMMIT, LOG, { id: 5, for: ['orders', 'ghost'], kind: 'help', when: 'before', tool: 'Edit', run: ['C:\\my tools\\fmt.exe', '--check'] }] }, SEATS)).toBe(
      ['1 · orders, payments · guard before Bash · match "git commit" · 30s · node C:\\tools\\check-commit.js', '2 · all · help after * · node log.js', '5 · orders, ghost (no such seat) · help before Edit · "C:\\my tools\\fmt.exe" --check'].join('\n'),
    )
  })

  test('no hooks: `no hooks`; a file that does not count is the first line, above the list still in force', () => {
    expect(hooksText(emptyHarness(), SEATS)).toBe('no hooks')
    expect(hooksText({ ...emptyHarness(), hooks: [] }, SEATS)).toBe('no hooks')
    expect(hooksText({ ...held, hooks: [LOG] }, SEATS, 'entry 1 of "hooks": "run": word 2 is empty')).toBe('harness.json: entry 1 of "hooks": "run": word 2 is empty\n2 · all · help after * · node log.js')
  })

  test('a copy whose hooks cannot be read is not listed as `no hooks`, and takes no command', () => {
    const unread: Harness = { ...emptyHarness(), hooks: null }

    expect(HOOKS_UNREAD).toBe('hooks cannot be read')
    expect(hooksText(unread, SEATS)).toBe('hooks cannot be read')
    expect(addHook(unread, { whom: 'all', kind: 'help', when: 'after', tool: '*', run: ['x'] })).toEqual({ error: 'hooks cannot be read' })
    expect(dropHook(unread, 1)).toEqual({ error: 'hooks cannot be read' })
  })
})
