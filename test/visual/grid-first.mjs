// Audit the production /?compare=1 page. No timing code is injected.
// node grid-first.mjs [--dist=... --rounds=8 --sizes=240,2400 --out=live.json --screens=shots --angle=metal]
// Use --allow-unmarked only for an older bundle without User Timing marks.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const { values: opt } = parseArgs({
  options: {
    angle: { type: 'string' },
    dist: { type: 'string', default: resolve(here, '../../examples/react/dist') },
    rounds: { type: 'string', default: '8' },
    sizes: { type: 'string', default: '240,2400' },
    out: { type: 'string', default: 'grid-visible.json' },
    screens: { type: 'string' },
    'allow-unmarked': { type: 'boolean' },
    'no-cast': { type: 'boolean' },
  },
});
const sizes = opt.sizes.split(',').map(Number),
  rounds = Number(opt.rounds);
assert(
  sizes.every((n) => [240, 2400].includes(n)) && Number.isInteger(rounds) && rounds > 0 && rounds <= 100
);
const keys = ['dom', 'canvas', 'pure'];
const viewport = { width: 1600, height: 1100 };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const round = (n) => Math.round(n * 1000) / 1000;
const dist = resolve(opt.dist),
  files = new Map();
const types = { '.css': 'text/css', '.js': 'text/javascript', '.html': 'text/html', '.woff2': 'font/woff2' };
for (const path of ['index.html', ...(await readdir(join(dist, 'assets'))).map((name) => 'assets/' + name)]) {
  const data = await readFile(join(dist, path));
  files.set('/' + path, {
    body: gzipSync(data),
    type: types[extname(path)] ?? 'application/octet-stream',
    sha256: hash(data),
  });
}
assert(
  [...files.keys()].some((k) => /Compare.*\.js$/.test(k)),
  'Missing production Compare entry'
);
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = files.get(path === '/' ? '/index.html' : path);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': file.body.length,
    'Content-Encoding': 'gzip',
    'Cache-Control': 'no-store',
  });
  res.end(file.body);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const root = 'http://127.0.0.1:' + server.address().port;
const args = opt.angle ? ['--enable-gpu', '--use-angle=' + opt.angle] : [];
const browser = await chromium.launch({ args });
const report = {
  browser: browser.version(),
  args,
  viewport,
  rounds,
  sizes,
  dpr: 1,
  cast: !opt['no-cast'],
  bundles: Object.fromEntries(
    [...files].filter(([p]) => p.includes('Compare')).map(([p, v]) => [p, v.sha256])
  ),
  measurement:
    'Navigation to first matching full-board crop of Chromium CDP PNG screencast frame. metadata.timestamp minus performance.timeOrigin, ms. Capture can sample late or skip frames, and does not measure monitor presentation. Fresh contexts, localhost gzip, reduced motion, browser flags recorded in args.',
  samples: [],
  summary: {},
};
if (opt.screens) await mkdir(opt.screens, { recursive: true });

