import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = resolve(root, '../..');
const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    rounds: { type: 'string', default: '6' },
    frames: { type: 'string', default: '24' },
    hardware: { type: 'boolean' },
    auditOnly: { type: 'boolean' },
    out: { type: 'string' },
  },
});
const rounds = Number(values.rounds),
  frames = Number(values.frames),
  warmup = 3;
assert(Number.isInteger(rounds) && rounds >= 1 && Number.isInteger(frames) && frames >= 1);
const settings = { bundle: true, write: false, minify: true, format: 'iife' };
async function runtime(label, dir) {
  const { outputFiles } = await build({
    ...settings,
    globalName: label,
    stdin: {
      contents:
        (dir ? '' : "export {mot} from './src/index.ts';") +
        "export * as THREE from 'three';export {Mot} from 'motmot/core';export {ThreeComponent,ThreeStage} from './src/index.ts';",
      resolveDir: dir ? resolve(dir, 'packages/motmot-three') : root,
    },
    alias: dir ? { 'motmot/core': resolve(dir, 'dist/index.js') } : undefined,
    nodePaths: [resolve(root, 'node_modules')],
  });
  return outputFiles[0].text;
}
function git(...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}
const base = values.base && git('rev-parse', '--verify', '--end-of-options', values.base + '^{commit}');
async function previous() {
  const dir = await mkdtemp(resolve(tmpdir(), 'motmot-scenes-'));
  try {
    const files = git(
      'ls-tree',
      '-r',
      '--name-only',
      base,
      '--',
      'tsconfig.build.json',
      'tsconfig.json',
      'src',
      'packages/motmot-three/src'
    );
    for (const name of files.split('\n')) {
      const file = resolve(dir, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, execFileSync('git', ['-C', repo, 'show', base + ':' + name]));
    }
    execFileSync(process.execPath, [
      resolve(repo, 'node_modules/typescript/bin/tsc'),
      '-p',
      resolve(dir, 'tsconfig.build.json'),
    ]);
    return await runtime('baseline', dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const sources = {
  current: await runtime('candidate'),
  before: base ? await previous() : null,
  scenes: (
    await build({
      ...settings,
      globalName: 'scenes',
      stdin: {
        contents:
          "export {motion} from './motion.js'; export {corridor} from './corridor.js';export {churn,transparent} from './churn.js';",
        resolveDir: resolve(root, 'bench'),
      },
    })
  ).outputFiles[0].text,
};
const modes = base ? ['hand', 'before', 'motmot'] : ['hand', 'motmot'];
const cases = ['motion', 'corridor', 'churn', 'transparent'];
const browser = await chromium.launch({
  args: values.hardware
    ? process.platform === 'darwin'
      ? ['--use-gl=angle', '--use-angle=metal']
      : ['--enable-gpu']
    : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});

async function exercise({ name, modes, audit, frames, warmup }) {
  if (!crossOriginIsolated) throw Error('High-resolution clock unavailable');
  const reference = [],
    result = {};
  function diff(a, b) {
    const aa = new Uint32Array(a.buffer),
      bb = new Uint32Array(b.buffer);
    let n = 0;
    for (let i = 0; i < aa.length; i++) if (aa[i] !== bb[i]) n++;
    return n;
  }
  for (const mode of modes) {
    const scene = window.scenes[name](mode === 'before' ? window.baseline : window.candidate);
    const { width, height } = scene;
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const samples = [],
      pixel = new Uint8Array(4);
    let gl, last;
    try {
      for (let t = 0; t <= (audit ? 6 : warmup + frames); t++) {
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        if (t === 0) scene.mount(canvas, mode === 'hand' ? 'hand' : 'motmot');
        else scene.step(t);
        const end = performance.now();
        gl ??= canvas.getContext('webgl2');
        const data = audit ? new Uint8Array(width * height * 4) : pixel;
        gl.readPixels(0, 0, audit ? width : 1, audit ? height : 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
        const read = performance.now();
        if (
          gl.getError() !== gl.NO_ERROR ||
          gl.drawingBufferWidth !== width ||
          gl.drawingBufferHeight !== height
        )
          throw Error('WebGL error or wrong viewport');
        const stats = scene.stats;
        if (!stats.calls || !stats.triangles) throw Error('Empty draw');
        if (audit) {
          if (mode === 'hand') reference.push(data);
          samples.push({
            t,
            ...stats,
            changed: last ? diff(data, last) : null,
            delta: diff(data, reference[t]),
          });
          last = data;
        } else if (t === 0 || t > warmup)
          samples.push({ t, submit: end - start, readback: read - start, ...stats });
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      result[mode] = { backend: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden', samples };
    } finally {
      scene.destroy();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    }
  }
  return result;
}
async function trial(name, runModes, audit = false) {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const url = 'http://localhost/three-bench';
    await page.route(url, (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
        body: '<!doctype html><body></body>',
      })
    );
    await page.goto(url);
    await page.context().setOffline(true);
    if (runModes.some((m) => m !== 'before')) await page.addScriptTag({ content: sources.current });
    if (runModes.includes('before')) await page.addScriptTag({ content: sources.before });
    await page.addScriptTag({ content: sources.scenes });
    const res = await page.evaluate(exercise, { name, modes: runModes, audit, frames, warmup });
    assert.deepEqual(errors, []);
    return res;
  } finally {
    await page.close();
  }
}
function quantiles(values) {
  const a = values.sort((a, b) => a - b),
    n = a.length;
  return { median: (a[(n - 1) >> 1] + a[n >> 1]) / 2, p95: a[Math.ceil(n * 0.95) - 1] };
}
function summarize(samples) {
  return Object.fromEntries(
    ['mount', 'frame'].map((phase) => {
      const rows = samples.filter((x) => (x.t === 0) === (phase === 'mount'));
      return [
        phase,
        {
          n: rows.length,
          ...Object.fromEntries(
            ['submit', 'readback', 'calls', 'triangles'].map((k) => [k, quantiles(rows.map((x) => x[k]))])
          ),
        },
      ];
    })
  );
}
const report = {
  browser: browser.version(),
  base,
  revision: git('rev-parse', 'HEAD'),
  dirty: !!git('status', '--porcelain'),
  modes,
  rounds,
  frames,
  warmup,
  audit: {},
  summary: {},
  raw: [],
};
try {
  for (const name of cases) {
    const result = (report.audit[name] = await trial(name, modes, true));
    for (const mode of modes) {
      const rows = result[mode].samples;
      console.log(
        name,
        mode,
        'pixel differences',
        rows.map((r) => r.delta),
        'triangles',
        rows[0].triangles
      );
      assert(
        rows.every((x, i) => x.delta === 0 && x.triangles === result.hand.samples[i].triangles),
        name + ' ' + mode + ' incorrect frame'
      );
      assert(
        rows.slice(1).every((x) => x.changed > 0),
        name + ' static frame'
      );
    }
  }
  if (!values.auditOnly) {
    for (let r = 0; r < rounds; r++) {
      for (let i = 0; i < cases.length; i++) {
        const name = cases[(i + r) % cases.length];
        const order = modes.map((_, j) => modes[(j + r) % modes.length]);
        if (Math.floor(r / modes.length) % 2) order.reverse();
        for (const mode of order) {
          const result = await trial(name, [mode]);
          report.raw.push({ name, mode, round: r, ...result[mode] });
        }
      }
      console.log('round', r + 1, 'of', rounds);
    }
    for (const name of cases) {
      const summary = (report.summary[name] = {});
      for (const mode of modes) {
        const samples = report.raw
          .filter((x) => x.name === name && x.mode === mode)
          .flatMap((x) => x.samples);
        summary[mode] = summarize(samples);
        const { mount, frame } = summary[mode];
        console.log(name, mode, 'mount', mount.submit, 'frame', frame.submit, 'readback', frame.readback);
      }
    }
  }
} finally {
  await browser.close();
  if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2) + '\n');
}
