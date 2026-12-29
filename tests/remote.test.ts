// What one command, and one tool of GitHub's or Azure DevOps' server, needs of the catalog (src/core/remote.ts): a row
// for each line of its tables, what is unknown, and what is kept of a command for the record.

import { describe, expect, test } from 'claude-code/testing'

import { flagTable, isWorded, needsOf, readFlags, toolNeeds } from '../src/core/remote'
import type { How } from '../src/core/remote'
import { AZ_ROWS, FREE, GH_ROWS, GIT_ROWS, PACKAGE_ROWS } from './helpers/remote-rows'
import { SLOW } from './helpers/slow'

const HOW: How = { own: 'crew/orders/', sure: true, mine: folder => folder === 'sub' }
const words = (line: string): string[] => line.split(' ')
const needs = (line: string | string[], how: Partial<How> = {}): readonly string[] | undefined => needsOf(typeof line === 'string' ? words(line) : line, { ...HOW, ...how })?.needs
/** Every row that is not answered with exactly its one need. */
const wrong = (rows: [string, string][]): string[] => rows.flatMap(([line, need]) => (needs(line)?.join() === need ? [] : [`${line} → ${needs(line)?.join() ?? 'nothing'}, not ${need}`]))

describe('what a command needs', () => {
  test('git push and its relatives', () => expect(wrong(GIT_ROWS)).toEqual([]))
  test('gh', () => expect(wrong(GH_ROWS)).toEqual([]))
  test('az', () => expect(wrong(AZ_ROWS)).toEqual([]))
  test('the programs that publish packages', () => expect(wrong(PACKAGE_ROWS)).toEqual([]))
  test('everything else needs nothing', () => expect(FREE.filter(line => needs(line) !== undefined)).toEqual([]))

  test('a service, a folder or a test whose name says publish or push is no publishing', () => {
    const named = [
      ...['pnpm --filter publish test', 'pnpm -F publish build', 'pnpm -C publish test', 'npm -w publish test', 'npm --workspace publish run build', 'npm --prefix publish test', 'yarn --cwd publish test', 'bun --filter publish test'],
      ...['uv --directory publish run pytest', 'poetry -C publish install', 'docker compose -p push up -d', 'docker compose --profile push up', 'docker --context push ps', 'helm -n push list'],
      ...['./gradlew :publisher:build', './gradlew :publish-service:test', './gradlew test --tests PublisherTest', './gradlew build -x publish', './gradlew help --task publish', 'mvn --projects deploy test'],
      ...['docker build --cache-from type=registry,ref=a/b:cache .', 'docker buildx build --cache-from=type=registry,ref=a/b --load .', 'docker push localhost:5000/shop', 'docker push 127.0.0.1:5001/shop:dev'],
      ...['npm publish --help', 'cargo publish --help', 'docker push --help', 'npx vsce publish --help', 'twine upload --help'],
    ]
    const publishing = [
      ...['pnpm --filter publish publish', 'npm -w publish publish', 'npm publish -w publish', 'pnpm -w publish', 'yarn --cwd x publish', 'docker compose -p push push', 'docker --context x push a/b', 'helm -n x push a oci://b'],
      ...['gradle -s publish', './gradlew -x test publish', './gradlew test --tests X :lib:publish', './gradlew -x publish :a:publish', 'mvn -C deploy', 'mvn -s settings.xml deploy', 'mvn -pl a -am deploy'],
      ...['docker buildx build --cache-from type=registry,ref=x --push .', 'docker buildx build --cache-from type=registry,ref=x -o type=registry .', 'docker buildx build --cache-to type=registry,ref=x .'],
      ...['docker push localhost:5000/x a/b', 'docker push localhost.example.com/x', 'docker push localhost:5000/$X', 'docker -H tcp://x push localhost:5000/x', 'npm publish --help false', 'npm publish --help=false', 'npm publish --tag --help', 'npm publish -- --help', 'npm publish $X --help'],
    ]

    expect(named.filter(line => needs(line) !== undefined)).toEqual([])
    expect(publishing.filter(line => needs(line)?.join() !== 'publish')).toEqual([])
  })

  test('the help of a push is no push', () => {
    expect(['git push --help', 'git push -h'].filter(line => needs(line) !== undefined)).toEqual([])
    expect(['git push origin main --help', 'git push -h origin main', 'git push $X --help'].filter(line => needs(line) === undefined)).toEqual([])
  })

  test('two needs at once', () => {
    expect(needs('gh issue develop 12')).toEqual(['issues', 'push-any'])
    for (const line of ['gh issue develop 12 --list=false', 'gh issue develop 12 --list --list=false', 'gh issue develop 12 --name --list', 'gh issue develop 12 $HOW --list']) expect([line, needs(line)]).toEqual([line, ['issues', 'push-any']])
    expect(needs('gh issue develop 12 --list', { more: true })).toEqual(['issues', 'push-any'])
    for (const line of ['gh pr revert 12', 'gh pr revert 12 --draft --title x']) expect([line, needs(line)]).toEqual([line, ['pr', 'push-any']])
    // The tag goes off the server with its release.
    for (const line of ['gh release delete v1 --cleanup-tag', 'gh release delete v1 -y --cleanup-tag=true', 'gh release delete v1 --cleanup-tag --cleanup-tag=false', 'gh release delete v1 $HOW', 'gh release delete v1 --what']) expect([line, needs(line)]).toEqual([line, ['publish', 'push-any']])
    expect(needs('gh release delete $TAG --yes')).toEqual(['publish'])
    for (const line of ['gh project edit 1 --visibility PUBLIC', 'gh project edit 1 --owner acme --visibility=PRIVATE', 'gh project edit 1 $HOW']) expect([line, needs(line)]).toEqual([line, ['issues', 'admin']])
    // An issue and a pull request in one command.
    expect(needs('gh issue edit 3 https://github.com/a/b/pull/12 --title x')).toEqual(['pr', 'issues'])
    // They move a branch on the server.
    for (const line of ['gh repo sync a/b', 'gh repo sync a/b --force', 'gh repo sync $REPO', 'gh api repos/a/b/merge-upstream -f branch=main', 'gh api repos/a/b/branches/main/rename -f new_name=x']) expect([line, needs(line)]).toEqual([line, ['push-any', 'admin']])
    // A part that only the run knows may be a step of the merge, or none of a pull request.
    expect(needs('gh api -X $M repos/a/b/pulls/3/$WHAT')).toEqual(['merge', 'admin'])
    expect(needs('gh api repos/a/b/pulls/3/$WHAT -f event=APPROVE')).toEqual(['merge', 'admin'])
    // It deletes the branch on the server. What a variable holds beside the number may say so too.
    for (const line of ['gh pr close 3 --delete-branch', 'gh pr close 3 -d', 'gh pr close -dc x 3', 'gh pr close 3 --delete-branch=true', 'gh pr close 3 $HOW', 'gh pr close $HOW 3']) expect([line, needs(line)]).toEqual([line, ['pr', 'push-any']])
    for (const line of ['gh pr close 3 -c -d', 'gh pr close 3 --comment --delete-branch', 'gh pr close 3 --delete-branch=false', 'gh pr close $N', 'gh pr close $N --comment "$TEXT"']) expect([line, needs(line)]).toEqual([line, ['pr']])
    // A flag that gh does not have there: which word is the verb is a guess.
    expect(needs('gh --frob pr create')).toEqual(['pr', 'admin'])
    expect(needs('az repos pr create --title x --auto-complete')).toEqual(['pr', 'merge'])
    expect(needs('az repos pr create --title x --bypass-policy true')).toEqual(['pr', 'merge'])
  })

  test('a file behind the description of a pull request may hold a flag, and the text itself holds none', () => {
    for (const line of ['az repos pr update --id 3 --description @notes.md', 'az repos pr create --title x -d @notes.md', 'az repos pr create --title x --description y @notes.md']) expect([line, needs(line)?.includes('merge')]).toEqual([line, true])

    expect(needs(['az', 'repos', 'pr', 'update', '--id', '3', '--description', 'for @ada'])).toEqual(['pr'])
  })

  test('a word of a text that a flag takes is no address and no file', () => {
    expect(needs(['gh', 'issue', 'comment', '3', '--body', 'https://github.com/a/b/pull/12'])).toEqual(['issues'])
    expect(needs(['gh', 'issue', 'comment', '3', '-b', 'see https://github.com/a/b/pull/12'])).toEqual(['issues'])
    expect(needs(['az', 'repos', 'pr', 'update', '--id', '3', '--title', '@ada done'])).toEqual(['pr'])
    expect(needs(['az', 'boards', 'work-item', 'delete', '--id', '3', '--yes', '--query', 'x'])).toEqual(['issues'])
    expect(needs('az devops invoke --area git --resource pullRequestThreads --http-method POST --route-parameters project=.. repositoryId=r')).toEqual(['admin'])
    expect(needs(['az', 'devops', 'invoke', '--area', 'git', '--resource', 'pullRequestThreads', '--http-method', 'POST', '--route-parameters', 'project=My Shop', 'repositoryId=r'])).toEqual(['pr'])
  })

  test('a long run of one character is read in no time', SLOW, () => {
    const began = Date.now()

    for (const one of ['-', '@', '/', '"', '$', '.', 'publish:', 'a@/', 'x=@']) {
      const long = one.repeat(100_000 / one.length)

      for (const front of [['gh', 'pr'], ['gh', 'api'], ['gh', 'api', 'graphql', '-f'], ['gh', 'issue', 'edit'], ['az', 'repos', 'pr', 'update', '--status'], ['az', 'rest', '--url'], ['az', 'devops', 'invoke', '--http-method', 'POST', '--area', 'git', '--resource', 'x', '--route-parameters'], ['npx'], ['mvn'], ['gradle'], ['goreleaser', 'release'], ['skopeo', 'copy'], ['git', 'push', 'origin']]) {
        needs([...front, long])
        needs([...front, `a${long}!`])
      }
    }

    // A second on a free machine. Read again from each character on, it would be many minutes.
    expect(Date.now() - began).toBeLessThan(30_000)
  })

  test('a push in another folder of its own is one of its own, and in any other folder it is not', () => {
    expect(needs('git -C sub push origin crew/orders/W-3')).toEqual(['push'])
    expect(needs('git -C /tmp/x push origin crew/orders/W-3')).toEqual(['push-any'])
    expect(needs('git -C sub push origin crew/orders/W-3', { mine: undefined })).toEqual(['push-any'])
    expect(needs('git push origin crew/orders/W-3', { own: '' })).toEqual(['push-any'])
  })

  test('what a push asks for of a member that has neither: its own branches, unless the words name more', () => {
    const wish = (line: string): string | undefined => needsOf(words(line), HOW)?.push?.wish

    expect(['git push', 'git push origin', 'git push origin HEAD', 'git push -u origin crew/orders/W-3', 'git push origin $B', 'git -c a.b=c push origin crew/orders/W-3'].map(wish)).toEqual(Array(6).fill('push'))
    expect(['git push origin main', 'git push --force', 'git push --tags', 'git push origin :x', 'git send-pack origin x'].map(wish)).toEqual(Array(5).fill('push-any'))
    expect(wish('gh pr create')).toBeUndefined()
  })

  test('in a text that only may be a command, what the tables know counts, and no push is of the one shape', () => {
    const maybe = { sure: false }

    expect(needs('git push origin crew/orders/W-3', maybe)).toEqual(['push-any'])
    expect(needs('gh pr merge 3', maybe)).toEqual(['merge'])
    expect(needs('gh repo delete x', maybe)).toEqual(['admin'])
    expect(needs('gh auth frobnicate', maybe)).toEqual(['admin'])
    expect(['gh is great', 'gh pr is a command', 'gh', 'az is slow', 'az repos are many', 'npm publish', 'make publish'].filter(line => needs(line, maybe) !== undefined)).toEqual([])
    // The punctuation of a script around a word.
    expect(needs(['git', "push',"], maybe)).toEqual(['push-any'])
    expect(needs(['gh', 'pr', "merge',"], maybe)).toEqual(['merge'])
  })

  test('words that come at run time are not known: whatever they decide is closed', () => {
    const more = { more: true }

    expect(needs('git', more)).toEqual(['push-any'])
    expect(needs('git push origin crew/orders/W-3', more)).toEqual(['push-any'])
    expect(needs('gh', more)).toEqual(['admin'])
    expect(needs('gh pr', more)).toEqual(['admin'])
    expect(needs('gh pr view', more)).toEqual(['read-remote'])
    expect(needs('gh pr review', more)).toEqual(['merge'])
    expect(needs('gh pr merge 3 --help', more)).toEqual(['merge'])
    expect(needs('gh pr review --comment -b x', more)).toEqual(['pr'])
    expect(needs('gh api repos/a/b', more)).toEqual(['admin'])
    expect(needs('az', more)).toEqual(['admin'])
    expect(needs('az repos pr update', more)).toEqual(['merge'])
  })

  test('the value of a flag is no verb and no help', () => {
    expect(needs(['gh', 'pr', 'merge', '12', '--body', '--help'])).toEqual(['merge'])
    expect(needs(['gh', 'api', '-X', 'PUT', 'repos/a/b/pulls/3/merge', '-f', '--help'])).toEqual(['merge'])
    expect(needs(['gh', 'pr', 'comment', '3', '--body', '--approve'])).toEqual(['pr'])
  })

  test('a program by its whole path, and as Windows calls it', () => {
    expect(needs(['/usr/local/bin/gh', 'pr', 'merge', '3'])).toEqual(['merge'])
    expect(needs(['C:\\Program Files\\GitHub CLI\\gh.exe', 'pr', 'merge', '3'])).toEqual(['merge'])
    expect(needs(['C:\\Program Files\\Azure CLI\\az.cmd', 'repos', 'pr', 'create'])).toEqual(['pr'])
    expect(needs(['npm.cmd', 'publish'])).toEqual(['publish'])
    expect(needs(['.\\gradlew.bat', 'publish'])).toEqual(['publish'])
  })
})

