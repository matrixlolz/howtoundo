import { quote } from './engine.js';
import { REPO, newRecipeUrl } from './links.js';

const VERDICT = {
  full: ['32', 'Yes, you can undo this.'],
  partial: ['33', 'You can undo part of this. Read the caveat first.'],
  none: ['31', 'No real undo. Here is what can still help.'],
};

export function render(results, color) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const out = [];
  for (const { argv, tool, recipe, harmless, related, suggestion, alias, blockedReason } of results) {
    if (blockedReason) {
      out.push('', paint('33', blockedReason));
      continue;
    }
    out.push('', paint('1', `$ ${argv[0] === '>' ? `> ${quote(argv[1])}` : argv.map(quote).join(' ')}`));
    if (!recipe) {
      if (harmless) out.push('  That only prints information, so there is nothing to undo.');
      else if (alias) out.push(`  In PowerShell on Windows, ${tool} runs ${alias}. There is no recipe for that yet.`);
      else {
        if (related.length) out.push(`  It knows ${related.length} other ${tool} command${related.length === 1 ? '' : 's'}. To see them: howtoundo --list ${tool}`);
        if (suggestion) out.push(`  Did you mean ${suggestion}?`);
        out.push('  No recipe for this yet. Know the answer? It is one small file:', `  ${newRecipeUrl(tool)}`, `  Format: ${REPO}/blob/main/CONTRIBUTING.md`);
      }
      continue;
    }
    const [code, verdict] = VERDICT[recipe.undo];
    out.push(`  ${paint(code, verdict)}`, `  ${recipe.what}`, '');
    for (const s of recipe.steps) out.push(`  ${paint('2', `# ${s.why}`)}`, `  ${paint('36', s.run)}`, '');
    if (recipe.caveat) out.push(`  ${paint('33', 'Caveat:')} ${recipe.caveat}`);
    if (recipe.next_time) out.push(`  ${paint('2', 'Next time:')} ${recipe.next_time}`);
    out.push(`  ${paint('2', `Source: ${recipe.source}`)}`);
  }
  if (!results.length) out.push('Nothing to look up.');
  return `${out.join('\n')}\n`;
}

/**
 * One line per recipe for --list. Same palette as render(): the undo
 * verdict in its green/yellow/red, the title bold. With color off (piped
 * output or NO_COLOR) this is exactly the plain line --list printed before.
 */
export function renderList(rows, title, color) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  return rows
    .map((r) => `${paint(VERDICT[r.undo][0], r.undo.padEnd(8))} ${paint('1', title(r))}`)
    .join('\n');
}
