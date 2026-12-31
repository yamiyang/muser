import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const small = { cols: 20, rows: 12 };
const large = { cols: 60, rows: 40 };

async function open(t, { mobile = false, dpr = 1, lang = 'zh', size, load, navigate } = {}) {
  const remote = process.env.MOTMOT_REACT_URL;
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  const page = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: mobile ? { width: 375, height: 812 } : { width: 1360, height: 900 },
    hasTouch: mobile,
    deviceScaleFactor: dpr,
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
  if (size) url.searchParams.set('size', String(size));
  if (load) url.searchParams.set('load', String(load));
  if (navigate) await navigate(page, url.href);
  else await page.goto(url.href);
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
async function grid(page, shape = small, ratio = 1) {
  const dimensions = { ...shape, ratio };
  const { labels, reactErrors, pureErrors } = await page.evaluate(({ cols, rows, ratio }) => {
    const width = cols * 30 * ratio,
      height = rows * 26 * ratio;
    // The backing pixels can be correct even if an outdated aspect ratio clips the last rows.
    for (const grid of document.querySelectorAll('[data-race]')) {
      const rect = grid.getBoundingClientRect();
      const board = grid.closest('.board').getBoundingClientRect();
      if (!rect.width || !rect.height || rect.right > board.right + 1 || rect.bottom > board.bottom + 1) {
        throw new Error('Grid does not fit its board: ' + grid.dataset.race);
      }
    }
    const cells = Array.from(document.querySelectorAll('[data-race=dom] span'));
    const reference = document.createElement('canvas');
    reference.width = width;
    reference.height = height;
    const ctx = reference.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels = cells.map((cell, i) => {
      const style = getComputedStyle(cell);
      const x = (i % cols) * 30 * ratio,
        y = Math.floor(i / cols) * 26 * ratio;
      ctx.fillStyle = style.backgroundColor;
      ctx.fillRect(x, y, 28 * ratio, 24 * ratio);
      ctx.font = parseFloat(style.fontSize) * ratio + 'px ' + style.fontFamily;
      ctx.fillStyle = style.color;
      ctx.fillText(cell.textContent, x + 14 * ratio, y + 12 * ratio);
      return cell.textContent;
    });
    const pixels = (c) => new Uint32Array(c.getImageData(0, 0, width, height).data.buffer);
    const expected = pixels(ctx);
    function checkPixels(renderer) {
      const canvas = document.querySelector('canvas[data-race="' + renderer + '"]');
      if (!canvas || canvas.width !== width || canvas.height !== height) {
        throw new Error(`Expected a ${width} × ${height} grid for ${renderer}`);
      }
      const actual = pixels(canvas.getContext('2d'));
      const errors = [];
      for (let i = 0; i < labels.length; i++) {
        const offset = (Math.floor(i / cols) * 26 * width + (i % cols) * 30) * ratio;
        tile: for (let y = Math.ceil(3 * ratio); y < 21 * ratio; y++) {
          for (let x = Math.ceil(3 * ratio); x < 25 * ratio; x++) {
            const at = offset + y * width + x;
            if (actual[at] !== expected[at]) {
              errors.push({
                i,
                x,
                y,
                actual: actual[at],
                expected: expected[at],
                background: actual[offset + 5 * width + 5],
              });
              break tile;
            }
          }
        }
      }
      return errors.length
        ? { count: errors.length, first: errors.slice(0, 3), width, height, dpr: devicePixelRatio }
        : null;
    }
    return { labels, reactErrors: checkPixels('motmot'), pureErrors: checkPixels('pure') };
  }, dimensions);
  assert.equal(labels.length, shape.cols * shape.rows);
  assert.equal(reactErrors, null, 'React + Motmot pixels differ from DOM text or colors');
  assert.equal(pureErrors, null, 'Pure Motmot pixels differ from DOM text or colors');
  return labels;
}

const changed = (before, after) => after.flatMap((value, index) => (value !== before[index] ? [index] : []));

async function counters(page, paints, directCells = 0, { cols, rows } = small) {
  const nodes = (cols + 1) * rows;
  const { react, pure, times } = await page.evaluate(() => {
    const read = (name) =>
      parseFloat(document.getElementById('race-' + name).textContent.replaceAll(',', ''));
    return {
      react: [read('painted'), read('reused')],
      pure: [read('pure-painted'), read('pure-reused'), read('pure-direct')],
      times: [read('dom-ms'), read('motmot-ms'), read('pure-ms')],
    };
  });
  assert.deepEqual(react, [paints, nodes - paints], 'React + Motmot layer counts');
  const purePaints = directCells || paints;
  assert.deepEqual(pure, [purePaints, nodes - purePaints, directCells], 'Pure Motmot layer counts');
  assert.ok(times.every((ms) => Number.isFinite(ms) && ms >= 0));
}

test('Delayed adapter never blocks the first DOM or pure grid, even across reset', async (t) => {
  async function navigate(page, href) {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const chunk = /\/CanvasAdapter-[^/]+\.js$/;
    const requested = page.waitForRequest(chunk);
    await page.route(chunk, async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await Promise.all([page.goto(href, { waitUntil: 'domcontentloaded' }), requested]);
      await page.waitForFunction(() => performance.getEntriesByName('race:pure:commit').length);
      assert.deepEqual(
        await page.evaluate(() => {
          const canvas = document.querySelector('[data-race=pure]');
          const alpha = canvas.getContext('2d').getImageData(5, 5, 1, 1).data[3];
          return [
            document.querySelectorAll('[data-race=dom] span').length,
            alpha,
            performance.getEntriesByName('race:canvas:start').length,
            document.querySelector('#race-step').disabled,
          ];
        }),
        [2400, 255, 0, true]
      );
      // Retire this run with the adapter still in flight.
      const first = await page.evaluate(() => performance.getEntriesByName('race:pure:commit')[0].startTime);
      await page.locator('#race-reset').click();
      await page.waitForFunction(
        (time) => performance.getEntriesByName('race:pure:commit')[0]?.startTime > time,
        first
      );
    } finally {
      release();
    }
  }
  const page = await open(t, { size: 2400, navigate });
  await grid(page, large);
  assert.equal(await page.evaluate(() => performance.getEntriesByName('race:canvas:commit').length), 1);
});

test('the first rendering opportunity with DOM tiles also has the pure canvas', async (t) => {
  const page = await open(t, {
    size: 2400,
    async navigate(page, href) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 2 });
      await page.addInitScript(() => {
        const check = () => {
          if (!performance.getEntriesByName('race:dom:commit').length) return requestAnimationFrame(check);
          window.paired = performance.getEntriesByName('race:pure:commit').length === 1;
        };
        requestAnimationFrame(check);
      });
      await page.goto(href);
    },
  });
  await page.waitForFunction(() => window.paired !== undefined);
  assert.equal(await page.evaluate(() => window.paired), true);
});