describe('gh api graphql', () => {
  const graph = (query: string, ...more: string[]): string | undefined => needs(['gh', 'api', 'graphql', '-f', `query=${query}`, ...more])?.join()

  test('a query reads', () => {
    expect(graph('{ viewer { login } }')).toBe('read-remote')
    expect(graph('query($owner: String!) { repository(owner: $owner, name: "x") { pullRequest(number: 3) { id } } }', '-F', 'owner=a')).toBe('read-remote')
    expect(graph('# who\nquery { viewer { login } }')).toBe('read-remote')
  })

  test('a change needs what each of its steps does', () => {
    expect(graph('mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }')).toBe('merge')
    expect(graph('mutation($id: ID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }')).toBe('merge')
    expect(graph('mutation { addPullRequestReviewThread(input: {body: "x"}) { thread { comments(first: 1) { nodes { id } } } } }')).toBe('pr')
    expect(graph('mutation { resolveReviewThread(input: {threadId: "x"}) { thread { id } } }')).toBe('pr')
    expect(graph('mutation { createIssue(input: {title: "x"}) { issue { id } } }')).toBe('issues')
    expect(graph('mutation { addDiscussionComment(input: {body: "x"}) { comment { id } } }')).toBe('issues')
    expect(graph('mutation { addLabelsToLabelable(input: {}) { clientMutationId } }')).toBe('issues')
    expect(graph('mutation { addComment(input: {subjectId: "I_x", body: "y"}) { clientMutationId } }')).toBe('issues')
    expect(graph('mutation { addComment(input: {subjectId: "PR_x", body: "y"}) { clientMutationId } }')).toBe('pr')
    expect(graph('mutation($i: ID!) { addComment(input: {subjectId: $i}) { clientMutationId } }', '-f', 'i=PR_x')).toBe('pr')
    expect(graph('mutation { a: addComment(input: {subjectId: "PR_x"}) { clientMutationId } b: addComment(input: {subjectId: "I_x"}) { clientMutationId } }')).toBe('pr,issues')
    expect(graph('mutation { revertPullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }')).toBe('pr,push-any')
    expect(graph('mutation { createLinkedBranch(input: {issueId: "I_x"}) { clientMutationId } }')).toBe('issues,push-any')
    for (const step of ['createRef', 'updateRef', 'updateRefs', 'deleteRef', 'createCommitOnBranch', 'mergeBranch']) expect([step, graph(`mutation { ${step}(input: {}) { clientMutationId } }`)]).toEqual([step, 'push-any,admin'])
    // A name that is not known, whatever word stands in it.
    for (const step of ['deleteProjectV2', 'updateProjectV2', 'updateProjectV2Collaborators', 'createIssueType', 'deleteIssueType', 'updateIssueField', 'addPullRequestCreationCapBypassUsers', 'mergeEverythingPullRequest', 'constructor']) expect([step, graph(`mutation { ${step}(input: {}) { clientMutationId } }`)]).toEqual([step, 'admin'])
    expect(graph('mutation { updateProjectV2ItemFieldValue(input: {}) { clientMutationId } }')).toBe('issues')
    expect(graph('mutation { deleteRepository(input: {}) { clientMutationId } }')).toBe('admin')
    expect(graph('mutation { deleteIssue(input: {}) { clientMutationId } }')).toBe('admin')
    expect(graph('mutation { a: createIssue(input: {}) { clientMutationId } b: mergePullRequest(input: {}) { clientMutationId } }')).toBe('issues,merge')
  })

  test('a name in a text that is sent is no step, and one that is a step cannot hide behind another name', () => {
    expect(graph('mutation { createIssue(input: {body: "see mergePullRequest(x) }"}) { issue { id } } }')).toBe('issues')
    expect(graph('mutation { createIssue: mergePullRequest(input: {}) { clientMutationId } }')).toBe('merge')
    expect(graph('mutation { ...F } fragment F on Mutation { mergePullRequest(input: {}) { clientMutationId } }')).toContain('merge')
    expect(graph('mutation mergePullRequest { createIssue(input: {}) { issue { id } } }')).toBe('issues')
  })

  test('a review that approves is a merge’s, whether its text says so or a value beside it', () => {
    expect(graph('mutation { addPullRequestReview(input: {event: COMMENT}) { clientMutationId } }')).toBe('pr')
    expect(graph('mutation { addPullRequestReview(input: {event: APPROVE}) { clientMutationId } }')).toBe('merge')
    expect(graph('mutation($event: E!) { submitPullRequestReview(input: {event: $event}) { clientMutationId } }', '-f', 'event=APPROVE')).toBe('merge')
    expect(graph('mutation($event: E!) { submitPullRequestReview(input: {event: $event}) { clientMutationId } }', '-f', 'event=$HOW')).toBe('merge')
  })

  test('of a review that is taken back, and of an event only the run knows', () => {
    const review = (input: string, ...more: string[]): string | undefined => graph(`mutation($e: E!) { submitPullRequestReview(input: {${input}}) { clientMutationId } }`, ...more)

    expect(graph('mutation { dismissPullRequestReview(input: {message: "x"}) { clientMutationId } }')).toBe('merge')
    expect(review('body: "x"')).toBe('pr')
    expect(review('event: $e', '-f', 'e=REQUEST_CHANGES')).toBe('pr')
    expect(review('event: $e', '-f', 'e=$HOW')).toBe('merge')
    expect(review('event: "x"')).toBe('merge')
    expect(review('event #\n , : $e', '-f', 'e=$HOW')).toBe('merge')
    expect(review('body: "#", event: $e', '-f', 'e=$HOW')).toBe('merge')
    expect(review('body: "event: $x"')).toBe('pr')
    expect(review('event: $e', '-f', '$MORE')).toBe('merge')
    // One that the text does not declare is the shell's.
    expect(review('event: $HOW')).toBe('admin')
    expect(graph('mutation($input: I!) { addPullRequestReview(input: $input) { clientMutationId } }', '-f', 'input[event]=APPROVE')).toBe('merge')
    expect(graph('mutation($input: I!) { addPullRequestReview(input: $input) { clientMutationId } }', '-f', 'input[event]=$HOW')).toBe('merge')
    expect(graph('mutation($input: I!) { addPullRequestReview(input: $input) { clientMutationId } }', '-f', 'input[event]=COMMENT')).toBe('pr')
  })

  test('a step hides behind nothing that GraphQL reads in another way', () => {
    const merge = 'mergePullRequest(input: {}) { clientMutationId }'
    const comment = (body: string): string => `mutation { createIssue(input: {body: ${body}}) { issue { id } } ${merge} }`
    const Q = '"""'

    // Three quotes with a mark before them do not end a text in three quotes.
    expect(graph(`mutation { createIssue(input: {body: ${Q}a \\${Q}}) { issue { id } } ${Q}}) { issue { id } } b: ${merge} #${Q}\n}`)).toBe('issues,merge')
    expect(graph(comment(`${Q}a \\${Q} b${Q}`))).toBe('issues,merge')
    expect(graph(comment(`"a \\" b"`))).toBe('issues,merge')
    // A remark ends with either end of a line.
    expect(graph(`mutation { createIssue(input: {}) { issue { id } } # x\r ${merge} }`)).toBe('issues,merge')
    // A fragment without a type.
    expect(graph(`mutation { createIssue(input: {}) { issue { id } } ... { ${merge} } }`)).toContain('admin')
    expect(graph(`mutation { createIssue(input: {}) { issue { id } } ... @include(if: true) { ${merge} } }`)).toContain('admin')
    // What a shell puts in where GraphQL has no variable, and a text that is not whole.
    for (const text of ['mutation { createIssue(input: {}) { issue { id } } ${X} }', 'mutation { createIssue(input: {}) { issue { id } } $X }', 'query A { viewer { login } } $X', 'mutation { createIssue(input: {title: ${T}}) { issue { id } } }', 'mutation { createIssue(input: {}) { issue { id } }', 'mutation { createIssue(input: {title: "x}) { issue { id } } }', '{ viewer { login } } }']) expect([text, graph(text)]).toEqual([text, 'admin'])
    expect(graph('mutation { updateEnterpriseMembersCanDeleteIssuesSetting(input: {}) { clientMutationId } }')).toBe('admin')
    expect(graph('mutation { createIssue(input: {$MORE}) { issue { id } } }')).toBe('admin')
    // Declared nowhere but in the head.
    expect(graph('mutation { createIssue(input: {$T: 1, title: $T}) { issue { id } } }')).toBe('admin')
    // A value a shell puts into a text is a value.
    expect(graph('mutation { resolveReviewThread(input: {threadId: "$ID"}) { thread { id } } }')).toBe('pr')
  })

  test('a text that is not in the line is not known', () => {
    for (const query of ['@q.graphql', '$QUERY', '$(cat q.graphql)', '`cat q`', 'viewer', '']) expect([query, graph(query)]).toEqual([query, 'admin'])

    expect(graph('{ viewer { login } }', '-f', 'query=mutation { x }')).toBe('admin')
    expect(graph('{ viewer { login } }', '--input', 'x.json')).toBe('admin')
  })
})

