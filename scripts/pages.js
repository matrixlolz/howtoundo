// Builds one static page per recipe, so that a search for "how to undo git merge" can land on the answer.
import { lookup, title } from '../src/engine.js';
import { REPO } from '../src/links.js';

export const SITE = 'https://matrixlolz.github.io/howtoundo/';
const VERDICT = { full: 'Yes, you can undo this', partial: 'You can undo part of this', none: 'No real undo' };

const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Text between backticks becomes <code>
const rich = (s) => s.split('`').map((part, i) => (i % 2 ? `<code>${esc(part)}</code>` : esc(part))).join('');

const head = (heading, description, path, up) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(heading)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M5 2 2 5l3 3M2 5h7a4 4 0 0 1 0 8H5' fill='none' stroke='%231c6b3c' stroke-width='2'/%3E%3C/svg%3E">
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
<header>
  <a class="name" href="${up}">howtoundo</a>
  <nav><a href="${REPO}/labels/good%20first%20issue">Help out</a> <a href="${REPO}">GitHub</a></nav>
</header>`;

function page(r, data) {
  const example = r.examples[0];
  const { recipe } = lookup(example, data)[0];
  const heading = `How to undo ${title(r)}`;
  const siblings = data.recipes.filter((o) => o !== r && o.command.split(' ')[0] === r.command.split(' ')[0]);
  return `${head(heading, `${VERDICT[r.undo]}. ${r.what}`.replaceAll('`', ''), `${r.id}/`, '../../')}
<main>
  <h1>How to undo <span class="cmd">${esc(title(r))}</span></h1>
  <p class="verdict ${r.undo}">${VERDICT[r.undo]}</p>
  <p>${rich(r.what)}</p>
  <p class="hint">Example: you ran <code>${esc(example)}</code></p>
${recipe.steps.map((s) => `  <p class="why">${rich(s.why)}</p>
  <div class="step"><code>${esc(s.run)}</code></div>`).join('\n')}
${r.caveat ? `  <p><strong>Caveat:</strong> ${rich(r.caveat)}</p>\n` : ''}${r.next_time ? `  <p><strong>Next time:</strong> ${rich(r.next_time)}</p>\n` : ''}  <p class="source"><a href="${esc(r.source)}">Official documentation</a> · <a href="${REPO}/edit/main/recipes/${r.id}.yaml">Improve this answer</a></p>
  <p><a href="../../">Look up another command</a></p>
${siblings.length ? `  <h2>Related commands</h2>\n  <ul class="links">${siblings.map((o) => link(o, '../../')).join('')}</ul>\n` : ''}</main>
</body>
</html>
`;
}

const link = (r, up) => `<li><a class="${r.undo}" href="${up}${r.id}/">${esc(title(r))}</a></li>`;

/** Returns [path, contents] for every generated file. `index` is site/index.html. */
export function pages(data, index) {
  const groups = new Map(); // Map.groupBy needs Node 21
  for (const r of data.recipes) {
    const name = r.id.split('/')[0];
    groups.set(name, [...(groups.get(name) ?? []), r]);
  }
  const list = [...groups].map(([name, rs]) => `<h3>${esc(name)}</h3>\n<ul class="links">${rs.map((r) => link(r, '')).join('')}</ul>`).join('\n');
  const urls = ['', ...data.recipes.map((r) => `${r.id}/`)];
  return [
    ['index.html', index.replace('<!-- list -->', () => list)],
    ...data.recipes.map((r) => [`${r.id}/index.html`, page(r, data)]),
    ['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE}${u}</loc></url>`).join('\n')}\n</urlset>\n`],
  ];
}
