const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { fixture, chromium } = require('./browser.cjs');

const program = `
  const overlay = document.createElement('canvas');
  canvas.after(overlay);
  const width = 100, height = 80, size = width * height * 4;
  const app = M.createApp(canvas, { width, height, pixelRatio: 1,
    frameCache: { overlay, maxBytes: 3 * size } });
  const cached = app.frameCache;
  const color = (backgroundColor) => M.view({ style: { width, height, backgroundColor } });
  Object.assign(window, { overlay, app, cached, color, size });
`;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });
async function open(t) {
  const f = await fixture(browser, program);
  t.after(f.close);
  return f.page;
}

test('ordinary apps leave frame caching disabled', async (t) => {
  const f = await fixture(browser);
  t.after(f.close);
  const output = await f.page.evaluate(() => {
    const app = M.createApp(canvas);
    app.render(M.text('Regular rendering'));
    return {
      enabled: app.frameCache !== undefined,
      canvases: document.querySelectorAll('canvas').length,
      visible: app.snapshot().items.some(item => item.name === 'Regular rendering'),
    };
  });
  assert.deepEqual(output, { enabled: false, canvases: 1, visible: true });
});

test('a static cached frame paints before the live tree mounts and accepts input', async (t) => {
  const page = await open(t);
  const state = await page.evaluate(async () => {
    let previous = 0, mounts = 0, cleanups = 0, next = 0;
    const from = M.component(({ onMount }) => {
      onMount(() => () => { cleanups++; });
      return () => M.button('Previous', { width: 100, height: 55, onClick: () => { previous++; } });
    });
    const to = M.component(({ onMount }) => {
      onMount(() => { mounts++; });
      return () => M.view({ style: { width: 100, height: 80, backgroundColor: '#163fff' } },
        M.button('Next', { width: 100, height: 55, onClick: () => { next++; } }));
    });
    app.render(from());
    const before = app.snapshot();
    const old = before.items.find(item => item.name === 'Previous');
    const rejected = await cached.prepare('interactive', () => to());
    const warmed = await cached.prepare('guide', () => color('#163fff'));
    const commit = cached.render('guide', () => to());
    const pending = {
      overlay: !overlay.hidden, inert: canvas.inert, mounts, cleanups,
      blocked: app.perform({ version: before.version, id: old.id, action: 'press' }).reason,
      rgba: Array.from(overlay.getContext('2d').getImageData(5, 5, 1, 1).data),
    };
    const result = await commit;
    const after = app.snapshot();
    const target = after.items.find(item => item.name === 'Next');
    const pressed = app.perform({ version: after.version, id: target.id, action: 'press' }).ok;
    return { rejected, warmed, pending, result, previous, next, mounts, cleanups, pressed,
      overlay: overlay.hidden, inert: canvas.inert };
  });
  assert.deepEqual(state, {
    rejected: false, warmed: true, result: 'hit',
    pending: { overlay: true, inert: true, mounts: 0, cleanups: 0, blocked: 'unavailable', rgba: [22, 63, 255, 255] },
    previous: 0, next: 1, mounts: 1, cleanups: 1, pressed: true, overlay: true, inert: false,
  });
});

test('the cache charges temporary pixels and evicts least-recently-used frames', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    app.render(color('#fff'));
    const warm = key => cached.prepare(key, () => color('#123456'));
    const show = key => cached.render(key, () => color('#fff'));
    const prepared = [await warm('A'), await warm('B')];
    const used = [await show('A'), await show('B'), await show('A')];
    prepared.push(await warm('C'));
    const older = await show('B');
    const newer = [await show('A'), await show('C')];
    return { prepared, used, older, newer, stats: cached.stats(), size };
  });
  assert.deepEqual(result.prepared, [true, true, true]);
  assert.deepEqual(result.used, ['hit', 'hit', 'hit']);
  assert.equal(result.older, 'miss');
  assert.deepEqual(result.newer, ['hit', 'hit']);
  assert.deepEqual(result.stats, { entries: 2, bytes: 2 * result.size, maxBytes: 3 * result.size });
});

