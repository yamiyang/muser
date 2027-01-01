// Run after npm run setup. Freeze the component() entry on the baseline checkout:
// node packages/native/test/painter-cold.cjs --save=/tmp/master.js --save-element=/tmp/element.js
// Then compare in the candidate checkout (use only a trusted local baseline):
// node packages/native/test/painter-cold.cjs --baseline=/tmp/master.js --element=/tmp/element.js --rounds=36 --angle=metal --out=/tmp/cold.json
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
    'save-element': { type: 'string' },
    element: { type: 'string' },
    updates: { type: 'string', default: '0' },
    'update-rounds': { type: 'string' },
    warmup: { type: 'string', default: '8' },
    baseline: { type: 'string' },
    rounds: { type: 'string', default: '12' },
    angle: { type: 'string' },
    out: { type: 'string' },
  },
});
function integer(name, min, max) {
  const n = Number(values[name]);
  assert(Number.isInteger(n) && n >= min && n <= max, 'Invalid --' + name);
  return n;
}
const steps = integer('updates', 0, 1000);
const rounds = integer('rounds', steps ? 0 : 1, 100);
const warmup = integer('warmup', 0, 1000);
const p95 = (items) => [...items].sort((a, b) => a - b)[Math.ceil(items.length * 0.95) - 1];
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
async function audit(tiles) {
  const { mode, rows, cols, size } = window.config;
  const host = document.getElementById('root');
  const { initial, board, submit, first } = window.grid;
  const width = cols * 30;
  const height = rows * 26;
  const rect = host.getBoundingClientRect();
  if (rect.width !== width || rect.height !== height || rect.left || rect.top) throw Error('Grid bounds');
  async function verify(state, count, result, draws) {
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
      return;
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
    return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  }
  let state = initial;
  let draws = size;
  if (tiles) {
    // Keep Canvas instrumentation and pixel readback outside the measured loop.
    let result,
      step = 0;
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    function advance() {
      state = state.slice();
      for (let i = 0; i < tiles; i++) state[((step * tiles + i) * 73) % size]++;
      step++;
      draws += tiles;
    }
    window.grid.run = async (n) => {
      const wall = [],
        pacing = [];
      await raf();
      let prev = performance.now();
      for (let j = 0; j < n; j++) {
        advance();
        // One outstanding update. Wait for both the real commit and the next
        // rAF. Scheduling rAF after component() flush would add a second frame.
        const frame = raf();
        const begin = performance.now();
        const work = submit(state);
        result = work?.then ? await work : work;
        wall.push(performance.now() - begin);
        await frame;
        const now = performance.now();
        pacing.push(now - prev);
        prev = now;
        if (mode === 'element' && result.paints !== tiles) throw Error('Element painter count');
      }
      await raf();
      return { wall, pacing };
    };
    window.grid.verify = async () => {
      const hash = await verify(state, tiles, result, draws);
      return { hash, step, stats: board?.stats?.() ?? result };
    };
    // Probe exactly one extra change after measurement and after checking
    // the timed result. Capture counts before the verification copy.
    window.grid.probe = async () => {
      if (!board) return;
      const calls = { clearRect: 0, fill: 0, fillText: 0, drawImage: 0, gpuDraws: 0 };
      function count(context, method, key = method) {
        const proto = context?.prototype;
        const original = proto?.[method];
        if (!original) return;
        proto[method] = function (...args) {
          calls[key]++;
          return original.apply(this, args);
        };
      }
      for (const context of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D])
        for (const key of ['clearRect', 'fill', 'fillText', 'drawImage']) count(context, key);
      for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'])
        count(window.WebGL2RenderingContext, method, 'gpuDraws');
      advance();
      const done = await submit(state);
      const observed = { ...calls };
      const hash = await verify(state, tiles, done, draws);
      return { ...observed, hash, stats: board.stats?.() ?? done };
    };
    return;
  }
  const hashes = [];
  for (const count of [null, 0, size / 10, size]) {
    let result = first;
    if (count !== null) {
      state = state.slice();
      for (let i = 0; i < count; i++) state[(i * 73) % size]++;
      draws += count;
      result = await submit(state);
    }
    const hash = await verify(state, count, result, draws);
    if (mode === 'dom') continue;
    if (count === 0) {
      if (hash !== hashes[0]) throw Error('No-op changed pixels');
    } else {
      if (hashes.includes(hash)) throw Error('State change missing from pixels');
      hashes.push(hash);
    }
  }
  return hashes;
}

// Chrome renderer main-thread task time includes the common state generator,
// script, layout, paint and instrumentation overhead, excluding idle rAF waits.
async function taskTime(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'TaskDuration').value * 1000;
}

