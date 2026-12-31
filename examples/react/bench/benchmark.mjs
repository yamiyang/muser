import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gridSize, width, height } from './trial.mjs';

const require = createRequire(import.meta.url);
const { values } = parseArgs({
  options: {
    warmup: { type: 'string', default: '12' },
    steps: { type: 'string', default: '60' },
    rounds: { type: 'string', default: '1' },
    tiles: { type: 'string', default: '1' },
    size: { type: 'string', default: '240' },
    compare: { type: 'boolean' },
    baseline: { type: 'string' },
  },
});
function integer(key, max) {
  const n = Number(values[key]);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw new RangeError('--' + key + ' must be an integer from 1 to ' + max);
  return n;
}
const grid = gridSize(Number(values.size));
const count = grid.rows * grid.columns;
const viewport = { width: width * grid.columns, height: height * grid.rows };
const warmup = integer('warmup', 1000),
  steps = integer('steps', 1000),
  rounds = integer('rounds', 100),
  tilesPerStep = integer('tiles', count);
const compile = (entry, pure = false) =>
  build({
    entryPoints: [pure ? 'bench/native.mjs' : 'bench/scene.jsx'],
    metafile: pure,
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    alias: {
      react: dirname(require.resolve('react/package.json')),
      ...(entry ? { 'motmot-react': resolve(entry) } : {}),
    },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
const bundle = await compile();
const nativeBundle = await compile(undefined, true);
for (const file of Object.keys(nativeBundle.metafile.inputs)) {
  if (/(^|[/\\])(react|react-dom|react-reconciler|motmot-react)([/\\]|$)/.test(file)) {
    throw new Error('React dependency in native benchmark: ' + file);
  }
}
const baseline = values.baseline ? await compile(values.baseline) : undefined;
const ms = (value) => Number(value.toFixed(2));
function mean(samples, key) {
  return ms(samples.reduce((sum, s) => sum + s[key], 0) / samples.length);
}
async function metrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}
async function trial(browser, mode) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  let timer;
  try {
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    await page.setContent('<!doctype html><body style="margin:0"><div id="root"></div></body>');
    const source = mode.startsWith('pure') ? nativeBundle : mode === 'baseline' ? baseline : bundle;
    await page.addScriptTag({ content: source.outputFiles[0].text });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(mode + ' trial timed out')), 30_000 + 100 * (warmup + steps));
    });
    const actual = await Promise.race([
      timeout,
      page.evaluate(
        async ({ mode, warmup, tilesPerStep, grid }) => {
          window.trial = window.createTrial(mode, tilesPerStep, grid);
          await window.trial.submit();
          await window.trial.run(warmup);
          return window.trial.count;
        },
        { mode, warmup, tilesPerStep, grid }
      ),
    ]);
    if (actual !== count) throw new Error('Unexpected tile count: ' + actual);
    const start = await metrics(session);
    const samples = await Promise.race([timeout, page.evaluate((n) => window.trial.run(n), steps)]);
    const end = await metrics(session);
    await session.send('HeapProfiler.collectGarbage');
    const heap = (await metrics(session)).JSHeapUsedSize;
    await page.evaluate(() => window.trial.verify());
    // One diagnostic update after measurement. Prototype wrappers and pixel
    // readbacks can otherwise change Chromium's behavior and bias timings.
    let copies = '-';
    if (mode !== 'dom' && mode !== 'worker') {
      copies = await Promise.race([
        timeout,
        page.evaluate(async () => {
          let n = 0;
          for (const ctx of [
            globalThis.CanvasRenderingContext2D,
            globalThis.OffscreenCanvasRenderingContext2D,
          ]) {
            if (!ctx) continue;
            const drawImage = ctx.prototype.drawImage;
            ctx.prototype.drawImage = function (...args) {
              n++;
              return drawImage.apply(this, args);
            };
          }
          await window.trial.run(1);
          window.trial.verify();
          return n;
        }),
      ]);
    }
    const intervals = samples.map((s) => s.interval).sort((a, b) => a - b);
    const percentile = (p) => ms(intervals[Math.ceil(steps * p) - 1]);
    return {
      mode,
      tiles: count,
      'p50 ms': percentile(0.5),
      'p95 ms': percentile(0.95),
      'main ms/update': ms((1000 * (end.TaskDuration - start.TaskDuration)) / steps),
      'main JS MiB': Number.isFinite(heap) ? ms(heap / (1024 * 1024)) : 'n/a',
      'Motmot ms': mode === 'dom' ? '-' : mean(samples, 'renderMs'),
      paints: mode === 'dom' ? '-' : mean(samples, 'paints'),
      reused: mode === 'dom' ? '-' : mean(samples, 'reused'),
      direct: mode.startsWith('pure') ? mean(samples, 'direct') : '-',
      drawImage: copies,
      sent: mode === 'worker' ? mean(samples, 'updates') : '-',
    };
  } finally {
    clearTimeout(timer);
    await page.close();
  }
}
const browser = await chromium.launch();
try {
  console.log(
    'React %s · Chromium %s · DPR 1 · %d warmup + %d measured updates',
    require('react/package.json').version,
    browser.version(),
    warmup,
    steps
  );
  const modes = ['dom', 'react-root', 'pure', 'pure-composed'];
  if (!values.compare) modes.push('cached', 'worker', 'uncached', 'pure-uncached');
  if (baseline) {
    console.log('Cached baseline from %s', values.baseline);
    modes.push('baseline');
  }
  const results = [];
  console.log(
    '%d of %d tiles per step · %d × %d px · %d round(s)',
    tilesPerStep,
    count,
    viewport.width,
    viewport.height,
    rounds
  );
  for (let round = 0; round < rounds; round++) {
    const batch = [];
    for (let i = 0; i < modes.length; i++) {
      batch.push(await trial(browser, modes[(round + i) % modes.length]));
    }
    console.table(batch);
    results.push(...batch);
  }
  if (rounds > 1) {
    console.log('Median across rounds');
    console.table(
      modes.map((mode) => {
        const rows = results.filter((row) => row.mode === mode);
        const median = { ...rows[0] };
        for (const key of Object.keys(median)) {
          if (typeof median[key] !== 'number') continue;
          const sorted = rows.map((row) => row[key]).sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          median[key] = sorted.length % 2 ? sorted[mid] : ms((sorted[mid - 1] + sorted[mid]) / 2);
        }
        return median;
      })
    );
  }
  console.log(
    'Intervals measure rAF pacing, not display latency. Main times and heap exclude the worker and GPU. See bench/README.md.'
  );
} finally {
  await browser.close();
}
