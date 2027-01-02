// The engine reads and writes commands the way bash does. PowerShell differs in a few places:
// a backslash is an ordinary character, a backtick escapes, and '' is a quote inside quotes.

const ESCAPES = { 0: '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
// On Windows these names belong to PowerShell's own commands, which take other options.
const WINDOWS = { cp: 'Copy-Item', mount: 'New-PSDrive', mv: 'Move-Item', rm: 'Remove-Item', tee: 'Tee-Object' };

const literal = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/** Rewrites a PowerShell line as the bash line that means the same. */
export function fromPowerShell(line) {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const atStart = /^$|\s$/.test(out);
    if (c === "'" || c === '"') {
      let text = '';
      for (i++; i < line.length; i++) {
        if (line[i] === c && line[i + 1] === c) i++;
        else if (line[i] === c) break;
        else if (c === '"' && line[i] === '`') {
          i++;
          text += ESCAPES[line[i]] ?? line[i] ?? '';
          continue;
        }
        text += line[i] ?? '';
      }
      out += literal(text);
    } else if (c === '`') {
      i++;
      if (line[i] === '\r') i++;
      if (i < line.length && line[i] !== '\n') out += literal(ESCAPES[line[i]] ?? line[i]);
    } else if (c === '#' && atStart) {
      while (i + 1 < line.length && line[i + 1] !== '\n') i++;
    } else if (c === '(' && atStart) out += '$('; // (Get-Item a) and @files stand for values, like $files
    else if (c === '@' && atStart) out += '$';
    else out += c === '\\' ? '\\\\' : c;
  }
  return out;
}

/** Rewrites a step so that it can be pasted into PowerShell. */
export const toPowerShell = (step) => step
  .replaceAll("'\\''", "''")
  .replace('basename -- ', 'Split-Path -Leaf ')
  .replace(/^test -s (\S+) \|\| (.+)$/, 'if (-not (Get-Item -Force $1).Length) { $2 }')
  // HEAD@{1} and @vue/cli are syntax errors there without quotes
  .replace(/'[^']*'|"[^"]*"|[^\s'"]+/g, (part, at, all) => (/^[^'"]*@\{/.test(part) || (part[0] === '@' && /^$|\s/.test(all[at - 1] ?? '')) ? `'${part}'` : part));

/** Makes the results of a lookup fit PowerShell. */
export function adapt(results, windows) {
  return results.map((r) => {
    if (!r.recipe) return r;
    if (windows && WINDOWS[r.tool]) return { ...r, recipe: null, related: [], alias: WINDOWS[r.tool] };
    return { ...r, recipe: { ...r.recipe, steps: r.recipe.steps.map((s) => ({ ...s, run: toPowerShell(s.run) })) } };
  });
}
