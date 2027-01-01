// Run a hardware comparison against a directory containing an earlier src/.
// node test/visual/layer-arena.mjs --baseline /path/to/before --out layers.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const { values } = parseArgs({
  options: {
    baseline: { type: 'string' },
    out: { type: 'string', default: 'layers.json' },
    rounds: { type: 'string', default: '4' },
    frames: { type: 'string', default: '24' },
    warmup: { type: 'string', default: '12' },
    cases: { type: 'string' },
    angle: { type: 'string', default: process.platform === 'darwin' ? 'metal' : undefined },
  },
});
assert(values.baseline, 'Provide --baseline <previous checkout>');
const rounds = Number(values.rounds),
  frames = Number(values.frames),
  warmup = Number(values.warmup);
for (const n of [rounds, frames, warmup]) assert(Number.isInteger(n) && n > 0);
const cases = {
  small: { width: 320, height: 180, layers: 3 },
  rectangles: { width: 640, height: 360, layers: 16, rectangles: true },
  dashboard: { width: 1280, height: 720, layers: 8 },
  overlay: { width: 960, height: 540, layers: 8, overlay: true },
  full: { width: 640, height: 360, layers: 8, all: true },
};
const selected = values.cases?.split(',') ?? Object.keys(cases);
for (const name of selected) assert(Object.hasOwn(cases, name));
const sources = {},
  hash = {};
for (const [version, path] of Object.entries({
  before: values.baseline,
  after: fileURLToPath(new URL('../../', import.meta.url)),
})) {
  const code = await build({
    entryPoints: [resolve(path, 'src/index.ts')],
    bundle: true,
    minify: true,
    write: false,
    globalName: 'motmot',
    target: 'es2022',
  });
  sources[version] = code.outputFiles[0].text;
  hash[version] = createHash('sha256').update(sources[version]).digest('hex');
}

