// What the guard makes of text (src/core/guard.ts). A member's command carries text in many ways: a commit message, a
// search pattern, a script for Python that edits files, a here-string. The shell runs some of it, and that is judged
// like any command; the rest is text, and only what surely names a closed place in it is refused. Both sides are held
// here: the guard once refused the very scripts with which the member that changes Crew edited Crew.

import { describe, expect, test } from 'claude-code/testing'

import { changesFiles, guardTool as toolDeny } from '../src/core/guard'
import type { GuardCtx } from '../src/core/guard'
import { EVERYTHING, lackIn, NOT_GIVEN } from './helpers/rights'
import { SLOW } from './helpers/slow'

/** The guard's answer, with the refusal for any permission of the catalog in one word: here only how a line is read is held. */
const guardTool = (...call: Parameters<typeof toolDeny>): string | undefined => lackIn(toolDeny(...call))

const OFFICE = '/Users/b/crew/shop'
const dir = (name: string): string => `${OFFICE}/members/${name}`
const ROOTS = ['orders', 'payments', 'crew-dev'].map(name => ({ name, root: dir(name) }))
const base = { office: OFFICE, home: '/Users/b', pluginRoot: `${OFFICE}/.crew/live`, delivered: '/Users/b/tools/crew', roots: ROOTS, readRepos: false, mailTurn: false, sessionNames: ['shop-manager', 'shop-orders'], role: 'member' as const }

/** The member that changes Crew: the session is told of its desk, while the shell may stand in the clone. */
const DEV: GuardCtx = { ...base, seat: 'crew-dev', cwd: dir('crew-dev'), ownRoot: dir('crew-dev'), clone: `${dir('crew-dev')}/code` }
/** A member in a copy of the owner's repository. */
const COPY: GuardCtx = { ...base, seat: 'orders', cwd: `${dir('orders')}/repo`, ownRoot: dir('orders'), writes: [`${dir('orders')}/repo`, `${dir('orders')}/SERVICE.md`], sources: ['/code/shop'] }
const SEATS: [string, GuardCtx][] = [
  ['crew-dev', DEV],
  ['crew-dev in its clone', { ...DEV, cwd: `${dir('crew-dev')}/code` }],
  ['a member in a copy', COPY],
]

