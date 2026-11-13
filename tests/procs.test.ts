import { expect, test } from 'claude-code/testing'

import { RUN_MARK, end, endLeftovers, leftovers } from '../src/io/procs'
import { fakeSys } from './helpers/fakesys'

// What a member's run left running is found by the mark its launch environment carries (PROTOCOL 8) and by nothing
// else: a process without the mark is never touched, whatever it is called and wherever it runs.

const ORDERS = '11111111-1111-4111-8111-111111111111'
const PAYMENTS = '22222222-2222-4222-8222-222222222222'

// `ps axeww -o pid=,command=` as macOS and Linux print it: the pid, the command, then the environment.
const PS = [
  '    1 /sbin/launchd',
  '  320 /usr/libexec/logd',
  ` 4101 node src/server.js PATH=/usr/bin HOME=/Users/b GH_TOKEN=crew-no-push ${RUN_MARK}=${ORDERS} PORT=4001`,
  ` 4102 npm exec vite ${RUN_MARK}=${ORDERS}`,
  `  4203 node src/server.js HOME=/Users/b ${RUN_MARK}=${PAYMENTS}`,
  // The boss's own server in the same repo: no mark, not ours.
  ' 5001 node src/server.js PATH=/usr/bin HOME=/Users/b PWD=/Users/b/code/orders',
  // A mark that only starts like the seat's id, and one that is part of another word.
  ` 5002 sleep 9 ${RUN_MARK}=${ORDERS}-old`,
  ` 5003 sleep 9 NOT_${RUN_MARK}=${ORDERS}`,
  ` 5004 sleep 9 X${RUN_MARK}=${ORDERS}`,
  'garbage line',
  '',
].join('\n')

function listing(text: string, calls: string[][] = []) {
  const sys = fakeSys()

  sys.onExec(argv => {
    calls.push(argv)

    return argv[0] === 'ps' ? { code: 0, stdout: text, stderr: '' } : { code: 0, stdout: '', stderr: '' }
  })

  return sys
}

test('leftovers: the processes that carry a seat’s mark, by session id; nothing without the mark', async () => {
  const calls: string[][] = []
  const sys = listing(PS, calls)

  expect(await leftovers(sys, [ORDERS, PAYMENTS])).toEqual({ [ORDERS]: [4101, 4102], [PAYMENTS]: [4203] })
  expect(await leftovers(sys, [PAYMENTS])).toEqual({ [PAYMENTS]: [4203] })
  // One listing per question, in the form macOS and Linux both read.
  expect(calls).toEqual([
    ['ps', 'axeww', '-o', 'pid=,command='],
    ['ps', 'axeww', '-o', 'pid=,command='],
  ])
})

test('leftovers: nobody asked for, an empty id, a listing that cannot be made (Windows has no such ps): nothing found', async () => {
  const calls: string[][] = []

  expect(await leftovers(listing(PS, calls), [])).toEqual({})
  expect(calls).toEqual([])
  expect(await leftovers(listing(PS), [''])).toEqual({})

  const none = fakeSys()

  none.onExec(() => ({ code: -1, stdout: '', stderr: 'spawn ps ENOENT' }))
  expect(await leftovers(none, [ORDERS])).toEqual({})
})

test('end: asks exactly those processes to stop; never pid 1 or below, never rejects', async () => {
  const calls: string[][] = []
  const sys = listing(PS, calls)

  await end(sys, [4101, 4102])
  await end(sys, [])
  await end(sys, [1, 0, -5, Number.NaN, 2.5])
  expect(calls).toEqual([['kill', '4101', '4102']])

  const stubborn = fakeSys()

  stubborn.onExec(() => ({ code: 1, stdout: '', stderr: 'kill: 4101: No such process\n' }))
  await end(stubborn, [4101])
  expect(stubborn.logs).toEqual(['could not end 4101: kill: 4101: No such process'])
})

test('endLeftovers: finds and ends what these seats left running, and says how many', async () => {
  const calls: string[][] = []
  const sys = listing(PS, calls)

  expect(await endLeftovers(sys, [ORDERS])).toBe(2)
  expect(calls).toEqual([
    ['ps', 'axeww', '-o', 'pid=,command='],
    ['kill', '4101', '4102'],
  ])
  expect(await endLeftovers(listing('    1 /sbin/launchd\n'), [ORDERS])).toBe(0)
})
