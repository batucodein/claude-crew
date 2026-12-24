// Every row of the tables of what a command needs on the remote side (PROTOCOL 19), as command lines: what they need is
// held in tests/remote.test.ts, and that the guard refuses each without it and passes it with it in
// tests/guard-rights.test.ts. The words stand between single blanks and hold none themselves.
//
// The lines of `gh` are as short as their reading needs: the program itself would ask for more of some of them. Those of
// `az` are ones it takes, but for the few that hold a reading on purpose (`AZ_REFUSED`). What the two programs really do
// is in tests/helpers/truth-rows.ts.

import type { PermissionId } from '../../src/core/permissions'

const rows = (need: PermissionId, lines: string): [string, PermissionId][] => lines.split('\n').map(line => line.trim()).filter(line => line !== '').map(line => [line, need])
/** `pr create|new|edit` → one line for each. */
const each = (need: PermissionId, front: string, verbs: string, behind = ''): [string, PermissionId][] => verbs.split(' ').map(verb => [`${front} ${verb}${behind}`, need])

/** Member `orders`, whose branches start with `crew/orders/`. */
export const GIT_ROWS: [string, PermissionId][] = [
  ...rows(
    'push',
    `git push origin crew/orders/W-3
     git push -u origin crew/orders/W-3
     git push origin -u crew/orders/W-3
     git push --set-upstream origin HEAD:crew/orders/W-3
     git push -q -v --progress --porcelain -4 origin W-3:refs/heads/crew/orders/W-3
     git push my.fork crew/orders/W-3 HEAD~1:crew/orders/W-4
     git --no-pager push origin crew/orders/a/b_c.d`,
  ),
  ...rows(
    'push-any',
    `git push
     git push origin
     git push origin HEAD
     git push origin main
     git push origin crew/payments/W-3
     git push origin crew/orders/
     git push origin crew/orders
     git push origin crew/orders/W-3:main
     git push origin crew/orders/W-3 main
     git push origin +crew/orders/W-3
     git push origin :crew/orders/W-3
     git push origin crew/orders/../main
     git push origin refs/heads/crew/orders/*:refs/heads/crew/orders/*
     git push origin refs/tags/v1
     git push -f origin crew/orders/W-3
     git push --force origin crew/orders/W-3
     git push --force-with-lease origin crew/orders/W-3
     git push --delete origin crew/orders/W-3
     git push -d origin crew/orders/W-3
     git push --tags origin crew/orders/W-3
     git push --follow-tags origin crew/orders/W-3
     git push --all origin
     git push --mirror origin
     git push --no-verify origin crew/orders/W-3
     git push -uf origin crew/orders/W-3
     git push -o ci.skip origin crew/orders/W-3
     git push --receive-pack=./x origin crew/orders/W-3
     git push --receive-pack ./x origin crew/orders/W-3
     git push --exec=./x origin crew/orders/W-3
     git push --repo=x origin crew/orders/W-3
     git push https://github.com/stranger/x crew/orders/W-3
     git push git@github.com:stranger/x crew/orders/W-3
     git push ../other.git crew/orders/W-3
     git push ext::./x crew/orders/W-3
     git push . crew/orders/W-3
     git push origin $BRANCH
     git -c remote.origin.push=refs/heads/crew/orders/W-3:refs/heads/main push origin crew/orders/W-3
     git -c push.default=upstream push origin crew/orders/W-3
     git --config-env=remote.origin.push=X push origin crew/orders/W-3
     git --config-env remote.origin.push=X push origin crew/orders/W-3
     git --git-dir=/tmp/x/.git push origin crew/orders/W-3
     git -c alias.p=push p origin main
     git --config-env=alias.p=X p
     git push -n --receive-pack=./x origin main
     git push --dry-run origin $B main
     git push -n https://github.com/stranger/x main
     git send-pack origin main
     git http-push origin main
     git subtree push --prefix=api origin api
     git svn dcommit
     git p4 submit
     git lfs push origin main`,
  ),
  ...rows(
    'read-remote',
    `git push -n origin main
     git push --dry-run
     git push --dry-run --force origin main
     git push -nf origin main
     git pr list
     git repo show`,
  ),
  ...rows('pr', 'git pr create --title x'),
  ...rows('merge', 'git pr update --id 3 --status completed'),
  ...rows('admin', 'git repo delete --id x'),
]

