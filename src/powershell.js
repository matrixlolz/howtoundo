// The engine reads and writes commands the way bash does. PowerShell differs in a few places:
// a backslash is an ordinary character, a backtick escapes, and '' is a quote inside quotes.

const literal = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/** Rewrites a PowerShell line as the bash line that means the same. */
export function fromPowerShell(line) {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" || c === '"') {
      let text = '';
      for (i++; i < line.length; i++) {
        if (line[i] === c && line[i + 1] === c) i++;
        else if (line[i] === c) break;
        else if (c === '"' && line[i] === '`') i++;
        text += line[i] ?? '';
      }
      out += literal(text);
    } else if (c === '`') {
      i++;
      if (line[i] === '\r') i++;
      if (i < line.length && line[i] !== '\n') out += literal(line[i]);
    } else if (c === '#' && /^$|\s$/.test(out)) {
      while (i + 1 < line.length && line[i + 1] !== '\n') i++;
    } else out += c === '\\' ? '\\\\' : c;
  }
  return out;
}

/** Rewrites a step so that it can be pasted into PowerShell. */
export const toPowerShell = (step) => step
  .replaceAll("'\\''", "''")
  .replace(/(?<=^|\s)(?=[^\s'"]*@\{)[^\s'"]+/g, "'$&'"); // HEAD@{1} without quotes is a syntax error there
