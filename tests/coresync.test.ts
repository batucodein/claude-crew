// A sync of a member's core, as decisions and words (src/core/coresync.ts): the marks and how each step of a look
// moves them, the questions to git word for word and what each answer says, one look over a git that is played from a
// table, the record of an open sync, the state of a core as a row shows it, every refusal and answer of `/crew sync`,
// and the texts a member reads. No test starts a process: git's answers are the ones recorded from a real git
// (2.50.1), given here as texts.

import { describe, expect, test } from 'claude-code/testing'

import { addMember, newCrew } from '../src/core/config'
import {
  HEAD_WORDS,
  SEEN_MOST,
  SYNC_LATER,
  SYNC_NO,
  UNNAMED_MS,
  againSync,
  branchLine,
  branchOrders,
  branchWords,
  commitsOf,
  coreAnswersOf,
  coreBaseRow,
  coreCase,
  coreLook,
  coreMail,
  coreMarksOf,
  coreNow,
  coreRefusal,
  coreRow,
  coreSendable,
  coreState,
  coreSyncOf,
  countWords,
  doneAnswer,
  doneRefusal,
  endedSync,
  forkWords,
  heldWords,
  hiredMarks,
  holdsWords,
  independentWords,
  joinSeen,
  keepIndependent,
  knownWords,
  lacksAnswer,
  lastChecked,
  marksKey,
  marksList,
  moveSynced,
  namedMarks,
  noMarks,
  notDoneLine,
  nowAnswer,
  numberOf,
  objectOf,
  offAnswer,
  onboardedMarks,
  orderedAnswer,
  orderedSync,
  pairOf,
  pairWords,
  partOf,
  sameLook,
  sentSync,
  syncMailText,
  syncQuestion,
  treeWords,
  yesNoOf,
} from '../src/core/coresync'
import type { CoreAnswers, CoreLookInput, CoreMarks, GitEnd } from '../src/core/coresync'
import type { Follows } from '../src/core/fetch'
import { plan } from '../src/core/schedule'
import type { CrewFile, Envelope, HostFile, Member, PlanInput, Runtime } from '../src/core/types'
import { newHost } from '../src/io/office'

const MINUTE = 60_000
// 09:50 on the machine's own clock, far from midnight.
const AT = new Date(2026, 10, 10, 9, 50).getTime()
const hex = (letter: string): string => letter.repeat(40)
const T = hex('1')
const F = hex('2')
const B = hex('3')
const S = hex('a')
const M1 = hex('b')
const M2 = hex('c')
const DEAD = hex('d')
const TREE1 = hex('e')
const TREE2 = hex('f')
const TREE3 = hex('9')
const ORIGIN_MAIN: Follows = { kind: 'remote', upstream: 'refs/remotes/origin/main', remote: 'origin', remoteRef: 'refs/heads/main', short: 'origin/main' }
const LOCAL: Follows = { kind: 'none' }
const OFFICE = '/home/b/crew/shop'
const SOURCE = '/code/payments'

const ok = (stdout: string): GitEnd => ({ code: 0, stdout, stderr: '' })
const ended = (code: number, stderr = ''): GitEnd => ({ code, stdout: '', stderr })

/** Git played from a table: the answer of each command by its words; a command that is not named ends as one git has no answer for. */
function table(answers: Record<string, GitEnd | undefined>): { ask: (folder: string, words: string[]) => Promise<GitEnd | undefined>; asked: string[] } {
  const asked: string[] = []

  return {
    asked,
    ask: async (folder, words) => {
      asked.push(`${folder}: ${words.join(' ')}`)

      const said = words.join(' ')

      return said in answers ? answers[said] : ended(129, `no answer for: ${said}`)
    },
  }
}

function look(over: Partial<CoreLookInput> = {}): CoreLookInput {
  return { source: SOURCE, owns: '', target: T, folder: F, base: T, remote: false, marks: { seen: [M1] }, busy: false, now: AT, ...over }
}

describe('the marks', () => {
  test('`synced` comes first, each commit once; two sets of marks are the same exactly when their words are', () => {
    expect(marksList({ synced: S, seen: [M1, S, M2] })).toEqual([S, M1, M2])
    expect(marksList(undefined)).toEqual([])
    expect(marksKey({ synced: S, seen: [M1] })).toBe(`${S}|${M1}`)
    expect(marksKey({ seen: [M1] })).not.toBe(marksKey({ synced: M1, seen: [] }))
    expect(marksKey(undefined)).toBe('')
    expect(noMarks({ branch: 'crew/payments/W-3', base: 'release/2.5' })).toEqual({ seen: [], cut: { branch: 'crew/payments/W-3', base: 'release/2.5' } })
  })

  test('the folder’s commit joins `seen` as the newest; one that is `synced` or listed already changes nothing', () => {
    expect(joinSeen({ seen: [M1] }, M2)).toEqual({ seen: [M1, M2] })
    expect(joinSeen({ synced: S, seen: [M1] }, S)).toEqual({ synced: S, seen: [M1] })
    expect(joinSeen({ seen: [M1] }, M1)).toEqual({ seen: [M1] })
    expect(joinSeen({ seen: [M1] }, 'not a commit')).toEqual({ seen: [M1] })
  })

  test('a ninth `seen` pushes the oldest out, and one git did not name goes first', () => {
    const eight = Array.from({ length: SEEN_MOST }, (_, at) => String(at).repeat(40))

    expect(SEEN_MOST).toBe(8)
    expect(joinSeen({ seen: eight }, M1).seen).toEqual([...eight.slice(1), M1])
    expect(joinSeen({ seen: eight, unnamed: { [eight[3] as string]: AT } }, M1)).toEqual({ seen: [...eight.slice(0, 3), ...eight.slice(4), M1] })
  })

  test('a hire has no mark and no document yet; the onboarding’s report gives it the folder’s commit, or no mark where git names none', () => {
    expect(hiredMarks()).toEqual({ seen: [], hired: true })
    expect(onboardedMarks(hiredMarks(), M1)).toEqual({ seen: [M1] })
    expect(onboardedMarks(hiredMarks(), undefined)).toEqual({ seen: [] })
    expect(onboardedMarks(undefined, M1)).toEqual({ seen: [M1] })
    // A member that reports its onboarding a second time keeps what it has.
    expect(onboardedMarks({ synced: S, seen: [M1] }, M2)).toEqual({ synced: S, seen: [M1, M2] })
    // Read back from the books: only a record with no mark can be a hire's.
    expect(coreMarksOf({ seen: [], hired: true })).toEqual({ seen: [], hired: true })
    expect(coreMarksOf({ seen: [M1], hired: true })).toEqual({ seen: [M1] })
    expect(coreMarksOf({ seen: [], hired: 'yes' })).toEqual({ seen: [] })
  })

  test('`synced` moves: a `seen` commit equal to the new one leaves, and so does the one whose part was the same', () => {
    expect(moveSynced({ synced: S, seen: [M1, T, M2] }, T, M1)).toEqual({ synced: T, seen: [M2] })
    expect(moveSynced({ seen: [M1] }, T)).toEqual({ synced: T, seen: [M1] })
  })

  test('a mark git does not name is noted with the time, left out of the questions, and leaves when a day has passed', () => {
    const first = namedMarks({ synced: S, seen: [M1, DEAD] }, [S, M1], AT)

    expect(first).toEqual({ marks: { synced: S, seen: [M1, DEAD], unnamed: { [DEAD]: AT } }, known: [S, M1] })

    const later = namedMarks(first.marks, [S, M1], AT + UNNAMED_MS - 1)

    expect(later.marks.seen).toEqual([M1, DEAD])
    expect(later.marks.unnamed).toEqual({ [DEAD]: AT })
    expect(namedMarks(later.marks, [S, M1], AT + UNNAMED_MS)).toEqual({ marks: { synced: S, seen: [M1] }, known: [S, M1] })
  })

  test('a mark git names again is no longer noted; `synced` leaves the same way after a day', () => {
    expect(namedMarks({ seen: [M1], unnamed: { [M1]: AT } }, [M1], AT + MINUTE)).toEqual({ marks: { seen: [M1] }, known: [M1] })
    expect(namedMarks({ synced: DEAD, seen: [M1], unnamed: { [DEAD]: AT } }, [M1], AT + UNNAMED_MS)).toEqual({ marks: { seen: [M1] }, known: [M1] })
  })

  test('marks another mark holds leave `seen`; `synced` stays whatever git names, and so does a commit that was not asked about', () => {
    expect(keepIndependent({ synced: S, seen: [M1, M2, DEAD] }, [S, M1, M2], [M2])).toEqual({ synced: S, seen: [M2, DEAD] })
    expect(keepIndependent({ synced: S, seen: [S, M1] }, [S, M1], [S, M1])).toEqual({ synced: S, seen: [M1] })
  })

  test('the commit a mail names as last checked: `synced`, without it the newest `seen`, none with no mark', () => {
    expect(lastChecked({ synced: S, seen: [M1] })).toBe(S)
    expect(lastChecked({ seen: [M1, M2] })).toBe(M2)
    expect(lastChecked({ seen: [] })).toBeUndefined()
    expect(lastChecked(undefined)).toBeUndefined()
  })

  test('read from a file as a stranger’s text: only commits, eight at most, a time for each unnamed mark that is there', () => {
    expect(coreMarksOf({ synced: S, seen: [M1, 'x', 7, M2], unnamed: { [M1]: AT, [DEAD]: AT, [M2]: 'soon' }, cut: { branch: 'crew/payments/W-3', base: 'main' }, more: 1 })).toEqual({ synced: S, seen: [M1, M2], unnamed: { [M1]: AT }, cut: { branch: 'crew/payments/W-3', base: 'main' } })
    expect(coreMarksOf({ synced: 'main', seen: 'none' })).toEqual({ seen: [] })
    expect(coreMarksOf({ seen: [S], cut: { branch: 'a\nb', base: 'main' } })).toEqual({ seen: [S] })
    expect(coreMarksOf(undefined)).toBeUndefined()
    expect(coreMarksOf([S])).toBeUndefined()
    expect(coreMarksOf({ seen: Array.from({ length: 12 }, (_, at) => at.toString(16).repeat(40)) })?.seen.length).toBe(SEEN_MOST)
  })
})

