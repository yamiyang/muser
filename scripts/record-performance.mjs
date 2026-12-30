import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { withStaged } from './bench-staged.mjs';
import { git, root, path, resolveHistory, snapshot, validate } from '../examples/react/bench/history.mjs';

const before = readFileSync(root + path);
try {
  git('diff', '--quiet', '--', path);
} catch {
  throw Error('Stage pending edits to the performance history first');
}
const history = resolveHistory(JSON.parse(before.toString()));
const angle = process.env.MUSER_ANGLE || (process.platform === 'darwin' ? 'metal' : undefined);
const full = process.env.MUSER_PERF_FULL === '1';
const result = await withStaged(async ({ cwd, tree }) => {
  const out = join(cwd, 'perf-results.json');
  const args = ['examples/react/bench/trends.mjs', '--out=' + out, '--steps=40', '--warmup=16'];
  if (angle) args.push('--angle=' + angle);
  if (full) {
    // Balance the order for three or four renderers, including an optional
    // trusted frozen bundle for a side-by-side comparison.
    const baseline = process.env.MUSER_PERF_BASELINE;
    args.push('--direct', baseline ? '--rounds=8' : '--rounds=6', '--first-rounds=12');
    if (baseline) args.push('--baseline=' + baseline);
  } else args.push('--rounds=4', '--first-rounds=4', '--size=2400', '--tiles=2400');
  console.log('Benchmarking staged Muser vs React DOM · ' + tree.slice(0, 9));
  execFileSync(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const run = JSON.parse(readFileSync(out, 'utf8'));
  const { version } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  assert.equal(run.version, version);
  const record = snapshot(run, 'auto', { id: tree.slice(0, 10), tree, version });
  // Keep raw local measurements out of commits, including the timing arrays.
  if (process.env.MUSER_PERF_OUTPUT)
    writeFileSync(process.env.MUSER_PERF_OUTPUT, JSON.stringify(run, null, 2) + '\n');
  return record;
});
assert.equal(git('write-tree'), result.tree, 'Index changed while the benchmark was running');
assert(before.equals(readFileSync(root + path)), 'History changed while the benchmark was running');
// A cancelled commit can leave its successfully measured entry staged.
// Replace that pending record, never append two values for one commit.
const last = history.records.at(-1);
if (last?.tree && !last.commit) {
  let pending = false;
  try {
    pending = !git('show', 'HEAD:' + path).includes(last.tree);
  } catch {
    pending = history.records.length === 1;
  }
  if (pending) history.records.pop();
}
history.records.push(result);
validate(history);
const file = root + path;
const tmp = file + '.' + process.pid + '.tmp';
try {
  writeFileSync(tmp, JSON.stringify(history, null, 2) + '\n', { flag: 'wx' });
  renameSync(tmp, file);
  try {
    git('add', '--', path);
  } catch (err) {
    writeFileSync(file, before);
    throw err;
  }
} finally {
  rmSync(tmp, { force: true });
}
console.log('North star · ' + result.northStar.toFixed(2) + '% of React DOM · lower is better');
