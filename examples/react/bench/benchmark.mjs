import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
const warmup = 12,
  steps = 60;
const bundle = await build({
  entryPoints: ['bench/scene.jsx'],
  bundle: true,
  minify: true,
  write: false,
  jsx: 'automatic',
  alias: { react: dirname(require.resolve('react/package.json')) },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const ms = (value) => Number(value.toFixed(2));
function mean(samples, key) {
  return ms(samples.reduce((sum, s) => sum + s[key], 0) / samples.length);
}
async function metrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}
async function trial(browser, mode) {
  const page = await browser.newPage({ viewport: { width: 800, height: 384 }, deviceScaleFactor: 1 });
  let timer;
  try {
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    await page.setContent('<!doctype html><body style="margin:0"><div id="root"></div></body>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(mode + ' trial exceeded 30 seconds')), 30_000);
    });
    const count = await Promise.race([
      timeout,
      page.evaluate(
        async ({ mode, warmup }) => {
          window.trial = window.createTrial(mode);
          await window.trial.submit();
          await window.trial.run(warmup);
          return window.trial.count;
        },
        { mode, warmup }
      ),
    ]);
    const start = await metrics(session);
    const samples = await Promise.race([timeout, page.evaluate((n) => window.trial.run(n), steps)]);
    const end = await metrics(session);
    await session.send('HeapProfiler.collectGarbage');
    const heap = (await metrics(session)).JSHeapUsedSize;
    await page.evaluate(() => window.trial.verify());
    const intervals = samples.map((s) => s.interval).sort((a, b) => a - b);
    const percentile = (p) => ms(intervals[Math.ceil(steps * p) - 1]);
    return {
      mode,
      tiles: count,
      'p50 ms': percentile(0.5),
      'p95 ms': percentile(0.95),
      'main ms/update': ms((1000 * (end.TaskDuration - start.TaskDuration)) / steps),
      'main JS MiB': Number.isFinite(heap) ? ms(heap / (1024 * 1024)) : 'n/a',
      'Muser ms': mode === 'dom' ? '-' : mean(samples, 'renderMs'),
      paints: mode === 'dom' ? '-' : mean(samples, 'paints'),
      reused: mode === 'dom' ? '-' : mean(samples, 'reused'),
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
  const results = [];
  for (const mode of ['dom', 'uncached', 'cached', 'worker']) results.push(await trial(browser, mode));
  console.table(results);
  console.log(
    'Intervals measure rAF pacing, not display latency. Main times and heap exclude the worker and GPU. See bench/README.md.'
  );
} finally {
  await browser.close();
}