describe('the questions to git, word for word', () => {
  test('each question is the words the rules name', () => {
    expect(knownWords([S, M1])).toEqual(['rev-list', '--no-walk', '--ignore-missing', S, M1])
    expect(countWords([T], [S, M1], '')).toEqual(['rev-list', '--count', '--no-merges', T, '--not', S, M1, '--', ':/'])
    expect(countWords([T, B], [S, F], 'services/pay ments', true)).toEqual(['rev-list', '--count', '--no-merges', '--full-history', T, B, '--not', S, F, '--', ':(top,literal)services/pay ments'])
    expect(treeWords(T, 'services/payments')).toEqual(['rev-parse', `${T}:services/payments`])
    expect(treeWords(T, '')).toEqual(['rev-parse', `${T}^{tree}`])
    expect(heldWords(F, [S, M1])).toEqual(['rev-list', '--count', F, '--not', S, M1, '--'])
    expect(independentWords([S, M1])).toEqual(['merge-base', '--independent', S, M1])
    expect(forkWords(F, T)).toEqual(['merge-base', F, T])
    expect(pairWords(B, T)).toEqual(['rev-list', '--left-right', '--count', `${B}...${T}`])
    expect(holdsWords(T, 'HEAD')).toEqual(['merge-base', '--is-ancestor', T, 'HEAD'])
    expect(branchWords('crew/payments/W-7')).toEqual(['rev-parse', '--verify', '--quiet', 'refs/heads/crew/payments/W-7'])
    expect(HEAD_WORDS).toEqual(['rev-parse', 'HEAD'])
  })

  test('the member’s part: the whole repository, or its folder from the top and taken literally', () => {
    expect(partOf('')).toBe(':/')
    expect(partOf('services/payments')).toBe(':(top,literal)services/payments')
  })

  test('an answer counts only with exit code 0: commits a line each, one number, one object, two numbers', () => {
    expect(commitsOf(ok(`${S}\n${M1}\n`))).toEqual([S, M1])
    expect(commitsOf(ok(''))).toEqual([])
    expect(commitsOf(ok('main\n'))).toBeUndefined()
    expect(commitsOf(ended(128, "fatal: cannot change to '/code/gone': No such file or directory\n"))).toBeUndefined()
    expect(commitsOf(undefined)).toBeUndefined()
    expect(numberOf(ok('2\n'))).toBe(2)
    expect(numberOf(ok('0\n'))).toBe(0)
    expect(numberOf(ok('two\n'))).toBeUndefined()
    expect(numberOf(ended(128, `fatal: bad object ${DEAD}\n`))).toBeUndefined()
    expect(objectOf(ok(`${TREE1}\n`))).toBe(TREE1)
    // Recorded: for a path that is not in the commit git prints the word itself and ends with 128.
    expect(objectOf({ code: 128, stdout: `${T}:services/nothing\n`, stderr: "fatal: path 'services/nothing' does not exist in '…'\n" })).toBeUndefined()
    expect(pairOf(ok('0\t3\n'))).toEqual([0, 3])
    expect(pairOf(ok('3 1\n'))).toBeUndefined()
    expect(pairOf(ended(128, 'fatal: Invalid symmetric difference expression\n'))).toBeUndefined()
  })

  test('an answer that is cut off at its time is none, whatever its exit code says', () => {
    expect(numberOf({ code: 0, stdout: '2\n', stderr: '', failed: 'time' })).toBeUndefined()
    expect(yesNoOf({ code: 1, stdout: '', stderr: '', failed: 'time' })).toBeUndefined()
    expect(commitsOf({ code: 0, stdout: '', stderr: '', failed: 'start' })).toBeUndefined()
  })

  test('a question that answers by its exit code: 0 yes, 1 no, 128 with git’s words for a name it does not know, and nothing else', () => {
    expect(yesNoOf(ended(0))).toBe('yes')
    expect(yesNoOf(ended(1))).toBe('no')
    expect(yesNoOf(ended(128, `fatal: Not a valid commit name ${DEAD}\n`))).toBe('unknown')
    expect(yesNoOf(ended(128, 'fatal: Not a valid object name refs/heads/crew/pay/nope\n'))).toBe('unknown')
    expect(yesNoOf(ended(128, 'fatal: not a git repository (or any of the parent directories): .git\n'))).toBeUndefined()
    expect(yesNoOf(ended(129))).toBeUndefined()
    expect(yesNoOf(undefined)).toBeUndefined()
  })
})

