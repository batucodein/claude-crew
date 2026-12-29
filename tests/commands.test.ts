import { describe, expect, test } from 'claude-code/testing'

import { ASK_ENDED, NO_AGAIN, SAID_NO, commandAnswer, commandAsk, dismissed, unasked } from '../src/core/asks'
import {
  BUDGET_DIGITS,
  FORMS,
  HOOKS_TYPED,
  MIXED_QUOTES,
  OFFICE_TYPED,
  OWN_COMPACT,
  SPACED_NAME,
  TOO_LONG,
  TYPED_BY_BOSS,
  TYPED_ORIGINS,
  UNSEEN_TEXT,
  after,
  bringFile,
  commandFailed,
  extraWord,
  ALWAYS_ASK,
  STILL_ASK,
  asksFirst,
  modelsOwnCall,
  ranLine,
  readCommand,
  silentRun,
  typedByPerson,
} from '../src/core/commands'
import type { CommandRead } from '../src/core/commands'
import { words } from '../src/core/text'

// A command as the manager's model sends it through its tool `command` (PROTOCOL 10 Commands through the manager):
// which ones answer the list, which are refused and with what, which run at once and which ask the boss first, and
// what his question shows. Pure. The wiring's side (the turn, the dialog, what runs) is in
// tests/register-command.test.tsx.

/** What runs, as the reading hands it on: the command word, the text as shown, its group. */
function ran(command: unknown): { sub: string; shown: string; group: string } {
  const read: CommandRead = readCommand(command)

  if (read.kind !== 'command') throw new Error(`not a command: ${read.text}`)

  return { sub: read.sub, shown: read.shown, group: read.group }
}

function text(command: unknown): string {
  const read = readCommand(command)

  if (read.kind === 'command') throw new Error(`a command: ${read.shown}`)

  return read.text
}

const shown = (command: string): string => ran(command).shown
const group = (command: string): string => ran(command).group

describe('what answers the list of forms: nothing runs, no pane opens', () => {
  test('no text, an empty text, `help`, and a word that is no command', () => {
    for (const command of [undefined, null, 5, true, ['status'], { command: 'status' }, '', '   ', 'help', 'help me', 'hello', 'status?', 'hires x', 'pane']) expect([command, readCommand(command).kind]).toEqual([command, 'forms'])
    expect(text('help')).toBe(FORMS)
  })

  test('the first word is matched as typed: capitals are an unknown word, `HOOK` and `INIT` too', () => {
    for (const command of ['Status', 'HIRE /a', 'HOOK all guard before * x', 'Hooks', 'INIT shop', 'Open shop', 'Compact manager']) expect([command, readCommand(command).kind]).toEqual([command, 'forms'])
  })

  test('a leading `/crew` is dropped; `/crew` alone is the empty command; a word that only begins with it is no command', () => {
    expect(text('/crew')).toBe(FORMS)
    expect(text('  /crew  ')).toBe(FORMS)
    expect(ran('/crew status')).toEqual({ sub: 'status', shown: 'status', group: 'now' })
    expect(ran('  /crew   limit orders 5')).toEqual({ sub: 'limit', shown: 'limit orders 5', group: 'always' })
    expect(text('/crewstatus')).toBe(FORMS)
    expect(text('/crew /crew status')).toBe(FORMS)
    expect(text('crew status')).toBe(FORMS)
  })

  test('the list: one form a line, the forms that run at once first, then those that ask, then what the boss types himself', () => {
    const lines = FORMS.split('\n')

    expect(lines.slice(0, 6)).toEqual(['status', 'spend [month|last|YYYY-MM|all]', 'changes', 'pause <name>', 'stop <name>', 'close <work>'])
    for (const form of ['hire <path> [name] [--under <submanager>]', 'hire --custom <name> [--under <submanager>] <job>', 'submanager <name> [member[,member…]]', 'move <member[,member…]> <submanager|manager>', 'hand <member> <W-n>', 'notes [name|shared|decisions]', 'sheet', 'share <name> <n>', 'refuse <name> <n>', 'drop <name|shared|decision> <n>', 'fire <name>', 'bring <name> [file]', 'set <name> key=value …', 'set <name> base=<branch>', 'set manager ask=on|off', 'fetch [on|off]', 'sync <name> [later|done|off]', 'pause all', 'resume <name|all>', 'run <name>', 'talk <name>', 'compact <name>', 'clear <name>', 'budget <work|today> +<n>', 'limit <name|manager|all> <usd|none|default>', 'instruct <all|manager|name[,name]> <text>', 'instructions', 'uninstruct <id>', 'back', 'now']) {
      expect(lines.indexOf(form)).toBeGreaterThan(5)
    }
    expect(lines.at(-1)).toBe('typed by the boss only: /crew alone, init, open, delete, hook, hooks, unhook, compact manager')
    expect(lines.every(line => line.trim() === line && line !== '')).toBe(true)
  })
})

