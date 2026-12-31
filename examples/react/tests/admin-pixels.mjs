// Compare independent browser screenshots, not Canvas commands or shared model output alone.
// Captures and readbacks live outside the benchmark process.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const visual = new URL('../../../test/visual/', import.meta.url);
const { PNG } = createRequire(new URL('package.json', visual))('pngjs');
const flows = {
  overview: ['range:7'],
  orders: [
    'filter:pending',
    'sort:amount',
    'pixel:26',
    'pixel:51',
    'pixel:53',
    'top:0',
    'scroll:8',
    'scroll:1',
    'scroll:-1',
    'open:0',
    'ship',
  ],
  inventory: ['filter:low', 'pixel:17', 'pixel:50', 'top:0', 'scroll:1', 'scroll:-1', 'open:0', 'restock'],
};
const threshold = 16;
const percent = (value) => (value * 100).toFixed(3) + '%';

// Rasterizers may disagree on coverage near glyph and curve edges. Also bound
// the signed colour error per 32 × 32 CSS px so a small missing icon or label
// cannot hide behind a large area of matching background.
function compare(a, b, ratio) {
  const { width, height, data } = a;
  assert.deepEqual([b.width, b.height], [width, height]);
  const size = 32 * ratio;
  let maxTile = 0,
    changed = 0,
    total = 0;
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      let r = 0,
        g = 0,
        blue = 0;
      for (let j = y; j < Math.min(y + size, height); j++) {
        for (let i = x; i < Math.min(x + size, width); i++) {
          const pos = (j * width + i) * 4;
          const dr = data[pos] - b.data[pos],
            dg = data[pos + 1] - b.data[pos + 1],
            db = data[pos + 2] - b.data[pos + 2];
          r += dr;
          g += dg;
          blue += db;
          const diff = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
          if (diff > threshold) changed++;
          total += diff;
        }
      }
      maxTile = Math.max(maxTile, Math.abs(r), Math.abs(g), Math.abs(blue));
    }
  }
  return {
    fraction: changed / (width * height),
    mean: total / (width * height),
    tile: maxTile / (size * size * 255),
  };
}

async function save(name, frames) {
  const folder = new URL('results/admin/' + name + '/', visual);
  await mkdir(folder, { recursive: true });
  await Promise.all(
    frames.map(({ png, state }, i) => {
      const file = i === 0 ? 'dom' : 'motmot';
      return Promise.all([
        writeFile(new URL(file + '.png', folder), png),
        writeFile(new URL(file + '.json', folder), JSON.stringify(state, null, 2)),
      ]);
    })
  );
  const [a, b] = frames.map(({ image }) => image);
  if (a.width === b.width && a.height === b.height) {
    const diff = new PNG({ width: a.width, height: a.height });
    for (let i = 0; i < a.data.length; i += 4) {
      const delta = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c])));
      if (delta > threshold) diff.data.writeUInt32BE(0xff1744ff, i);
      else {
        diff.data.fill(180 + Math.round(a.data[i] / 4), i, i + 3);
        diff.data[i + 3] = 255;
      }
    }
    await writeFile(new URL('diff.png', folder), PNG.sync.write(diff));
  }
  return fileURLToPath(folder);
}

async function capture(page, action) {
  if (action) {
    const before = await page.evaluate((id) => {
      const old = window.admin.revision;
      window.admin.act(id);
      return old;
    }, action);
    await page.waitForFunction((old) => window.admin.revision > old, before);
  } else {
    await page.waitForFunction(() => window.admin?.revision >= 1);
  }
  const state = await page.evaluate(() => window.admin.snapshot());
  const png = await page.screenshot({ animations: 'disabled', scale: 'device' });
  return { state, png, image: PNG.sync.read(png) };
}

test('React DOM and pure Motmot agree on admin data, actions and visible pixels', async (t) => {
  const remote = process.env.MOTMOT_REACT_URL;
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    await server?.close();
    assert.deepEqual(errors, []);
  });
  const origin = remote ?? server.resolvedUrls.local[0];
  for (const [lang, width, height, ratio] of [
    ['zh', 1440, 900, 1],
    ['en', 1440, 900, 1],
    ['en', 1280, 840, 2],
  ]) {
    const pages = await Promise.all(
      ['dom', 'motmot'].map(async (mode) => {
        const page = await browser.newPage({
          viewport: { width, height },
          deviceScaleFactor: ratio,
          reducedMotion: 'reduce',
        });
        page.on('pageerror', (err) => errors.push(mode + ' ' + err.message));
        page.setDefaultTimeout(12000);
        return page;
      })
    );
    for (const [name, actions] of Object.entries(flows)) {
      await Promise.all(
        pages.map((page, i) =>
          page.goto(
            new URL('admin/' + (i ? 'motmot' : 'dom') + '.html?page=' + name + '&lang=' + lang, origin).href
          )
        )
      );
      const results = [];
      let previous;
      // Full bilingual workflows at 1x, plus a high-density first view of every page.
      for (const action of [null, ...(ratio === 1 ? actions : [])]) {
        const id = [lang, ratio + 'x', name, (action || 'initial').replace(':', '-')].join('-');
        const frames = await Promise.all(pages.map((page) => capture(page, action)));
        const [dom, canvas] = frames;
        try {
          assert.deepEqual(canvas.state, dom.state);
          assert.equal(dom.state.page, name);
          if (previous) {
            assert.notDeepEqual(dom.state, previous.state, 'The action left application data unchanged');
            assert.ok(!dom.png.equals(previous.png), 'The action did not update the DOM view');
            assert.ok(!canvas.png.equals(previous.native), 'The action did not update the Canvas view');
          } else {
            assert.ok((await pages[0].locator('#app span').count()) > 10);
            assert.equal(await pages[0].locator('#app canvas').count(), 0);
            assert.equal(await pages[1].locator('#app canvas').count(), 1);
            assert.deepEqual([dom.image.width, dom.image.height], [width * ratio, height * ratio]);
          }
          const { fraction, mean, tile } = compare(dom.image, canvas.image, ratio);
          results.push((action || 'initial') + ' ' + percent(fraction));
          assert.ok(
            fraction <= 0.006 && mean <= 0.55 && tile <= 0.07,
            'pixels > ' +
              threshold +
              ': ' +
              percent(fraction) +
              ', mean max channel delta ' +
              mean.toFixed(3) +
              ', worst local colour difference ' +
              percent(tile)
          );
          previous = { state: dom.state, png: dom.png, native: canvas.png };
        } catch (error) {
          const folder = await save(id, frames);
          error.message = id + ' ' + error.message + ' (' + folder + ')';
          throw error;
        }
      }
      t.diagnostic(
        lang + ' ' + ratio + 'x ' + name + ' · max RGB delta > ' + threshold + ' · ' + results.join(', ')
      );
    }
    await Promise.all(pages.map((p) => p.close()));
  }
});
