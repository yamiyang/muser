// Compare the actual live tile painter, including rounded corners and its two-digit labels.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const dir = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    save: { type: 'string' },
    baseline: { type: 'string' },
    out: { type: 'string' },
    rounds: { type: 'string', default: '8' },
    steps: { type: 'string', default: '40' },
    warmup: { type: 'string', default: '12' },
    size: { type: 'string' },
    tiles: { type: 'string' },
  },
});
function positive(value, limit) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > limit)
    throw new Error('Expected a positive integer up to ' + limit);
  return n;
}
const args = {
  rounds: positive(values.rounds, 100),
  steps: positive(values.steps, 1000),
  warm: positive(values.warmup, 1000),
};
const configs =
  values.size || values.tiles
    ? [[Number(values.size ?? 2400), Number(values.tiles ?? 240)]]
    : [
        [2400, 240],
        [2400, 2400],
        [2400, 24],
        [2400, 1],
        [240, 24],
        [240, 240],
      ];
for (const [count, edits] of configs) {
  assert([240, 2400].includes(count), 'Use 240 or 2400 tiles');
  positive(edits, count);
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const result = await build({
  entryPoints: [resolve(dir, '../NativeGrid.ts')],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  globalName: 'native',
  target: 'es2020',
  supported: { 'class-field': true },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const next = result.outputFiles[0].text;
if (values.save) {
  await writeFile(values.save, next, { flag: 'wx' });
  console.log('Saved', values.save, sha(next));
  process.exit(0);
}
assert(
  values.baseline,
  'Save an earlier build with --save=<file.js>, then compare with --baseline=<file.js>'
);
const prior = await readFile(values.baseline, 'utf-8');
const metrics = async (cdp) =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const median = (arr) => {
  arr = [...arr].sort((a, b) => a - b);
  return (arr[(arr.length - 1) >> 1] + arr[arr.length >> 1]) / 2;
};
const browser = await chromium.launch();
const data = {
  ...args,
  sha: [sha(prior), sha(next)],
  cpu: cpus()[0].model,
  browser: browser.version(),
  records: [],
};
async function run(js, count, edits) {
  const page = await browser.newPage({ viewport: { width: 1800, height: 1040 }, deviceScaleFactor: 1 });
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.setContent('<!DOCTYPE html><body style="margin:0"><canvas></canvas>');
    await page.addScriptTag({ content: js });
    const mount = await page.evaluate(
      async ({ count, edits, warm }) => {
        const canvas = document.querySelector('canvas');
        const rows = count === 2400 ? 40 : 12,
          cols = count / rows;
        let values = Array(count).fill(0);
        const grid = native.createNativeGrid(canvas, { cache: true, direct: true, rows, cols });
        const first = grid.render(values);
        let n = 0;
        const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
        window.run = async (steps) => {
          const times = [],
            pacing = [];
          let prev = await raf();
          for (let i = 0; i < steps; i++) {
            values = values.slice();
            for (let j = 0; j < edits; j++) values[(n++ * 73) % count]++;
            const start = performance.now(),
              out = grid.render(values);
            times.push(performance.now() - start);
            if (out.direct !== edits || out.paints !== edits) throw Error('wrong update count');
            const current = await raf();
            pacing.push(current - prev);
            prev = current;
          }
          return { times, pacing };
        };
        await window.run(warm);
        return first.renderMs;
      },
      { count, edits, warm: args.warm }
    );
    const start = await metrics(cdp);
    // Observe one update per animation frame, as in the live arena.
    const samples = await page.evaluate((n) => window.run(n), args.steps);
    const end = await metrics(cdp);
    // Read back the entire image only after timing, including corners and gaps.
    const image = await page.evaluate(() => document.querySelector('canvas').toDataURL());
    return {
      mount,
      ...samples,
      median: median(samples.times),
      mean: samples.times.reduce((a, b) => a + b) / args.steps,
      cpu: ((end.TaskDuration - start.TaskDuration) * 1000) / args.steps,
      digest: sha(image),
      heap: end.JSHeapUsedSize,
    };
  } finally {
    await page.close();
  }
}
try {
  for (const [count, edits] of configs) {
    const spec = count + '/' + edits;
    const results = [];
    for (let r = 0; r < args.rounds; r++) {
      const pair = { count, edits, r, order: r % 2 };
      for (const key of r % 2 ? ['next', 'prior'] : ['prior', 'next'])
        pair[key] = await run(key === 'prior' ? prior : next, count, edits);
      assert.equal(pair.prior.digest, pair.next.digest);
      results.push(pair);
      data.records.push(pair);
    }
    for (const key of ['mount', 'median', 'mean', 'cpu']) {
      const [a, b] = ['prior', 'next'].map((k) => median(results.map((r) => r[k][key])));
      console.log(spec, key, a.toFixed(3), b.toFixed(3), (100 - (100 * b) / a).toFixed(1) + '%');
    }
    if (values.out) await writeFile(values.out, JSON.stringify(data));
  }
} finally {
  await browser.close();
}
