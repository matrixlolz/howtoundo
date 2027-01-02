// Matching engine. No Node APIs here: the website runs this same file.

const WRAPPERS = { sudo: ['-u', '-g', '-h', '-p'], doas: ['-u'], command: [], time: [], nohup: [], env: ['-u'] };
// Tools that only print. "cat a > b" is still looked up, as a redirect.
const PRINTS = ['cat', 'date', 'df', 'diff', 'du', 'echo', 'file', 'grep', 'head', 'history', 'id', 'less', 'ls', 'man', 'printf', 'ps', 'pwd', 'stat', 'tail', 'wc', 'which', 'whoami'];
const NO_CHANGE_FLAGS = ['--help', '--dry-run', '-dry-run', '--dryrun']; // terraform uses a single dash, aws no second one
// A control character within a token can be part of a real filename. It cannot
// safely be removed from the token and then used as a recovery target.
const hasControl = (s) => /[\x00-\x1f\x7f-\x9f]/.test(s);
const CONTROL_REASON = 'Cannot safely suggest recovery: an argument contains control characters. Removing them could refer to a different file or resource.';

/** Split a shell line into simple commands, each an argv array. `> file` becomes its own [">", file]. */
export const parse = (line) => split(line).map((c) => c.argv);

function split(line) {
  const commands = [];
  let argv = [];
  let redirects = [];
  let word = null;
  let redirect = null;
  const push = (s) => { word = (word ?? '') + s; };
  // A quoted "~" is a file name, not the home directory. "./~" says the same without needing quotes.
  const pushLiteral = (s) => push(word === null && s.startsWith('~') ? `./${s}` : s);
  const endWord = () => {
    if (word === null) return;
    if (redirect === null) argv.push(word);
    else {
      if (redirect === '>' && !word.startsWith('/dev/')) redirects.push(['>', word]);
      redirect = null;
    }
    word = null;
  };
  const endCommand = () => {
    endWord();
    redirect = null;
    if (argv.length) commands.push(argv);
    commands.push(...redirects);
    argv = [];
    redirects = [];
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      const stop = end === -1 ? line.length : end;
      pushLiteral(line.slice(i + 1, stop));
      i = stop;
    } else if (c === '"') {
      let text = '';
      for (i++; i < line.length && line[i] !== '"'; i++) {
        if (line[i] === '\\' && '"\\$`'.includes(line[i + 1])) i++;
        text += line[i] ?? '';
      }
      pushLiteral(text);
    } else if (c === '\\') {
      i++;
      if (i < line.length && line[i] !== '\n') pushLiteral(line[i]);
    } else if (c === '$' && line[i + 1] === '(') {
      const start = i;
      let depth = 0;
      for (i++; i < line.length; i++) {
        if (line[i] === '(') depth++;
        else if (line[i] === ')' && --depth === 0) break;
      }
      push(line.slice(start, i + 1));
    } else if (c === '&' && line[i + 1] === '>') {
      endWord();
      redirect = line[i + 2] === '>' ? '>>' : '>';
      i += redirect.length;
    } else if (c === '>' || c === '<') {
      if (word !== null && /^\d$/.test(word)) word = null;
      endWord();
      let op = c;
      while (line[i + 1] === c) { op += c; i++; }
      if (line[i + 1] === '|') i++;
      if (line[i + 1] === '&') {
        // 2>&1 duplicates a descriptor and writes no new file
        i++;
        while (/[\d-]/.test(line[i + 1] ?? '')) i++;
      } else redirect = op;
    } else if (c === '&' || c === '|' || c === ';' || c === '\n') {
      endCommand();
    } else if (c === ' ' || c === '\t') {
      endWord();
    } else push(c);
  }
  endCommand();
  return commands.map(unwrap).filter((c) => c.argv.length);
}

/** Drop `FOO=bar`, `sudo -u x` and friends, and reduce /usr/bin/git to git. */
function unwrap(argv) {
  const a = [...argv];
  let sudo = false;
  let unsafeContext = false;
  const unsafeControl = argv.some(hasControl);
  for (;;) {
    while (/^[A-Za-z_]\w*=/.test(a[0] ?? '')) {
      unsafeContext = true;
      a.shift();
    }
    const valueFlags = Object.hasOwn(WRAPPERS, a[0]) ? WRAPPERS[a[0]] : undefined;
    if (!valueFlags || a.length === 1) break;
    // Only plain sudo is preserved in the advice. Never guess wrapper options,
    // alternate users or environment overrides: they can select another target.
    const wrapper = a.shift();
    if (wrapper === 'sudo' && !a[0].startsWith('-')) sudo = true;
    if (wrapper === 'doas') unsafeContext = true;
    while (a[0]?.startsWith('-')) {
      unsafeContext = true;
      if (valueFlags.includes(a.shift())) a.shift();
    }
  }
  if (a.length) a[0] = a[0].split('/').pop() || a[0];
  return { argv: a, sudo, unsafeContext, unsafeControl };
}

