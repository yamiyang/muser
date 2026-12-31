// Compare the actual live tile painter, including rounded corners and its two-digit labels.
// --webgl --angle=metal --rounds=6 measures Canvas, auto and forced WebGL in balanced order.
// --native --baseline=<saved.js> compares a frozen default policy with auto and forced native commands.
// --rectangles --prior=<src/index.ts> --count=2400 compares root-level rect commands against an older core.
// For --webgl, omit --baseline to isolate the backend against Canvas in the current build.
import { chromium } from 'playwright';
import { batchEntry, batchOrders, graphics, graphicsFlags, installBatchProbe } from './graphics.mjs';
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
    native: { type: 'boolean' },
    rectangles: { type: 'boolean' },
    nested: { type: 'boolean' },
    prior: { type: 'string' },
    count: { type: 'string' },
    angle: { type: 'string' },
  },
});
if (values.rectangles) {
  assert(values.prior, '--rectangles requires --prior=<src/index.ts>');
  assert(
    !(values.size || values.tiles || values.baseline || values.save),
    'Use --count and --prior for rectangles'
  );
} else {
  assert(
    !(values.prior || values.count || values.nested),
    '--prior, --nested and --count require --rectangles'
  );
  assert(!values.native || values.save || values.baseline, '--native requires a frozen --baseline=<file.js>');
}
const commands = values.native || values.rectangles;
assert(!(commands && values.webgl), 'Choose either native commands or --webgl');
const forced = commands ? 'native' : values.webgl ? 'webgl' : undefined;
function positive(value, limit) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > limit)
    throw new Error('Expected a positive integer up to ' + limit);
  return n;
}
const args = {
  rounds: positive(values.rounds ?? (forced ? 6 : 8), 100),
  steps: positive(values.steps, 1000),
  warm: positive(values.warmup, 1000),
};
const rectCount = positive(values.count ?? 2400, 65536);
const configs = values.rectangles
  ? [[rectCount, rectCount]]
  : values.size || values.tiles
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
  if (!values.rectangles) assert([240, 2400].includes(count), 'Use 240 or 2400 tiles');
  positive(edits, count);
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// --native --save includes diagnostic exports without overriding the saved policy.
const entry = values.rectangles
  ? { entryPoints: [resolve(dir, 'rectangles.ts')] }
  : values.native || (values.webgl && !values.save)
  ? batchEntry(dir)
  : { entryPoints: [resolve(dir, '../NativeGrid.ts')] };
