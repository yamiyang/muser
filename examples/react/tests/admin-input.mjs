import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { preview } from 'vite';

const remote = process.env.MOTMOT_REACT_URL;

test(
  'Production benchmark exercises all three screens and commits each action',
  { skip: !!remote },
  async () => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      'bench/admin.mjs',
      '--rounds=1',
      '--steps=1',
    ]);
    for (const page of ['overview', 'orders', 'inventory']) {
      for (const mode of ['dom', 'motmot'])
        assert.ok(
          stdout.split('\n').some((line) => line.includes(page) && line.includes(mode)),
          page + ' ' + mode
        );
    }
  }
);

test('Saved Motmot builds run through the paired scroll harness', { skip: !!remote }, async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    'bench/admin.mjs',
    '--baseline=dist',
    '--dpr=2',
    '--page=orders',
    '--rounds=2',
    '--steps=1',
    '--scroll',
  ]);
  for (const mode of ['baseline', 'motmot'])
    assert.ok(
      stdout.split('\n').some((line) => line.includes('orders') && line.includes(mode)),
      mode
    );
});

for (const mode of ['dom', 'motmot'])
  test('Forma ' + mode + ' handles real pointer, keyboard, wheel and resize events', async (t) => {
    const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
    t.after(() => server?.close());
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    t.after(async () => {
      await browser.close();
      assert.deepEqual(errors, []);
    });
    await page.goto(
      new URL('admin/' + mode + '.html?page=overview&lang=zh', remote ?? server.resolvedUrls.local[0]).href
    );
    await page.waitForFunction(() => window.admin?.revision > 0);
    const state = () => page.evaluate(() => window.admin.snapshot());
    async function point(id) {
      const box = await page.evaluate((key) => window.admin.hit(key), id);
      assert.ok(box, 'Missing active target ' + id);
      return [box.x + box.w / 2, box.y + box.h / 2];
    }
    async function update(send) {
      const previous = await page.evaluate(() => window.admin.revision);
      await send();
      await page.waitForFunction((n) => window.admin.revision > n, previous);
      return state();
    }
    const click = async (id) => {
      const [x, y] = await point(id);
      return update(() => page.mouse.click(x, y));
    };
    const key = (k) => update(() => page.keyboard.press(k));
    const overview = await state();
    assert.equal(overview.page, 'overview');
    assert.equal((await click('range:7')).range, 7);
    const chart = await point('chart');
    await update(() => page.mouse.move(...chart));
    assert.equal(await page.locator('#app').evaluate((el) => el.style.cursor), 'crosshair');
    await update(() => page.mouse.move(8, 8));
    assert.deepEqual((await click('range:30')).metrics, overview.metrics);

    const orders = await click('nav:orders');
    assert.equal(orders.total, 10000);
    assert.equal(new URL(page.url()).searchParams.get('page'), 'orders');
    const pending = await click('filter:pending');
    assert.ok(pending.filtered < orders.total && pending.filtered > 100);
    assert.ok(pending.visible.every((r) => r[1] === 'pending'));
    await click('focus');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'input');
    const matches = await update(() => page.keyboard.insertText('林'));
    assert.equal(matches.query, '林');
    assert.ok(matches.filtered > 0 && matches.filtered < pending.filtered);
    assert.equal((await key('Backspace')).filtered, pending.filtered);
    await update(() => page.keyboard.insertText('林'));
    assert.equal((await key('Escape')).query, '');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'app');

    const sorted = await click('sort:amount');
    assert.ok(sorted.visible.every((r, i, a) => !i || r[2] <= a[i - 1][2]));
    await page.mouse.move(...(await point('open:1')));
    const before = await page.evaluate(() => window.admin.revision);
    const part = await update(() =>
      page.evaluate(() => {
        const host = document.getElementById('app');
        const { x, y } = window.admin.hit('open:1');
        for (let i = 0; i < 4; i++)
          host.dispatchEvent(
            new WheelEvent('wheel', { deltaY: 6, clientX: x + 10, clientY: y + 10, cancelable: true })
          );
      })
    );
    assert.equal(await page.evaluate(() => window.admin.revision), before + 1);
    assert.equal(part.offset, 0);
    assert.equal(part.inset, 26);
    assert.equal(part.visible.length, sorted.visible.length + 1);
    const edgeHits = await page.evaluate(
      (n) => [window.admin.hit('open:0'), window.admin.hit('open:' + n)],
      sorted.visible.length
    );
    assert.deepEqual(
      edgeHits.map((h) => h.h),
      [26, 26]
    );
    assert.equal((await update(() => page.mouse.wheel(0, 24))).offset, 1);
    await key('Home');
    assert.equal((await update(() => page.mouse.wheel(0, 240))).offset, 5);
    const end = await key('End');
    assert.equal(end.offset + end.visible.length, end.filtered);
    const top = await key('Home');
    assert.equal(top.offset, 0);
    const id = top.visible[0][0];
    assert.equal((await click('open:0')).detail, id);
    assert.equal((await key('Escape')).detail, null);
    await click('open:0');
    const shipped = await click('ship');
    assert.equal(shipped.detail, null);
    assert.deepEqual(shipped.lastChange, [id, 'shipped']);
    assert.equal(shipped.filtered, pending.filtered - 1);

    const inventory = await click('nav:inventory');
    assert.equal(inventory.total, 1200);
    const smaller = await update(() => page.setViewportSize({ width: 1200, height: 780 }));
    assert.ok(smaller.visible.length < inventory.visible.length);
    assert.deepEqual(smaller.visible[0], inventory.visible[0]);
    const low = await click('filter:low');
    const [sku, status, stock] = low.visible[0];
    assert.equal(status, 'low');
    await click('open:0');
    await click('close');
    assert.equal((await click('open:0')).detail, sku);
    const received = await click('restock');
    assert.deepEqual(received.lastChange, [sku, stock + 50]);
    assert.equal(received.writes, 2);
    assert.equal(received.filtered, low.filtered - 1);
    const exportAt = await point('export');
    const [download] = await Promise.all([page.waitForEvent('download'), page.mouse.click(...exportAt)]);
    assert.equal(download.suggestedFilename(), 'Forma-inventory.csv');
    const csv = await readFile(await download.path(), 'utf8');
    assert.equal(csv.trim().split(/\r?\n/).length, received.filtered + 1);
    assert.ok(!csv.includes(sku));
  });