describe('one look at a core', () => {
  test('with no mark nothing is asked and there is no count', async () => {
    const git = table({})
    const got = await coreLook(look({ marks: { seen: [] } }), git.ask)

    expect(git.asked).toEqual([])
    expect(got.answers).toEqual({ target: T, folder: F, base: T, marks: '|', at: AT, none: true })
    expect(got.marks).toEqual({ seen: [] })
  })

  test('the count: one question for which marks git knows, one count from them, in the owner’s repository', async () => {
    const git = table({ [knownWords([M1]).join(' ')]: ok(`${M1}\n`), [countWords([T], [M1], '').join(' ')]: ok('2\n'), [treeWords(T, '').join(' ')]: ok(`${TREE1}\n`), [treeWords(M1, '').join(' ')]: ok(`${TREE2}\n`), [heldWords(F, [M1]).join(' ')]: ok('0\n') })
    const got = await coreLook(look(), git.ask)

    expect(git.asked.slice(0, 2)).toEqual([`${SOURCE}: rev-list --no-walk --ignore-missing ${M1}`, `${SOURCE}: rev-list --count --no-merges ${T} --not ${M1} -- :/`])
    expect(got.answers).toEqual({ target: T, folder: F, base: T, marks: `|${M1}`, at: AT, count: 2 })
    expect(got.marks).toEqual({ seen: [M1] })
  })

  test('git does not say which marks it knows (a repository that is not there): no count, the marks stay, and the look is noted as failed', async () => {
    const git = table({ [knownWords([M1]).join(' ')]: ended(128, "fatal: cannot change to '/code/payments': No such file or directory\n") })
    const got = await coreLook(look(), git.ask)

    expect(git.asked.length).toBe(1)
    expect(got.marks).toEqual({ seen: [M1] })
    expect(got.answers).toEqual({ target: T, folder: F, base: T, marks: `|${M1}`, at: AT, failed: 'code' })
  })

  test('git does not come back at all: the failure is one of time', async () => {
    const got = await coreLook(look(), table({ [knownWords([M1]).join(' ')]: undefined }).ask)

    expect(got.answers.failed).toBe('time')
    expect(got.answers.count).toBeUndefined()
  })

  test('the count itself gets no answer: not known, and no other step is asked for', async () => {
    const git = table({ [knownWords([M1]).join(' ')]: ok(`${M1}\n`), [countWords([T], [M1], '').join(' ')]: ended(128, `fatal: bad object ${T}\n`), [heldWords(F, [M1]).join(' ')]: ok('0\n') })
    const got = await coreLook(look(), git.ask)

    expect(got.answers.count).toBeUndefined()
    expect(got.answers.none).toBeUndefined()
    expect(got.answers.failed).toBe('code')
  })

  test('a mark git does not name is left out of the count and noted; with no mark git names there is no count', async () => {
    const git = table({ [knownWords([S, DEAD]).join(' ')]: ok(`${S}\n`), [countWords([T], [S], 'services/payments').join(' ')]: ok('0\n'), [heldWords(F, [S]).join(' ')]: ok('0\n') })
    const got = await coreLook(look({ owns: 'services/payments', marks: { synced: S, seen: [DEAD] } }), git.ask)

    expect(git.asked[1]).toBe(`${SOURCE}: rev-list --count --no-merges ${T} --not ${S} -- :(top,literal)services/payments`)
    expect(got.marks).toEqual({ synced: S, seen: [DEAD], unnamed: { [DEAD]: AT } })
    expect(got.answers).toMatchObject({ count: 0, unnamed: true })

    const none = await coreLook(look({ marks: { seen: [DEAD] } }), table({ [knownWords([DEAD]).join(' ')]: ok('') }).ask)

    expect(none.answers).toMatchObject({ none: true })
    expect(none.answers.count).toBeUndefined()
    expect(none.answers.failed).toBeUndefined()
  })

  test('step 3: the member’s part at the target is the same as at a `seen` commit: the target becomes `synced`, the count is 0, and that commit leaves', async () => {
    const git = table({
      [knownWords([M1, M2]).join(' ')]: ok(`${M1}\n${M2}\n`),
      [countWords([T], [M1, M2], 'services/payments').join(' ')]: ok('2\n'),
      [treeWords(T, 'services/payments').join(' ')]: ok(`${TREE1}\n`),
      [treeWords(M1, 'services/payments').join(' ')]: ok(`${TREE2}\n`),
      [treeWords(M2, 'services/payments').join(' ')]: ok(`${TREE1}\n`),
      [heldWords(F, [T, M1]).join(' ')]: ok('0\n'),
      [independentWords([T, M1]).join(' ')]: ok(`${T}\n${M1}\n`),
    })
    const got = await coreLook(look({ owns: 'services/payments', marks: { seen: [M1, M2] } }), git.ask)

    expect(git.asked.slice(2, 5)).toEqual([`${SOURCE}: rev-parse ${T}:services/payments`, `${SOURCE}: rev-parse ${M1}:services/payments`, `${SOURCE}: rev-parse ${M2}:services/payments`])
    expect(got.marks).toEqual({ synced: T, seen: [M1] })
    expect(got.answers).toMatchObject({ count: 0, marks: `${T}|${M1}` })
  })

  test('step 3: a part git cannot name at a commit counts as another one', async () => {
    const git = table({ [knownWords([M1]).join(' ')]: ok(`${M1}\n`), [countWords([T], [M1], 'services/payments').join(' ')]: ok('1\n'), [treeWords(T, 'services/payments').join(' ')]: ok(`${TREE1}\n`), [heldWords(F, [M1]).join(' ')]: ok('0\n') })
    const got = await coreLook(look({ owns: 'services/payments' }), git.ask)

    expect(got.answers.count).toBe(1)
    expect(got.marks).toEqual({ seen: [M1] })

    // The part at the target has no answer either: two parts git cannot name are not "the same part".
    const blind = table({ [knownWords([M1]).join(' ')]: ok(`${M1}\n`), [countWords([T], [M1], 'services/payments').join(' ')]: ok('1\n'), [heldWords(F, [M1]).join(' ')]: ok('0\n') })
    const none = await coreLook(look({ owns: 'services/payments' }), blind.ask)

    expect(none.answers.count).toBe(1)
    expect(none.marks).toEqual({ seen: [M1] })
    // And the marks are not asked about a part the target does not name.
    expect(blind.asked.filter(words => words.includes('rev-parse'))).toEqual([`${SOURCE}: ${treeWords(T, 'services/payments').join(' ')}`])
  })

  test('step 3: the target’s commit becomes `synced` where the target holds the old one and where it does not (a target that was rewritten); with no answer nothing changes and the count is not known', async () => {
    const answers = { [knownWords([S]).join(' ')]: ok(`${S}\n`), [countWords([T], [S], '').join(' ')]: ok('4\n'), [treeWords(T, '').join(' ')]: ok(`${TREE1}\n`), [treeWords(S, '').join(' ')]: ok(`${TREE1}\n`), [heldWords(F, [S]).join(' ')]: ok('0\n'), [heldWords(F, [T]).join(' ')]: ok('0\n') }
    const asked = holdsWords(S, T).join(' ')

    for (const end of [ended(0), ended(1)]) {
      const moved = await coreLook(look({ marks: { synced: S, seen: [] } }), table({ ...answers, [asked]: end }).ask)

      expect(moved.marks).toEqual({ synced: T, seen: [] })
      expect(moved.answers).toMatchObject({ count: 0, marks: `${T}|` })
      expect(moved.answers.failed).toBeUndefined()
    }

    // Git was stopped at its time, did not start, or ended in a way that is neither yes nor no.
    for (const [end, failed] of [[{ code: -1, stdout: '', stderr: '', failed: 'time' }, 'time'], [undefined, 'time'], [ended(128, 'fatal: unable to read tree'), 'code'], [ended(2), 'code']] as const) {
      const git = table({ ...answers, [asked]: end })
      const kept = await coreLook(look({ marks: { synced: S, seen: [] } }), git.ask)

      expect(kept.marks).toEqual({ synced: S, seen: [] })
      expect(kept.answers.count).toBeUndefined()
      expect(kept.answers).toMatchObject({ marks: `${S}|`, failed })
      expect(git.asked).toContain(`${SOURCE}: ${asked}`)
    }
  })

  test('step 4: the folder’s commit joins `seen` where it takes nothing away from what the target and the local base have in the part', async () => {
    const answers = {
      [knownWords([M1]).join(' ')]: ok(`${M1}\n`),
      [countWords([T], [M1], '').join(' ')]: ok('0\n'),
      [heldWords(F, [M1]).join(' ')]: ok('1\n'),
      [countWords([T, B], [M1], '', true).join(' ')]: ok('2\n'),
      [countWords([T, B], [M1, F], '', true).join(' ')]: ok('2\n'),
      [independentWords([M1, F]).join(' ')]: ok(`${F}\n`),
    }
    const git = table(answers)
    const got = await coreLook(look({ base: B, remote: true }), git.ask)

    expect(git.asked.slice(2, 5)).toEqual([`${SOURCE}: rev-list --count ${F} --not ${M1} --`, `${SOURCE}: rev-list --count --no-merges --full-history ${T} ${B} --not ${M1} -- :/`, `${SOURCE}: rev-list --count --no-merges --full-history ${T} ${B} --not ${M1} ${F} -- :/`])
    // Step 5 then finds that the folder's commit holds the older mark.
    expect(got.marks).toEqual({ seen: [F] })
    expect(got.answers.marks).toBe(`|${F}`)

    const other = await coreLook(look({ base: B, remote: true }), table({ ...answers, [countWords([T, B], [M1, F], '', true).join(' ')]: ok('1\n') }).ask)

    expect(other.marks).toEqual({ seen: [M1] })
  })

  test('step 4 is left out while the member is busy, where a mark holds the folder’s commit, and where the local base’s commit is not known', async () => {
    const answers = { [knownWords([M1]).join(' ')]: ok(`${M1}\n`), [countWords([T], [M1], '').join(' ')]: ok('0\n') }
    const busy = table(answers)

    expect((await coreLook(look({ busy: true }), busy.ask)).answers).toMatchObject({ busy: true, count: 0 })
    expect(busy.asked.length).toBe(2)

    const held = table({ ...answers, [heldWords(F, [M1]).join(' ')]: ok('0\n') })

    expect((await coreLook(look(), held.ask)).marks).toEqual({ seen: [M1] })
    expect(held.asked.length).toBe(3)

    const blind = table(answers)
    const { base: _, ...rest } = look()

    await coreLook(rest, blind.ask)
    expect(blind.asked.length).toBe(2)

    const own = table({ [knownWords([F]).join(' ')]: ok(`${F}\n`), [countWords([T], [F], '').join(' ')]: ok('0\n') })

    await coreLook(look({ marks: { seen: [F] } }), own.ask)
    expect(own.asked.length).toBe(2)
  })

  test('step 5: `seen` commits another mark holds leave; with one mark nothing is asked; no answer leaves all', async () => {
    const answers = { [knownWords([S, M1, M2]).join(' ')]: ok(`${S}\n${M1}\n${M2}\n`), [countWords([T], [S, M1, M2], '').join(' ')]: ok('0\n') }
    const got = await coreLook(look({ busy: true, marks: { synced: S, seen: [M1, M2] } }), table({ ...answers, [independentWords([S, M1, M2]).join(' ')]: ok(`${M2}\n`) }).ask)

    expect(got.marks).toEqual({ synced: S, seen: [M2] })

    const unanswered = await coreLook(look({ busy: true, marks: { synced: S, seen: [M1, M2] } }), table(answers).ask)

    expect(unanswered.marks).toEqual({ synced: S, seen: [M1, M2] })
    expect(unanswered.answers.failed).toBeUndefined()
  })

  test('step 6: with a count of 0 and a branch that is behind, the trees where the two part and at the target say whether a merge would change a file', async () => {
    const answers = { [knownWords([F]).join(' ')]: ok(`${F}\n`), [countWords([T], [F], 'services/payments').join(' ')]: ok('0\n'), [forkWords(F, T).join(' ')]: ok(`${B}\n`), [treeWords(B, '').join(' ')]: ok(`${TREE1}\n`) }
    const changes = table({ ...answers, [treeWords(T, '').join(' ')]: ok(`${TREE2}\n`) })
    const input = look({ owns: 'services/payments', marks: { seen: [F] }, behind: 3 })

    expect((await coreLook(input, changes.ask)).answers).toMatchObject({ count: 0, file: true })
    expect(changes.asked.slice(2)).toEqual([`${SOURCE}: merge-base ${F} ${T}`, `${SOURCE}: rev-parse ${B}^{tree}`, `${SOURCE}: rev-parse ${T}^{tree}`, `${SOURCE}: rev-parse ${F}^{tree}`])
    // The folder's files are another set than the target's: a merge would change one.
    expect((await coreLook(input, table({ ...answers, [treeWords(T, '').join(' ')]: ok(`${TREE2}\n`), [treeWords(F, '').join(' ')]: ok(`${TREE3}\n`) }).ask)).answers.file).toBe(true)

    // The member's own work was merged as one new commit (a squash) or as copies of its commits (a rebase) and nothing
    // else moved: the target's files are the folder's own, and a merge would change none. Nothing is asked about the
    // folder where the target's files are those of the commit the two parted at.
    const squashed = table({ ...answers, [treeWords(T, '').join(' ')]: ok(`${TREE2}\n`), [treeWords(F, '').join(' ')]: ok(`${TREE2}\n`) })

    expect((await coreLook(input, squashed.ask)).answers).toMatchObject({ count: 0, file: false })

    const same = table({ ...answers, [treeWords(T, '').join(' ')]: ok(`${TREE1}\n`) })

    await coreLook(input, same.ask)
    expect(same.asked.slice(2)).toEqual([`${SOURCE}: merge-base ${F} ${T}`, `${SOURCE}: rev-parse ${B}^{tree}`, `${SOURCE}: rev-parse ${T}^{tree}`])
    expect((await coreLook(input, table({ ...answers, [treeWords(T, '').join(' ')]: ok(`${TREE1}\n`) }).ask)).answers.file).toBe(false)
    expect((await coreLook(input, table(answers).ask)).answers.file).toBeUndefined()

    const level = table(answers)

    expect((await coreLook({ ...input, behind: 0 }, level.ask)).answers.file).toBeUndefined()
    expect(level.asked.length).toBe(2)
  })

  test('step 7: where the base follows a branch of a remote, one question for the pair; none where the two are one commit, and none for a local target', async () => {
    const git = table({ [pairWords(B, T).join(' ')]: ok('1\t3\n') })

    expect((await coreLook(look({ marks: { seen: [] }, base: B, remote: true }), git.ask)).answers).toEqual({ target: T, folder: F, base: B, marks: '|', at: AT, none: true, pair: [1, 3] })
    expect(git.asked).toEqual([`${SOURCE}: rev-list --left-right --count ${B}...${T}`])

    const same = table({})

    expect((await coreLook(look({ marks: { seen: [] }, base: T, remote: true }), same.ask)).answers.pair).toEqual([0, 0])
    expect(same.asked).toEqual([])
    expect((await coreLook(look({ marks: { seen: [] }, base: T, remote: false }), same.ask)).answers.pair).toBeUndefined()
  })

  test('answers are those of a look only while its commits, its marks and whether the member is busy are the same', () => {
    const kept: CoreAnswers = { target: T, folder: F, base: B, marks: `|${M1}`, at: AT, count: 0 }
    const input = { target: T, folder: F, base: B, marks: { seen: [M1] }, busy: false }

    expect(sameLook(kept, input)).toBe(true)
    expect(sameLook(kept, { ...input, target: S })).toBe(false)
    expect(sameLook(kept, { ...input, folder: S })).toBe(false)
    expect(sameLook(kept, { ...input, base: S })).toBe(false)
    expect(sameLook(kept, { ...input, marks: { seen: [M1, M2] } })).toBe(false)
    expect(sameLook(kept, { ...input, busy: true })).toBe(false)
    expect(sameLook(undefined, input)).toBe(false)
  })

  test('answers read from a file as a stranger’s text: the commits must be commits, a number a whole one', () => {
    expect(coreAnswersOf({ target: T, folder: F, base: B, marks: `|${M1}`, at: AT, count: 2, file: true, pair: [1, 3], busy: true, more: 1 })).toEqual({ target: T, folder: F, base: B, marks: `|${M1}`, busy: true, at: AT, count: 2, file: true, pair: [1, 3] })
    expect(coreAnswersOf({ target: 'main', folder: F, marks: '' })).toBeUndefined()
    expect(coreAnswersOf({ target: T, folder: F, marks: '', count: -1, pair: [1], failed: 'x' })).toEqual({ target: T, folder: F, marks: '', at: 0 })
    expect(coreAnswersOf(null)).toBeUndefined()
  })
})

