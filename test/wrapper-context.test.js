import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from '../scripts/load.js';
import { check } from '../scripts/check.js';
import { joinArgv, lookup, lookupArgv, parse } from '../src/engine.js';

const data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
const cli = fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url));
const inputs = [
  'GIT_DIR=/synthetic/other/.git GIT_WORK_TREE=/synthetic/other git reset --hard HEAD~1',
  'env GIT_DIR=/synthetic/other/.git git remote rename origin upstream',
  'env --chdir=/synthetic/other git remote rename origin upstream',
  'env --chdir /synthetic/other git remote rename origin upstream',
  'sudo -u other git remote rename origin upstream',
  'sudo --user=other git remote rename origin upstream',
  'doas git remote rename origin upstream',
  'DOCKER_CONTEXT=staging docker pause web',
  'env DOCKER_HOST=unix:///synthetic/docker.sock docker pause web',
  'env -u GIT_DIR git remote rename origin upstream',
  'env --unknown secret-fixture git reset --hard HEAD~1',
];

test('unpreserved execution contexts never produce runnable recovery steps', () => {
  for (const line of inputs) {
    const result = lookup(line, data)[0];
    assert.ok(result.blockedReason, line);
    assert.equal(result.recipe, null, line);
    assert.equal(result.harmless, false, line);
    assert.deepEqual(result.argv, [], line);
    assert.deepEqual(result.related, [], line);
    assert.doesNotMatch(JSON.stringify(result), /secret-fixture/);
  }
  assert.deepEqual(parse('FOO=1 sudo -u me /usr/bin/git add .'), [['git', 'add', '.']]);
});

test('ordinary commands and explicit supported target flags still work', () => {
  const infer = line => lookup(line, data)[0].recipe.steps[0].run;
  assert.equal(infer('git -C /synthetic/other remote rename origin upstream'), 'git -C /synthetic/other remote rename upstream origin');
  assert.equal(infer('docker --context staging pause web'), 'docker --context staging unpause web');
  assert.equal(infer('sudo docker pause web'), 'sudo docker unpause web');
  assert.equal(infer('git reset --hard HEAD~1'), 'git reset --keep ORIG_HEAD');
  assert.equal(infer('env docker pause web'), 'docker unpause web');
  const mixed = lookup('git remote rename origin upstream; DOCKER_CONTEXT=staging docker pause web', data);
  assert.ok(mixed[0].blockedReason);
  assert.equal(mixed[1].recipe.steps[0].run, 'git remote rename upstream origin');
});