describe('typed by the boss only, whatever the turn', () => {
  test('`init`, `open` and `delete`', () => {
    for (const command of ['init', 'init shop', 'init shop /home/b/crew/shop', 'open', 'open shop', '/crew open shop', '"init" shop', "'open'", 'delete', 'delete shop', '/crew delete shop', 'delete "shop"', "'delete' shop"]) expect([command, text(command)]).toEqual([command, OFFICE_TYPED])
    expect(OFFICE_TYPED).toBe('NOT RUN: /crew init, /crew open and /crew delete are typed by the boss.')
  })

  test('`hook`, `hooks` and `unhook`, also in quotes', () => {
    for (const command of ['hook all guard before Bash /usr/bin/check', 'hook', 'hooks', 'unhook 3', '"hook" all guard before * x', "'hooks'", '"unhook" 1', 'h"ook"s']) expect([command, text(command)]).toEqual([command, HOOKS_TYPED])
    expect(HOOKS_TYPED).toBe("NOT RUN: hooks are the boss's own programs: only the boss types /crew hook, /crew hooks and /crew unhook.")
  })

  test('`compact manager`: the model would compact its own conversation inside its turn; a member is compacted after a question', () => {
    for (const command of ['compact manager', 'compact "manager"', 'compact manager now']) expect([command, text(command)]).toEqual([command, OWN_COMPACT])
    expect(OWN_COMPACT).toBe('NOT RUN: your own conversation cannot be compacted from inside its turn. The boss types /crew compact manager.')
    expect(ran('compact orders')).toEqual({ sub: 'compact', shown: 'compact orders', group: 'ask' })
  })
})

describe('one line of visible characters', () => {
  const UNSEEN = [
    'limit orders 5\nlimit all none',
    'limit orders 5\r',
    'limit\torders 5',
    'limit orders\u00a05',
    'limit orders\u20035',
    'limit orders\u30005',
    'limit orders 5\u2028',
    'limit orders 5\u2029',
    'limit orders 5\u0085',
    'limit orders 5\u0000',
    'limit orders 5\u001b[2K',
    'limit orders 5\u007f',
    'limit or\u200bders 5',
    'limit orders 5\u200d',
    'limit orders 5\u200e',
    'limit orders 5\u202e',
    'limit orders 5\u2066',
    'limit orders 5\u00ad',
    'limit orders 5\ufeff',
    'limit orders 5\u{e0041}\u{e0042}',
    'limit orders 5\u115f',
    'limit orders 5\u1160',
    'limit orders 5\u3164',
    'limit orders 5\uffa0',
    'limit orders 5\u2800',
    'limit orders 5\ufe0f',
    'limit orders 5\u034f',
    'limit orders 5\ud800',
    'limit orders 5\udc00',
    'limit orders 5\ue000',
    'limit orders 5\u{10fffd}',
    'limit orders 5\u0378',
    '/crew\tlimit orders 5',
  ]

  test('a line break, a tab, a control, format, separator or other space, a blank letter, a lone surrogate, a private-use or unassigned code point: refused', () => {
    for (const command of UNSEEN) expect([command, text(command)]).toEqual([command, UNSEEN_TEXT])
    expect(UNSEEN_TEXT).toBe('NOT RUN: a crew command is one line of visible characters. The boss has to type this one.')
  })

  test('the text of an instruction may hold any visible character: letters of every script, emoji written as one character, punctuation', () => {
    expect(ran('instruct all Ünïcödé, 日本語, Türkçe: ok — “quoted” 😀 ½').shown).toBe('instruct all Ünïcödé, 日本語, Türkçe: ok — “quoted” 😀 ½')
  })

  test('no second command behind a line break: the whole text is refused, not its first line run', () => {
    expect(text('pause orders\nlimit all none')).toBe(UNSEEN_TEXT)
    expect(text('status\r\nset orders push=on')).toBe(UNSEEN_TEXT)
  })
})

