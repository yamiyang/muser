// Compare the actual live tile painter, including rounded corners and its two-digit labels.
// --webgl --angle=metal --rounds=6 measures Canvas, auto and forced WebGL in balanced order.
// Pass --baseline=<saved.js> for an earlier Canvas build, or omit it to isolate the backend.
import { chromium } from 'playwright';
import { graphics, graphicsFlags } from './graphics.mjs';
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
    rounds: { type: 'string' },
    steps: { type: 'string', default: '40' },
    warmup: { type: 'string', default: '12' },
    size: { type: 'string' },
    tiles: { type: 'string' },
    webgl: { type: 'boolean' },
    angle: { type: 'string' },
  },
});
function positive(value, limit) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > limit)
    throw new Error('Expected a positive integer up to ' + limit);
  return n;
}
const args = {
  rounds: positive(values.rounds ?? (values.webgl ? 6 : 8), 100),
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
// The benchmark wrapper configures the framework. The grid has no backend-specific logic.
const entry =
  values.webgl && !values.save
    ? {
        stdin: {
          resolveDir: dir,
          contents: `export * from '../NativeGrid';
                     export { configure2DBatching, get2DBatchStats } from 'muser';`,
        },
      }
    : { entryPoints: [resolve(dir, '../NativeGrid.ts')] };
const result = await build({
  ...entry,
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
  values.baseline || values.webgl,
  'Save an earlier build with --save=<file.js>, then compare with --baseline=<file.js>'
);
const prior = values.baseline ? await readFile(values.baseline, 'utf-8') : next;
const metrics = async (cdp) =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const median = (arr) => {
  arr = [...arr].sort((a, b) => a - b);
  return (arr[(arr.length - 1) >> 1] + arr[arr.length >> 1]) / 2;
};
const p95 = (arr) => [...arr].sort((a, b) => a - b)[Math.ceil(arr.length * 0.95) - 1];
const flags = graphicsFlags(values.angle);
const browser = await chromium.launch({ args: flags });
const data = {
  ...args,
  sha: [sha(prior), sha(next)],
  cpu: cpus()[0].model,
  browser: browser.version(),
  records: [],
};
async function run(js, count, edits, mode) {
  const page = await browser.newPage({ viewport: { width: 1800, height: 1040 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const body = '<!DOCTYPE html><body style="margin:0"><canvas></canvas>';
    if (values.webgl) {
      // Sub-millisecond edits are sensitive to 0.1 ms timer quantization.
      // Use the same cross-origin isolated document for all three paths.
      await page.route('http://localhost/', (route) =>
        route.fulfill({
          body,
          contentType: 'text/html',
          headers: {
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
          },
        })
      );
      await page.goto('http://localhost/');
      assert(await page.evaluate(() => crossOriginIsolated));
      data.crossOriginIsolated = true;
    } else await page.setContent(body);
    await page.addScriptTag({ content: js });
    const initial = await page.evaluate(
      async ({ count, edits, warm, mode, measure }) => {
        const canvas = document.querySelector('canvas');
        let n = 0;
        if (mode) native.configure2DBatching(mode);
        if (measure) {
          // Cross-check that the renderer actually submitted instanced draws.
          let calls = 0;
          window.firstGlStep = null;
          const api = WebGL2RenderingContext.prototype;
          for (const name of ['drawArraysInstanced', 'drawElementsInstanced']) {
            const submit = api[name];
            api[name] = function (...args) {
              // 0 is mount, 1 is the first warmup update. Use the existing
              // edit counter to avoid polling diagnostics during timing.
              if (calls++ === 0) window.firstGlStep = n / edits;
              return submit.apply(this, args);
            };
          }
          window.snapshot = () => {
            const stats = native.get2DBatchStats?.(canvas);
            return {
              batches: stats?.batches ?? 0,
              instances: stats?.instances ?? 0,
              uploads: stats?.uploads ?? 0,
              draws: stats?.draws ?? 0,
              fallbacks: stats?.fallbacks ?? 0,
              backoffs: stats?.backoffs ?? 0,
              calls,
            };
          };
        }
        const rows = count === 2400 ? 40 : 12,
          cols = count / rows;
        let values = Array(count).fill(0);
        const grid = native.createNativeGrid(canvas, { cache: true, direct: true, rows, cols });
        const first = grid.render(values);
        if (first.paints !== rows + count) throw Error('wrong mount count');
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
        const warmup = await window.run(warm);
        return { mount: first.renderMs, before: window.snapshot?.(), warmup: measure ? warmup : undefined };
      },
      { count, edits, warm: args.warm, mode, measure: values.webgl }
    );
    const start = await metrics(cdp);
    // Observe one update per animation frame, as in the live arena.
    const samples = await page.evaluate((n) => window.run(n), args.steps);
    const end = await metrics(cdp);
    let diagnostics;
    if (values.webgl) {
      const { after, firstGlStep } = await page.evaluate(() => ({
        after: window.snapshot(),
        firstGlStep: window.firstGlStep,
      }));
      const measured = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - initial.before[k]]));
      const { times: warmTimes, pacing: warmPacing } = initial.warmup;
      diagnostics = {
        firstGlStep,
        coldMs: warmTimes[0],
        warmMax: Math.max(...warmTimes),
        warmTimes,
        warmPacing,
        measured,
      };
      if (mode === 'webgl' && count === 2400 && edits === count) {
        assert(measured.batches > 0 && measured.calls > 0, 'Forced WebGL did not batch the full grid');
      }
    }
    // Read back the entire image only after timing, including corners and gaps.
    const image = await page.evaluate(() => document.querySelector('canvas').toDataURL());
    assert.deepEqual(errors, []);
    assert(image.startsWith('data:image/png;base64,'), 'No rendered canvas');
    return {
      mount: initial.mount,
      ...samples,
      ...diagnostics,
      median: median(samples.times),
      p95: p95(samples.times),
      frame: median(samples.pacing),
      frameP95: p95(samples.pacing),
      over25: (100 * samples.pacing.filter((ms) => ms > 25).length) / samples.pacing.length,
      mean: samples.times.reduce((a, b) => a + b) / args.steps,
      cpu: ((end.TaskDuration - start.TaskDuration) * 1000) / args.steps,
      digest: sha(image),
      heap: end.JSHeapUsedSize,
    };
  } finally {
    await page.close();
  }
}
const modes = values.webgl ? ['prior', 'auto', 'webgl'] : ['prior', 'next'];
const orders = values.webgl
  ? [
      ['prior', 'auto', 'webgl'],
      ['auto', 'webgl', 'prior'],
      ['webgl', 'prior', 'auto'],
      ['webgl', 'auto', 'prior'],
      ['auto', 'prior', 'webgl'],
      ['prior', 'webgl', 'auto'],
    ]
  : [
      ['prior', 'next'],
      ['next', 'prior'],
    ];
try {
  if (values.webgl || values.angle) {
    data.graphics = await graphics(browser, flags);
    console.log(data.graphics);
    if (values.webgl) assert(data.graphics.renderer, 'WebGL 2 unavailable on this browser');
  }
  if (values.webgl) {
    data.baseline = values.baseline ? 'saved' : 'canvas';
    data.orders = orders;
    console.log('Columns:', modes.join(' '), '(prior = ' + data.baseline + ')');
  }
  for (const [count, edits] of configs) {
    const spec = count + '/' + edits;
    const results = [];
    for (let r = 0; r < args.rounds; r++) {
      const pair = { count, edits, r, order: r % orders.length };
      for (const key of orders[pair.order]) {
        const mode = key === 'prior' ? (values.baseline ? undefined : 'canvas') : key;
        pair[key] = await run(key === 'prior' ? prior : next, count, edits, values.webgl ? mode : undefined);
      }
      for (const key of modes.slice(1))
        assert.equal(pair.prior.digest, pair[key].digest, `${spec} round ${r + 1}: ${key} pixels differ`);
      results.push(pair);
      data.records.push(pair);
    }
    const fields = values.webgl
      ? [
          'mount',
          'coldMs',
          'warmMax',
          'median',
          'p95',
          'cpu',
          'frame',
          'frameP95',
          'over25',
          'calls',
          'instances',
          'uploads',
          'fallbacks',
        ]
      : ['mount', 'median', 'mean', 'cpu'];
    for (const key of fields) {
      // Counters cover only the timed steps. Report per-update counts and
      // the pooled fraction of animation frame intervals longer than 25 ms.
      const numbers = modes.map((mode) => {
        const samples = results.map((r) => r[mode]);
        if (key === 'over25') return samples.reduce((sum, s) => sum + s.over25, 0) / samples.length;
        return median(samples.map((s) => s[key] ?? s.measured[key] / args.steps));
      });
      const [a, b] = numbers;
      const suffix = values.webgl ? [] : [(100 - (100 * b) / a).toFixed(1) + '%'];
      console.log(spec, key, ...numbers.map((x) => x.toFixed(3)), ...suffix);
    }
    if (values.out) await writeFile(values.out, JSON.stringify(data));
  }
} finally {
  await browser.close();
}
