import { chromium } from 'playwright';
import { previous } from './baseline.mjs';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  checkInstanceLane,
  compile,
  comparisonModes,
  instanceMode,
  modes as allModes,
  rotateModes,
  scenes,
} from './build.mjs';

const require = createRequire(import.meta.url);
const { values } = parseArgs({
  options: {
    hardware: { type: 'boolean' },
    auditOnly: { type: 'boolean' },
    auditFrames: { type: 'string' },
    profile: { type: 'boolean' },
    trace: { type: 'boolean' },
    base: { type: 'string' },
    snapshot: { type: 'string' },
    sameModel: { type: 'boolean' },
    instances: { type: 'boolean' },
    out: { type: 'string' },
    pictures: { type: 'string' },
    scenes: { type: 'string' },
    rounds: { type: 'string' },
    frames: { type: 'string' },
    warmup: { type: 'string', default: '6' },
    pacing: { type: 'boolean' },
  },
});
const rounds = Number(values.rounds ?? (values.instances || (values.sameModel && values.snapshot) ? 8 : 6)),
  frames = Number(values.frames ?? (values.instances ? 20 : 24)),
  warmup = Number(values.warmup),
  auditFrames = Number(values.auditFrames ?? (values.instances ? warmup + frames : 3));
for (const n of [rounds, frames, warmup]) assert(Number.isInteger(n) && n >= 1);
assert(Number.isInteger(auditFrames) && auditFrames >= 2);
const trace = values.trace ? await import('./trace.mjs') : undefined;
let target;
const cases = values.scenes?.split(',') ?? (trace || values.instances ? ['fleet'] : scenes);
if (values.instances) {
  assert.deepEqual(cases, ['fleet'], 'Explicit instancing compares the fleet only');
  assert(!values.snapshot && !values.base && !values.profile, 'Use --instances separately');
}
if (trace) {
  assert.deepEqual(cases, ['fleet'], 'Trace supports the fleet only');
  assert(
    values.out && !values.base && !values.snapshot && !values.sameModel && !values.profile && !values.pacing,
    'Use --trace --out=FILE separately from other measurements'
  );
}
assert(cases.length && cases.every((x) => scenes.includes(x)));
// Profile in a separate invocation. Retain the Three reference in the
// independent audit, without including its timings in a diagnostic run.
assert(!(values.base && values.profile), 'Run --profile separately from --base');
assert(!(values.sameModel && (values.base || values.profile)), 'Run --sameModel separately');
// An unpacked pre-change build runs the *same* mot() components, including
// signal input and lifecycle ownership. --base still supports legacy trees.
assert(!values.snapshot || !(values.base || values.profile || trace));
const sameModel = !!(values.sameModel || values.instances);
const comparison = values.instances || values.base || values.snapshot ? comparisonModes(sameModel) : undefined;
const modes = trace
  ? () => ['three', 'fiber', 'motmot-hand', 'motmot', 'clock', 'counts', 'handClock', 'legacy']
  : comparison
  ? () => ['three', ...comparison]
  : values.sameModel
  ? () => ['three', 'fiber', 'motmot-hand', 'motmot']
  : values.profile
  ? () => ['three', 'motmot']
  : allModes;
const timedModes = trace
  ? () => ['motmot', 'clock', 'motmot-hand', 'fiber', 'handClock', 'legacy']
  : values.profile
  ? () => ['motmot']
  : comparison
  ? () => comparison
  : modes;
const sources = {};
const args = values.hardware
  ? process.platform === 'darwin'
    ? ['--enable-gpu', '--use-gl=angle', '--use-angle=metal']
    : ['--enable-gpu']
  : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
const browser = await chromium.launch({ args });
const report = {
  browser: browser.version(),
  cpu: cpus()[0].model,
  platform: process.platform,
  args,
  packages: require('../../package.json').devDependencies,
  core: require('../../../../package.json').version,
  rounds,
  frames,
  warmup,
  auditFrames,
  pacing: !!values.pacing,
  profile: !!values.profile,
  sameModel,
  ...(values.instances ? { instances: true, base: 'mot() ordinary' } : {}),
  ...(trace ? { trace: { intervalUs: trace.intervalUs, cpu: [] } } : {}),
  scripts: {},
  audit: {},
  summary: {},
  raw: [],
};

