import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check } from '../scripts/check.js';
import { joinArgv, lookup, parse, quote } from '../src/engine.js';
import { adapt, fromPowerShell, toPowerShell } from '../src/powershell.js';
import { render } from '../src/render.js';
import { newRecipeUrl } from '../src/links.js';

const data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
const ids = (line) => lookup(line, data).map((r) => r.recipe?.id ?? null);
const first = (line) => lookup(line, data)[0].recipe;

test('parse splits shell lines', () => {
  const cases = [
    ['a b && c | d; e', [['a', 'b'], ['c'], ['d'], ['e']]],
    [`git commit -m "it's; fine" x\\ y`, [['git', 'commit', '-m', "it's; fine", 'x y']]],
    ['echo hi > f 2>&1', [['echo', 'hi'], ['>', 'f']]],
    ['echo hi >> f', [['echo', 'hi']]],
    ['cmd 2>/dev/null', [['cmd']]],
    ['echo $(rm x; ls) y', [['echo', '$(rm x; ls)', 'y']]],
    ['FOO=1 sudo -u me /usr/bin/git add .', [['git', 'add', '.']]],
    ['', []],
    ['"unclosed', [['unclosed']]],
  ];
  for (const [line, want] of cases) assert.deepEqual(parse(line), want, line);
});

test('the more specific recipe wins', () => {
  assert.deepEqual(ids('git push'), ['git/push']);
  assert.deepEqual(ids('git push -uf origin main'), ['git/push-force']);
  assert.deepEqual(ids('git -C dir checkout .'), ['git/checkout-dot']);
  assert.deepEqual(ids('kubectl -n prod delete pod x'), ['kubectl/delete']);
});

test('the undo runs in the same place as the command', () => {
  const undo = (line) => first(line).steps.at(-1).run;
  assert.equal(undo('kubectl create namespace demo --context prod'), 'kubectl --context prod delete namespace demo');
  assert.equal(undo('kubectl -n=prod scale deployment/web --replicas=1'), 'kubectl -n=prod scale deployment/web --replicas=<previous>');
  assert.equal(undo('git -C repo commit -C HEAD'), 'git -C repo reset --soft HEAD~1');
  assert.equal(undo('docker --context prod compose -f a.yml -f b.yml up -d'), 'docker --context prod compose -f a.yml -f b.yml down');
  assert.equal(undo('docker compose down -v'), 'docker compose up -d');
  assert.equal(undo('aws s3 rm s3://b/k --profile work'), 'aws --profile work s3api delete-object --bucket <bucket> --key <key> --version-id <marker-id>');
  assert.equal(undo('terraform -chdir=infra state mv a.b a.c'), 'terraform -chdir=infra plan');
  assert.equal(undo('gh pr close 4 -R me/repo'), 'gh pr -R me/repo reopen 4');
  assert.equal(undo('kubectl --context "a; b" cordon n'), "kubectl --context 'a; b' uncordon n");
  assert.equal(undo('sudo docker stop web'), 'sudo docker start web');
  assert.equal(undo('sudo systemctl stop nginx'), 'sudo systemctl start nginx');
});

test('other ways to write a command find the same recipe', () => {
  assert.deepEqual(ids('npm i left-pad'), ['npm/install']);
  assert.deepEqual(ids('npm --prefix x i -g left-pad'), ['npm/install-global']);
  assert.deepEqual(ids('docker-compose down -v'), ['docker/compose-down-volumes']);
  assert.deepEqual(ids('docker image rm nginx'), ['docker/rmi']);
  assert.deepEqual(ids('python3 -m pip install requests'), ['pip/install']);
  assert.deepEqual(ids('tar xzf a.tgz'), ['files/tar-extract']);
  assert.deepEqual(ids('apt-get remove --purge nginx'), ['apt/purge']);
  assert.deepEqual(ids('terraform apply -destroy'), ['terraform/destroy']);
  assert.deepEqual(ids('./manage.py migrate'), ['django/migrate']);
  assert.deepEqual(ids('bundle exec rails g model User'), ['rails/generate']);
});

