// Isolate the production build transform. Run the pixel/transfer audit in a different
// realm from the uninstrumented, position-balanced matched trials.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { compile } from '../build.mjs';

const [, , input, output] = process.argv;
if (!output || process.argv.length !== 4)
  throw Error('Usage: node bench/compare/program/run.mjs arena.json modes.json');
const reference = JSON.parse(await readFile(input, 'utf8'));
const { rounds, frames, warmup, auditFrames, args, backend, browser, core, cpu, platform, packages } =
  reference;
const scenes = ['fleet', 'motion'];
const modes = ['runtime', 'fiber', 'motmot'];
assert(
  reference.complete && !reference.pacing && !reference.profile && !reference.matched && !reference.trace
);
for (const name of scenes) {
  const audit = reference.audit[name];
  assert(
    audit?.three && audit.motmot && audit.fiber && reference.summary[name],
    'Missing reference scene ' + name
  );
  assert.equal(audit.three.length, audit.fiber.length);
  assert.equal(audit.three.length, audit.motmot.length);
}
assert(rounds > 0 && rounds % (2 * modes.length) === 0 && frames > 0 && auditFrames >= warmup + frames);
const result = {
  comparison: 'runtime-vs-compiled',
  matched: true,
  complete: false,
  browser,
  backend,
  platform,
  cpu,
  args,
  packages,
  core,
  rounds,
  frames,
  warmup,
  auditFrames,
  scripts: {},
  audit: {},
  summary: {},
  raw: [],
};

const sources = {};
for (const mode of modes) {
  const code =
    mode === 'runtime'
      ? await compile('motmot', false, undefined, { runtimeOnly: true })
      : await compile(mode);
  const hash = createHash('sha256').update(code).digest('hex');
  if (mode !== 'runtime') assert.equal(hash, reference.scripts[mode], mode + ' control changed');
  sources[mode] = code;
  result.scripts[mode] = hash;
}
assert.notEqual(result.scripts.runtime, result.scripts.motmot, 'Missing compiler transform');

