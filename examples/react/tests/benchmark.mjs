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