describe('the text as shown is built from the parse', () => {
  test('split commands: the words joined by one space; padding goes', () => {
    expect(shown('   limit    orders     5   ')).toBe('limit orders 5')
    expect(shown('set  orders   model=opus  effort=high')).toBe('set orders model=opus effort=high')
  })

  test('a word that holds a space or is empty is shown in double quotes; one that holds a quote mark in the quotes that keep it whole', () => {
    expect(shown('hire "/home/b/code/my service" svc')).toBe('hire "/home/b/code/my service" svc')
    expect(shown("hire '/home/b/code/my service'")).toBe('hire "/home/b/code/my service"')
    expect(shown('pause ""')).toBe('pause ""')
    expect(shown('set orders "model=it\'s"')).toBe('set orders "model=it\'s"')
    expect(shown("set orders 'a\"b'")).toBe("set orders 'a\"b'")
  })

  test('`instruct <whom> <text>`: the text as the office gets it, quotes, apostrophes and its own spacing kept', () => {
    expect(shown("instruct  all   Don't push;  say \"why\"  first ")).toBe('instruct all Don\'t push;  say "why"  first')
    expect(shown('instruct manager')).toBe('instruct manager')
    expect(shown('instruct')).toBe('instruct')
  })

  test('`hire --custom <name> <job>`: the job as the office gets it', () => {
    expect(shown('hire  --custom  docs   Keep the "docs" folder current')).toBe('hire --custom docs Keep the "docs" folder current')
    expect(shown('hire --custom docs')).toBe('hire --custom docs')
    expect(ran('hire --custom docs a b c d e f')).toEqual({ sub: 'hire', shown: 'hire --custom docs a b c d e f', group: 'ask' })
  })

  test('`bring <name> <file>`: the file is the rest of the line with one pair of quotes dropped, as the office gets it; with no file the list', () => {
    expect(shown('bring orders config/my local.env')).toBe('bring orders config/my local.env')
    expect(shown('bring orders "config/my local.env"')).toBe('bring orders config/my local.env')
    expect(shown("bring  orders  '.env'")).toBe('bring orders .env')
    expect(shown('bring orders')).toBe('bring orders')
    expect(bringFile('bring orders "config/my local.env"')).toBe('config/my local.env')
  })

  test('what is shown is what the shared function is handed: the same text after `/crew`', () => {
    const read = readCommand('/crew instruct all  be brief')

    expect(read).toEqual({ kind: 'command', sub: 'instruct', shown: 'instruct all be brief', group: 'ask', args: ' instruct all  be brief' })
    expect(after(' instruct all  be brief', 2)).toBe('be brief')
  })

  // What the office is handed for a text after `/crew`, split as the wiring's shared function splits it: the words it
  // passes on, and for the three that keep the rest of the line as typed, that rest.
  function handed(args: string): unknown[] {
    const [sub = '', ...rest] = words(args)

    if (sub === 'hire' && rest[0] === '--custom') return [sub, rest[1], after(args, 3)]
    if (sub === 'instruct') return [sub, rest[0], after(args, 2)]
    if (sub === 'bring') return [sub, rest[0], bringFile(args)]

    return [sub, ...rest]
  }

  test('for every command, the line as shown, typed by the boss, hands the office what the text as sent hands it', () => {
    const sent = [
      'status',
      'spend  last',
      'pause orders',
      'pause ""',
      'stop   orders',
      'close W-3',
      "fire o'rders",
      'hire "C:\\My Code\\shop" shop',
      "hire '/home/b/code/orders'",
      'hire --custom docs Keep the "docs" folder current, don\'t   rush',
      'hire --custom ops',
      'bring orders "C:\\My Files\\.env"',
      'bring "orders" a b',
      'bring orders',
      'set orders "model=opus" effort=high',
      "set orders 'a\"b' c",
      'set "my seat" push=on',
      'fetch off',
      'sync orders later',
      'resume all',
      'run orders',
      'talk orders',
      'compact orders',
      'clear orders',
      'budget W-1 +5',
      'limit   all   none',
      'instruct "orders,payments" Keep the "API" stable,  don\'t rush',
      'instructions',
      'uninstruct 3',
    ]

    for (const command of sent) {
      const read = readCommand(command)

      if (read.kind !== 'command') throw new Error(`not a command: ${command}`)

      const again = readCommand(read.shown)

      expect([command, again.kind === 'command' ? again.shown : again.text]).toEqual([command, read.shown])
      expect([command, handed(read.shown)]).toEqual([command, handed(read.args)])
    }
  })

  test('a name in quotes that holds a space, before a rest of the line, is refused: the rest would begin inside the name', () => {
    // The rest of the line is cut after as many words as stand before it, counted at the spaces (as the typed command
    // always cut it), so a quoted name's second half would begin the rest: an instruction to `orders, payments` would
    // store the text `payments" Keep it`.
    expect(handed(' instruct "orders, payments" Keep it')).toEqual(['instruct', 'orders, payments', 'payments" Keep it'])
    expect(text('instruct "orders, payments" Keep it')).toBe(SPACED_NAME)
    expect(text('hire --custom "my docs" Keep it')).toBe(SPACED_NAME)
    expect(text('bring "my seat" a.env')).toBe(SPACED_NAME)
    expect(SPACED_NAME).toBe('NOT RUN: a name before the text holds a space. Write several names as orders,payments, with no space.')
    // Quotes alone split one way; a word with a space where no rest of the line follows is shown in quotes.
    expect(shown('instruct "orders,payments" Keep it')).toBe('instruct orders,payments Keep it')
    expect(shown('set "my seat" push=on')).toBe('set "my seat" push=on')
  })

  test('a word the question shows with both kinds of quote marks is refused; the rest of a line as typed may hold both', () => {
    expect(text(`set orders 'a"b'"c'd"`)).toBe(MIXED_QUOTES)
    expect(text(`hire '/x/a"b'"c'd" shop`)).toBe(MIXED_QUOTES)
    expect(MIXED_QUOTES).toBe('NOT RUN: a word holds both kinds of quote marks. The boss has to type this one.')
    expect(shown(`set orders 'a"b' c`)).toBe(`set orders 'a"b' c`)
    expect(shown(`instruct all Say 'a"b'"c'd" twice`)).toBe(`instruct all Say 'a"b'"c'd" twice`)
  })
})