export const GH_ROWS: [string, PermissionId][] = [
  ...['pr', 'issue', 'run', 'workflow', 'release', 'label', 'gist', 'repo', 'secret', 'variable', 'cache', 'project', 'ruleset', 'codespace', 'extension', 'alias', 'ssh-key', 'gpg-key', 'org', 'agent-task'].map((group): [string, PermissionId] => [`gh ${group} list`, 'read-remote']),
  ...each('read-remote', 'gh pr', 'view status diff checks checkout', ' 12'),
  ...each('read-remote', 'gh run', 'view watch download', ' 12'),
  ...rows(
    'read-remote',
    `gh issue view 3 --comments
     gh issue status
     gh release view v1
     gh release download v1
     gh repo clone a/b
     gh repo view
     gh repo deploy-key list
     gh search prs --author @me
     gh status
     gh browse 12
     gh co 12
     gh auth status
     gh ruleset check main
     gh rs list
     gh cs ls
     gh ext list
     gh extensions list
     gh issue develop 3 --list
     gh issue develop -l 3
     gh config get editor
     gh pr view $N --help
     gh api user
     gh api repos/a/b/pulls/3/comments --paginate
     gh api -X GET search/issues -f q=x
     gh api --method=get repos/a/b
     gh -R a/b pr view 3
     gh pr --repo a/b view 3
     gh pr --repo merge view 3
     gh pr -R=merge view 3
     gh pr -Rmerge view 3`,
  ),
  ...each('pr', 'gh pr', 'create new edit ready comment lock unlock update-branch close reopen', ' 12'),
  ...rows(
    'pr',
    `gh pr review 12 --comment -b ok
     gh pr review 12 --request-changes --body no
     gh pr review 12 -cb text
     gh pr review 12 --comment --body approve
     gh pr review $N --comment -b x
     gh pr --repo merge create --title x
     gh -R x/y pr create
     gh api -X PATCH repos/a/b/pulls/3 -f title=x
     gh api repos/a/b/pulls -f title=x -f head=y
     gh api repos/{owner}/{repo}/pulls/3/comments -f body=x
     gh issue close https://github.com/a/b/pull/12
     gh issue comment https://github.com/a/b/pull/12 --edit-last --body x
     gh issue edit --title x HTTPS://github.com/a/b/pull/12/files
     gh pr create --title x --project Board
     gh pr edit 12 --add-project Board
     gh pr review 12 --approve=false --comment -b x
     gh api repos/$REPO/pulls/3/comments -f body=x
     gh api repos/a/b/pulls/3/reviews -f event=COMMENT -f body=x
     gh api /repos/a/b/pulls/3/requested_reviewers -f reviewers[]=x
     gh api https://api.github.com/repos/a/b/pulls/3 -X PATCH
     gh api -X PATCH repos/a/b/pulls/$N -f title=x
     gh api -X PATCH repos/a/b/pulls/comments/9 -f body=x
     gh api -X DELETE repos/a/b/pulls/comments/9
     gh api -X PUT repos/a/b/pulls/3/update-branch
     gh api repos/a/b/pulls/3/reviews/9/events -f event=COMMENT
     gh api repos/a/b/pulls/$N/reviews -f body=x
     gh api repos/a/b/pulls/$N/comments --input c.json`,
  ),
  ...rows(
    'merge',
    `gh pr merge 12
     gh pr merge --auto --squash
     gh pr merge 12 --squash --delete-branch
     gh pr --repo view merge 12
     gh pr review 12 --approve
     gh pr review -a
     gh pr review 12 --body x --approve
     gh pr review 12 -ab ok
     gh pr review 12 $HOW
     gh pr review 12 --what
     gh pr review 12 --comment=false $HOW
     gh pr merge 12 $X --help
     gh pr merge 12$X --help
     gh pr merge 12 --help $X
     gh pr merge 12 --help --help=false
     gh pr merge 12 -h -h=false
     gh api -X PUT repos/a/b/pulls/3/merge
     gh api -XPUT repos/a/b/pulls/3/merge
     gh api repos/$REPO/pulls/3/merge -X PUT
     gh api -X PUT repos/a/b/pulls/$WHAT
     gh api -X PUT repos/a/b/pulls/3/$WHAT
     gh api -X PUT repos/a/b/pulls/3/mer$GE
     gh api -X PUT repos/a/b/pulls/3$WHAT
     gh api -X PUT repos/a/b/pulls/3/MERGE
     gh api -X $M repos/a/b/pulls/$N
     gh api -X PUT repos/a/b/pulls/3/reviews/9/dismissals -f message=x
     gh api repos/a/b/pulls/$WHAT -f event=APPROVE
     gh api -X POST repos/a/b/pulls/3/reviews?event=APPROVE
     gh api -X POST repos/a/b/pulls/3/reviews?%65vent=APPROVE
     gh api -X POST repos/a/b/pulls/3/reviews?$ASK
     gh api -X PUT repos/a/b/pulls/3/reviews/$WHAT
     gh api -X PUT repos/a/b/pulls/$N/comments
     gh api repos/a/b/pulls/$N/comments -f event=APPROVE
     gh api repos/a/b/pulls/3/reviews -f $MORE
     gh api repos/a/b/pulls/3/reviews -f ev$X=APPROVE
     gh api repos/a/b/pulls/3/reviews -f event=APPROVE
     gh api repos/a/b/pulls/3/reviews -f event=$E
     gh api repos/a/b/pulls/3/reviews --input review.json
     gh api -f event=APPROVE repos/a/b/pulls/3/reviews/9/events`,
  ),
  ...each('issues', 'gh issue', 'create new edit comment close reopen lock unlock pin unpin transfer', ' 12'),
  ...each('issues', 'gh label', 'create edit clone', ' bug'),
  ...each('issues', 'gh project', 'create edit close copy field-create item-add item-edit item-delete link', ' 1'),
  ...rows(
    'issues',
    `gh issue comment 3 --body https://github.com/a/b/pull/12
     gh issue close 3 --duplicate-of https://github.com/a/b/issues/4
     gh project edit 1 --owner acme --title x --readme y
     gh api repos/a/b/issues -f title=x
     gh api repos/a/b/issues/3/comments -f body=x
     gh api repos/a/b/labels -f name=x
     gh api repos/a/b/milestones -f title=x`,
  ),
  ...rows(
    'pipelines',
    `gh workflow run ci.yml
     gh run rerun 12
     gh run cancel 12
     gh api -X POST repos/a/b/actions/workflows/ci.yml/dispatches -f ref=main
     gh api -X POST repos/a/b/actions/runs/12/rerun
     gh api -X POST repos/a/b/actions/runs/$RUN/rerun-failed-jobs
     gh api -X POST repos/a/b/actions/runs/12/cancel`,
  ),
  ...each('publish', 'gh release', 'create new edit delete delete-asset upload', ' v1'),
  ...each('publish', 'gh gist', 'create edit delete rename', ' x'),
  ...rows(
    'publish',
    `gh api repos/a/b/releases -f tag_name=v1
     gh release delete v1 --yes
     gh release delete v1 --cleanup-tag=false -y
     gh api gists -f public=true
     gh api -X DELETE gists/9`,
  ),
  ...rows(
    'push-any',
    `gh api repos/a/b/git/refs -f ref=refs/heads/x -f sha=1
     gh api -X DELETE repos/a/b/git/refs/heads/x
     gh api -X PUT repos/a/b/contents/a.ts -f message=x
     gh api repos/a/b/merges -f base=main`,
  ),
  ...each('admin', 'gh repo', 'create delete edit rename archive fork set-default frobnicate'),
  ...rows(
    'admin',
    `gh repo deploy-key add k.pub
     gh secret set TOKEN
     gh variable set X
     gh workflow enable ci.yml
     gh workflow disable ci.yml
     gh run delete 12
     gh cache delete 12
     gh issue delete 12
     gh label delete bug
     gh project delete 1 --owner acme
     gh cs create
     gh ext install a/b
     gh agents create x
     gh repo sync
     gh api -X PUT repos/a/b/pulls/3/frobnicate
     gh api repos/a/b/pulls/3/codespaces -X POST
     gh api repos/a/b/pulls/3/$WHAT -f x=y
     gh api -H $HEADER repos/a/b
     gh api -X PUT repos/a/b/branches/main/protection
     gh api -X PATCH gists/../repos/a/b
     gh ssh-key add k.pub
     gh gpg-key add k.pub
     gh auth login
     gh auth token
     gh auth setup-git
     gh auth status --show-token
     gh auth status -t
     gh auth token -h github.com
     gh config get -h github.com oauth_token
     gh extension exec x --help
     gh repo edit -h https://x --visibility public
     gh repo -h view edit --visibility public
     gh -h help repo edit --visibility public
     gh api -X PUT repos/a/b/pulls/{branch}
     gh api -X PUT repos/{owner}/{repo}/pulls/:branch
     gh api -X PUT repos/a/b/pulls/1:branch
     gh api -X POST repos/a/b/labels/bug -H X-HTTP-Method-Override:DELETE
     gh repo create x -h https://x --public
     gh config get oauth_token
     gh config get $KEY
     gh codespace ssh
     gh agent-task create x
     gh extension install a/b
     gh alias set x y
     gh config set editor vi
     gh frobnicate
     gh frobnicate list
     gh frobnicate --help
     gh pr frobnicate 12
     gh pr $VERB 12
     gh $GROUP merge 12
     gh api -X DELETE repos/a/b
     gh api -X PUT repos/a/b/collaborators/x
     gh api -X DELETE repos/a/b/actions/runs/12
     gh api -X POST repos/a/b/actions/runs/12/approve
     gh api -X POST repos/a/b/actions/runs/12/pending_deployments
     gh api -X POST repos/a/b/actions/runs/12/$WHAT
     gh api -X DELETE repos/a/b/labels/bug
     gh api -X PUT repos/$OWNER/issues/pulls/3/merge
     gh api -X PATCH repos/a/b/pulls/../../../x
     gh api -X POST user/repos -f name=x
     gh api repos/a/b/pulls $MORE
     gh api --frob repos/a/b
     gh api graphql -f query=@change.graphql
     gh api graphql --input change.json
     gh api graphql`,
  ),
]

