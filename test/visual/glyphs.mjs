import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, source;
before(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../../src/', import.meta.url)),
      contents: "export * from './index'; export { Paints, readyPaint, copySprite } from './render/sprites';",
    },
    bundle: true,
    write: false,
    globalName: 'motmot',
  });
  source = bundle.outputFiles[0].text;
  const args = process.env.MOTMOT_ANGLE
    ? ['--enable-gpu', '--use-angle=' + process.env.MOTMOT_ANGLE]
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'];
  browser = await chromium.launch({ args });
});
after(async () => browser?.close());

async function setup(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  return page;
}

test('new digit pairs share individual samples and invalidate on epoch, font and page changes', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Paints, readyPaint, copySprite } = window.motmot;
    const pool = new Paints().beginBatch();
    const box = { width: 28, height: 24, radius: 3, color: '#de4c15' };
    const style = {
      x: 14,
      y: 12,
      align: 'center',
      baseline: 'middle',
      color: '#fff',
      font: '400 12px monospace',
    };
    const get = (value, opts = {}) => pool.get(box, { ...style, value, ...opts }, false);
    const seed = Array.from({ length: 10 }, (_, i) => get(String(i).repeat(2)));
    if (seed.some((p) => !p?.glyphs)) throw Error('expected independent digit samples');
    const images = new Set(seed.flatMap((p) => p.glyphs.map((g) => g.image)));
    const target = new OffscreenCanvas(28, 24).getContext('2d');
    const expected = new OffscreenCanvas(28, 24).getContext('2d');
    expected.font = style.font;
    expected.textAlign = style.align;
    expected.textBaseline = style.baseline;
    let calls = 0;
    const prototype = OffscreenCanvasRenderingContext2D.prototype;
    const fill = prototype.fillText;
    prototype.fillText = function (...args) {
      calls++;
      return fill.apply(this, args);
    };
    try {
      for (let i = 0; i < 100; i++) {
        const text = String(i).padStart(2, '0');
        const paint = get(text);
        if (!paint.glyphs || paint.strip || paint.width !== expected.measureText(text).width)
          throw Error('wrong label layout ' + text);
        for (const c of [target, expected]) {
          c.clearRect(0, 0, 28, 24);
          copySprite(c, paint.corners, 0, 0);
        }
        expected.fillStyle = style.color;
        fill.call(expected, text, 14, 12);
        for (const [j, glyph] of paint.glyphs.entries()) {
          if (!images.has(glyph.image) || glyph.image.label.value !== text[j])
            throw Error('a new combination must only reuse single characters');
          copySprite(target, glyph.image, glyph.left, 0);
        }
        const a = target.getImageData(0, 0, 28, 24).data;
        const b = expected.getImageData(0, 0, 28, 24).data;
        if (a.some((v, j) => v !== b[j])) throw Error('wrong pixels for ' + text);
      }
    } finally {
      prototype.fillText = fill;
    }
    const first = get('27');
    const epoch = get('27', { epoch: 1 });
    document.fonts.dispatchEvent(new Event('loadingdone'));
    pool.beginBatch();
    const reloaded = get('27', { epoch: 1 });
    const sheet = reloaded.glyphs[0].image.canvas;
    sheet.width = sheet.width;
    sheet.dispatchEvent(new Event('contextrestored'));
    const recovered = get('27', { epoch: 1 });
    return {
      calls,
      samples: images.size,
      epoch: first.glyphs[0].image !== epoch.glyphs[0].image,
      font: epoch.glyphs[0].image !== reloaded.glyphs[0].image,
      page: !readyPaint(reloaded) && recovered !== reloaded && readyPaint(recovered),
      fallback:
        !get('中文')?.glyphs && !get('fi', { font: '12px serif' })?.glyphs && !get('17', { x: 5 })?.glyphs,
    };
  });
  assert.equal(result.calls, 0, 'recombination cannot rasterize any new labels');
  assert.ok(result.samples <= 20);
  for (const key of ['epoch', 'font', 'page', 'fallback']) assert.ok(result[key], key);
});

test('one mismatched calibration byte rejects the layout without losing the full label', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Paints, readyPaint, copySprite } = window.motmot;
    const pool = new Paints().beginBatch();
    const box = { width: 28, height: 24, radius: null, color: '#41423f' };
    const style = {
      x: 14,
      y: 12,
      align: 'center',
      baseline: 'middle',
      color: '#ffffff',
      font: '400 12px monospace',
    };
    const proto = OffscreenCanvasRenderingContext2D.prototype;
    const read = proto.getImageData;
    let attempts = 0;
    proto.getImageData = function (...args) {
      const pixels = read.apply(this, args);
      pixels.data[0] ^= 1;
      attempts++;
      return pixels;
    };
    try {
      for (const value of ['13', '31']) {
        const paint = pool.get(box, { ...style, value }, false);
        if (paint?.glyphs || !paint?.strip || !readyPaint(paint)) throw Error('unsafe glyph layout');
        const ctx = new OffscreenCanvas(28, 24).getContext('2d');
        ctx.fillStyle = box.color;
        ctx.fillRect(0, 0, 28, 24);
        copySprite(ctx, paint.strip, paint.left, 0);
        const actual = read.call(ctx, 0, 0, 28, 24).data;
        ctx.fillRect(0, 0, 28, 24);
        ctx.fillStyle = style.color;
        ctx.font = style.font;
        ctx.textAlign = style.align;
        ctx.textBaseline = style.baseline;
        ctx.fillText(value, 14, 12);
        const expected = read.call(ctx, 0, 0, 28, 24).data;
        if (actual.some((v, i) => v !== expected[i])) throw Error('fallback changed the rendered pixels');
      }
    } finally {
      proto.getImageData = read;
    }
    return attempts;
  });
  assert.equal(result, 1, 'a rejected layout must not retry each new string');
});