describe('at most 400 characters as shown, 2000 as sent', () => {
  test('400 as shown runs; 401 is refused', () => {
    const at = `instruct all ${'x'.repeat(400 - 'instruct all '.length)}`

    expect(shown(at)).toHaveLength(400)
    expect(text(`${at}y`)).toBe(TOO_LONG)
    expect(TOO_LONG).toBe('NOT RUN: too long to show the boss in one question (400 characters at most). The boss has to type this one.')
  })

  test('characters are counted as the boss sees them: an emoji is one', () => {
    const at = `instruct all ${'😀'.repeat(400 - 'instruct all '.length)}`

    expect(readCommand(at).kind).toBe('command')
    expect(text(`${at}😀`)).toBe(TOO_LONG)
  })

  test('padding is not shown, but 2000 characters as sent is the most', () => {
    const padded = (spaces: number): string => `limit${' '.repeat(spaces)}orders 5`

    expect(shown(padded(2000 - 'limitorders 5'.length))).toBe('limit orders 5')
    expect(text(padded(2001 - 'limitorders 5'.length))).toBe(TOO_LONG)
  })
})

describe('only the words a command reads', () => {
  test('a word the command would not read is refused, the first such word named', () => {
    expect(text('limit all none (resets nothing else)')).toBe('NOT RUN: /crew limit does not read "(resets". Send only the words it reads.')
    expect(extraWord('limit', '(resets')).toBe('NOT RUN: /crew limit does not read "(resets". Send only the words it reads.')

    const extra: [string, string][] = [
      ['status now', 'now'],
      ['spend last month', 'month'],
      ['pause orders please', 'please'],
      ['stop orders now', 'now'],
      ['close W-3 done', 'done'],
      // The second word is who takes over: whether `orders` is a submanager is the office's to say (`fireRefusal`).
      ['fire billing sales today', 'today'],
      ['resume orders now', 'now'],
      ['run orders again', 'again'],
      ['talk orders now', 'now'],
      ['compact orders now', 'now'],
      ['clear orders now', 'now'],
      ['uninstruct 3 4', '4'],
      ['fetch on now', 'now'],
      ['budget W-3 +20 more', 'more'],
      ['limit orders 5 usd', 'usd'],
      ['hire /home/b/code/orders orders x', 'x'],
      ['instructions all', 'all'],
    ]

    for (const [command, word] of extra) expect([command, text(command)]).toEqual([command, extraWord(command.split(' ')[0] ?? '', word)])
  })

  test('as many words as each reads, and fewer, are let through: the office answers its own usage', () => {
    for (const command of ['status', 'spend', 'spend last', 'pause orders', 'stop orders', 'close W-3', 'fire orders', 'resume all', 'run orders', 'talk orders', 'compact orders', 'clear orders', 'uninstruct 3', 'fetch', 'fetch off', 'budget W-3 +20', 'limit orders 5', 'limit', 'hire /home/b/code/orders', 'hire /home/b/code/orders shop-orders', 'hire', 'instructions', 'fire', 'run']) {
      expect([command, readCommand(command).kind]).toEqual([command, 'command'])
    }
  })

  test('`set`, `sync`, `bring`, `instruct` and `hire --custom` read all that follows', () => {
    for (const command of ['set orders model=opus effort=high push=on user=on mcp=off', 'sync orders later now off', 'bring orders a b c d', 'instruct all a b c d e f g', 'hire --custom docs a b c d']) expect([command, readCommand(command).kind]).toEqual([command, 'command'])
  })

  test('a word in quotes is one word', () => {
    expect(ran('limit "orders" 5').shown).toBe('limit orders 5')
    expect(ran('limit "orders 5" 6').shown).toBe('limit "orders 5" 6')
    expect(text('limit "orders" "5" 6')).toBe(extraWord('limit', '6'))
  })

  test('a budget amount is `+` and digits, or digits alone', () => {
    for (const command of ['budget W-3 +20', 'budget W-3 20', 'budget today +1', 'budget W-3 "+5"']) expect([command, readCommand(command).kind]).toEqual([command, 'command'])
    for (const command of ['budget W-3 +2.5', 'budget W-3 -5', 'budget W-3 1e3', 'budget W-3 0x10', 'budget W-3 ++5', 'budget W-3 +', 'budget W-3 twenty', 'budget W-3', 'budget', 'budget W-3 ""']) expect([command, text(command)]).toEqual([command, BUDGET_DIGITS])
    expect(BUDGET_DIGITS).toBe('NOT RUN: a budget amount is digits only.')
  })
})

