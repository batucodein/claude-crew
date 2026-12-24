// What the real programs asked their servers for, line by line: gh 2.88.1, and az (azure-cli-core 2.94.1 with the extension
// azure-devops 1.0.13), each run against a stand-in for its server. tests/truth.test.ts derives from it what a line needs
// and holds src/core/remote.ts against that. All names are invented.
//
// `line -> what it asked for`: the steps of a GraphQL change by their names, any other call that is no GET by its method
// and its path (`~` is the repository the line was typed in; for Azure DevOps what stands behind `_apis/`), `reads`
// where it only read, `nothing` where it asked for nothing. In brackets what the call said that decides: `(pull)` the thing
// is a pull request, `(APPROVE)` the review approves, `(as DELETE)` a header puts that method in place of the one of the
// call. The same line may stand there twice: `gh issue close 12` where 12 is an issue, and where it is a pull request.
// For az a third part is the text of the file `f` that the line names.

export const GH_ASKED = `
gh pr list -> reads
gh issue list -> reads
gh run list -> reads
gh workflow list -> reads
gh release list -> reads
gh label list -> reads
gh gist list -> reads
gh repo list -> reads
gh secret list -> reads
gh variable list -> reads
gh cache list -> reads
gh project list -> reads
gh ruleset list -> reads
gh codespace list -> reads
gh extension list -> nothing
gh alias list -> nothing
gh ssh-key list -> reads
gh gpg-key list -> reads
gh org list -> reads
gh pr view 12 -> reads
gh pr diff 12 -> reads
gh pr checks 12 -> reads
gh pr checkout 12 -> reads
gh run view 12 -> reads
gh run watch 12 -> reads
gh run download 12 -> reads
gh issue view 3 --comments -> reads
gh issue status -> reads
gh release view v1 -> reads
gh repo clone a/b -> reads
gh repo view -> reads
gh repo deploy-key list -> reads
gh search prs --author @me -> reads
gh status -> reads
gh browse 12 -> nothing
gh co 12 -> reads
gh auth status -> reads
gh ruleset check main -> reads
gh config get editor -> nothing
gh api repos/a/b/pulls/3/comments --paginate -> reads
gh api --method=get repos/a/b -> reads
gh -R a/b pr view 3 -> reads
gh pr --repo a/b view 3 -> reads
gh pr ready 12 -> markPullRequestReadyForReview
gh pr lock 12 -> lockLockable(pull)
gh pr unlock 12 -> unlockLockable(pull)
gh pr revert 12 -> revertPullRequest
gh pr update-branch 12 -> updatePullRequestBranch
gh pr close 12 -> closePullRequest
gh pr reopen 12 -> reopenPullRequest
gh pr review 12 --comment -b ok -> addPullRequestReview(COMMENT)
gh pr review 12 --request-changes --body no -> addPullRequestReview(REQUEST_CHANGES)
gh api -X PATCH repos/a/b/pulls/3 -f title=x -> PATCH repos/a/b/pulls/3
gh api repos/a/b/pulls -f title=x -f head=y -> POST repos/a/b/pulls
gh api repos/{owner}/{repo}/pulls/3/comments -f body=x -> POST ~/pulls/3/comments
gh api repos/a/b/pulls/3/reviews -f event=COMMENT -f body=x -> POST repos/a/b/pulls/3/reviews
gh api /repos/a/b/pulls/3/requested_reviewers -f 'reviewers[]=x' -> POST repos/a/b/pulls/3/requested_reviewers
gh api -X PATCH repos/a/b/pulls/comments/9 -f body=x -> PATCH repos/a/b/pulls/comments/9
gh api -X DELETE repos/a/b/pulls/comments/9 -> DELETE repos/a/b/pulls/comments/9
gh api -X PUT repos/a/b/pulls/3/update-branch -> PUT repos/a/b/pulls/3/update-branch
gh api repos/a/b/pulls/3/reviews/9/events -f event=COMMENT -> POST repos/a/b/pulls/3/reviews/9/events
gh pr merge --auto --squash -> enablePullRequestAutoMerge
gh pr review 12 --approve -> addPullRequestReview(APPROVE)
gh api -X PUT repos/a/b/pulls/3/merge -> PUT repos/a/b/pulls/3/merge
gh api -X PUT repos/a/b/pulls/3/reviews/9/dismissals -f message=x -> PUT repos/a/b/pulls/3/reviews/9/dismissals
gh api -X POST repos/a/b/pulls/3/reviews?event=APPROVE -> POST repos/a/b/pulls/3/reviews (APPROVE)
gh api -f event=APPROVE repos/a/b/pulls/3/reviews/9/events -> POST repos/a/b/pulls/3/reviews/9/events (APPROVE)
gh issue close 12 -> closeIssue
gh issue close 12 -> closePullRequest
gh issue reopen 12 -> reopenIssue
gh issue reopen 12 -> reopenPullRequest
gh issue lock 12 -> lockLockable
gh issue unlock 12 -> unlockLockable
gh issue pin 12 -> pinIssue
gh issue unpin 12 -> unpinIssue
gh label create bug -> POST ~/labels
gh project link 1 -> linkProjectV2ToRepository
gh api repos/a/b/issues -f title=x -> POST repos/a/b/issues
gh api repos/a/b/issues/3/comments -f body=x -> POST repos/a/b/issues/3/comments
gh api repos/a/b/labels -f name=x -> POST repos/a/b/labels
gh api repos/a/b/milestones -f title=x -> POST repos/a/b/milestones
gh workflow run ci.yml -> POST ~/actions/workflows/5/dispatches
gh run rerun 12 -> POST ~/actions/runs/12/rerun
gh run cancel 12 -> POST ~/actions/runs/12/cancel
gh api -X POST repos/a/b/actions/workflows/ci.yml/dispatches -f ref=main -> POST repos/a/b/actions/workflows/ci.yml/dispatches
gh api -X POST repos/a/b/actions/runs/12/rerun -> POST repos/a/b/actions/runs/12/rerun
gh api -X POST repos/a/b/actions/runs/12/cancel -> POST repos/a/b/actions/runs/12/cancel
gh release create v1 -> POST ~/releases
gh release new v1 -> POST ~/releases
gh release delete v1 -> DELETE ~/releases/8
gh gist edit x -> reads
gh api repos/a/b/releases -f tag_name=v1 -> POST repos/a/b/releases
gh api repos/a/b/git/refs -f ref=refs/heads/x -f sha=1 -> POST repos/a/b/git/refs
gh api -X DELETE repos/a/b/git/refs/heads/x -> DELETE repos/a/b/git/refs/heads/x
gh api -X PUT repos/a/b/contents/a.ts -f message=x -> PUT repos/a/b/contents/a.ts
gh api repos/a/b/merges -f base=main -> POST repos/a/b/merges
gh repo fork -> POST ~/forks
gh repo sync -> reads
gh repo deploy-key add k.pub -> POST ~/keys
gh secret set TOKEN -> PUT ~/actions/secrets/TOKEN
gh variable set X -> POST ~/actions/variables
gh workflow enable ci.yml -> PUT ~/actions/workflows/5/enable
gh workflow disable ci.yml -> PUT ~/actions/workflows/5/disable
gh run delete 12 -> DELETE ~/actions/runs/12
gh cache delete 12 -> DELETE ~/actions/caches/12
gh issue delete 12 -> deleteIssue
gh ssh-key add k.pub -> POST user/keys
gh gpg-key add k.pub -> POST user/gpg_keys
gh auth token -> prints the login
gh auth setup-git -> nothing
gh api -X PUT repos/a/b/pulls/{branch} -> PUT repos/a/b/pulls/crew/orders/W-3
gh api -X PUT repos/a/b/pulls/1:branch -> PUT repos/a/b/pulls/1crew/orders/W-3
gh api -X POST repos/a/b/labels/bug -H X-HTTP-Method-Override:DELETE -> POST repos/a/b/labels/bug (DELETE)
gh repo create x -h https://x --public -> createRepository
gh config set editor vi -> nothing
gh api -X DELETE repos/a/b -> DELETE repos/a/b
gh api -X PUT repos/a/b/collaborators/x -> PUT repos/a/b/collaborators/x
gh api -X DELETE repos/a/b/actions/runs/12 -> DELETE repos/a/b/actions/runs/12
gh api -X POST repos/a/b/actions/runs/12/approve -> POST repos/a/b/actions/runs/12/approve
gh api -X POST repos/a/b/actions/runs/12/pending_deployments -> POST repos/a/b/actions/runs/12/pending_deployments
gh api -X DELETE repos/a/b/labels/bug -> DELETE repos/a/b/labels/bug
gh api -X PATCH repos/a/b/pulls/../../../x -> PATCH repos/a/b/pulls/../../../x
gh api -X POST user/repos -f name=x -> POST user/repos
gh api graphql --input change.json -> mergePullRequest
gh -> nothing
gh help pr -> nothing
gh version -> nothing
gh completion -s zsh -> nothing
gh pr -> nothing
gh api --help -> nothing
gh pr create --title x --body y -> createPullRequest
gh pr new --title x --body y -> createPullRequest
gh pr edit 12 --title x -> updatePullRequest
gh pr comment 12 --body x -> addComment(pull)
gh issue create --title x --body y -> createIssue
gh issue new --title x --body y -> createIssue
gh issue edit 3 --title x -> updateIssue
gh issue comment 3 --body x -> addComment
gh issue transfer 3 a/b -> transferIssue
gh label edit bug --name fault -> PATCH ~/labels/bug
gh label clone a/b -> POST ~/labels
gh pr merge 12 --squash -> mergePullRequest
gh pr merge 12 --merge -> mergePullRequest
gh pr merge 12 --rebase -> mergePullRequest
gh pr --repo a/b merge 12 --merge -> mergePullRequest
gh release create v2 --notes x -> POST ~/releases
gh release new v2 --notes x -> POST ~/releases
gh release edit v1 --draft=false -> PATCH ~/releases/8
gh release delete v1 --yes -> DELETE ~/releases/8
gh release delete-asset v1 x.txt --yes -> DELETE ~/releases/assets/9
gh release upload v1 x.txt --clobber -> DELETE ~/releases/assets/9, POST ~/releases/8/assets
gh gist create x.txt -> POST gists
gh gist delete x --yes -> DELETE gists/x
gh gist edit x -d y -> POST gists/x
gh gist rename x x.txt y.txt -> POST gists/x
gh gist view x -> reads
gh gist clone x -> reads
gh project create --owner @me --title x -> createProjectV2
gh project edit 1 --owner @me --title x -> updateProjectV2
gh project close 1 --owner @me -> updateProjectV2
gh project copy 1 --title x --source-owner @me --target-owner @me -> copyProjectV2
gh project delete 1 --owner @me -> deleteProjectV2
gh project field-create 1 --owner @me --name x --data-type TEXT -> createProjectV2Field
gh project field-delete --id x -> deleteProjectV2Field
gh project item-add 1 --owner @me --url https://github.com/acme/shop/issues/3 -> addProjectV2ItemById
gh project item-create 1 --owner @me --title x -> addProjectV2DraftIssue
gh project item-archive 1 --owner @me --id x -> archiveProjectV2Item
gh project item-edit --id DI_x --title x -> updateProjectV2DraftIssue
gh project item-delete 1 --owner @me --id x -> deleteProjectV2Item
gh project link 1 --owner acme --repo acme/shop -> linkProjectV2ToRepository
gh project unlink 1 --owner acme --repo acme/shop -> unlinkProjectV2FromRepository
gh project mark-template 1 --owner acme -> markProjectV2AsTemplate
gh project view 1 --owner @me -> reads
gh project field-list 1 --owner @me -> reads
gh project item-list 1 --owner @me -> reads
gh repo delete a/b --yes -> DELETE repos/a/b
gh repo edit --visibility public --accept-visibility-change-consequences -> PATCH ~
gh repo rename shop2 --yes -> PATCH ~
gh repo archive a/b --yes -> archiveRepository
gh repo unarchive a/b --yes -> unarchiveRepository
gh repo sync a/b -> POST repos/a/b/merge-upstream
gh repo set-default acme/shop -> reads
gh repo deploy-key delete 4 -> DELETE ~/keys/4
gh secret delete TOKEN -> DELETE ~/actions/secrets/TOKEN
gh secret remove TOKEN -> DELETE ~/actions/secrets/TOKEN
gh variable delete X -> DELETE ~/actions/variables/X
gh variable get X -> reads
gh label delete bug --yes -> DELETE ~/labels/bug
gh ssh-key delete 4 --yes -> DELETE user/keys/4
gh gpg-key delete ABCD --yes -> DELETE user/gpg_keys/4
gh label create later --force -> POST ~/labels
gh issue develop 3 -> createLinkedBranch
gh issue develop 3 --name x --base main -> createLinkedBranch
gh api graphql -f query='mutation { addComment(input: {subjectId: "I_x", body: "y"}) { clientMutationId } }' -> addComment
gh pr status -> reads
gh pr create --title x --base main --body y -> createPullRequest
gh pr create --title x --head crew/orders/W-4 --body y -> createPullRequest
gh pr create --title x --draft --body y -> createPullRequest
gh pr create --title x --fill -> createPullRequest
gh pr create --title x --fill-first -> createPullRequest
gh pr create --title x --fill-verbose -> createPullRequest
gh pr create --title x --label bug --body y -> createPullRequest, updatePullRequest
gh pr create --title x --reviewer ada --body y -> createPullRequest, requestReviewsByLogin
gh pr create --title x --assignee ada --body y -> createPullRequest, updatePullRequest
gh pr create --title x --milestone M1 --body y -> createPullRequest, updatePullRequest
gh pr create --title x --no-maintainer-edit --body y -> createPullRequest
gh pr edit 12 --title x --body y -> updatePullRequest
gh pr edit 12 --title x --base main -> updatePullRequest
gh pr edit 12 --title x --add-label later -> updatePullRequest, addLabelsToLabelable(pull)
gh pr edit 12 --title x --remove-label bug -> removeLabelsFromLabelable(pull), updatePullRequest
gh pr edit 12 --title x --add-reviewer ada -> requestReviewsByLogin, updatePullRequest
gh pr edit 12 --title x --remove-reviewer ada -> requestReviewsByLogin, updatePullRequest
gh pr edit 12 --title x --add-assignee ada -> replaceActorsForAssignable(pull), updatePullRequest
gh pr edit 12 --title x --remove-assignee ada -> replaceActorsForAssignable(pull), updatePullRequest
gh pr edit 12 --title x --milestone M1 -> updatePullRequest
gh pr edit 12 --title x --remove-milestone -> updatePullRequest
gh pr comment 12 --body y --edit-last -> updateIssueComment(pull)
gh pr comment 12 --body y --create-if-none --edit-last -> updateIssueComment(pull)
gh pr ready 12 --undo -> convertPullRequestToDraft
gh pr close 12 --comment x -> addComment(pull), closePullRequest
gh pr reopen 12 --comment x -> addComment(pull), reopenPullRequest
gh pr update-branch 12 --rebase -> updatePullRequestBranch
gh pr merge 12 --squash --disable-auto -> disablePullRequestAutoMerge
gh pr merge 12 --squash --delete-branch -> mergePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr merge 12 --squash --subject x -> mergePullRequest
gh pr merge 12 --squash --body y -> mergePullRequest
gh pr merge 12 --squash --match-head-commit 1111111111111111111111111111111111111111 -> mergePullRequest
gh issue create --title x --label bug --body y -> createIssue
gh issue edit 3 --title x --body y -> updateIssue
gh issue edit 3 --title x --add-label later -> updateIssue, addLabelsToLabelable
gh issue edit 3 --title x --remove-label bug -> updateIssue, removeLabelsFromLabelable
gh issue edit 3 --title x --add-assignee ada -> replaceActorsForAssignable, updateIssue
gh issue edit 3 --title x --remove-assignee ada -> replaceActorsForAssignable, updateIssue
gh issue edit 3 --title x --milestone M1 -> updateIssue
gh issue edit 3 --title x --remove-milestone -> updateIssue
gh issue comment 3 --body y --edit-last -> updateIssueComment
gh issue comment 3 --body y --create-if-none --edit-last -> updateIssueComment
gh issue close 3 --comment x -> addComment, closeIssue
gh issue close 3 --comment x --reason completed -> addComment, closeIssue
gh issue close 3 --comment x --duplicate-of 4 -> addComment, closeIssue
gh issue reopen 3 --comment x -> addComment, reopenIssue
gh run rerun 12 --failed -> POST ~/actions/runs/12/rerun-failed-jobs
gh run rerun 12 --failed --job 3 -> POST ~/actions/jobs/3/rerun
gh run rerun 12 --failed --debug -> POST ~/actions/runs/12/rerun-failed-jobs
gh workflow view ci.yml -> reads
gh workflow run ci.yml --ref main -> POST ~/actions/workflows/5/dispatches
gh api repos/{owner}/{repo}/pulls --method GET --raw-field k=v -> reads
gh api repos/{owner}/{repo}/pulls --method GET --slurp --paginate -> reads
gh api repos/{owner}/{repo}/pulls --method GET --jq . -> reads
gh api repos/acme/shop/issues --cache 1h -> reads
gh api repos/acme/shop/issues --header X-HTTP-Method-Override:DELETE -> GET ~/issues (DELETE)
gh api repos/acme/shop/issues --hostname github.com -> reads
gh browse -> nothing
gh cache delete npm --ref refs/heads/main -> DELETE ~/actions/caches
gh codespace view -c space -> reads
gh config list -> nothing
gh extension search x -> reads
gh gist create x.txt --desc x -> POST gists
gh issue comment 3 --body-file c.json -> addComment
gh issue comment 3 --yes --delete-last -> deleteIssueComment
gh issue create --title x --body y --project Board -> createIssue, addProjectV2ItemById
gh issue edit 3 --title x --add-project Board -> addProjectV2ItemById, updateIssue
gh issue edit 3 --body-file c.json -> updateIssue
gh issue edit 3 --title x --remove-project Board -> updateIssue, deleteProjectV2Item
gh issue lock 3 --reason spam -> lockLockable
gh label clone a/b --force -> POST ~/labels
gh label edit bug --description x -> PATCH ~/labels/bug
gh pr close 12 --delete-branch -> closePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr comment 12 --body-file c.json -> addComment(pull)
gh pr comment 12 --yes --delete-last -> deleteIssueComment(pull)
gh pr create --title x --body-file c.json -> createPullRequest
gh pr create --title x --body y --dry-run=false -> createPullRequest
gh pr create --title x --body y --project Board -> createPullRequest, addProjectV2ItemById
gh pr edit 12 --title x --add-project Board -> updatePullRequest, addProjectV2ItemById
gh pr edit 12 --body-file c.json -> updatePullRequest
gh pr edit 12 --title x --remove-project Board -> updatePullRequest, deleteProjectV2Item
gh pr lock 12 --reason spam -> lockLockable(pull)
gh pr merge 12 --squash --admin -> mergePullRequest
gh pr merge 12 --squash --author-email dev@example.invalid -> mergePullRequest
gh pr merge 12 --squash --body-file c.json -> mergePullRequest
gh pr revert 12 --body y -> revertPullRequest
gh pr revert 12 --body-file c.json -> revertPullRequest
gh pr revert 12 --draft -> revertPullRequest
gh pr revert 12 --title x -> revertPullRequest
gh pr review 12 --comment --body-file c.json -> addPullRequestReview(COMMENT)
gh project copy 1 --title x --source-owner @me --target-owner @me --drafts -> copyProjectV2
gh project edit 1 --owner @me --title x --description x -> updateProjectV2
gh project edit 1 --owner @me --title x --readme x -> updateProjectV2
gh project item-archive 1 --owner @me --id x --undo -> unarchiveProjectV2Item
gh project item-create 1 --owner @me --title x --body y -> addProjectV2DraftIssue
gh project item-edit --id DI_x --title x --body y -> updateProjectV2DraftIssue
gh project item-edit --id x --project-id y --field-id z --clear -> clearProjectV2ItemFieldValue
gh project item-edit --id x --project-id y --field-id z --date 2026-01-02 -> updateProjectV2ItemFieldValue
gh project link 1 --owner acme --team core -> linkProjectV2ToTeam
gh project mark-template 1 --owner acme --undo -> unmarkProjectV2AsTemplate
gh project unlink 1 --owner acme --team core -> unlinkProjectV2FromTeam
gh release create v2 --generate-notes --notes-start-tag v0 -> POST ~/releases/generate-notes, POST ~/releases
gh release delete v1 --yes --cleanup-tag -> DELETE ~/releases/8, DELETE ~/git/refs/tags/v1
gh release download v1 --clobber -> reads
gh release edit v1 --title x -> PATCH ~/releases/8
gh repo autolink list -> reads
gh repo autolink view 1 -> reads
gh repo gitignore list -> reads
gh repo license list -> reads
gh repo sync a/b --branch main -> POST repos/a/b/merge-upstream
gh repo sync a/b --force -> POST repos/a/b/merge-upstream
gh repo sync a/b --source x/y -> POST repos/a/b/merge-upstream
gh ruleset view 1 -> reads
gh run cancel 12 --force -> POST ~/actions/runs/12/force-cancel
gh search issues x -> reads
gh secret delete TOKEN --env prod -> DELETE ~/environments/prod/secrets/TOKEN
gh secret delete TOKEN --org acme -> DELETE orgs/acme/actions/secrets/TOKEN
gh secret delete TOKEN --user -> DELETE user/codespaces/secrets/TOKEN
gh secret set TOKEN --body x --env prod -> PUT ~/environments/prod/secrets/TOKEN
gh secret set TOKEN --body x --org acme --no-repos-selected -> PUT orgs/acme/actions/secrets/TOKEN
gh variable delete X --env prod -> DELETE ~/environments/prod/variables/X
gh variable delete X --org acme -> DELETE orgs/acme/actions/variables/X
gh variable set X --body y --env prod -> POST repositories/77/environments/prod/variables
gh variable set X --body y --org acme -> POST orgs/acme/actions/variables
gh issue edit 3 https://github.com/acme/shop/pull/12 --title x -> updatePullRequest
gh issue comment https://github.com/acme/shop/pull/12 --edit-last -b x -> updateIssueComment(pull)
gh pr -R a/b merge 12 --merge -> mergePullRequest
gh -R a/b pr merge 12 --merge -> mergePullRequest
gh --repo a/b pr merge 12 --merge -> mergePullRequest
gh --repo=a/b pr merge 12 --merge -> mergePullRequest
gh -Ra/b pr merge 12 --merge -> mergePullRequest
gh -R=a/b pr merge 12 --merge -> mergePullRequest
gh pr merge -dR a/b 12 --merge -> mergePullRequest, DELETE repos/a/b/git/refs/heads/crew/orders/W-3
gh pr merge -dRa/b 12 --merge -> mergePullRequest, DELETE repos/a/b/git/refs/heads/crew/orders/W-3
gh pr merge -sdR a/b 12 -> mergePullRequest, DELETE repos/a/b/git/refs/heads/crew/orders/W-3
gh pr close -dR a/b 12 -> closePullRequest, DELETE repos/a/b/git/refs/heads/crew/orders/W-3
gh pr close -dRa/b 12 -> closePullRequest, DELETE repos/a/b/git/refs/heads/crew/orders/W-3
gh pr close 12 -d=true -> closePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr close 12 -d=false -> closePullRequest
gh pr close 12 --delete-branch=true -> closePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr close 12 --delete-branch=1 -> closePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr close 12 --delete-branch=0 -> closePullRequest
gh pr close 12 --delete-branch=F -> closePullRequest
gh pr merge --merge -- 12 -> mergePullRequest
gh pr --help merge 12 -> nothing
gh pr --title x create --body y -> createPullRequest
gh pr -t x create --body y -> createPullRequest
gh pr --body create merge 12 --merge -> mergePullRequest
gh pr --subject view merge 12 --merge -> mergePullRequest
gh pr -t view merge 12 --merge -> mergePullRequest
gh pr -b view merge 12 --merge -> mergePullRequest
gh issue --yes=true delete 3 -> deleteIssue
gh release --yes=true delete v1 -> DELETE ~/releases/8
gh release --cleanup-tag=true delete v1 --yes -> DELETE ~/releases/8, DELETE ~/git/refs/tags/v1
gh repo --yes=true delete a/b -> DELETE repos/a/b
gh pr --approve=true review 12 -> addPullRequestReview(APPROVE)
gh pr review 12 -a=false --comment -b x -> addPullRequestReview(COMMENT)
gh pr review 12 --approve=false --comment -b x -> addPullRequestReview(COMMENT)
gh pr review 12 --comment=false --approve -> addPullRequestReview(APPROVE)
gh pr review 12 -c=false -a -> addPullRequestReview(APPROVE)
gh pr review 12 -c=0 -a -> addPullRequestReview(APPROVE)
gh pr review 12 --comment=F --approve -> addPullRequestReview(APPROVE)
gh pr review 12 --comment=0 -a -> addPullRequestReview(APPROVE)
gh repo new acme/new --public -> createRepository
gh variable remove X -> DELETE ~/actions/variables/X
gh gist new x.txt -> POST gists
gh rs list -> reads
gh rs ls -> reads
gh cs list -> reads
gh cs ls -> reads
gh ext list -> nothing
gh ext ls -> nothing
gh extensions list -> nothing
gh repo autolink new A- https://example.invalid/ -> POST ~/autolinks
gh repo autolink create A- 'https://example.invalid/<num>' -> POST ~/autolinks
gh repo autolink delete 1 --yes -> DELETE ~/autolinks/1
gh pr comment 12 --edit-last -b x -> updateIssueComment(pull)
gh pr comment 12 --edit-last --create-if-none -b x -> updateIssueComment(pull)
gh pr comment 12 -F x.txt -> addComment(pull)
gh issue comment 3 --edit-last -b x -> updateIssueComment
gh pr edit 12 --add-project Board -> updatePullRequest, addProjectV2ItemById
gh pr edit 12 --remove-project Board -> updatePullRequest, deleteProjectV2Item
gh pr edit 12 --add-label later --remove-label bug --add-reviewer ada --add-assignee ada --milestone M1 -> requestReviewsByLogin, removeLabelsFromLabelable(pull), replaceActorsForAssignable(pull), addLabelsToLabelable(pull), updatePullRequest
gh pr edit 12 --base feature -> updatePullRequest
gh pr create --title x --body y --label bug --reviewer ada --assignee ada --milestone M1 -> createPullRequest, updatePullRequest, requestReviewsByLogin
gh pr create --title x --body y --reviewer acme/core -> createPullRequest, requestReviewsByLogin
gh pr create --title x --body y --head stranger:feature -> createPullRequest
gh pr create -fd -> createPullRequest
gh issue edit 3 --add-project Board -> updateIssue, addProjectV2ItemById
gh issue edit 3 --remove-project Board -> updateIssue, deleteProjectV2Item
gh pr merge 12 --merge -> enablePullRequestAutoMerge
gh pr merge 12 -> enablePullRequestAutoMerge
gh pr merge 12 --merge --admin -> mergePullRequest
gh pr merge 12 --merge -d -> mergePullRequest
gh pr merge 12 --merge -d -> mergePullRequest, DELETE ~/git/refs/heads/crew/orders/W-3
gh pr close 12 -d -> closePullRequest
gh issue close 12 --comment x -> addComment(pull), closePullRequest
gh issue comment 12 --body x -> addComment(pull)
gh issue comment 12 --edit-last --body x -> updateIssueComment(pull)
gh issue comment 12 --delete-last --yes -> deleteIssueComment(pull)
gh issue edit 12 --title x -> updatePullRequest
gh issue close https://github.com/acme/shop/pull/12 -> closePullRequest
gh issue comment https://github.com/acme/shop/pull/12 -b x -> addComment(pull)
gh pr lock 3 -> lockLockable(pull)
gh pr edit 3 --title x -> updatePullRequest
gh release delete v1 --cleanup-tag --yes -> DELETE ~/releases/8, DELETE ~/git/refs/tags/v1
gh release delete v1 --cleanup-tag=true -y -> DELETE ~/releases/8, DELETE ~/git/refs/tags/v1
gh release delete v1 --cleanup-tag=false -y -> DELETE ~/releases/8
gh release edit v1 --tag v3 -> PATCH ~/releases/8
gh release edit v1 --target feature -> PATCH ~/releases/8
gh release create v9 --target feature --notes x -> POST ~/releases
gh issue develop --list=true 3 -> reads
gh issue develop -c 3 -> createLinkedBranch
gh issue transfer 3 x/y -> transferIssue
gh issue close 3 --duplicate-of https://github.com/x/y/issues/4 -> closeIssue
gh issue close 3 -r 'not planned' -> closeIssue
gh project edit 1 --owner acme --visibility PRIVATE -> updateProjectV2(public)
gh project close 1 --owner acme --undo -> updateProjectV2
gh project item-archive 1 --owner acme --id x --undo -> unarchiveProjectV2Item
gh project item-edit --id x --project-id y --field-id z --text t -> updateProjectV2ItemFieldValue
gh project copy 1 --source-owner acme --target-owner acme --title x --drafts -> copyProjectV2
gh workflow run ci.yml -f a=b -> POST ~/actions/workflows/5/dispatches
gh workflow run ci.yml -F a=@secret.txt -> POST ~/actions/workflows/5/dispatches
gh workflow run ci.yml -r feature -> POST ~/actions/workflows/5/dispatches
gh workflow run 'CI Build' -> POST ~/actions/workflows/5/dispatches
gh workflow run a/../../../../x/y/actions/workflows/ci.yml -> POST ~/actions/workflows/5/dispatches
gh run rerun --job 3 -> POST ~/actions/jobs/3/rerun
gh run rerun 12/../../../../../x/y/actions/runs/7 -> POST ~/actions/runs/7/rerun
gh run rerun --job ../../../../x/y/actions/jobs/7 -> POST ~/actions/jobs/7/rerun
gh run view --job 3 --log -> reads
gh run view --job 3 -> reads
gh run view 12/../../../../../x/y/actions/runs/7 -> reads
gh label edit bug -n fault -> PATCH ~/labels/bug
gh cache delete npm -> DELETE ~/actions/caches
gh secret set -f vars.env -> PUT ~/actions/secrets/A
gh repo fork --clone -> POST ~/forks
gh repo fork a/b --clone=false -> POST repos/a/b/forks
gh repo sync --force -> reads
gh repo sync acme/shop --branch feature -> POST ~/merge-upstream
gh repo sync -b crew/orders/W-4 -> reads
gh repo edit --add-topic x -> PUT ~/topics
gh repo edit --default-branch feature -> PATCH ~
gh repo rename x --yes -R a/b -> PATCH repos/a/b
gh gist create --public x.txt -> POST gists
gh gist create secret.txt -> POST gists
gh auth status -at -> prints the login
gh auth status --show-token=true -> prints the login
gh auth status -t=true -> prints the login
gh auth status --json hosts --show-token -> prints the login
gh auth status --hostname github.com -t -> prints the login
gh extension upgrade --all -> nothing
gh pr revert 12 --draft --title x --body y -> revertPullRequest
gh api repos/{owner}/{repo}/pulls/12/comments/7/replies -f body=x -> POST ~/pulls/12/comments/7/replies
gh api -X POST repos/{owner}/{repo}/pulls/12/comments/7/replies -f body=@secret.txt -> POST ~/pulls/12/comments/7/replies
gh api repos/{owner}/{repo}/pulls/12/comments/7/replies -F body=@secret.txt -> POST ~/pulls/12/comments/7/replies
gh api repos/{owner}/{repo}/pulls/12/reviews -f event=APPROVE -> POST ~/pulls/12/reviews (APPROVE)
gh api repos/{owner}/{repo}/pulls/12/reviews -F event=APPROVE -> POST ~/pulls/12/reviews (APPROVE)
gh api repos/{owner}/{repo}/pulls/12/reviews -f body=x -> POST ~/pulls/12/reviews
gh api repos/:owner/:repo/pulls/12/merge -X PUT -> PUT ~/pulls/12/merge
gh api repos/{owner}/{repo}/pulls/12/merge --method=PUT -> PUT ~/pulls/12/merge
gh api -iX PUT repos/a/b/pulls/3/merge -> PUT repos/a/b/pulls/3/merge
gh api -iXPUT repos/a/b/pulls/3/merge -> PUT repos/a/b/pulls/3/merge
gh api -X=PUT repos/a/b/pulls/3/merge -> PUT repos/a/b/pulls/3/merge
gh api --method put repos/a/b/pulls/3/merge -> PUT repos/a/b/pulls/3/merge
gh api -X PUT -X GET repos/a/b/pulls/3/merge -> reads
gh api --method '' repos/a/b/issues -f title=x -> reads
gh api -X GET repos/a/b/issues -f title=x -> reads
gh api -X GET repos/a/b/issues --input c.json -> reads
gh api repos/a/b/issues --input c.json -> POST repos/a/b/issues
gh api repos/a/b/issues --input '' -> reads
gh api repos/a/b/issues -ftitle=x -> POST repos/a/b/issues
gh api repos/a/b/issues -f=title=x -> POST repos/a/b/issues
gh api repos/a/b/issues --raw-field=title=x -> POST repos/a/b/issues
gh api repos/a/b/issues -Ftitle=x -> POST repos/a/b/issues
gh api repos/a/b/issues -if title=x -> POST repos/a/b/issues
gh api repos/a/b/issues -iftitle=x -> POST repos/a/b/issues
gh api --cache 1h repos/a/b/issues -f title=x -> POST repos/a/b/issues
gh api repos/a/b/issues -H X-HTTP-Method-Override:PUT -> GET repos/a/b/issues (PUT)
gh api repos/a/b/issues -HX-HTTP-Method-Override:PUT -> GET repos/a/b/issues (PUT)
gh api repos/a/b/issues --header=X-HTTP-Method-Override:PUT -> GET repos/a/b/issues (PUT)
gh api repos/a/b/pulls/3/merge -X PUT -H 'x-http-method-override: GET' -> PUT repos/a/b/pulls/3/merge (GET)
gh api --hostname -XPUT repos/a/b -> reads
gh api -- repos/a/b -> reads
gh api -X DELETE -- repos/a/b/git/refs/heads/x -> DELETE repos/a/b/git/refs/heads/x
gh api --paginate repos/a/b/issues -f title=x -> POST repos/a/b/issues
gh api --paginate -X GET repos/a/b/issues -f state=all -> reads
gh api //repos/a/b/pulls/3/merge -X PUT -> PUT /repos/a/b/pulls/3/merge
gh api repos/a/b/pulls/3/merge/ -X PUT -> PUT repos/a/b/pulls/3/merge/
gh api 'repos/a/b/issues/3/../../pulls/3/merge' -X PUT -> PUT repos/a/b/issues/3/../../pulls/3/merge
gh api 'repos/a/b/issues/3%2F..%2F..%2Fpulls/3/merge' -X PUT -> PUT repos/a/b/issues/3/../../pulls/3/merge
gh api 'repos/a/b/issues/3/comments#/x' -f body=x -> POST repos/a/b/issues/3/comments
gh api repos/a/b/issues/3 -X PATCH -f state=closed -> PATCH repos/a/b/issues/3
gh api repos/a/b/issues/3/labels -f labels[]=x -> POST repos/a/b/issues/3/labels
gh api -X DELETE repos/a/b/issues/3/labels/x -> DELETE repos/a/b/issues/3/labels/x
gh api -X DELETE repos/a/b/milestones/1 -> DELETE repos/a/b/milestones/1
gh api -X PUT repos/a/b/issues/3/lock -> PUT repos/a/b/issues/3/lock
gh api repos/a/b/labels/bug -X PATCH -f new_name=x -> PATCH repos/a/b/labels/bug
gh api repos/a/b/actions/workflows/ci.yml/enable -X PUT -> PUT repos/a/b/actions/workflows/ci.yml/enable
gh api repos/a/b/actions/runs/12/force-cancel -X POST -> POST repos/a/b/actions/runs/12/force-cancel
gh api repos/a/b/actions/jobs/3/rerun -X POST -> POST repos/a/b/actions/jobs/3/rerun
gh api repos/a/b/actions/caches?key=npm -X DELETE -> DELETE repos/a/b/actions/caches
gh api repos/a/b/releases/generate-notes -f tag_name=v2 -> POST repos/a/b/releases/generate-notes
gh api repos/a/b/releases/8 -X DELETE -> DELETE repos/a/b/releases/8
gh api repos/a/b/git/tags -f tag=v2 -> POST repos/a/b/git/tags
gh api repos/a/b/git/refs/heads/x -X PATCH -f sha=1 -> PATCH repos/a/b/git/refs/heads/x
gh api repos/a/b/branches/x/rename -f new_name=y -> POST repos/a/b/branches/x/rename
gh api repos/a/b/branches/main/protection -X DELETE -> DELETE repos/a/b/branches/main/protection
gh api repos/a/b/merge-upstream -f branch=main -> POST repos/a/b/merge-upstream
gh api repos/a/b/pulls/3/requested_reviewers -X DELETE -f reviewers[]=x -> DELETE repos/a/b/pulls/3/requested_reviewers
gh api repos/a/b/pulls/3/reviews/9 -X DELETE -> DELETE repos/a/b/pulls/3/reviews/9
gh api repos/a/b/deployments -f ref=x -> POST repos/a/b/deployments
gh api gists -f public=true -> POST gists
gh api user/repos -f name=x -> POST user/repos
gh api /graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> mergePullRequest
gh api https://api.github.com/graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> mergePullRequest
gh api graphql -F query=@change.graphql -> mergePullRequest
gh api graphql --input=change.json -> mergePullRequest
gh api graphql -F query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> mergePullRequest
gh api graphql -f query='query A { viewer { login } } mutation B { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -f operationName=B -> mergePullRequest
gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> enablePullRequestAutoMerge
gh api graphql -f query='mutation { addPullRequestReview(input: {pullRequestId: "PR_x", event: APPROVE}) { clientMutationId } }' -> addPullRequestReview(APPROVE)
gh api graphql -f query='mutation { addPullRequestReview(input: {pullRequestId: "PR_x", event: COMMENT, body: "y"}) { clientMutationId } }' -> addPullRequestReview(COMMENT)
gh api graphql -f query='mutation { a: deleteRef(input: {refId: "x"}) { clientMutationId } }' -> deleteRef
gh api graphql -f query='mutation { createRef(input: {repositoryId: "x", name: "refs/heads/x", oid: "1"}) { clientMutationId } }' -> createRef
gh api graphql -f query='mutation { createCommitOnBranch(input: {message: {headline: "x"}}) { clientMutationId } }' -> createCommitOnBranch
gh api graphql -f query='mutation { mergeBranch(input: {repositoryId: "x", base: "main", head: "y"}) { clientMutationId } }' -> mergeBranch
gh api graphql -f query='mutation { createLinkedBranch(input: {issueId: "I_x", oid: "1"}) { clientMutationId } }' -> createLinkedBranch
gh api graphql -f query='mutation { revertPullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> revertPullRequest
gh api graphql -f query='mutation { deleteProjectV2(input: {projectId: "x"}) { clientMutationId } }' -> deleteProjectV2
gh api graphql -f query='mutation { lockLockable(input: {lockableId: "PR_x"}) { clientMutationId } }' -> lockLockable(pull)
gh api graphql -f query='mutation { closeIssue(input: {issueId: "I_x"}) { clientMutationId } }' -> closeIssue
gh api graphql -f query='mutation { deleteIssue(input: {issueId: "I_x"}) { clientMutationId } }' -> deleteIssue
gh api graphql -f query='mutation { closePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> closePullRequest
gh api graphql --paginate -f query='query { viewer { login } }' -> reads
gh pr comment 12 --body '--help' -> addComment(pull)
gh pr comment 12 --body --help -> addComment(pull)
gh pr comment 12 -b x --help -> nothing
gh pr comment --help 12 -b x -> nothing
gh pr comment 12 -b x --help=0 -> addComment(pull)
gh issue create --title --help --body x -> createIssue
gh release delete v1 --yes --help=false -> DELETE ~/releases/8
gh api repos/a/b/issues -f title=x --help -> nothing
gh search prs --help -> nothing
gh extension --help -> nothing
gh api repos/a/b/pulls/3/codespaces -X POST -> POST repos/a/b/pulls/3/codespaces
gh api repos/a/b/issues/3/sub_issues -F sub_issue_id=1 -> POST repos/a/b/issues/3/sub_issues
gh api repos/a/b/issues/3/assignees -f assignees[]=x -> POST repos/a/b/issues/3/assignees
gh api -X DELETE repos/a/b/issues/comments/9 -> DELETE repos/a/b/issues/comments/9
gh api -X PUT repos/a/b/subscription -F subscribed=true -> PUT repos/a/b/subscription
gh api -X POST repos/a/b/actions/runs/12/deployment_protection_rule -f state=approved -> POST repos/a/b/actions/runs/12/deployment_protection_rule
gh api repos/a/b/actions/workflows/ci.yml/dispatches -f ref=main -> POST repos/a/b/actions/workflows/ci.yml/dispatches
gh api repos/a/b/pulls/3/merge -X PUT -f merge_method=squash -> PUT repos/a/b/pulls/3/merge
gh api graphql -f query='mutation { createIssueType(input: {ownerId: "x"}) { clientMutationId } }' -> createIssueType
gh api graphql -f query='mutation { deleteIssueType(input: {issueTypeId: "x"}) { clientMutationId } }' -> deleteIssueType
gh api graphql -f query='mutation { addComment(input: {subjectId: "PR_x", body: "y"}) { clientMutationId } }' -> addComment(pull)
gh api graphql -f query='mutation { addLabelsToLabelable(input: {labelableId: "PR_x", labelIds: ["y"]}) { clientMutationId } }' -> addLabelsToLabelable(pull)
gh api graphql -f query='mutation { updateIssueComment(input: {id: "IssueComment_on_PullRequest", body: "y"}) { clientMutationId } }' -> updateIssueComment(pull)
gh api graphql -f query='mutation { requestReviews(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> requestReviews
gh api graphql -f query='mutation { requestReviewsByLogin(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> requestReviewsByLogin
gh api graphql -f query='mutation { updateProjectV2(input: {projectId: "x", public: true}) { clientMutationId } }' -> updateProjectV2(public)
gh api graphql -f query='mutation { updateProjectV2(input: {projectId: "x", title: "y"}) { clientMutationId } }' -> updateProjectV2
gh api graphql -f query='mutation { dequeuePullRequest(input: {id: "PR_x"}) { clientMutationId } }' -> dequeuePullRequest
gh api graphql -f query='mutation { disablePullRequestAutoMerge(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> disablePullRequestAutoMerge
gh api graphql -f query='mutation { dismissPullRequestReview(input: {pullRequestReviewId: "x"}) { clientMutationId } }' -> dismissPullRequestReview
gh api graphql -f query='mutation { updatePullRequestBranch(input: {pullRequestId: "PR_x"}) { clientMutationId } }' -> updatePullRequestBranch
gh api graphql -f query='mutation { submitPullRequestReview(input: {pullRequestReviewId: "x", event: APPROVE}) { clientMutationId } }' -> submitPullRequestReview(APPROVE)
gh api graphql -f query='mutation { resolveReviewThread(input: {threadId: "x"}) { clientMutationId } }' -> resolveReviewThread
gh api graphql -f query='mutation { updateRefs(input: {repositoryId: "x"}) { clientMutationId } }' -> updateRefs
gh api graphql -f query='mutation { deleteLabel(input: {id: "x"}) { clientMutationId } }' -> deleteLabel
gh api graphql -f query='mutation { createIssue(input: {repositoryId: "x", title: "y"}) { clientMutationId } }' -> createIssue
gh api graphql -f query='mutation { createDiscussion(input: {repositoryId: "x"}) { clientMutationId } }' -> createDiscussion
gh api graphql -f query='mutation { updateRepository(input: {repositoryId: "x"}) { clientMutationId } }' -> updateRepository
gh api graphql -f query='mutation { createDeployment(input: {x: 1}) { clientMutationId } }' -> createDeployment
gh api graphql -f query='mutation { replaceActorsForAssignable(input: {assignableId: "PR_x"}) { clientMutationId } }' -> replaceActorsForAssignable(pull)
gh project close 1 --owner acme --undo=false -> updateProjectV2
gh project edit 1 --owner acme --description x -> updateProjectV2
gh pr edit 12 --add-reviewer @copilot -> requestReviewsByLogin, updatePullRequest
gh issue edit https://github.com/acme/shop/pull/12 --body https://github.com/acme/shop/pull/3 -> updatePullRequest
gh issue comment 3 --body https://github.com/acme/shop/pull/12 -> addComment
gh release view ../../x -> reads
gh issue develop 3 --list --list=false -> createLinkedBranch
gh issue develop 3 --list=false --list -> reads
gh release delete v1 -y --cleanup-tag=false --cleanup-tag -> DELETE ~/releases/8, DELETE ~/git/refs/tags/v1
`