describe('the record of an open sync', () => {
  test('ordered, sent with the commit and the branch, ended with the last line the run wrote last; sent becomes ordered again without them', () => {
    const order = orderedSync('now', AT)
    const sent = sentSync(order, { commit: T, branch: 'crew/payments/W-3', target: 'origin/main' })

    expect(order).toEqual({ state: 'ordered', how: 'now', at: AT })
    expect(sent).toEqual({ state: 'sent', how: 'now', at: AT, commit: T, branch: 'crew/payments/W-3', target: 'origin/main' })
    // The last line the run wrote is kept: the sync's text asks the member to say there why a merge could not be done.
    expect(endedSync(sent, '\nMerged, and corrected section 2.\nThe merge had conflicts in api.go; I took it back.\n\n')).toEqual({ ...sent, state: 'ended', said: 'The merge had conflicts in api.go; I took it back.' })
    expect(endedSync(sent, 'x'.repeat(300)).said?.length).toBeLessThanOrEqual(120)
    // A final text that is the mod's own says nothing of the sync.
    expect(endedSync(sent, 'Done.').said).toBe('')
    expect(againSync(sent)).toEqual(order)
    // One yes to `now` buys one run: after a run that may have been paid for, the order rides the next mail.
    expect(againSync(sent, true)).toEqual({ state: 'ordered', how: 'mail', at: AT })
    expect(againSync(sentSync(orderedSync('mail', AT), { commit: T, branch: 'b', target: 't' }))).toEqual({ state: 'ordered', how: 'mail', at: AT })
  })

  test('read from the books as a stranger’s text: a record that names no commit is an order again', () => {
    expect(coreSyncOf({ state: 'sent', how: 'mail', at: AT, commit: T, branch: 'crew/payments/W-3', target: 'origin/main', more: 1 })).toEqual({ state: 'sent', how: 'mail', at: AT, commit: T, branch: 'crew/payments/W-3', target: 'origin/main' })
    expect(coreSyncOf({ state: 'ended', how: 'now', at: AT, commit: T, branch: 'b', target: 't', said: 'done\nmore' })).toEqual({ state: 'ended', how: 'now', at: AT, commit: T, branch: 'b', target: 't', said: 'done' })
    expect(coreSyncOf({ state: 'sent', how: 'now', at: AT, commit: 'main', branch: 'b', target: 't' })).toEqual({ state: 'ordered', how: 'now', at: AT })
    // Only the word `now` starts a run of its own: a record whose `how` is missing or is another word rides the next mail.
    expect(coreSyncOf({ state: 'ordered' })).toEqual({ state: 'ordered', how: 'mail', at: 0 })
    expect(coreSyncOf({ state: 'ordered', how: 'NOW', at: AT })).toEqual({ state: 'ordered', how: 'mail', at: AT })
    expect(coreSyncOf({ state: 'sent', how: 1, at: AT, commit: 'main', branch: 'b', target: 't' })).toEqual({ state: 'ordered', how: 'mail', at: AT })
    expect(coreSyncOf({ state: 'ordered', how: 'now', at: AT })).toEqual({ state: 'ordered', how: 'now', at: AT })
    expect(coreSyncOf({ state: 'over' })).toBeUndefined()
    expect(coreSyncOf('ordered')).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------------------------
// One member's case
// ---------------------------------------------------------------------------------------------------------------

type World = { crew: CrewFile; host: HostFile; runtime: Runtime; member: Member }

/**
 * A member `payments` that works in a copy on its own branch `crew/payments/W-3`; its base is the branch `main`,
 * which follows `origin/main`, fetched at `AT`; its onboarding was reported, its core has one `seen` mark, and the last look counted
 * 2 commits in its part and found the branch 3 behind.
 */
function world(change?: (w: World) => void): PlanInput {
  const made = addMember(newCrew('shop', 'mmmmmmmm-0000-4000-8000-000000000000', 0), { name: 'payments', kind: 'service', root: SOURCE, office: OFFICE, protect: [], home: '/home/b', sessionId: 'pppppppp-0000-4000-8000-000000000000', now: 0, source: SOURCE, owns: '', base: 'main' })

  if ('error' in made) throw new Error(made.error)

  const crew: CrewFile = { ...made.crew, members: made.crew.members.map(member => ({ ...member, started: true })) }
  const host = newHost()
  const runtime: Runtime = {
    running: {},
    elsewhere: [],
    managerBusy: false,
    turnOrigin: 'boss',
    submitting: [],
    retryAt: {},
    windows: {},
    opening: {},
    compactAsked: {},
    heads: { payments: { branch: 'crew/payments/W-3', commit: '' } },
    behind: { payments: { base: 'main', follows: ORIGIN_MAIN, count: 3, shallow: false, crewAt: AT, commits: { folder: F, target: T, base: B }, core: { target: T, folder: F, base: B, marks: `|${M1}`, at: AT, count: 2 } } },
  }

  host.seats.payments = { runs: 3, costUsd: 1, tokensIn: 0, tokensOut: 0, contextTokens: 0, baseline: 0, lastRunAt: 0, attempts: 0, directorySeen: 0, lastRequestAt: 0, model: '', cacheShort: false, launchKey: '', coreMarks: { seen: [M1] } }

  const w: World = { crew, host, runtime, member: crew.members[0] as Member }

  change?.(w)

  return { now: AT + MINUTE, crew: w.crew, host: w.host, runtime: w.runtime }
}

const caseOf = (input: PlanInput, usd: number | null = null) => coreCase(input, input.crew.members[0] as Member, usd)
const facts = (w: World) => (w.runtime.behind as NonNullable<Runtime['behind']>).payments as NonNullable<NonNullable<Runtime['behind']>[string]>
const stats = (w: World) => w.host.seats.payments as NonNullable<HostFile['seats'][string]>
const answers = (w: World, over: Partial<CoreAnswers>) => void (facts(w).core = { ...(facts(w).core as CoreAnswers), ...over })

describe('the state of a core, and what its row says', () => {
  test('behind: the sign in the warning colour, the number with the target’s name, and the button `sync`', () => {
    expect(coreRow(caseOf(world()))).toEqual({
      state: 'behind',
      count: 2,
      target: 'origin/main',
      local: false,
      sign: 'core behind',
      warn: true,
      line: '2 commits behind origin/main',
      offer: 'sync',
      ask: { question: 'Sync payments? It merges origin/main into crew/payments/W-3 and corrects its core.', now: 'now', later: 'with its next mail', no: 'no' },
    })
    expect(coreRow(caseOf(world(w => answers(w, { count: 1 }))))?.line).toBe('1 commit behind origin/main')
  })

  test('a local target is named as the branch, with `(local)` in the line', () => {
    const row = coreRow(caseOf(world(w => void (facts(w).follows = LOCAL))))

    expect(row).toMatchObject({ state: 'behind', target: 'main', local: true, line: '2 commits behind main (local)' })
    expect(row?.ask?.question).toBe('Sync payments? It merges main into crew/payments/W-3 and corrects its core.')
  })

  test('up to date: no sign; `at the last fetch` for a target that was not fetched in the last 25 minutes; a button only where the branch is behind and a merge would change a file', () => {
    const level = (w: World) => {
      answers(w, { count: 0 })
      delete facts(w).count
    }

    expect(coreRow(caseOf(world(level)))).toMatchObject({ state: 'current', count: null, sign: '', warn: false, line: 'up to date', offer: null, ask: null })
    expect(coreRow(caseOf(world(w => (level(w), void (facts(w).crewAt = AT - 30 * MINUTE)))))?.line).toBe('up to date at the last fetch')
    expect(coreRow(caseOf(world(w => answers(w, { count: 0, file: true }))))).toMatchObject({ state: 'current', offer: 'sync' })
    expect(coreRow(caseOf(world(w => answers(w, { count: 0, file: false }))))).toMatchObject({ state: 'current', offer: null })
    // Whether a merge would change a file is not known: no button.
    expect(coreRow(caseOf(world(w => answers(w, { count: 0 }))))).toMatchObject({ state: 'current', offer: null })
  })

  test('never checked: `core ?` in the warning colour, with no mark in the books and where git names none of them', () => {
    expect(coreRow(caseOf(world(w => void (stats(w).coreMarks = { seen: [] }))))).toMatchObject({ state: 'unchecked', sign: 'core ?', warn: true, line: 'never checked', offer: 'sync' })

    const dead = world(w => {
      const { count: _, ...rest } = facts(w).core as CoreAnswers

      facts(w).core = { ...rest, none: true }
    })

    expect(coreRow(caseOf(dead))).toMatchObject({ state: 'unchecked', sign: 'core ?' })
  })

  test('a sync that is ordered reads `sync ordered` with the button `no sync`; one that is sent or ended reads `syncing` with no button', () => {
    expect(coreRow(caseOf(world(w => void (stats(w).coreSync = orderedSync('mail', AT)))))).toMatchObject({ state: 'ordered', sign: 'sync ordered', warn: false, line: 'sync ordered', offer: 'no sync', ask: null })

    const sent = sentSync(orderedSync('now', AT), { commit: T, branch: 'crew/payments/W-3', target: 'origin/main' })

    expect(coreRow(caseOf(world(w => void (stats(w).coreSync = sent))))).toMatchObject({ state: 'syncing', sign: 'syncing', line: 'syncing', offer: null })
    expect(coreRow(caseOf(world(w => void (stats(w).coreSync = endedSync(sent, 'ok')))))).toMatchObject({ state: 'syncing', offer: null })
    // A paused seat with a sync ordered still reads `sync ordered`.
    expect(coreRow(caseOf(world(w => ((w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, paused: true })) }), void (stats(w).coreSync = orderedSync('mail', AT))))))?.sign).toBe('sync ordered')
  })

  test('git did not answer the count: `not known`, no sign and no button', () => {
    const input = world(w => {
      const { count: _, ...rest } = facts(w).core as CoreAnswers

      facts(w).core = { ...rest, failed: 'time' }
    })

    expect(coreRow(caseOf(input))).toMatchObject({ state: 'unknown', sign: '', line: 'not known', offer: null })
  })

  test('a question that only waits its turn shows nothing: answers of other commits or other marks, and marks that are not in the books yet', () => {
    expect(coreRow(caseOf(world(w => void (facts(w).commits = { folder: S, target: T }))))).toBeNull()
    expect(coreRow(caseOf(world(w => void (stats(w).coreMarks = { seen: [M1, M2] }))))).toBeNull()
    expect(coreRow(caseOf(world(w => void delete stats(w).coreMarks)))).toBeNull()
    expect(coreRow(caseOf(world(w => void delete facts(w).core)))).toBeNull()
  })

  test('no line at all: a custom member, a member without a copy, without a base, with a base that is no branch here, and one whose onboarding is not reported', () => {
    const member = (over: Partial<Member>) => (w: World) => void (w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, ...over })) })

    expect(coreState(caseOf(world(member({ kind: 'custom' }))))).toBeNull()
    expect(coreState(caseOf(world(w => void (w.crew = { ...w.crew, members: w.crew.members.map(({ worktree: _, ...one }) => one) }))))).toBeNull()
    expect(coreState(caseOf(world(member({ base: '' }))))).toBeNull()
    expect(coreState(caseOf(world(w => void (facts(w).follows = { kind: 'missing' }))))).toBeNull()
    expect(coreState(caseOf(world(w => void w.host.onboardPending.push('payments'))))).toBeNull()
    // A hire whose onboarding was reported with another word than done: no order waits, and there is no document.
    expect(coreState(caseOf(world(w => void (stats(w).coreMarks = hiredMarks()))))).toBeNull()
    expect(coreRefusal(caseOf(world(w => void (stats(w).coreMarks = hiredMarks()))), 'now')).toBe('payments has no service document yet')
    // A member that never ran (it was written into the roster by hand) was not onboarded. One whose conversation
    // was cleared has not started yet either, and was: its core is judged as before.
    expect(coreState(caseOf(world(w => (member({ started: false })(w), void (stats(w).runs = 0)))))).toBeNull()
    expect(coreState(caseOf(world(member({ started: false }))))).toBe('behind')
    expect(coreState(caseOf(world(w => void delete w.runtime.behind)))).toBeNull()
  })

  test('after a change of the base the core reads `core ?`, and no sync is offered while the folder still stands on the branch it stood on then', () => {
    const cut = (branch: string) => (w: World) => void (stats(w).coreMarks = noMarks({ branch, base: 'release/2.5' }))

    expect(coreRow(caseOf(world(cut('crew/payments/W-3'))))).toMatchObject({ state: 'unchecked', sign: 'core ?', offer: null, ask: null })
    expect(coreRow(caseOf(world(cut('crew/payments/W-2'))))).toMatchObject({ state: 'unchecked', offer: 'sync' })
  })

  test('the facts of another base than the member has now say nothing', () => {
    expect(coreRow(caseOf(world(w => void (facts(w).base = 'release/2.5'))))).toBeNull()
  })
})