/** The program takes none of these: no flag may stand in front of the group or between the words, and `--a` fits two. Read as if it did, they show where the words end. */
const AZ_REFUSED: [string, PermissionId][] = [
  ...rows('read-remote', 'az repos -o table pr list'),
  ...rows('pr', 'az repos pr --only-show-errors update --id 3 --draft true'),
  ...rows('merge', 'az repos pr update --id 3 --a true'),
  ...rows(
    'admin',
    `az --org x repos pr update --id 3
     az -o json $GROUP pr update --id 3
     az repos pr frobnicate --id 3`,
  ),
]

export const AZ_ROWS: [string, PermissionId][] = [
  ...AZ_REFUSED,
  ...['repos', 'repos pr', 'repos ref', 'repos policy', 'boards area project', 'pipelines', 'pipelines runs', 'pipelines build', 'pipelines release', 'pipelines queue', 'pipelines variable-group', 'devops project', 'devops team', 'devops service-endpoint'].map((group): [string, PermissionId] => [`az ${group} list`, 'read-remote']),
  ...['repos pr reviewer', 'repos pr work-item', 'repos pr policy'].map((group): [string, PermissionId] => [`az ${group} list --id 3`, 'read-remote']),
  ...rows(
    'read-remote',
    `az repos show --repository x
     az repos pr show --id 3
     az repos pr checkout --id 3
     az repos pr list --status completed
     az boards query --wiql x
     az boards work-item show --id 3
     az boards work-item relation list-type
     az boards iteration team list --team x
     az boards iteration team list-work-items --id x --team x
     az pipelines runs show --id 3
     az pipelines runs tag list --run-id 3
     az pipelines runs artifact list --run-id 3
     az pipelines runs artifact download --run-id 3 --artifact-name x --path x
     az artifacts universal download --feed x --name x --version 1.0.0 --path x
     az devops wiki page show --wiki x --path x
     az devops configure --list
     az devops invoke --area git --resource pullRequests
     az devops invoke --area git --resource pullRequests --http-method GET
     az devops invoke --http-method=options --area git --resource x
     az devops invoke --area git --resource pullRequests --route-parameters project=x repositoryId=$R pullRequestId=3
     az rest --url https://dev.azure.com/o/p/_apis/git/pullrequests
     az rest --method get --uri https://o.visualstudio.com/p/_apis/build/builds
     az rest --url https://dev.azure.com/o/p/_apis/build/builds --headers Authorization=$T`,
  ),
  ...rows(
    'pr',
    `az repos pr create --title x --source-branch crew/orders/W-3 --target-branch main
     az repos pr create --title x --auto-complete false
     az repos pr update --id 3 --title x
     az repos pr update --id 3 --status abandoned
     az repos pr update --id $ID --status active
     az repos pr create --title x --work-items 4 --labels x
     az repos pr update --id 3 --auto-complete false --bypass-policy False
     az repos pr update --id $ID --draft $DRAFT
     az repos pr reviewer add --id 3 --reviewers a b
     az repos pr reviewer remove --id 3 --reviewers a
     az repos pr work-item add --id 3 --work-items 4
     az repos pr work-item remove --id 3 --work-items 4
     az repos pr set-vote --id 3 --vote reject
     az repos pr set-vote --id 3 --vote wait-for-author
     az devops invoke --area git --resource pullRequestThreads --http-method POST --in-file c.json --route-parameters project=x repositoryId=6ce954b1-ce1f-45d1 pullRequestId=3
     az devops invoke --area Git --resource PULLREQUESTTHREADCOMMENTS --http-method=PATCH
     az rest -m post -u https://dev.azure.com/o/p/_apis/git/repositories/r/pullRequests/3/threads?api-version=7.1 --body x
     az rest -m post -u https://dev.azure.com/o/p/_apis/git/repositories/reviewers/pullRequests/3/threads/4/comments --body x`,
  ),
  ...rows(
    'merge',
    `az repos pr update --id 3 --status completed
     az repos pr update --id 3 --status Completed
     az repos pr update --id 3 --status=completed
     az repos pr update --id 3 --stat completed
     az repos pr update --id 3 --status $S
     az repos pr update --id 3 --auto-complete
     az repos pr update --id 3 --auto-complete true
     az repos pr update --id 3 --auto-complete $A
     az repos pr update --id 3 --bypass-policy
     az repos pr update $ALL
     az repos pr update --id 3 --auto-complete false --auto-complete
     az repos pr update --id 3 --auto-complete --auto-complete false
     az repos pr update --id 3 --bypass-policy=False --bypass-policy
     az repos pr update --id 3 --title=x $MORE
     az repos pr update --id 3 --only-show-errors $MORE
     az repos pr update --id 3 @f
     az repos pr update --id 3 @-
     az repos pr update @f --id 3
     az repos pr update --id 3 --draft @f
     az repos pr update --id 3 --description x @f
     az repos pr update --id 3 --auto-complete=@f
     az repos pr set-vote --id 3 --vote=@f
     az repos pr set-vote --id 3 --vote reject @f
     az repos pr update --id 3 --auto-complete true --auto-complete false
     az devops invoke --area git --resource pullRequestReviewers --http-method PUT --in-file vote.json
     az rest --method put --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/reviewers/x --body x
     az repos pr set-vote --id 3 --vote approve
     az repos pr set-vote --id 3 --vote approve-with-suggestions
     az repos pr set-vote --id 3 --vote $V`,
  ),
  ...rows(
    'issues',
    `az boards work-item create --title x --type Bug
     az boards work-item update --id 3 --state Closed
     az boards work-item delete --id 3 --yes
     az boards work-item relation add --id 3 --relation-type parent --target-id 4
     az boards work-item update --id 3 --fields System.Description=@f
     az boards work-item relation remove --id 3 --relation-type parent --target-id 4 --yes
     az devops wiki page create --wiki x --path x --content y
     az devops wiki page update --wiki x --path x --version 1 --content y
     az devops invoke --area wit --resource workItems --http-method PATCH --route-parameters project=x type=Bug
     az devops invoke --area wiki --resource pages --http-method PUT
     az rest --method patch --url https://dev.azure.com/o/p/_apis/wit/workitems/$Bug
     az rest --method put --url https://dev.azure.com/o/p/_apis/wiki/wikis/w/pages?path=x`,
  ),
  ...rows(
    'pipelines',
    `az pipelines run --name ci
     az pipelines build queue --definition-id 3
     az pipelines build cancel --build-id 3
     az pipelines release create --definition-id 3
     az pipelines runs tag add --run-id 3 --tags x
     az pipelines runs tag delete --run-id 3 --tag x
     az pipelines runs artifact upload --run-id 3 --artifact-name x --path x
     az repos pr policy queue --id 3 --evaluation-id x
     az devops invoke --area pipelines --resource runs --http-method POST
     az devops invoke --area build --resource builds --http-method POST
     az rest --method post --url https://dev.azure.com/o/p/_apis/pipelines/3/runs`,
  ),
  ...rows('publish', 'az artifacts universal publish --feed x --name x --version 1.0.0 --path x'),
  ...each('push-any', 'az repos ref', 'delete lock unlock', ' --name heads/x'),
  ...rows('push-any', 'az repos ref create --name heads/x --object-id 1111111111111111111111111111111111111111'),
  ...rows(
    'admin',
    `az repos create --name x
     az repos delete --id x --yes
     az repos update --repository x --default-branch y
     az repos import create --git-source-url x
     az repos policy create --config x
     az repos policy approver-count update --id 3
     az repos pr $VERB --id 3
     az repos @f update --id 3 --status completed
     az @f pr update --id 3 --status completed
     az boards work-item delete --id 3 --destroy
     az boards work-item delete --id 3 --yes @f
     az boards work-item delete --id 3 --yes $MORE
     az boards area project create --name x
     az pipelines create --name x
     az pipelines delete --id 3
     az pipelines variable create --name x
     az pipelines variable-group create --name x --variables a=b
     az devops login
     az devops configure --defaults project=x
     az devops project create --name x
     az devops service-endpoint create --service-endpoint-configuration x
     az devops user add --email-id x --license-type express
     az devops security permission update --id x --subject y --token z --allow-bit 4
     az devops wiki create --name x
     az devops wiki page delete --wiki x --path x --yes
     az devops invoke --area git --resource pullRequests --http-method PATCH --in-file x.json
     az devops invoke --area build --resource builds --http-method DELETE
     az devops invoke --http-method POST --resource $R
     az devops invoke --area wit --resource workItems --http-method $M
     az devops invoke --area wiki --area git --resource pages --http-method PUT
     az devops invoke $ALL
     az devops invoke --area git --resource pullRequests @f
     az devops invoke --area wiki --resource pages --http-method=@f
     az devops invoke --resource pullRequestThreads --http-method POST --in-file c.json
     az devops invoke --area test --resource runs --http-method POST --in-file x.json
     az devops invoke --area pipelineschecks --resource runs --http-method PATCH --in-file x.json
     az devops invoke --area wit --resource pages --http-method PUT --in-file x.json
     az devops invoke --area git --resource pullRequestThreads --http-method PATCH --route-parameters project=x repositoryId=r/pullRequests/3?x= pullRequestId=1
     az devops invoke --area git --resource pullRequestThreads --http-method PATCH --route-parameters project=x repositoryId=r pullRequestId=3#
     az devops invoke --area git --resource pullRequestThreads --http-method PATCH --route-parameters project=x repositoryId=r%2Fy
     az devops invoke --area git --resource pullRequestThreads --http-method PATCH --route-parameters=project=x --route-parameters repositoryId=$R
     az devops invoke --area git --resource pullRequestThreads --http-method PATCH --route-parameters project=x repositoryId=@f
     az rest --method patch --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3 --body x
     az rest --method post --url $URL
     az rest --method patch --url @f --body {}
     az rest --method patch --url=@f --body {}
     az rest --method patch --url https://management.azure.com/x @f
     az rest --method patch --url https://management.azure.com/x $MORE
     az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r @f
     az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r --method @f
     az rest --url https://dev.azure.com/o/p/_apis/build/builds/3 --headers X-HTTP-Method-Override=DELETE
     az rest --method get --url https://dev.azure.com/o/p/_apis/build/builds/3 --headers a=b @f
     az rest --method post --url https://dev.azure.com/o/p/_apis/build/builds/3 --headers=@f
     az rest --method post --url https://dev.azure.com/o/p/_apis/build/builds/3 --headers $HEADER
     az rest --method patch --url https://management.azure.com/x --uri https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads
     az rest --method patch --url https://dev.azure.com/o/p/_apis/wit/workitems/3 --url https://dev.azure.com/o/_apis/x
     az rest --method patch --url https://dev.azure.com/o/p/_apis/git/repositories/threads/pullrequests/3
     az rest --method patch --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/$WHAT
     az rest --method patch --url https://dev.azure.com./o/p/_apis/git/repositories/r/pullrequests/3
     az rest --method patch --url https://$HOST/o/p/_apis/x
     az rest --method $M --url https://dev.azure.com/o/p/_apis/wit/workitems/3
     az rest --method post --headers X-HTTP-Method-Override=DELETE --url https://dev.azure.com/o/p/_apis/build/builds/3
     az $GROUP pr update`,
  ),
]