// Keep policies in separate JS module instances. Rotate all four positions on
// the same animation frame and drain pending work before the next submission.
async function trial({ spec, order, frames, warmup, audit }) {
  const { width, height, layers, all, rectangles, overlay } = spec;
  const probe = document.createElement('canvas').getContext('webgl2');
  const ext = probe?.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? probe.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden';
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  if (!crossOriginIsolated || !gpu || /hidden|swiftshader|software|llvmpipe/i.test(gpu))
    throw Error('Need isolated hardware rendering, got ' + gpu);
  const sessions = {},
    samples = [];
  let copies = 0,
    submissions = 0;
  if (audit) {
    for (const proto of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype]) {
      const draw = proto.drawImage;
      proto.drawImage = function (...args) {
        copies++;
        return draw.apply(this, args);
      };
    }
    for (const key of ['drawArraysInstanced', 'drawArrays', 'drawElements', 'blitFramebuffer']) {
      const proto = WebGL2RenderingContext.prototype;
      const draw = proto[key];
      proto[key] = function (...args) {
        submissions++;
        return draw.apply(this, args);
      };
    }
  }
  const marker = Math.floor(layers / 2),
    colors = ['#125ca6', '#ff0b55'];
  const value = (t, i) => (i + t) % 2;
  const scratch = new OffscreenCanvas(audit ? width : 1, audit ? height : 1).getContext('2d', {
    willReadFrequently: true,
  });
  const x = 6 + marker * 15,
    y = height - 9;
  function mount(key) {
    const { Element, Mot, configure2DBatching, get2DBatchStats } = window.modules[key];
    configure2DBatching(key.split('-')[1]);
    const canvas = document.body.appendChild(document.createElement('canvas'));
    canvas.style.cssText = 'position:absolute;inset:0';
    let mounted = 0,
      updated = 0,
      disposed = 0,
      painted = 0;
    class Panel extends Element {
      rendered() {
        mounted++;
      }
      updated() {
        updated++;
      }
      destroyed() {
        disposed++;
      }
      render() {
        return Array.from({ length: layers }, (_, i) => (b) => {
          painted++;
          const t = this.state[i] ?? 0;
          const left = 12 + ((i * 47 + t * 5) % Math.floor(width * 0.58));
          const top = 7 + ((i * 23) % Math.floor(height * 0.56));
          const w = Math.floor(width / 3),
            h = Math.floor(height / 4);
          const fillStyle = ['#5074de', '#799faa', '#2744b7', '#19ac92'][(i + t) % 4];
          const cursor = overlay && i === marker;
          if (cursor) {
            b.rect([left, 4, 2, height - 24], { fillStyle: '#294558' });
            b.rect([0, top + (t % 31), width, 2], { fillStyle: '#294558' });
          } else b.rect([left, top, w, h], { fillStyle });
          if (!rectangles && !cursor) {
            b.text('Channel ' + i, [left + 5, top + 15], { font: '12pr monospace', fillStyle: '#ffffff' });
            for (let j = 0; j < 10; j++) {
              const bar = 5 + ((j * 17 + t + i) % (h - 26));
              b.rect([left + 6 + j * 8, top + h - 4 - bar, 5, bar], { fillStyle: '#b5e5ff' });
            }
          }
          // Verify every timed update, even if another layer occludes the plot.
          b.rect([4 + i * 15, height - 12, 10, 8], { fillStyle: colors[value(t, i)] });
        });
      }
    }
    const root = new Panel({
      canvas,
      width,
      height,
      pixelRatio: 1,
      alpha: false,
      backgroundColor: '#f7f8fa',
    });
    const app = new Mot([root]);
    app.render();
    return {
      canvas,
      step(patch) {
        const pending = root.setState(patch);
        app.flush();
        return pending;
      },
      stats() {
        return get2DBatchStats(canvas);
      },
      check(t) {
        if (mounted !== 1 || updated !== t || disposed || painted !== layers + t * (all ? layers : 1))
          throw Error(
            'lifecycle or painter count ' + JSON.stringify({ key, t, mounted, updated, disposed, painted })
          );
      },
      destroy() {
        app.destroy();
        app.destroy();
        if (disposed !== 1 || get2DBatchStats(canvas).layerBytes > 0)
          throw Error('incomplete disposal of ' + key);
      },
    };
  }
  try {
    for (let t = 0; t <= frames + warmup; t++) {
      if (!audit) await new Promise(requestAnimationFrame);
      const patch = all
        ? Object.fromEntries(Array.from({ length: layers }, (_, i) => [i, t]))
        : { [marker]: t };
      for (let pos = 0; pos < order.length; pos++) {
        const key = order[(pos + t) % order.length];
        copies = submissions = 0;
        const start = performance.now();
        let pending;
        if (!t) sessions[key] = mount(key);
        else pending = sessions[key].step(patch);
        const submitted = performance.now();
        const s = sessions[key];
        const sourceCopies = copies;
        if (audit) scratch.drawImage(s.canvas, 0, 0);
        else scratch.drawImage(s.canvas, x, y, 1, 1, 0, 0, 1, 1);
        const bytes = scratch.getImageData(0, 0, scratch.canvas.width, scratch.canvas.height).data;
        const end = performance.now();
        await pending;
        const index = audit ? (y * width + x) * 4 : 0;
        if (bytes[index] !== (value(t, marker) ? 255 : 18) || bytes[index + 3] !== 255)
          throw Error('missing marker ' + key + ' at ' + t);
        s.check(t);
        const stats = s.stats();
        if ((stats.layerPeakBytes ?? stats.layerBytes ?? 0) > 32 * 1024 * 1024)
          throw Error('layer budget exceeded');
        if (audit) {
          const sha = await crypto.subtle.digest('SHA-256', bytes);
          const pixels = Array.from(new Uint8Array(sha), (n) => n.toString(16).padStart(2, '0')).join('');
          samples.push({ key, t, sourceCopies, submissions, pixels, stats });
        } else {
          samples.push({ key, t, pos, submit: submitted - start, readback: end - start, stats });
        }
      }
    }
    return { samples, gpu };
  } finally {
    for (const s of Object.values(sessions)) s.destroy();
  }
}
const modes = ['before-auto', 'after-auto', 'before-direct', 'after-direct'];
const args = ['--enable-gpu', ...(values.angle ? ['--use-gl=angle', '--use-angle=' + values.angle] : [])];
const browser = await chromium.launch({ args });
const report = {
  browser: browser.version(),
  args,
  cpu: cpus()[0].model,
  hash,
  rounds,
  frames,
  warmup,
  cases,
  summary: {},
  raw: {},
  audit: {},
  complete: false,
};
async function run(name, audit, round) {
  const spec = cases[name];
  const page = await browser.newPage({
    viewport: { width: spec.width, height: spec.height },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const url = 'http://localhost/layers';
    await page.route(url, (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
        body: '<!doctype html><body style="margin:0"><script>window.modules={}</script></body>',
      })
    );
    await page.goto(url);
    await page.context().setOffline(true);
    const order = modes.map((_, i) => modes[(i + round) % modes.length]);
    if (Math.floor(round / modes.length) % 2) order.reverse();
    for (const key of order)
      await page.addScriptTag({
        content: sources[key.split('-')[0]] + '\n;window.modules[' + JSON.stringify(key) + ']=motmot;',
      });
    const { samples, gpu } = await page.evaluate(trial, { spec, order, frames, warmup, audit });
    report.gpu ??= gpu;
    assert.equal(gpu, report.gpu);
    assert.deepEqual(errors, []);
    return samples;
  } finally {
    await page.close();
  }
}
function quantiles(values) {
  const a = values.slice().sort((a, b) => a - b),
    n = a.length;
  return { n, median: (a[(n - 1) >> 1] + a[n >> 1]) / 2, p95: a[Math.ceil(n * 0.95) - 1] };
}
function summarize(name) {
  const table = (report.summary[name] = {});
  for (const mode of modes) {
    const rows = report.raw[name].map((round) => round.filter((s) => s.key === mode));
    const timed = rows.flatMap((row) => row.slice(warmup + 1));
    assert.equal(timed.length, frames * rounds);
    const summary = (table[mode] = {});
    summary.rounds = rows.map((row) => ({
      submit: quantiles(row.slice(warmup + 1).map((s) => s.submit)).median,
      readback: quantiles(row.slice(warmup + 1).map((s) => s.readback)).median,
    }));
    const checks = report.audit[name].filter((s) => s.key === mode && s.t > warmup);
    summary.drawImages = quantiles(checks.map((s) => s.sourceCopies)).median;
    summary.glSubmissions = quantiles(checks.map((s) => s.submissions)).median;
    for (const key of ['submit', 'readback']) {
      summary[key] = quantiles(timed.map((s) => s[key]));
      summary['cold' + key] = quantiles(rows.map((row) => row[0][key]));
      summary['all' + key] = quantiles(rows.flatMap((row) => row.slice(1).map((s) => s[key])));
    }
    summary.peakBytes = Math.max(
      ...rows.flat().map((s) => s.stats.layerPeakBytes ?? s.stats.layerBytes ?? 0)
    );
    for (const key of [
      'layerDraws',
      'layerCommands',
      'layerUploads',
      'layerUploadBytes',
      'presentUploads',
      'layerReuses',
      'layerFallbacks',
    ]) {
      summary[key] =
        rows.reduce((sum, row) => sum + ((row.at(-1).stats[key] ?? 0) - (row[warmup].stats[key] ?? 0)), 0) /
        timed.length;
    }
    console.log(
      name,
      mode,
      summary.submit.median.toFixed(3),
      '/',
      summary.readback.median.toFixed(3),
      'ms',
      summary.layerDraws.toFixed(2),
      'GPU composites/frame',
      summary.peakBytes,
      'bytes'
    );
  }
}
try {
  for (const name of selected) {
    const audit = (report.audit[name] = await run(name, true, 0));
    const refs = audit.filter((s) => s.key === 'before-auto');
    assert.equal(new Set(refs.map((s) => s.pixels)).size, frames + warmup + 1);
    for (const s of audit)
      assert.equal(s.pixels, refs[s.t].pixels, name + ' ' + s.key + ' changed pixels at ' + s.t);
    console.log('Verified', name, refs.length, 'distinct RGBA frames');
    report.raw[name] = [];
  }
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < selected.length; i++) {
      const name = selected[(i + round) % selected.length];
      report.raw[name].push(await run(name, false, round));
    }
    console.log('Completed', round + 1, 'of', rounds);
  }
  for (const name of selected) summarize(name);
  report.metrics = {
    submit: 'Time from patch submission through synchronous flush, in milliseconds.',
    readback:
      'Time from patch submission through copying and reading one changed pixel into Canvas 2D. Includes submit.',
    peakBytes:
      'Peak logical bytes reserved for layer textures and snapshots per root. Excludes browser-owned surfaces.',
    cold: 'The mount frame per round, including canvas construction and layer allocation.',
    all: 'All updates, including warmup.',
    layers:
      'Layer counters are per measured frame. drawImages and glSubmissions come from separate full-frame pixel audits.',
  };
  report.complete = true;
} finally {
  await browser.close();
  await writeFile(values.out, JSON.stringify(report) + '\n');
}