async function exercise({ name, phases, width, height, audit, settings, picture, compareTree }) {
  if (!crossOriginIsolated) throw Error('Expected isolated page');
  const canvas = document.querySelector('canvas');
  let session,
    gl,
    draws = 0,
    uploads = 0,
    prev;
  const pixel = new Uint8Array(4),
    samples = [];
  if (audit) {
    const proto = WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = proto[k];
      proto[k] = function (...args) {
        draws++;
        return draw.apply(this, args);
      };
    }
    const update = proto.bufferSubData;
    proto.bufferSubData = function (target, offset, src, start = 0, len = 0) {
      if (target === this.ARRAY_BUFFER)
        uploads += len ? len * src.BYTES_PER_ELEMENT : src.byteLength - start * (src.BYTES_PER_ELEMENT || 1);
      return update.apply(this, arguments);
    };
  }
  const raf = () => new Promise(requestAnimationFrame);
  let frame = 0,
    screenshot,
    tree;
  const second = compareTree ? document.createElement('canvas') : null;
  function compare(data, phase, t) {
    if (!tree) tree = arena.mount(second, name, false);
    else tree.step(phase, t);
    const ctx = second.getContext('webgl2');
    const copy = new Uint8Array(data.length);
    ctx.readPixels(0, 0, width, height, ctx.RGBA, ctx.UNSIGNED_BYTE, copy);
    const a = new Uint32Array(data.buffer),
      b = new Uint32Array(copy.buffer);
    let changed = 0,
      interior = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      changed++;
      const x = i % width;
      if (!x || x === width - 1 || i < width || i >= a.length - width) continue;
      let flat = true;
      for (let dy = -width; dy <= width; dy += width)
        for (let dx = -1; dx <= 1; dx++) if (b[i + dy + dx] !== b[i]) flat = false;
      if (flat) interior++;
    }
    if (ctx.getError() !== ctx.NO_ERROR || changed > width * height * 0.001 || interior)
      throw Error('Batching mismatch ' + JSON.stringify({ phase, t, changed, interior }));
    return { changed, interior };
  }
  async function sample(phase, t, kind, record) {
    const timestamp = await raf();
    if (settings.fields) globalThis.__fleet = { ...settings.fields };
    draws = uploads = 0;
    const start = performance.now();
    if (!session) session = await arena.mount(canvas, name);
    else session.step(phase, t);
    const submitted = performance.now();
    gl ??= canvas.getContext('webgl2');
    if (!gl || gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
      throw Error('Invalid WebGL viewport');
    const data = audit ? new Uint8Array(width * height * 4) : pixel;
    if (kind !== 'pacing')
      gl.readPixels(0, 0, audit ? width : 1, audit ? height : 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const end = performance.now();
    const diagnostic = arena.breakdown?.(start, submitted);
    const probes = settings.fields ? globalThis.__fleet : undefined;
    const {
      calls,
      triangles,
      updatedInstances,
      visitedNodes,
      compiledInstances,
      directInstances,
      fusedInstances,
      programInstances,
      transformInstances,
      packedInstances,
      loopInstances,
      cpuInstances,
      virtualInstances,
      frame: actual,
    } = session.stats;
    frame++;
    if (!calls || !triangles || (actual !== undefined && actual !== frame))
      throw Error('Missing or extra render: ' + phase + ' ' + frame + ' / ' + actual);
    if (kind !== 'pacing' && gl.getError() !== gl.NO_ERROR) throw Error('WebGL error');
    if (audit) {
      if (draws !== calls) throw Error('Draw counter mismatch ' + draws + ' vs ' + calls);
      if (picture && !t) screenshot = canvas.toDataURL('image/png').split(',')[1];
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('');
      const diff = compareTree ? compare(data, phase, t) : undefined;
      samples.push({
        phase,
        t,
        hash,
        probes,
        calls,
        triangles,
        uploads,
        updatedInstances,
        visitedNodes,
        compiledInstances,
        directInstances,
        fusedInstances,
        programInstances,
        transformInstances,
        packedInstances,
        loopInstances,
        cpuInstances,
        virtualInstances,
        diff,
      });
    } else if (record) {
      samples.push({
        phase,
        t,
        kind,
        submit: submitted - start,
        ...diagnostic,
        probes,
        readback: kind === 'pacing' ? undefined : end - start,
        interval: kind === 'pacing' ? timestamp - prev : undefined,
        calls,
        triangles,
        updatedInstances,
        compiledInstances,
        directInstances,
        fusedInstances,
        programInstances,
        transformInstances,
        packedInstances,
        loopInstances,
        cpuInstances,
        virtualInstances,
        visitedNodes,
      });
    }
    prev = timestamp;
  }
  try {
    await sample('mount', 0, 'latency', true);
    for (const phase of phases) {
      let t = 0;
      if (audit) {
        for (let i = 0; i < settings.auditFrames; i++) await sample(phase, ++t, 'latency', true);
      } else {
        for (const kind of settings.pacing ? ['latency', 'pacing'] : ['latency'])
          for (let i = 0; i < settings.warmup + settings.frames; i++) {
            if (settings.cpu && phase === 'variedWheels' && i === settings.warmup)
              await window.startFleetProfile();
            await sample(phase, ++t, kind, i >= settings.warmup);
          }
      }
    }
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error after final frame');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { samples, screenshot, backend: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden' };
  } finally {
    tree?.destroy();
    session?.destroy();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

async function trial(name, mode, audit, cpuRound) {
  const { width, height, phases } =
    name === 'fleet'
      ? { width: 1280, height: 900, phases: ['camera', 'oneWheel', 'allWheels', 'variedWheels'] }
      : { width: 960, height: 640, phases: [name] };
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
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
    await page.addScriptTag({ content: sources[mode] });
    const stop = cpuRound !== undefined ? await trace.sampler(page, target, cpuRound) : undefined;
    const keys = trace?.fields(mode);
    const fields = keys?.length ? Object.fromEntries(keys.map((k) => [k, 0])) : undefined;
    const res = await page.evaluate(exercise, {
      name,
      phases,
      width,
      height,
      audit,
      compareTree: audit && !trace && !values.profile && name === 'fleet' && mode === 'motmot',
      picture: audit && mode === 'motmot' && !!values.pictures,
      settings: { warmup, frames, auditFrames, pacing: values.pacing, fields, cpu: !!stop },
    });
    if (stop) report.trace.cpu.push(await stop());
    assert.deepEqual(errors, []);
    if (res.screenshot) {
      await mkdir(values.pictures, { recursive: true });
      await writeFile(values.pictures + '/' + name + '.png', Buffer.from(res.screenshot, 'base64'));
      delete res.screenshot;
    }
    if (values.hardware)
      assert(
        !/swiftshader|software|llvmpipe|hidden/i.test(res.backend),
        'Hardware backend unavailable: ' + res.backend
      );
    if (report.backend) assert.equal(res.backend, report.backend);
    else console.log((report.backend = res.backend));
    if (values.instances) checkInstanceLane(mode, res.samples);
    return res.samples;
  } catch (e) {
    throw Error(name + ' / ' + mode + ' / ' + (audit ? 'audit' : 'timing') + ' ' + errors.join('; '), {
      cause: e,
    });
  } finally {
    await page.close();
  }
}
function quantiles(a) {
  a.sort((x, y) => x - y);
  const n = a.length;
  return { n, median: (a[(n - 1) >> 1] + a[n >> 1]) / 2, p95: a[Math.ceil(n * 0.95) - 1] };
}
function summarize() {
  for (const name of cases) {
    const table = (report.summary[name] = {});
    for (const mode of timedModes(name)) {
      const rows = report.raw.filter((r) => r.name === name && r.mode === mode).flatMap((r) => r.samples);
      for (const phase of new Set(rows.map((r) => r.phase))) {
        const group = rows.filter((s) => s.phase === phase);
        const metrics = {};
        for (const [metric, kind] of [
          ['submit', 'latency'],
          ['readback', 'latency'],
          ['calls', 'latency'],
          ['triangles', 'latency'],
          ['interval', 'pacing'],
          ['submitPaced', 'pacing'],
          ...(values.profile ? ['input', 'commit', 'batch', 'draw', 'after'].map((k) => [k, 'latency']) : []),
        ]) {
          const nums = group
            .filter((s) => s.kind === kind)
            .map((s) => s[metric === 'submitPaced' ? 'submit' : metric]);
          if (nums.length) metrics[metric] = quantiles(nums);
        }
        (table[phase] ??= {})[mode] = metrics;
      }
    }
    for (const [phase, stats] of Object.entries(table))
      console.log(
        name,
        phase,
        Object.entries(stats)
          .map(([mode, m]) => mode + ' ' + m.submit.median.toFixed(3) + ' / ' + m.readback.median.toFixed(3))
          .join('   ')
      );
  }
}

try {
  if (values.snapshot) {
    report.base = 'mot() snapshot';
    report.program = true;
    sources.before = await compile('snapshot', false, resolve(values.snapshot));
  }
  if (values.base) {
    const { commit, code } = await previous(values.base, compile);
    report.base = commit;
    sources.before = code;
  }
  for (const mode of new Set(cases.flatMap(modes))) {
    if (trace && mode === 'clock') target = await trace.prepare(sources, values.out, values.instances ? 'instances' : 'motmot');
    const entry = values.instances ? instanceMode(mode) : mode;
    const code = (sources[mode] ??= await compile(entry, values.profile && mode === 'motmot'));
    report.scripts[mode] = createHash('sha256').update(code).digest('hex');
  }
  if (values.instances && !trace)
    assert.notEqual(report.scripts.before, report.scripts.motmot, 'Missing instance option');
  for (const name of cases) {
    const audit = (report.audit[name] = {});
    for (const mode of modes(name)) {
      const seq = (audit[mode] = await trial(name, mode, true));
      console.log(
        name,
        mode,
        'draws',
        seq[0].calls,
        'triangles',
        seq[0].triangles,
        'distinct',
        new Set(seq.map((e) => e.hash)).size
      );
    }
    for (const [mode, seq] of Object.entries(audit)) {
      const ref = mode.endsWith('-tree') ? audit['motmot-tree'] : audit.three;
      for (const [i, s] of seq.entries()) {
        const label = [name, mode, s.phase, s.t].join('/');
        assert.equal(s.triangles, audit.three[i].triangles, label + ' triangles');
        assert.equal(s.hash, ref[i].hash, label + ' pixels');
        assert.equal(s.calls, ref[i].calls, label + ' calls');
        if (trace || values.instances || (values.snapshot && name === 'fleet'))
          assert.equal(s.uploads, ref[i].uploads, label + ' uploads');
      }
      for (const phase of new Set(seq.slice(1).map((r) => r.phase))) {
        const changes = seq.filter((r) => r.phase === phase).map((r) => r.hash);
        assert(new Set(changes).size > 1, name + ' ' + mode + ' ' + phase + ' static');
      }
    }
  }
  if (!values.auditOnly) {
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < cases.length; i++) {
        const name = cases[(i + round) % cases.length];
        const rotated = rotateModes(timedModes(name), round, cases.indexOf(name));
        for (const mode of rotated) {
          const samples = await trial(name, mode, false);
          report.raw.push({ round, name, mode, samples });
        }
      }
      if (values.out) await writeFile(values.out, JSON.stringify(report) + '\n');
      console.log('Completed round', round + 1, 'of', rounds);
    }
    summarize();
    if (trace) {
      for (let round = 0; round < rounds; round++) {
        await trial('fleet', 'motmot', false, round);
        console.log('CPU profile', round + 1, 'of', rounds);
      }
      trace.summarize(report, quantiles);
    }
  }
  report.complete = true;
} finally {
  await browser.close();
  if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2) + '\n');
}
