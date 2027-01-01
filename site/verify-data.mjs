import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents:
        "export { Card, Statistic, Empty, Result, Descriptions, Timeline } from 'motmot-ui/layers'; export { Element, useElement, pickAt } from 'motmot/core';",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    globalName: 'UI',
    write: false,
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--disable-accelerated-2d-canvas'] });
});
after(() => browser?.close());

async function open(t) {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => {
    window.canvas = document.querySelector('canvas');
    window.pixel = (x, y, dpr = 2) => [...canvas.getContext('2d').getImageData(x * dpr, y * dpr, 1, 1).data];
    window.dark = {
      surface: '#101010',
      soft: '#202020',
      accent: '#6699ff',
      text: '#fafafa',
      muted: '#aaaaaa',
    };
    // Observe the actual glyph runs after motmot-text fitting, without depending on OS fonts.
    window.labels = [];
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const fillText = prototype.fillText;
      prototype.fillText = function (text, x, y, ...args) {
        const width = this.measureText(text).width;
        const left = x - (this.textAlign === 'center' ? width / 2 : this.textAlign === 'right' ? width : 0);
        labels.push({ text, left, right: left + width, y, color: this.fillStyle });
        return fillText.call(this, text, x, y, ...args);
      };
    }
    window.runs = (view, props) => {
      labels.length = 0;
      view.init(props);
      return labels.slice();
    };
  });
  return page;
}

test('Card clips composable content in logical body bounds, preserving the header across updates', async (t) => {
  const page = await open(t);
  const actual = await page.evaluate(() => {
    class Board extends UI.Element {
      render() {
        const panel = UI.useElement(UI.Card, { width: 240, height: 100, key: 'panel' });
        return () => {
          panel({ title: this.props.title, extra: 'Open', theme: dark })
            .slot((node) => node.brush.rect([0, 0, '100%', '100%'], { fillStyle: this.props.color }))
            .paste({ x: 10, y: 10 });
        };
      }
    }
    const board = new Board({ canvas, width: 260, height: 120, alpha: true });
    board.init({ title: 'Current', color: '#ff0000' });
    const before = [
      pixel(10, 10),
      pixel(20, 70),
      pixel(22, 58),
      pixel(237, 101),
      pixel(238, 101),
      pixel(40, 102),
    ];
    const labels = runs(board, { title: 'Updated', color: '#00ff00' }).map((r) => r.text);
    const result = { before, labels, body: board.childMap.panel.bodyBounds, after: pixel(22, 58) };
    board.destroy();
    return result;
  });
  const surface = [16, 16, 16, 255],
    red = [255, 0, 0, 255];
  assert.deepEqual(actual, {
    before: [[0, 0, 0, 0], surface, red, red, surface, surface],
    labels: ['Open', 'Updated'],
    body: { x: 12, y: 48, width: 216, height: 44 },
    after: [0, 255, 0, 255],
  });
});

test('Card slot children keep their own state, hit regions and disposal at 1.5x', async (t) => {
  const page = await open(t);
  const actual = await page.evaluate(async () => {
    class Tile extends UI.Element {
      state = { color: '#ff0000' };
      render() {
        return (brush) => brush.rect([0, 0, '100%', '100%'], { fillStyle: this.state.color });
      }
    }
    class Board extends UI.Element {
      render() {
        const panel = UI.useElement(UI.Card, { width: 240, height: 100, key: 'panel' });
        return () => {
          panel({ title: 'Body', theme: dark })
            .slot((card) => {
              const { x, y } = card.bodyBounds;
              const tile = UI.useElement(Tile, { key: 'tile', width: 24, height: 24 });
              tile({}).paste({ x, y });
            })
            .paste({ x: 10, y: 10 });
        };
      }
    }
    const board = new Board({ canvas, width: 260, height: 120, pixelRatio: 1.5 });
    board.init({});
    const card = board.childMap.panel,
      tile = card.childMap.tile;
    const before = pixel(26, 62, 1.5);
    await tile.setState({ color: '#00ff00' });
    const after = pixel(26, 62, 1.5);
    const hit = UI.pickAt(board, 26, 62).target === tile && UI.pickAt(board, 20, 62).target === card;
    board.destroy();
    return { before, after, hit, disposed: tile.disposed };
  });
  assert.deepEqual(actual, { before: [255, 0, 0, 255], after: [0, 255, 0, 255], hit: true, disposed: true });
});

test('Card wraps the body and ellipsizes long titles, extra and the final line independently', async (t) => {
  const page = await open(t);
  const [extra, title, first, last] = await page.evaluate(() => {
    const card = new UI.Card({ canvas, width: 234, height: 96, pixelRatio: 1 });
    const text = '组件库 Component library '.repeat(20);
    const labels = runs(card, { title: text, description: text, extra: text });
    card.destroy();
    return labels;
  });
  assert.ok(title.right + 9 < extra.left);
  assert.ok(first.y < last.y);
  for (const run of [title, extra, last]) assert.match(run.text, /…$/);
  for (const run of [first, last]) assert.ok(run.left >= 12 && run.right <= 222);
});

