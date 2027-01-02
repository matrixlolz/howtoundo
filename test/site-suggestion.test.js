import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lookup, quote } from '../src/engine.js';
import { newRecipeUrl } from '../src/links.js';

const data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace("const data = await (await fetch('recipes.json')).json();", 'const data = fixture;');

function element(tag) {
  return {
    tag, children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener() {},
    focus() {},
  };
}

function nodes(e) {
  return [e, ...e.children.flatMap((c) => typeof c === 'object' ? nodes(c) : [])];
}

function page(value) {
  const input = Object.assign(element('input'), { value });
  const output = element('output');
  const form = element('form');
  const document = {
    createElement: element,
    querySelector: (selector) => ({ '#q': input, '#out': output, form })[selector],
  };
  // Run the actual site script against the pure engine and a stub DOM.
  // No network, clipboard or recovery commands are executed.
  new Function('lookup', 'quote', 'newRecipeUrl', 'document', 'fixture', app)(
    lookup, quote, newRecipeUrl, document, data);
  return { input, output };
}

const suggestionButton = (output) => nodes(output).find((n) =>
  n.tag === 'button' && n.textContent !== 'Copy');

test('a suggestion never drops command context or changes other commands', () => {
  for (const line of [
    'sudo git rebsae main',
    'git rebsae main && git status',
    'git rebsae main > fixture-output',
    'git rebsae rebsae',
    'git -C rebsae "rebsae" main',
    'git -C "fixture dir" "rebsae" main',
    'git -C fixture-dir "rebsae" main',
    'git -C fixture-dir rebsae  main',
  ]) {
    assert.ok(lookup(line, data).some((r) => r.suggestion), line);
    const { input, output } = page(line);
    assert.equal(suggestionButton(output), undefined, line);
    assert.equal(input.value, line);
    assert.ok(nodes(output).some((n) => n.children?.some((c) =>
      typeof c === 'string' && c.includes('Correct the original command manually'))), line);
  }
});

test('a suggestion preserves ordinary command arguments', () => {
  for (const [line, want] of [
    ['git rebsae main', 'git rebase main'],
    ['git -C fixture-dir rebsae main', 'git -C fixture-dir rebase main'],
    ['kubectl --context fixture-prod delte pod thing', 'kubectl --context fixture-prod delete pod thing'],
    ["git -C 'fixture rebsae' rebsae main", "git -C 'fixture rebsae' rebase main"],
    ['git rebsae -i main', 'git rebase -i main'],
    ["git rebsae 'fixture topic'", "git rebase 'fixture topic'"],
  ]) {
    const { input, output } = page(line);
    assert.ok(suggestionButton(output), line);
    assert.equal(suggestionButton(output).textContent, want, line);
    suggestionButton(output).onclick();
    assert.equal(input.value, want);
  }
  const { input, output } = page('git rebsae main');
  const old = suggestionButton(output);
  input.value = 'git status';
  old.onclick();
  assert.equal(input.value, 'git status');
});