describe('the question of the button `sync`', () => {
  test('where the branch is not behind it corrects the core alone', () => {
    expect(syncQuestion(caseOf(world(w => void (facts(w).count = 0))))).toBe('Sync payments? It corrects its core for origin/main.')
  })

  test('a target that was not fetched in the last 25 minutes is named with when it was: a time of today, days, or never', () => {
    expect(syncQuestion(caseOf(world(w => void (facts(w).crewAt = AT - 3 * 24 * 60 * MINUTE))))).toBe('Sync payments? It merges origin/main (fetched 3 d ago) into crew/payments/W-3 and corrects its core.')
    expect(syncQuestion(caseOf(world(w => void delete facts(w).crewAt)))).toBe('Sync payments? It merges origin/main (never fetched) into crew/payments/W-3 and corrects its core.')
    expect(syncQuestion(caseOf(world(w => void (facts(w).crewAt = AT - 30 * MINUTE))))).toBe('Sync payments? It merges origin/main (fetched 09:20) into crew/payments/W-3 and corrects its core.')
  })

  test('the answers: `now` with the price where the row knows one, `with its next mail`, `no`', () => {
    expect(nowAnswer(null)).toBe('now')
    expect(nowAnswer(3.68)).toBe('now · from ~$3.68')
    expect(SYNC_LATER).toBe('with its next mail')
    expect(SYNC_NO).toBe('no')
    expect(coreRow(caseOf(world(), 3.68))?.ask?.now).toBe('now · from ~$3.68')
  })

  test('where no run can start now the answer `now` is left out and the question ends with the reason', () => {
    const paused = coreRow(caseOf(world(w => void (w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, paused: true })) }))))

    expect(paused?.ask).toEqual({ question: 'Sync payments? It merges origin/main into crew/payments/W-3 and corrects its core. It is paused: the sync rides its next mail.', now: null, later: 'with its next mail', no: 'no' })
    expect(coreRow(caseOf(world(w => void (stats(w).hold = 'boom'))))?.ask?.question).toEndWith('It is in error: the sync rides its next mail.')
    expect(coreRow(caseOf(world(w => void (w.runtime.windows.payments = 'open'))))?.ask).toMatchObject({ now: null })
    expect(coreRow(caseOf(world(w => void (w.runtime.windows.payments = 'open'))))?.ask?.question).toEndWith('Its window is open: the sync rides its next mail.')
    expect(coreRow(caseOf(world(w => void (w.runtime.elsewhere = ['payments']))))?.ask?.question).toEndWith('It is open in another terminal: the sync rides its next mail.')
  })
})