test('Scrolling one line retains visible DOM labels and repaints only the incoming Motmot row', async (t) => {
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    await server?.close();
  });
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  p.setDefaultTimeout(10000);
  for (const mode of ['dom', 'motmot']) {
    await p.goto(new URL('admin/' + mode + '.html?page=orders', remote ?? server.resolvedUrls.local[0]).href);
    await p.waitForFunction(() => window.admin?.revision === 1);
    const proof = await p.evaluate(async (mode) => {
      const api = window.admin;
      const first = api.snapshot().visible;
      const changed = new Set();
      const copies = [];
      let fullClears = 0;
      const restores = [];
      if (mode === 'motmot') {
        const proto = CanvasRenderingContext2D.prototype;
        const { drawImage, clearRect } = proto;
        proto.drawImage = function (source, ...coords) {
          copies.push({ self: source === this.canvas, coords });
          return drawImage.call(this, source, ...coords);
        };
        proto.clearRect = function (x, y, w, h) {
          if (!x && !y && w === this.canvas.width && h === this.canvas.height) fullClears++;
          return clearRect.call(this, x, y, w, h);
        };
        restores.push(() => Object.assign(proto, { drawImage, clearRect }));
        for (const ctor of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
          const fill = ctor.prototype.fillText;
          ctor.prototype.fillText = function (text, ...rest) {
            if (text.startsWith('#FM-')) changed.add(text);
            return fill.call(this, text, ...rest);
          };
          restores.push(() => (ctor.prototype.fillText = fill));
        }
      }
      const labels = Array.from(document.querySelectorAll('span'))
        .filter((el) => el.textContent.startsWith('#FM-'))
        .map((el) => [el, el.textContent]);
      const done = new Promise((ok) => window.addEventListener('admin:commit', ok, { once: true }));
      api.act('scroll:1');
      await done;
      for (const f of restores) f();
      return {
        first,
        last: api.snapshot().visible,
        changed: [...changed],
        copies,
        fullClears,
        kept: labels.filter(([el, text]) => el.isConnected && el.textContent === text).length,
      };
    }, mode);
    assert.ok(proof.first.length > 5);
    assert.deepEqual(proof.first.slice(1), proof.last.slice(0, -1));
    if (mode === 'dom') assert.equal(proof.kept, proof.first.length - 1);
    else {
      assert.deepEqual(proof.changed, [proof.last.at(-1)[0]]);
      assert.equal(proof.fullClears, 0);
      const moves = proof.copies.filter((copy) => copy.self);
      assert.equal(moves.length, 1);
      assert.equal(proof.copies.length, 4);
      const [sx, sy, sw, sh, dx, dy, dw, dh] = moves[0].coords;
      assert.deepEqual([sx, sw, sh], [dx, dw, dh]);
      assert.ok(sy > dy);
      assert.equal(sh, (sy - dy) * (proof.first.length - 1));
    }
  }
});