const startsWith = (words, start) => start.every((w, i) => words[i] === w);

/** Replace another way to write a command, such as "npm i" or "docker-compose", by the usual one. */
function expand(words, tools) {
  for (const { aliases = {} } of Object.values(tools)) {
    for (const [from, to] of Object.entries(aliases)) {
      // Again, because "apt-get remove --purge" becomes "apt remove --purge" and then "apt purge"
      if (startsWith(words, from.split(' '))) return expand([...to.split(' '), ...words.slice(from.split(' ').length)], tools);
    }
  }
  return words;
}

/**
 * `before` and `anywhere` list the flags that take a value. `where` lists the flags that say where a command runs,
 * by the command they belong to. Those are returned in `places`, so that the undo runs in the same place.
 */
function readArgs(args, { before = [], anywhere = [] }, where) {
  const flags = new Set();
  const words = [];
  const places = {};
  const placeOf = (f) => Object.keys(where).find((command) => {
    const sub = command.split(' ').slice(1);
    return where[command].includes(f) && startsWith(words, sub) && (words.length === sub.length || anywhere.includes(f));
  });
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      flags.add('--');
      words.push(...args.slice(i + 1));
      break;
    }
    if (!a.startsWith('-') || a === '-') {
      if (/^[:+]./.test(a)) flags.add(a[0]); // `git push origin :topic` deletes, `+main` forces
      words.push(a);
      continue;
    }
    const takesValue = (f) => anywhere.includes(f) || (!words.length && before.includes(f)) || Boolean(placeOf(f));
    const name = a.split('=')[0];
    flags.add(name);
    const place = placeOf(name) ?? (a.startsWith('--') ? undefined : placeOf(a.slice(0, 2)));
    if (place) (places[place] ??= []).push(...(takesValue(a) ? args.slice(i, i + 2) : [a]));
    if (takesValue(a)) { i++; continue; }
    if (a.startsWith('--') || takesValue(a.slice(0, 2)) || (name !== a && takesValue(name))) {
      if (!a.startsWith('--')) flags.add(a.slice(0, 2));
      continue;
    }
    for (const [at, ch] of [...name.slice(1)].entries()) { // -rf means -r -f
      flags.add(`-${ch}`);
      if (!takesValue(`-${ch}`)) continue;
      if (at === name.length - 2 && name === a) i++; // in `-am "text"`, the text belongs to -m
      break;
    }
  }
  return { flags, words, places };
}

/** "files..." takes several values, and "folder/" has to be a folder. Both are used without that ending. */
export const argName = (spec) => spec.replace(/\.\.\.$|\/$/, '');

// "docs/", "." and ".." are folders whatever is on the disk. So is the target of more than one file.
const isFolder = (words, specs) => words.length > specs.length || (words.length > 1 && /(^|\/)\.{0,2}$/.test(words.at(-1)));

const hasFlag = (flags, spec) => spec.split('|').some((f) => flags.has(f));

// Nobody can tell what "$(docker ps -q)" or "$DIR" stood for, and a name with a tab in it cannot be shown.
// Both stay a <placeholder>.
// eslint-disable-next-line no-control-regex
const unknown = (word) => /[$`\x00-\x1f\x7f-\x9f]/.test(word);

function bind(specs, words) {
  const values = {};
  const variadic = specs.findIndex((s) => s.endsWith('...'));
  const after = variadic === -1 ? 0 : specs.length - variadic - 1;
  let rest = [...words];
  specs.forEach((spec, i) => {
    const take = i === variadic ? Math.max(0, rest.length - after) : 1;
    const got = rest.splice(0, take);
    if (!got.length || got.some(unknown)) return;
    values[argName(spec)] = spec.endsWith('/') ? got.map((w) => w.replace(/(.)\/+$/, '$1')) : got;
  });
  // One file moved into a folder: say exactly where it is now
  const [source, ...others] = values.files ?? [];
  if (specs.at(-1)?.endsWith('/') && source && !others.length && !/[*?[]/.test(source)) {
    const file = source.replace(/\/+$/, '').split('/').pop();
    if (file && !/^\.{1,2}$/.test(file)) Object.assign(values, { file: [file], old_place: [source] });
  }
  return values;
}

/** Quote for a POSIX shell, and drop control characters so output cannot drive the terminal. */
export function quote(s) {
  // eslint-disable-next-line no-control-regex
  const clean = s.replace(/[\x00-\x1f\x7f-\x9f]/g, '');
  // Globs stay quoted: a file really named "a*" must not turn into `rmdir a*`.
  return /^[\w@%+=:,./~^-]+$/.test(clean) ? clean : `'${clean.replaceAll("'", `'\\''`)}'`;
}