const win = (path: string): string => path.replace(/^\/(Users|code)/, 'C:/$1').replace(/\//g, '\\')
/** The same member on Windows. */
const onWindows = (ctx: GuardCtx): GuardCtx => ({
  ...ctx,
  office: win(ctx.office),
  home: 'C:\\Users\\b',
  pluginRoot: win(ctx.pluginRoot),
  delivered: 'C:\\Users\\b\\tools\\crew',
  roots: ctx.roots.map(root => ({ name: root.name, root: win(root.root) })),
  cwd: win(ctx.cwd),
  ownRoot: win(ctx.ownRoot ?? ''),
  ...(ctx.writes === undefined ? {} : { writes: ctx.writes.map(win) }),
  ...(ctx.sources === undefined ? {} : { sources: ctx.sources.map(win) }),
})

const OFFICE_DENY = "That is the team's office or the crew tool itself; use the crew tools."
const SETTINGS_DENY = "Ask the boss to change this repo's Claude settings."
const PUSH_DENY = NOT_GIVEN
const KILL_DENY = "That ends every process of that name: a colleague's and the boss's too. End your own by its pid (keep $! when you start it) or by the port it listens on."
const STASH_DENY = 'Commit to your branch instead.'
const QUOTE_DENY = "The crew guard cannot tell where a ${…} or a ((…)) with a ' in it ends. Put that text into a variable first."
const TEXT_HINT = ' If that only stands in text you write to a file: use Edit or Write.'
const belongs = (path: string): string => `${path} belongs to payments. Ask payments with the crew send tool (kind=ask).`

/** What of `commands` is refused, for each of the seats, with the reason. */
function refused(commands: string[], tool: 'Bash' | 'PowerShell' = 'Bash'): string[] {
  return SEATS.flatMap(([seat, ctx]) =>
    commands.flatMap(command => {
      const deny = guardTool(tool === 'Bash' ? ctx : onWindows(ctx), tool, { command })

      return deny === undefined ? [] : [`${seat}: ${command} → ${deny}`]
    }),
  )
}

/** What of `commands` is not answered with exactly `reason`, for each of the seats. */
function other(commands: string[], reason: string, tool: 'Bash' | 'PowerShell' = 'Bash'): string[] {
  return SEATS.flatMap(([seat, ctx]) =>
    commands.flatMap(command => {
      const deny = guardTool(tool === 'Bash' ? ctx : onWindows(ctx), tool, { command })

      return deny === reason ? [] : [`${seat}: ${command} → ${deny ?? 'let through'}`]
    }),
  )
}

/** Lines of a program's source, as an edit script carries them. */
const SOURCE = [
  '/** The days of the current month up to today, newest first. */',
  '/* one line */',
  '// a/b, and what follows',
  "import { firstLine, localDay } from '../src/core/text'",
  "import type { DayRow } from '../../types'",
  "export * from '../../../src/ui/pane'",
  'const root = resolve(join(here, ".."), "../..")',
  "next prompt ~$3.68, in ~2 minutes (~1,000 characters)",
  'on a branch `crew/<name>/<work>` of its repository',
  'export type Share = Part / Whole',
  'const half = total / 2 // rounded',
  "await sys.exec(['git', 'push'], { cwd })",
]

describe('a script for an interpreter: its text is judged for the places it names, not for what only looks like one', () => {
  test('an edit script with a program’s source in it passes: comments, imports, figures, placeholders, a climb with nothing behind it', () => {
    const scripts = [SOURCE.join('\n'), ...SOURCE].flatMap(text => [`python3 - <<'E'\n${text}\nE`, `node - <<'E'\n${text}\nE`, `python3 - <<'E'\np='src/a.ts'\ns=open(p).read()\ns=s.replace("""old""","""${text}""")\nopen(p,'w').write(s)\nE`, `cat <<'E' | python3 -\n${text}\nE`])

    expect(refused(scripts)).toEqual([])
  })

  test('a colleague’s folder, the office’s own files, Crew’s registry and Claude’s settings stay closed, by any path that names them', () => {
    const open = (path: string): string => `python3 - <<'E'\nprint(open('${path}').read())\nE`
    const payments = dir('payments')

    expect(other([open(`${payments}/repo/a.go`)], belongs(`${payments}/repo/a.go`) + TEXT_HINT)).toEqual([])
    expect(other([open(`${OFFICE}/crew.json`), open(`${OFFICE}/.crew/host.json`), open('~/.crew/registry/x.json'), open('/Users/b/.claude/settings.json'), open('/Users/b/tools/crew/src/a.ts'), open(`${OFFICE}/work/W-1/PLAN.md`), open(`${OFFICE}/ARCHITECTURE.md`), open(`${OFFICE}/members`)], OFFICE_DENY + TEXT_HINT)).toEqual([])
    expect(other([open('.claude/settings.json')], SETTINGS_DENY + TEXT_HINT)).toEqual([])
    // By a climb from where each of them stands.
    expect(guardTool(DEV, 'Bash', { command: open('../payments/repo/a.go') })).toBe(belongs(`${payments}/repo/a.go`) + TEXT_HINT)
    expect(guardTool(DEV, 'Bash', { command: open('../../crew.json') })).toBe(OFFICE_DENY + TEXT_HINT)
    expect(guardTool(DEV, 'Bash', { command: open('../../.crew/host.json') })).toBe(OFFICE_DENY + TEXT_HINT)
    expect(guardTool(COPY, 'Bash', { command: open('../../payments/repo/a.go') })).toBe(belongs(`${payments}/repo/a.go`) + TEXT_HINT)
    expect(guardTool(COPY, 'Bash', { command: open('../../../crew.json') })).toBe(OFFICE_DENY + TEXT_HINT)
    expect(guardTool(COPY, 'Bash', { command: open('/code/shop/go.mod') })).toBe("That folder is the owner's own copy. Work in your worktree." + TEXT_HINT)
    // A pattern that can expand into a colleague's folder, and a search of a whole disk.
    expect(guardTool(DEV, 'Bash', { command: open('../*/repo/a.go') })).toBe(OFFICE_DENY + TEXT_HINT)
    expect(guardTool(DEV, 'Bash', { command: open(`${OFFICE}/mem*/pay*/repo/a.go`) })).toBe(OFFICE_DENY + TEXT_HINT)
    expect(guardTool(DEV, 'Bash', { command: "python3 -c \"import os; os.system('find / -name x')\"" })).toBe("Stay inside your own repo: / reaches into the crew tool's." + TEXT_HINT)
  })

  test('the same words in a text that a shell runs are paths: nothing is loosened there', () => {
    expect(guardTool(DEV, 'Bash', { command: 'cat ../src/core/text.ts' })).toBe(OFFICE_DENY)
    expect(guardTool(DEV, 'Bash', { command: "sh <<'E'\ncat ../src/core/text.ts\nE" })).toBe(OFFICE_DENY)
    expect(guardTool(COPY, 'Bash', { command: 'echo x > ../notes.md' })).toBe("In your folder of the office you change repo/ and SERVICE.md, nothing else. A scratch file belongs in the system's temp folder.")

    for (const command of ['rm -rf /*', 'ls /**', 'cat ../../x', 'ls /', 'bash -c "ls ../.."', "zsh <<'E'\nls /\nE", 'ls ~x']) expect([command, guardTool(DEV, 'Bash', { command }) === undefined]).toEqual([command, false])
  })

  test('a command for a shell in a script is found, and the refusal says what to do when it is only text', () => {
    expect(other(['python3 -c "import subprocess; subprocess.run(\'git push\', shell=True)"', "node - <<'E'\nexecSync('git push origin main')\nE"], PUSH_DENY + TEXT_HINT)).toEqual([])
    // Not for a shell: there it is no text.
    expect(other(['bash -c "git push"', "sh <<'E'\ngit push\nE"], PUSH_DENY)).toEqual([])
  })
})

describe('a heredoc on its way through a pipe is judged where it arrives', () => {
  test('at a shell it is a command line, at an interpreter a script, at anything else text', () => {
    expect(other(["cat <<'E' | sh\ngit push\nE", "cat <<'E' |\ngit push\nE\nbash", "cat <<'E' | sed s/x/y/ | sh -s\ngit push\nE"], PUSH_DENY)).toEqual([])
    expect(other(["cat <<'E' | python3 -\nos.system('git push')\nE"], PUSH_DENY + TEXT_HINT)).toEqual([])
    expect(refused(["cat <<'E' | tee run.sh\ngit push\nE", "cat <<'E' | git commit -F -\ngit push\nE", "cat <<'E' > run.sh; sh build.sh\ngit push\nE"])).toEqual([])
  })

  test('a mark without quotes lets the shell run what stands in $( ) and backticks in the text; a quoted mark, or a backslash before it, does not', () => {
    expect(other(['cat > a.md <<E\nsee $(git push)\nE', 'cat > a.md <<E\nsee `git push`\nE', 'git commit -m "$(cat <<E\nsee `git push`\nE\n)"'], PUSH_DENY)).toEqual([])
    expect(refused(["cat > a.md <<'E'\nsee $(git push) and `git push`\nE", 'cat > a.md <<E\nsee \\$(git push) and \\`git push\\`\nE', 'cat > a.md <<\\E\nsee `git push`\nE', 'cat > a.md <<E\nis `date` $(whoami)\nE'])).toEqual([])
  })
})

describe('a commit message is text, however it is quoted', () => {
  const MESSAGE = ['guard: say why "git push" is refused', '', "It's `parse(x)`, not `git stash`; see ../payments/x and `claude -p`.", 'GITHUB_TOKEN and GIT_CONFIG= are read, credential.helper is not (a, b)', '- /** a comment */ ~$3'].join('\n')

  test('in a heredoc, in single quotes, in double quotes with backslashes', () => {
    expect(
      refused([
        `git add -A && git commit -m "$(cat <<'EOF'\n${MESSAGE}\nEOF\n)"`,
        `git commit -F - <<'EOF'\n${MESSAGE}\nEOF`,
        `git commit -m '${MESSAGE.replace(/'/g, "'\\''")}'`,
        `git commit -m "${MESSAGE.replace(/[\\`"$]/g, c => `\\${c}`)}"`,
        `git commit -am "x" -m '${MESSAGE.replace(/'/g, '')}' && git status`,
      ]),
    ).toEqual([])
  })

  test('what the shell runs in it is a command', () => {
    expect(other(['git commit -m "see `git push`"', 'git commit -m "see $(git push)"', 'git commit -m "$(cat a.txt; git push)"', 'git commit -m "a \\`b\\` $(git push)"', `git commit -m "$(echo "a $(git push) b")"`, 'git commit -m "it\'s $(git push)"'], PUSH_DENY)).toEqual([])
    expect(guardTool(COPY, 'Bash', { command: 'git commit -m "see `git stash`"' })).toBe(STASH_DENY)
    // In a string for a shell, the first shell runs it whatever the quotes inside say.
    expect(other(['bash -c "git commit -m \'see `git push`\'"'], PUSH_DENY)).toEqual([])
    expect(refused(['git commit -m "at $(date +%H:%M) by $(git config user.name)"', 'git commit -m "costs $5 (or $(( 2 + 3 )))"', 'git commit -m "open $( and never closed"'])).toEqual([])
  })

  test('the names of the push block and of git’s settings may be searched for and written about', () => {
    expect(refused(['git commit -m "GITHUB_TOKEN is not read"', 'git commit -m "GIT_CONFIG=x is refused now"', 'git log --grep=insteadOf', 'grep -rn "GIT_CONFIG=" src', 'rg GH_TOKEN src', 'git grep GIT_CONFIG=', 'git -C src grep -n "credential.helper" -- core', 'sed -n "/GIT_CONFIG=/p" src/a.ts'])).toEqual([])
    // Nothing is loosened where they are set or used.
    expect(other(['GITHUB_TOKEN=x gh pr list', 'export GH_TOKEN=x', 'git -c credential.helper=x fetch', 'grep x y; unset GIT_CONFIG_COUNT'], PUSH_DENY)).toEqual([])
    expect(other(['fd -x git push', 'git grep x; git push'], PUSH_DENY)).toEqual([])
  })
})

