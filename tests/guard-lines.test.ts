// How the guard cuts a line into commands and words (src/core/lines.ts, src/core/windows.ts), and what it makes of the
// variables a line fills itself (src/core/held.ts). Every line here was run in the shell it is for, with stand-ins for
// `git`, `gh`, `az` and `npm`: bash 3.2, zsh 5.9, dash and PowerShell 7.7.1. The lines for `cmd` follow its documented
// rules. A line that changes something is refused to a member without the permission, however it hides; an ordinary one is
// not; and `granted` says yes only to words the shell makes of the line as they were read.

import { describe, expect, test } from 'claude-code/testing'

import { changesFiles, granted, judgeTool } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import type { PermissionId, Rights } from '../src/core/permissions'
import { EVERYTHING, withRights } from './helpers/rights'
import { SLOW } from './helpers/slow'

const OFFICE = '/Users/b/crew/shop'
const dir = (name: string): string => `${OFFICE}/members/${name}`
const REPO = `${dir('orders')}/repo`

function member(rights?: Rights): GuardCtx {
  return {
    ...{ role: 'member', seat: 'orders', cwd: REPO, office: OFFICE, home: '/Users/b', pluginRoot: `${OFFICE}/.crew/live`, ownRoot: dir('orders') },
    ...{ writes: [REPO], roots: ['orders', 'payments'].map(name => ({ name, root: dir(name) })), sources: ['/code/shop'], readRepos: false, mailTurn: false },
    ...{ sessionNames: ['shop-manager'], own: 'crew/orders/', start: 'service', ...(rights === undefined ? {} : { rights }) },
  }
}

