// Secondary check for host load and thermal drift. Keep the regular arena's
// independently mounted trials as the primary numbers, especially at startup.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { checkInstanceLane, compile, comparisonModes, instanceMode, rotateModes } from './build.mjs';

const [, , input, ...paths] = process.argv;
if (!input || !paths.length)
  throw Error('Usage: node bench/compare/matched.mjs arena.json [snapshot-directory] matched.json');
const isolated = JSON.parse(await readFile(input, 'utf8'));
const { instances } = isolated;
assert(isolated.complete && !isolated.pacing && !isolated.matched);
assert.equal(isolated.base, instances ? 'mot() ordinary' : 'mot() snapshot');
assert.equal(paths.length, instances ? 1 : 2, 'Only historical comparisons need a snapshot directory');
const output = paths.at(-1);
const { rounds, warmup, frames, backend } = isolated;
const modes = comparisonModes(isolated.sameModel);
assert(Object.keys(isolated.summary).length > 0, 'Missing timed reference scenes');
assert(rounds > 0 && rounds % (2 * modes.length) === 0 && isolated.auditFrames >= warmup + frames);
const sources = {};
for (const mode of modes) {
  const code = instances
    ? await compile(instanceMode(mode))
    : mode === 'before'
    ? await compile('snapshot', false, paths[0])
    : await compile(mode);
  assert.equal(createHash('sha256').update(code).digest('hex'), isolated.scripts[mode]);
  sources[mode] = code;
}

async function exercise({ name, order, reference, width, height, backend, warmup }) {
  if (!crossOriginIsolated) throw Error('Expected an isolated page');
  const sessions = {};
  const pixel = new Uint8Array(4);
  try {
    for (let i = 0; i < reference.length; i++) {
      const { phase, t, triangles, calls } = reference[i];
      await new Promise(requestAnimationFrame);
      for (let position = 0; position < order.length; position++) {
        const mode = order[(position + i) % order.length];
        const canvas = i
          ? sessions[mode].canvas
          : document.body.appendChild(document.createElement('canvas'));
        const start = performance.now();
        const app = i ? sessions[mode].app : await window.lanes[mode].mount(canvas, name);
        if (i) app.step(phase, t);
        const submitted = performance.now();
        const gl = i ? sessions[mode].gl : canvas.getContext('webgl2');
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const end = performance.now();
        if (!i) {
          sessions[mode] = { canvas, gl, app, samples: [] };
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          if (
            gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) !== backend ||
            gl.drawingBufferWidth !== width ||
            gl.drawingBufferHeight !== height
          )
            throw Error('GPU or size changed');
        }
        const stats = app.stats;
        if (
          stats.calls !== calls ||
          stats.triangles !== triangles ||
          (stats.frame !== undefined && stats.frame !== i + 1) ||
          gl.getError() ||
          gl.isContextLost()
        )
          throw Error([mode, phase, t, 'unexpected draw'].join('/'));
        if (!i || t > warmup)
          sessions[mode].samples.push({
            phase,
            t,
            position,
            kind: 'latency',
            submit: submitted - start,
            readback: end - start,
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
            virtualInstances: stats.virtualInstances,
          });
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

const result = { ...isolated, complete: false, matched: true, raw: [], summary: {} };
const browser = await chromium.launch({ args: isolated.args });
try {
  assert.equal(browser.version(), isolated.browser);
  const scenes = Object.keys(isolated.summary);
  for (let round = 0; round < rounds; round++) {
    for (let j = 0; j < scenes.length; j++) {
      const name = scenes[(j + round) % scenes.length];
      const width = name === 'fleet' ? 1280 : 960,
        height = name === 'fleet' ? 900 : 640;
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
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
        const order = rotateModes(modes, round, scenes.indexOf(name));
        for (const mode of order)
          await page.addScriptTag({
            content: sources[mode] + '\n;window.lanes[' + JSON.stringify(mode) + ']=arena;',
          });
        const reference = isolated.audit[name].three.filter((s) => s.t <= frames + warmup);
        const rows = await page.evaluate(exercise, {
          name,
          order,
          reference,
          width,
          height,
          backend,
          warmup,
        });
        assert.deepEqual(errors, []);
        for (const row of rows) {
          if (instances) checkInstanceLane(row.mode, row.samples);
          result.raw.push({ round, ...row });
        }
      } finally {
        await page.close();
      }
    }
    console.log('Completed matched round', round + 1);
  }
  for (const name of scenes) {
    const table = (result.summary[name] = {});
    for (const phase of Object.keys(isolated.summary[name])) {
      const group = (table[phase] = {});
      for (const mode of modes) {
        const rows = result.raw
          .filter((r) => r.mode === mode && r.name === name)
          .flatMap((r) => r.samples.filter((s) => s.phase === phase));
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
  result.complete = true;
  await writeFile(output, JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