function crop(img, b) {
  const x0 = Math.round(b.x),
    y0 = Math.round(b.y);
  const w = Math.round(b.width),
    h = Math.round(b.height);
  assert(
    img.width === viewport.width &&
      img.height === viewport.height &&
      x0 >= 0 &&
      y0 >= 0 &&
      x0 + w <= img.width &&
      y0 + h <= img.height,
    'Grid clipped'
  );
  const bytes = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const i = ((y + y0) * img.width + x0) * 4;
    img.data.copy(bytes, y * w * 4, i, i + w * 4);
  }
  return { hash: hash(bytes), bytes, w, h };
}
// Check that each of the 240/2400 tiles in the reference screenshot has
// painted its interior, including the orange and charcoal parts of the logo.
function validate({ bytes, w, h }, size, key) {
  const cols = size === 240 ? 20 : 60,
    rows = size / cols;
  let painted = 0,
    orange = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const logoY = Math.floor((r * 12) / rows),
        logoX = Math.floor((c * 20) / cols) + Math.floor(logoY / 3);
      const mark = logoY >= 2 && logoY < 10 && logoX >= 6 && logoX < 17 && logoX % 4 !== 1;
      let hits = 0;
      for (let y = Math.floor(((r + 0.14) * h) / rows); y < ((r + 0.78) * h) / rows; y++)
        for (let x = Math.floor(((c + 0.14) * w) / cols); x < ((c + 0.84) * w) / cols; x++) {
          const i = (y * w + x) * 4,
            R = bytes[i],
            G = bytes[i + 1],
            B = bytes[i + 2];
          if (
            mark
              ? R > 145 && R - G > 45 && R - B > 75
              : R >= 39 && R < 100 && Math.abs(R - G) < 8 && Math.abs(R - B) < 12
          )
            hits++;
        }
      if (hits >= 3) {
        painted++;
        if (mark) orange++;
      }
    }
  assert.equal(painted, size, key + ' populated tile check');
  return { painted, orange };
}
async function run(size, iteration) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce', deviceScaleFactor: 1 });
  const errors = [],
    frames = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ sessionId, metadata, data }) => {
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      frames.push({ stamp: metadata.timestamp, data });
    });
    if (report.cast) {
      await cdp.send('Page.enable');
      await cdp.send('Page.startScreencast', {
        format: 'png',
        everyNthFrame: 1,
        maxWidth: viewport.width,
        maxHeight: viewport.height,
      });
    }
    await page.goto(root + '/?compare=1&size=' + size + '&lang=zh');
    await page.waitForFunction(
      () => Number(document.querySelector('#race-pure-painted')?.innerText) > 0,
      null,
      { timeout: 10000 }
    );
    // The adapter may still be compositing a large grid after its JS
    // commit. Drain the capture stream without moving the measured marks.
    if (report.cast) await page.waitForTimeout(800);
    if (report.cast) await cdp.send('Page.stopScreencast');
    const { origin, marks, rects, paint, step, domCount } = await page.evaluate(() => {
      const rects = {};
      for (const [k, t] of [
        ['dom', 'dom'],
        ['canvas', 'motmot'],
        ['pure', 'pure'],
      ]) {
        const r = document.querySelector('[data-race=' + t + ']').getBoundingClientRect();
        rects[k] = { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      const entries = (t) =>
        Object.fromEntries(performance.getEntriesByType(t).map((e) => [e.name, e.startTime]));
      return {
        origin: performance.timeOrigin,
        marks: entries('mark'),
        paint: entries('paint'),
        rects,
        step: document.querySelector('#race-count').innerText,
        domCount: document.querySelectorAll('[data-race=dom] span').length,
      };
    });
    assert.equal(step, '0');
    assert.equal(domCount, size);
    assert.deepEqual(errors, []);
    const sample = { size, iteration, paint, rects, boards: {}, captures: [] };
    const reference = PNG.sync.read(await page.screenshot({ type: 'png' }));
    for (const k of keys) {
      const region = crop(reference, rects[k]);
      const start = marks['race:' + k + ':start'],
        commit = marks['race:' + k + ':commit'];
      if (!opt['allow-unmarked']) assert(start >= 0 && commit >= start, 'No timing marks for ' + k);
      sample.boards[k] = {
        ...validate(region, size, k),
        hash: region.hash,
        start: start == null ? null : round(start),
        commit: commit == null ? null : round(commit),
        render: start == null ? null : round(commit - start),
        visible: null,
      };
    }
    for (const f of frames.sort((a, b) => a.stamp - b.stamp)) {
      assert(Number.isFinite(f.stamp));
      const ms = round(f.stamp * 1000 - origin);
      if (ms < 0) continue;
      assert(ms < 30000, 'Timestamp epoch mismatch');
      const bytes = Buffer.from(f.data, 'base64');
      const img = PNG.sync.read(bytes);
      const match = keys.filter((k) => crop(img, rects[k]).hash === sample.boards[k].hash);
      sample.captures.push({ ms, match });
      for (const k of match) sample.boards[k].visible ??= ms;
      if (opt.screens && iteration === 0)
        await writeFile(join(opt.screens, size + '-' + sample.captures.length + '-' + ms + 'ms.png'), bytes);
    }
    if (report.cast)
      for (const k of keys)
        assert(
          sample.boards[k].visible !== null,
          'Missing complete ' + k + ' frame ' + JSON.stringify(sample.captures)
        );
    return sample;
  } finally {
    await page.close();
  }
}
function median(arr) {
  arr = arr.filter(Number.isFinite).sort((a, b) => a - b);
  return arr.length ? round((arr[(arr.length - 1) >> 1] + arr[arr.length >> 1]) / 2) : null;
}
try {
  for (let r = 0; r < rounds; r++)
    for (const n of r % 2 ? [...sizes].reverse() : sizes) {
      const sample = await run(n, r);
      report.samples.push(sample);
      console.log(
        n,
        r,
        sample.captures.map((x) => [x.ms, x.match.join(',')]),
        keys.map((k) => [sample.boards[k].start, sample.boards[k].commit])
      );
    }
  for (const n of sizes) {
    const selected = report.samples.filter((v) => v.size === n);
    const med = (k) => median(selected.map(k));
    const result = { fcp: med((v) => v.paint['first-contentful-paint']) };
    for (const k of keys)
      result[k] = Object.fromEntries(
        ['start', 'commit', 'render', 'visible'].map((p) => [p, med((v) => v.boards[k][p])])
      );
    if (report.cast) {
      if (!opt['allow-unmarked']) result.queue = med((v) => v.boards.pure.start - v.boards.dom.start);
      result.pureMinusDOM = med((v) => v.boards.pure.visible - v.boards.dom.visible);
      result.paired = selected.filter((v) => v.boards.pure.visible === v.boards.dom.visible).length;
      result.pureLater = selected.filter((v) => v.boards.pure.visible > v.boards.dom.visible).length;
    }
    report.summary[n] = result;
  }
  console.log(report.summary);
  await writeFile(opt.out, JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server.close();
}
