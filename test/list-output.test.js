import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { title } from '../src/engine.js';

const { recipes } = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
const cli = fileURLToPath(new URL('../bin/howtoundo.js', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
});

test('a piped JSON list contains every recipe before the CLI exits', () => {
  const proc = run('--json', '--list');
  assert.equal(proc.status, 0, proc.stderr);
  assert.equal(proc.stdout, JSON.stringify(recipes, null, 2) + '\n');
  assert.deepEqual(JSON.parse(proc.stdout), recipes);
});

test('plain lists, filters, empty results and ordinary lookup keep their exit behavior', () => {
  for (const filter of [undefined, 'git']) {
    const rows = recipes.filter(r => !filter || r.id.startsWith(filter + '/') || r.command.split(' ')[0] === filter);
    const proc = run('--list', ...(filter ? [filter] : []));
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stdout, rows.map(r => `${r.undo.padEnd(8)} ${title(r)}\n`).join(''));
  }
  const empty = run('--list', 'nonexistent-review-fixture');
  assert.equal(empty.status, 1);
  assert.equal(empty.stdout, '');
  const emptyJson = run('--json', '--list', 'nonexistent-review-fixture');
  assert.equal(emptyJson.status, 1);
  assert.equal(emptyJson.stdout, '[]\n');
  const lookup = run('git', 'remote', 'rename', 'origin', 'upstream');
  assert.equal(lookup.status, 0, lookup.stderr);
  assert.match(lookup.stdout, /git remote rename upstream origin/);
});
