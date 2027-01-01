// From this package after building motmot:
// node fleet.bench.mjs --rounds=4 --frames=8 --out=fleet.json
// Add --hardware to request native acceleration (Metal on macOS).
// Always check the actual renderer recorded in raw[].backend.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const { values } = parseArgs({
  options: {
    rounds: { type: 'string', default: '4' },
    frames: { type: 'string', default: '8' },
    out: { type: 'string' },
    hardware: { type: 'boolean' },
  },
});
const rounds = Number(values.rounds),
  frames = Number(values.frames);
assert(Number.isInteger(rounds) && rounds > 0 && Number.isInteger(frames) && frames > 0);
const viewport = { width: 1280, height: 900 };
const settings = { ...viewport, frames, warmup: 3 };
const bundle = await build({
  stdin: {
    contents: "export {Mot} from 'motmot/core';export {Fleet,COUNT} from './example/fleet.js';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  globalName: 'scene',
});

// Timing and correctness use the same scene and state writes. The single
// diagnostic switch changes only the renderer path. The audit runs in its own
// page so neither GL call interception nor full readbacks affect the timings.
async function exercise({ width, height, frames, warmup, mode }) {
  const { Fleet, Mot, COUNT } = window.scene;
  const audit = mode === 'audit';
  const ensure = (condition, reason) => {
    if (!condition) throw Error(reason);
  };
  let draws = 0,
    subDataBytes = 0;
  if (audit) {
    const proto = WebGL2RenderingContext.prototype;
    const subData = proto.bufferSubData;
    proto.bufferSubData = function (target, offset, src, start = 0, length = 0) {
      if (target === this.ARRAY_BUFFER) {
        const bytes = src.BYTES_PER_ELEMENT ?? 1;
        subDataBytes += length ? bytes * length : src.byteLength - bytes * start;
      }
      return subData.apply(this, arguments);
    };
    for (const name of ['drawElements', 'drawArrays', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const call = proto[name];
      proto[name] = function (...args) {
        draws++;
        return call.apply(this, args);
      };
    }
  }
  const reference = new Map(),
    comparison = {};
  function compare(a, b, classify = false) {
    // Independently report all unequal pixels and the subset in regions
    // where the baseline's 3×3 RGBA neighbourhood is completely uniform.
    const reference32 = new Uint32Array(b.buffer);
    function uniform(index) {
      const x = index % width,
        y = Math.floor(index / width);
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++)
        for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++)
          if (reference32[row * width + col] !== reference32[index]) return false;
      return true;
    }
    let changedOnFlatBaseline = 0;
    let changed = 0,
      delta = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d =
        Math.abs(a[i] - b[i]) +
        Math.abs(a[i + 1] - b[i + 1]) +
        Math.abs(a[i + 2] - b[i + 2]) +
        Math.abs(a[i + 3] - b[i + 3]);
      if (d) {
        changed++;
        if (classify && uniform(i >> 2)) changedOnFlatBaseline++;
      }
      delta += d;
    }
    return {
      changed,
      changedOnFlatBaseline,
      total: a.length / 4,
      meanAbsoluteChannelError: delta / a.length,
    };
  }
  async function run(batching) {
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const samples = {},
      pixel = new Uint8Array(4);
    const before = () => new Promise(requestAnimationFrame);
    let stage,
      app,
      gl,
      previous,
      commits = 0;
    const trace = {};
    const mount = () => {
      stage = Fleet({ canvas, width, height, pixelRatio: 1 });
      stage.batching = batching;
      app = new Mot([stage]);
      app.render();
    };
    async function step(name, action, record = true) {
      await before();
      draws = 0;
      subDataBytes = 0;
      const start = performance.now();
      action();
      if (commits) app.flush();
      const submitted = performance.now();
      gl ??= canvas.getContext('webgl2');
      if (audit) {
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        ensure(draws === stage.stats.calls, 'Native draw count differs from renderer.stats for ' + name);
        if (batching) comparison[name] = compare(pixels, reference.get(name), true);
        else reference.set(name, pixels);
        trace[name] = {
          ...stage.stats,
          nativeDraws: draws,
          arrayBufferSubDataBytes: subDataBytes,
          changedFromPrevious: previous ? compare(pixels, previous).changed : null,
        };
        previous = pixels;
      } else {
        gl.readPixels(width >> 1, height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const finished = performance.now();
        if (record)
          (samples[name] ??= []).push({
            submit: submitted - start,
            readback: finished - start,
            ...stage.stats,
          });
      }
      ensure(gl.getError() === gl.NO_ERROR, 'WebGL error for ' + name);
      ensure(stage.framesRendered === ++commits, 'Expected exactly one committed scene for ' + name);
    }
    try {
      await step('mount', mount);
      const cars = Object.values(stage.childMap);
      const wheels = cars.flatMap((car) => Object.values(car.childMap));
      ensure(
        cars.length === COUNT && new Set(wheels).size === COUNT * 4,
        'Unexpected vehicle or wheel count'
      );
      const selected = stage.api.wheel(520);
      const all = (i) => {
        for (const wheel of wheels) wheel.api.angle.value = 1.4 + i * 0.16;
      };
      const close = () => stage.api.move({ zoom: 45, pitch: 0.56, yaw: 0 });
      const steer = (i) => {
        selected.steer.value = 0.5 * Math.sin(i * 0.6);
        selected.angle.value = i * 0.31;
      };
      if (audit) {
        await step('camera', () => stage.api.move({ yaw: 0.09 }));
        await step('oneWheel', () => steer(1));
        ensure(
          stage.api.wheel(521).angle.value === 0 && stage.api.wheel(520, 'FR').angle.value === 0,
          'State leaked to sibling'
        );
        await step('allWheels', () => all(1));
        await step('focus', close);
        await step('focusedWheel', () => steer(2));
        await step('paint', () => { stage.api.car(520).api.paint.value = 1; });
        await step('restore', () => stage.api.move({ zoom: 1, pitch: 0.9, yaw: 0 }));
        ensure(
          trace.focusedWheel.changedFromPrevious > 100 && trace.paint.changedFromPrevious > 1000,
          'No visible wheel or paint update'
        );
        ensure(trace.mount.nativeDraws > 0 && trace.camera.changedFromPrevious > 10000, 'Empty overview');
        return trace;
      }
      async function measure(name, action) {
        for (let i = 1; i <= warmup + frames; i++) await step(name, () => action(i), i > warmup);
      }
      await measure('camera', (i) => stage.api.move({ yaw: 0.12 * Math.sin(i * 0.32) }));
      await measure('oneWheel', steer);
      await measure('allWheels', all);
      await step('focus', close, false);
      await measure('focusedWheel', steer);
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { backend: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden', samples };
    } finally {
      app?.destroy();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    }
  }
  if (audit) {
    const baseline = await run(false);
    const automatic = await run(true);
    return { baseline, automatic, comparison };
  }
  return run(mode === 'automatic');
}

const browser = await chromium.launch(
  values.hardware
    ? { args: process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] : ['--enable-gpu'] }
    : { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] }
);
async function trial(mode) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.context().setOffline(true);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const result = await page.evaluate(exercise, { ...settings, mode });
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