describe('what `/crew sync <name>` refuses before any question, word for word', () => {
  const member = (over: Partial<Member>) => (w: World) => void (w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, ...over })) })
  const now = (change?: (w: World) => void) => coreRefusal(caseOf(world(change)), 'now')
  const later = (change?: (w: World) => void) => coreRefusal(caseOf(world(change)), 'mail')

  test('a core that is behind is not refused, now or with the next mail; nor is a member that is working, nor an old fetch', () => {
    expect(now()).toBeUndefined()
    expect(later()).toBeUndefined()
    expect(now(w => void (w.runtime.running.payments = { startedAt: AT, activity: '', compact: false, batch: [] }))).toBeUndefined()
    expect(now(w => void (facts(w).crewAt = AT - 3 * 24 * 60 * MINUTE))).toBeUndefined()
  })

  test('no copy, a custom member, no base', () => {
    expect(now(w => void (w.crew = { ...w.crew, members: w.crew.members.map(({ worktree: _, ...one }) => one) }))).toBe('payments has no copy')
    expect(now(member({ kind: 'custom' }))).toBe('payments has no core')
    expect(now(member({ base: '' }))).toBe('payments has no base: /crew set payments base=<branch>')
  })

  test('a base that is no branch here, and a target that is gone on its remote', () => {
    expect(now(w => ((w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, base: 'release/2.5' })) }), (facts(w).base = 'release/2.5'), void (facts(w).follows = { kind: 'missing' })))).toBe('payments: base release/2.5 is not a branch here')

    const gone = (w: World) => {
      w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, base: 'release/2.5' })) }
      facts(w).base = 'release/2.5'
      facts(w).follows = { kind: 'remote', upstream: 'refs/remotes/origin/release/2.5', remote: 'origin', remoteRef: 'refs/heads/release/2.5', short: 'origin/release/2.5' }
      facts(w).last = { end: 'gone', at: AT }
    }

    expect(now(gone)).toBe('payments: release/2.5 is gone on origin')
    expect(later(gone)).toBe('payments: release/2.5 is gone on origin')
  })

  test('an onboarding that is not reported, a folder on no branch of the member’s own', () => {
    expect(now(w => void w.host.onboardPending.push('payments'))).toBe('payments has no service document yet')
    expect(now(w => void ((w.runtime.heads as NonNullable<Runtime['heads']>).payments = { branch: 'main', commit: '' }))).toBe('payments stands on main, not on a branch of its own')
    expect(now(w => void ((w.runtime.heads as NonNullable<Runtime['heads']>).payments = { branch: '', commit: 'abc1234' }))).toBe('payments stands on no branch')
    // The prefix alone is no branch of its own, and another member's branch is not its own.
    expect(now(w => void ((w.runtime.heads as NonNullable<Runtime['heads']>).payments = { branch: 'crew/orders/W-3', commit: '' }))).toBe('payments stands on crew/orders/W-3, not on a branch of its own')
  })

  test('after a change of the base, while the folder still stands on the branch it stood on then', () => {
    const input = world(w => {
      w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, base: 'release/2.6' })) }
      facts(w).base = 'release/2.6'
      stats(w).coreMarks = noMarks({ branch: 'crew/payments/W-3', base: 'release/2.5' })
    })

    expect(coreRefusal(caseOf(input), 'now')).toBe('payments: its branch was cut from release/2.5; its next order starts from release/2.6')
    expect(doneRefusal(caseOf(input))).toBe('payments: its branch was cut from release/2.5; its next order starts from release/2.6')
  })

  test('a sync that is open: ordered, and running', () => {
    expect(now(w => void (stats(w).coreSync = orderedSync('mail', AT)))).toBe('payments: a sync is already ordered · /crew sync payments off takes it back')
    expect(later(w => void (stats(w).coreSync = sentSync(orderedSync('mail', AT), { commit: T, branch: 'b', target: 't' })))).toBe('payments is syncing now')
    expect(now(w => void (stats(w).coreSync = endedSync(sentSync(orderedSync('mail', AT), { commit: T, branch: 'b', target: 't' }), '')))).toBe('payments is syncing now')
  })

  test('nothing to do: with the time of the last fetch, plain for a local target, and where the branch is behind and a merge would change no file', () => {
    const level = (w: World) => {
      answers(w, { count: 0 })
      facts(w).count = 0
    }

    expect(now(level)).toBe('payments: nothing to sync · origin/main fetched 09:50')
    expect(now(w => (level(w), void (facts(w).follows = LOCAL)))).toBe('payments: nothing to sync')
    expect(now(w => answers(w, { count: 0, file: false }))).toBe('payments: nothing to sync · origin/main has no file its branch lacks')
    expect(now(w => (level(w), void (facts(w).crewAt = AT - 3 * 24 * 60 * MINUTE)))).toBe('payments: nothing to sync · origin/main fetched 3 d ago')
    expect(now(w => (level(w), void delete facts(w).crewAt))).toBe('payments: nothing to sync · origin/main never fetched')
  })

  test('git did not answer the count, or has not been asked yet', () => {
    const blind = (w: World) => {
      const { count: _, ...rest } = facts(w).core as CoreAnswers

      facts(w).core = { ...rest, failed: 'time' }
    }

    expect(now(blind)).toBe('payments: git does not answer about its core')
    expect(later(w => void delete facts(w).core)).toBe('payments: git does not answer about its core')
    expect(now(w => answers(w, { count: 0 }))).toBe('payments: git does not answer about its core')
  })

  test('for now only, a member that cannot run: the office’s own words for the state, and the way with the next mail', () => {
    const paused = member({ paused: true })

    expect(now(paused)).toBe('payments is paused · /crew sync payments later rides its next mail')
    expect(later(paused)).toBeUndefined()
    expect(now(w => void (stats(w).hold = 'copy gone: /x\nmore'))).toBe('payments cannot run: copy gone: /x · /crew sync payments later rides its next mail')

    const limited = (w: World) => {
      w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, settings: { ...one.settings, limit: 5 } })) }
      w.host.spend = { month: '2026-11', seats: { payments: 5 } }
    }

    expect(now(limited)).toBe('payments: limit reached ($5.00). Raise it: /crew limit payments <usd> · /crew sync payments later rides its next mail')
    expect(later(limited)).toBeUndefined()
  })

  test('for now only, a window or a session in a terminal that is open', () => {
    expect(now(w => void (w.runtime.windows.payments = 'open'))).toBe('payments: its window is open: close it, then sync. Or tell it there, then /crew sync payments done')
    expect(now(w => void (w.runtime.elsewhere = ['payments']))).toBe('payments: its window is open: close it, then sync. Or tell it there, then /crew sync payments done')
    expect(later(w => void (w.runtime.windows.payments = 'open'))).toBeUndefined()
  })
})

