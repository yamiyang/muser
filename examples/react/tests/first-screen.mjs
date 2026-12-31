import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

test('Cold grid pages separate navigation, commit and browser paint in both sizes', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'motmot-first-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sample = join(directory, 'grid.js');
  const output = join(directory, 'result.json');
  const run = (...args) => promisify(execFile)(process.execPath, args);
  await run('bench/arena.mjs', '--save=' + sample);
  await run('bench/first-screen.mjs', '--baseline=' + sample, '--rounds=1', '--out=' + output);
  const { scripts, trials } = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(
    trials.map((t) => t.size),
    [240, 2400]
  );
  assert.notEqual(scripts.pure.sha256, scripts.dom.sha256);
  for (const { samples } of trials) {
    assert.deepEqual(Object.keys(samples).sort(), ['baseline', 'dom', 'pure']);
    assert.equal(samples.pure.image, samples.baseline.image);
    for (const row of Object.values(samples)) {
      assert.ok(row.commitMs >= row.entryMs && row.mountMs >= 0);
      assert.ok(row.fcpMs > 0 && row.frameMs >= Math.max(row.commitMs, row.fcpMs));
    }
  }
});