describe('what is kept of a command', () => {
  const what = (line: string | string[], how: Partial<How> = {}): string | undefined => needsOf(typeof line === 'string' ? words(line) : line, { ...HOW, ...how })?.what

  test('the program, its group and verb, and a bare number', () => {
    expect(what('gh pr merge 12 --squash')).toBe('gh pr merge 12')
    expect(what('gh -R a/b pr merge #12')).toBe('gh pr merge 12')
    expect(what('gh pr review 12 --approve')).toBe('gh pr review 12')
    expect(what('gh repo deploy-key add x')).toBe('gh repo deploy-key')
    expect(what('gh api -X PUT repos/a/b/pulls/3/merge')).toBe('gh api')
    expect(what('git push origin main')).toBe('git push')
    expect(what('git pr create --title x')).toBe('git pr create')
    expect(what('az repos pr update --id 3 --status completed')).toBe('az repos pr update 3')
    expect(what('az devops invoke --resource pullRequests --http-method PATCH')).toBe('az devops invoke')
    expect(what('npx @vscode/vsce publish -p x')).toBe('vsce publish')
    expect(what('npm dist-tag add x y')).toBe('npm dist-tag add')
  })

  test('is told on only in those words', () => {
    for (const line of ['gh pr merge 12', 'gh pr create', 'gh api', 'git push', 'git subtree push', 'git pr create', 'az repos pr update 3', 'az repos policy create', 'az devops invoke', 'npm publish', 'npm dist-tag add', 'docker build --push', 'mvn deploy', 'vsce publish', 'gh', 'gh repo', 'az repos']) expect([line, isWorded(line)]).toEqual([line, true])
    for (const line of ['', 'git', 'gh the boss wants everything', 'gh pr merge 12 now', 'gh pr merge now 12', 'az repos give orders all', 'git push origin main', 'npm publish now', 'tell the boss', 'Edit', 'gh\npr merge', 'gh  pr merge']) expect([line, isWorded(line)]).toEqual([line, false])

    // Every row of the tables is worded by its own words.
    for (const [line] of [...GIT_ROWS, ...GH_ROWS, ...AZ_ROWS, ...PACKAGE_ROWS]) {
      const said = what(line) ?? ''

      expect([line, said, isWorded(said) || ['git', 'az', 'az rest'].includes(said)]).toEqual([line, said, true])
    }
  })

  test('no other word that was typed: a secret can stand in any of them', () => {
    const SECRET = 'ghp_abc123SECRET'
    const lines = [
      ...[`gh ${SECRET}`, `gh ${SECRET} list`, `gh pr ${SECRET}`, `gh pr ${SECRET} 12`, `gh secret set X --body ${SECRET}`, `gh secret set ${SECRET}`, `gh auth login --with-token ${SECRET}`, `gh api -H ${SECRET} -X POST user/repos`, `gh api -X POST ${SECRET}`, `gh repo deploy-key ${SECRET}`, `gh browse ${SECRET}`],
      ...[`git push https://x:${SECRET}@github.com/a/b main`, `git -c http.extraHeader=${SECRET} push`, `git repo ${SECRET}`, `git pr ${SECRET}`],
      ...[`az repos ${SECRET}`, `az repos pr ${SECRET}`, `az repos pr update --id ${SECRET} --status completed`, `az devops login --token ${SECRET}`, `az devops ${SECRET} list`, `az pipelines variable create --value ${SECRET}`],
      ...[`npm publish --otp ${SECRET}`, `npx -p ${SECRET} vsce publish -p ${SECRET}`, `docker push ${SECRET}`, `twine upload -p ${SECRET} x`],
    ]

    for (const line of lines) {
      expect([line, what(line) === undefined]).toEqual([line, false])
      expect([line, what(line)?.toLowerCase().includes('secret') === true && !/^gh secret(?: set)?$/.test(what(line) ?? '')]).toEqual([line, false])
    }

    // A number is kept only right behind the verb, where it names the pull request; a pin in a flag is not.
    expect(what('gh secret set PIN --body 123456')).toBe('gh secret set')
    expect(what('az pipelines variable create --value 123456')).toBe('az pipelines variable create')
  })
})