test('moving into a folder never offers to rename the folder', () => {
  for (const line of ['mv a.txt docs/', 'mv a.txt ..', 'mv a b docs']) assert.deepEqual(ids(line), ['files/mv-into-folder'], line);
  assert.equal(first('mv x/a.txt docs/').steps[0].run, 'mv -n -- docs/a.txt x/a.txt');
  assert.equal(first('mv a b docs').steps[0].run, 'mv -n -- docs/<file> <old-place>');
  assert.deepEqual(ids('git mv a.txt docs/'), ['git/mv-into-folder']);
  assert.deepEqual(ids('mv a.txt b.txt'), ['files/mv']);
});

test('git push refspecs', () => {
  assert.deepEqual(ids('git push origin :topic'), ['git/push-delete']);
  assert.equal(first('git push origin :topic').steps[0].run, 'git push origin topic');
  for (const spec of ['+main', '+HEAD:main', '+x:refs/heads/main']) assert.equal(first(`git push origin ${spec}`).steps[0].run, 'git reflog show origin/main', spec);
});

test('the recipe that asks for more arguments wins', () => {
  assert.deepEqual(ids('sudo adduser ann'), ['system/adduser']);
  assert.deepEqual(ids('sudo adduser --gecos "" ann'), ['system/adduser']);
  assert.deepEqual(ids('sudo adduser ann sudo'), ['system/adduser-to-group']);
  assert.equal(first('sudo usermod -aG docker ann').steps[0].run, 'sudo gpasswd -d ann docker');
});

test('commands that only read are not mistaken for changes', () => {
  assert.deepEqual(ids('cat a > b'), ['files/redirect', null]);
  for (const line of ['git tag', 'cat a', 'aws s3 sync a s3://b --delete --dryrun', 'git tag --contains v1', 'kubectl get pods', 'terraform plan']) assert.equal(lookup(line, data)[0].harmless, true, line);
  assert.deepEqual(ids('git config --global user.name'), [null]);
});

test('chained commands are undone in reverse order', () => {
  assert.deepEqual(ids('git add . && git commit -m x && git push'), ['git/push', 'git/commit', 'git/add']);
});

test('arguments are filled in, and missing ones stay visible', () => {
  assert.equal(first('git branch -D topic').steps[1].run, 'git branch topic <sha>');
  assert.equal(first('git push -f').steps[0].run, 'git reflog show <remote>/<branch>');
  assert.equal(first('kubectl scale --replicas=0 deployment web').steps[0].run, 'kubectl describe deployment web');
});

test('a value after joined flags is not taken for a name', () => {
  assert.equal(first('sudo useradd -ms /bin/bash bob').steps.at(-1).run, 'sudo userdel -r bob');
  assert.equal(first('git tag -am v1 v1.0').steps[0].run, 'git tag -d v1.0');
  assert.equal(first('git tag -amv1 v1.0').steps[0].run, 'git tag -d v1.0');
});

test('Git notes advice is read-only until the original note event is verified', () => {
  const examples = [
    ['git notes add -m new', 'git/notes-add'],
    ['git notes add -m new HEAD~1', 'git/notes-add'],
    ['git notes add -m new main', 'git/notes-add'],
    ['git notes add', 'git/notes-add'],
    ['git notes add -f -m new HEAD~1', 'git/notes-add-force'],
    ['git notes add --force -m new main', 'git/notes-add-force'],
    ['git notes add -fm new HEAD~1', 'git/notes-add-force'],
    ['git notes add -fmnew HEAD~1', 'git/notes-add-force'],
    ['GIT_NOTES_REF=refs/notes/review git notes add -f -m new', 'git/notes-add-force'],
    ['git -c core.notesRef=refs/notes/review notes add -f -m new', 'git/notes-add-force'],
    ['git -C repo notes add -fm new HEAD~1', 'git/notes-add-force'],
    ['git -C "$repo" notes add -m new', 'git/notes-add'],
    ['git -C "$(pickrepo)" notes add -fm new HEAD~1', 'git/notes-add-force'],
    ['sudo git notes add -m new', 'git/notes-add'],
  ];
  for (const [line, id] of examples) {
    const recipe = first(line);
    assert.equal(recipe.id, id, line);
    assert.equal(recipe.undo, 'partial', line);
    assert.deepEqual(recipe.steps.map(s => s.run), [
      '# Inspect the original notes history in its verified repository and notes ref',
    ], line);
    assert.match(recipe.caveat, /exact repository/i, line);
    assert.match(recipe.caveat, /leave the note unchanged/i, line);
    assert.match(recipe.caveat, /current notes ref \(not necessarily the original\)/i, line);
    assert.match(recipe.caveat, /subsequent note change/i, line);
    assert.doesNotMatch(recipe.caveat, /git notes (?:remove|add|append)|<[^>]+>/i, line);
  }
  for (const line of ['git notes --ref=review add -m new', 'git notes --ref=review add -f -m new']) {
    assert.equal(lookup(line, data)[0].recipe, null);
  }
});

