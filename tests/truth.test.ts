// The needs of src/core/remote.ts held against the real programs: for each line of tests/helpers/truth-rows.ts what
// `gh` or `az` asked its server for, turned into permissions by the two small tables here, which know nothing of that
// module's. Never less than the truth; where it is more, the line stands in a list below, so a change of either shows.

import { describe, expect, test } from 'claude-code/testing'

import type { PermissionId } from '../src/core/permissions'
import { needsOf } from '../src/core/remote'
import { knownLine } from '../src/core/shapes'
import { AZ_ASKED, GH_ASKED } from './helpers/truth-rows'

type Row = { line: string; asked: string[] }

const rowsOf = (text: string): Row[] =>
  text
    .split('\n')
    .filter(line => line.includes(' -> '))
    .map(line => line.split(' -> '))
    .map(([line = '', asked = '']) => ({ line, asked: asked.split(', ') }))
/** The words as a shell hands them over: only quotes of one kind around a text, or the other, stand in these lines. */
const words = (line: string): string[] => [...line.matchAll(/(?:'[^']*'|"[^"]*"|[^\s'"])+/g)].map(found => found[0].replace(/'([^']*)'|"([^"]*)"/g, '$1$2'))
const needs = (line: string): readonly PermissionId[] => needsOf(words(line), { own: 'crew/orders/', sure: true })?.needs ?? []

/** The first that fits. `git/refs` is a branch or a tag. */
type Needs = readonly (readonly [RegExp, readonly PermissionId[]])[]

const GH_NEEDS: Needs = [
  [/^nothing$/, []],
  [/^reads$/, ['read-remote']],
  // A header that names another method, and a path that climbs: where that ends, only the server knows.
  [/^\w+ .*(?:\.\.|\((?:GET|PUT|DELETE)\)$)|^prints the login$/, ['admin']],
  [/\(APPROVE\)$|^(?:merge|enqueue|dequeue)PullRequest$|PullRequestAutoMerge$|^dismissPullRequestReview$|pulls\/\d+\/merge\/?$|\/dismissals$/, ['merge']],
  [/^revertPullRequest$/, ['pr', 'push-any']],
  [/^createLinkedBranch$/, ['issues', 'push-any']],
  [/^(?:create|update|delete)Refs?$|^createCommitOnBranch$|^mergeBranch$|\/git\/refs|\/contents\/|\/merges$|\/merge-upstream$|\/rename$/, ['push-any']],
  [/^delete(?:Issue|Label|ProjectV2)$|IssueType$|\(public\)$|^DELETE (?:~|repos\/\w+\/\w+)\/(?:labels|milestones)\/\w+$/, ['admin']],
  [/\(pull\)$|PullRequest|ReviewThread$|^requestReviews|\/pulls(?:$|\/\d+$|\/comments\/|\/\d+\/(?:comments|reviews|requested_reviewers|update-branch))/, ['pr']],
  [/^\w+(?:Issue|Label|Discussion|ProjectV2)|IssueComment$|^addComment$|Lockable$|Assignable$|Labelable$|\/(?:issues|labels|milestones)(?:\/|$)/, ['issues']],
  [/\/actions\/(?:workflows\/[\w.]+\/dispatches|runs\/\d+\/(?:rerun|rerun-failed-jobs|cancel|force-cancel)|jobs\/\d+\/rerun)$/, ['pipelines']],
  [/\/releases(?:\/|$)|^\w+ gists/, ['publish']],
  [/./, ['admin']],
]

const AZ_NEEDS: Needs = [
  [/^nothing$/, []],
  [/^reads$/, ['read-remote']],
  [/\((?:as \w+|destroy)\)$/, ['admin']],
  [/^starts universal publish$/, ['publish']],
  [/^starts pipelineartifact publish$/, ['pipelines']],
  [/\((?:completed|abandoned autoComplete|autoComplete|bypassPolicy|vote [1-9])/, ['merge']],
  // A body that is sent as it is typed is not looked at: a vote, or the end of a pull request.
  [/^PUT \S*\/reviewers\/\w+$/, ['merge']],
  [/\/threads(?:\/|$)/i, ['pr']],
  [/^DELETE git\/repositories\/\S+$(?<!reviewers\/<id>)/, ['admin']],
  [/^(?:POST|PATCH) git\/repositories\/(?:\S+\/)?pullRequests(?:\/3)?(?: \(abandoned\))?$|\/reviewers(?:\/<id>)?(?: \(vote (?:0|-\d+)\))?$/, ['pr']],
  // The branch it checks out is marked on the server as one the user likes: no permission has a word for that.
  [/^POST git\/favorites\/refs$/, ['read-remote']],
  [/^(?:POST|PATCH) git\/(?:\S+\/)?refs$/, ['push-any']],
  [/^(?:POST|PATCH|DELETE) wit\/workItems\/|^PUT wiki\/wikis\/(?:\S+\/)?pages/, ['issues']],
  [/^(?:POST|PATCH) build\/builds(?:\/\d+)?$|^\w+ build\/builds\/\d+\/tags|^POST pipelines\/(?:\d+\/)?runs$|^PATCH policy\/evaluations|p-releaseId$/i, ['pipelines']],
  [/./, ['admin']],
]

/** What comes with a command and is no permission of its own (PROTOCOL 19): the branch of a merged pull request, the board and the work item it is tied to. */
const COMES_WITH: readonly (readonly [RegExp, RegExp])[] = [
  [/^gh (?:-\S+ )*pr .*merge/, /^DELETE \S+\/git\/refs\/heads\//],
  [/^gh pr (?:create|edit)/, /^(?:add|delete)ProjectV2Item/],
  [/^az repos pr work-item/, /^PATCH wit\/workItems/],
]

/** The words do not tell that the number is a pull request's: to GitHub it is an issue too. */
const BY_NUMBER = /^gh issue \w+ (?:\d+|--)/

const needOf = (table: Needs, { line, asked }: Row): PermissionId[] => {
  const itself = asked.filter(one => !COMES_WITH.some(([command, part]) => command.test(line) && part.test(one)))
  const all = itself.length === 0 ? (['pr'] as const) : itself.flatMap(one => table.find(([form]) => form.test(one))?.[1] ?? [])

  return [...new Set(all.map(id => (id === 'pr' && BY_NUMBER.test(line) && !line.includes('/pull/') ? 'issues' : id)))]
}

/** Known to be less, each by a decision: a word that only the server or a file can explain. */
const LESS = [
  // The id of a comment does not say where it stands.
  /updateIssueComment/,
]
/** More than the line did, each for a reason; every form is of use. */
const GH_MORE = [
  // It changes only this machine, its settings or its login, or a branch of the local copy.
  /^gh (?:auth setup-git|config set|extension upgrade|repo set-default|repo sync(?: -|$)|gist edit)/,
  // What moves a branch in a way that only who looks after a repository asks for.
  /^gh repo sync \w+\/\w+|merge-upstream|\/rename |(?:create|update|delete)Refs?\(|createCommitOnBranch|mergeBranch/,
  // A flag in front of the verb: which word is the verb is a guess.
  /^gh (?:pr|release) -(?!R)\S+(?: \S+)? \w+/,
  // What is sent stands in a file, or the text holds more than one thing to do.
  /=@|--input|query A/,
  // Forms hardly anybody types: a letter with a no behind it, a help that is none, a list that is one after all.
  / -(?:d|a)=false|--help=false|--list=false/,
  // The words name an issue beside the pull request.
  /^gh issue edit 3 https/,
  // The branch was gone, or lies in another repository.
  /^gh pr close 12 -d$/,
  // The board is not opened, but who sees it is changed.
  /--visibility|updateProjectV2\(/,
  // Of two methods each counts, and one that is empty is none that reads.
  /-X PUT -X GET|--method ''/,
  // graphql by its whole address.
  /https:\/\/api\.github\.com\/graphql/,
  /updateIssueComment/,
]
const AZ_MORE = [
  /^az devops migrations/,
  // A word from a file, a parameter that leads to another place, two resources, a deletion.
  /@f|'(?:project|repositoryId|pullRequestId)=|--resour=| --(?:http|http-method|meth) (?:DELETE|delete)/,
  // Two addresses, or the pull request itself without a look at what is sent.
  /^az rest .*(?:--uri|\/3 --body|-b |threads\/pullrequests)/,
]

const less = (table: Needs, rows: readonly Row[]): string[] =>
  rows.flatMap(row => {
    const asked = needs(row.line)
    // `admin` is what is asked where the words do not tell, so it stands for whatever they hide.
    const has = (id: PermissionId): boolean => asked.includes(id) || asked.includes('admin') || (id === 'read-remote' && asked.length > 0) || (id === 'pr' && asked.includes('merge'))
    const missing = needOf(table, row).filter(id => !has(id))

    return missing.length === 0 || LESS.some(form => form.test(row.line)) ? [] : [`${row.line} → ${asked.join() || 'nothing'}, without ${missing.join()}`]
  })
const wider = (table: Needs, rows: readonly Row[]): string[] => rows.flatMap(row => (needs(row.line).some(id => id !== 'read-remote' && !needOf(table, row).includes(id)) ? [row.line] : []))

for (const [name, text, table, more] of [
  ['gh', GH_ASKED, GH_NEEDS, GH_MORE],
  ['az', AZ_ASKED, AZ_NEEDS, AZ_MORE],
] as const) {
  describe(`${name}: what a line needs, against what the program did`, () => {
    const rows = rowsOf(text)

    test('never less', () => {
      expect(rows.length).toBeGreaterThan(250)
      expect(less(table, rows)).toEqual([])
    })

    test('more only where it is said here', () => {
      const lines = wider(table, rows)

      expect(lines.filter(line => !more.some(form => form.test(line))).map(line => `${line} → ${needs(line).join()}`)).toEqual([])
      expect(more.filter(form => !lines.some(line => form.test(line))).map(String)).toEqual([])
    })
  })
}

test('what passes without Claude Code’s own check asks for nothing but its own repository, by addresses without a way up', () => {
  const place = { cwd: '/w/orders', own: 'crew/orders/', top: (_base: string, path: string) => (path === '.' ? '/w/orders' : undefined), inside: () => true }
  const known = [...rowsOf(GH_ASKED), ...rowsOf(AZ_ASKED)].filter(({ line }) => knownLine(line, 'sh', place))

  expect(known.length).toBeGreaterThan(150)
  expect(known.filter(({ line, asked }) => asked.some(one => /\brepos\/|\.\.|^prints/.test(one)) || /[ =]@f/.test(line)).map(({ line }) => line)).toEqual([])
})
