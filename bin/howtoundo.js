#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { joinArgv, lookup, title } from '../src/engine.js';
import { INIT } from '../src/shell.js';
import { render, renderList } from '../src/render.js';

const HELP = `howtoundo: type the command you regret, get the way back.

  howtoundo git reset --hard          look up a command
  howtoundo "make && docker rm web"   quote it if it contains && ; | or >
  howtoundo --list [tool]             list every command it knows
  howtoundo --search <word>           list commands whose name or
                                      description contains the word
  howtoundo --json <command>          machine-readable output
  howtoundo --init bash|zsh|fish|nu|powershell
                                      print a shell function, "htu", that
                                      looks up the last command you ran
                                      (PowerShell helper temporarily paused)

It only prints advice. It never runs anything.
Exit codes: 0 found, 1 no recipe yet, 2 wrong usage.`;

function fail(message) {
  console.error(message);
  process.exit(2);
}

const args = process.argv.slice(2);
let json = false;
if (args[0] === '--json') { json = true; args.shift(); }
// Older generated helpers may still call this mode; do not fall back to POSIX advice.
if (args[0] === '--powershell') fail('PowerShell recovery advice is temporarily unavailable: command parsing and recovery syntax are not fully supported.');

if (!args.length || ['--help', '-h'].includes(args[0])) {
  console.log(HELP);
  process.exit(args.length ? 0 : 2);
}
if (args[0] === '--version') {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
  process.exit();
}
if (args[0] === '--init') {
  if (!INIT[args[1]]) fail('Usage: howtoundo --init bash|zsh|fish|nu|powershell');
  console.log(INIT[args[1]]);
  process.exit();
}

let data;
try {
  data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
} catch {
  fail('dist/recipes.json is missing. If this is a git checkout, run: npm install && npm run build');
}

function list() {
  const searching = args[0] === '--search';
  const word = args.slice(1).join(' ');
  if (searching && !word) fail('Usage: howtoundo --search <word>');
  const needle = word.toLowerCase();
  const rows = data.recipes.filter((r) => (searching
    ? r.command.toLowerCase().includes(needle) || r.what.toLowerCase().includes(needle)
    : !args[1] || r.id.startsWith(`${args[1]}/`) || r.command.split(' ')[0] === args[1]));
  if (json) console.log(JSON.stringify(rows, null, 2));
  else if (rows.length) console.log(renderList(rows, title, Boolean(process.stdout.isTTY) && !process.env.NO_COLOR));
  if (!rows.length) {
    const tools = [...new Set(data.recipes.map((r) => r.command.split(' ')[0]))].sort().join(', ');
    console.error(searching
      ? `No command matches "${word}". It knows these tools: ${tools}.`
      : `It does not know a tool called "${args[1]}". It knows these tools: ${tools}.`);
  }
  // Not process.exit(), which can cut off long output that is still on its way down a pipe
  process.exitCode = rows.length ? 0 : 1;
}

function lookUp() {
  // One argument is a whole shell line; several were already split by the user's shell.
  const line = args.length === 1 ? args[0] : joinArgv(args);
  const results = lookup(line, data);
  if (json) console.log(JSON.stringify(results, null, 2));
  else console.log(render(results, Boolean(process.stdout.isTTY) && !process.env.NO_COLOR));
  process.exitCode = results.some((r) => r.recipe) ? 0 : 1;
}

if (args[0] === '--list' || args[0] === '--search') list();
else if (args[0].startsWith('-')) fail(`Unknown option ${args[0]}. Try: howtoundo --help`);
else lookUp();