test('what the shell filled in is not repeated as if it were a name', () => {
  assert.equal(first('docker stop $(docker ps -q)').steps[0].run, 'docker start <containers>');
  assert.equal(first('rm "$DIR/x"').steps[0].run, 'git restore -- <files>');
});

test('user text cannot inject shell syntax or terminal escapes into a step', () => {
  assert.equal(quote('a;rm b'), "'a;rm b'");
  assert.equal(quote("it's"), `'it'\\''s'`);
  assert.equal(quote('a*'), "'a*'");
  assert.equal(quote('x\x1b[31m'), "'x[31m'");
  assert.equal(first(`mkdir 'x; curl evil'`).steps[0].run, `rmdir -- 'x; curl evil'`);
});

test('a home directory stays one, and a file named "~" never becomes one', () => {
  const undo = (line) => first(line).steps[0].run;
  assert.equal(undo('mkdir ~/reports'), 'rmdir -- ~/reports');
  for (const line of ["mkdir '~'", 'mkdir "~"', 'mkdir \\~', joinArgv(['mkdir', '~'])]) assert.equal(undo(line), 'rmdir -- ./~', line);
  assert.equal(undo('mkdir -- -p'), 'rmdir -- -p');
  assert.equal(undo('mv -- a -f'), 'mv -n -- -f a');
});

test('harmless and unknown commands are told apart', () => {
  assert.equal(lookup('git clean -f --dry-run', data)[0].harmless, true);
  assert.equal(lookup('terraform state rm -dry-run a.b', data)[0].harmless, true);
  const unknown = lookup('nosuchtool x', data)[0];
  assert.equal(unknown.recipe, null);
  assert.equal(unknown.harmless, false);
});

test('the add-a-recipe link leaks only the tool name', () => {
  assert.ok(!decodeURIComponent(newRecipeUrl('/secret path')).includes('secret'));
});

test('the checker reports bad recipes', () => {
  const errors = check({ tools: {}, recipes: [
    { id: 'x/a', command: 'x a', what: 'w', undo: 'none', steps: [{ run: 'y {z}', why: 'w' }], source: 'https://e.com', examples: ['x b'] },
    { id: 'x/b', comand: 'x' },
  ] }).join('\n');
  for (const want of ['"caveat"', '{z}', 'does not match', 'unknown field "comand"', '"command" is missing']) assert.ok(errors.includes(want), want);
});

test('htu init prints a function for each supported shell', () => {
  const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url)), ...a], { encoding: 'utf8' });
  for (const shell of ['bash', 'zsh', 'fish', 'nu', 'powershell']) {
    const result = run('--init', shell);
    assert.equal(result.status, 0, shell);
    assert.match(result.stdout, /htu/);
  }
  const bash = spawnSync('bash', ['--norc', '-ec', `
    howtoundo() { node bin/howtoundo.js "$@"; }
    ${run('--init', 'bash').stdout}
    complete -p howtoundo
    COMP_WORDS=(howtoundo --list doc)
    COMP_CWORD=2
    _howtoundo
    echo "\${COMPREPLY[*]}"
    COMP_WORDS=(howtoundo --j)
    COMP_CWORD=1
    _howtoundo
    echo "\${COMPREPLY[*]}"
    htu --version
  `], { encoding: 'utf8' });
  assert.equal(bash.status, 0, bash.stderr);
  assert.match(bash.stdout, /-F _howtoundo howtoundo\ndocker\n--json\n\d+\./);
  const nu = run('--init', 'nu');
  assert.match(nu.stdout, /history/);
  assert.match(nu.stdout, /howtoundo \.\.\.\$rest/);
  const ps = run('--init', 'powershell');
  assert.match(ps.stdout, /Get-History -Count 1/);
  assert.match(ps.stdout, /howtoundo --powershell @args/);
  const usage = run('--init', 'nosuchshell');
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /bash\|zsh\|fish\|nu\|powershell/);
  assert.match(run('--help').stdout, /bash\|zsh\|fish\|nu\|powershell/);
});