test('CLI text and JSON report a blocked context without copying secrets or suggesting recipes', () => {
  for (const opts of [[], ['--json']]) {
    const r = spawnSync(process.execPath, [cli, ...opts, inputs.at(-1)], { encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /Cannot safely suggest recovery/);
    assert.doesNotMatch(r.stdout, /secret-fixture|No recipe for this yet|git reset --keep/);
    if (opts.length) assert.equal(JSON.parse(r.stdout)[0].recipe, null);
  }
});

test('literal control characters cannot change the suggested recovery target', () => {
  const names = [0, 9, 10, 13, 27, 127, 133, 159].map(c => 'arch' + String.fromCharCode(c) + 'ive');
  for (const name of names) {
    for (const result of [lookup(`mv draft '${name}'`, data)[0], lookupArgv(['mv', 'draft', name], data)[0]]) {
      assert.match(result.blockedReason, /control characters/);
      assert.equal(result.recipe, null);
      assert.deepEqual(result.argv, []);
      assert.deepEqual(result.related, []);
      assert.doesNotMatch(JSON.stringify(result), /archive|arch\\tive|arch\\nive/);
    }
    assert.throws(() => joinArgv(['mv', 'draft', name]), /control characters/);
  }
  assert.equal(lookup('mv draft archive', data)[0].recipe.steps[0].run, 'mv -n -- archive draft');
  assert.equal(lookup("mv draft 'arch ive'", data)[0].recipe.steps[0].run, "mv -n -- 'arch ive' draft");
  assert.equal(lookup('mv\tdraft archive', data)[0].recipe.steps[0].run, 'mv -n -- archive draft');
  // Newlines between commands and escaped newlines are not literal filename bytes.
  const chain = lookup('mv draft archive\nmv note copy', data);
  assert.equal(chain[0].recipe.steps[0].run, 'mv -n -- copy note');
  assert.equal(chain[1].recipe.steps[0].run, 'mv -n -- archive draft');
});

test('shell tokenization preserves non-delimiter whitespace bytes', () => {
  for (const code of [11, 12, 13]) {
    const name = 'arch' + String.fromCharCode(code) + 'ive';
    for (const line of [`mv draft ${name}`, `mv draft '${name}'`, `mv draft "${name}"`]) {
      const r = lookup(line, data)[0];
      assert.match(r.blockedReason, /control characters/);
      assert.equal(r.recipe, null);
      const proc = spawnSync(process.execPath, [cli, '--json', line], { encoding: 'utf8' });
      assert.equal(proc.status, 1, proc.stderr);
      assert.match(JSON.parse(proc.stdout)[0].blockedReason, /control characters/);
    }
  }
  for (const code of [0xa0, 0x2003, 0x2028, 0xfeff]) {
    const name = 'arch' + String.fromCharCode(code) + 'ive';
    for (const line of [`mv draft ${name}`, `mv draft '${name}'`, `mv draft "${name}"`]) {
      assert.deepEqual(parse(line), [['mv', 'draft', name]]);
      const proc = spawnSync(process.execPath, [cli, '--json', line], { encoding: 'utf8' });
      assert.equal(proc.status, 0, proc.stderr);
      assert.equal(JSON.parse(proc.stdout)[0].recipe.steps[0].run, `mv -n -- '${name}' draft`);
    }
  }
  assert.deepEqual(parse('mv\tdraft archive'), [['mv', 'draft', 'archive']]);
  assert.deepEqual(parse('mv draft archive\nmv note copy'), [['mv', 'draft', 'archive'], ['mv', 'note', 'copy']]);
});

test('both CLI input forms block control characters before rendering or joining argv', () => {
  for (const char of [String.fromCharCode(9), String.fromCharCode(10), String.fromCharCode(27)]) {
    const name = 'arch' + char + 'ive';
    for (const args of [[`mv draft '${name}'`], ['mv', 'draft', name]]) {
      for (const opts of [[], ['--json']]) {
        const r = spawnSync(process.execPath, [cli, ...opts, ...args], { encoding: 'utf8' });
        assert.equal(r.status, 1, r.stderr);
        assert.match(r.stdout, /control characters/);
        assert.doesNotMatch(r.stdout, /mv -n -- archive draft|No recipe for this yet|arch\\tive|arch\\nive/);
        if (opts.length) {
          const [result] = JSON.parse(r.stdout);
          assert.equal(result.recipe, null);
          assert.deepEqual(result.argv, []);
        }
      }
    }
  }
});

test('built site renders the blocked message without a copy button or contribution link', async () => {
  // Run the actual built browser module against a small DOM fixture. No shell
  // operations or network calls are performed; recipe data comes from the build.
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(type, callback) { this['on' + type] = callback; }
    focus() {}
  }
  const input = new Element('input');
  input.value = inputs.at(-1);
  const out = new Element('div');
  const form = new Element('form');
  const oldDocument = globalThis.document;
  const oldFetch = globalThis.fetch;
  globalThis.document = {
    createElement: tag => new Element(tag),
    querySelector: selector => ({'#q': input, '#out': out, form})[selector],
  };
  globalThis.fetch = async () => ({ json: async () => data });
  try {
    await import('../dist/site/app.js');
    const visible = JSON.stringify(out);
    assert.match(visible, /Cannot safely suggest recovery/);
    assert.doesNotMatch(visible, /secret-fixture|"tag":"button"|"tag":"a"|No recipe for this yet/);
    input.value = "mv draft 'arch" + String.fromCharCode(9) + "ive'";
    input.oninput();
    const blocked = JSON.stringify(out);
    assert.match(blocked, /control characters/);
    assert.doesNotMatch(blocked, /archive draft|"tag":"button"|"tag":"a"|No recipe for this yet/);
    input.value = 'mv draft archive';
    input.oninput();
    assert.match(JSON.stringify(out), /mv -n -- archive draft/);
  } finally {
    globalThis.document = oldDocument;
    globalThis.fetch = oldFetch;
  }
});


test('kubectl edit proof fixture does not relax public recovery context checks', () => {
  const command = 'kubectl edit deployment/htu-edit';
  const run = line => spawnSync(process.execPath, [cli, '--json', line], { encoding: 'utf8' });
  const plain = run(command);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(JSON.parse(plain.stdout)[0].recipe.steps[0].run, 'kubectl rollout undo deployment/htu-edit');
  for (const line of [
    `KUBE_EDITOR=editor-secret ${command}`,
    `KUBECONFIG=/fixture/other ${command}`,
    `KUBE_EDITOR=editor-secret KUBECONFIG=/fixture/other ${command}`,
    `KUBECONFIG=/fixture/other KUBE_EDITOR=editor-secret ${command}`,
    `KUBE_EDITOR="$(kubectl config use-context fixture)" ${command}`,
    `env KUBE_EDITOR=editor-secret ${command}`,
    `KUBE_EDITOR="sed -i s/busybox:1.36/busybox:1.37/" ${command}`,
  ]) {
    const r = run(line);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(JSON.parse(r.stdout)[0].recipe, null);
    assert.match(r.stdout, /Cannot safely suggest recovery/);
    assert.doesNotMatch(r.stdout, /editor-secret|\/fixture\/other|sed -i|use-context fixture/);
  }
});

test('proof-only kube_editor is nonempty text and limited to kubectl edit', () => {
  const all = load();
  assert.deepEqual(check(all), []);
  const edit = all.recipes.find(r => r.id === 'kubectl/edit');
  assert.ok(edit.proof.kube_editor);
  for (const invalid of [null, 0, {}, [], '', '  ']) {
    const r = { ...edit, proof: { ...edit.proof, kube_editor: invalid } };
    assert.match(check({ ...all, recipes: [r] }).join('\n'), /proof\.kube_editor/);
  }
  assert.match(check({ ...all, recipes: [{ ...edit, proof: { ...edit.proof, needs: 'network' } }] }).join('\n'), /proof\.kube_editor/);
  assert.match(check({ ...all, recipes: [{ ...edit, id: 'kubectl/other' }] }).join('\n'), /proof\.kube_editor/);
});