test('First commits and queue waits are distinct from the rolling update samples', async (t) => {
  const page = await open(t, { size: 2400 });
  assert.deepEqual(
    await page.locator('[data-race]').evaluateAll((nodes) => nodes.map((node) => node.dataset.race)),
    ['dom', 'pure', 'motmot']
  );
  const read = () =>
    page.evaluate(() => {
      const timings = ['dom', 'pure', 'motmot'].map((id) => {
        const text = (field) => document.querySelector('#race-' + id + '-' + field).textContent;
        return { mount: text('mount'), wait: text('wait') };
      });
      const marks = performance
        .getEntriesByType('mark')
        .filter((m) => /^race:(dom|canvas|pure):(start|commit)$/.test(m.name))
        .map((m) => [m.name, m.startTime]);
      return {
        timings,
        marks,
        estimate: Number(document.querySelector('#race-first-frame b').textContent),
      };
    });
  function verify({ marks, timings, estimate }) {
    assert.deepEqual(
      marks.map(([name]) => name),
      [
        'race:dom:start',
        'race:dom:commit',
        'race:pure:start',
        'race:pure:commit',
        'race:canvas:start',
        'race:canvas:commit',
      ]
    );
    for (let i = 0; i < timings.length; i++) {
      const start = marks[i * 2][1],
        end = marks[i * 2 + 1][1];
      assert.ok(end >= start);
      assert.ok(!i || start >= marks[i * 2 - 1][1]);
      assert.equal(timings[i].wait, (start - marks[0][1]).toFixed(2));
      assert.equal(timings[i].mount, (end - start).toFixed(2));
    }
    assert.ok(estimate + 0.005 >= marks[5][1] - marks[0][1]);
  }
  const first = await read();
  verify(first);
  assert.ok(first.estimate + 0.005 >= first.marks[5][1]);
  assert.match(await page.locator('#race-first-frame').textContent(), /打开页面/);
  for (const id of ['dom', 'motmot', 'pure'])
    assert.match(await page.locator('#race-' + id + '-ms').textContent(), /–/);
  await page.locator('#race-step').click();
  await ready(page, 1);
  assert.deepEqual(await read(), first);
  await page.locator('#race-reset').click();
  await ready(page, 0);
  const reset = await read();
  verify(reset);
  assert.ok(reset.marks[0][1] >= first.marks[5][1]);
  assert.match(await page.locator('#race-first-frame').textContent(), /重置/);
});