async function bundle(core) {
  const result = await build({
    ...entry,
    // Compile the exact same scene against both source trees.
    alias: core ? { 'motmot/core': resolve(core) } : undefined,
    bundle: true,
    minify: true,
    write: false,
    format: 'iife',
    globalName: 'native',
    target: 'es2020',
    supported: { 'class-field': true },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  return result.outputFiles[0].text;
}
const next = await bundle(values.rectangles ? resolve(dir, '../../../src/index.ts') : undefined);
if (values.save) {
  await writeFile(values.save, next, { flag: 'wx' });
  console.log('Saved', values.save, sha(next));
  process.exit(0);
}
assert(
  values.baseline || forced,
  'Save an earlier build with --save=<file.js>, then compare with --baseline=<file.js>'
);
const prior = values.rectangles
  ? await bundle(values.prior)
  : values.baseline
  ? await readFile(values.baseline, 'utf-8')
  : next;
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
  scene: values.nested ? 'nested' : values.rectangles ? 'rectangles' : 'grid',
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
    if (forced) {
      await page.addInitScript(installBatchProbe, !!commands);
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
      async ({ count, edits, warm, mode, measure, rectangles, nested }) => {
        const canvas = document.querySelector('canvas');
        let n = 0;
        if (mode) native.configure2DBatching(mode);
        // Step 0 is mount. No diagnostics polling inside the timed loop.
        if (measure) window.gridStep = () => n / edits;
        const rows = count === 2400 ? 40 : 12,
          cols = count / rows;
        let values = rectangles ? undefined : Array(count).fill(0);
        const grid = rectangles
          ? native.createRectangles(canvas, count, nested)
          : native.createNativeGrid(canvas, { cache: true, direct: true, rows, cols });
        const first = grid.render(values);
        if (first.paints !== (rectangles ? 1 : rows + count)) throw Error('wrong mount count');
        const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
        window.run = async (steps) => {
          const times = [],
            pacing = [];
          let prev = await raf();
          for (let i = 0; i < steps; i++) {
            if (rectangles) n += edits;
            else {
              values = values.slice();
              for (let j = 0; j < edits; j++) values[(n++ * 73) % count]++;
            }
            const start = performance.now(),
              out = grid.render(values);
            times.push(performance.now() - start);
            if (rectangles ? out.paints !== 1 : out.direct !== edits || out.paints !== edits)
              throw Error('wrong update count');
            const current = await raf();
            pacing.push(current - prev);
            prev = current;
          }
          return { times, pacing };
        };
        const warmup = await window.run(warm);
        return { mount: first.renderMs, before: window.snapshot?.(), warmup: measure ? warmup : undefined };
      },
      {
        count,
        edits,
        warm: args.warm,
        mode,
        measure: !!forced,
        rectangles: values.rectangles,
        nested: values.nested,
      }
    );
    const start = await metrics(cdp);
    // Observe one update per animation frame, as in the live arena.
    const samples = await page.evaluate((n) => window.run(n), args.steps);
    const end = await metrics(cdp);
    let diagnostics;
    if (forced) {
      const { after, firstGlStep } = await page.evaluate(() => ({
        after: window.snapshot(),
        firstGlStep: window.firstGlStep,
      }));
      const measured = Object.fromEntries(
        Object.keys(after).map((k) => [k, after[k] === null ? null : after[k] - initial.before[k]])
      );
      const { times: warmTimes, pacing: warmPacing } = initial.warmup;
      diagnostics = {
        firstGlStep,
        coldMs: warmTimes[0],
        warmMax: Math.max(...warmTimes),
        warmTimes,
        warmPacing,
        measured,
      };
      if (mode === forced && count >= 2400 && edits === count) {
        assert(
          measured.calls > 0 && (mode === 'native' || measured.batches > 0),
          'Forced WebGL did not batch the full grid'
        );
        if (mode === 'native') {
          assert(
            measured.commands > 0 && measured.commandDraws > 0 && measured.commandDraws <= measured.calls,
            'Forced native mode did not submit WebGL commands for the full grid'
          );
        }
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
const modes = forced ? ['prior', 'auto', forced] : ['prior', 'next'];
const orders = forced
  ? batchOrders(forced)
  : [
      ['prior', 'next'],
      ['next', 'prior'],
    ];
try {
  if (forced || values.angle) {
    data.graphics = await graphics(browser, flags);
    console.log(data.graphics);
    if (forced) assert(data.graphics.renderer, 'WebGL 2 unavailable on this browser');
  }
  if (forced) {
    data.baseline = values.rectangles ? 'source' : values.baseline ? 'saved' : 'canvas';
    data.orders = orders;
    console.log('Columns:', modes.join(' '), '(prior = ' + data.baseline + ')');
  }
  for (const [count, edits] of configs) {
    const spec = values.rectangles ? count + ' rects' : count + '/' + edits;
    const results = [];
    for (let r = 0; r < args.rounds; r++) {
      const pair = { count, edits, r, order: r % orders.length };
      for (const key of orders[pair.order]) {
        const mode = key === 'prior' ? (data.baseline === 'canvas' ? 'canvas' : undefined) : key;
        pair[key] = await run(key === 'prior' ? prior : next, count, edits, forced ? mode : undefined);
      }
      for (const key of modes.slice(1))
        assert.equal(pair.prior.digest, pair[key].digest, `${spec} round ${r + 1}: ${key} pixels differ`);
      results.push(pair);
      data.records.push(pair);
    }
    const fields = forced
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
          'commands',
          'commandDraws',
          'fallbacks',
        ]
      : ['mount', 'median', 'mean', 'cpu'];
    for (const key of fields) {
      // Counters cover only the timed steps. Report per-update counts and
      // the pooled fraction of animation frame intervals longer than 25 ms.
      const numbers = modes.map((mode) => {
        const samples = results.map((r) => r[mode]);
        if (key === 'over25') return samples.reduce((sum, s) => sum + s.over25, 0) / samples.length;
        if (samples.some((s) => s.measured?.[key] === null)) return null;
        return median(samples.map((s) => s[key] ?? s.measured[key] / args.steps));
      });
      const [a, b] = numbers;
      const suffix = forced ? [] : [(100 - (100 * b) / a).toFixed(1) + '%'];
      console.log(spec, key, ...numbers.map((x) => (x === null ? 'n/a' : x.toFixed(3))), ...suffix);
    }
    if (values.out) await writeFile(values.out, JSON.stringify(data));
  }
} finally {
  await browser.close();
}
