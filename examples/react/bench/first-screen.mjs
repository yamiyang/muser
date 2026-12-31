// Each fresh document has exactly one contentful element tree, the static live grid.
// A navigation FCP on the regular comparison page would also count its heading.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cpus } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { batchEntry, batchOrders, graphics, graphicsFlags, installBatchProbe } from './graphics.mjs';
import { gridSize } from './trial.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    baseline: { type: 'string' },
    native: { type: 'boolean' },
    angle: { type: 'string' },
    rounds: { type: 'string' },
    size: { type: 'string' },
    out: { type: 'string' },
  },
});
assert(!values.native || values.baseline, '--native requires a frozen --baseline=<file.js>');
const rounds = Number(values.rounds ?? 12);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100, 'Expected 1 to 100 rounds');
const sizes = values.size === undefined ? [240, 2400] : [Number(values.size)];
sizes.forEach(gridSize);
const hash = (v) => createHash('sha256').update(v).digest('hex');

async function compile(file, globalName) {
  const built = await build({
    ...(file ? { entryPoints: [resolve(dir, file)] } : batchEntry(dir)),
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    format: 'iife',
    globalName,
    jsx: 'automatic',
    target: 'es2020',
    supported: { 'class-field': true },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(built.metafile.inputs);
  const dom = globalName === 'dom';
  assert.equal(
    inputs.some((file) => /node_modules\/react-dom\//.test(file)),
    dom
  );
  assert.equal(
    inputs.some((file) => file.endsWith('NativeGrid.ts')),
    !dom
  );
  return built.outputFiles[0].text;
}

// Use the public arena API for both the saved and current pure builds.
function boot() {
  const { size, rows, cols, mode } = window.config;
  performance.mark('entry');
  const host = document.getElementById('root');
  const values = Array(size).fill(0);
  const commit = () => {
    performance.mark('commit');
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        performance.mark('afterFrame');
        channel.port1.close();
        channel.port2.close();
      };
      channel.port2.postMessage(0);
    });
  };
  if (mode === 'dom') dom.mount(host, values, commit);
  else {
    if (mode === 'auto' || mode === 'native') native.configure2DBatching(mode);
    const grid = native.createNativeGrid(host, { rows, cols, cache: true, direct: true });
    const first = grid.render(values);
    if (first.paints !== rows + size) throw Error('Incomplete grid');
    commit();
  }
}

const sources = {};
if (values.native) {
  // Keep the same script for both new modes. Only the policy changes.
  sources.prior = await readFile(values.baseline, 'utf8');
  sources.auto = await compile(null, 'native');
  sources.native = sources.auto;
} else {
  sources.dom = await compile('first-dom.jsx', 'dom');
  sources.pure = await compile('../NativeGrid.ts', 'native');
  if (values.baseline) sources.baseline = await readFile(values.baseline, 'utf8');
}
const files = new Map();
const scripts = {};
for (const [mode, code] of Object.entries(sources)) {
  const js = gzipSync(code + '\n;(' + boot.toString() + ')();');
  scripts[mode] = { sha256: hash(code), gzipBytes: js.length };
  files.set('/' + mode + '.js', ['text/javascript', js]);
  for (const size of sizes) {
    const { rows, columns: cols } = gridSize(size);
    const config = JSON.stringify({ size, rows, cols, mode });
    const tag = mode === 'dom' ? 'div' : 'canvas';
    const html =
      '<!doctype html><meta charset="utf-8"><body style="margin:0;overflow:hidden">' +
      '<' +
      tag +
      ' id="root" style="display:block"></' +
      tag +
      '>' +
      '<script>window.config=' +
      config +
      '</script><script src="/' +
      mode +
      '.js"></script>';
    files.set('/' + mode + '/' + size, ['text/html', gzipSync(html)]);
  }
}
const server = createServer((req, res) => {
  const item = files.get(req.url);
  if (!item) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': item[0], 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store' });
  res.end(item[1]);
});
async function measure(browser, mode, size) {
  const { columns, rows } = gridSize(size);
  const viewport = { width: columns * 30, height: rows * 26 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    if (values.native) await page.addInitScript(installBatchProbe, true);
    await page.goto('http://127.0.0.1:' + server.address().port + '/' + mode + '/' + size);
    const stats = await page.evaluate(async () => {
      const [fcp, after] = await Promise.all(
        ['paint', 'mark'].map(
          (type) =>
            new Promise((resolve, reject) => {
              const key = type === 'paint' ? 'first-contentful-paint' : 'afterFrame';
              const timeout = setTimeout(() => reject(Error('No ' + key)), 5000);
              const observer = new PerformanceObserver((list) => {
                const hit = list.getEntriesByName(key)[0];
                if (!hit) return;
                clearTimeout(timeout);
                observer.disconnect();
                resolve(hit.startTime);
              });
              observer.observe({ type, buffered: true });
            })
        )
      );
      const entry = performance.getEntriesByName('entry')[0].startTime;
      const commit = performance.getEntriesByName('commit')[0].startTime;
      return {
        entryMs: entry,
        mountMs: commit - entry,
        commitMs: commit,
        fcpMs: fcp,
        frameMs: Math.max(after, fcp),
      };
    });
    assert.deepEqual(errors, []);
    assert(stats.fcpMs > 0 && stats.commitMs >= stats.entryMs && stats.frameMs >= stats.commitMs);
    // Check dimensions and every visible tile after collecting timings.
    await page.evaluate(
      ({ size, columns, viewport }) => {
        const root = document.getElementById('root');
        const { width, height } = root.getBoundingClientRect();
        if (width !== viewport.width || height !== viewport.height) throw Error('Wrong grid geometry');
        if (root.tagName === 'CANVAS') {
          const px = root.getContext('2d').getImageData(0, 0, width, height).data;
          for (let i = 0; i < size; ++i) {
            const offset = (Math.floor(i / columns) * 26 + 5) * width + (i % columns) * 30 + 5;
            if (!px[offset * 4 + 3]) throw Error('Missing Canvas tile ' + i);
          }
        } else {
          const cells = root.querySelectorAll('span');
          if (cells.length !== size) throw Error('Wrong DOM tile count');
          cells.forEach((c, i) => {
            const r = c.getBoundingClientRect();
            if (
              r.x !== (i % columns) * 30 ||
              r.y !== Math.floor(i / columns) * 26 ||
              r.width !== 28 ||
              r.height !== 24 ||
              c.textContent !== String(i % 100).padStart(2, '0')
            )
              throw Error('Wrong DOM tile ' + i);
          });
        }
      },
      { size, columns, viewport }
    );
    const measured = values.native ? await page.evaluate(() => window.snapshot()) : undefined;
    return { ...stats, measured, image: hash(await page.screenshot()) };
  } finally {
    await page.close();
  }
}