async function updateTrial(page, tiles) {
  const cdp = await page.context().newCDPSession(page);
  let timeout;
  try {
    await cdp.send('Performance.enable');
    const stalled = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('Update timed out')), 30000 + 100 * (warmup + steps));
    });
    const run = (n) => Promise.race([stalled, page.evaluate((n) => window.grid.run(n), n)]);
    if (warmup) await run(warmup);
    const before = await page.evaluate(() => window.grid.board?.stats?.());
    const start = await taskTime(cdp);
    const { wall, pacing } = await run(steps);
    const cpuMs = ((await taskTime(cdp)) - start) / steps;
    const { hash, stats, step } = await page.evaluate(() => window.grid.verify());
    assert.equal(step, warmup + steps);
    if (before) assert.equal(stats.draws - before.draws, tiles * steps);
    const probe = await Promise.race([stalled, page.evaluate(() => window.grid.probe())]);
    if (probe) assert.notEqual(hash, probe.hash, 'Probe did not update pixels');
    return {
      tiles,
      hash,
      probe,
      before,
      stats,
      cpuMs,
      wall,
      pacing,
      wallMs: median(wall),
      wallP95Ms: p95(wall),
      frameMs: median(pacing),
      frameP95Ms: p95(pacing),
    };
  } finally {
    clearTimeout(timeout);
    await cdp.detach();
  }
}

async function trial(browser, origin, mode, size, viewport, tiles) {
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
    const hashes = await page.evaluate(audit, tiles);
    const result = tiles ? await updateTrial(page, tiles) : { ...times, hashes };
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

async function run() {
  if (values.save || values['save-element']) {
    for (const [file, mode] of [
      [values.save, 'auto'],
      [values['save-element'], 'element'],
    ]) {
      if (!file) continue;
      const code = await bundle(mode);
      writeFileSync(file, code, { flag: 'wx' });
      console.log(file, hash(code));
    }
    return;
  }
  const { gridSize } = await import('../../../examples/react/bench/trial.mjs');
  const scripts = { dom: await domBundle(), element: await bundle('element', values.element) };
  if (values.baseline) scripts.prior = await bundle('prior', values.baseline);
  scripts.component = await bundle('auto');
  const modes = Object.keys(scripts);
  const updateRounds =
    values['update-rounds'] === undefined ? modes.length : integer('update-rounds', 1, 100);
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
    // Finish all cold pages before creating independent update pages. Each
    // workload rotates every renderer through all positions, in both directions.
    async function series(count, loads, output) {
      const references = new Map();
      for (let round = 0; round < count; round++) {
        for (const { size, tiles } of round % 2 ? loads.slice().reverse() : loads) {
          const { rows, columns } = gridSize(size);
          const viewport = { width: columns * 30, height: rows * 26 };
          const start = (round + sizes.indexOf(size)) % modes.length;
          const order = modes.slice(start).concat(modes.slice(0, start));
          if (Math.floor(round / modes.length) % 2) order.reverse();
          for (const mode of order) {
            try {
              const sample = await trial(browser, origin, mode, size, viewport, tiles);
              if (mode !== 'dom') {
                const key = size + '/' + (tiles || 'cold');
                const pixels = tiles ? [sample.hash, sample.probe.hash] : sample.hashes;
                if (!references.has(key)) references.set(key, pixels);
                assert.deepEqual(pixels, references.get(key), 'Initial or updated RGBA mismatch');
              }
              output.trials.push({ round, size, mode, ...sample });
            } catch (error) {
              throw Error(mode + ' ' + size + '/' + (tiles || 'cold') + ' round ' + (round + 1), {
                cause: error,
              });
            }
          }
        }
      }
      for (const { size, tiles } of loads)
        for (const mode of modes) {
          const samples = output.trials.filter(
            (r) => r.size === size && r.mode === mode && r.tiles === tiles
          );
          assert.equal(samples.length, count);
          const row = tiles ? { size, tiles, mode } : { size, mode };
          const fields = tiles
            ? ['cpuMs', 'wallMs', 'wallP95Ms', 'frameMs', 'frameP95Ms']
            : ['entryMs', 'mountMs', 'commitMs', 'fcpMs'];
          for (const key of fields) row[key] = +median(samples.map((sample) => sample[key])).toFixed(3);
          output.summary.push(row);
        }
      console.table(output.summary);
    }
    if (rounds)
      await series(
        rounds,
        sizes.map((size) => ({ size })),
        results
      );
    if (steps) {
      results.updates = { rounds: updateRounds, warmup, steps, trials: [], summary: [] };
      const loads = sizes.flatMap((size) => [1, size / 10, size].map((tiles) => ({ size, tiles })));
      await series(updateRounds, loads, results.updates);
    }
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