test('an undersized cache never builds the preview and uses the regular renderer', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    const target = document.createElement('canvas');
    const frame = document.createElement('canvas');
    const app = M.createApp(target, { width: 100, height: 80, pixelRatio: 1,
      frameCache: { overlay: frame, maxBytes: size } });
    let attempts = 0;
    const prepared = await app.frameCache.prepare('guide', () => {
      attempts++;
      return color('#fff');
    });
    const rendered = await app.frameCache.render('guide', () => M.text('Live fallback'));
    const visible = app.snapshot().items.some(item => item.name === 'Live fallback');
    const result = { prepared, rendered, attempts, visible, bytes: app.frameCache.stats().bytes };
    app.unmount();
    return result;
  });
  assert.deepEqual(result, { prepared: false, rendered: 'miss', attempts: 0, visible: true, bytes: 0 });
});

test('superseding navigation, resize and unmount cannot display a stale frame', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    app.render(M.text('Start'));
    let stale = 0;
    const warm = () => cached.prepare('next', () => color('#163fff'));
    await warm();
    const outdated = cached.render('next', () => { stale++; return M.text('Stale'); });
    app.render(M.text('Newer'));
    const direct = await outdated;
    const interrupted = cached.render('next', () => M.text('After resize'));
    app.resize(110, 80);
    const resized = await interrupted;
    const live = app.snapshot().items.some(item => item.name === 'After resize');
    const invalidated = cached.stats().entries;
    await warm();
    const removing = cached.render('next', () => { stale++; return M.text('After teardown'); });
    app.unmount();
    return { direct, resized, live, invalidated, unmounted: await removing, stale,
      hidden: overlay.hidden, size: overlay.width, inert: canvas.inert, bytes: cached.stats().bytes };
  });
  assert.deepEqual(result, { direct: 'cancelled', resized: 'miss', live: true, invalidated: 0,
    unmounted: 'cancelled', stale: 0, hidden: true, size: 0, inert: false, bytes: 0 });
});

test('aborting a preparation releases its bitmap even after raster has started', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    app.render(M.text('Start'));
    const capture = window.createImageBitmap.bind(window);
    let release;
    let closed = false;
    let started;
    const copying = new Promise(resolve => { started = resolve; });
    window.createImageBitmap = async canvas => {
      const image = await capture(canvas);
      const close = image.close.bind(image);
      image.close = () => { closed = true; close(); };
      await new Promise(resolve => { release = resolve; started(); });
      return image;
    };
    const controller = new AbortController();
    try {
      const pending = cached.prepare('late', () => color('#163fff'), controller.signal);
      await copying;
      controller.abort();
      release();
      return { prepared: await pending, closed, entries: cached.stats().entries };
    } finally {
      window.createImageBitmap = capture;
    }
  });
  assert.deepEqual(result, { prepared: false, closed: true, entries: 0 });
});

test('a synchronous render from a blur handler supersedes the preview', async (t) => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    const live = document.createElement('canvas');
    const preview = document.createElement('canvas');
    const app = M.createApp(live, {
      width: 100, height: 80, pixelRatio: 1, frameCache: { overlay: preview },
      controls: { blur() { app.render(M.text('Newer from blur')); } },
    });
    app.render(M.text('Previous'));
    let started = false;
    const ready = await app.frameCache.prepare('guide', () => color('#163fff'));
    const route = await app.frameCache.render('guide', () => {
      started = true;
      return M.text('Stale');
    });
    const result = { ready, route, started, hidden: preview.hidden, inert: live.inert,
      latest: app.snapshot().items.some(item => item.name === 'Newer from blur') };
    app.unmount();
    return result;
  });
  assert.deepEqual(result, { ready: true, route: 'cancelled', started: false, hidden: true, inert: false, latest: true });
});