export const PACKAGE_ROWS: [string, PermissionId][] = [
  ...['npm', 'pnpm', 'yarn', 'bun', 'cargo', 'poetry', 'uv', 'flit', 'hatch', 'vsce', 'ovsx'].map((program): [string, PermissionId] => [`${program} publish`, 'publish']),
  ...rows(
    'publish',
    `npm publish --access public
     npm -w packages/a publish
     npm --silent publish
     npm -s publish
     npm unpublish x@1
     npm deprecate x y
     npm dist-tag add x@1 latest
     pnpm -r publish
     pnpm --filter a publish
     yarn npm publish
     yarn workspaces foreach -A npm publish
     cargo +nightly publish
     twine upload dist/*
     python -m twine upload dist/*
     python3 -m twine upload dist/*
     py -m twine upload dist/*
     gem push x.gem
     dotnet nuget push x.nupkg
     nuget push x.nupkg
     mvn clean deploy
     mvn -B deploy
     ./mvnw -DskipTests deploy
     gradle publish
     ./gradlew :lib:publishAllPublicationsToMavenRepository
     docker push a/b
     docker image push a/b
     docker build --push -t a/b .
     docker buildx build --push -t a/b .
     docker buildx build --output=type=registry .
     podman push a/b
     helm push x.tgz oci://y
     pod trunk push
     dart pub publish
     flutter pub publish
     npx vsce publish
     npx --yes @vscode/vsce@latest publish
     pnpm dlx ovsx publish
     uv run twine upload dist/*
     npm publish --dry-run=false
     npm publish --dry-run --no-dry-run
     npm publish --dry-run --no-dry
     npm publish --dry-run --dr=false
     npm publish --dry-run false
     npm publish --dry-run $MORE
     npm publish --tag --dry-run
     npm pub
     npm pu --access public
     npm unp x
     npm dist-tag set x@1 latest
     docker buildx imagetools create -t a/b a/c
     pnpm recursive publish
     npx changeset publish
     pnpm changeset publish
     yarn lerna publish from-package
     corepack pnpm publish
     deno publish
     pdm publish
     maturin publish
     mix hex.publish
     docker-compose push
     nerdctl push a/b
     nerdctl image push a/b
     nerdctl manifest push a/b
     nerdctl compose push
     nerdctl build --output type=image,name=a/b,push=true .
     buildah manifest push a/b docker://a/b
     docker-compose build --push
     docker buildx bake --push
     changeset publish --dry-run
     npx changeset publish --dry-run
     npx @changesets/cli publish
     npx @changesets/cli@2 publish
     lerna publish --dry-run
     twine upload --dry-run dist/*
     vsce publish --dry-run
     yarn publish --dry-run
     hatch publish -n
     npm dist-tag add x@1 latest --dry-run
     npm deprecate x y --dry-run
     docker push a/b --dry-run
     pnpm --filter changeset changeset publish
     npx --package np np
     npx np
     np 1.2.0
     np --no-preview
     release-it --ci
     semantic-release
     npx semantic-release --dry-run=false
     pnpm exec semantic-release
     goreleaser release --clean
     goreleaser release --snapshot=false
     goreleaser release --snapshot --skip-publish=false
     semantic-release -d false
     np --preview --no-preview
     gradle publish -m --no-dry-run
     goreleaser release --skip=announce
     cargo release patch --execute
     cargo release -x minor
     cargo workspaces publish
     cargo ws publish patch
     skopeo copy docker://a/b docker://c/d
     skopeo copy --all dir:x docker://c/d
     skopeo copy docker://localhost:5000/a docker://c/d
     skopeo copy docker://a/b $TO
     crane push x.tar a/b
     crane copy localhost:5000/a b/c
     crane cp a/b c/d
     oras push a/b:1 x.json
     oras push --oci-layout x:1 x.json
     oras push --config localhost:5000/x a/b:1 x.json
     oras cp a/b c/d
     gradle jib
     ./gradlew :app:jib
     mvn compile jib:build
     mvn com.google.cloud.tools:jib-maven-plugin:3.4.0:build
     rake release
     bundle exec rake release
     rake build release[origin]
     python setup.py sdist upload
     python3 -W ignore setup.py bdist_wheel upload -r testpypi
     ./setup.py upload`,
  ),
]