describe('the answers of `/crew sync`', () => {
  test('ordered for now with the price, for a member that is working, and for its next mail', () => {
    expect(orderedAnswer(caseOf(world(), 3.68), 'now')).toBe('payments: sync ordered · from ~$3.68')
    expect(orderedAnswer(caseOf(world()), 'now')).toBe('payments: sync ordered')
    expect(orderedAnswer(caseOf(world(w => void (w.runtime.running.payments = { startedAt: AT, activity: '', compact: false, batch: [] }))), 'now')).toBe('payments: syncs when its run ends')
    expect(orderedAnswer(caseOf(world()), 'mail')).toBe('payments: sync ordered for its next mail')
  })

  test('`off`: nothing ordered, taken back, and a sync that runs', () => {
    const sent = sentSync(orderedSync('now', AT), { commit: T, branch: 'b', target: 't' })

    expect(offAnswer('payments', undefined)).toEqual({ text: 'payments: no sync is ordered', goes: false })
    expect(offAnswer('payments', orderedSync('now', AT))).toEqual({ text: 'payments: sync taken back', goes: true })
    expect(offAnswer('payments', sent)).toEqual({ text: 'payments is syncing now: stop its run first', goes: false })
    expect(offAnswer('payments', endedSync(sent, ''))).toEqual({ text: 'payments: sync taken back', goes: true })
  })

  test('`done`: refused for a sync that runs and for a member that is working; its answers name the target and the commit', () => {
    expect(doneRefusal(caseOf(world()))).toBeUndefined()
    expect(doneRefusal(caseOf(world(w => void (stats(w).coreSync = orderedSync('now', AT)))))).toBeUndefined()
    expect(doneRefusal(caseOf(world(w => void (stats(w).coreSync = sentSync(orderedSync('now', AT), { commit: T, branch: 'b', target: 't' })))))).toBe('payments is syncing now')
    expect(doneRefusal(caseOf(world(w => void (w.runtime.running.payments = { startedAt: AT, activity: '', compact: false, batch: [] }))))).toBe('payments is working: say done when its run has ended')
    expect(doneRefusal(caseOf(world(w => void w.host.onboardPending.push('payments'))))).toBe('payments has no service document yet')
    expect(doneRefusal(caseOf(world(w => void delete facts(w).commits)))).toBe('payments: git does not answer about its core')
    expect(doneAnswer('payments', 'origin/main', `9f8e7d6${'0'.repeat(33)}`)).toBe('payments: core checked against origin/main (9f8e7d6), on your word')
    expect(lacksAnswer('payments', 'origin/main', `9f8e7d6${'0'.repeat(33)}`)).toBe('payments: its branch lacks origin/main (9f8e7d6)')
  })

  test('the line he reads when a sync ended and the branch does not hold the commit', () => {
    const sent = sentSync(orderedSync('now', AT), { commit: `9f8e7d6${'0'.repeat(33)}`, branch: 'crew/payments/W-3', target: 'origin/main' })

    expect(notDoneLine('payments', endedSync(sent, 'The merge had conflicts in api.go; I took it back.'))).toBe('payments: sync not done: its branch lacks origin/main (9f8e7d6) · it said: The merge had conflicts in api.go; I took it back.')
    expect(notDoneLine('payments', endedSync(sent, ''))).toBe('payments: sync not done: its branch lacks origin/main (9f8e7d6)')
  })
})

describe('whether the text of a sync can be written, and the clause that starts a run for now', () => {
  test('the commit as the last look read it, the branch the folder stands on, the target’s name', () => {
    expect(coreSendable(caseOf(world()))).toEqual({ commit: T, branch: 'crew/payments/W-3', target: 'origin/main' })
  })

  test('not while the commit is not known, the target is gone, the folder is on no branch of its own, or the base change holds it back', () => {
    expect(coreSendable(caseOf(world(w => void delete facts(w).commits)))).toBeUndefined()
    expect(coreSendable(caseOf(world(w => void (facts(w).last = { end: 'gone', at: AT }))))).toBeUndefined()
    expect(coreSendable(caseOf(world(w => void ((w.runtime.heads as NonNullable<Runtime['heads']>).payments = { branch: 'main', commit: '' }))))).toBeUndefined()
    expect(coreSendable(caseOf(world(w => void (stats(w).coreMarks = noMarks({ branch: 'crew/payments/W-3', base: 'release/2.5' })))))).toBeUndefined()
  })

  test('a sync ordered for now starts a run with an empty batch; one for the next mail starts none; nothing is put in a queue', () => {
    const now = world(w => void (stats(w).coreSync = orderedSync('now', AT)))

    expect(coreNow(now, 'payments')).toBe(true)
    expect(plan(now)).toEqual([{ do: 'run', seat: 'payments', batch: [], again: false, fresh: false }])
    expect(now.host.pending).toEqual({})

    const later = world(w => void (stats(w).coreSync = orderedSync('mail', AT)))

    expect(coreNow(later, 'payments')).toBe(false)
    expect(plan(later)).toEqual([])
    expect(plan(world())).toEqual([])
  })

  test('no run for now while the text cannot be written, while the member cannot run, or once the sync is sent', () => {
    expect(plan(world(w => ((stats(w).coreSync = orderedSync('now', AT)), void delete facts(w).commits)))).toEqual([])
    expect(plan(world(w => ((stats(w).coreSync = orderedSync('now', AT)), void (w.crew = { ...w.crew, members: w.crew.members.map(one => ({ ...one, paused: true })) }))))).toEqual([])
    expect(plan(world(w => ((stats(w).coreSync = orderedSync('now', AT)), void (w.runtime.windows.payments = 'open'))))).toEqual([])
    expect(plan(world(w => void (stats(w).coreSync = sentSync(orderedSync('now', AT), { commit: T, branch: 'crew/payments/W-3', target: 'origin/main' }))))).toEqual([])
  })
})