test('Statistic formats numbers and affixes, removes old trends and fits a long replacement', async (t) => {
  const page = await open(t);
  const { rise, fall, long, missing } = await page.evaluate(() => {
    const view = new UI.Statistic({ canvas, width: 234, height: 92 });
    const rise = runs(view, {
      title: 'Revenue',
      theme: dark,
      value: 12345.6,
      precision: 2,
      trend: 12.8,
      prefix: '¥',
      suffix: '元',
    });
    const fall = runs(view, { value: 0, trend: -3.1, prefix: '', suffix: '' });
    const long = runs(view, { value: '1234'.repeat(12), trend: undefined });
    const missing = runs(view, { value: NaN, trend: Infinity });
    view.destroy();
    return { rise, fall, long, missing };
  });
  assert.deepEqual(
    rise.map((r) => r.text),
    ['+12.8%', 'Revenue', '¥12,345.60元']
  );
  assert.equal(rise[0].color, '#6699ff');
  assert.ok(rise[1].right < rise[0].left);
  assert.deepEqual(
    fall.map((r) => r.text),
    ['-3.1%', 'Revenue', '0.00']
  );
  assert.notEqual(rise[0].color, fall[0].color);
  assert.equal(long.length, 2);
  assert.match(long[1].text, /…$/);
  assert.ok(long[1].right <= 234);
  assert.deepEqual(
    missing.map((r) => r.text),
    ['Revenue', '—']
  );
});

test('Empty localizes its fallback and Result paints distinct status icons with the same message', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(() => {
    const empty = new UI.Empty({ canvas, width: 246, height: 100 });
    const texts = [{}, { locale: 'en' }, { title: 'No records', description: 'Check filters' }].map((p) =>
      runs(empty, p).map((r) => r.text)
    );
    const ink = pixel(123, 25)[3];
    empty.destroy();
    const view = new UI.Result({ canvas, width: 246, height: 100 });
    const icons = ['success', 'error', 'warning', 'info'].map((status) => {
      view.init({ title: 'Result', description: 'Check logs', theme: dark, status });
      return pixel(133, 26).join(',');
    });
    const disabled = runs(view, { disabled: true, title: 'Updated' });
    const faded = pixel(133, 26)[3];
    view.destroy();
    return { texts, ink, icons, faded, title: disabled[0].text };
  });
  assert.deepEqual(result.texts, [['暂无数据'], ['No data'], ['No records', 'Check filters']]);
  assert.ok(result.ink > 0);
  assert.equal(new Set(result.icons).size, 4);
  assert.equal(result.icons.at(-1), '102,153,255,255');
  assert.equal(result.title, 'Updated');
  assert.ok(result.faded > 0 && result.faded < 255);
});

for (const component of ['Descriptions', 'Timeline']) {
  test(
    component + ' keeps columns separate, handles overflow at fractional DPR and clears stale rows',
    async (t) => {
      const page = await open(t);
      const actual = await page.evaluate((name) => {
        const view = new UI[name]({ canvas, width: 234, height: 102 });
        const items = ['done', 'active', 'pending'].map((status) => ({
          label: 'Label '.repeat(15),
          value: 'Value '.repeat(15),
          time: '10:30',
          status,
        }));
        const first = runs(view, { items, theme: dark });
        const ink = [pixel(6, 17), pixel(89, 17), pixel(10, 51), pixel(10, 85)];
        view.resize(200, 66, 1.5);
        const overflow = runs(view, { items: items.concat(items.slice(0, 2)) });
        const size = [canvas.width, canvas.height];
        view.init({ items: [] });
        const clear = canvas
          .getContext('2d')
          .getImageData(0, 0, ...size)
          .data.every((b) => b === 0);
        view.destroy();
        return { first, ink, overflow, size, clear };
      }, component);
      assert.equal(actual.first.length, 6);
      for (let i = 0; i < 6; i += 2) {
        const [left, right] = actual.first.slice(i, i + 2).sort((a, b) => a.left - b.left);
        assert.match(left.text, /…$/);
        assert.equal(left.y, right.y);
        assert.ok(left.right < right.left && right.right <= 234);
      }
      if (component === 'Descriptions') {
        assert.deepEqual(actual.ink.slice(0, 2), [
          [32, 32, 32, 255],
          [16, 16, 16, 255],
        ]);
      } else {
        assert.deepEqual(actual.ink.slice(2), [
          [102, 153, 255, 255],
          [16, 16, 16, 255],
        ]);
      }
      assert.deepEqual(actual.size, [300, 99]);
      assert.equal(actual.overflow.length, 5);
      assert.equal(actual.overflow.at(-1).text, '+3');
      assert.equal(actual.clear, true);
    }
  );
}