test('htu init works in PowerShell', () => {
  for (const shell of ['powershell', 'pwsh']) {
    const check = spawnSync(shell, ['-NoProfile', '-Command', `
      $ErrorActionPreference = 'Stop'
      function howtoundo { & ${JSON.stringify(process.execPath)} bin/howtoundo.js @args }
      howtoundo --init powershell | Out-String | Invoke-Expression
      htu --json git reset --hard
      htu --json git commit -m "a b"
      function Get-History { param([int]$Count) [pscustomobject]@{ CommandLine = 'git commit -m "a b"' } }
      htu
      function Get-History { param([int]$Count) [pscustomobject]@{ CommandLine = 'git add "C:\\my work\\a.txt"' } }
      htu
      htu git add C:\\work\\b.txt
    `], { encoding: 'utf8' });
    if (check.error?.code === 'ENOENT') continue;
    assert.equal(check.status, 0, `${shell}: ${check.stderr}`);
    const [jsonPart, textPart, lastPath, typedPath] = check.stdout.split(/\r?\n(?=\$ )/);
    const parsed = jsonPart.trim().split(/(?<=\])\s*(?=\[)/).map((chunk) => JSON.parse(chunk));
    assert.deepEqual(parsed[0][0].argv, ['git', 'reset', '--hard']);
    assert.deepEqual(parsed[1][0].argv, ['git', 'commit', '-m', 'a b']);
    assert.equal(parsed[0][0].recipe.id, 'git/reset-hard');
    assert.equal(parsed[1][0].recipe.id, 'git/commit');
    assert.match(textPart, /git commit -m 'a b'/);
    assert.match(textPart, /git reset --soft HEAD~1/);
    assert.match(lastPath, /git restore --staged -- 'C:\\my work\\a\.txt'/);
    assert.match(typedPath, /git restore --staged -- 'C:\\work\\b\.txt'/);
  }
});

test('PowerShell lines keep their paths and quotes', () => {
  const argv = (line) => parse(fromPowerShell(line));
  assert.deepEqual(argv(String.raw`git -C C:\work\repo add "a b\c.txt"`), [['git', '-C', String.raw`C:\work\repo`, 'add', String.raw`a b\c.txt`]]);
  assert.deepEqual(argv("git commit -m 'it''s' # done"), [['git', 'commit', '-m', "it's"]]);
  assert.deepEqual(argv('git commit -m "say ""hi"" `"now`""; git push'), [['git', 'commit', '-m', 'say "hi" "now"'], ['git', 'push']]);
  assert.deepEqual(argv('git add a` b `\n  c'), [['git', 'add', 'a b', 'c']]);
  assert.equal(toPowerShell("git reset --keep HEAD@{1} 'it'\\''s'"), "git reset --keep 'HEAD@{1}' 'it''s'");
  const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url)), '--powershell', ...a], { encoding: 'utf8' }).stdout;
  assert.match(run(String.raw`git add C:\work\a.txt`), /git restore --staged -- 'C:\\work\\a\.txt'/);
  assert.match(run('git', 'add', String.raw`C:\work\a.txt`), /git restore --staged -- 'C:\\work\\a\.txt'/);
});

test('a value nobody can know stays a placeholder', () => {
  const steps = (line) => lookup(line, data).flatMap((r) => r.recipe.steps.map((s) => s.run));
  assert.deepEqual(steps('git -C "$repo" add a.txt'), ['git -C <same-as-before> restore --staged -- a.txt']);
  assert.match(steps('kubectl --context=$c scale deploy/web --replicas=0')[0], /^kubectl --context=<same-as-before> /);
  assert.deepEqual(steps("git add 'a\tb'"), ['git restore --staged -- <files>']);
  const ps = (line, windows) => adapt(lookup(fromPowerShell(line), data), windows);
  assert.equal(ps('git -C "$repo" add a.txt')[0].recipe.steps[0].run, 'git -C <same-as-before> restore --staged -- a.txt');
  for (const files of ['"a`tb"', '(Get-Item a)', '@files', '"$env:USERPROFILE\\a"']) {
    assert.equal(ps(`git add ${files}`)[0].recipe.steps[0].run, 'git restore --staged -- <files>', files);
  }
});