describe('the line `base` of a seat’s details', () => {
  const pair = (one: [number, number], his?: string) => (w: World) => {
    answers(w, { pair: one })
    if (his !== undefined) facts(w).hisBranch = his
  }

  test('behind, ahead, and both; the step `pull in <his folder>` only where the local base is behind and his folder has it checked out', () => {
    expect(coreBaseRow(caseOf(world(pair([0, 3], 'main'))))).toEqual({ base: 'main', target: 'origin/main', behind: 3, ahead: 0, pull: '/code/payments', line: 'main · 3 behind origin/main · pull in /code/payments' })
    expect(coreBaseRow(caseOf(world(pair([0, 3], 'feature/x'))))).toMatchObject({ pull: '', line: 'main · 3 behind origin/main' })
    expect(coreBaseRow(caseOf(world(pair([0, 3]))))).toMatchObject({ pull: '', line: 'main · 3 behind origin/main' })
    expect(coreBaseRow(caseOf(world(pair([2, 0], 'main'))))).toMatchObject({ pull: '', line: 'main · 2 ahead of origin/main' })
    expect(coreBaseRow(caseOf(world(pair([2, 3], 'main'))))?.line).toBe('main · 3 behind, 2 ahead of origin/main · pull in /code/payments')
  })

  test('no line where the two do not differ, where git gave no pair, and for a local target', () => {
    expect(coreBaseRow(caseOf(world(pair([0, 0]))))).toBeNull()
    expect(coreBaseRow(caseOf(world()))).toBeNull()
    // The pair was asked for one commit of his local base: where that base stands on another commit now (or is
    // not read), it says nothing, while the count of the same look still holds.
    expect(coreBaseRow(caseOf(world(w => (pair([0, 3], 'main')(w), void (facts(w).commits = { folder: F, target: T, base: M2 })))))).toBeNull()
    expect(coreBaseRow(caseOf(world(w => (pair([0, 3], 'main')(w), void (facts(w).commits = { folder: F, target: T })))))).toBeNull()
    expect(coreRow(caseOf(world(w => (pair([0, 3], 'main')(w), void (facts(w).commits = { folder: F, target: T, base: M2 })))))).toMatchObject({ state: 'behind', count: 2 })
    expect(coreBaseRow(caseOf(world(w => (pair([0, 3])(w), void (facts(w).follows = LOCAL)))))).toBeNull()
  })
})

describe('the texts a member reads', () => {
  const C = '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432'
  const K = '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d'
  const DOC = 'C:\\crew\\shop\\members\\payments\\SERVICE.md'

  test('a sync in a mail with no order whose branch is still to be made, word for word', () => {
    expect(syncMailText('first', { target: 'origin/main', commit: C, doc: DOC, marks: { synced: K, seen: [M1] } })).toBe(
      [
        '[crew] The boss asks for a sync. Do this first.',
        `origin/main, which your work is cut from, is at commit ${C}. Merge it into the branch you are on: git merge ${C}. Do not rebase and do not fetch: the commit is already here. If the merge cannot be done, take it back (git merge --abort) and say why in the last line you write.`,
        `Then correct your service document (${DOC}) where it no longer holds. It was last checked against commit ${K}.`,
      ].join('\n'),
    )
  })

  test('a sync in a mail that carries an order whose branch is still to be made, word for word', () => {
    expect(syncMailText('branch', { target: 'origin/main', commit: C, doc: DOC, marks: { seen: [M1, K] } })).toBe(
      ['[crew] The boss asks for a sync. Do this when you have made the branch of your order.', `That branch holds commit ${C} of origin/main, which your work is cut from. Correct your service document (${DOC}) where it no longer holds. It was last checked against commit ${K}.`].join('\n'),
    )
  })

  test('with no mark the last sentence is left out; every line stands at column zero', () => {
    const text = syncMailText('first', { target: 'main', commit: C, doc: DOC, marks: { seen: [] } })

    expect(text).toEndWith(`Then correct your service document (${DOC}) where it no longer holds.`)
    expect(text.split('\n').every(line => /^\S/.test(line))).toBe(true)
    expect(syncMailText('branch', { target: 'main', commit: C, doc: DOC, marks: undefined })).toEndWith('where it no longer holds.')
  })

  test('the line that follows an order whose branch does not exist yet, word for word, by what only the local base has', () => {
    expect(branchLine({ branch: 'crew/payments/W-7', base: 'main', commit: C, pair: [0, 2] })).toBe(`[crew] If crew/payments/W-7 does not exist yet, make it from this commit and not from main: git switch -c crew/payments/W-7 ${C}`)
    expect(branchLine({ branch: 'crew/payments/W-7', base: 'main', commit: C, pair: [1, 2] })).toBe(`[crew] If crew/payments/W-7 does not exist yet, make it from main and then merge this commit into it: git switch -c crew/payments/W-7 main, then git merge ${C}`)
    expect(branchLine({ branch: 'crew/payments/W-7', base: 'main', commit: C, pair: [3, 0] })).toBeUndefined()
    expect(branchLine({ branch: 'crew/payments/W-7', base: 'main', commit: 'main', pair: [0, 2] })).toBeUndefined()
  })

  const order = (id: string, work: string | undefined): Envelope => ({ id, n: 1, ts: AT, from: 'manager', to: 'payments', kind: 'order', ...(work === undefined ? {} : { work }), text: 'Build it.' })
  const sent = sentSync(orderedSync('now', AT), { commit: C, branch: 'crew/payments/W-3', target: 'origin/main' })
  const base = { name: 'payments', base: 'main', doc: DOC, local: false, gone: false, marks: { synced: K, seen: [] } as CoreMarks }

  test('the orders whose branch the office can name: one of a work item, not the onboarding order, not a mail of another kind', () => {
    const batch = [order('a', 'W-7'), order('b', 'onboard'), order('c', undefined), { ...order('d', 'W-8'), kind: 'tell' as const }, order('e', 'W 9')]

    expect(branchOrders(batch).map(env => env.id)).toEqual(['a'])
  })

  test('the line follows an order only where its branch is known not to exist and the target has commits the local base lacks', () => {
    const orders = [order('a', 'W-7'), order('b', 'W-8'), order('c', 'W-9')]
    const got = coreMail({ ...base, orders, there: { a: false, b: true, c: undefined }, target: C, pair: [0, 2] })

    expect(got).toEqual({ after: { a: `[crew] If crew/payments/W-7 does not exist yet, make it from this commit and not from main: git switch -c crew/payments/W-7 ${C}` } })
    expect(coreMail({ ...base, orders, there: { a: false }, target: C, pair: [0, 0] }).after).toEqual({})
    expect(coreMail({ ...base, orders, there: { a: false }, target: C }).after).toEqual({})
    expect(coreMail({ ...base, local: true, orders, there: { a: false }, target: C, pair: [0, 2] }).after).toEqual({})
    expect(coreMail({ ...base, gone: true, orders, there: { a: false }, target: C, pair: [0, 2] }).after).toEqual({})
  })

  test('a sync that is sent with a mail: the first text with no order to make a branch for', () => {
    expect(coreMail({ ...base, orders: [], there: {}, sync: sent }).text).toStartWith('[crew] The boss asks for a sync. Do this first.')
    expect(coreMail({ ...base, orders: [order('a', 'W-7')], there: { a: true }, sync: sent }).text).toStartWith('[crew] The boss asks for a sync. Do this first.')
    // A sync that is only ordered is not in this mail.
    expect(coreMail({ ...base, orders: [], there: {}, sync: orderedSync('now', AT) }).text).toBeUndefined()
  })

  test('with an order whose branch is still to be made: the second text where the office can say the branch will hold the commit, and no text where it cannot', () => {
    const orders = [order('a', 'W-7')]
    const there = { a: false }

    // The line tells the member to make the branch from that very commit.
    expect(coreMail({ ...base, orders, there, target: C, pair: [0, 2], sync: sent }).text).toStartWith('[crew] The boss asks for a sync. Do this when you have made the branch of your order.')
    // The local base holds the target.
    expect(coreMail({ ...base, orders, there, target: C, pair: [1, 0], sync: sent }).text).toStartWith('[crew] The boss asks for a sync. Do this when you have made the branch of your order.')
    // A local target is the base itself.
    expect(coreMail({ ...base, local: true, orders, there, sync: sent }).text).toStartWith('[crew] The boss asks for a sync. Do this when you have made the branch of your order.')
    // Git gave no pair; the target moved on since the sync was sent; whether the branch exists is not known.
    expect(coreMail({ ...base, orders, there, target: C, sync: sent }).text).toBeUndefined()
    expect(coreMail({ ...base, orders, there, target: K, pair: [0, 2], sync: sent }).text).toBeUndefined()
    expect(coreMail({ ...base, orders, there: {}, target: C, pair: [0, 2], sync: sent }).text).toBeUndefined()
  })
})