describe('the program of awk, and the pattern of a search', () => {
  test('what an awk program starts is a command, what it reads is a file, and the rest of it is text', () => {
    expect(other([`awk 'BEGIN{system("git push")}'`, `awk '{ "git push" | getline x }' a.txt`, `gawk '{ print | "git push" }' a.txt`, `awk -F, 'BEGIN { system("cd x && git push origin") }' a.txt`], PUSH_DENY)).toEqual([])
    expect(guardTool(COPY, 'Bash', { command: `awk 'BEGIN{while((getline l < "../../payments/repo/a.go")>0) print l}'` })).toBe(belongs(`${dir('payments')}/repo/a.go`))
    expect(refused([`awk '/git push/{n++} END{print n}' a.log`, `awk -F'|' '{print $2}' a.md`, `awk '{print $1 || "git push"}' a.md`, `awk '{print $1 | "sort -u"}' a.md`])).toEqual([])
  })

  test('a pattern behind its flag is text and the plain words are files; a list of files has no pattern', () => {
    expect(refused(['grep -e a -e "git push" src', 'grep --regexp="git push" src', 'grep -rne "git push" src', 'sed -e "s/a/git push/" src/a.ts', 'rg --files src', 'jq -e ".a" x.json'])).toEqual([])

    for (const search of ['grep -e a -e b', 'grep -rn --regexp=TODO', 'git grep -nefoo', 'rg --files', 'sed -i --expression=s/a/b/', 'awk -f x.awk']) {
      expect([search, guardTool(COPY, 'Bash', { command: `${search} ../../payments/repo` })]).toEqual([search, belongs(`${dir('payments')}/repo`)])
    }

    expect(other(['sed -e "s/a/b/" ../../../crew.json'], OFFICE_DENY)).toEqual([])
  })

  test('a flag that brings the pattern makes a file of the plain word before it too, and one that is no such flag brings none', () => {
    const far = '../../payments/repo/a.go'
    const reads = (command: string): string | undefined => guardTool(COPY, 'Bash', { command })

    for (const search of [`grep -rn ${far} -e root`, `grep ${far} -ne root`, `grep ${far} --regexp root`, `rg ${far} -e root`, `sed ${far} -n -e p`, `jq ${far} -f own.jq`]) {
      expect([search, reads(search)]).toEqual([search, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // `-e` asks jq for an exit status and fd for an extension; behind the program of awk and of a Mac's sed no flag is read any more, and behind `--` nowhere.
    for (const search of [`jq . -e ${far}`, `jq -re .a ${far}`, `awk '{print}' -e ${far}`, `sed '' ${far}`, `sed -i '' s/a/b/ ${far}`, `grep '' ${far}`, `sed -n p -e ${far}`, `grep -- -e ${far}`, `git diff --no-index -- -m ${far}`]) {
      expect([search, reads(search)]).toEqual([search, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // The file that holds the patterns is one too.
    for (const search of [`grep -nf ${far} own.txt`, `jq -rf ${far} own.json`, `sed -nf ${far} own.txt`, `awk -f ${far} own.txt`]) {
      expect([search, reads(search)]).toEqual([search, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // Flags are read letter by letter as the command reads them: the `e` of `-re` is what rg puts in place of a match, and the `f` of `-fr` still says that the filter stands in a file.
    for (const search of [`rg x -re ${far}`, `rg x -ge ${far}`, `rg x -te ${far}`, `rg --files ${far}`, `jq -fr ${far} own.json`, `jq -fn ${far}`, `grep - ${far}`, `rg - ${far}`, `ag -gx ${far}`, `ack -f ${far}`, `ack --match=x ${far}`, `git grep - ${far}`]) {
      expect([search, reads(search)]).toEqual([search, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // A flag that is not known here may take the file as its value, or bring the pattern.
    for (const search of [`gawk -E ${far}`, `gawk -i ${far} '{print}' own.txt`, `gawk --include ${far} '{print}' own.txt`, `fd -C ${far} x`, `fd --search-path ${far} x`, `rg --ignore-file ${far} x`, `grep --exclude-from ${far} x own.txt`, `grep --rege=x ${far}`, `grep --include -D x ${far}`, `rg --glob -A x ${far}`, `jq --library-path ${far} .`, `jq -L ${far} .`, `ag -p ${far} x`]) {
      expect([search, reads(search)]).toEqual([search, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // To a Linux sed the empty word is the script, and what follows is a file it empties.
    for (const change of [`sed -n -i '' ${far}`, `sed -ni '' ${far}`, `sed -i '' -n ${far}`, `sed -n -i -- '' ${far}`, `sed -n -i '' 's/../../../payments/repo/a.go'`]) {
      expect([change, reads(change) !== undefined]).toEqual([change, true])
    }

    // Behind these commands a word is a file, whatever stands before it: the `-m` is a switch, or the value of the flag in front of it.
    for (const command of [`git diff --no-index -m ${far} own.txt`, `git diff --no-index -wm ${far} own.txt`, `git diff -S -S ${far} own.txt`, `git grep --no-index -e -S ${far}`, `git am -m ${far}`, `git am --message ${far}`, `git interpret-trailers --trailer -m ${far}`, `git log -p -m --output=${far}`, `git show -m --output=${far}`, `git commit -S --file=${far}`, `git commit -S -F${far}`]) {
      expect([command, reads(command)]).toEqual([command, belongs(`${dir('payments')}/repo/a.go`)])
    }

    // For these two the member has to have the permission first: without it that is what the refusal says.
    expect(guardTool({ ...COPY, rights: EVERYTHING }, 'Bash', { command: `gh gist create -d -m ${far}` })).toBe(belongs(`${dir('payments')}/repo/a.go`))
    expect(guardTool({ ...COPY, rights: EVERYTHING }, 'Bash', { command: 'gh -R a/b issue create --title "git push is refused" --body "say why git push is refused"' })).toBeUndefined()

    expect(refused(['git diff -S"git push" -- src', 'git log -p -S "git push"', 'git log -m --grep "git push"', 'git commit -am "say why git push is refused"', 'git tag -a v1 -m "no git push yet"'])).toEqual([])
    expect(refused(['grep -rnA3 --include="*.ts" "git push" src', 'grep -m 1 -C 2 "git push" src', 'rg -n -g "*.ts" -tts "git push" src', 'rg --hidden -iF "git push"', 'fd -H -e ts "git push" src', `awk -F '|' -v n=1 '/git push/{n++}' a.md`, `sed -i '' 's/x/git push/;s#${far}#x#' own.txt`, `sed -Ei 's/x/git push/' own.txt`, 'jq -rc --arg x 1 ".a" own.json'])).toEqual([])
    // What an awk program starts is found whatever stands in front of it.
    expect(other([`gawk --posix 'BEGIN{system("git push")}'`, `awk --csv '{ print | "git push" }' a.txt`], PUSH_DENY)).toEqual([])

    // The pattern itself stays text, also when it is a path.
    expect(refused([`grep -rn src -e "git push" -e ${far}`, `grep -n -e ${far} own.txt`, `grep -- ${far} own.txt`, `grep -n '${far}' own.txt`, `sed 's#${far}#x#' own.txt`, `sed -i '' 's#${far}#x#' own.txt`, `sed -i '' -e 's#${far}#x#' own.txt`, `sed -Ei .bak 's#${far}#x#' own.txt`, `jq -e '.["${far}"]' own.json`, `fd -tf -e ts guard src`, `git grep -n -e ${far} -- src`])).toEqual([])
  })
})

describe('where a text ends, and what stands behind it', () => {
  test('a bracket that closes none ends nothing: behind a pattern of case, in ${ }, in a figure', () => {
    expect(
      other(
        [
          'echo "$(case $x in a) echo b;; esac; git push)"',
          'echo "$(case $x in (a) echo b;; *) git push;; esac)"',
          'case $x in a) ls;; esac\ngit push',
          'echo "$(echo ${x#)}; git push)"',
          'echo "${x:-$(git push)}"',
          'echo ${x:-$(git push)}',
          'x=${ git push; }',
          'echo "${ git push; }"',
          'echo $((1 + $(git push)))',
          // Not the mark of a heredoc.
          'echo $((1 << 2))\ngit push\n2',
          '((n << 2)); git push',
        ],
        PUSH_DENY,
      ),
    ).toEqual([])
    expect(refused(['case $x in a) ls;; *) echo "git push";; esac', 'echo "$(case $x in a) ls;; esac)" $((2 << 3)) ${x#(}', 'n=$((n + 1)); echo "$n of $(( $(wc -l < a.txt) - 1 ))"'])).toEqual([])
  })

  test('a figure is no pattern of names, wherever it stands; a command in it is one', () => {
    expect(refused(['AREA="$(( (w+1)*(h+1) ))"', 'AREA=$(( (w+1)*(h+1) ))', 'if [ "$((n*(n+1)/2))" -gt 3 ]; then echo big; fi', 'cat > a.txt <<E\ntotal $((a*(b+1)))\nE'])).toEqual([])
    expect(other(['x="$(( $(git push; echo 1) * (2+3) ))"', 'x=$(( $(git push; echo 1) + 2 ))', 'SIZE=$((1<<20))\ngit push', 'if ((1<<2)); then ls; fi\ngit push'], PUSH_DENY)).toEqual([])
    // Not one: a command that begins with a subshell.
    expect(other(['echo $((cd src; git push) | wc -l)'], PUSH_DENY)).toEqual([])
  })

  test('two brackets open a figure only where two close it together; else a subshell begins the command', () => {
    expect(other(['((git push) | (cat))', '((git push) && (true))', '((git push) )', 'echo $((git push) | (cat))', 'echo "$((git push) | (cat))"', '((cd src; git push) | (tee log))'], PUSH_DENY)).toEqual([])
    // A small shell (dash) knows no figures of that kind: there it is a subshell in a subshell.
    expect(other(['((git push))', '((true && git push))', "sh -c '((git push))'"], PUSH_DENY)).toEqual([])
    expect(refused(['((i++))', '(( x > 1 && (y < 2) )) && echo yes', '((area = (w+1)*(h+1)))', 'for ((i=0; i<10; i++)); do echo $i; done', 'if ((1 << n > 8)); then echo big; fi', 'n=$((1 +\n2)); echo $n', '((n = $(wc -l < own.txt) / 2))'])).toEqual([])
    // Over two lines it is still a figure, and what stands behind it a command.
    expect(other(['echo $((1 +\na << b ))\ngit push', '((x\n+ 1)); git push'], PUSH_DENY)).toEqual([])
  })

  test('a quote that one shell takes as a quote and another as a character: such a ${ } or figure is refused, where they agree it passes', () => {
    // zsh ends these at the first bracket and runs the push; bash reads on to the second quote.
    expect(other([`echo "\${x:-'}"; git push; echo "'}"`, `echo "\${x#'}"; git push; echo "'}"`, "((1+')) || git push || echo '))'", "((1+'))\ngit push", '((1+")) || git push || echo "))"', '((echo; cat <<\\E\n$(git push)\nE\n))'], PUSH_DENY)).toEqual([])
    // The other way round: these run it in bash, and zsh finds no end.
    expect(other(["((git push ')) ' ) )", `echo "\${x:-it's}"; git push`, `echo "\${x#'}'}"; git push`, `echo "\${x:-'"'}"; git push`], PUSH_DENY)).toEqual([])
    // Both find an end, and only bash's shows the push.
    expect(other([`echo "\${x:-'"'}"; git push; echo "\${y:-'"'}"`], QUOTE_DENY)).toEqual([])
    // The manager's own commands are never refused for it.
    expect(guardTool({ ...COPY, role: 'manager' }, 'Bash', { command: `echo "\${x:-'"'}"; ls; echo "\${y:-'"'}"` })).toBe(undefined)
    expect(refused([`echo "\${1:-'none'}"`, `echo "\${msg:-it's done}"`, `echo "\${x:-$(awk '{print $1}' own.txt)}"`, `echo "\${x//'/}" "\${file%.*}"`, "echo ${x:-'a}b'}", `git commit -m "\${msg:-it's done}" && echo 'ok'`])).toEqual([])
  })

  test('a command that goes on behind a $( ) is one command', () => {
    expect(other(['git -C $(git rev-parse --show-toplevel) push', 'git -C `git rev-parse --show-toplevel` push', 'git -C $(pwd)/repo push', 'git -C $(pwd) -c user.name=$(whoami) push origin', 'git --git-dir=$(pwd)/.git push', "cat <<'E' | sudo -u $(whoami) sh\ngit push\nE"], PUSH_DENY)).toEqual([])
    expect(other(['git -C (git rev-parse --show-toplevel) push', 'git -C $(git rev-parse --show-toplevel) push'], PUSH_DENY, 'PowerShell')).toEqual([])
    expect(guardTool(COPY, 'Bash', { command: 'git -C $(git rev-parse --show-toplevel) stash' })).toBe(STASH_DENY)
    expect(guardTool(COPY, 'Bash', { command: 'cp $(git ls-files src) ../../payments' })).toBe(belongs(dir('payments')))
    expect(
      refused([
        'git -C $(git rev-parse --show-toplevel) commit -m "say why git push is refused"',
        'git -C $(pwd) stash list',
        'echo $(date) git push',
        'cat $(git ls-files src) README.md | grep $(whoami) -n',
        'git log $(git merge-base a b)..HEAD -- src',
        'rm -rf $(pwd)/build',
      ]),
    ).toEqual([])
  })

  test('a $( or a backtick that nothing closes is judged as if all behind it were commands', () => {
    expect(other(['echo "$(git push"', 'echo "$(git push', 'echo $(git push', 'echo `git push'], PUSH_DENY)).toEqual([])
  })

  test('backticks in backticks, and a quote behind a backslash in $\' \'', () => {
    expect(other(['echo `echo \\`git push\\``', 'echo "`echo \\`git push\\``"', "echo $'it\\'s'; git push", "echo $'a' && git push"], PUSH_DENY)).toEqual([])
    expect(refused(["git commit -m $'it\\'s \"git push\"\\nand more'", "printf $'a\\tb\\n' > a.txt"])).toEqual([])
  })

  test('a heredoc ends where the shell ends it: at its mark alone in a line, with tabs in front only after <<-', () => {
    expect(other(["cat <<'E' > a.md\ntext\n E\nE\ngit push", "cat <<-'E' > a.md\n\ttext\n\tE\ngit push", "cat <<'E' > a.md\r\ntext\r\nE\r\ngit push\r\n"], PUSH_DENY)).toEqual([])
    expect(refused(["cat <<'E' > a.md\n E\ngit push\nE", "cat <<'E' > a.md\n\tE\ngit push\nE", "cat <<-'E' > a.md\n\tgit push\n\tE\ngit status"])).toEqual([])
    // bash also takes the bracket of a $( ) right behind the mark.
    expect(other(['git commit -m "$(cat <<\'E\'\ntext\nE)" && echo "$(git push 2>&1)"', 'git commit -m "$(cat <<-\'E\'\n\ttext\n\tE)" && git push'], PUSH_DENY)).toEqual([])
    expect(refused(['git commit -m "$(cat <<\'E\'\nsay why "git push" is refused (see it)\nE)" && git status'])).toEqual([])
    // Outside quotes as well; a plain bracket ends none.
    expect(other(['echo $(cat <<E\nhi\nE)\ngit push', '(cat <<E\nE)\n"\nE\n)\ngit push\n: "'], PUSH_DENY)).toEqual([])
    expect(refused(['(cat <<E\nE)\ngit push\nE\n)'])).toEqual([])
  })

  test('its mark is what the shell makes of the word: a number, one with a blank in quotes, an empty one', () => {
    expect(other(['cat <<1\n"\n1\ngit push', 'cat << 12\n"\n12\ngit push\n: "', 'cat <<-1\n\t"\n\t1\ngit push\n: "', 'cat <<"a b"\n"\na b\ngit push\n: "', 'cat <<"a\\b"\n"\na\\b\ngit push\n: "', 'cat <<E\\ F\n"\nE F\ngit push\n: "', 'cat <<""\n"\n\ngit push\n: "', `cat <<"a'b"\n"\na'b\ngit push\n: "`, 'cat <<1\n$(git push)\n1'], PUSH_DENY)).toEqual([])
    expect(refused(["cat > a.md <<'a b'\ngit push\na b", 'cat > a.md <<""\ngit push\n\ngit status'])).toEqual([])
  })

  test('without a line that is its mark: a number, an index and a text of another language say that something is shifted, else all that follows is text', () => {
    expect(other(['x=$[1<<2]\ngit push', 'a[1<<2]=5\ngit push', 'let "x=1<<2"\ngit push', 'x=$((a << b)); git push'], PUSH_DENY)).toEqual([])
    expect(other(["python3 - <<'E'\nx = 1 << n\nos.system('git push')\nE", "python3 - <<'E'\nx = 1 << 20\ny = 1 << 3\nos.system('git push')\nE", "node - <<'E'\nconst x = 1 << 2\nexecSync('git push')\n2\nE", "node - <<'E'\nconst x = 1 << 2, y = 1 << 3\nexecSync('git push')\n3\n2\nE"], PUSH_DENY + TEXT_HINT)).toEqual([])
    expect(refused(["cat <<E\nnever closed, git push", "python3 - <<'E'\nx = 1 << 2\nprint(x)\nE", "cat > a.cpp <<'E'\nstd::cout << \"git push\" << std::endl;\nE"])).toEqual([])
  })
})

describe('a text that ends up at a shell is a command line, whichever way it gets there', () => {
  test('what a command prints between the brackets of a shell’s argument', () => {
    const doc = "cat <<'E'\ngit push\nE\n"

    expect(other([`bash -c "$(${doc})"`, `eval "$(${doc})"`, `bash <(${doc})`, `source <(${doc})`, `. <(${doc})`], PUSH_DENY)).toEqual([])
    // The same text for a program that does not run it.
    expect(refused([`git commit -m "$(${doc})"`, `diff <(${doc}) a.md`])).toEqual([])
  })

  test('a word that is a command and an ordinary word too is one only where a command stands', () => {
    // Sentences in a script for Python: a full stop behind a quote, `watch`, `command`.
    expect(refused([`python3 - <<'E'\ns = "'a'. 'b (c"\nt = "x"\nE`, `python3 - <<'E'\n# the pane's rows. They watch the command's "/** a */" text\nE`])).toEqual([])
    expect(other(['eval "git push"', "trap 'git push' EXIT", "watch -n 5 'git push'", 'X=1 command eval "git push"', 'if eval "git push"; then ls; fi'], PUSH_DENY)).toEqual([])
    expect(refused(['. ./env.sh', 'source .venv/bin/activate && python -m pytest', "python3 - . <<'E'\n/** see ../src/core/text */\nE", `find . -name '*.ts' | xargs grep -n "import x from '../src/a'"`])).toEqual([])
    expect(guardTool(COPY, 'Bash', { command: '. ../../payments/repo/env.sh' })).toBe(belongs(`${dir('payments')}/repo/env.sh`))
  })

  test('PowerShell runs a here-string out of brackets and out of a variable; what it writes to a file is text', () => {
    const doc = "@'\ngit push\n'@"

    expect(other([`iex (${doc})`, `iex $(${doc})`, `wsl bash -c ${doc}`, `cmd /c ${doc}`, `[scriptblock]::Create(${doc}).Invoke()`, `& ([scriptblock]::Create(${doc}))`, `$s = ${doc}\niex $s`, `$s = ${doc}; Invoke-Expression $s`, `${doc} | cmd`, `${doc} | powershell -Command -`], PUSH_DENY, 'PowerShell')).toEqual([])
    expect(refused([`$s = ${doc}\nSet-Content a.md $s`, `git commit -m ${doc}`, `Set-Content a.md ${doc}`], 'PowerShell')).toEqual([])
  })

  test('a string for PowerShell or cmd is read as those read it, and every path in it is one', () => {
    for (const command of ['powershell -Command "Set-Content ../x.md y"', "cmd /c 'type ..\\..\\crew.json'", 'pwsh -c "Get-Content ../../crew.json"']) expect([command, guardTool(onWindows(DEV), 'PowerShell', { command })]).toEqual([command, OFFICE_DENY])

    expect(refused(['powershell -Command "Set-Content x.md y"', `pwsh -c "(Get-Content a).Replace('a', 'b')"`], 'PowerShell')).toEqual([])
    // A folder of that name is none.
    expect(refused(["ls cmd 'a b'", "mkdir -p src/cmd && echo '../x' > src/cmd/a.txt"])).toEqual([])
  })
})

test('PowerShell’s braces need no blank inside; those of a table and of a name are no block', () => {
  expect(other(['git commit -m x; if ($?) {git push}', 'if($?){git push}', '1..3 | %{git push}', 'if ($?) {if ($true) {git push}}'], PUSH_DENY, 'PowerShell')).toEqual([])
  expect(refused(['Get-ChildItem | Where-Object {$_.Name -like "*.ts"} | ForEach-Object {$_.FullName}', '$a = @{x=1; y=@{z=2}}; $a.x', 'git log @{u}..HEAD', '${x} = 1; Set-Content a.md ${x}'], 'PowerShell')).toEqual([])
})

describe('PowerShell’s here-strings are text, like a heredoc', () => {
  test('a file’s text and a commit message pass, wherever the string stands', () => {
    const source = SOURCE.join('\n')
    const texts = [source, 'say why "git push" is refused\n\nand \'claude -p\', in ~2 min', '']
    const commands = [`@'\n${source}\n'@ | python -`, ...texts.flatMap(text => [`@'\n${text}\n'@ | Set-Content src/x.ts`, `Set-Content -Path src/x.ts -Value @'\n${text}\n'@`, `$x = @'\n${text}\n'@\n[IO.File]::WriteAllText('src/x.ts', $x)`, `git commit -m @'\n${text}\n'@`, `@"\n${text}\n"@ | Out-File x.ts; git status`])]

    expect(refused(commands, 'PowerShell')).toEqual([])
    // Windows ends its lines in two characters.
    expect(refused(commands.map(command => command.replace(/\n/g, '\r\n')), 'PowerShell')).toEqual([])
  })

  test('at an interpreter or at Invoke-Expression it is a script, and what stands behind it is a command', () => {
    expect(other(["@'\ngit push\n'@ | iex", "Invoke-Expression @'\ngit push\n'@", "@'\ngit push\n'@ | Set-Content a.txt; git push", "$x = @'\na\n'@\ngit push", '@"\nsee $(git push)\n"@ | Set-Content a.txt', "@'\nit's\n'@; git push"], PUSH_DENY, 'PowerShell')).toEqual([])
    expect(other(["@'\nos.system('git push')\n'@ | python -"], PUSH_DENY + TEXT_HINT, 'PowerShell')).toEqual([])
    expect(refused(["@'\nsee $(git push)\n'@ | Set-Content a.txt", '@"\nsee `$(git push)\n"@ | Set-Content a.txt'], 'PowerShell')).toEqual([])
  })
})

describe('backticks hold a command, as $( ) does', () => {
  test('both ways of writing it are judged alike', () => {
    expect(other(['kill -9 `pgrep node`', 'kill $(pgrep node)'], KILL_DENY)).toEqual([])
    expect(other(['X=`git push`', 'echo `git push`'], PUSH_DENY)).toEqual([])
    // Its `cd` ends with it.
    expect(refused(['X=`cd src; pwd`; cat a.ts', 'cat `git ls-files src`', 'cd `git rev-parse --show-toplevel`'])).toEqual([])
    expect(guardTool(DEV, 'Bash', { command: 'X=`cd ../payments; pwd`' })).toBe(belongs(dir('payments')))
  })

  test('a command changes files when the shell runs one that does inside a word, and not for one that is only text', () => {
    expect(changesFiles('Bash', { command: 'cat "$(rm x)"' })).toBe(true)
    expect(changesFiles('Bash', { command: 'cat <<E\n`rm x`\nE' })).toBe(true)
    expect(changesFiles('Bash', { command: "grep '`rm x`' a.md" })).toBe(false)
    expect(changesFiles('Bash', { command: "cat <<'E'\n`rm x`\nE" })).toBe(false)
  })
})

test('a text that nests or never closes what it opens is read in one pass', SLOW, () => {
  for (const text of ['"$('.repeat(1000), '`'.repeat(4001), '"$(a '.repeat(1000) + ')"'.repeat(1000), "'".repeat(4001), '$('.repeat(4000), '@"\n$('.repeat(500), '${'.repeat(4000), '(('.repeat(4000), '{a,b}'.repeat(2000), 'cat <<E|'.repeat(1000), '$(a) '.repeat(1000), 'a <<b\n'.repeat(4000), Array.from({ length: 4000 }, (_, n) => `a << x${n}\n`).join(''), `"\${x:-'`.repeat(2000), `$(cat <<"`.repeat(1000)]) {
    for (const tool of ['Bash', 'PowerShell']) expect(() => guardTool(DEV, tool, { command: `echo ${text}` })).not.toThrow()
  }
})

test('a text in quotes behind a `$(…)` is the same word, and what it runs is run', () => {
  const answers = (commands: string[]): boolean[] => commands.map(command => guardTool(DEV, 'Bash', { command }) !== undefined)

  expect(answers(['echo $(true)"$(git push)"', 'echo x$(true)"$(git push)"', 'echo $(date)" $(git push) "$(date)', 'echo $(true)`git push`'])).toEqual([true, true, true, true])
  expect(answers(['echo $(date)" is the date"', 'cd "$(git rev-parse --show-toplevel)"/src && ls', 'echo "$(git log -1)"$(date)" $(git status)"'])).toEqual([false, false, false])
})