describe('two groups: what runs at once, what asks first', () => {
  test('at once: `status`, `spend`, `pause <name>`, `stop <name>`, `close <work>`', () => {
    for (const command of ['status', 'spend', 'spend all', 'spend 2026-11', 'pause orders', 'stop orders', 'close W-3']) expect([command, group(command)]).toEqual([command, 'now'])
  })

  test('`pause all` asks, `pause orders` does not; the forms of the left column with no name ask', () => {
    expect(group('pause all')).toBe('ask')
    expect(group('pause orders')).toBe('now')
    expect(group('pause "all"')).toBe('ask')
    for (const command of ['pause', 'stop', 'close']) expect([command, group(command)]).toEqual([command, 'ask'])
  })

  test('`permissions`, `catalog` and `deny` run at once, whatever stands behind them; `allow` always asks', () => {
    for (const command of ['permissions', 'permissions orders', 'catalog', 'catalog skill', 'deny orders pr', 'deny all everything', 'deny orders pr / payments "mcp:claude.ai Gmail"', 'deny']) expect([command, group(command)]).toEqual([command, 'now'])
    for (const command of ['allow orders pr', 'allow all read', 'allow', 'allow orders pr / payments web', '/crew allow orders skill:deny']) expect([command, group(command)]).toEqual([command, 'always'])
    // A command word is matched whole and as typed: nothing passes for `deny` that is none.
    for (const command of ['Deny orders pr', 'denyallow orders pr', 'deny: orders pr']) expect(readCommand(command).kind).toBe('forms')
    expect(text('deny orders pr\nallow orders merge')).toBe(UNSEEN_TEXT)
  })

  test('of `allow` and `deny` every word is read: a name with a space is shown in quotes and splits the same; an empty word or commas alone are refused', () => {
    expect(shown("allow  orders,payments   pr 'mcp:claude.ai Gmail' / docs web")).toBe('allow orders,payments pr "mcp:claude.ai Gmail" / docs web')
    expect(words(shown('allow orders "mcp:claude.ai Gmail"'))).toEqual(['allow', 'orders', 'mcp:claude.ai Gmail'])
    for (const [command, word] of [['allow orders "" pr', ''], ['allow orders pr ,', ','], ['deny orders ", ," pr', ', ,'], ['permissions orders now', 'now'], ['catalog skill mcp', 'mcp']] as const) expect([command, text(command)]).toEqual([command, extraWord(command.split(' ')[0] ?? '', word)])
  })

  test('every other command asks; what deletes, and what gives rights or money, asks whatever he set', () => {
    const asking = [
      'hire /home/b/code/orders',
      'hire --custom docs Keep the docs current',
      'bring orders',
      'bring orders .env',
      'set orders model=opus',
      'fetch',
      'fetch on',
      'fetch off',
      'sync orders',
      'sync orders later',
      'sync orders done',
      'sync orders off',
      'resume orders',
      'resume all',
      'run orders',
      'talk orders',
      'compact orders',
      'instruct all be brief',
      'instructions',
      'now',
    ]

    for (const command of asking) expect([command, group(command)]).toEqual([command, 'ask'])
    for (const command of ['fire orders', 'clear orders', 'uninstruct 3', 'back', 'allow orders pr', 'limit orders 5', 'limit all none', 'budget W-3 +20', 'fire', 'clear', 'limit']) expect([command, group(command)]).toEqual([command, 'always'])
    // Every command there is has a place in one of the groups above, and the eight are what the sentence to him names.
    const forms = new Set(FORMS.split('\n').slice(0, -1).map(form => form.split(' ')[0]))

    expect(ALWAYS_ASK.every(sub => forms.has(sub))).toBe(true)
    expect(STILL_ASK).toBe('fire, clear, uninstruct, drop, back, allow, limit and budget still ask')
  })

  test('`set`: a setting that gives something asks as `allow` and `limit` do, whatever its spelling and whatever stands beside it; the others ask like any change', () => {
    for (const key of ['model=opus', 'effort=high', 'autocompact=150k', 'compact=150k', 'compactAt=40', 'compactat=40', 'compact-at 40', 'paused=false', 'pause=false', 'base=main', 'base main', '--model=opus', 'model opus effort high']) expect([key, group(`set orders ${key}`)]).toEqual([key, 'ask'])
    for (const key of ['tools=Bash', 'tools=full', 'permissionMode=plan', 'permission=plan', 'mode=plan', 'mode bypassPermissions', 'permission-mode=plan', 'userSettings=on', 'user=on', 'mcp=on', 'push=on', '--push=on', 'PUSH on', 'limit=5', 'limit none', 'model=opus limit=5', 'limit=none model=opus', 'effort=high push=on', 'mode=default', 'tools=default', 'limit=default', 'push=default', 'mcp=default', 'user=default', 'push=off']) expect([key, group(`set orders ${key}`)]).toEqual([key, 'always'])
    for (const command of ['set manager compactat=40', 'set manager ask=off', 'set manager ask=on', 'set']) expect([command, group(command)]).toEqual([command, 'ask'])
    // What cannot be read sets nothing: the answer says why.
    for (const command of ['set orders limit=lots', 'set orders push=maybe', 'set orders speed=fast', 'set orders base=main limit=5']) expect([command, group(command)]).toEqual([command, 'ask'])
  })

  test('who is asked: a change, unless he turned the questions off; what deletes or gives something, always; the rest never', () => {
    expect((['now', 'ask', 'always'] as const).map(one => [asksFirst(one, undefined), asksFirst(one, false)])).toEqual([[false, false], [true, false], [true, true]])
  })
})

