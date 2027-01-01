// After npm run build, from the repository root:
// node test/visual/element-cull.mjs [--baseline=/path/to/old/dist] [--rounds=7] [--rotation=0.01]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const { values } = parseArgs({
  options: {
    baseline: { type: 'string' },
    rounds: { type: 'string', default: '7' },
    rotation: { type: 'string', default: '0' },
  },
});
const rounds = Number(values.rounds);
assert(Number.isSafeInteger(rounds) && rounds > 0, 'Expected a positive integer for --rounds');
const rotation = Number(values.rotation);
assert(Number.isFinite(rotation), 'Expected an angle in radians');
const scene = { rows: 300, columns: 5, cell: 112, row: 32, visible: 11, steps: 24, rotation };
const sources = { current: fileURLToPath(new URL('../../dist/', import.meta.url)) };
if (values.baseline) sources.baseline = resolve(values.baseline);
const bundles = {};
for (const [name, dir] of Object.entries(sources)) {
  const result = await build({
    entryPoints: [resolve(dir, 'index.js')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'core',
  });
  bundles[name] = result.outputFiles[0].text;
}

// Only installed in a separate page for the per-frame pixel and native call audit.
function instrument() {
  const count = (window.calls = { htmlCanvas: 0, offscreenCanvas: 0, drawImage: 0, fillText: 0 });
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function (...args) {
    const node = create.apply(this, args);
    if (node instanceof HTMLCanvasElement) count.htmlCanvas++;
    return node;
  };
  window.OffscreenCanvas = new Proxy(OffscreenCanvas, {
    construct(target, args, receiver) {
      const canvas = Reflect.construct(target, args, receiver);
      count.offscreenCanvas++;
      return canvas;
    },
  });
  for (const api of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    for (const method of ['drawImage', 'fillText']) {
      const fn = api.prototype[method];
      api.prototype[method] = function (...args) {
        count[method]++;
        return fn.apply(this, args);
      };
    }
  }
}

async function run({ rows, columns, cell, row, visible, steps, rotation, audit }) {
  const { Element, Mot, useElement } = window.core;
  const width = columns * cell;
  class Cell extends Element {
    render() {
      return (b) => {
        b.rect([0, 0, cell, row], { fillStyle: '#edf4fb' });
        b.text(this.props.label, [8, 21], { font: '14pr monospace', fillStyle: '#193c5e' });
      };
    }
  }
  class Row extends Element {
    render() {
      return () => {
        for (let j = 0; j < columns; j++) {
          const item = useElement(Cell, { key: String(j), width: cell, height: row });
          item({ label: 'R' + this.props.index + ' C' + j }).paste({ x: j * cell });
        }
      };
    }
  }
  class List extends Element {
    state = { top: 0 };
    render() {
      return () => {
        const top = this.state.top;
        // Every update places every row. The app does no visibility checks.
        for (let index = 0; index < rows; index++) {
          const item = useElement(Row, { key: String(index), width, height: row });
          const child = item({ index });
          if (rotation) child.rotate({ angle: rotation });
          child.paste({ y: index * row - top });
        }
      };
    }
  }
  let canvas, list, app;
  const frames = [];
  async function frame(phase, top) {
    await new Promise(requestAnimationFrame);
    const start = performance.now();
    let pending;
    if (phase === 'mount') {
      canvas = document.createElement('canvas');
      document.body.append(canvas);
      list = new List({ canvas, width, height: visible * row });
      app = new Mot([list]);
      app.render();
    } else {
      pending = list.setState({ top });
      app.flush();
    }
    const ms = performance.now() - start;
    await pending;
    if (audit) {
      frames.push({ phase, top, calls: { ...window.calls }, png: canvas.toDataURL() });
      for (const key in window.calls) window.calls[key] = 0;
    } else frames.push({ phase, ms });
  }
  try {
    await frame('mount', 0);
    for (let i = 1; i <= steps; i++) await frame('scroll', (i * row) / 2);
    await frame('jump', (rows - visible) * row);
    await frame('restore', 0);
    return frames;
  } finally {
    app?.destroy();
  }
}

const browser = await chromium.launch();
async function sample(name, audit) {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  try {
    if (audit) await page.evaluate(instrument);
    await page.addScriptTag({ content: bundles[name] });
    return await page.evaluate(run, { ...scene, audit });
  } finally {
    await page.close();
  }
}

function median(numbers) {
  const a = [...numbers].sort((x, y) => x - y);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
}
const phases = ['mount', 'scroll', 'jump', 'restore', 'total'];
const group = (frames, phase) => frames.filter((f) => phase === 'total' || f.phase === phase);
const sum = (list, value) => list.reduce((n, item) => n + value(item), 0);
const round = (n) => Math.round(n * 1000) / 1000;
const report = {
  chromium: browser.version(),
  scene,
  rounds,
  measurement:
    'Synchronous mount or setState + flush, ms. One update per rAF, fresh page per round. Excludes paint presentation, frame waits, teardown and audit. Scroll spans 24 half-row steps. Native counts include the root and count objects created, not GPU memory.',
  results: {},
};
try {
  const names = Object.keys(bundles);
  const samples = {};
  let reference;
  for (const name of names) {
    samples[name] = [];
    const audit = await sample(name, true);
    const hashes = audit.map(({ png }) => {
      const { data, width, height } = PNG.sync.read(Buffer.from(png.split(',')[1], 'base64'));
      assert.equal(width, scene.cell * scene.columns);
      assert.equal(height, scene.row * scene.visible);
      return createHash('sha256').update(data).digest('hex');
    });
    assert.equal(hashes.at(-1), hashes[0], name + ' failed to restore the original viewport');
    assert.equal(new Set(hashes).size, hashes.length - 1, name + ' stale scroll output');
    if (reference)
      hashes.forEach((hash, i) => assert.equal(hash, reference[i], 'RGBA mismatch at top ' + audit[i].top));
    reference = hashes;
    const calls = {};
    for (const phase of phases) {
      const frames = group(audit, phase);
      calls[phase] = Object.fromEntries(
        Object.keys(frames[0].calls).map((key) => [key, sum(frames, (f) => f.calls[key])])
      );
    }
    assert(calls.mount.drawImage && calls.mount.fillText && calls.mount.htmlCanvas, 'Missing native calls');
    report.results[name] = { calls, medianMs: {} };
  }
  report.matchedFrames = values.baseline ? reference.length : null;
  for (let i = 0; i < rounds; i++) {
    if (i) names.reverse();
    for (const name of names) samples[name].push(await sample(name, false));
  }
  for (const name of names) {
    const { medianMs } = report.results[name];
    for (const phase of phases) {
      const totals = samples[name].map((frames) => sum(group(frames, phase), (f) => f.ms));
      medianMs[phase] = round(median(totals));
      if (phase === 'scroll') medianMs.scrollPerStep = round(median(totals) / scene.steps);
    }
  }
  if (values.baseline) {
    const { current, baseline } = report.results;
    report.deltaMs = Object.fromEntries(
      phases.map((p) => [p, round(current.medianMs[p] - baseline.medianMs[p])])
    );
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
