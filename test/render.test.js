import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderList } from '../src/render.js';

const rows = [
  { undo: 'full', command: 'git stash' },
  { undo: 'none', command: 'rm -rf x' },
];
const title = (r) => r.command;

test('--list stays plain with color off', () => {
  assert.equal(renderList(rows, title, false), 'full     git stash\nnone     rm -rf x');
});

test('--list colors the verdict and bolds the title with color on', () => {
  const out = renderList(rows, title, true);
  assert.ok(out.includes('\x1b[32mfull    \x1b[0m \x1b[1mgit stash\x1b[0m'));
  assert.ok(out.includes('\x1b[31mnone    \x1b[0m'));
});