const median = (a) => (a.length % 2 ? a[a.length >> 1] : (a[a.length / 2] + a[a.length / 2 - 1]) / 2);
function summarize(rows) {
  const metric = (key) => {
    const sorted = rows.map((row) => row[key]).sort((a, b) => a - b);
    return { median: median(sorted), p95: sorted[Math.ceil(0.95 * sorted.length) - 1] };
  };
  return {
    n: rows.length,
    submitMs: metric('submit'),
    readbackMs: metric('readback'),
    calls: metric('calls').median,
    triangles: metric('triangles').median,
    updatedInstances: metric('updatedInstances').median,
  };
}
const report = {
  browser: browser.version(),
  rounds,
  ...settings,
  timing:
    'Milliseconds. Same 1,000 cars and 4,000 keyed wheels. Fresh page and WebGL context per run, alternating run order. Mount includes component creation, shader compilation and first render, excludes page and bundle load. Subsequent frames are paced by requestAnimationFrame. Submit measures synchronous state writes through flush. Readback includes submission plus synchronous 1-pixel GL read, not browser presentation or isolated GPU time. Each phase discards warmup frames. Percentiles pool recorded frames. Full RGBA comparisons and native draw calls are audited separately.',
  raw: [],
  summary: {},
};
try {
  for (let round = 0; round < rounds; round++) {
    for (const mode of round % 2 ? ['automatic', 'baseline'] : ['baseline', 'automatic']) {
      const result = await trial(mode);
      report.raw.push({ round, mode, ...result });
      console.error('Completed', round + 1, '/', rounds, mode);
    }
  }
  for (const name of Object.keys(report.raw[0].samples)) {
    const rows = (mode) => report.raw.filter((r) => r.mode === mode).flatMap((r) => r.samples[name]);
    report.summary[name] = { baseline: summarize(rows('baseline')), automatic: summarize(rows('automatic')) };
  }
  report.audit = await trial('audit');
  const json = JSON.stringify(report, null, 2);
  if (values.out) await writeFile(values.out, json + '\n');
  console.log(
    values.out
      ? JSON.stringify({ summary: report.summary, comparison: report.audit.comparison }, null, 2)
      : json
  );
  assert.equal(report.audit.baseline.mount.calls, 6000);
  assert(report.audit.automatic.mount.calls < report.audit.baseline.mount.calls);
  for (const [name, frame] of Object.entries(report.audit.baseline)) {
    assert.equal(report.audit.automatic[name].triangles, frame.triangles, name + ' triangle count');
  }
  assert.equal(report.audit.automatic.camera.arrayBufferSubDataBytes, 0);
  for (const name of ['oneWheel', 'focusedWheel']) {
    const frame = report.audit.automatic[name];
    assert.equal(frame.incremental, true);
    assert.equal(frame.visitedNodes, 2);
    assert.equal(frame.updatedInstances, 1);
    assert.equal(frame.arrayBufferSubDataBytes, 64);
  }
} finally {
  await browser.close();
}
