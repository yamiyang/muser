// Run after npm run setup. Freeze the mot() entry on the baseline checkout:
// node packages/native/test/painter-cold.cjs --save=/tmp/master.js
// Then compare in the candidate checkout (use only a trusted local baseline):
// node packages/native/test/painter-cold.cjs --baseline=/tmp/master.js --rounds=36 --angle=metal --out=/tmp/cold.json
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { writeFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { createRequire } = require('node:module');
const { cpus } = require('node:os');
const { resolve } = require('node:path');
const { parseArgs } = require('node:util');
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright');
const { bundle, median } = require('./painter-arena.cjs');

const dir = resolve(__dirname, '../../../examples/react/bench');
const fromReact = createRequire(resolve(dir, 'trends.mjs'));
const { values } = parseArgs({
  options: {
    save: { type: 'string' },
    baseline: { type: 'string' },
    rounds: { type: 'string', default: '12' },
    angle: { type: 'string' },
    out: { type: 'string' },
  },
});
const rounds = Number(values.rounds);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100);
const hash = (script) => createHash('sha256').update(script).digest('hex');

// Same production memoized tiles and inline dimensions as the isolated DOM
// baseline in examples/react/bench/trends.mjs. Record its hash for comparison.
async function domBundle() {
  const result = await fromReact('esbuild').build({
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
            path: fromReact.resolve(path),
            sideEffects: false,
          }));
        },
      },
    ],
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    format: 'iife',
    globalName: 'dom',
    jsx: 'automatic',
    target: 'es2020',
    supported: { 'class-field': true },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(Object.values(result.metafile.outputs)[0].inputs);
  assert(inputs.some((s) => s.endsWith('Compare.tsx')));
  assert(inputs.some((s) => /node_modules\/react-dom\//.test(s)));
  assert(!inputs.some((s) => s.endsWith('/render/webgl.js')));
  return result.outputFiles[0].text;
}

// Each page mounts exactly one renderer. No app, font or Canvas calls precede
// entry. The first synchronous app.render includes the full painter pass.
function boot() {
  const { mode, size, rows, cols } = window.config;
  const host = document.getElementById('root');
  performance.mark('entry');
  const initial = Array(size).fill(0);
  const commit = () => performance.mark('commit');
  if (mode === 'dom') {
    const render = dom.create(host, size);
    const submit = (state) =>
      new Promise((done) =>
        render(state, () => {
          host.getBoundingClientRect();
          done();
        })
      );
    submit(initial).then(commit);
    window.grid = { initial, submit };
  } else {
    const board = arena.createNativeGrid(host, { rows, cols, cache: true, direct: true });
    const first = board.render(initial);
    commit();
    window.grid = { initial, board, first, submit: (state) => board.render(state) };
  }
}

// No readback or additional work on the grid until the browser has reported FCP.
async function audit() {
  const { mode, rows, cols, size } = window.config;
  const host = document.getElementById('root');
  const { initial, board, submit, first } = window.grid;
  const width = cols * 30;
  const height = rows * 26;
  const rect = host.getBoundingClientRect();
  if (rect.width !== width || rect.height !== height || rect.left || rect.top) throw Error('Grid bounds');
  const hashes = [];
  let state = initial;
  let draws = size;
  for (const count of [null, 0, size / 10, size]) {
    let result = first;
    if (count !== null) {
      state = state.slice();
      for (let i = 0; i < count; i++) state[(i * 73) % size]++;
      draws += count;
      result = await submit(state);
    }
    if (mode === 'dom') {
      const spans = host.querySelectorAll('span');
      if (spans.length !== size) throw Error('Tile count');
      const rgb = (hex) =>
        'rgb(' +
        hex
          .slice(1)
          .match(/../g)
          .map((s) => parseInt(s, 16))
          .join(', ') +
        ')';
      for (let i = 0; i < size; i++) {
        const node = spans[i];
        const tile = dom.raceTile(i, state[i], cols, rows);
        const style = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        if (
          box.x !== (i % cols) * 30 ||
          box.y !== Math.floor(i / cols) * 26 ||
          box.width !== 28 ||
          box.height !== 24 ||
          node.textContent !== tile.value ||
          style.backgroundColor !== rgb(tile.backgroundColor) ||
          style.color !== rgb(tile.color)
        )
          throw Error('Wrong DOM cell ' + i);
      }
      continue;
    }
    if (mode === 'element') {
      if (result.paints !== (count ?? size + rows)) throw Error('Element painter count');
    } else {
      const stats = board.stats();
      if (stats.draws !== draws || stats.layouts !== 1 || stats.renders !== 1)
        throw Error('Unexpected component work ' + JSON.stringify(stats));
    }
    if (host.width !== width || host.height !== height) throw Error('Backing size');
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(host, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const digest = await crypto.subtle.digest('SHA-256', pixels);
    const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
    if (count === 0) {
      if (hash !== hashes[0]) throw Error('No-op changed pixels');
    } else {
      if (hashes.includes(hash)) throw Error('State change missing from pixels');
      hashes.push(hash);
    }
  }
  return hashes;
}

async function trial(browser, origin, mode, size, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(origin + '/' + mode + '/' + size);
    assert.deepEqual(errors, []);
    const times = await page.evaluate(async () => {
      if (!crossOriginIsolated) throw Error('Missing cross-origin isolation');
      const fcpMs = await new Promise((done, reject) => {
        const timer = setTimeout(() => reject(Error('Missing FCP')), 10000);
        const observer = new PerformanceObserver((list) => {
          const hit = list.getEntriesByName('first-contentful-paint')[0];
          if (!hit) return;
          observer.disconnect();
          clearTimeout(timer);
          done(hit.startTime);
        });
        observer.observe({ type: 'paint', buffered: true });
      });
      const entryMs = performance.getEntriesByName('entry')[0].startTime;
      const commitMs = performance.getEntriesByName('commit')[0].startTime;
      return { entryMs, commitMs, mountMs: commitMs - entryMs, fcpMs };
    });
    assert(times.mountMs > 0 && times.fcpMs > 0);
    const hashes = await page.evaluate(audit);
    assert.deepEqual(errors, []);
    return { ...times, hashes };
  } finally {
    await page.close();
  }
}

async function run() {
  const current = await bundle('auto');
  if (values.save) {
    writeFileSync(values.save, current, { flag: 'wx' });
    console.log(values.save, hash(current));
    return;
  }
  const { gridSize } = await import('../../../examples/react/bench/trial.mjs');
  const scripts = { dom: await domBundle(), element: await bundle('element') };
  if (values.baseline) scripts.prior = await bundle('prior', values.baseline);
  scripts.mot = current;
  const modes = Object.keys(scripts);
  const args = values.angle ? ['--enable-gpu', '--use-angle=' + values.angle] : [];
  const files = new Map();
  const sizes = [240, 2400];
  const results = {
    cpu: cpus()[0].model,
    react: fromReact('react/package.json').version,
    args,
    rounds,
    unit: 'ms',
    modes,
    scripts: {},
    trials: [],
    summary: [],
  };
  for (const [mode, code] of Object.entries(scripts)) {
    const payload = gzipSync(code + '\n;(' + boot.toString() + ')();');
    results.scripts[mode] = { sha256: hash(code), gzipBytes: payload.length };
    files.set('/' + mode + '.js', ['text/javascript', payload]);
    for (const size of sizes) {
      const { rows, columns: cols } = gridSize(size);
      const tag = mode === 'dom' ? 'div' : 'canvas';
      const config = JSON.stringify({ mode, size, rows, cols });
      const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;overflow:hidden">
        <${tag} id="root" style="display:block"></${tag}>
        <script>window.config=${config}</script><script src="/${mode}.js"></script>`;
      files.set('/' + mode + '/' + size, ['text/html', gzipSync(html)]);
    }
  }
  const server = createServer((req, res) => {
    const file = files.get(req.url);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': file[0],
      'Content-Encoding': 'gzip',
      'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    res.end(file[1]);
  });
  const browser = await chromium.launch({ args });
  try {
    results.browser = browser.version();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const references = new Map();
    for (let round = 0; round < rounds; round++) {
      for (const size of round % 2 ? sizes.slice().reverse() : sizes) {
        const { rows, columns } = gridSize(size);
        const viewport = { width: columns * 30, height: rows * 26 };
        const start = (round + sizes.indexOf(size)) % modes.length;
        const order = modes.slice(start).concat(modes.slice(0, start));
        if (Math.floor(round / modes.length) % 2) order.reverse();
        for (const mode of order) {
          try {
            const sample = await trial(browser, origin, mode, size, viewport);
            if (mode !== 'dom') {
              if (!references.has(size)) references.set(size, sample.hashes);
              assert.deepEqual(sample.hashes, references.get(size), 'Initial or updated RGBA mismatch');
            }
            results.trials.push({ round, size, mode, ...sample });
          } catch (error) {
            throw Error(mode + ' ' + size + ' round ' + (round + 1), { cause: error });
          }
        }
      }
    }
    for (const size of sizes)
      for (const mode of modes) {
        const samples = results.trials.filter((r) => r.size === size && r.mode === mode);
        const row = { size, mode };
        for (const key of ['entryMs', 'mountMs', 'commitMs', 'fcpMs'])
          row[key] = +median(samples.map((sample) => sample[key])).toFixed(3);
        results.summary.push(row);
      }
    console.table(results.summary);
    if (values.out) writeFileSync(values.out, JSON.stringify(results, null, 2) + '\n');
  } finally {
    server.close();
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
