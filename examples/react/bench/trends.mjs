// Compare production builds of the same live grid. Save trusted Motmot snapshots
// with arena.mjs --save=before.js (add --native if available) in each older checkout, then run
// node bench/trends.mjs --baseline=before=before.js --direct --angle=metal --out=trends.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { batchEntry, graphics, graphicsFlags, installBatchProbe } from './graphics.mjs';
import { gridSize } from './trial.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { values } = parseArgs({
  options: {
    baseline: { type: 'string', multiple: true, default: [] },
    direct: { type: 'boolean' },
    size: { type: 'string' },
    tiles: { type: 'string' },
    rounds: { type: 'string' },
    'first-rounds': { type: 'string' },
    warmup: { type: 'string', default: '16' },
    steps: { type: 'string', default: '30' },
    angle: { type: 'string' },
    out: { type: 'string' },
  },
});
function integer(value, min, max) {
  const n = Number(value);
  assert(Number.isInteger(n) && n >= min && n <= max, 'Expected an integer from ' + min + ' to ' + max);
  return n;
}
const sizes = values.size === undefined ? [240, 2400] : [Number(values.size)];
sizes.forEach(gridSize);
const cases = sizes.flatMap((size) => {
  const edits = values.tiles === undefined ? [size / 10, size] : [integer(values.tiles, 1, size)];
  return edits.map((tiles) => ({ size, tiles }));
});
const warmup = integer(values.warmup, 0, 1000);
const steps = integer(values.steps, 1, 1000);
const hash = (code) => createHash('sha256').update(code).digest('hex');