test('steps for PowerShell use its own commands and quotes', () => {
  const ps = (line, windows) => adapt(lookup(fromPowerShell(line), data), windows)[0];
  assert.equal(toPowerShell("npm uninstall @vue/cli 'a @b'"), "npm uninstall '@vue/cli' 'a @b'");
  assert.equal(ps(String.raw`git worktree add C:\x\y`).recipe.steps[1].run, String.raw`git branch -d -- "$(Split-Path -Leaf 'C:\x\y')"`);
  assert.equal(toPowerShell('test -s a || git rm -- a'), 'if (-not (Get-Item -Force a).Length) { git rm -- a }');
  assert.equal(ps('rm a.txt').recipe.id, 'files/rm');
  assert.equal(ps('rm a.txt', true).recipe, null);
  assert.match(render([ps('rm a.txt', true)]), /rm runs Remove-Item/);
  assert.equal(ps('git add a.txt', true).recipe.id, 'git/add');
});

test('CLI exit codes and JSON', () => {
  const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url)), ...a], { encoding: 'utf8' });
  assert.equal(run('git', 'add', 'my file').status, 0);
  assert.match(run('git', 'add', 'my file').stdout, /restore --staged -- 'my file'/);
  assert.equal(run('nosuchtool').status, 1);
  assert.equal(run().status, 2);
  assert.equal(JSON.parse(run('--json', 'git push').stdout)[0].recipe.id, 'git/push');
});

test('--search finds commands by name or description, and says so when nothing matches', () => {
  const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url)), ...a], { encoding: 'utf8' });
  const found = run('--search', 'VOLUME');
  assert.equal(found.status, 0);
  assert.match(found.stdout, /docker compose down --volumes/);
  const rows = JSON.parse(run('--json', '--search', 'volume').stdout);
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => `${r.command} ${r.what}`.toLowerCase().includes('volume')));
  for (const args of [['--search', 'nosuchword'], ['--list', 'nosuchtool']]) {
    const miss = run(...args);
    assert.equal(miss.status, 1, args.join(' '));
    assert.equal(miss.stdout, '');
    assert.match(miss.stderr, /docker/);
    assert.match(miss.stderr, /git/);
    assert.match(miss.stderr, /rsync/); // a tool without a _tool.yaml
  }
  const jsonMiss = run('--json', '--search', 'nosuchword');
  assert.equal(jsonMiss.status, 1);
  assert.deepEqual(JSON.parse(jsonMiss.stdout), []);
  assert.match(jsonMiss.stderr, /No command matches/);
  assert.equal(run('--search').status, 2);
});

test('a long JSON list survives a slow pipe', () => {
  const cli = fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url));
  const out = spawnSync('bash', ['-c', `"$0" "$1" --json --list | (sleep 0.5; cat)`, process.execPath, cli], { encoding: 'utf8', maxBuffer: 1e8 });
  assert.equal(JSON.parse(out.stdout).length, data.recipes.length);
});

test('an unknown command of a known tool points to related ones', () => {
  const [res] = lookup('docker frobnicate', data);
  assert.equal(res.recipe, null);
  assert.ok(res.related.includes('docker/stop'));
});

test('forced and squashed variants do not get the plain answer', () => {
  assert.deepEqual(ids('git checkout -f topic'), ['git/checkout-force']);
  assert.deepEqual(ids('git merge --squash topic'), ['git/merge-squash']);
});

test('every recipe has its own page, and the home page links to it', () => {
  const site = new URL('../dist/site/', import.meta.url);
  const home = readFileSync(new URL('index.html', site), 'utf8');
  for (const r of data.recipes) {
    assert.ok(home.includes(`href="${r.id}/"`), r.id);
    assert.match(readFileSync(new URL(`${r.id}/index.html`, site), 'utf8'), /<h1>How to undo/);
  }
});

test('a typo suggests a command without giving its undo steps', () => {
  for (const line of ['git rebsae main', 'git -C dir rebse', 'git rebaase', 'git rebaze']) {
    const [result] = lookup(line, data);
    assert.equal(result.recipe, null, line);
    assert.match(render([result], false), /Did you mean git rebase\?\n  No recipe/, line);
  }
  // The website replaces only this word, so that the folder and the branch stay
  assert.equal(lookup('git -C dir rebsae main', data)[0].typo, 'rebsae');
});

test('unrelated, harmless and known subcommands get no suggestion', () => {
  for (const line of ['git blame-me', 'git rebsae --help', 'git rebase --abort', 'git', 'other rebsae']) {
    assert.doesNotMatch(render(lookup(line, data), false), /Did you mean/, line);
  }
});
