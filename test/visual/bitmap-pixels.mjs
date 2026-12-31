// Compare packed pictures to the original private-canvas painters. Both
// paths use the same browser and font rasterizer, including antialiasing.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, source;
before(async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../../src/index.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'motmot',
  });
  source = bundle.outputFiles[0].text;
  const args = process.env.MOTMOT_ANGLE ? ['--enable-gpu', '--use-angle=' + process.env.MOTMOT_ANGLE] : [];
  browser = await chromium.launch({ args });
});
after(async () => browser?.close());

async function compare(t, scenario) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const result = await page.evaluate(async (scenario) => {
    const { Element, Mot, useElement } = window.motmot;
    async function draw(direct) {
      const canvas = document.createElement('canvas');
      const widths = [],
        readings = [],
        frames = [];
      class Tile extends Element {
        state = { active: false };
        render() {
          return (b) => {
            const active = this.state.active !== this.props.reverse;
            if (scenario === 'opaque') {
              if (active) b.rect([0, 0, 48, 24], { fillStyle: '#2255dd' });
              return;
            }
            const fields = {
              font: '16px sans-serif',
              value: active ? 'Test' : 'Box',
              color: '#ffffff',
              align: 'center',
              baseline: 'middle',
              x: 24,
              y: 12,
            };
            let label = fields;
            if (scenario === 'accessor') {
              let n = 0;
              Object.defineProperty(fields, 'x', { get: () => (++n > 1 ? 44 : 24) });
              Object.defineProperty(fields, 'epoch', {
                get() {
                  throw Error('Rendering a dynamic label must not evaluate a cache hint');
                },
              });
            }
            if (scenario === 'inherited') label = Object.create(fields);
            if (scenario === 'hidden') Object.defineProperty(label, 'value', { enumerable: false });
            if (scenario === 'extra')
              Object.defineProperty(label, 'unused', {
                enumerable: true,
                get() {
                  throw Error('Unrelated metadata must not be read');
                },
              });
            if (scenario === 'path') b.circleRect([0, 0, 48, 24, 5], { fillStyle: '#1746ec' });
            widths.push(b.paintLabel(label));
            if (scenario === 'path') {
              const c = b.ctx;
              readings.push(c.isPointInPath(1, 1), c.isPointInPath(24, 12));
              c.fillStyle = '#e81831';
              c.fillRect(5, 2, 8, 4);
            }
          };
        }
      }
      class Board extends Element {
        render() {
          return () => {
            for (let i = 0; i < 2; i++)
              useElement(Tile, { key: String(i), width: 48, height: 24, direct })({
                reverse: i === 1,
              }).paste({ x: i * 48 });
          };
        }
      }
      const board = new Board({ canvas, width: 96, height: 24, pixelRatio: 1, backgroundColor: '#ffffff' });
      const app = new Mot([board]);
      try {
        app.render();
        const capture = () => frames.push(canvas.getContext('2d').getImageData(0, 0, 96, 24).data);
        capture();
        for (const active of [true, false]) {
          const pending = Object.values(board.childMap).map((tile) => tile.setState({ active }));
          app.flush();
          await Promise.all(pending);
          capture();
        }
        return { widths, readings, frames };
      } finally {
        app.destroy();
      }
    }
    const reference = await draw(false),
      current = await draw(true);
    const firstDiff = current.frames.map((bytes, i) =>
      bytes.findIndex((v, j) => v !== reference.frames[i][j])
    );
    const corner = current.frames.map((bytes) => [...bytes.slice(0, 4)]);
    return {
      firstDiff,
      corner,
      widths: current.widths,
      expected: reference.widths,
      readings: current.readings,
    };
  }, scenario);
  assert.deepEqual(
    result.firstDiff,
    [-1, -1, -1],
    'First differing RGBA byte at mount and two state updates'
  );
  assert.deepEqual(result.widths, result.expected);
  if (scenario === 'opaque') {
    assert.deepEqual(result.corner, [
      [0, 0, 0, 255],
      [34, 85, 221, 255],
      [0, 0, 0, 255],
    ]);
  } else {
    assert.equal(result.widths.length, 6);
    assert.ok(result.widths.every((width) => width > 0));
  }
  if (scenario === 'path') assert.deepEqual(result.readings, Array(6).fill([false, true]).flat());
}

test('empty default-opaque leaves stay black before and after a fill', (t) => compare(t, 'opaque'));
test('labels with inherited fields retain glyphs and measurements', (t) => compare(t, 'inherited'));
test('non-enumerable label text remains visible', (t) => compare(t, 'hidden'));
test('label caching never evaluates unrelated getters', (t) => compare(t, 'extra'));
test('commands after a staged label see the current path and all preceding pixels', (t) =>
  compare(t, 'path'));

test('dynamic label fields keep native read order and bypass the cache', (t) => compare(t, 'accessor'));
