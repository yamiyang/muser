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
  const args = process.env.MOTMOT_ANGLE
    ? ['--enable-gpu', '--use-angle=' + process.env.MOTMOT_ANGLE]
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

test('the first page shares font state without leaking it across styles, epochs or restores', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Sprites, drawLabel, copySprite, fillBox } = window.images;
    const pool = Sprites.mount(true);
    const box = { width: 30, height: 30, radius: 2, color: '#456' };
    const label = {
      font: '12px monospace',
      color: '#ffffff',
      align: 'center',
      baseline: 'middle',
      x: 15,
      y: 15,
    };
    const entries = [
      { ...label, value: '01' },
      { ...label, value: '02' },
      { ...label, value: '02', epoch: 1 },
      { ...label, value: 'W', font: 'invalid 12px ???', align: 'start' },
      { ...label, value: '墨', font: '14px serif' },
      { ...label, value: '03' },
      { ...label, value: 'overhang', font: 'italic 18px monospace' },
    ];
    const api = OffscreenCanvasRenderingContext2D.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(api, 'font');
    let assignments = 0;
    const sprites = [];
    try {
      Object.defineProperty(api, 'font', {
        ...descriptor,
        set(value) {
          assignments++;
          descriptor.set.call(this, value);
        },
      });
      for (const entry of entries.slice(0, 3)) sprites.push(pool.get(box, entry, true));
    } finally {
      Object.defineProperty(api, 'font', descriptor);
    }
    for (const entry of entries.slice(3)) sprites.push(pool.get(box, entry, true));
    const verify = () =>
      sprites.every((sprite, i) => {
        const expected = new OffscreenCanvas(30, 30).getContext('2d');
        fillBox(expected, box);
        const width = drawLabel(expected, entries[i]);
        const output = new OffscreenCanvas(30, 30).getContext('2d');
        copySprite(output, sprite, 0, 0);
        const ref = expected.getImageData(0, 0, 30, 30).data;
        return width === sprite.width && output.getImageData(0, 0, 30, 30).data.every((n, j) => n === ref[j]);
      });
    const before = verify();
    const pages = new Set(sprites.map((s) => s.canvas));
    for (const canvas of pages) {
      canvas.width = canvas.width;
      canvas.dispatchEvent(new Event('contextrestored'));
    }
    return { assignments, pages: pages.size, before, after: verify(), distinct: sprites[1] !== sprites[2] };
  });
  assert.deepEqual(result, { assignments: 2, pages: 1, before: true, after: true, distinct: true });
});

test('one failed restore cannot invalidate the rest of the page or its other alpha mode', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Sprites, ready } = window.images;
    const pool = Sprites.mount(true);
    const box = { width: 24, height: 16, radius: null, color: '#123456' };
    const label = {
      value: '0',
      font: '10px monospace',
      color: '#fff',
      align: 'center',
      baseline: 'middle',
      x: 12,
      y: 8,
    };
    const first = pool.get(box, label, true, false);
    const entries = ['0', '1', '2', '3'].map((value) => pool.get(box, { ...label, value }, true, true));
    const { context, canvas } = entries[0];
    const original = context.drawImage;
    let calls = 0;
    const restore = () => {
      canvas.width = canvas.width;
      canvas.dispatchEvent(new Event('contextrestored'));
    };
    try {
      context.drawImage = function (...args) {
        if (++calls === 2) throw Error('failed scratch copy');
        original.apply(this, args);
      };
      restore();
    } finally {
      context.drawImage = original;
    }
    const partial = entries.map(ready);
    const retry = pool.get(box, { ...label, value: '1' }, true, true);
    const other = pool.get(box, label, true, false);
    restore();
    const isolated = Sprites.mount(false).get(box, label, true);
    return {
      partial,
      replaced: retry !== entries[1] && ready(retry),
      same: other === first,
      recovered: entries.every(ready),
      incremental: [isolated.canvas.width, isolated.canvas.height],
    };
  });
  assert.deepEqual(result, {
    partial: [true, false, true, true],
    replaced: true,
    same: true,
    recovered: true,
    incremental: [24, 16],
  });
});

test('only identical immutable typography shares measurements across backgrounds', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Sprites } = window.images;
    const pool = Sprites.mount(true);
    const label = {
      value: '99',
      font: '12px monospace',
      color: '#fff',
      align: 'center',
      baseline: 'middle',
      x: 18,
      y: 12,
    };
    const get = (color, changes = {}) =>
      pool.get({ width: 36, height: 24, radius: null, color }, { ...label, ...changes }, true);
    const api = OffscreenCanvasRenderingContext2D.prototype;
    const measure = api.measureText;
    let reads = 0;
    const face = new FontFace('IndependentFace', 'local("Arial")');
    try {
      api.measureText = function (...args) {
        reads++;
        return measure.apply(this, args);
      };
      const a = get('#111');
      const b = get('#222');
      const simple = reads;
      get('#333', { epoch: 2 });
      get('#444', { font: '14px monospace', epoch: 2 });
      const changed = reads;
      document.fonts.add(face);
      get('#555');
      get('#666');
      return { simple, changed, withFaces: reads - changed, width: a.width === b.width, different: a !== b };
    } finally {
      document.fonts.delete(face);
      api.measureText = measure;
    }
  });
  assert.deepEqual(result, { simple: 1, changed: 3, withFaces: 2, width: true, different: true });
});