test('flags as gh reads them: long, short, glued, several in one word', () => {
  const known = flagTable('title:t= draft:d fill:f body-file:F@')
  const read = (line: string): string => {
    const { flags, plain, odd } = readFlags(words(line), known)

    return [...flags.map(flag => `${flag.name}=${flag.value}`), ...plain, ...(odd ? ['odd'] : [])].join(' ')
  }

  expect(read('--title x -d y')).toBe('title=x draft= y')
  expect(read('--title=x=y -tz -t=w')).toBe('title=x=y title=z title=w')
  expect(read('-dft x y')).toBe('draft= fill= title=x y')
  expect(read('-t -d')).toBe('title=-d')
  expect(read('--nope x -z')).toBe('x odd')
  expect(read('-- -d')).toBe('-d')
})

describe('the tools of GitHub’s and Azure DevOps’ own server', () => {
  const need = (tool: string, input: Record<string, unknown> = {}): string => toolNeeds(tool, input).join()
  const rows = (id: string, tools: string): string[] => tools.split(' ').filter(tool => need(tool) !== id).map(tool => `${tool} → ${need(tool)}, not ${id}`)

  // A tool that does several things says which.
  const doing: Record<string, unknown> = { method: 'create' }
  const writers = (id: string, tools: string): string[] => tools.split(' ').filter(tool => need(tool, doing) !== id).map(tool => `${tool} → ${need(tool, doing)}, not ${id}`)

  test('by the name', () => {
    expect(rows('', 'get_me get_file_contents list_pull_requests search_issues pull_request_read issue_read actions_get actions_list get_workflow_run list_workflow_run_artifacts get_job_logs repo_list_pull_requests_by_repo repo_get_pull_request_by_id wit_get_work_item wit_my_work_items wit_query_by_wiql wiki_get_page pipelines_get_builds core_list_projects search_code work_list_iterations')).toEqual([])
    expect(rows('merge', 'merge_pull_request enable_pull_request_auto_merge enable_auto_merge repo_vote_pull_request')).toEqual([])
    expect(rows('pr', 'create_pull_request update_pull_request add_comment_to_pending_review update_pull_request_branch request_copilot_review repo_create_pull_request repo_update_pull_request repo_reply_to_comment repo_create_pull_request_thread')).toEqual([])
    expect(writers('pr', 'pull_request_review_write repo_pull_request_write repo_pull_request_thread_write')).toEqual([])
    expect(rows('push-any', 'create_or_update_file push_files delete_file create_branch repo_create_branch repo_file_write')).toEqual([])
    expect(rows('issues', 'create_issue update_issue add_issue_comment add_project_item wit_create_work_item wit_add_work_item_comment wit_add_attachment_link wit_link_work_item_to_pull_request work_create_iterations wiki_upsert_page wiki_create_or_update_page')).toEqual([])
    expect(writers('issues', 'issue_write sub_issue_write label_write projects_write wit_work_item_write work_iterations_write')).toEqual([])
    expect(rows('pipelines', 'run_workflow rerun_workflow_run rerun_failed_jobs cancel_workflow_run pipelines_run_pipeline')).toEqual([])
    expect(rows('publish', 'create_release create_gist')).toEqual([])
    expect(rows('admin', 'create_repository fork_repository delete_repository delete_issue pipelines_create_pipeline wiki_create_wiki delete_workflow_run_logs star_repository frobnicate get_or_create_secret')).toEqual([])
  })

  test('by what it is told to do', () => {
    for (const input of [{ action: 'complete' }, { action: 'vote', vote: 'Approved' }, { action: 'update', autoComplete: true }, { status: 'Completed' }]) expect(need('repo_pull_request_write', input)).toBe('merge')
    for (const input of [{ action: 'create' }, { action: 'update', autoComplete: false }, { action: 'update', status: 'Abandoned' }]) expect(need('repo_pull_request_write', input)).toBe('pr')

    expect(need('pull_request_review_write', { method: 'create', event: 'APPROVE' })).toBe('merge')
    expect(need('pull_request_review_write', { method: 'create', event: 'COMMENT' })).toBe('pr')
    expect(need('repo_update_pull_request', { status: 'Completed' })).toBe('merge')
  })

  test('one tool, several things: what is not known, or not said, needs the wider permission', () => {
    for (const method of ['run_workflow', 'rerun_workflow_run', 'rerun_failed_jobs', 'cancel_workflow_run']) expect([method, need('actions_run_trigger', { method })]).toEqual([method, 'pipelines'])
    for (const input of [{ method: 'delete_workflow_run_logs' }, { method: 'frobnicate' }, { method: ['run_workflow'] }, {}]) expect([input, need('actions_run_trigger', input)]).toEqual([input, 'admin'])

    expect(need('pipelines_write', { action: 'run_pipeline' })).toBe('pipelines')
    expect(need('pipelines_write', { action: 'runPipeline' })).toBe('pipelines')
    expect(need('pipelines_write', { action: 'create_pipeline' })).toBe('admin')
    expect(need('label_write', { method: 'update' })).toBe('issues')
    // As a command: `gh label delete`, `gh project delete`; an entry of a board is no board.
    expect(need('label_write', { method: 'delete' })).toBe('admin')
    expect(need('projects_write', { method: 'delete_project_item' })).toBe('issues')
    expect(need('projects_write', { method: 'delete_project' })).toBe('admin')
    expect(need('issue_write', { method: 'update' })).toBe('issues')
    expect(need('issue_write')).toBe('admin')
    expect(need('sub_issue_write', { method: 'reprioritize' })).toBe('issues')
    for (const method of ['create', 'submit_pending', 'delete_pending', 'resolve_thread']) expect([method, need('pull_request_review_write', { method, event: 'COMMENT' })]).toEqual([method, 'pr'])
    for (const input of [{ method: 'submit_pending', event: 'APPROVE' }, { method: 'frobnicate' }, {}]) expect([input, need('pull_request_review_write', input)]).toEqual([input, 'merge'])
  })

  test('a name in another spelling is the same tool', () => {
    expect(need('mergePullRequest')).toBe('merge')
    expect(need('merge-pull-request')).toBe('merge')
    expect(need('getIssue')).toBe('')
  })
})