describe('the question and what comes back', () => {
  test('`Run /crew <as shown>?` with `Cancel` first, then `Run`', () => {
    expect(commandAsk('limit orders 5')).toEqual({ question: 'Run /crew limit orders 5?', labels: ['Cancel', 'Run'] })
    expect(commandAsk('back', ['removes: the tabs are in capitals', 'stops: orders, web']).question).toBe('Run /crew back?\nremoves: the tabs are in capitals\nstops: orders, web')
  })

  test('`Run` runs; `Cancel` is a no', () => {
    expect(commandAnswer({ picked: 'Run' }, 'limit orders 5')).toEqual({ run: true })
    expect(commandAnswer({ picked: 'Cancel' }, 'limit orders 5')).toEqual({ run: false, text: SAID_NO, no: true })
    expect(SAID_NO).toBe('NOT RUN: the boss said no.')
  })

  test('a text he typed is his words: on one line, at most 200 characters, and no no', () => {
    expect(commandAnswer({ picked: 'make it 3\nnot 5' }, 'limit orders 5')).toEqual({
      run: false,
      text: 'NOT RUN: the boss answered: make it 3 not 5. They did not choose Run: follow their words, and call again only if those ask for it.',
      no: false,
    })
    // The labels in other letters are a text of his own too.
    expect(commandAnswer({ picked: 'run' }, 'x')).toMatchObject({ run: false, no: false })
    expect(commandAnswer({ picked: 'Run.' }, 'x')).toMatchObject({ run: false, no: false })

    const long = commandAnswer({ picked: 'y'.repeat(500) }, 'x')

    expect(long.run).toBe(false)
    if (!long.run) expect(long.text).toContain(` ${'y'.repeat(150)}`)
    if (!long.run) expect(long.text.length).toBeLessThan(200 + 150)
  })

  test('a dialog he closed is a no: the word `dismissed` or `rejected` in the reason, in any letters', () => {
    for (const reason of ['crew: $.ui.ask: no answer (the dialog was dismissed)', 'crew: $.ui.ask: no answer (the person rejected the question)', 'REJECTED']) {
      expect(commandAnswer({ error: new Error(reason) }, 'limit orders 5')).toEqual({ run: false, text: SAID_NO, no: true })
    }
  })

  test('any other rejection: he could not be asked, with the reason on one line, and the line to type; it counts as a no', () => {
    expect(commandAnswer({ error: new Error('crew: $.ui.ask: no answer (no dialog\nhere)') }, 'limit orders 5')).toEqual({
      run: false,
      text: 'NOT RUN: the boss could not be asked (no dialog here). Tell them the line to type: /crew limit orders 5',
      no: true,
    })
    expect(unasked('this session has no terminal', 'fire orders')).toBe('NOT RUN: the boss could not be asked (this session has no terminal). Tell them the line to type: /crew fire orders')
  })

  test('the pane reads the same word test: Esc on its questions is a silent cancel', () => {
    expect(dismissed(new Error('crew: $.ui.ask: no answer (the person rejected the question)'))).toBe(true)
  })

  test('the other texts', () => {
    expect(NO_AGAIN).toBe('NOT RUN: the boss said no to a crew command. Wait for their next prompt.')
    expect(ASK_ENDED).toBe('NOT RUN: the turn that asked has ended.')
  })
})