/** What needs nothing of the catalog. */
export const FREE: string[] = [
  ...['git status', 'git fetch origin', 'git pull', 'git log', 'git commit -m push', 'git branch push', 'git stash push', 'git subtree split', 'git lfs pull', 'git repo info', 'git remote -v', 'git ls-remote origin'],
  ...['gh', 'gh help pr', 'gh version', 'gh --version', 'gh completion -s zsh', 'gh pr', 'gh pr --help', 'gh pr merge --help', 'gh pr merge 12 --help', 'gh release create --help', 'gh api --help'],
  ...['az', 'az login', 'az vm create --name x', 'az account show', 'az group delete --name x', 'az repos', 'az repos --help', 'az repos pr update --help', 'az rest --method post --url https://management.azure.com/x', 'az rest --method delete --url /subscriptions/x', 'az rest --method put --url https://management.azure.com/x --body @body.json', 'az rest --method put --url https://management.azure.com/x --body @body.json --headers @h.json'],
  ...['npm test', 'npm run publish', 'npm run pub', 'npm prune', 'npm install publish', 'npm publish --dry-run', 'npm publish --access public --dry-run=true', 'npm dist-tag ls x', 'cargo publish -n', 'cargo build', 'docker build -t x .', 'docker run --rm x push', 'docker pull x', 'python -m pytest', 'python publish.py', 'mvn package', 'mvn -P deploy package', 'gradle build', './gradlew publishToMavenLocal', 'dotnet nuget add source x', 'gem install x', 'helm pull x', 'npx tsc', 'npx tsc publish', 'make publish', 'git-publish'],
  ...['yarn npm publish --dry-run', 'pnpm publish --dry-run', 'deno publish --dry-run', 'poetry publish --dry-run', 'uv publish --dry-run', 'dart pub publish -n', 'docker compose --dry-run push', 'npx np --preview', 'semantic-release --dry-run', 'npx semantic-release -d', 'release-it --dry-run', 'npx semantic-release --version'],
  ...['goreleaser build', 'goreleaser check', 'goreleaser release --snapshot --clean', 'goreleaser release --skip=announce,publish', 'goreleaser release --skip publish', 'cargo release patch', 'cargo workspaces list', 'cargo ws publish --dry-run', 'rake', 'rake test', 'rake release --dry-run', 'rake release_notes'],
  ...['skopeo inspect docker://a/b', 'skopeo copy docker://a/b dir:x', 'skopeo copy docker://a/b docker-daemon:a/b:1', 'skopeo copy docker://a/b docker://localhost:5000/b', 'crane ls a/b', 'crane pull a/b x.tar', 'crane push x.tar localhost:5000/b', 'oras pull a/b', 'oras push localhost:5000/x:1 x.json', 'nerdctl push localhost:5000/x'],
  ...['./gradlew jibDockerBuild', './gradlew :app:jibBuildTar', 'mvn jib:dockerBuild', 'python setup.py sdist bdist_wheel', 'python setup.py --dry-run sdist upload', 'python tools/upload.py upload', 'docker-compose build', 'npx --package np tsc', 'pnpm --filter np build', 'npx changeset version', 'changeset status'],
]
