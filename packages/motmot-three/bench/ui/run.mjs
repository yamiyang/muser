import assert from 'node:assert/strict';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { modes, compile, revision } from './build.mjs';
import { width, height, grid, command } from './model.mjs';
import { validate } from './pixels.mjs';

const { values } = parseArgs({
  options: {
    rounds: { type: 'string', default: '6' },
    frames: { type: 'string', default: '16' },
    warmup: { type: 'string', default: '4' },
    base: { type: 'string' },
    hardware: { type: 'boolean' },
    auditOnly: { type: 'boolean' },
    pictures: { type: 'string' },
    out: { type: 'string' },
  },
});
const rounds = values.auditOnly ? 1 : Number(values.rounds),
  frames = Number(values.frames),
  warmup = Number(values.warmup);
for (const n of [rounds, frames, warmup]) assert(Number.isSafeInteger(n) && n > 0);
const sizes = [240, 2400];
const phases = ['partial', 'all'];
const base = values.base ? revision(values.base) : undefined;
if (base) modes.push('prior');
const scripts = {},
  coreHashes = {};
for (const mode of modes) {
  const { code, coreHash } = await compile(mode, base);
  scripts[mode] = code;
  if (coreHash) coreHashes[mode] = coreHash;
}
const args = values.hardware
  ? ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] : [])]
  : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
const browser = await chromium.launch({ args });
const require = createRequire(import.meta.url);
const results = {
  base,
  coreHashes,
  cpu: cpus()[0].model,
  browser: browser.version(),
  args,
  width,
  height,
  rounds,
  frames,
  warmup,
  packages: require('../../package.json').devDependencies,
  core: require('../../../../package.json').version,
  scripts: Object.fromEntries(
    modes.map((m) => [
      m,
      {
        bytes: Buffer.byteLength(scripts[m]),
        sha256: createHash('sha256').update(scripts[m]).digest('hex'),
      },
    ])
  ),
  trials: [],
  summary: {},
};

// A task just after an animation callback gives every renderer the same
// scheduling opportunity. requestAnimationFrame by itself is pre-paint.
function setup() {
  window.boundary = () =>
    new Promise((resolve) =>
      requestAnimationFrame((stamp) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          channel.port2.close();
          resolve({ stamp, time: performance.now() });
        };
        channel.port2.postMessage(0);
      })
    );
}
async function capture({ phase, t, size, script }) {
  const mount = phase === 'mount';
  const tag = mount ? document.createElement('script') : null;
  if (tag) tag.textContent = script;
  const apply = mount ? () => arena.start(size) : arena.prepare(phase, t);
  await boundary();
  const start = performance.now();
  const next = new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  if (tag) document.head.append(tag);
  const entry = performance.now();
  const pending = apply();
  const sync = performance.now();
  await pending;
  const ready = performance.now();
  const raf = await next;
  return {
    start: performance.timeOrigin + start,
    parseAndEval: mount ? entry - start : 0,
    sync: sync - entry,
    commit: ready - entry,
    firstRaf: raf - start,
    stats: arena.stats(),
  };
}

async function continuous({ phase, warmup, frames }) {
  const samples = [];
  let prev = await boundary();
  for (let i = 0; i < warmup + frames; i++) {
    const apply = arena.prepare(phase, i + 1);
    const next = boundary(),
      start = performance.now();
    const pending = apply(),
      sync = performance.now();
    await pending;
    const ready = performance.now();
    const turn = await next;
    if (i >= warmup)
      samples.push({
        sync: sync - start,
        commit: ready - start,
        interval: turn.stamp - prev.stamp,
        afterFrame: Math.max(ready, turn.time) - start,
      });
    prev = turn;
  }
  return samples;
}

// Chromium labels screencast images with the compositor's frame swap time.
// Ignore stale/partial pictures. The first verified frame is an observation
// of compositor output, not a physical monitor timestamp or an FCP entry.
async function visible(page, cdp, size, mode, round, spec, state) {
  const queue = [];
  let signal;
  const receive = ({ data, metadata, sessionId }) => {
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    queue.push({ png: Buffer.from(data, 'base64'), swap: metadata.timestamp * 1000 });
    signal?.();
  };
  cdp.on('Page.screencastFrame', receive);
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  const records = [];
  try {
    for (const phase of ['mount', ...phases]) {
      if (phase !== 'mount') command(state, phase, 0);
      const sample = await page.evaluate(capture, {
        phase,
        t: 0,
        size,
        script: phase === 'mount' ? scripts[mode] : null,
      });
      const { start, stats } = sample;
      assert.equal(stats.cells, size);
      if (mode === 'uikit') {
        assert(stats.calls > 0 && stats.triangles >= 4 * size);
        if (values.hardware) assert(stats.backend && !/swiftshader|llvmpipe|software/i.test(stats.backend));
        if (results.backend) assert.equal(stats.backend, results.backend);
        results.backend = stats.backend;
      }
      let checked,
        skipped = 0;
      const deadline = Date.now() + 7000;
      for (;;) {
        const ms = deadline - Date.now();
        if (ms <= 0)
          throw Error(
            'No verified ' + mode + ' ' + size + ' ' + phase + ' frame ' + JSON.stringify(checked)
          );
        if (!queue.length) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, ms);
            signal = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          signal = undefined;
          continue;
        }
        const { png, swap } = queue.shift();
        assert(Number.isFinite(swap));
        if (swap < start) continue;
        checked = validate(png, spec, state, mode === 'uikit');
        if (!checked.valid) {
          skipped++;
          continue;
        }
        if (round === 0 && values.pictures)
          await writeFile(join(values.pictures, mode + '-' + size + '-' + phase + '.png'), png);
        records.push({ phase, ...sample, swap, visible: swap - start, skipped, checked });
        break;
      }
    }
  } finally {
    await cdp.send('Page.stopScreencast');
    cdp.off('Page.screencastFrame', receive);
  }
  return records;
}