describe('what he sees of a command that ran', () => {
  test('one line of Crew’s: the command as shown and the first line of the answer, each cut to 200 characters', () => {
    expect(ranLine('limit orders 5', 'orders: limit $5.00\nsecond line')).toBe('manager ran /crew limit orders 5 · orders: limit $5.00')
    expect(ranLine(`instruct all ${'x'.repeat(300)}`, 'z'.repeat(300)).length).toBeLessThanOrEqual('manager ran /crew '.length + 200 + ' · '.length + 200)
    // Who may do what from now on is told of each member, and further.
    expect(ranLine('allow all pr', 'orders may now: pr\npayments may now: pr\n')).toBe('manager ran /crew allow all pr · orders may now: pr · payments may now: pr')
    expect(ranLine('deny all everything', `${'y'.repeat(250)}\n${'z'.repeat(300)}`).length).toBe('manager ran /crew deny all everything · '.length + 400)
    // No question stood before it: here alone he reads what ran, so the end of it is there too.
    expect(ranLine(`instruct all ${'x'.repeat(300)} END`, 'instruction 1', true)).toBe(`manager ran /crew instruct all ${'x'.repeat(300)} END · instruction 1`)
    expect(ranLine(`instruct all ${'x'.repeat(300)} END`, 'instruction 1')).not.toContain('END')
    // Blanks that would push the rest onto a row of its own, as if it were another line of Crew's.
    expect(ranLine(`instruct all Push at once.${' '.repeat(150)}manager ran /crew status`, 'instruction 1', true)).toBe('manager ran /crew instruct all Push at once. manager ran /crew status · instruction 1')
  })

  test('none for the lists that change nothing', () => {
    for (const sub of ['status', 'spend', 'permissions', 'catalog']) expect(silentRun(sub)).toBe(true)
    for (const sub of ['pause', 'stop', 'close', 'limit', 'hire', 'allow', 'deny']) expect(silentRun(sub)).toBe(false)
  })
})