async function exercise({ name, order, sequence, width, height, backend, warmup, audit }) {
  if (!crossOriginIsolated) throw Error('Expected an isolated page');
  let draws = 0,
    uploads = 0;
  if (audit) {
    const proto = WebGL2RenderingContext.prototype;
    for (const key of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = proto[key];
      proto[key] = function (...args) {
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
  const sessions = {};
  const w = audit ? width : 1,
    h = audit ? height : 1;
  const pixels = new Uint8Array(w * h * 4);
  try {
    for (let i = 0; i < sequence.length; i++) {
      const { phase, t, calls, triangles, updatedInstances } = sequence[i];
      await new Promise(requestAnimationFrame);
      for (let position = 0; position < order.length; position++) {
        const mode = order[(position + i) % order.length];
        const canvas = i
          ? sessions[mode].canvas
          : document.body.appendChild(document.createElement('canvas'));
        draws = uploads = 0;
        const start = performance.now();
        const app = i ? sessions[mode].app : await window.lanes[mode].mount(canvas, name);
        if (i) app.step(phase, t);
        const submitted = performance.now();
        const gl = i ? sessions[mode].gl : canvas.getContext('webgl2');
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const end = performance.now();
        if (!i) {
          sessions[mode] = { canvas, gl, app, samples: [] };
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          if (
            !ext ||
            gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) !== backend ||
            gl.drawingBufferWidth !== width ||
            gl.drawingBufferHeight !== height
          )
            throw Error('GPU or size changed');
        }
        const stats = app.stats;
        const label = [name, mode, phase, t].join('/');
        if (
          stats.calls !== calls ||
          stats.triangles !== triangles ||
          (stats.frame !== undefined && stats.frame !== i + 1) ||
          gl.getError() ||
          gl.isContextLost()
        )
          throw Error(label + ' unexpected draw');
        if (mode !== 'fiber' && updatedInstances !== undefined && stats.updatedInstances !== updatedInstances)
          throw Error(label + ' instance count ' + stats.updatedInstances + ' expected ' + updatedInstances);
        if (mode !== 'fiber') {
          const rows =
            phase === 'motion' ? 4096 : phase === 'allWheels' || phase === 'variedWheels' ? 4000 : 0;
          const compiled = mode === 'motmot' ? rows : 0;
          if (
            stats.programInstances !== rows ||
            stats.transformInstances !== compiled ||
            stats.packedInstances !== compiled ||
            stats.loopInstances !== compiled
          )
            throw Error(
              label +
                ' unexpected program/transform/packed/loop counts ' +
                [
                  stats.programInstances,
                  stats.transformInstances,
                  stats.packedInstances,
                  stats.loopInstances,
                ].join('/') +
                ' expected ' +
                [rows, compiled, compiled, compiled].join('/')
            );
        }
        const sample = {
          phase,
          t,
          calls,
          triangles,
          updatedInstances: stats.updatedInstances,
          visitedNodes: stats.visitedNodes,
          compiledInstances: stats.compiledInstances,
          directInstances: stats.directInstances,
          fusedInstances: stats.fusedInstances,
          programInstances: stats.programInstances,
          transformInstances: stats.transformInstances,
          packedInstances: stats.packedInstances,
          loopInstances: stats.loopInstances,
          cpuInstances: stats.cpuInstances,
        };
        if (audit) {
          if (draws !== calls) throw Error(label + ' measured draw count ' + draws);
          const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
          const hash = Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');
          sessions[mode].samples.push({ ...sample, hash, uploads });
        } else {
          sessions[mode].samples.push({
            ...sample,
            position,
            kind: i && t <= warmup ? 'warmup' : 'latency',
            submit: submitted - start,
            readback: end - start,
          });
        }
      }
    }
    return order.map((mode) => ({ name, mode, samples: sessions[mode].samples }));
  } finally {
    for (const { app, gl } of Object.values(sessions)) {
      app.destroy();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}

async function trial(engine, name, order, audit) {
  const { three, motmot } = reference.audit[name];
  const sequence = three
    .map(({ phase, t, calls, triangles }, i) => {
      const baseline = motmot[i];
      assert.equal(baseline.phase, phase);
      assert.equal(baseline.t, t);
      return { phase, t, calls, triangles, updatedInstances: baseline.updatedInstances };
    })
    .filter((s) => audit || s.t <= frames + warmup);
  const width = name === 'fleet' ? 1280 : 960,
    height = name === 'fleet' ? 900 : 640;
  const page = await engine.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const url = 'http://localhost/matched';
    await page.route(url, (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
        body: '<!doctype html><style>body{margin:0}canvas{position:absolute;inset:0}</style><body><script>window.lanes={}</script></body>',
      })
    );
    await page.goto(url);
    await page.context().setOffline(true);
    for (const mode of order)
      await page.addScriptTag({ content: sources[mode] + '\n;window.lanes.' + mode + '=arena;' });
    const rows = await page.evaluate(exercise, {
      name,
      order,
      sequence,
      width,
      height,
      backend,
      warmup,
      audit,
    });
    assert.deepEqual(errors, []);
    return rows;
  } finally {
    await page.close();
  }
}

function summarize(name) {
  const table = (result.summary[name] = {});
  for (const phase of Object.keys(reference.summary[name])) {
    const group = (table[phase] = {});
    for (const mode of modes) {
      const rows = result.raw
        .filter((r) => r.mode === mode && r.name === name)
        .flatMap((r) => r.samples.filter((s) => s.phase === phase && s.kind === 'latency'));
      assert.equal(rows.length, rounds * (phase === 'mount' ? 1 : frames));
      for (const t of new Set(rows.map((s) => s.t)))
        for (let pos = 0; pos < modes.length; pos++)
          assert.equal(rows.filter((s) => s.position === pos && s.t === t).length, rounds / modes.length);
      const values = (group[mode] = {});
      for (const field of ['submit', 'readback', 'calls', 'triangles']) {
        const a = rows.map((s) => s[field]).sort((a, b) => a - b);
        const n = a.length;
        values[field] = { n, median: (a[(n - 1) >> 1] + a[n >> 1]) / 2, p95: a[Math.ceil(n * 0.95) - 1] };
      }
    }
    console.log(name, phase, ...modes.map((m) => m + ' ' + group[m].submit.median.toFixed(3)));
  }
}

const engine = await chromium.launch({ args });
try {
  assert.equal(engine.version(), browser);
  for (const name of scenes) {
    const { three, motmot } = reference.audit[name];
    const audit = (result.audit[name] = {});
    for (const mode of modes) {
      const [{ samples }] = await trial(engine, name, [mode], true);
      assert.equal(samples.length, three.length);
      for (const [i, sample] of samples.entries()) {
        const label = [name, mode, sample.phase, sample.t].join('/');
        assert.equal(sample.hash, three[i].hash, label + ' pixels');
        const expected = mode === 'fiber' ? reference.audit[name].fiber[i] : motmot[i];
        assert.equal(sample.uploads, expected.uploads, label + ' uploads');
      }
      audit[mode] = samples;
      console.log(name, mode, samples.length, 'verified RGBA frames, draws, triangles and upload bytes');
    }
  }
  for (let round = 0; round < rounds; round++) {
    for (let j = 0; j < scenes.length; j++) {
      const index = (j + round) % scenes.length;
      const order = modes.map((_, i) => modes[(round + index + i) % modes.length]);
      if (Math.floor(round / modes.length) % 2) order.reverse();
      const rows = await trial(engine, scenes[index], order, false);
      for (const row of rows) result.raw.push({ round, ...row });
    }
    console.log('Completed matched round', round + 1);
  }
  for (const name of scenes) summarize(name);
  result.complete = true;
  await writeFile(output, JSON.stringify(result, null, 2));
} finally {
  await engine.close();
}
