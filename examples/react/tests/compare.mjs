import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

async function open(t, { mobile = false, lang = 'zh' } = {}) {
  const remote = process.env.MUSER_REACT_URL;
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  const page = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: mobile ? { width: 375, height: 812 } : { width: 1360, height: 900 },
    hasTouch: mobile,
  });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('404')) errors.push(message.text());
  });
  t.after(async () => {
    await browser.close();
    await server?.close();
    assert.deepEqual(errors, []);
  });
  const url = new URL(remote ?? server.resolvedUrls.local[0]);
  url.searchParams.set('compare', '1');
  url.searchParams.set('lang', lang);
  await page.goto(url.href);
  await page.waitForSelector('#race-play[aria-pressed=false]');
  await ready(page, 0);
  return page;
}

async function ready(page, count) {
  await page.waitForFunction((target) => {
    const step = document.querySelector('#race-step');
    return step && !step.disabled && Number(document.querySelector('#race-count').textContent) === target;
  }, count);
  if (count === 0) assert.equal(await page.locator('#race-pure-direct').textContent(), '0');
}

// Compare tile interiors with a reference drawn from the DOM's current labels and colors.
// Sample backing pixels so the same check works when CSS scales the boards down.
async function grid(page) {
  const { labels, reactErrors, pureErrors } = await page.evaluate(() => {
    const width = 600,
      height = 312;
    const cells = Array.from(document.querySelectorAll('[data-race=dom] span'));
    const reference = document.createElement('canvas');
    reference.width = width;
    reference.height = height;
    const ctx = reference.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels = cells.map((cell, i) => {
      const style = getComputedStyle(cell);
      const x = (i % 20) * 30,
        y = Math.floor(i / 20) * 26;
      ctx.fillStyle = style.backgroundColor;
      ctx.fillRect(x, y, 28, 24);
      ctx.font = style.fontSize + ' ' + style.fontFamily;
      ctx.fillStyle = style.color;
      ctx.fillText(cell.textContent, x + 14, y + 12);
      return cell.textContent;
    });
    const pixels = (c) => new Uint32Array(c.getImageData(0, 0, width, height).data.buffer);
    const expected = pixels(ctx);
    function mismatches(renderer) {
      const canvas = document.querySelector('canvas[data-race="' + renderer + '"]');
      if (!canvas || canvas.width !== width || canvas.height !== height) {
        throw new Error('Expected a 600 × 312 grid for ' + renderer);
      }
      const actual = pixels(canvas.getContext('2d'));
      return labels.flatMap((_, i) => {
        const offset = Math.floor(i / 20) * 26 * width + (i % 20) * 30;
        for (let y = 3; y < 21; y++) {
          for (let x = 3; x < 25; x++) {
            const at = offset + y * width + x;
            if (actual[at] !== expected[at]) return [i];
          }
        }
        return [];
      });
    }
    return { labels, reactErrors: mismatches('muser'), pureErrors: mismatches('pure') };
  });
  assert.equal(labels.length, 240);
  assert.deepEqual(reactErrors, [], 'React + Muser pixels differ from DOM text or colors');
  assert.deepEqual(pureErrors, [], 'Pure Muser pixels differ from DOM text or colors');
  return labels;
}

const changed = (before, after) => after.flatMap((value, index) => (value !== before[index] ? [index] : []));

async function counters(page, paints, directCells = 0) {
  const { react, pure, times } = await page.evaluate(() => {
    const read = (name) => parseFloat(document.getElementById('race-' + name).textContent);
    return {
      react: [read('painted'), read('reused')],
      pure: [read('pure-painted'), read('pure-reused'), read('pure-direct')],
      times: [read('dom-ms'), read('muser-ms'), read('pure-ms')],
    };
  });
  assert.deepEqual(react, [paints, 252 - paints], 'React + Muser layer counts');
  const purePaints = directCells || paints;
  assert.deepEqual(pure, [purePaints, 252 - purePaints, directCells], 'Pure Muser layer counts');
  assert.ok(times.every((ms) => Number.isFinite(ms) && ms >= 0));
}