/** Join arguments that the user's shell already expanded, so a leading "~" left in one is literal. */
export const joinArgv = (args) => {
  if (args.some(hasControl)) throw new RangeError(CONTROL_REASON);
  return args.map((a) => (a.startsWith('~') ? `'~'${a.slice(1) && quote(a.slice(1))}` : quote(a))).join(' ');
};

const fill = (text, values) =>
  text.replace(/\{([a-z][a-z_]*)\}/g, (_, name) => values[name]?.map(quote).join(' ') ?? `<${name.replaceAll('_', '-')}>`);

// "-C", "$repo" is shown as -C <same-as-before>, and "--context=$c" as --context=<same-as-before>
const place = (word) => (unknown(word) ? `${/^(--[\w-]+=|-\w)?/.exec(word)[0]}<same-as-before>` : quote(word));

/** Repeat the flags that say where the command ran, so that the undo does not hit another cluster or folder. */
function inPlace(run, places) {
  const commands = Object.keys(places).sort((a, b) => b.length - a.length);
  return commands.reduce((step, c) => (`${step} `.startsWith(`${c} `) ? `${c} ${places[c].map(place).join(' ')}${step.slice(c.length)}` : step), run);
}

// One missing, extra or replaced letter, or an adjacent swap.
function oneTypo(a, b) {
  if (a.length > b.length) return oneTypo(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  if (i === a.length) return false;
  return a.slice(i + 1) === b.slice(i + 1)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function suggest(tool, word, related) {
  if (!word || word.length < 3) return;
  const names = new Set(related.map((r) => r.command.split(' ')[1]));
  if (names.has(word)) return;
  const close = [...names].filter((name) => name && oneTypo(word, name));
  if (close.length === 1) return tool + ' ' + close[0];
}

function blocked(blockedReason) {
  return { argv: [], tool: null, recipe: null, harmless: false, related: [], blockedReason };
}

// The create-archive recipe suggests deletion. Only recognize a narrow tar syntax
// with an explicit ordinary-looking local file and at least one source. Unknown
// options, including GNU abbreviations or attached short option values, are not
// safe to guess about. This cannot test the filesystem or whether a file existed.
function simpleTarCreate(args) {
  let archive, create = false, sources = 0, endOptions = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (endOptions) { sources++; continue; }
    if (a === '--') { endOptions = true; continue; }
    if (!a.startsWith('-')) { sources++; continue; }
    if (sources) return false;
    if (a === '--create') {
      if (create) return false;
      create = true;
    } else if (a === '--file' || a.startsWith('--file=')) {
      if (archive !== undefined) return false;
      archive = a === '--file' ? args[++i] : a.slice('--file='.length);
      if (!archive) return false;
    } else if (['--verbose', '--gzip', '--bzip2', '--xz', '--zstd'].includes(a)) {
      continue;
    } else if (/^-[czjJvf]+$/.test(a)) {
      const flags = a.slice(1);
      if (flags.includes('c')) {
        if (create || flags.indexOf('c') !== flags.lastIndexOf('c')) return false;
        create = true;
      }
      if (flags.includes('f')) {
        if (archive !== undefined || !flags.endsWith('f') || flags.indexOf('f') !== flags.lastIndexOf('f')) return false;
        archive = args[++i];
        if (!archive) return false;
      }
    } else return false;
  }
  return create && sources > 0 && !!archive && !/^[-~]/.test(archive) &&
    !/[:$`*?\[\]\x00-\x1f\x7f-\x9f]/.test(archive) && !archive.endsWith('/') &&
    !archive.split('/').includes('..') && !['.', './'].includes(archive) &&
    !/^\/(dev|proc|sys|run)(\/|$)/.test(archive);
}

function matchOne({ argv, sudo, unsafeContext, unsafeControl }, { recipes, tools }) {
  // Decline before filling templates: quote() strips terminal control bytes.
  if (unsafeControl) return blocked(CONTROL_REASON);
  // A stripped wrapper option may contain credentials or an unparsed value.
  // Do not repeat its arguments or suggest a command in an unknown context.
  if (unsafeContext) return blocked('Cannot safely suggest recovery for this command: its environment or wrapper options may alter the execution context. Verify the original target and identity first.');
  const [tool, ...args] = expand(argv, tools);
  const { value_flags = {}, where = {}, harmless: reads = [] } = tools[tool] ?? {};
  if (tool === 'tar' && /^[a-zA-Z]/.test(args[0] ?? '')) args[0] = `-${args[0]}`; // `tar xzf` means `tar -xzf`
  const read = (more = []) => {
    const got = readArgs(args, { ...value_flags, anywhere: [...(value_flags.anywhere ?? []), ...more] }, where);
    return { ...got, words: expand([tool, ...got.words], tools).slice(1) };
  };
  let best = null;
  let harmless = false;
  for (const r of recipes) {
    const [name, ...sub] = r.command.split(' ');
    if (name !== tool) continue;
    if (r.id === 'files/tar-create' && !simpleTarCreate(args)) continue;
    const { flags, words, places } = read(r.value_flags);
    if (NO_CHANGE_FLAGS.some((f) => flags.has(f))) { harmless = true; continue; }
    if (!startsWith(words, sub)) continue;
    if (!(r.flags ?? []).every((f) => hasFlag(flags, f))) continue;
    if ((r.not_flags ?? []).some((f) => hasFlag(flags, f))) continue;
    if ((r.not_args ?? []).includes(words[sub.length])) continue;
    const specs = r.args ?? [];
    const rest = words.slice(sub.length);
    const needsFolder = specs.at(-1)?.endsWith('/') ?? false;
    if (rest.length < (r.min_args ?? 0) || (needsFolder && !isFolder(rest, specs))) continue;
    const score = sub.length * 10 + (r.flags?.length ?? 0) + (needsFolder ? 0.5 : 0) + (r.min_args ?? 0) / 10;
    if (!best || score > best.score) best = { r, score, places, values: bind(specs, rest) };
  }
  if (!best) {
    harmless ||= PRINTS.includes(tool) || reads.some((c) => startsWith(read().words, c.split(' ')));
    const related = recipes.filter((r) => r.command.split(' ')[0] === tool);
    const word = read().words[0];
    const suggestion = harmless ? undefined : suggest(tool, word, related);
    return { argv, tool, recipe: null, harmless, suggestion, typo: suggestion && word, related: related.map((r) => r.id) };
  }
  const { r, places, values } = best;
  // In `git push`, "+main", ":main" and "HEAD:main" all name the branch main on the server
  if (values[r.refspec]) values[r.refspec] = values[r.refspec].map((w) => w.replace(/^(.*:|\+)(refs\/heads\/)?/, ''));
  const step = (s) => {
    const run = inPlace(fill(s.run, values), places);
    return { ...s, run: sudo && run.startsWith(`${tool} `) ? `sudo ${run}` : run };
  };
  return {
    argv,
    tool,
    harmless: false,
    recipe: {
      id: r.id,
      what: r.what,
      undo: r.undo,
      proven: r.proven,
      steps: r.steps.map(step),
      caveat: r.caveat,
      next_time: r.next_time,
      source: r.source,
    },
  };
}

/** "git push -f|--force" is shown as "git push --force". Arguments are shown when they tell two recipes apart. */
export function title(r) {
  const flags = (r.flags ?? []).map((f) => f.split('|')).map((names) => names.find((n) => n.startsWith('--')) ?? names[0]);
  const args = r.min_args > 1 || r.args?.at(-1).endsWith('/') ? r.args.map((a) => `<${argName(a)}>`) : [];
  return [r.command, ...flags, ...args].join(' ');
}

/** Look up every command in a shell line. Undoing goes backwards, so the last command comes first. */
export function lookup(line, data) {
  return split(line).map((command) => matchOne(command, data)).reverse();
}

// Already-tokenized CLI input must be checked before joinArgv can alter it.
export function lookupArgv(args, data) {
  if (args.some(hasControl)) return [blocked(CONTROL_REASON)];
  return lookup(joinArgv(args), data);
}