test('React DOM, React + Motmot and pure Motmot agree with and without layer caching', async (t) => {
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

// The two canvas renderers share a thread. Follow only the source surfaces
// reachable from the requested root. Each row can feed multiple root copies.
async function traceStep(page, renderer = 'pure', edits = 0) {
  await page.evaluate((renderer) => {
    const root = document.querySelector('canvas[data-race="' + renderer + '"]');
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
    window.finishTrace = (edits) => {
      for (const reset of restore) reset();
      delete window.finishTrace;
      const seen = new Set([root]);
      let total = 0;
      let packed = 0;
      for (const target of seen) {
        for (const source of sources.get(target) ?? []) {
          seen.add(source);
          if (target.width === 512 && target.height === 256 && source.width === 28 && source.height === 24)
            packed++;
          total++;
        }
      }
      // Packing a unique bitmap costs one extra copy, independently of
      // how many cells reuse it. Derive that budget from the DOM reference.
      if (edits >= 64) {
        const cells = document.querySelectorAll('[data-race=dom] span');
        const keys = new Set();
        for (let i = 0; i < edits; i++) {
          const cell = cells[(i * 73) % cells.length];
          keys.add([cell.textContent, cell.style.color, cell.style.backgroundColor].join('/'));
        }
        // The first eight distinct sprites have individual backing stores.
        return { root: sources.get(root)?.length ?? 0, total, packed, expected: Math.max(0, keys.size - 8) };
      }
      return { root: sources.get(root)?.length ?? 0, total };
    };
  }, renderer);
  await page.locator('#race-step').click();
  await ready(page, 1);
  return page.evaluate((edits) => window.finishTrace(edits), edits);
}

test('React + Motmot patches 240 isolated tiles across all 40 rows and recomposes a full update', async (t) => {
  const page = await open(t, { size: 2400 });
  const initial = await grid(page, large);
  for (const [load, copies] of [
    [240, { root: 240, total: 480 }], // Each changed tile goes to its row and then to the root.
    [2400, { root: 40, total: 2440 }], // Full composition draws each tile and each row once.
  ]) {
    await page.locator(`#race-load [data-load="${load}"]`).click();
    await ready(page, 0);
    assert.deepEqual(await traceStep(page, 'motmot'), copies);
    const expected = initial.slice();
    for (let i = 0; i < load; i++) {
      const index = (i * 73) % 2400;
      expected[index] = String((index + 1) % 100).padStart(2, '0');
    }
    assert.deepEqual(await grid(page, large), expected);
    await counters(page, load + large.rows, load, large);
  }
});

test('Direct draws a single cell to the pure Motmot root, bypassing row composition', async (t) => {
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

test('The 2,400-tile grid renders every tile and resets cleanly at 240', async (t) => {
  const page = await open(t, { size: 2400 });
  assert.equal(await page.locator('#race-size [data-size="2400"]').getAttribute('aria-pressed'), 'true');
  const initial = await grid(page, large);
  assert.deepEqual(
    initial,
    Array.from({ length: 2400 }, (_, i) => String(i % 100).padStart(2, '0'))
  );

  // A single composited update copies all 60 cells in one row, then all 40 rows.
  const direct = page.locator('#race-direct');
  await direct.click();
  await ready(page, 0);
  assert.deepEqual(await traceStep(page), { root: 40, total: 100 });
  await counters(page, 2, 0, large);
  const composed = await grid(page, large);
  await direct.click();
  for (const load of [1, 24, 240, 2400]) {
    const choice = page.locator(`#race-load [data-load="${load}"]`);
    if ((await choice.getAttribute('aria-pressed')) !== 'true') await choice.click();
    await ready(page, 0);
    const { root, total, packed = 0, expected: expectedPacked = 0 } = await traceStep(page, 'pure', load);
    assert.equal(root, load);
    assert.equal(packed, expectedPacked);
    assert.equal(total, load + expectedPacked, 'no row recomposition or duplicate packing');
    const labels = await grid(page, large);
    if (load === 1) assert.deepEqual(labels, composed);
    const edits = Array.from({ length: load }, (_, i) => (i * 73) % 2400);
    const expected = initial.slice();
    for (const i of edits) expected[i] = String((i + 1) % 100).padStart(2, '0');
    assert.deepEqual(labels, expected);
    const rows = new Set(edits.map((i) => Math.floor(i / large.cols)));
    await counters(page, load + rows.size, load, large);
  }

  await page.locator('#race-size [data-size="240"]').click();
  await ready(page, 0);
  assert.equal(await page.locator('#race-load [data-load="2400"]').count(), 0);
  assert.equal(await page.locator('#race-load [data-load="240"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await grid(page), initial.slice(0, 240));
});

test('React + Motmot in a Worker matches DOM and pure Motmot on partial and full batches', async (t) => {
  const page = await open(t);
  const initial = await grid(page);
  await page.locator('#race-worker').click();
  await page.waitForSelector('article:has(canvas[data-race=motmot]) [data-thread=worker]');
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
      await page.waitForSelector('article:has(canvas[data-race=motmot]) [data-thread=worker]');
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
  await page.waitForSelector('article:has(canvas[data-race=motmot]) [data-thread=main]');
  await ready(page, 0);
  assert.deepEqual(await grid(page), initial);
});

test('Shared links preserve the workload while changing language or grid size', async (t) => {
  const page = await open(t, { size: 2400, load: 2400 });
  assert.equal(await page.locator('#race-load [aria-pressed=true]').getAttribute('data-load'), '2400');
  await page.locator('#race-size [data-size="240"]').click();
  await ready(page, 0);
  assert.equal(new URL(page.url()).searchParams.get('load'), '240');
  await page.locator('#race-load [data-load="24"]').click();
  await ready(page, 0);
  await page.getByRole('link', { name: 'EN', exact: true }).click();
  await ready(page, 0);
  assert.equal(new URL(page.url()).searchParams.get('load'), '24');
  assert.equal(await page.locator('#race-load [aria-pressed=true]').getAttribute('data-load'), '24');
  const url = new URL(page.url());
  url.searchParams.set('load', '99999');
  await page.goto(url.href);
  await ready(page, 0);
  assert.equal(await page.locator('#race-load [aria-pressed=true]').getAttribute('data-load'), '1');
});

test('Touch controls run, pause and reset the comparison on a narrow viewport', async (t) => {
  const page = await open(t, { mobile: true, lang: 'en' });
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.match(await page.locator('#race-first-frame').textContent(), /Page load/);
  assert.equal(await page.locator('.first-commit').count(), 3);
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

  await page.locator('#race-size [data-size="2400"]').tap();
  await ready(page, 0);
  assert.equal(new URL(page.url()).searchParams.get('size'), '2400');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await grid(page, large);
  await page.locator('#race-load [data-load="2400"]').tap();
  await ready(page, 0);
  await page.locator('#race-step').tap();
  await ready(page, 1);
  await counters(page, 2440, 2400, large);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('High-density boards match the scaled panel, including Worker redraw and DPR-only changes', async (t) => {
  const page = await open(t, { mobile: true, dpr: 3 });
  const step = async (n) => {
    await page.locator('#race-step').tap();
    await ready(page, n);
    await counters(page, 2, 1);
  };
  async function check(ratio, shape = small) {
    await page.waitForFunction((width) => {
      const canvases = document.querySelectorAll('canvas[data-race]');
      return (
        canvases.length === 2 &&
        Array.from(canvases).every((c) => {
          const displayed = c.getBoundingClientRect().width * devicePixelRatio;
          return c.width === width && c.width >= displayed - 1;
        })
      );
    }, 30 * shape.cols * ratio);
    return grid(page, shape, ratio);
  }
  const initial = await check(2);
  await step(1);
  const first = await check(2);
  assert.deepEqual(changed(initial, first), [0]);
  await page.locator('#race-worker').tap();
  await ready(page, 0);
  await page.waitForSelector('[data-thread=worker]');
  await step(1);
  assert.deepEqual(await check(2), first);
  await page.setViewportSize({ width: 320, height: 812 });
  assert.deepEqual(await check(1.5), first);
  await step(2);
  const second = await check(1.5);
  assert.deepEqual(changed(first, second), [73]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 812,
    mobile: false,
    deviceScaleFactor: 2,
  });
  assert.deepEqual(await check(1), second);
  await step(3);
  const third = await check(1);
  // Clearing the override switches to the host display, not the emulated
  // phone. Restore the phone explicitly and verify the redraw before remount.
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 812,
    mobile: false,
    deviceScaleFactor: 3,
  });
  assert.deepEqual(await check(1.5), third);
  await page.locator('#race-size [data-size="2400"]').tap();
  await ready(page, 0);
  await check(1, large);
});

test('Auto-play yields to continuous page scrolling and resumes on its own', async (t) => {
  const page = await open(t, { mobile: true, dpr: 3 });
  const play = page.locator('#race-play');
  await play.tap();
  await page.waitForFunction(() => Number(document.querySelector('#race-count').textContent) >= 2);
  const result = await page.evaluate(async () => {
    const root = document.querySelector('canvas[data-race=pure]');
    const ctx = root.getContext('2d');
    const draw = ctx.drawImage;
    let copies = 0;
    ctx.drawImage = function (...args) {
      copies++;
      return draw.apply(this, args);
    };
    try {
      const start = scrollY;
      for (let n = 0; n < 22; n++) {
        // An update that was already in flight is allowed to finish.
        if (n === 6) copies = 0;
        scrollBy(0, 5);
        await new Promise(requestAnimationFrame);
      }
      return {
        copies,
        delta: scrollY - start,
        steps: Number(document.querySelector('#race-count').textContent),
      };
    } finally {
      ctx.drawImage = draw;
    }
  });
  assert.ok(result.delta > 0);
  assert.equal(result.copies, 0);
  assert.equal(await play.getAttribute('aria-pressed'), 'true');
  await page.waitForFunction(
    (before) => Number(document.querySelector('#race-count').textContent) > before,
    result.steps
  );
});
