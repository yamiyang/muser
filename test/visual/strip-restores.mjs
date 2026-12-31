import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

async function setup(t) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../../src/render/sprites.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'images',
  });
  const args = process.env.MUSER_ANGLE
    ? ['--enable-gpu', '--use-angle=' + process.env.MUSER_ANGLE]
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'];
  const browser = await chromium.launch({ args });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return page;
}

test('restoring an atlas cannot revive a borrowed text strip from an older generation', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Paints, Sprites, ready, readyPaint } = window.images;
    const box = { width: 48, height: 24, radius: 3, color: '#474849' };
    const pool = new Sprites().beginBatch(true);
    let source;
    for (let i = 0; i < 32 && !source?.region; i++) {
      const label = {
        value: String(i),
        font: '12px monospace',
        color: '#ffffff',
        align: 'center',
        baseline: 'middle',
        x: 24,
        y: 12,
      };
      source = pool.get(box, label, true, false);
    }
    if (!source?.region) throw Error('expected a packed glyph run');
    const paints = new Paints().beginBatch(true, pool);
    const get = () => paints.get(box, source.label, false);
    const original = get();
    if (original?.strip?.canvas !== source.canvas) throw Error('expected a borrowed strip');
    const status = () => [ready(source), readyPaint(original)];
    const initial = status();

    // A restored canvas is blank. Fail scratch allocation on the first attempt.
    const canvas = source.canvas;
    canvas.width = canvas.width;
    source.region.sheet.tile = undefined;
    const allocate = OffscreenCanvas.prototype.getContext;
    try {
      OffscreenCanvas.prototype.getContext = () => null;
      canvas.dispatchEvent(new Event('contextrestored'));
    } finally {
      OffscreenCanvas.prototype.getContext = allocate;
    }
    const failed = status();
    canvas.dispatchEvent(new Event('contextrestored'));
    const recovered = status();
    const fresh = get();
    return { initial, failed, recovered, replaced: fresh !== original && readyPaint(fresh) };
  });
  assert.deepEqual(result.initial, [true, true]);
  assert.deepEqual(result.failed, [false, false]);
  assert.deepEqual(result.recovered, [true, false]);
  assert.ok(result.replaced, 'the next lookup must discard the stale paint');
});

test('mount paints clipped runs onto shared pages and restores them from local pixels', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Sprites, ready } = window.images;
    const pool = Sprites.mount();
    const box = { width: 36, height: 22, radius: 3.5, color: '#123456' };
    const writes = new Map();
    const api = OffscreenCanvasRenderingContext2D.prototype;
    const text = api.fillText;
    const fill = api.fill;
    let fills = 0;
    api.fillText = function (...args) {
      writes.set(this.canvas, (writes.get(this.canvas) ?? 0) + 1);
      return text.apply(this, args);
    };
    api.fill = function (...args) {
      fills++;
      return fill.apply(this, args);
    };
    const runs = [];
    try {
      for (let i = 0; i < 72; i++) {
        const label = {
          value: (i % 5 ? '' : 'overflow') + i,
          font: '13px monospace',
          color: '#ffffff',
          align: 'center',
          baseline: 'middle',
          x: 18,
          y: 11,
        };
        const run = pool.get(box, label, true);
        if (run.region) runs.push(run);
      }
    } finally {
      api.fillText = text;
      api.fill = fill;
    }
    const { canvas, context } = runs[0];
    const bytes = () => context.getImageData(0, 0, canvas.width, canvas.height).data;
    const before = bytes();
    const generations = runs.map((r) => r.revision);
    canvas.width = canvas.width;
    canvas.dispatchEvent(new Event('contextrestored'));
    return {
      shared: writes.get(canvas),
      fills,
      diff: bytes().findIndex((v, i) => v !== before[i]),
      fresh: runs.every((r, i) => ready(r) && r.revision > generations[i]),
    };
  });
  assert.ok(result.shared > 48, 'most labels should go straight to the mount atlas');
  assert.ok(result.fills < 16, 'rounded backgrounds should be reused across distinct labels');
  assert.equal(result.diff, -1);
  assert.equal(result.fresh, true);
});

test('mount shares exact local runs when the context cannot report a lost page', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Sprites } = window.images;
    const api = OffscreenCanvasRenderingContext2D.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(api, 'isContextLost');
    try {
      delete api.isContextLost;
      const pool = Sprites.mount();
      const box = { width: 26, height: 22, radius: 1.5, color: '#fb6342' };
      const label = {
        value: 'overhang48',
        font: 'italic 13px monospace',
        color: '#ffffff',
        align: 'center',
        baseline: 'middle',
        x: 13,
        y: 11,
      };
      for (let i = 0; i < 48; i++) pool.get(box, { ...label, value: String(i) }, true);
      const image = pool.get(box, label, true);
      return {
        local: !image.region && image.canvas.width === 26 && image.canvas.height === 22,
        shared: pool.get(box, label, true) === image,
      };
    } finally {
      if (descriptor) Object.defineProperty(api, 'isContextLost', descriptor);
    }
  });
  assert.deepEqual(result, { local: true, shared: true });
});
