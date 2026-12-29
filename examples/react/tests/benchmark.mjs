import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// Exercise the independent bundles, React dependency guard and post-run pixel
// checks in CI. Wall times and iteration rates are intentionally unconstrained.
test('Isolated benchmark verifies text and color in all eight rendering modes', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    'bench/benchmark.mjs',
    '--tiles=24',
    '--warmup=1',
    '--steps=3',
  ]);
  for (const mode of [
    'dom',
    'react-root',
    'pure',
    'pure-composed',
    'cached',
    'worker',
    'uncached',
    'pure-uncached',
  ]) {
    assert.ok(stdout.includes("'" + mode + "'"), 'Missing benchmark mode ' + mode);
  }
});

test('The tenfold comparison covers the entire viewport and updates all 2,400 tiles', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    'bench/benchmark.mjs',
    '--compare',
    '--size=2400',
    '--tiles=2400',
    '--warmup=1',
    '--steps=2',
  ]);
  assert.match(stdout, /2400 of 2400 tiles per step · 2400 × 1280 px/);
  for (const mode of ['dom', 'react-root', 'pure', 'pure-composed']) {
    assert.ok(stdout.includes("'" + mode + "'"), 'Missing comparison mode ' + mode);
  }
  assert.ok(!stdout.includes("'cached'"));
});

test('The comparison rejects an unsupported size or more edits than tiles', async () => {
  const run = (args) => promisify(execFile)(process.execPath, ['bench/benchmark.mjs', ...args]);
  await assert.rejects(run(['--size=241']), /--size must be 240 or 2400/);
  await assert.rejects(run(['--size=2400', '--tiles=2401']), /--tiles must be an integer from 1 to 2400/);
  await assert.rejects(run(['--tiles=241']), /--tiles must be an integer from 1 to 240/);
});