test('React DOM, React + Muser and pure Muser agree with and without layer caching', async (t) => {
  const page = await open(t);
  const initial = await grid(page);
  assert.deepEqual(
    initial,
    Array.from({ length: 240 }, (_, i) => String(i % 100).padStart(2, '0'))
  );
  const step = page.locator('#race-step');
  await step.click();
  await ready(page, 1);
  const first = await grid(page);
  assert.deepEqual(changed(initial, first), [0]);
  assert.equal(first[0], '01');
  await counters(page, 2, 1);
  await step.click();
  await ready(page, 2);
  assert.deepEqual(changed(first, await grid(page)), [73]);
  await counters(page, 2, 1);
  await page.locator('#race-cache').click();
  await page.waitForSelector('#race-cache[aria-pressed=false]');
  assert.ok(await page.locator('#race-direct').isDisabled());
  await ready(page, 0);
  assert.deepEqual(await grid(page), initial);
  await step.click();
  await ready(page, 1);
  assert.deepEqual(await grid(page), first);
  await counters(page, 252);
  await page.locator('#race-reset').click();
  await ready(page, 0);
  assert.deepEqual(await grid(page), initial);
});

// The two canvas renderers share a thread. Attribute drawImage calls by following
// their source surfaces back from the pure Muser root after the paused step.
async function traceStep(page) {
  await page.evaluate(() => {
    const sources = new Map();
    const restore = [];
    for (const Context of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const original = Context.prototype.drawImage;
      Context.prototype.drawImage = function (source, ...args) {
        if (!sources.has(this.canvas)) sources.set(this.canvas, []);
        sources.get(this.canvas).push(source);
        return original.call(this, source, ...args);
      };
      restore.push(() => {
        Context.prototype.drawImage = original;
      });
    }
    window.finishTrace = () => {
      for (const reset of restore) reset();
      delete window.finishTrace;
      const root = document.querySelector('canvas[data-race=pure]');
      const seen = new Set([root]);
      let total = 0;
      for (const target of seen) {
        for (const source of sources.get(target) ?? []) {
          seen.add(source);
          total++;
        }
      }
      return { root: sources.get(root)?.length ?? 0, total };
    };
  });
  await page.locator('#race-step').click();
  await ready(page, 1);
  return page.evaluate(() => window.finishTrace());
}

test('Direct draws a single cell to the pure Muser root, bypassing row composition', async (t) => {
  const page = await open(t);
  const direct = page.locator('#race-direct');
  assert.equal(await direct.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await traceStep(page), { root: 1, total: 1 });
  await counters(page, 2, 1);
  const first = await grid(page);
  await direct.click();
  await ready(page, 0);
  assert.equal(await direct.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await traceStep(page), { root: 12, total: 32 });
  await counters(page, 2);
  assert.deepEqual(await grid(page), first);
});

test('React + Muser in a Worker matches DOM and pure Muser on partial and full batches', async (t) => {
  const page = await open(t);
  const initial = await grid(page);
  await page.locator('#race-worker').click();
  await page.waitForSelector('article:has(canvas[data-race=muser]) [data-thread=worker]');
  await ready(page, 0);
  assert.ok(page.workers().length > 0);
  for (const direct of [true, false]) {
    if (!direct) {
      await page.locator('#race-direct').click();
      await ready(page, 0);
    }
    for (const load of direct ? [1, 24, 240] : [240, 24, 1]) {
      const choice = page.locator('#race-load [data-load="' + load + '"]');
      if ((await choice.getAttribute('aria-pressed')) !== 'true') await choice.click();
      await ready(page, 0);
      await page.waitForSelector('article:has(canvas[data-race=muser]) [data-thread=worker]');
      await page.locator('#race-step').click();
      await ready(page, 1);
      const edits = changed(initial, await grid(page));
      const expected = Array.from({ length: load }, (_, i) => (i * 73) % 240).sort((a, b) => a - b);
      assert.deepEqual(edits, expected);
      const rows = new Set(edits.map((i) => Math.floor(i / 20)));
      await counters(page, load + rows.size, direct ? load : 0);
    }
  }
  await page.locator('#race-worker').click();
  await page.waitForSelector('article:has(canvas[data-race=muser]) [data-thread=main]');
  await ready(page, 0);
  assert.deepEqual(await grid(page), initial);
});

test('Touch controls run, pause and reset the comparison on a narrow viewport', async (t) => {
  const page = await open(t, { mobile: true, lang: 'en' });
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const initial = await grid(page);
  const play = page.locator('#race-play');
  await play.tap();
  await page.waitForSelector('#race-play[aria-pressed=true]');
  await page.waitForFunction(() => Number(document.querySelector('#race-count').textContent) >= 2);
  await play.tap();
  await page.waitForSelector('#race-play[aria-pressed=false]');
  await page.waitForSelector('#race-step:enabled');
  await page.locator('#race-reset').tap();
  await ready(page, 0);
  assert.deepEqual(await grid(page), initial);
  await page.locator('#race-step').tap();
  await ready(page, 1);
  assert.deepEqual(changed(initial, await grid(page)), [0]);
  await counters(page, 2, 1);
});
