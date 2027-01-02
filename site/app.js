import { lookup, quote } from './engine.js';
import { newRecipeUrl } from './links.js';

const VERDICT = { full: 'Yes, you can undo this', partial: 'You can undo part of this', none: 'No real undo' };
const input = document.querySelector('#q');
const out = document.querySelector('#out');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

// Text between backticks becomes <code>
const rich = (text) => text.split('`').map((part, i) => (i % 2 ? el('code', { textContent: part }) : part));

function step({ run, why }) {
  const button = el('button', { type: 'button', textContent: 'Copy' });
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(run);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Failed';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 1500);
  };
  return [el('p', { className: 'why' }, ...rich(why)), el('div', { className: 'step' }, el('code', { textContent: run }), button)];
}

function tested({ proven, steps }) {
  if (!proven.length) return '';
  return proven.length === steps.length ? '. Our tests run this undo for real.' : `. Our tests run step ${proven.join(' and ')} for real.`;
}

// Only offer an automatic edit when the parsed arguments preserve the entire
// original command. A bare suggestion must never discard its context.
function correctedInput(argv, typo, suggestion, original) {
  const [tool, subcommand, ...rest] = suggestion.split(' ');
  const simple = /^[A-Za-z0-9][A-Za-z0-9_.+-]*$/;
  const index = argv.indexOf(typo);
  if (rest.length || !simple.test(subcommand ?? '') || !simple.test(typo ?? '') ||
      argv[0] !== tool || index <= 0 || index !== argv.lastIndexOf(typo) ||
      original !== argv.map(quote).join(' ')) return null;
  return argv.map((word, i) => quote(i === index ? subcommand : word)).join(' ');
}

function result({ argv, tool, recipe, harmless, related, suggestion, typo }) {
  const shown = argv[0] === '>' ? `> ${quote(argv[1])}` : argv.map(quote).join(' ');
  const cmd = el('p', { className: 'cmd', textContent: `$ ${shown}` });
  if (harmless) return el('article', {}, cmd, el('p', { textContent: 'That only prints information, so there is nothing to undo.' }));
  if (!recipe) {
    const original = input.value;
    const corrected = suggestion && correctedInput(argv, typo, suggestion, original);
    const use = suggestion && el('p', {}, 'Did you mean ', corrected ? el('button', {
      type: 'button',
      textContent: corrected,
      onclick: () => {
        if (input.value !== original) return;
        input.value = corrected;
        show();
      },
    }) : el('code', { textContent: suggestion }), '?',
    !corrected && ' Correct the original command manually, keeping its arguments and context.');
    return el('article', {}, cmd, use, el('p', {}, 'No recipe for this yet. If you know the answer, ',
      el('a', { href: newRecipeUrl(tool, true), textContent: `add one for ${tool}` }), '. It is one small file.'),
      related.length > 0 && el('p', { textContent: `Other ${tool} commands it knows:` }),
      related.length > 0 && el('ul', { className: 'links' }, ...related.map((id) => {
        const r = data.recipes.find((o) => o.id === id);
        return el('li', {}, el('a', { className: r.undo, href: `${id}/`, textContent: r.example }));
      })));
  }
  return el('article', {}, cmd,
    el('p', { className: `verdict ${recipe.undo}`, textContent: VERDICT[recipe.undo] }),
    el('p', {}, ...rich(recipe.what)),
    ...recipe.steps.flatMap(step),
    recipe.caveat && el('p', {}, el('strong', { textContent: 'Caveat: ' }), ...rich(recipe.caveat)),
    recipe.next_time && el('p', {}, el('strong', { textContent: 'Next time: ' }), ...rich(recipe.next_time)),
    el('p', { className: 'source' }, el('a', { href: recipe.source, textContent: 'Official documentation' }),
      tested(recipe)));
}

const data = await (await fetch('recipes.json')).json();

function show() {
  out.replaceChildren(...lookup(input.value, data).map(result));
}

input.addEventListener('input', show);
document.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); show(); });
if (input.value) show();
input.focus({ preventScroll: true });
