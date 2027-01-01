// Observe cold compositor output separately from the regular CPU and readback
// trials. An empty canvas, a partial frame or a script mark cannot pass.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { compile } from './build.mjs';

const [, , input, first, last] = process.argv;
const previous = last ? first : undefined;
const output = last ?? first;
if (!output) throw Error('Usage: node bench/compare/first-frame.mjs arena.json [/path/to/before] visible.json');
const arena = JSON.parse(await readFile(input, 'utf8'));
assert(arena.complete && !arena.matched);
if (previous) assert.equal(arena.base, 'mot() snapshot');
else assert(arena.sameModel && !arena.instances && !arena.base);
const { browser, args, backend, rounds, scripts } = arena;
const names = Object.keys(arena.audit);
const modes = [previous ? 'before' : 'three', 'fiber', 'motmot'];
const hash = (data) => createHash('sha256').update(data).digest('hex');
assert(rounds % (modes.length * 2) === 0);
const sources = {};
for (const mode of modes) {
  const script = mode === 'before' ? await compile('snapshot', false, previous) : await compile(mode);
  assert.equal(hash(script), scripts[mode]);
  sources[mode] = script;
}

function pixels(data, width, height) {
  const png = PNG.sync.read(Buffer.from(data, 'base64'));
  assert.equal(png.width, width);
  assert.equal(png.height, height);
  // Match the bottom-up RGBA read from WebGL in the independent pixel audit.
  const digest = createHash('sha256');
  for (let y = height - 1; y >= 0; y--) digest.update(png.data.subarray(y * width * 4, (y + 1) * width * 4));
  return digest.digest('hex');
}

async function mount({ name, script }) {
  const tag = document.createElement('script');
  tag.textContent = script;
  const canvas = document.querySelector('canvas');
  await new Promise(requestAnimationFrame);
  const start = performance.now();
  document.head.appendChild(tag);
  const loaded = performance.now();
  const app = (window.session = await window.arena.mount(canvas, name));
  const submitted = performance.now();
  const gl = canvas.getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    start: performance.timeOrigin + start,
    parse: loaded - start,
    submit: submitted - loaded,
    calls: app.stats.calls,
    triangles: app.stats.triangles,
    gpu: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
  };
}

async function trial(engine, name, mode, round, position) {
  const ref = arena.audit[name].three[0];
  assert.equal(ref.phase, 'mount');
  const width = name === 'fleet' ? 1280 : 960;
  const height = name === 'fleet' ? 900 : 640;
  const page = await engine.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const url = 'http://localhost/arena';
    await page.route(url, (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
        body: '<!doctype html><body style="margin:0"><canvas style="display:block"></canvas><div id="host"></div></body>',
      })
    );
    await page.goto(url);
    await page.context().setOffline(true);
    const cdp = await page.context().newCDPSession(page);
    const frames = [];
    let wake;
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      frames.push({ data, swap: metadata.timestamp * 1000 });
      wake?.();
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    const { start, gpu, ...timing } = await page.evaluate(mount, { name, script: sources[mode] });
    assert.equal(gpu, backend);
    assert.equal(timing.calls, ref.calls);
    assert.equal(timing.triangles, ref.triangles);
    const deadline = Date.now() + 7000;
    const skipped = [];
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0)
        throw Error([name, mode, round, 'no verified compositor frame', ...skipped].join('/'));
      if (!frames.length) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, remaining);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = undefined;
        continue;
      }
      const { data, swap } = frames.shift();
      assert(Number.isFinite(swap));
      if (swap < start) continue;
      const rgba = pixels(data, width, height);
      if (rgba !== ref.hash) {
        skipped.push(rgba);
        continue;
      }
      await cdp.send('Page.stopScreencast');
      await page.evaluate(() => window.session.destroy());
      assert.deepEqual(errors, []);
      return { name, mode, round, position, ...timing, rgba, start, swap, visible: swap - start, skipped };
    }
  } finally {
    await page.close();
  }
}

const engine = await chromium.launch({ args });
const raw = [];
const report = { browser, backend, rounds, scripts, raw, complete: false };
try {
  assert.equal(engine.version(), browser);
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < names.length; i++) {
      const index = (i + round) % names.length;
      const first = (round + index) % modes.length;
      const order = modes.slice(first).concat(modes.slice(0, first));
      if (Math.floor(round / modes.length) % 2) order.reverse();
      for (const [position, mode] of order.entries())
        raw.push(await trial(engine, names[index], mode, round, position));
    }
    console.log('Verified cold compositor frames', round + 1, 'of', rounds);
    report.complete = round + 1 === rounds;
    await writeFile(output, JSON.stringify(report, null, 2));
  }
} finally {
  await engine.close();
}
