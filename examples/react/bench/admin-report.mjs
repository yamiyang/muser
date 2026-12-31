// Publish medians only from a matching pair of standalone runs.
// Keep the original JSONs to inspect all trial distributions and actions.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const files = process.argv.slice(2);
assert.equal(files.length, 2, 'Usage: node bench/admin-report.mjs main.json scroll.json');
const [main, scroll] = await Promise.all(files.map(async (path) => JSON.parse(await readFile(path, 'utf8'))));
const { rounds, viewport, dpr, browser, cpu } = main.meta;
assert.equal(main.meta.scroll, false);
assert.equal(scroll.meta.scroll, true);
for (const key of ['rounds', 'viewport', 'dpr', 'browser', 'cpu'])
  assert.deepEqual(main.meta[key], scroll.meta[key]);
assert.equal(rounds % 2, 0);
assert.equal(scroll.meta.steps, 80);
assert.equal(scroll.meta.warmup, 12);
for (const run of [main, scroll]) {
  assert.equal(run.trials.length, (run === main ? 6 : 4) * rounds);
  for (const mode of ['dom', 'motmot']) {
    const data = run.trials.filter((t) => t.mode === mode);
    assert.equal(data.filter((t) => t.order === 1).length, data.length / 2);
    const script = data[0].resources.find((r) => r.path.endsWith('.js'));
    assert(script);
    assert.match(script.path, new RegExp('^/admin/' + mode + '-[0-9a-f]{10}\\.js$'));
    assert(data.every((t) => t.resources.some((r) => r.path === script.path)));
    await readFile('dist' + script.path);
  }
}
const values = {};
for (const row of main.summary) {
  const { first, updates, mode, page } = row;
  const rolling = scroll.summary.find((v) => v.mode === mode && v.page === page);
  if (page !== 'overview') assert(rolling);
  const record = (values[page] ??= {});
  record[mode] = {
    fcp: first.fcpMs.p50,
    start: first.taskMs.p50,
    update: updates.taskMs.p50,
    scroll: rolling?.updates.taskMs.p50,
    gzip: first.gzipJSBytes.p50 / 1024,
  };
}
await writeFile(
  'admin/results.json',
  JSON.stringify({ rounds, viewport, dpr, browser, cpu, values }, null, 2) + '\n'
);