const order = values.native
  ? batchOrders('native')
  : values.baseline
  ? [
      ['dom', 'pure', 'baseline'],
      ['baseline', 'pure', 'dom'],
      ['pure', 'baseline', 'dom'],
      ['dom', 'baseline', 'pure'],
      ['baseline', 'dom', 'pure'],
      ['pure', 'dom', 'baseline'],
    ]
  : [
      ['dom', 'pure'],
      ['pure', 'dom'],
    ];
const trials = [],
  summary = [];
const flags = graphicsFlags(values.angle);
const browser = await chromium.launch({ args: flags });
try {
  const backend = values.angle || values.native ? await graphics(browser, flags) : undefined;
  if (backend) console.log(backend);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (let round = 0; round < rounds; round++) {
    for (const size of round % 2 ? sizes.slice().reverse() : sizes) {
      const modes = order[round % order.length];
      const samples = {};
      for (const mode of modes) samples[mode] = await measure(browser, mode, size);
      if (samples.baseline)
        assert.equal(samples.baseline.image, samples.pure.image, 'Motmot first frames differ');
      if (values.native) {
        for (const mode of ['auto', 'native'])
          assert.equal(samples.prior.image, samples[mode].image, `${mode} first frame differs from prior`);
      }
      trials.push({ size, round, modes, samples });
    }
  }
  for (const size of sizes)
    for (const mode of Object.keys(sources)) {
      const runs = trials.filter((t) => t.size === size).map((t) => t.samples[mode]);
      assert.equal(new Set(runs.map((x) => x.image)).size, 1, 'Unstable first frame');
      const row = { size, mode };
      for (const metric of ['entryMs', 'mountMs', 'commitMs', 'fcpMs', 'frameMs']) {
        const sorted = runs.map((s) => s[metric]).sort((a, b) => a - b);
        row[metric] = +((sorted[(rounds - 1) >> 1] + sorted[rounds >> 1]) / 2).toFixed(3);
      }
      row.fcpP95Ms = +runs
        .map((r) => r.fcpMs)
        .sort((a, b) => a - b)
        [Math.ceil(0.95 * rounds) - 1].toFixed(3);
      if (values.native) {
        for (const key of ['calls', 'commands', 'commandDraws', 'uploads']) {
          const counts = runs.map((run) => run.measured[key]);
          row[key] = counts.includes(null) ? null : counts.reduce((sum, n) => sum + n, 0) / rounds;
        }
      }
      summary.push(row);
    }
  console.table(summary);
  console.log(
    'Timing medians except fcpP95Ms. FCP counts only grid content. frameMs estimates a rendering opportunity.'
  );
  if (values.native) console.log('Draw and upload counters are means per initial frame.');
  if (values.out)
    await writeFile(
      values.out,
      JSON.stringify(
        {
          cpu: cpus()[0].model,
          browser: browser.version(),
          graphics: backend,
          rounds,
          scripts,
          summary,
          trials,
        },
        null,
        2
      ) + '\n'
    );
} finally {
  server.close();
  await browser.close();
}
