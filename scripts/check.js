// Validates every recipe. Each example must resolve to the recipe it is written in.
import { pathToFileURL } from 'node:url';
import { argName, lookup } from '../src/engine.js';
import { load } from './load.js';

const FIELDS = {
  command: 'string', args: 'list', flags: 'list', not_flags: 'list', not_args: 'list', value_flags: 'list',
  what: 'string', undo: 'string', steps: 'steps', caveat: 'string', next_time: 'string', source: 'string',
  examples: 'list', not_examples: 'list', proof: 'object', min_args: 'number', refspec: 'string',
};
const TOOL_FIELDS = ['tool', 'aliases', 'value_flags', 'where', 'harmless'];
const NEEDS = ['network', 'sudo', 'systemd', 'docker', 'kubectl', 'terraform', 'brew']; // keep in step with .github/workflows/test.yml
const REQUIRED = ['command', 'what', 'undo', 'steps', 'source', 'examples'];

export function check({ tools, recipes }) {
  const errors = [];
  for (const [name, tool] of Object.entries(tools)) {
    for (const k of Object.keys(tool)) if (!TOOL_FIELDS.includes(k)) errors.push(`_tool.yaml for ${name}: unknown field "${k}" (typo?)`);
    if (Array.isArray(tool.aliases)) errors.push(`_tool.yaml for ${name}: write aliases as "other name: usual name"`);
  }
  const usable = recipes.filter((r) => typeof r.command === 'string');
  for (const r of recipes) {
    const bad = (m) => errors.push(`recipes/${r.id}.yaml: ${m}`);
    const before = errors.length;
    for (const f of REQUIRED) if (r[f] === undefined) bad(`"${f}" is missing`);
    for (const [k, v] of Object.entries(r)) {
      if (k === 'id') continue;
      const type = FIELDS[k];
      if (!type) bad(`unknown field "${k}" (typo?)`);
      else if (type === 'string' && (typeof v !== 'string' || !v.trim())) bad(`"${k}" must be text`);
      else if (type === 'number' && typeof v !== 'number') bad(`"${k}" must be a number`);
      else if (type === 'list' && !(Array.isArray(v) && v.length && v.every((x) => typeof x === 'string'))) bad(`"${k}" must be a list of text. Put quotes around an item that contains a colon`);
      else if (type === 'steps' && !(Array.isArray(v) && v.length && v.every((s) => typeof s?.run === 'string' && typeof s?.why === 'string'))) bad('every step needs "run" and "why"');
      else if (type === 'object' && (typeof v?.setup !== 'string' || typeof v?.check !== 'string')) bad('"proof" needs "setup" and "check"');
    }
    if (errors.length > before) continue;
    if (r.proof?.kube_editor !== undefined && (r.id !== 'kubectl/edit' || r.command !== 'kubectl edit' || r.proof.needs !== 'kubectl' || typeof r.proof.kube_editor !== 'string' || !r.proof.kube_editor.trim())) bad('"proof.kube_editor" must be nonempty text and is only allowed for the kubectl edit proof');
    if (r.proof?.needs && !NEEDS.includes(r.proof.needs)) bad(`"proof.needs" must be one of ${NEEDS.join(', ')}`);
    if (!['full', 'partial', 'none'].includes(r.undo)) bad('"undo" must be full, partial or none');
    if (r.undo !== 'full' && !r.caveat) bad('say what is lost in "caveat" when undo is not full');
    if (!r.source.startsWith('https://')) bad('"source" must be an https link');
    const names = (r.args ?? []).map(argName);
    if (r.args?.at(-1).endsWith('/')) names.push('file', 'old_place');
    if (r.refspec && !names.includes(r.refspec)) bad(`"refspec" names "${r.refspec}", but "args" does not list it`);
    for (const s of r.steps) {
      for (const [, n] of s.run.matchAll(/\{([a-z][a-z_]*)\}/g)) if (!names.includes(n)) bad(`step uses {${n}} but "args" does not list it`);
    }
    for (const ex of r.examples) {
      const got = lookup(ex, { tools, recipes: usable })[0]?.recipe?.id;
      if (got !== r.id) bad(`example "${ex}" ${got ? `matches ${got} instead` : 'does not match this recipe'}`);
    }
    for (const ex of r.not_examples ?? []) {
      if (lookup(ex, { tools, recipes: usable })[0]?.recipe?.id === r.id) bad(`not_example "${ex}" should not match, but does`);
    }
  }
  return errors;
}

/** Loads the recipes, or explains what is wrong with them and stops. */
export function loadChecked() {
  const data = load();
  const errors = [...data.errors, ...check(data)];
  if (errors.length) {
    console.error(`${errors.join('\n')}\n\n${errors.length} problem(s). The format is described in CONTRIBUTING.md.`);
    process.exit(1);
  }
  return data;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`${loadChecked().recipes.length} recipes OK.`);