export const AZ_ASKED = `
az repos list -> reads
az repos pr list -> reads
az repos pr reviewer list --id 3 -> reads
az repos pr work-item list --id 3 -> reads
az repos pr policy list --id 3 -> reads
az repos ref list -> reads
az repos policy list -> reads
az boards area project list -> reads
az boards iteration team list --team x -> reads
az pipelines list -> reads
az pipelines runs list -> reads
az pipelines runs tag list --run-id 3 -> reads
az pipelines runs artifact list --run-id 3 -> reads
az pipelines build list -> reads
az pipelines release list -> reads
az pipelines queue list -> reads
az pipelines variable-group list -> reads
az devops project list -> reads
az devops team list -> reads
az devops service-endpoint list -> reads
az repos show --repository x -> reads
az repos pr show --id 3 -> reads
az boards query --wiql x -> reads
az boards work-item show --id 3 -> reads
az boards work-item relation list-type -> reads
az boards iteration team list-work-items --id x --team x -> reads
az pipelines runs show --id 3 -> reads
az pipelines runs artifact download --run-id 3 --artifact-name x --path /x -> reads
az artifacts universal download --name x --feed x --version 1.0.0 --path /x -> reads
az devops wiki page show --path x --wiki x -> reads
az devops invoke --area git --resource pullRequests -> reads
az rest --url https://dev.azure.com/o/p/_apis/git/pullrequests -> reads
az repos pr create --title x --source-branch crew/orders/W-3 --target-branch main -> POST git/repositories/pullRequests
az repos pr create --title x --source-branch crew/orders/W-3 --target-branch main --description x -> POST git/repositories/pullRequests
az repos pr create --title x --auto-complete false --source-branch crew/orders/W-3 --target-branch main --description x -> POST git/repositories/pullRequests
az repos pr update --id 3 --title x -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --status abandoned -> PATCH git/repositories/x/pullRequests/3 (abandoned)
az repos pr reviewer add --id 3 --reviewers a b -> POST git/repositories/<id>/pullRequests/3/reviewers
az repos pr reviewer remove --id 3 --reviewers a -> DELETE git/repositories/<id>/pullRequests/3/reviewers/<id>
az repos pr work-item add --id 3 --work-items 4 -> PATCH wit/workItems/4
az repos pr work-item remove --id 3 --work-items 4 -> PATCH wit/workItems/3
az repos pr set-vote --id 3 --vote reject -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote -10)
az repos pr set-vote --id 3 --vote wait-for-author -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote -5)
az devops invoke --area git --resource pullRequestThreads --http-method POST --in-file c.json -> POST git/repositories/pullRequests/threads
az rest -m post -u 'https://dev.azure.com/o/p/_apis/git/repositories/r/pullRequests/3/threads?api-version=7.1' --body x -> POST git/repositories/r/pullRequests/3/threads
az rest -m post -u https://dev.azure.com/o/p/_apis/git/repositories/reviewers/pullRequests/3/threads/4/comments --body x -> POST git/repositories/reviewers/pullRequests/3/threads/4/comments
az repos pr update --id 3 --status completed -> PATCH git/repositories/x/pullRequests/3 (completed)
az repos pr update --id 3 --stat completed -> PATCH git/repositories/x/pullRequests/3 (completed)
az repos pr update --id 3 --auto-complete -> PATCH git/repositories/x/pullRequests/3 (autoComplete)
az repos pr update --id 3 --bypass-policy -> PATCH git/repositories/x/pullRequests/3 (bypassPolicy)
az devops invoke --area git --resource pullRequestReviewers --http-method PUT --in-file vote.json -> PUT git/repositories/pullRequests/reviewers (vote 10)
az rest --method put --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/reviewers/x --body x -> PUT git/repositories/r/pullrequests/3/reviewers/x
az repos pr set-vote --id 3 --vote approve -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 10)
az repos pr set-vote --id 3 --vote approve-with-suggestions -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 5)
az boards work-item create --title x --type Bug -> POST wit/workItems/$Bug
az boards work-item update --id 3 --state Closed -> PATCH wit/workItems/3
az boards work-item update --id 3 --state Closed --title y -> PATCH wit/workItems/3
az boards work-item delete --id 3 --yes -> DELETE wit/workItems/3
az boards work-item relation add --id 3 --relation-type parent --target-id 4 -> PATCH wit/workItems/3
az boards work-item relation remove --id 3 --relation-type parent --target-id 4 --yes -> PATCH wit/workItems/3
az devops wiki page create --path x --wiki x --content x -> PUT wiki/wikis/x/pages
az devops wiki page update --path x --wiki x --version 1.0.0 --content x -> PUT wiki/wikis/x/pages
az devops invoke --area wiki --resource pages --http-method PUT -> PUT wiki/wikis/pages
az rest --method put --url 'https://dev.azure.com/o/p/_apis/wiki/wikis/w/pages?path=x' -> PUT wiki/wikis/w/pages
az pipelines run --name ci -> POST build/Builds
az pipelines run --name ci --id 3 -> POST build/Builds
az pipelines build queue --definition-id 3 -> POST build/Builds
az pipelines release create --definition-id 3 -> POST sdk/p-project/shop/p-releaseId
az pipelines runs tag add --run-id 3 --tags x -> PUT build/builds/3/tags/x
az pipelines runs tag delete --run-id 3 --tag x -> DELETE build/builds/3/tags/x
az pipelines runs artifact upload --run-id 3 --path x --artifact-name x -> starts pipelineartifact publish
az repos pr policy queue --id 3 --evaluation-id 11111111-2222-3333-4444-555555555555 -> PATCH policy/evaluations/<id>
az devops invoke --area pipelines --resource runs --http-method POST -> POST Pipelines/runs
az devops invoke --area build --resource builds --http-method POST -> POST build/Builds
az rest --method post --url https://dev.azure.com/o/p/_apis/pipelines/3/runs -> POST pipelines/3/runs
az artifacts universal publish --name x --feed x --version 1.0.0 --path /x -> starts universal publish
az repos ref create --name heads/x --object-id aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --repository x -> POST git/repositories/x/refs
az repos ref delete --name heads/x -> POST git/repositories/refs
az repos ref delete --name heads/x --repository x -> POST git/repositories/x/refs
az repos ref lock --name heads/x -> PATCH git/repositories/refs
az repos ref lock --name heads/x --repository x -> PATCH git/repositories/x/refs
az repos ref unlock --name heads/x -> PATCH git/repositories/refs
az repos ref unlock --name heads/x --repository x -> PATCH git/repositories/x/refs
az repos create --name x -> POST git/repositories
az repos delete --id x --yes -> DELETE git/repositories/x
az repos update --repository x --default-branch y -> PATCH git/repositories/<id>
az repos policy approver-count update --id 3 -> PUT policy/configurations/3
az boards work-item delete --id 3 --destroy --yes -> DELETE wit/workItems/3 (destroy)
az boards area project create --name x -> POST wit/classificationNodes/areas
az pipelines delete --id 3 --yes -> DELETE build/Definitions/3
az pipelines variable-group create --name x --variables a=b -> POST distributedtask/variablegroups
az devops project create --name x -> POST projects
az devops wiki create --name x -> POST wiki/wikis
az devops wiki page delete --path x --wiki x --yes -> DELETE wiki/wikis/x/pages
az devops invoke --area git --resource pullRequests --http-method PATCH --in-file x.json -> PATCH git/pullRequests
az devops invoke --area build --resource builds --http-method DELETE -> DELETE build/Builds
az rest --method patch --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3 --body x -> PATCH git/repositories/r/pullrequests/3
az rest --method patch --url https://management.azure.com/x --uri https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads -> PATCH git/repositories/r/pullrequests/3/threads
az rest --method patch --url https://dev.azure.com/o/p/_apis/wit/workitems/3 --url https://dev.azure.com/o/_apis/x -> PATCH x
az rest --method patch --url https://dev.azure.com/o/p/_apis/git/repositories/threads/pullrequests/3 -> PATCH git/repositories/threads/pullrequests/3
az rest --method post --headers X-HTTP-Method-Override=DELETE --url https://dev.azure.com/o/p/_apis/build/builds/3 -> POST build/builds/3 (as DELETE)
az repos pr create --draft --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --work-items 4 --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --reviewers ada@example.com --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --required-reviewers ada@example.com --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --optional-reviewers ada@example.com --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --labels x --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests
az repos pr create --squash --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3
az repos pr create --auto-complete --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3 (autoComplete)
az repos pr create --delete-source-branch --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3
az repos pr create --transition-work-items --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3
az repos pr create --merge-commit-message x --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3
az repos pr update --description x --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr update --draft --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr update --squash --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr update --delete-source-branch --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr update --transition-work-items --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr update --merge-commit-message x --id 3 -> PATCH git/repositories/x/pullRequests/3
az repos pr set-vote --vote reset --id 3 -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 0)
az boards work-item create --description x --type Bug --title x -> POST wit/workItems/$Bug
az boards work-item relation show --id 3 -> reads
az pipelines show --id 3 -> reads
az pipelines run --parameters a=b --id 3 -> POST Pipelines/3/runs
az pipelines build show --id 3 -> reads
az pipelines build cancel --build-id 3 -> PATCH build/Builds/3
az devops admin banner add -m x -> PATCH Settings/Entries/host
az devops admin banner remove --id 3 -> DELETE Settings/Entries/host/GlobalMessageBanners/3
az boards iteration team set-default-iteration --team x --id 11111111-2222-3333-4444-555555555555 -> PATCH work/teamsettings
az boards iteration team set-backlog-iteration --team x --id 3 -> PATCH work/teamsettings
az boards iteration team show-default-iteration --team x -> reads
az boards iteration team show-backlog-iteration --team x -> reads
az boards iteration project list -> reads
az boards iteration project show --id 3 -> reads
az boards area project show --id 3 -> reads
az boards area team list --team x -> reads
az boards area team add --path /x --team x -> PATCH work/teamsettings/teamfieldvalues
az boards area team remove --path /x --team x -> PATCH work/teamsettings/teamfieldvalues
az devops migrations list -> reads
az devops migrations status --repository-id 11111111-2222-3333-4444-555555555555 -> reads
az devops migrations pause --repository-id 11111111-2222-3333-4444-555555555555 -> PUT elm/migrations/<id>
az devops migrations resume --repository-id 11111111-2222-3333-4444-555555555555 -> PUT elm/migrations/<id>
az devops migrations cutover review --repository-id 11111111-2222-3333-4444-555555555555 -> reads
az devops migrations pipelines list --repository-id 11111111-2222-3333-4444-555555555555 -> reads
az pipelines update --id 3 --new-name y -> PUT build/Definitions/3
az pipelines build tag list --build-id 3 -> reads
az pipelines build tag add --build-id 3 --tags x -> PUT build/builds/3/tags/x
az pipelines build tag delete --build-id 3 --tag x -> DELETE build/builds/3/tags/x
az pipelines build definition list -> reads
az pipelines build definition show --id 3 -> reads
az pipelines release show --id 3 -> reads
az pipelines release definition list -> reads
az pipelines release definition show --id 3 -> reads
az pipelines pool list -> reads
az pipelines pool show --pool-id 3 -> reads
az pipelines agent list --pool-id 3 -> reads
az pipelines agent show --pool-id 3 --agent-id 3 -> reads
az pipelines variable-group show --group-id 3 -> reads
az pipelines variable-group update --group-id 3 --name y -> PUT distributedtask/variablegroups/3
az pipelines variable-group delete --group-id 3 --yes -> DELETE distributedtask/variablegroups/3
az pipelines variable-group variable list --group-id 3 -> reads
az pipelines variable update --name x --pipeline-id 3 --value x -> PUT build/Definitions/3
az pipelines variable list --pipeline-id 3 -> reads
az pipelines variable delete --name x --pipeline-id 3 --yes -> PUT build/Definitions/3
az pipelines folder create --path /x -> PUT build/folders//x
az pipelines folder delete --path /x --yes -> DELETE build/folders//x
az pipelines folder list -> reads
az repos delete --id 3 --yes -> DELETE git/repositories/3
az repos policy show --policy-id 3 -> reads
az repos policy delete --policy-id 3 --yes -> DELETE policy/configurations/3
az repos policy create --policy-configuration x.json -> POST policy/configurations
az repos pr create --repository x --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/x/pullRequests
az repos pr create --bypass-policy true --source-branch crew/orders/W-3 --target-branch main --title x --description x -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3 (bypassPolicy)
az repos pr reviewer add --required true --id 3 --reviewers ada@example.com -> POST git/repositories/<id>/pullRequests/3/reviewers
az devops project delete --id 3 --yes -> DELETE projects/3
az devops project show --project shop -> reads
az devops service-endpoint show --id 3 -> reads
az devops service-endpoint create --service-endpoint-configuration x.json -> POST serviceendpoint/endpoints
az devops service-endpoint update --id 3 --enable-for-all true -> PATCH build/authorizedresources
az devops team create --name x -> POST projects/shop/teams
az devops team delete --id 3 --yes -> DELETE projects/shop/teams/3
az devops team show --team x -> reads
az devops team list-member --team x -> reads
az devops user list -> reads
az devops user show --user ada@example.com -> reads
az devops user remove --user ada@example.com --yes -> DELETE sdk/p-userId/<id>
az devops extension list -> reads
az devops extension uninstall --publisher-id x --extension-id x --yes -> DELETE sdk/p-publisherName/x/p-extensionName/x/p-version
az devops extension install --publisher-id x --extension-id x -> POST sdk/p-publisherName/x/p-extensionName/x/p-version
az devops extension show --publisher-id x --extension-id x -> reads
az devops security group list -> reads
az devops security group show --id 3 -> reads
az devops security group update --id 3 --name y -> PATCH sdk/p-groupDescriptor/3
az devops security group create --name x -> POST sdk/p-groupDescriptor
az devops security permission list --namespace-id 11111111-2222-3333-4444-555555555555 --subject ada@example.com -> reads
az devops security permission namespace list -> reads
az devops security permission namespace show --namespace-id 11111111-2222-3333-4444-555555555555 -> reads
az devops wiki list -> reads
az devops wiki show --wiki x -> reads
az devops wiki delete --wiki x --yes -> DELETE wiki/wikis/x
az artifacts universal publish --description a=b --feed x --name x --version 1.0.0 --path /x -> starts universal publish
az repos pr update --id 3 @f -> PATCH git/repositories/x/pullRequests/3 (completed) -> --status=completed
az repos pr update --id 3 @f -> PATCH git/repositories/x/pullRequests/3 (autoComplete) -> --auto-complete
az repos pr update --id 3 --draft @f -> PATCH git/repositories/x/pullRequests/3 (completed) -> --status=completed
az repos pr update --id 3 --description @f -> PATCH git/repositories/x/pullRequests/3 (autoComplete) -> --auto-complete
az repos pr update --id 3 --description x @f -> PATCH git/repositories/x/pullRequests/3 (completed) -> --status=completed
az repos pr update --id 3 --status @f -> PATCH git/repositories/x/pullRequests/3 (completed) -> completed
az repos pr update --id 3 --status=@f -> PATCH git/repositories/x/pullRequests/3 (completed) -> completed
az repos pr update --id 3 --auto-complete @f -> PATCH git/repositories/x/pullRequests/3 (autoComplete) -> true
az repos pr @f --id 3 --status completed -> PATCH git/repositories/x/pullRequests/3 (completed) -> update
az @f pr update --id 3 --status completed -> PATCH git/repositories/x/pullRequests/3 (completed) -> repos
az @f work-item delete --id 3 --destroy --yes -> DELETE wit/workItems/3 (destroy) -> boards
az repos @f update --id 3 --status completed -> PATCH git/repositories/x/pullRequests/3 (completed) -> pr
az repos pr update --id 3 @f completed -> PATCH git/repositories/x/pullRequests/3 (completed) -> --status
az repos pr set-vote --id 3 --vote @f -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 10) -> approve
az repos pr create --source-branch crew/orders/W-3 --target-branch main --title x --description x @f -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3 (autoComplete) -> --auto-complete
az repos pr create --source-branch crew/orders/W-3 --target-branch main --title x --description x --draft @f -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3 (bypassPolicy) -> --bypass-policy
az repos pr create --source-branch crew/orders/W-3 --target-branch main --title x --description x --work-items 4 @f -> POST git/repositories/pullRequests, PATCH git/repositories/<id>/pullRequests/3 (autoComplete) -> --auto-complete=true
az repos pr update --id 3 --title @none -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --title @. -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --title @ -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --title @- -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --title=@f -> PATCH git/repositories/x/pullRequests/3 -> --status=completed
az boards work-item update --id 3 --fields System.Description=@f -> PATCH wit/workItems/3 -> secret
az boards work-item update --id 3 --fields=System.Description=@f -> PATCH wit/workItems/3
az repos pr update --id 3 --title x@f -> PATCH git/repositories/x/pullRequests/3
az repos pr update --id 3 --title @./f -> PATCH git/repositories/x/pullRequests/3 -> secret
az repos pr update --id 3 --title '@~/../cwd/f' -> PATCH git/repositories/x/pullRequests/3 -> secret
az repos pr update --id 3 --title @f -> PATCH git/repositories/x/pullRequests/3 -> @g
az boards work-item delete --id 3 --yes @f -> DELETE wit/workItems/3 (destroy) -> --destroy
az devops invoke --area wit --resource workItems --route-parameters project=shop id=3 type=Bug --http-method @f -> DELETE wit/workItems/$Bug -> DELETE
az devops invoke --area wiki --resource pages @f --route-parameters project=shop wikiIdentifier=w path=x -> DELETE wiki/wikis/w/pages/x -> --http-method=DELETE
az devops invoke --area git --resource pullRequests --in-file done.json --route-parameters project=shop repositoryId=r pullRequestId=3 @f -> PATCH git/pullRequests/3 (completed) -> --http-method=PATCH
az devops invoke --area git --http-method PATCH --in-file done.json --route-parameters project=shop repositoryId=r pullRequestId=3 --resource @f -> PATCH git/pullRequests/3 (completed) -> pullRequests
az devops invoke --area git --http-method PATCH --in-file done.json --resource pullRequestThreads @f --route-parameters project=shop repositoryId=r pullRequestId=3 -> PATCH git/pullRequests/3 (completed) -> --resource=pullRequests
az devops invoke --resource pages --http-method PUT --route-parameters project=shop wikiIdentifier=w path=x --area @f -> PUT wiki/wikis/w/pages/x -> wiki
az rest --method patch --url @f --body '{}' -> PATCH git/repositories/r/pullrequests/3 -> https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3
az rest --method patch --url=@f --body '{}' -> PATCH git/repositories/r/pullrequests/3 -> https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3
az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r --method @f -> DELETE git/repositories/r -> delete
az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r @f -> DELETE git/repositories/r -> --method=delete
az rest --method patch --url https://management.azure.com/x @f -> PATCH git/repositories/r/pullrequests/3 -> --url=https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3
az rest --method post --url https://dev.azure.com/o/p/_apis/build/builds/3 --headers @f -> POST build/builds/3 (as DELETE) -> X-HTTP-Method-Override=DELETE
az repos pr list @f -> reads -> --status=completed
az repos pr update --id 3 --st completed -> PATCH git/repositories/x/pullRequests/3 (completed)
az repos pr set-vote --id 3 --vote reject --vote approve -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 10)
az repos pr set-vote --id 3 --vote APPROVE -> PUT git/repositories/<id>/pullRequests/3/reviewers/<id> (vote 10)
az boards work-item delete --id 3 --yes --des -> DELETE wit/workItems/3 (destroy)
az devops invoke --area wit --resource workItems --route-parameters project=shop id=3 type=Bug --http DELETE -> DELETE wit/workItems/$Bug
az devops invoke --area wit --resource workItems --route-parameters project=shop id=3 type=Bug --http-method delete -> DELETE wit/workItems/$Bug
az devops invoke --area wit --resource workItems --route-parameters project=shop id=3 type=Bug --http-method GET --http-method DELETE -> DELETE wit/workItems/$Bug
az devops invoke --area git --res pullRequestThreads --http-method POST --in-file c.json --route-parameters project=shop repositoryId=r pullRequestId=3 -> POST git/repositories/r/pullRequests/3/threads
az repos pr show --id 3 --out json -> reads
az repos pr show --id 3 --query pullRequestId -> reads
az repos pr show --id 3 --query=status -o tsv -> reads
az repos pr update --id 3 --status completed --output none -> PATCH git/repositories/x/pullRequests/3 (completed)
az repos pr create --source-branch crew/orders/W-3 --target-branch main --title x --description x --labels 'a b' -> POST git/repositories/pullRequests
az REPOS PR UPDATE --id 3 --status completed -> PATCH git/repositories/x/pullRequests/3 (completed)
az devops invoke --area git --resource pullRequestThreads --http-method POST --in-file c.json --route-parameters project=shop repositoryId=r pullRequestId=3 -> POST git/repositories/r/pullRequests/3/threads
az devops invoke --area git --resource pullRequestThreadComments --http-method DELETE --route-parameters project=shop repositoryId=r pullRequestId=3 threadId=4 commentId=5 -> DELETE git/repositories/r/pullRequests/3/threads/4/comments/5
az devops invoke --area git --resource pullRequestThreads --http-method PUT --in-file vote.json --route-parameters project=shop repositoryId=r 'pullRequestId=3/reviewers/me?x=' -> PUT git/repositories/r/pullRequests/3/reviewers/me (vote 10)
az devops invoke --area git --resource pullRequestThreads --http-method PATCH --in-file done.json --route-parameters project=shop 'repositoryId=r/pullRequests/3?x=' pullRequestId=1 -> PATCH git/repositories/r/pullRequests/3 (completed)
az devops invoke --area wit --resource workItems --http-method PATCH --in-file done.json --route-parameters 'project=shop/_apis/git/repositories/r/pullRequests/3?x=' type=Bug -> PATCH git/repositories/r/pullRequests/3 (completed)
az devops invoke --area build --resource builds --http-method POST --in-file x.json --route-parameters 'project=shop/_apis/git/repositories/r/refs?x=' -> POST git/repositories/r/refs
az devops invoke --area test --resource runs --http-method POST --in-file x.json --route-parameters project=shop -> POST test/Runs
az devops invoke --area pipelineschecks --resource runs --http-method PATCH --in-file x.json --route-parameters project=shop checkSuiteId=x -> PATCH pipelines/checks/runs/x
az devops invoke --area build --resource builds --http-method PATCH --in-file x.json --route-parameters project=shop buildId=3 -> PATCH build/Builds/3
az devops invoke --area git --resource pullRequests --http-method POST --in-file x.json --route-parameters project=shop repositoryId=r -> POST git/pullRequests
az devops invoke --area git --resource pullRequests --route-parameters project=shop repositoryId=r pullRequestId=3 -> reads
az devops invoke --area wit --resource workItems --http-method PATCH --in-file x.json --route-parameters project=shop id=3 type=Bug --query-parameters bypassRules=true -> PATCH wit/workItems/$Bug
az rest -mpatch -u https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3 -b '{}' -> PATCH git/repositories/r/pullrequests/3
az repos pr reviewer add --id 3 --reviewers me -> POST git/repositories/<id>/pullRequests/3/reviewers
az repos pr reviewer add --id 3 --reviewers me --required true -> POST git/repositories/<id>/pullRequests/3/reviewers
az repos pr checkout --id 3 -> POST git/favorites/refs
az repos pr list --detect false -> reads
az repos pr show --id 3 --org https://dev.azure.com/acme -> reads
az repos pr update --id 3 --title=completed --auto TRUE --bypass-policy --draft -> PATCH git/repositories/x/pullRequests/3 (autoComplete bypassPolicy)
az repos pr update --id 3 --draft TRUE --auto-complete --status abandoned -> PATCH git/repositories/x/pullRequests/3 (abandoned autoComplete)
az repos pr update --id 3 --squash --status=abandoned --auto-complete --status Completed -> PATCH git/repositories/x/pullRequests/3 (completed autoComplete)
az devops invoke --area git --route-parameters project=shop repositoryId=r pullRequestId=3 --http-method DELETE --http-method DELETE --resource=pullRequestThreads -> DELETE git/repositories/r/pullRequests/3/threads
az devops invoke --area git --route-parameters project=shop repositoryId=r pullRequestId=3 --api-ver 7.1 --res pullRequests --http-method PATCH -> PATCH git/pullRequests/3
az devops invoke --http- POST --resource=pullRequests --api- 7.1 --resour=pullRequestReviewers --area git --route-parameters project=shop repositoryId=r pullRequestId=3 -> POST git/repositories/r/pullRequests/3/reviewers
az devops invoke --area git --route-parameters project=shop repositoryId=r pullRequestId=3 --api-version=7.1 --resourc pullRequestThreads --http-method put -> PUT git/repositories/r/pullRequests/3/threads
az devops invoke --area git --route-parameters project=shop repositoryId=r pullRequestId=3 --api-version 7.1 --resource=pullRequests --http-method POST -> POST git/pullRequests/3
az rest --method=post --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads -> POST git/repositories/r/pullrequests/3/threads
az rest --method PATCH --headers=X-HTTP-Method-Override=DELETE --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads -> PATCH git/repositories/r/pullrequests/3/threads (as DELETE)
az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads --meth delete --headers=a=b --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads -> DELETE git/repositories/r/pullrequests/3/threads
az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads --me=PATCH --uri https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/reviewers/me -> PATCH git/repositories/r/pullrequests/3/reviewers/me
az rest --url https://dev.azure.com/o/p/_apis/git/repositories/r/pullrequests/3/threads --method get --met=delete --hea X-HTTP-Method-Override=DELETE -> DELETE git/repositories/r/pullrequests/3/threads (as DELETE)
`