for (const [digits, dpr] of [
  [2, 1],
  [6, 2],
]) {
  test(`native GPU batches ${digits}-digit labels at DPR ${dpr} with exact pixels and independent hooks`, async (t) => {
    const page = await setup(t);
    const result = await page.evaluate(
      async ({ digits, dpr }) => {
        const { Element, Mot, useElement, configure2DBatching, get2DBatchStats } = window.motmot;
        const width = digits === 2 ? 28 : 60;
        const frames = [];
        async function run(mode) {
          configure2DBatching(mode);
          let lifecycle = [];
          class Cell extends Element {
            state = { phase: 0 };
            rendered() {
              lifecycle.push('mounted', this.props.i);
            }
            updated() {
              lifecycle.push('updated', this.props.i);
            }
            destroyed() {
              lifecycle.push('destroyed', this.props.i);
            }
            render() {
              return (b) => {
                const { phase } = this.state;
                const i = this.props.i;
                const text =
                  phase <= 1
                    ? String((i + phase) % 10).repeat(digits)
                    : String(i)
                        .padStart(2, '0')
                        .repeat(digits / 2);
                b.circleRect([0, 0, width, 24, 3], { fillStyle: '#363842' });
                b.text(text, [width / 2, 12], {
                  font: '400 12pr monospace',
                  fillStyle: '#d5d7ce',
                  textAlign: 'center',
                  textBaseline: 'middle',
                });
              };
            }
          }
          class Board extends Element {
            render() {
              return () => {
                for (let i = 0; i < 100; i++)
                  useElement(Cell, { key: String(i), width, height: 24, alpha: true })({ i }).paste({
                    x: (i % 10) * width,
                    y: Math.floor(i / 10) * 24,
                  });
              };
            }
          }
          const root = new Board({
            width: width * 10,
            height: 240,
            alpha: true,
            pixelRatio: dpr,
            direct: mode === 'native',
          });
          const ctx = root.view.ctx;
          const app = new Mot([root]);
          const stats = [];
          let local = -1;
          try {
            app.render();
            for (const phase of [1, 2]) {
              const pending = Object.values(root.childMap).map((cell) => cell.setState({ phase }));
              app.flush();
              await Promise.all(pending);
              stats.push(get2DBatchStats(ctx.canvas));
              const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
              if (mode === 'canvas') frames.push(pixels);
              else {
                const diff = pixels.findIndex((v, i) => v !== frames[phase - 1][i]);
                if (diff !== -1) throw Error('pixel mismatch in phase ' + phase + ' at byte ' + diff);
              }
            }
            const cell = root.childMap[0].context;
            const rendered = ctx.getImageData(0, 0, width * dpr, 24 * dpr).data;
            const materialized = cell.getImageData(0, 0, width * dpr, 24 * dpr).data;
            local = materialized.findIndex((v, i) => v !== rendered[i]);
          } finally {
            app.destroy();
          }
          return { stats, lifecycle: lifecycle.join(','), local };
        }
        const reference = await run('canvas');
        const current = await run('native');
        return {
          stats: current.stats,
          local: current.local,
          hooks: current.lifecycle === reference.lifecycle,
        };
      },
      { digits, dpr }
    );
    assert.ok(result.hooks);
    assert.equal(result.local, -1);
    const [seed, mixed] = result.stats;
    assert.equal(seed.glyphs, 100 * digits);
    assert.equal(mixed.glyphs - seed.glyphs, 100 * digits);
    assert.ok(seed.glyphEntries > 0 && seed.glyphEntries <= 10 * digits);
    assert.equal(mixed.glyphEntries, seed.glyphEntries);
    assert.equal(mixed.uploads, seed.uploads);
    assert.equal(mixed.draws - seed.draws, 1);
  });
}

test('conservative font bounds keep exact glyphs, but real ink outside a cell rejects them', async (t) => {
  const page = await setup(t);
  const result = await page.evaluate(() => {
    const { Paints } = window.motmot;
    const proto = OffscreenCanvasRenderingContext2D.prototype;
    const measure = proto.measureText;
    const fill = proto.fillText;
    const box = { width: 28, height: 24, radius: 3, color: '#de4c15' };
    const sample = () =>
      new Paints().beginBatch().get(
        box,
        {
          value: '42',
          font: '400 12px monospace',
          align: 'center',
          x: 14,
          y: 12,
          baseline: 'middle',
          color: '#fff',
        },
        false
      );
    let overhang = false;
    try {
      proto.measureText = function (text) {
        const m = measure.call(this, text);
        // Some rasterizers round ink bounds outward before adding the
        // fractional origin. Leave the real advance and all pixels untouched.
        return text.length === 1
          ? { width: m.width, actualBoundingBoxLeft: 1, actualBoundingBoxRight: Math.ceil(m.width) }
          : m;
      };
      proto.fillText = function (text, x, y) {
        fill.call(this, text, x, y);
        if (overhang && text.length === 1) this.fillRect(x - 3, y, 1, 1);
      };
      const clean = sample();
      overhang = true;
      const outside = sample();
      return [clean?.glyphs?.length, !!outside?.strip, !!outside?.glyphs];
    } finally {
      proto.fillText = fill;
      proto.measureText = measure;
    }
  });
  assert.deepEqual(result, [2, true, false]);
});