async function trial(size, mode, round) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const url = 'http://localhost/ui';
    await page.route(url, (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
        body: '<!doctype html><style>body{margin:0;overflow:hidden}canvas{display:block}</style><div id="host"></div>',
      })
    );
    await page.goto(url);
    await page.context().setOffline(true);
    await page.evaluate(setup);
    const cdp = await page.context().newCDPSession(page);
    const spec = grid(size),
      state = spec.initial.slice();
    const captured = await visible(page, cdp, size, mode, round, spec, state);
    const clean = {};
    if (!values.auditOnly) {
      for (const phase of phases) {
        clean[phase] = await page.evaluate(continuous, { phase, warmup, frames });
        for (let i = 1; i <= warmup + frames; i++) command(state, phase, i);
        const final = validate(await page.screenshot(), spec, state, mode === 'uikit');
        assert(final.valid, 'Incorrect final ' + phase + ' grid ' + JSON.stringify(final));
      }
    }
    await page.evaluate(() => arena.destroy());
    assert.deepEqual(errors, []);
    return { size, mode, round, captured, clean };
  } catch (e) {
    throw Error(mode + ' ' + size + ' round ' + round + ' ' + e.message + ' ' + errors.join(' '), {
      cause: e,
    });
  } finally {
    await page.close();
  }
}

function quantiles(nums) {
  const a = nums.sort((x, y) => x - y),
    n = a.length;
  return { n, median: (a[n >> 1] + a[(n - 1) >> 1]) / 2, p95: a[Math.ceil(n * 0.95) - 1] };
}
function summarize() {
  for (const size of sizes) {
    const table = (results.summary[size] = {});
    for (const mode of modes) {
      const rows = results.trials.filter((t) => t.mode === mode && t.size === size);
      const summary = (table[mode] = {});
      for (const phase of ['mount', ...phases]) {
        const data = (summary[phase] = {});
        const captured = rows.flatMap((t) => t.captured.filter((c) => c.phase === phase));
        for (const k of ['parseAndEval', 'sync', 'commit', 'firstRaf', 'visible'])
          data[k] = quantiles(captured.map((c) => c[k]));
        if (phase !== 'mount' && !values.auditOnly) {
          const times = rows.flatMap((t) => t.clean[phase]);
          const clean = (data.clean = {});
          for (const k of ['sync', 'commit', 'interval', 'afterFrame'])
            clean[k] = quantiles(times.map((c) => c[k]));
          clean.over25ms = times.filter((c) => c.interval > 25).length;
        }
        console.log(
          size,
          mode,
          phase,
          'visible',
          data.visible.median.toFixed(2),
          'sync',
          (data.clean ?? data).sync.median.toFixed(3),
          'commit',
          (data.clean ?? data).commit.median.toFixed(3),
          'RAF p95',
          data.clean?.interval.p95.toFixed(2) ?? '-'
        );
      }
    }
  }
}
try {
  if (values.out) await mkdir(dirname(values.out), { recursive: true });
  if (values.pictures) await mkdir(values.pictures, { recursive: true });
  for (let round = 0; round < rounds; round++) {
    for (const size of round % 2 ? [...sizes].reverse() : sizes) {
      const start = (round + sizes.indexOf(size)) % modes.length;
      const order = modes.slice(start).concat(modes.slice(0, start));
      if (Math.floor(round / modes.length) % 2) order.reverse();
      for (const mode of order) results.trials.push(await trial(size, mode, round));
    }
    if (values.out) await writeFile(values.out, JSON.stringify(results));
    console.log('Completed UI round', round + 1, 'of', rounds);
  }
  summarize();
  results.complete = true;
} finally {
  await browser.close();
  if (values.out) await writeFile(values.out, JSON.stringify(results, null, 2) + '\n');
}
