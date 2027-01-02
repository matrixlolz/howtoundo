// Runs recipes for real, each in its own temporary folder: setup, the command, the undo steps, then the check.
// Usage: npm run prove [-- [--with docker,network [--only]] [id-prefix]]
// Proofs with "needs" change the machine or use the network, so they run only when asked for. Use a throwaway machine.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { lookup } from '../src/engine.js';
import { load } from './load.js';

const { values, positionals } = parseArgs({ options: { with: { type: 'string', default: '' }, only: { type: 'boolean' } }, allowPositionals: true });
const allowed = values.with.split(',');
const data = load();
const here = (r) => !(process.platform === 'win32' && r.proof.windows === false);
const all = data.recipes.filter((r) => r.proof && here(r) && r.id.startsWith(positionals[0] ?? ''));
const todo = all.filter((r) => (!r.proof.needs && !values.only) || allowed.includes(r.proof.needs));

function prove(r, root) {
  const home = join(root, 'home');
  const cwd = join(root, 'work');
  mkdirSync(home);
  mkdirSync(cwd);
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = T\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = false\n');
  const { KUBECONFIG = '', NODE_EXTRA_CA_CERTS = '', PATH } = process.env;
  // A proof can put its own tools in ./bin, as the pip ones do
  const env = { PATH: `${cwd}/bin:${PATH}`, HOME: home, KUBECONFIG, NODE_EXTRA_CA_CERTS, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: 'true' };
  const { setup, check, run, fill = {}, steps: picked, needs, input = 'y' } = r.proof;
  const sh = (script, options = ['-euo', 'pipefail'], kubeEditor) => {
    const res = spawnSync('bash', ['--norc', ...options, '-c', script], {
      cwd, env: kubeEditor === undefined ? env : { ...env, KUBE_EDITOR: kubeEditor }, encoding: 'utf8', timeout: needs ? 300_000 : 30_000, input: `${input}\n`.repeat(20),
    });
    return { ok: res.status === 0, out: `${res.stdout}${res.stderr}`.slice(-2000), stdout: res.stdout };
  };

  const command = (run ?? r.examples[0]).trim();
  const { recipe } = lookup(command, data)[0];
  if (recipe?.id !== r.id) return `"${command}" does not match this recipe`;

  // `grep -q` stops reading at the first match, which can make the command before it fail.
  // With pipefail a correct check would then fail now and then, so checks run without it.
  const passes = () => sh(check, ['-eu']);

  let res = sh(setup);
  if (!res.ok) return `setup failed\n${res.out}`;
  res = sh(command, undefined, r.proof.kube_editor);
  if (!res.ok) return `the command failed: ${command}\n${res.out}`;
  // The check must fail after the command, otherwise it would prove nothing.
  if (passes().ok) return 'the check already passes before the undo, so it proves nothing';

  // "fill" finds the values that a person would look up, such as <sha>
  const found = {};
  for (const [name, script] of Object.entries(fill)) {
    res = sh(script);
    found[name] = res.stdout.trim();
    if (!res.ok || !found[name]) return `could not find <${name}>\n${res.out}`;
  }
  const steps = picked ? picked.map((n) => recipe.steps[n - 1]) : recipe.steps;
  for (const s of steps) {
    const script = s.run.replace(/<([a-z-]+)>/g, (all, name) => found[name] ?? all);
    res = sh(script);
    if (!res.ok) return `step failed: ${script}\n${res.out}`;
  }
  res = passes();
  return res.ok ? null : `the check failed after the undo\n${res.out}`;
}

let failed = 0;
for (const r of todo) {
  const root = mkdtempSync(join(tmpdir(), 'howtoundo-'));
  const problem = prove(r, root);
  console.log(problem ? `FAIL ${r.id}: ${problem}` : `ok   ${r.id}`);
  if (problem) failed++;
  rmSync(root, { recursive: true, force: true });
}
console.log(`${todo.length - failed} of ${todo.length} proven.`);
const skipped = all.length - todo.length;
if (skipped) console.log(`${skipped} skipped, because they change the machine or use the network. CI runs them.`);
process.exit(failed || !todo.length ? 1 : 0);