describe('what fails', () => {
  test('answers `crew command failed: <reason>` on one line', () => {
    expect(commandFailed(new Error('the disk\nis gone'))).toBe('crew command failed: the disk is gone')
    expect(commandFailed(new Error('x'), 'crew-back.cmd takes the last change out')).toBe('crew command failed: x · crew-back.cmd takes the last change out')
    expect(commandFailed('boom')).toBe('crew command failed: boom')
    expect(commandFailed(new Error('x'.repeat(500))).length).toBeLessThanOrEqual('crew command failed: '.length + 200)
  })
})

describe('whose call opens the tool', () => {
  test('the main loop’s model: raised by the engine, with no agent', () => {
    expect(modelsOwnCall(undefined, 'engine')).toBe(true)
  })

  test('a subagent’s call, and a call another plugin raised (or Crew itself), are not', () => {
    expect(modelsOwnCall('a1', 'engine')).toBe(false)
    expect(modelsOwnCall(undefined, 'notes')).toBe(false)
    expect(modelsOwnCall(undefined, 'crew')).toBe(false)
    expect(modelsOwnCall(undefined, 'client')).toBe(false)
    expect(modelsOwnCall('a1', 'notes')).toBe(false)
  })
})

describe('a typed `/crew` command that the boss did not type', () => {
  test('only his own origins run: his Enter, the bridge, the SDK host, his ping from Slack, and no origin at all (an older engine)', () => {
    expect([...TYPED_ORIGINS].sort()).toEqual(['bridge', 'composer', 'sdk', 'slack-ping'])
    for (const kind of ['composer', 'bridge', 'sdk', 'slack-ping', undefined]) expect([kind, typedByPerson(kind)]).toEqual([kind, true])
    expect(TYPED_BY_BOSS).toBe('crew commands are typed by the boss')
  })

  test('every other kind runs nothing, one the engine adds later too', () => {
    const others = ['scheduled-trigger', 'task-notification', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'unclassified', 'plugin', 'a-kind-of-next-year', '']

    for (const kind of others) expect([kind, typedByPerson(kind)]).toEqual([kind, false])
  })
})