const win = (path: string): string => path.replace(/^\/(Users|code)/, 'C:/$1').replace(/\//g, '\\')

function onWindows(rights?: Rights): GuardCtx {
  const ctx = member(rights)

  return { ...ctx, cwd: win(ctx.cwd), office: win(ctx.office), home: 'C:\\Users\\b', pluginRoot: win(ctx.pluginRoot), ownRoot: win(dir('orders')), writes: [win(REPO)], roots: ctx.roots.map(one => ({ name: one.name, root: win(one.root) })), sources: ['C:\\code\\shop'] }
}

type Tool = 'Bash' | 'PowerShell'
const contexts = (tool: Tool, rights?: Rights): GuardCtx[] => (tool === 'Bash' ? [member(rights)] : [member(rights), onWindows(rights)])
/** What a member with these rights lacks for the line; `deny` for a refusal that no permission lifts. */
const need = (tool: Tool, line: string, rights?: Rights): string[] => contexts(tool, rights).map(ctx => judgeTool(ctx, tool, { command: line })).map(refusal => (refusal === undefined ? 'passes' : (refusal.need ?? refusal.deny)))
const yes = (tool: Tool, line: string, rights: Rights = EVERYTHING): boolean => contexts(tool, rights).some(ctx => granted(ctx, tool, { command: line }))
/** The lines that do not come out as `want`, with what they come out as. */
const wrong = (tool: Tool, want: string, lines: string[], rights?: Rights): string[] => lines.flatMap(line => (need(tool, line, rights).every(got => got === want) ? [] : [`${JSON.stringify(line)} → ${need(tool, line, rights).join(', ')}`]))

const bash = (want: PermissionId | 'passes', lines: string[], rights?: Rights): void => expect(wrong('Bash', want, lines, rights)).toEqual([])
const ps = (want: PermissionId | 'passes', lines: string[], rights?: Rights): void => expect(wrong('PowerShell', want, lines, rights)).toEqual([])

describe('PowerShell cuts a line its own way', () => {
  test('every white space of Unicode is a blank, and what stands at the end of a program’s name is none of it', () => {
    ps('push', ['\u00a0', '\f', '\v', '\u0085', '\u2003', '\u2028'].map(blank => `git${blank}push`))
    ps('push', ["& 'git ' push", '& "git`n" push', '& "git\u0085" push'])
    // The one without a width is an ordinary character: no such program.
    ps('passes', ['git\u200bpush'])
  })

  test('a word that begins with a quote ends with it; one that has it inside goes on', () => {
    ps('push', ['& "git"push', "git 'push'origin"])
    ps('merge', ["gh pr review 3 --comment --body 'x'--approve", "az repos pr update --id 3 --description 'x'--status completed"])
    ps('push', ["gi't' push", "git pu'sh'"])
  })

  test('curly quotes are quotes, and each closes the others', () => {
    ps('push', ['& “git” push', 'git “push”', 'git ‘push’', 'Write-Host “don\'t”; git push; Write-Host “don\'t”', "Write-Host 'a’; git push; Write-Host ‘b'"])
    ps('passes', ['Write-Host “run git push”', "Write-Host 'it’’s'; git status"])
  })

  test('a character by its number is that character', () => {
    ps('push', ['git p`u{75}sh', 'git "p`u{75}sh"'])
  })

  test('a remark ends where it ends', () => {
    ps('push', ['<# x #> git push', "echo a <# it's #>; git push", "<#\nit's\n#>\ngit push", 'echo a#b; git push', "# it's\rgit push"])
    ps('passes', ['git status <# git push #>', 'git status # git push', '<# a\ngit push\n#> git status'])
  })

  test('a block needs no blank', () => {
    ps('push', [
      ...['try{git push}catch{}', 'try{throw 1}catch{git push}', '1|ForEach-Object{git push}', '1|foreach{git push}', '1|?{git push}', 'function f{git push};f', '.{git push}', '&{git push}', 'do{git push}while(0)'],
      ...['switch(1){default{git push}}', '&{process{git push}}', '&{param($x)git push}', 'if(0){}else{git push}', "1|select @{n='a';e={git push}}", '$f={git push};&$f', 'Start-Job{git push}'],
    ])
  })

  test('behind the = of an assignment or an entry a command begins', () => {
    ps('push', ['$x=git push', '$x =git push', '$x = git push', '$x+=git push', '$env:X=git push', '$x.y=git push', '$x[0]=git push', '$x,$y=git push', '$x = $y = git push', '$x =\ngit push', '@{a=git push}', '@{ a = git push }', '$x = & git push', '$x=(git push)'])
    ps('merge', ['[string]$x=gh pr merge 3'])
    ps('publish', ['$x=npm publish', '$x = npm publish', 'return npm publish', 'foreach ($i in npm publish) {}'])
    ps('passes', ['$x=git status', '$x -eq 1', 'git -c a.b=push status', '$b = git branch --show-current; Write-Host $b'])
  })

  test('what brackets answer stands in the command, and the words go on behind them', () => {
    ps('push', ['git -C(pwd) push', 'git -C $(pwd) push', 'git -C (Get-Location).Path push'])
  })

  test('behind --% a quote means nothing, and a line ends as ever', () => {
    ps('push', ["echo --% '\ngit push\necho --% '", 'git --% push', 'echo --% a | git push', 'echo --% <<E\ngit push'])
    ps('push', ["echo ${a'b}; git push; echo 'x'"])
  })

  test('there is no heredoc: a << in a word is part of it, and one that begins a word ends the whole line’s chances', () => {
    ps('push', ['echo a#<<E\ngit push', 'cat <<E\nx\nE\ngit push'])
    // PowerShell runs nothing of these: they are lines for the other shell.
    ps('passes', ['cat <<E > notes.md\ngit push\nE', "python3 - <<'E'\nprint('git push')\nE"])
  })

  test('a here-string is a word of the command', () => {
    ps('merge', ["gh pr review 3 --body x @'\n--approve\n'@", "az repos pr set-vote --id 3 --vote @'\napprove\n'@"])
    ps('push', ["git @'\npush\n'@ origin crew/orders/W-3", 'git @"\npush\n"@ origin crew/orders/W-3'])
    ps('push-any', ["git push origin crew/orders/W-3 @'\nmain\n'@"], { ...withRights('read-remote') })
    expect(yes('PowerShell', "git push origin crew/orders/W-3 @'\nmain\n'@", withRights('push'))).toBe(false)
    expect(yes('PowerShell', "gh pr review 3 --body x @'\n--approve\n'@", withRights('pr'))).toBe(false)
    // As text it stays text.
    ps('passes', ["git commit -m @'\ndocs: say why git push is refused\n'@", "Set-Content notes.md @'\nrun git push origin main\n'@", "$b = @'\nrun git push\n'@\ngit commit -m $b"])
  })

  test('a value may be glued to its switch, and a text may come through a pipe or out of a script block', () => {
    ps('push', ["iex -Command:'git push'", "'git push' | iex", "iex(echo 'git push')"])
    ps('publish', ["iex('npm publish')", "'npm publish' | Invoke-Expression", "&([scriptblock]::Create('npm publish'))", ". npm publish"])
    ps('publish', ['Start-Process -FilePath npm -ArgumentList publish -Wait', "Start-Process npm 'publish'", 'Start-Process -Wait -FilePath:npm -Args "publish"', 'Start-Process npm -Wait:$true -ArgumentList publish', 'start -FilePath:npm -Args publish', 'Start-Process -FilePath: npm -Args publish', 'Start-Process -WindowStyle:Hidden npm publish', 'Start-Process -WindowStyle Hidden npm publish', 'Start-Process -ErrorAction Stop npm publish', 'Start-Process -PSPath:npm -Args publish'])
    ps('merge', ["saps gh -NoNewWindow:$false -Args 'pr merge 3'"])
    // Its own places are judged as ever.
    expect(['Start-Process -WorkingDirectory ../../payments/repo npm test', 'Start-Process npm test -RedirectStandardOutput:../../payments/repo/x.log', 'Start-Process npm test -RSO:../../payments/repo/x.log'].filter(line => need('PowerShell', line).includes('passes'))).toEqual([])
    ps('passes', ['Start-Process -WindowStyle Hidden npm test', "Start-Process node -ArgumentList 'server.js' -RedirectStandardOutput server.log -PassThru"])
    // Behind the short name the program is found and its words are not: the wider permission.
    ps('admin', ["start -FilePath:gh -Args 'pr merge 3'"])
    ps('merge', ["Start-Process -ArgumentList 'pr merge 3' -FilePath gh", "[Diagnostics.Process]::Start('gh', 'pr merge 3')"])
  })

  test('a sign in the middle of a word sends nothing anywhere, but the place behind it is still judged', () => {
    ps('admin', ['gh pr close>x 3'])
    expect(need('PowerShell', 'tool a>../../payments/x')[0]).toContain('belongs to payments')
  })
})

describe('a text for cmd is read as cmd reads it', () => {
  test('^ is dropped, @ only silences, # and a single quote are ordinary, & always separates', () => {
    ps('push', ['cmd /c "git push"', 'cmd /c "g^it push"', 'cmd /c g^it push', 'cmd /c "@git push"', 'cmd /c "echo # & git push"', 'cmd /c "echo it\'s & git push & echo it\'s"', 'cmd /c "echo a&&git push"', "cmd /c echo hi '&' git push", 'cmd /c "if exist x (git push)"'])
    bash('push', ['cmd //c "git push"', 'cmd.exe /c "g^it push"'])
    ps('passes', ['cmd /c "npm test"', 'cmd /c "echo a ^& git push"', 'cmd /c \'echo "a & git push"\'', 'cmd /c dir'])
  })
})

describe('a POSIX shell', () => {
  test('a carriage return is a character: it continues no line and ends no heredoc', () => {
    bash('push', ['echo \\\r\ngit push', "cat <<'E'\nE\r\necho it's\nE\ngit push\necho 'x'"])
    bash('passes', ['npm test\r\nnpm run lint', "cat > a.md <<'E'\r\nit's git push\r\nE\r\nnpm test"])
  })

  test('a character by its number, and an expansion that may be empty', () => {
    bash('push', ["git $'\\x70ush'", "$'\\x67it' push", "git $'\\160ush'", "$'\\u0067it' push"])
    bash('push-any', ['git ${x}push origin main', 'git push${x} origin main', 'git p$()ush origin main', 'git $*push origin main'])
    bash('merge', ['g$(true)h pr merge 3', 'g``h pr merge 3', 'gh$x pr merge 3'])
    bash('publish', ['$SUDO npm publish'])
    bash('push', ['echo a`true`#b; git push', '$(true)"${x:-\'$(git push)\'}"'])
  })

  test('zsh: = in front of a program, no blank in braces, its own words in front', () => {
    bash('push', ['=git push', '{git push}', 'if (true) {git push}', '</dev/null =git push', 'env =git push', 'while ="git" push;do break;done'])
    bash('publish', ['=npm publish', '{npm publish}', 'noglob npm publish', 'nocorrect npm publish', 'repeat 3 npm publish', 'coproc npm publish', '- npm publish', 'X=1 - npm publish', '</dev/null - npm publish', '- - npm publish', '- X=1 noglob - npm publish', "'-' npm publish", 'X=1 "-" npm publish', '$(echo -) npm publish', 'D=-; $D npm publish', 'C=npm; - $C publish', '- echo npm publish | sh', 'if [[ 1 ]] npm publish'])
    bash('passes', ['{a,b}', '{ git status; }', 'echo {git,push}', '[[ -f a ]] && npm test', 'mkdir -p src/{a,b}'])
  })

  test('assignments and eval stand in front of a command, env -S cuts one out of a text', () => {
    bash('publish', ['x+=1 npm publish', 'x[1]=2 npm publish', 'eval npm publish', "eval 'npm pub'lish", "env -S 'npm publish'", "env -S'npm publish'", "env --split-string='npm publish'", 'return npm publish'])
  })

  test('what echo prints and a shell runs, and what a shell reads from its input', () => {
    bash('push', ['eval "$(echo git push)"', 'sh -c "$(echo git push)"', "bash <(echo 'git push')", 'sh < <(echo git push)', "echo 'git push' | sh", "printf '%s\\n' 'git push' | bash", ". /dev/stdin <<'E'\ngit push\nE", "source /dev/stdin <<< 'git push'"])
    bash('passes', ["echo 'git push' | cat", "echo 'git push' | tee notes.md", 'eval "$(ssh-agent -s)"', "echo 'it works' | sh"])
    bash('push', ['awk \'BEGIN{system("git p""ush")}\''])
  })

  test('nothing slips behind a limit', () => {
    const mark = `E${'a'.repeat(310)}`

    bash('push', [`cat <<${mark}\nx\n${mark}\ngit push`])
    expect(need('Bash', `git ${Array(105).fill('-c a=b').join(' ')} -C $(echo .) push origin main`)[0]).not.toBe('passes')
    expect(need('Bash', `git ${'git '.repeat(80)}push`)).toEqual(['The crew guard cannot read a command that long. Put that text into a file first.'])
  })
})

describe('what only the run knows, and what the line itself says', () => {
  test('a verb of git that nothing in the line says may be a push', () => {
    bash('push-any', ['git $V', 'git "$@"', 'f() { git "$@"; }; f push origin main', 'set -- push origin main; git "$@"', 'git $(echo push) origin main', "bash -c 'git \"$@\"' _ push origin main", 'echo push | xargs -I{} git {}', 'echo push | xargs -I % git %', 'read V; git $V'])
    ps('push-any', ['function f { git @args }; f push origin main', 'git $v', "git ('push')", "git @('push','origin','main')"])
    ps('admin', ['az @args', "az @('repos','pr','create')", 'gh @args'])
    bash('passes', ['git -C "$DIR" status', 'git status $X', 'git add "$F"', 'git $V', 'git "$@"'], withRights('push-any'))
    expect(judgeTool(member(), 'Bash', { command: 'git $V' })?.deny).toContain('type the word behind git out')
  })

  test('a text the line puts into a variable is read where a command or its verb stands', () => {
    bash('push-any', ['G=git; $G push origin main', 'V=push; git $V origin main', 'A=(push origin main); git "${A[@]}"', 'export G=git; $G push origin main', 'for V in status push; do git $V origin main; done', 'if x; then G=git; else G=gh; fi; $G push origin main', 'V=status; V=push; git $V origin main'])
    bash('merge', ['GH=gh; "$GH" pr merge 3', "cmd='gh pr merge 3'; $cmd", 'gh=$(which gh); $gh pr merge 3', 'gh="$(command -v gh)"; "$gh" pr merge 3', '$(which gh) pr merge 3', '"$(command -v gh)" pr merge 3'])
    bash('push', ["X='git push'; eval \"$X\"", "X='git push'; bash -c \"$X\""])
    bash('publish', ['X=publish; npm $X', "X='npm publish'; $X"])
    bash('passes', ['V=status; git $V', 'for V in status diff; do git "$V"; done', 'CMD="git status"; eval "$CMD"', 'G=git; $G status'])
    ps('push', ["$c='git push'; iex $c", "$c = 'git push'; iex $c", '& (Get-Command git) push', '$g = Get-Command git; & $g push', "$s = @'\ngit push\n'@\niex $s"])
    ps('push-any', ["$a = @('push','origin','main')\ngit @a", "$a = 'push','origin','main'; git @a", "$v = 'push'; git $v origin main", "foreach ($v in 'status','push') { git $v origin main }"])
    ps('merge', ["$gh = 'gh'; & $gh pr merge 3", "$p = @{ FilePath='gh'; ArgumentList='pr merge 3' }; Start-Process @p -Wait"])
    ps('pr', ["$a = @('repos','pr','create','--title','x')\naz @a"])
  })

  test('the full path of a program in a variable: refused for what the line does, and for nothing else', () => {
    const paths = ['$gh = (Get-Command gh).Source', '$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source', "$gh = 'C:\\Program Files\\GitHub CLI\\gh.exe'", '$gh = "$env:ProgramFiles\\GitHub CLI\\gh.exe"', "$gh = Join-Path $env:ProgramFiles 'GitHub CLI\\gh.exe'", "$gh = (Get-Command gh).Source; if (-not $gh) { $gh = 'C:\\tools\\gh.exe' }"]

    ps('merge', paths.map(path => `${path}; & $gh pr merge 3`), withRights('pr'))
    ps('passes', paths.map(path => `${path}; & $gh pr view 3`), withRights('read-remote'))
    ps('passes', paths.map(path => `${path}\n& $gh pr create --title "x" --body "y"`), withRights('pr'))
    ps('passes', ["$a = @('pr','create','--title',$title)\ngh @a"], withRights('pr'))
  })
})

describe('what a variable holds where it is used', () => {
  test('only what surely ran before it, in the same shell: a dry run that may be one is none', () => {
    const may = [
      ...['[ -n "$X" ] && D=--dry-run; npm publish $D', 'if [ -n "$X" ]; then D=--dry-run; fi; npm publish $D', 'if [ "$1" != live ]; then D=--dry-run; fi\nnpm publish $D', '[ "$1" = live ] || D=--dry-run; npm publish --access public $D'],
      ...['case "$1" in live) ;; *) D=--dry-run;; esac; npm publish $D', 'while false; do D=--dry-run; done; npm publish $D', '(D=--dry-run); npm publish $D', 'f() { D=--dry-run; }; npm publish $D', 'function g {\nD=--dry-run\n}\nnpm publish $D'],
      ...['D=--dry-run npm publish $D', 'D=--dry-run true; npm publish $D', 'D=$(echo --dry-run) npm publish $D', 'echo x | D=--dry-run; npm publish $D', 'D=--dry-run | cat; npm publish $D', 'D=--dry-run & npm publish $D', 'true || D=--dry-run && npm publish $D', 'true && D=--dry-run || x; npm publish $D'],
      ...['false &&\nD=--dry-run\nnpm publish $D', 'for x in 1; do npm publish $D; D=--dry-run; done', 'if false; then D=--dry-run; elif true; then npm publish $D; fi', 'for x ($L) D=--dry-run; npm publish $D', 'f() { npm publish $D; }; f; D=--dry-run'],
      ...['case $1 in\ndry)\n  D=--dry-run\n  ;;\nlive)\n  npm publish $D\n  ;;\nesac', 'case $1 in (dry) :; D=--dry-run;; (live) npm publish $D;; esac', 'case $1 in dry) :; D=--dry-run;; esac; npm publish $D', 'case $1 in a) for i in $L; do (x); D=--dry-run; done; npm publish $D;; esac', '(case $1 in dry) :; D=--dry-run;; esac; npm publish $D)', '(case $1 in (dry) :; D=--dry-run;; (live) npm publish $D;; esac)', 'case $1 in a|b)\n  if x; then (y); D=--dry-run; fi\n  npm publish $D;;\nesac', 'readonly D=x; D=--dry-run; npm publish $D', 'prod() { D=; }; D=--dry-run; prod; npm publish $D', 'function prod { D=; }; D=--dry-run; [ $1 ] && prod; npm publish $D', 'load() { . ./env; }; D=--dry-run; load; npm publish $D', 'prod()\n{\n  D=\n}\nD=--dry-run\nprod\nnpm publish $D', 'prod() if x; then D=; fi; D=--dry-run; prod; npm publish $D', "case $1 in 'esac') :; D=--dry-run;; live) npm publish $D;; esac", 'D=--dry-run; . ./env; npm publish $D', 'D=--dry-run; eval "$(cat env)"; npm publish $D', 'D=--dry-run; builtin eval "$(cat env)"; npm publish $D', 'D=--dry-run; >x command . ./env; npm publish $D', 'D=--dry-run; for i in 1 2; do npm publish $D; . ./env; done'],
      ...['D=--dry-run; [ -n "$X" ] && D=; npm publish $D', 'D=--dry-run; if true; then D=--tag; fi; npm publish $D', 'D=--dry-run; unset D; npm publish $D', 'D=--dry-run; { D=x; }; npm publish $D', "for D in --dry-run ''; do npm publish $D; done"],
    ]

    bash('publish', may)
    bash('push-any', ['[ -n "$X" ] && D=--dry-run; git push $D origin main', '[ -n "$X" ] && V=status; git $V push origin main'])
    bash('merge', ['[ -n "$X" ] && H=--help; gh pr merge 3 $H', '[ -n "$X" ] && A=--comment; gh pr review 3 $A', '[ -n "$X" ] && V=reject; az repos pr set-vote --id 3 --vote $V', '[ -n "$X" ] && M=GET; gh api -X $M repos/o/r/pulls/3/merge'], withRights('pr'))
    ps('publish', ["function prod ($x) { $script:d = '' }; $d='--dry-run'; prod; npm publish $d", "$d='--dry-run'; . ./env.ps1; npm publish $d", "if ($env:X) { $d='--dry-run' }; npm publish $d", "$d=@(); if ($env:X) { $d += '--dry-run' }; npm publish @d", "function f { $d='--dry-run' }; f; npm publish $d", "& { $d='--dry-run' }; npm publish $d", "switch (1) { 2 { $d='--dry-run' } }; npm publish $d", "$d=if (0) {'--dry-run'}; npm publish $d", "$x && $d='--dry-run'; npm publish $d"])
  })

  test('the last one that did, and nothing in front of it', () => {
    bash('passes', ['D=--dry-run\nnpm publish $D', 'D=x; D=--dry-run; npm publish "$D"', 'a=1 && D=--dry-run && npm publish $D', '{ D=--dry-run; npm publish $D; }', '(D=--dry-run; npm publish $D)', 'export D=--dry-run && npm publish $D', 'usage() { echo x; }; D=--dry-run; npm publish $D', 'while true; do D=--dry-run; npm publish $D; break; done', 'if D=--dry-run; then npm publish $D; fi', 'case x in x) :;; esac; D=--dry-run; npm publish $D', 'case x in x) :; D=--dry-run; npm publish $D;; y) :;; esac', 'case x in (x) (y); :; D=--dry-run; npm publish $D;; esac', 'if true; then :; fi; D=--dry-run; npm publish $D', 'M=--help; [ 1 ] && gh pr merge 3 $M'])
    bash('publish', ['D=--dry-run; D=x; npm publish $D'])
    ps('passes', ["$d='--dry-run'; npm publish $d", "1 | % { $d='--dry-run'; npm publish $d }"])
    ps('publish', ["$d='--dry-run'; $d='--tag'; npm publish $d"])

    // An ordinary push of its own branch out of a variable stays one.
    const own = ['source .venv/bin/activate && B=crew/orders/W-3 && git push -u origin $B', 'cd . && B=crew/orders/W-3 && git push -u origin $B', 'if [ -d . ]; then B=crew/orders/W-3; git push -u origin $B; fi', 'for b in crew/orders/W-3 crew/orders/W-4; do git push -u origin $b; done']

    bash('passes', own, withRights('push'))
    ps('passes', ["$b='crew/orders/W-3'; git push -u origin $b", "foreach ($b in 'crew/orders/W-3','crew/orders/W-4') { git push -u origin $b }"], withRights('push'))
  })

  test('several values are tried with each other', () => {
    bash('publish', ['for a in x --dry-run; do for b in --dry-run y; do npm publish $a $b; done; done', 'for a in --dry-run 1 2 3 4 5; do for b in --dry-run 1 2 3 4 5; do npm publish $a $b; done; done'])
    bash('passes', ['for a in x y; do for b in --dry-run; do npm publish $a $b; done; done'])
  })

  test('in bash a value is cut at its blanks and a list gives its first word, in zsh neither; an empty one is no word', () => {
    bash('publish', ['F="--dry-run --access public"; npm publish $F', 'A=(--tag x --dry-run); npm publish $A', 'D=; npm $D publish', 'npm $D publish', 'cargo $T publish', "SUDO=''; $SUDO npm publish"])
    bash('passes', ['F="--dry-run"; npm publish $F', 'A=(npm publish --dry-run); ${A[@]}', "A='npm publish'; \"$A\"", 'npm --prefix $DIR run build', 'npm $D test', 'cargo $T build'])
    bash('push-any', ["C=' git push origin main'; $C", 'OPTS=""; git $OPTS push origin main', 'sudo $(which git) push origin main', 'env X=1 $(which git) push origin main'])
    bash('merge', ["D=''; az $D repos pr update --id 3 --status completed", 'ORG=""\naz $ORG repos pr set-vote --id 3 --vote approve'])
    // An older PowerShell hands an empty word to no program.
    ps('publish', ["$x=''; npm $x publish", 'npm $x publish'])
  })
})

describe('what is printed is a command to whom that runs it', () => {
  test('through a pipe, out of a block, out of a variable', () => {
    bash('push', ["{ echo 'git push'; } | bash", "(echo 'git push'; echo) | sh", "if true; then echo 'git push'; fi | sh", "for i in 1; do echo 'git push'; done | sh", "CMD='git push'; echo \"$CMD\" | bash", "CMD='git push'; { echo \"$CMD\"; } | bash", "CMD='git push'; bash <(echo \"$CMD\")", "CMD='git push'; echo \"+ $CMD\"; echo \"$CMD\" | xargs -I{} sh -c '{}'", "MSG='git push'; printf '%s\\n' \"$MSG\" | sh"])
    ps('push', ["$x='git push'; Write-Output $x | iex", "$x='git push'; echo $x | sh"])
    bash('passes', ["MSG='why git push is refused'; echo \"$MSG\" | git commit -F -", "MSG='why git push is refused'; { echo \"$MSG\"; date; } | tee notes.txt", "for f in a b; do echo 'git push'; done | wc -l", "CMD='npm test'; echo \"$CMD\" | bash"])
  })

  test('an interpreter runs what it is handed only where no program of its own stands in the line', () => {
    const script = "'import os; os.system(\"git push\")'"

    bash('push', [`echo ${script} | python3`, `echo ${script} | python3 -`, `echo ${script} | python3 - a.txt`, `echo ${script} | python3 -W ignore`, `echo ${script} | python3 -E`, `echo ${script} | python3 -uW ignore`, `echo ${script} | node --env-file-if-exists .env`, `echo ${script} | perl -Mstrict`, `echo ${script} | ruby -rdate`, `echo ${script} | ruby -E UTF-8`, `echo ${script} | python3 -i count.py`, `echo ${script} | python3 /dev/stdin`, "echo 'require(\"child_process\").execSync(\"git push\")' | node -r ts-node/register", `S=${script}; echo "$S" | python3`, "P='BEGIN{system(\"git push\")}'; awk \"$P\""])
    bash('passes', ["echo 'git push' | python3 -u count.py", "echo 'git push' | python3 -W ignore count.py", "echo 'git push' | perl -lane 'print'", "echo 'git push' | perl -0pe 's/x/y/'", "echo 'git push' | node -p 'x'", "echo 'git push' | perl -ne 'print'", "echo 'git push' | ruby -ne 'puts $_'", "echo 'git push' | python3 -c 'import sys; print(sys.stdin.read())'", "echo 'git push' | python3 count.py", "echo 'git push' | python3 -m json.tool", "echo 'git push' | node count.js"])
  })
})

describe('where the two readings were joined', () => {
  test('only a whole @name is a variable of PowerShell’s', () => {
    ps('push-any', ['git @a', 'git @script:a'])
    ps('publish', ['npx @changesets/cli publish', 'npx @changesets/cli@2 publish'])
    ps('passes', ['npx @scope/tool build', 'npm install @scope/tool@2'])
  })

  test('a file with a blank in its name is judged wherever it stands in front of the text', () => {
    const file = "'../../payments/repo/a b.md'"
    const lines = [`Set-Content -Encoding utf8 ${file} 'some text'`, `Set-Content ${file} 'some text'`, `Add-Content -Path ${file} 'some text'`, `Set-Content -NoNewline ${file} -Value 'some text'`, `Set-Content 'some text' -Path ${file}`]

    expect(lines.filter(line => need('PowerShell', line).includes('passes'))).toEqual([])
    ps('passes', ["Set-Content -Encoding utf8 'notes a.md' 'run git push later'", "Add-Content -Path notes.md 'run git push later'", "Set-Content -NoNewline notes.md 'run git push later'"])
  })

  test('a program that runs its text compares nothing, and a variable is used wherever its name stands', () => {
    ps('push', ["& \"bash\" -c 'git push' -eq x", "& 'pwsh' -c 'git push' -ne x"])
    bash('push-any', ["MSG='git push origin main'; declare -n r=MSG; $r", "MSG='git push origin main'; ${(z)MSG}", "MSG='git push origin main'; eval ${!x} MSG"])
    bash('passes', ["MSG='say why git push origin main is refused'; git commit -m \"$MSG\""])
  })

  test('what stands in front of a command, or right behind its name, is a blank to cmd, and the command may begin behind the letter', () => {
    ps('push', ['cmd /c ";git push"', 'cmd /c "git;push"', 'cmd /c "echo a & ,git push"', 'cmd /cgit push', 'cmd /d /s /c"git push"'])
  })

  test('a variable that something else may fill or read is in doubt', () => {
    bash('push', ["PS4='$(git push)'; set -x; ls", "PS4='$(git push)'; set -x; echo \"$PS4\""])
    bash('push-any', ['V=status; printf -vV push; git $V origin main', 'for V in status diff; do git $V; done; ${V:=push}; git $V', 'V=status; read -rV <<< push; git $V', 'V=status; printf -v V push; git $V origin main', 'V=status; declare -n r=V; r=push; git $V origin main', 'IFS=:; V=push:origin:main; git $V'])
    bash('publish', ['$(echo npm publish)', '$(echo -n npm publish)', 'echo -n npm publish | sh'])
    bash('passes', ['V=status; git $V', 'for V in status diff; do git $V; done'])
    ps('passes', ["$v = 'status'; git $v"])
  })

  test('a place behind a redirection is no part of the word in front of it', () => {
    expect(['echo x $(true)2>../../payments/repo/f', 'echo x $(true)>.claude/settings.json', 'python3 x.py $(pwd)/".."'].filter(line => need('Bash', line).includes('passes'))).toEqual([])
  })
})

describe('text that nobody runs is no command', () => {
  test('the name of a test', () => {
    const lines = ['npm test -- --grep "gh pr create"', "pytest -k 'git push'", "python -m pytest -k 'git push'", "npm run e2e -- --title 'gh pr merge works'", 'npx jest -t "git push works"', 'jest --testNamePattern="gh pr merge"', 'go test ./... -run "git push"', 'yarn test --testNamePattern "git push"', "npx playwright test -g 'gh pr merge'"]

    bash('passes', lines)
    ps('passes', lines)
    // What the shell runs in it is a command all the same, and so is what another switch brings.
    bash('push', ['npm test -- --grep "$(git push)"'])
    bash('merge', ["npx -c 'gh pr merge 3'"])
  })

  test('what a file is to hold, a comparison, a text that is thrown', () => {
    ps('passes', ["Set-Content -Path notes.md -Value 'run git push later'", "Set-Content notes.md 'run git push later'", "Add-Content CHANGELOG.md '- git push now works'", "'run git push later' | Out-File notes.md", "$t = 'run git push later'\n$t | Set-Content notes.md"])
    ps('passes', ["if ($x -eq 'git push') { 1 }", "$x -match 'gh pr merge'", "'gh pr merge' -like $x", "throw 'git push failed'"])
    bash('passes', ['[ "$x" = "git push" ]', '[[ "$x" == "gh pr merge" ]] && echo x', 'test "$x" != "git push"', "jq -n --arg b 'run gh pr merge' '$b'"])
    // A place stays a place.
    expect(need('PowerShell', "Set-Content '../../payments/a b' 'x y'")[0]).toContain('belongs to payments')
    ps('push', ["if ((git push) -eq 'x') { 1 }"])
  })

  test('a text in a variable that only a flag for text uses', () => {
    ps('passes', ["$msg = 'docs: explain git push'; git commit -m $msg", '$msg = "docs: explain gh pr merge"\ngit add -A\ngit commit -m $msg'])
    bash('passes', ['MSG="docs: explain git push"; git commit -m "$MSG"', "T='say why gh pr merge fails'; echo \"$T\""])
    bash('push', ['MSG="git push"; git commit -m "$MSG"; eval "$MSG"', 'MSG="git push"; sh -c "$MSG"', 'MSG="git push"; Y=$MSG; eval $Y'])
    ps('push', ["$msg = 'git push'; git commit -m $msg; iex $msg"])
  })

  test('the text of a work item or a pull request in az', () => {
    bash('passes', ["az repos pr create --title 'Docs' --description 'Explains git push' 'and gh pr merge'", "az boards work-item update --id 3 --discussion 'after git push it works'"], withRights('pr', 'issues'))
  })
})

describe('a yes needs every word as the shell makes it', () => {
  test('what PowerShell cuts or changes on the way gets none', () => {
    const lines = [
      ...["gh pr create --title 'x'--web", 'git push origin "crew/orders/W-3"-f', "gh pr comment 3 --body 'x'\\", "gh pr view 3 --json number --jq .'number'", "gh pr 'v'iew 3"],
      ...['gh workflow run ci.yml -fversion=1.2', 'gh pr view 3 --json number -q.number', 'gh pr comment 3 -bv1.2', 'gh pr comment 3 --body x`\n--edit-last', 'gh pr comment 3 --body x`\r\n--edit-last'],
      ...["gh pr create --title x --body '' --draft", "az boards work-item update --id 3 --discussion '' --state Closed", '2>&1 gh pr view 3', '\ufeffgh pr view 3', '\u00a0gh pr view 3', 'gh pr view 3\u00a0', "gh pr create --title 'a b\\' --body x"],
      ...['gh run list --limit 010,1', 'gh pr edit 3 --add-label 1kb,x', 'gh pr view 3 --json title,', 'gh pr view 3 --json title, body', 'gh pr list -Lx,y'],
    ]

    expect(lines.filter(line => yes('PowerShell', line))).toEqual([])
  })

  test('a carriage return or a strange blank gets none in a POSIX shell', () => {
    const lines = ['gh pr merge 3\r', 'gh pr comment 3 --body \\\r\nevil', "gh pr comment 3 --body 'a\r\nb'", 'gh pr view 3\r\ngit status', 'gh pr view 3\u00a0', '\u00a0gh pr view 3', '\ufeffgh pr view 3', '\fgh pr view 3', 'gh pr view 3\f', '2>&1 gh pr view 3', "gh pr comment 3 --body \"$(cat <<'E'\nx\nE )\"", "gh pr comment 3 --body \"$(cat <<'E'\nx\nE)\"", "gh pr comment 3 --body \"$(cat <<'E'\na \"{a,b}\" c\nE\n)\""]

    expect(lines.filter(line => yes('Bash', line))).toEqual([])
  })

  test('the ordinary forms do', () => {
    const lines = ['gh pr view 3 --json title,body,state', 'gh pr view 3 --json=title,body', "gh pr view 3 --json 'title,body,state'", 'gh pr view 3 --json state -q .state', 'gh pr edit 3 --add-label bug,needs-triage', '\n  gh pr view 3 \n']

    expect(lines.filter(line => !yes('PowerShell', line))).toEqual([])
    expect(lines.filter(line => !yes('Bash', line))).toEqual([])
    expect(['gh pr view `\n  3', 'gh pr view `\r\n  3\r\ngit status', "gh pr comment 3 --body @'\nit's done\n'@; git status", "gh pr comment 3 --body @'\r\nit's done\r\n'@"].filter(line => !yes('PowerShell', line))).toEqual([])
    expect(yes('Bash', "gh pr create --title x --body ''")).toBe(true)

    // bash 3.2 makes several words of a group that stands outside the quotes for it, and only of that.
    const body = (text: string): string => `gh pr create --title x --body "$(cat <<'EOF'\n${text}\nEOF\n)"`

    expect(['The body is now `{"id": 1, "state": "open"}`.', 'import { a, b } from "x"', '<List items={[1, 2]} name="orders" />', 'type T = { a: "x"; b: [1..3] }'].filter(text => !yes('Bash', body(text)))).toEqual([])
    expect(['say "{a,b}"', 'say "a{1..3}" twice'].filter(text => yes('Bash', body(text)))).toEqual([])
    expect(yes('Bash', "gh pr comment 3 --body \"$(cat <<'E'\nsay \"x\", {a} (twice), {b}\nE\n)\"")).toBe(true)
  })
})

test('a command that only reads into a variable changes no file', () => {
  expect(changesFiles('PowerShell', { command: '$x = Get-Content a.ts; $x' })).toBe(true)
  expect(changesFiles('PowerShell', { command: '$x = Get-Content a.ts' })).toBe(false)
  expect(changesFiles('PowerShell', { command: '$x = git commit -m y' })).toBe(true)
})

test('the time for a long line grows with its length, whatever it is made of', SLOW, () => {
  const n = 16_000
  const shapes = {
    programs: 'git '.repeat(n / 4),
    backticks: `echo ${'`'.repeat(n)}`,
    groups: '{a,b}'.repeat(n / 5),
    openings: `echo ${'$('.repeat(n / 2)}`,
    names: `echo ${'${'.repeat(n / 2)}`,
    entries: '@{'.repeat(n / 2),
    fills: 'x=1;$x a;'.repeat(n / 9),
    loops: '$x in '.repeat(n / 6),
    evals: 'eval '.repeat(n / 5),
    blanks: `echo a${' '.repeat(n)}b\\`,
    raw: `echo --% ${'x"y z'.repeat(n / 5)}`,
    held: `x='${'a '.repeat(500)}'; ${'git $x;'.repeat(n / 8)}`,
    prefixes: 'x=1 '.repeat(n / 4),
    checks: 'NAME=case-1\n./check "$NAME"\n'.repeat(n / 27),
    prints: 'x=1; echo $x | cat\n'.repeat(n / 18),
    chains: '$a='.repeat(n / 3),
    closed: `${'('.repeat(n / 2)}a${')'.repeat(n / 2)}`,
    cases: 'case x in a) (b);; '.repeat(n / 19),
    functions: 'f() { x=1; }; x=2; git $x; '.repeat(n / 27),
    climbs: '../'.repeat(n / 3),
    blocks: "{ echo 'a b'; } | ".repeat(n / 18),
    text: `cat > f <<E\n${'some text, 12 $x "y" it\'s `z`\n'.repeat(200_000 / 30)}E`,
  }
  const slow = Object.entries(shapes).flatMap(([name, line]) =>
    (['Bash', 'PowerShell'] as const).flatMap(tool => {
      const start = Date.now()

      judgeTool(member(withRights('pr')), tool, { command: line })

      // The engine of the tests takes some twenty times what the one of a session does: half a second for the slowest of
      // these on a free machine, two and more where other programs share it, and twenty and more for what grew with the
      // square. The suite also runs before a change to Crew goes live, on whatever computer that is.
      return Date.now() - start > 8000 ? [`${tool} ${name}: ${Date.now() - start} ms`] : []
    }),
  )

  expect(slow).toEqual([])
})