test('Live admin lab mirrors both directions, compares visually and reruns real frames', async (t) => {
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    await server?.close();
    assert.deepEqual(errors, []);
  });
  const p = await browser.newPage({ viewport: { width: 1360, height: 960 }, reducedMotion: 'reduce' });
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(new URL('admin/?lang=zh&page=orders', remote ?? server.resolvedUrls.local[0]).href);
  await p.waitForSelector('#run:enabled');
  async function checkOptimizations(react, motmot, shared) {
    for (const [id, pattern] of [
      ['dom-optimization', react],
      ['motmot-optimization', motmot],
    ]) {
      const note = p.locator('#' + id);
      assert.ok(await note.isVisible());
      assert.match(await note.innerText(), pattern);
    }
    await p.click('#more');
    assert.match(await p.innerText('#optimizations'), shared);
    await p.click('#more');
  }
  await checkOptimizations(/React 元素.*样式.*行节点/, /画布图层/, /虚拟列表.*筛选和排序/);
  assert.equal(await p.locator('.metric').count(), 5);
  async function paired(id, engine, target) {
    const { x, y } = await p.evaluate(
      ({ id, engine }) => {
        const frame = document.getElementById(engine);
        const box = frame.getBoundingClientRect();
        const h = frame.contentWindow.admin.hit(id);
        return {
          x: box.x + ((h.x + h.w / 2) * box.width) / 1440,
          y: box.y + ((h.y + h.h / 2) * box.height) / 900,
        };
      },
      { id, engine }
    );
    await p.mouse.click(x, y);
    await p.waitForFunction(
      (target) =>
        Array.from(document.querySelectorAll('iframe')).every((f) => {
          const state = f.contentWindow.admin.snapshot();
          return Object.entries(target).every(([key, v]) => state[key] === v);
        }),
      target
    );
    const [a, b] = await p.evaluate(() =>
      Array.from(document.querySelectorAll('iframe'), (f) => f.contentWindow.admin.snapshot())
    );
    assert.deepEqual(a, b);
  }
  await paired('filter:pending', 'dom', { filter: 'pending' });
  await paired('sort:amount', 'motmot', { sort: 'amount' });
  await paired('nav:inventory', 'dom', { page: 'inventory' });
  await paired('filter:low', 'motmot', { filter: 'low' });
  assert.match(await p.locator('#open-motmot').getAttribute('href'), /page=inventory/);
  await p.click('[data-value=wipe]');
  await p.locator('#handle').press('ArrowRight');
  assert.equal(await p.locator('#handle').getAttribute('aria-valuenow'), '53');
  const sizes = await p.evaluate(() =>
    Array.from(document.querySelectorAll('iframe'), (f) => f.getBoundingClientRect().toJSON())
  );
  assert.deepEqual(sizes[0], sizes[1]);
  await p.click('[data-value=side]');
  await p.click('[data-value=overview]');
  assert.equal(await p.locator('.metric').count(), 4);
  await p.click('#run');
  await p.waitForSelector('#local:visible', { timeout: 45000 });
  assert.match(await p.textContent('#local'), /React DOM [\d.]+ ms.*Motmot [\d.]+ ms/);
  await p.setViewportSize({ width: 375, height: 860 });
  await p.click('#language');
  await p.waitForSelector('#run:enabled');
  assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  await checkOptimizations(
    /React elements.*style objects.*DOM nodes/,
    /canvas layers/,
    /virtualized.*filter and sort/
  );
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('Mobile touch keeps scrolling through row recycling and resizing retains the physical pixel budget', async (t) => {
  const server = remote ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  const browser = await chromium.launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    await server?.close();
    assert.deepEqual(errors, []);
  });
  const open = async (path) => {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
      viewport: { width: 390, height: 844 },
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.goto(new URL('admin/' + path, remote ?? server.resolvedUrls.local[0]).href);
    return page;
  };
  for (const mode of ['dom', 'motmot']) {
    const p = await open(mode + '.html?page=orders');
    await p.waitForFunction(() => window.admin?.revision > 0);
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 300, y }] : [] });
    // Start on the first row, cross the header and recycle the original DOM target.
    await touch('touchStart', 298);
    for (const y of [272, 246, 220, 194]) {
      await touch('touchMove', y);
      await p.waitForFunction((value) => {
        const state = window.admin.snapshot();
        return state.offset * 52 + (state.inset ?? 0) === value;
      }, 298 - y);
    }
    await touch('touchEnd');
    if (mode === 'motmot') {
      const size = () => p.locator('#app canvas').evaluate((c) => [c.width, c.height]);
      const before = await p.evaluate(() => window.admin.revision);
      await p.evaluate(async () => {
        window.dispatchEvent(new Event('resize'));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.equal(await p.evaluate(() => window.admin.revision), before);
      assert.deepEqual(await size(), [1180 * 3, 844 * 3]);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        mobile: true,
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
      });
      await p.waitForFunction(() => document.querySelector('#app canvas')?.width === 1180 * 2);
      assert.deepEqual(await size(), [1180 * 2, 844 * 2]);
      assert.equal(await p.evaluate(() => window.admin.snapshot().offset), 2);
    }
    await p.close();
  }
  const paired = await open('?page=orders');
  await paired.waitForSelector('#run:enabled');
  const stats = await paired.locator('#motmot').evaluate((f) => ({
    backing: f.contentDocument.querySelector('#app canvas').width,
    physical: f.getBoundingClientRect().width * devicePixelRatio,
  }));
  assert.ok(stats.backing >= stats.physical);
  assert.equal(stats.backing, 1440);
});