// Import the real Grid and memoized Tile from the app. Keep the optional
// Canvas adapter and the unused NativeGrid dependencies out of React's FCP.
const domEntry = {
  stdin: {
    resolveDir: dir,
    loader: 'jsx',
    contents: `
      import { Grid } from '../Compare';
      import { createRoot } from 'react-dom/client';
      export { raceTile } from '../RaceTile';
      export function create(host, size) {
        const root = createRoot(host);
        return (values, commit) => root.render(<Grid size={size} values={values} commit={commit} />);
      }`,
  },
  external: ['./CanvasAdapter'],
  loader: { '.css': 'empty' },
  plugins: [
    {
      name: 'drop-unused-canvas-imports',
      setup(b) {
        b.onResolve({ filter: /^motmot(\/core|-text)$/ }, ({ path }) => ({
          path: require.resolve(path),
          sideEffects: false,
        }));
      },
    },
  ],
};
async function compile(dom) {
  const result = await build({
    ...(dom ? domEntry : batchEntry(dir)),
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    format: 'iife',
    globalName: dom ? 'dom' : 'native',
    jsx: 'automatic',
    target: 'es2020',
    supported: { 'class-field': true },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
  assert.equal(
    inputs.some((s) => /node_modules\/react-dom\//.test(s)),
    dom
  );
  assert.equal(
    inputs.some((s) => s.endsWith('Compare.tsx')),
    dom
  );
  assert.equal(
    inputs.some((s) => s.endsWith('dist/render/webgl.js') || s.endsWith('dist/esm/render/webgl.js')),
    !dom
  );
  return result.outputFiles[0].text;
}
const sources = new Map([['dom', await compile(true)]]);
for (const arg of values.baseline) {
  const split = arg.indexOf('=');
  const id = arg.slice(0, split);
  assert(split > 0 && /^[a-z0-9][a-z0-9_.-]*$/i.test(id), 'Use --baseline=label=path/to/saved.js');
  assert(!sources.has(id) && !['auto', 'direct'].includes(id), 'Duplicate or reserved label ' + id);
  sources.set(id, await readFile(arg.slice(split + 1), 'utf8'));
}
sources.set('auto', await compile(false));
if (values.direct) sources.set('direct', sources.get('auto'));
const modes = [...sources.keys()];
const rounds = integer(values.rounds ?? modes.length, 1, 100);
const firstRounds = integer(values['first-rounds'] ?? rounds, 1, 100);

// This function runs inside a fresh, single-renderer document. The data
// generation and assertions stay outside both renderers' wall-clock timers.
function boot() {
  const { size, rows, cols, mode } = window.config;
  const host = document.getElementById('root');
  const isDom = mode === 'dom';
  performance.mark('entry');
  let values = Array(size).fill(0);
  let step = 0;
  window.gridStep = () => step;
  const commit = () => performance.mark('commit');
  let submit;
  if (isDom) {
    const render = dom.create(host, size);
    submit = () =>
      new Promise((done) => {
        const start = performance.now();
        render(values, () => {
          host.getBoundingClientRect();
          done(performance.now() - start);
        });
      });
    submit().then(commit);
  } else {
    if (mode === 'direct' || mode === 'auto') native.configure2DBatching(mode);
    const grid = native.createNativeGrid(host, { rows, cols, cache: true, direct: true });
    if (grid.render(values).paints !== rows + size) throw Error('Incomplete mount');
    commit();
    submit = (tiles) => {
      const start = performance.now();
      const result = grid.render(values);
      const duration = performance.now() - start;
      if (result.paints !== tiles || result.direct !== tiles) throw Error('Unexpected direct/paint count');
      return duration;
    };
  }

  const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
  window.run = async (n, tiles) => {
    const times = [],
      pacing = [];
    let prev = await raf();
    for (let i = 0; i < n; i++) {
      values = values.slice();
      for (let j = 0; j < tiles; j++) values[((step * tiles + j) * 73) % size]++;
      step++;
      times.push(await submit(tiles));
      const now = await raf();
      pacing.push(now - prev);
      prev = now;
    }
    return { times, pacing };
  };
  window.counters = () => {
    if (isDom) return null;
    // Old snapshots may predate individual diagnostics. Preserve missing
    // values, and always measure actual browser submissions independently.
    const stats = native.get2DBatchStats?.(host);
    const numbers = Object.entries(stats ?? {}).filter(([, v]) => Number.isFinite(v));
    return { ...Object.fromEntries(numbers), calls: window.snapshot().calls };
  };
  window.verify = async () => {
    const width = cols * 30,
      height = rows * 26;
    const box = host.getBoundingClientRect();
    if (box.width !== width || box.height !== height || box.left || box.top)
      throw Error('Incorrect grid bounds');
    const cells = host.querySelectorAll('span');
    let rgba;
    if (isDom) {
      if (cells.length !== size) throw Error('Missing DOM cells');
    } else {
      if (host.width !== width || host.height !== height) throw Error('Wrong backing dimensions');
      // The actual root may be either WebGL2 or 2D. Only the scratch
      // canvas is read back and only after the last measured frame.
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(host, 0, 0);
      rgba = ctx.getImageData(0, 0, width, height).data;
    }
    const rgb = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    };
    for (let i = 0; i < size; i++) {
      const x = (i % cols) * 30,
        y = Math.floor(i / cols) * 26;
      const expected = (isDom ? dom : native).raceTile(i, values[i], cols, rows);
      const bg = rgb(expected.backgroundColor);
      if (isDom) {
        const cell = cells[i],
          r = cell.getBoundingClientRect();
        const style = getComputedStyle(cell);
        if (
          r.x !== x ||
          r.y !== y ||
          r.width !== 28 ||
          r.height !== 24 ||
          cell.textContent !== expected.value ||
          style.backgroundColor !== 'rgb(' + bg.join(', ') + ')' ||
          style.color !== 'rgb(' + rgb(expected.color).join(', ') + ')'
        )
          throw Error('Incorrect DOM tile ' + i);
      } else {
        const offset = ((y + 5) * width + x + 5) * 4;
        if (rgba[offset + 3] !== 255 || bg.some((v, k) => rgba[offset + k] !== v))
          throw Error('Incorrect Canvas tile ' + i);
      }
    }
    if (isDom) return null;
    const digest = await crypto.subtle.digest('SHA-256', rgba);
    return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  };
}

const files = new Map();
const scripts = {};
for (const [mode, code] of sources) {
  const js = gzipSync(code + '\n;(' + boot.toString() + ')();');
  scripts[mode] = { sha256: hash(code), gzipBytes: js.length };
  files.set('/' + mode + '.js', ['text/javascript', js]);
  for (const size of sizes) {
    const { rows, columns: cols } = gridSize(size);
    const tag = mode === 'dom' ? 'div' : 'canvas';
    const config = JSON.stringify({ size, rows, cols, mode });
    const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;overflow:hidden">
      <${tag} id="root" style="display:block"></${tag}>
      <script>window.config=${config}</script><script src="/${mode}.js"></script>`;
    files.set('/' + mode + '/' + size, ['text/html', gzipSync(html)]);
  }
}
const server = createServer((req, res) => {
  const item = files.get(req.url);
  if (!item) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': item[0],
    'Content-Encoding': 'gzip',
    'Cache-Control': 'no-store',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  });
  res.end(item[1]);
});
const cpuTime = async (cdp) =>
  (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000;
const median = (items) => {
  const a = [...items].sort((x, y) => x - y);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
const p95 = (items) => [...items].sort((x, y) => x - y)[Math.ceil(items.length * 0.95) - 1];

async function measure(browser, mode, size, tiles) {
  const { rows, columns } = gridSize(size);
  const viewport = { width: columns * 30, height: rows * 26 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let timeout;
  try {
    await page.addInitScript(installBatchProbe, true);
    await page.goto('http://127.0.0.1:' + server.address().port + '/' + mode + '/' + size);
    assert.deepEqual(errors, []);
    const first = await page.evaluate(async () => {
      if (!crossOriginIsolated) throw Error('Expected an isolated document');
      const fcpMs = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No grid FCP')), 5000);
        const observer = new PerformanceObserver((list) => {
          const hit = list.getEntriesByName('first-contentful-paint')[0];
          if (!hit) return;
          observer.disconnect();
          clearTimeout(timer);
          resolve(hit.startTime);
        });
        observer.observe({ type: 'paint', buffered: true });
      });
      const entryMs = performance.getEntriesByName('entry')[0].startTime;
      const commitMs = performance.getEntriesByName('commit')[0].startTime;
      return { entryMs, commitMs, mountMs: commitMs - entryMs, fcpMs, counters: window.counters() };
    });
    assert(first.fcpMs > 0 && first.mountMs >= 0);
    let stats = first;
    if (tiles) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      const stalled = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Update timed out')), 30000 + 100 * (warmup + steps));
      });
      const run = (n) =>
        Promise.race([stalled, page.evaluate(([n, tiles]) => window.run(n, tiles), [n, tiles])]);
      const warm = await run(warmup);
      const before = await page.evaluate(() => window.counters());
      const start = await cpuTime(cdp);
      const { times, pacing } = await run(steps);
      const cpuMs = ((await cpuTime(cdp)) - start) / steps;
      const { after, firstGlStep } = await page.evaluate(() => ({
        after: window.counters(),
        firstGlStep: window.firstGlStep,
      }));
      const counters =
        after && Object.fromEntries(Object.keys(after).map((key) => [key, after[key] - before[key]]));
      if (mode === 'direct' && tiles === 2400)
        assert(
          counters.directDraws > 0 && counters.directDraws <= counters.calls,
          'No confirmed direct WebGL2 draws in the measured full-grid updates'
        );
      stats = {
        first,
        warm,
        before,
        firstGlStep,
        times,
        pacing,
        cpuMs,
        counters,
        medianMs: median(times),
        p95Ms: p95(times),
        frameMs: median(pacing),
        frameP95Ms: p95(pacing),
        over25: (100 * pacing.filter((v) => v > 25).length) / steps,
      };
    }
    const pixels = await page.evaluate(() => window.verify());
    assert.deepEqual(errors, []);
    return { ...stats, pixels };
  } finally {
    clearTimeout(timeout);
    await page.close();
  }
}

const flags = graphicsFlags(values.angle);
const browser = await chromium.launch({ args: flags });
const data = {
  schema: 1,
  version: require('motmot/package.json').version,
  recordedAt: new Date().toISOString(),
  cpu: cpus()[0].model,
  browser: browser.version(),
  react: require('react/package.json').version,
  scripts,
  modes,
  rounds,
  firstRounds,
  warmup,
  steps,
  cases,
  summary: { first: [], updates: [] },
  trials: [],
};
async function series(workloads, count, section) {
  const checks = new Map();
  for (let r = 0; r < count; r++) {
    const order = [...workloads];
    if (r % 2) order.reverse();
    for (const { size, tiles } of order) {
      // Cycle every build through every position. Reverse on the next cycle.
      const at = (r + workloads.findIndex((c) => c.size === size && c.tiles === tiles)) % modes.length;
      const sequence = [...modes.slice(at), ...modes.slice(0, at)];
      if (Math.floor(r / modes.length) % 2) sequence.reverse();
      const samples = {};
      for (const mode of sequence) {
        try {
          const sample = await measure(browser, mode, size, tiles);
          samples[mode] = sample;
          if (mode === 'dom') continue;
          const key = [size, tiles].join('/');
          if (!checks.has(key)) checks.set(key, sample.pixels);
          assert.equal(sample.pixels, checks.get(key), 'Motmot RGBA pixels differ');
        } catch (error) {
          throw new Error(`${mode} ${size}/${tiles ?? 'first'} round ${r + 1}: ${error.message}`, {
            cause: error,
          });
        }
      }
      data.trials.push({ section, size, tiles, round: r, order: sequence, samples });
    }
    console.log(section, r + 1, '/', count);
  }
  for (const { size, tiles } of workloads) {
    const trials = data.trials.filter((t) => t.size === size && t.tiles === tiles);
    for (const mode of modes) {
      const samples = trials.map((t) => t.samples[mode]);
      const row = tiles ? { mode, size, tiles } : { mode, size };
      const fields = tiles ? ['medianMs', 'p95Ms', 'cpuMs', 'frameMs', 'frameP95Ms'] : ['mountMs', 'fcpMs'];
      for (const key of fields) row[key] = +median(samples.map((s) => s[key])).toFixed(4);
      if (tiles) row.over25 = +(samples.reduce((sum, s) => sum + s.over25, 0) / count).toFixed(3);
      else row.fcpP95Ms = +p95(samples.map((s) => s.fcpMs)).toFixed(3);
      for (const key of Object.keys(samples[0].counters ?? {})) {
        const total = samples.reduce((sum, s) => sum + s.counters[key], 0);
        row[key] = +(total / count / (tiles ? steps : 1)).toFixed(4);
      }
      data.summary[section].push(row);
    }
  }
  console.table(data.summary[section]);
}
try {
  data.graphics = await graphics(browser, flags);
  console.log(data.graphics);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await series(
    sizes.map((size) => ({ size })),
    firstRounds,
    'first'
  );
  await series(cases, rounds, 'updates');
  if (values.out) await writeFile(values.out, JSON.stringify(data, null, 2) + '\n');
} finally {
  server.close();
  await browser.close();
}
