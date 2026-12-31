import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const url = new URL(process.env.MOTMOT_SITE_URL ?? new URL('./index.html', import.meta.url));
url.searchParams.set('lang', 'zh');
url.searchParams.set('demo', 'phone');
url.hash = '/';
let browser;
before(async () => {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(() => browser?.close());

// Observe the real app's drawing operations. Never obtain a component, call
// a handler or dispatch a synthetic click to bypass the site's hit testing.
function observe(flat) {
  const phone = (window.phoneTest = { attempts: 0, paints: 0, copies: 0 });
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind !== 'webgl2') return get.call(this, kind, ...args);
    phone.attempts++;
    if (flat) return null;
    const gl = get.call(this, kind, ...args);
    if (gl) phone.target = this;
    return gl;
  };
  for (const context of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const text = context.prototype.fillText;
    context.prototype.fillText = function (s, x, y, ...args) {
      if (this.canvas.width === 780 && this.canvas.height === 1688) {
        if (y === 91) phone.city = s;
        if (y === 172) {
          phone.panel ??= this.canvas;
          phone.degrees = String(s);
          phone.paints++;
        }
      }
      if (this.canvas.id === 'site' && (s === '翻转手机' || s === '回到正面'))
        phone.flip = { label: s, x, y };
      if (this.canvas.id === 'site' && (s === '分离屏幕' || s === '装回屏幕'))
        phone.screen = { label: s, x, y };
      return text.call(this, s, x, y, ...args);
    };
  }
  const proto = CanvasRenderingContext2D.prototype;
  const draw = proto.drawImage;
  proto.drawImage = function (image, ...args) {
    if (image === phone.target) phone.copies++;
    if (
      this.canvas.id === 'site' &&
      args.length === 4 &&
      image.width >= 490 &&
      image.width * 620 === image.height * 490
    ) {
      const [x, y, w, h] = args;
      phone.rect = { x, y, w, h };
      phone.frame = image;
    }
    return draw.call(this, image, ...args);
  };
}

// Project a point on the physical display independently of Three's raycaster.
// The phone rotates around Y, then X, then Z. The camera is 19 units away.
const front = [-0.29, 0.055, -0.105];
const back = [Math.PI - 0.28, -0.06, 0.085];
function point(rect, u, v, pose) {
  let x, y;
  if (!pose) {
    x = 118.25 + 0.65 * u;
    y = 35.7 + 0.65 * v;
  } else {
    const [yaw, pitch, roll] = pose;
    const { sin, cos } = Math;
    const X = (u - 195) / 100,
      Y = (422 - v) / 100,
      Z = 0.19;
    const x1 = X * cos(yaw) + Z * sin(yaw);
    const z1 = Z * cos(yaw) - X * sin(yaw);
    const y2 = Y * cos(pitch) - z1 * sin(pitch);
    const z2 = z1 * cos(pitch) + Y * sin(pitch);
    const scale = 310 / Math.tan((14.8 * Math.PI) / 180) / (19 - z2);
    x = 245 + scale * (x1 * cos(roll) - y2 * sin(roll));
    y = 310 - scale * (y2 * cos(roll) + x1 * sin(roll));
  }
  return [rect.x + (x * rect.w) / 490, rect.y + (y * rect.h) / 620];
}

// Check the rendered chassis, not the transparent margins of the Three.js frame.
// The mobile canvas can be taller than the viewport to buffer native scrolling.
async function firstViewport(page, touch, flat) {
  const hero = await page.evaluate((touch) => {
    const { frame, rect, flip, screen } = window.phoneTest;
    const pixels = frame.getContext('2d').getImageData(0, 0, frame.width, frame.height).data;
    let first = 3,
      last = pixels.length - 1;
    while (first < pixels.length && pixels[first] < 220) first += 4;
    while (last >= 0 && pixels[last] < 220) last -= 4;
    const top = rect.y + (Math.floor(first / (4 * frame.width)) * rect.h) / frame.height;
    const bottom = rect.y + ((Math.floor(last / (4 * frame.width)) + 1) * rect.h) / frame.height;

    const site = document.querySelector('#site');
    const y = touch ? Math.round(top * devicePixelRatio) : 0;
    const h = Math.round((touch ? bottom - top : innerHeight) * devicePixelRatio);
    const edge = site.getContext('2d').getImageData(site.width - 1, y, 1, h).data;
    let blue = 0;
    for (let i = 0; i < edge.length; i += 4) {
      if (edge[i + 2] > 210 && edge[i + 2] - edge[i] > 140 && edge[i + 2] - edge[i + 1] > 100) blue++;
    }
    return { scrollY, top, bottom, blue: blue / h, rect, flip, screen };
  }, touch);
  const details = JSON.stringify(hero);
  const { width, height } = page.viewportSize();
  assert.equal(hero.scrollY, 0);
  assert.ok(hero.top >= (touch ? 65 : 78) && hero.bottom > hero.top && hero.bottom <= height, details);
  // Allow the white contours to cross the far-right column.
  assert.ok(hero.blue > 0.8, 'Artwork does not reach the right edge: ' + details);
  // Project all five hours and all three cities into the initial viewport.
  for (const [v, columns] of [
    [654, [59, 127, 195, 263, 331]],
    [766, [81, 195, 309]],
  ]) {
    for (const u of columns) {
      const [x, y] = point(hero.rect, u, v, flat ? null : front);
      assert.ok(x > 0 && x < width && y > hero.top && y < hero.bottom, details);
    }
  }
  if (flat) return;
  // The icon shifts each label 11px right of its 114 × 38 button's centre.
  for (const action of [hero.flip, hero.screen]) {
    assert.ok(action && action.y - 19 >= hero.bottom && action.y + 19 <= height, details);
    assert.ok(action.x - 11 - 57 >= 0 && action.x - 11 + 57 <= width, details);
  }
}

async function open(t, { touch = false, flat = false, viewport, deviceScaleFactor }) {
  const page = await browser.newPage({
    viewport: viewport ?? (touch ? { width: 390, height: 844 } : { width: 1360, height: 900 }),
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: deviceScaleFactor ?? (touch ? 2 : 1),
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => {
    if (message.location().url?.endsWith('/favicon.ico')) return;
    if (message.type() === 'error' || /Using the 2D display/.test(message.text()))
      errors.push(message.text());
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addInitScript(observe, flat);
  await page.goto(url.href);
  await page.waitForFunction(() => window.phoneTest.frame && window.phoneTest.paints);
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        )
    );
  await settle();
  await firstViewport(page, touch, flat);
  const tap = async ([x, y]) => {
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await settle();
  };
  const read = () =>
    page.evaluate(() => {
      const { city, degrees, attempts, paints, copies, rect, flip, screen, frame } = window.phoneTest;
      const canvas = document.querySelector('#site').getBoundingClientRect();
      const view = (p) => p && { ...p, x: p.x + canvas.left, y: p.y + canvas.top };
      // Sample the completed 2D copy, after WebGL may have discarded its buffer.
      const small = document.createElement('canvas');
      small.width = 49;
      small.height = 62;
      const ctx = small.getContext('2d');
      ctx.drawImage(frame, 0, 0, 49, 62);
      const pixels = ctx.getImageData(0, 0, 49, 62).data;
      let hash = 0,
        opaque = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 200) opaque++;
        hash = Math.imul(31, hash) + pixels[i] + 3 * pixels[i + 1] + 7 * pixels[i + 2];
      }
      return {
        city,
        degrees,
        attempts,
        paints,
        copies,
        rect: view(rect),
        flip: view(flip),
        screen: view(screen),
        hash,
        opaque,
      };
    });
  return { page, tap, read, settle };
}

async function exercise(t, touch, flat = false) {
  const { page, tap, read, settle } = await open(t, { touch, flat });
  const initial = await read();
  const { rect } = initial;
  // A fixed patch of the sky outside the phone must respond to a new time
  // and remain unchanged when only the phone rotates.
  const sky = () =>
    page.screenshot({
      clip: touch
        ? { x: 4, y: Math.round(rect.y + rect.h * 0.4), width: 30, height: 70 }
        : { x: 650, y: 300, width: 52, height: 100 },
    });
  const sunset = await sky();
  assert.ok(initial.attempts > 0);
  assert.equal(initial.copies > 0, !flat);
  assert.ok(initial.opaque > 600, 'Empty phone image');
  assert.deepEqual([initial.city, initial.degrees], ['桂林 · 漓江', '17']);
  const pose = flat ? null : front;
  await tap(point(rect, 59, 654, pose)); // 06:00
  const morning = await read();
  assert.deepEqual([morning.city, morning.degrees], ['桂林 · 漓江', '12']);
  assert.notEqual(morning.hash, initial.hash);
  assert.ok(!sunset.equals(await sky()));
  await tap(point(rect, 194, 766, pose)); // West Lake
  const lake = await read();
  assert.deepEqual([lake.city, lake.degrees], ['杭州 · 西湖', '6']);
  assert.notEqual(lake.hash, morning.hash);
  assert.ok(!sunset.equals(await sky()));
  await tap(point(rect, 309, 766, pose)); // Huangshan
  const city = await read();
  assert.deepEqual([city.city, city.degrees], ['安徽 · 黄山', '2']);
  assert.notEqual(city.hash, morning.hash);
  if (flat) return assert.equal(city.flip, undefined);

  const mountains = await sky();
  assert.equal(city.flip.label, '翻转手机');
  await tap([city.flip.x, city.flip.y]);
  const rear = await read();
  assert.equal(rear.flip.label, '回到正面');
  assert.notEqual(rear.hash, city.hash);
  assert.ok(mountains.equals(await sky()));
  // Tap the projection of another time slot through the opaque rear.
  // The phone should turn back without changing the forecast texture.
  await tap(point(rear.rect, 263, 654, back));
  const returned = await read();
  assert.equal(returned.flip.label, '翻转手机');
  assert.deepEqual([returned.city, returned.degrees, returned.paints], ['安徽 · 黄山', '2', city.paints]);

  const [x, y] = point(rect, 195, 400, front).map(Math.round);
  const dx = Math.round(0.19 * rect.w);
  if (touch) {
    const session = await page.context().newCDPSession(page);
    const send = (type, pos) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pos === undefined ? [] : [{ x: pos, y }],
      });
    await send('touchStart', x);
    await send('touchMove', x + dx / 2);
    await send('touchMove', x + dx);
    await send('touchEnd');
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 2 });
    await page.mouse.up();
  }
  await settle();
  const rotated = await read();
  assert.notEqual(rotated.hash, returned.hash);
  assert.ok(rotated.copies > returned.copies);
  assert.equal(rotated.paints, city.paints);
  const turned = [front[0] + (dx * 5.6) / rect.w, front[1], front[2] * 0.75];
  // In the original pose this same viewport position would hit 14:00.
  await tap(point(rect, 127, 654, turned)); // 10:00 after rotating
  const lateMorning = await read();
  assert.deepEqual([lateMorning.city, lateMorning.degrees], ['安徽 · 黄山', '5']);

  assert.equal(lateMorning.screen?.label, '分离屏幕');
  await tap([lateMorning.screen.x, lateMorning.screen.y]);
  const detached = await read();
  assert.equal(detached.screen.label, '装回屏幕');
  assert.notEqual(detached.hash, lateMorning.hash);
  assert.deepEqual([detached.city, detached.degrees], ['安徽 · 黄山', '5']);
  // The detached canvas stays live on the left of the three-dimensional shell.
  const display = detached.rect;
  // At full separation the panel extends 38% of the frame above and below its centre.
  assert.ok(display.y + display.h * 0.12 > (touch ? 65 : 78), 'Panel hidden behind navigation');
  assert.ok(display.y + display.h * 0.88 < detached.screen.y, 'Panel overlaps the action row');
  await tap([display.x + display.w / 4, display.y + display.h / 2]);
  const afternoon = await read();
  assert.deepEqual([afternoon.city, afternoon.degrees], ['安徽 · 黄山', '7']);
  assert.notEqual(afternoon.hash, detached.hash);
  await tap([detached.screen.x, detached.screen.y]);
  const restored = await read();
  assert.equal(restored.screen.label, '分离屏幕');
  assert.notEqual(restored.hash, afternoon.hash);
  assert.deepEqual([restored.city, restored.degrees], ['安徽 · 黄山', '7']);
  // A fresh tap verifies picking on the reattached display.
  await tap([rect.x + rect.w / 2, rect.y + rect.h / 2]);
  const evening = await read();
  assert.deepEqual([evening.city, evening.degrees], ['安徽 · 黄山', '4']);
  assert.notEqual(evening.hash, restored.hash);
  assert.equal(await page.evaluate(() => scrollY), 0);

  if (touch) {
    await page.evaluate(() => scrollTo(0, 68));
    await settle();
    const moved = await read();
    assert.ok(Math.abs(moved.rect.y - rect.y + 68) < 1);
    await tap(point(moved.rect, 194, 766, front));
    assert.equal((await read()).city, '杭州 · 西湖');
  }
}

test('Desktop weather controls, rear occlusion and picking after rotation', (t) => exercise(t, false));
test('Touch controls and rotation on first paint, then picking after scrolling', (t) => exercise(t, true));
test('A 1421 × 818 Retina viewport fits the phone and both actions without scrolling', async (t) => {
  const { read, tap } = await open(t, { viewport: { width: 1421, height: 818 }, deviceScaleFactor: 2 });
  const { rect } = await read();
  await tap(point(rect, 309, 766, front));
  assert.equal((await read()).city, '安徽 · 黄山');
});
test('Without WebGL 2 the high-resolution weather panel remains interactive', (t) => exercise(t, true, true));

// Read the rendered 2× texture. A transition can composite cached artwork
// and text without calling fillText, so text alone cannot prove it moved.
function samplePanel() {
  const { panel, draws } = window.phoneTest;
  const ctx = panel.getContext('2d');
  function highlight(y, blue) {
    // Sample inside the rail, between the labels and icons.
    const row = ctx.getImageData(0, 2 * y, panel.width, 1).data;
    let sum = 0,
      count = 0;
    for (let x = 54; x < 726; x++) {
      const i = x * 4;
      if (blue ? row[i + 2] - row[i] > 120 : row[i] > 250 && row[i + 1] > 250 && row[i + 2] > 250) {
        sum += x;
        count++;
      }
    }
    return Math.round(sum / count / 2);
  }
  // Read unscaled points. Downsampling through another canvas can change
  // the interpolation when Chromium switches to CPU readback.
  const pixels = ctx.getImageData(0, 550, 780, 606).data;
  let landscape = 0;
  for (let y = 10; y < 606; y += 20) {
    for (let x = 10; x < 780; x += 20) {
      const i = (780 * y + x) * 4;
      landscape = Math.imul(31, landscape) + pixels[i] + 3 * pixels[i + 1] + 7 * pixels[i + 2];
    }
  }
  return { time: highlight(633, true), city: highlight(751, false), landscape, draws };
}

async function animate(t, flat) {
  const { page, tap, read, settle } = await open(t, { flat });
  // Skip only the entrance. Drive elapsed time, leaving the browser's RAF,
  // pointer dispatch and Motmot's actual frame scheduling intact.
  await page.evaluate(() => {
    const phone = window.phoneTest;
    phone.now = performance.now();
    Object.defineProperty(performance, 'now', { value: () => phone.now });
    const ctx = phone.panel.getContext('2d');
    const draw = ctx.drawImage;
    phone.draws = 0;
    ctx.drawImage = function (...args) {
      phone.draws++;
      return draw.call(this, ...args);
    };
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await settle();
  const advance = async (ms) => {
    await page.evaluate((dt) => {
      window.phoneTest.now += dt;
    }, ms);
    await settle();
    return page.evaluate(samplePanel);
  };
  const { rect, copies, hash } = await read();
  assert.equal(copies > 0, !flat);
  const select = (x, y) => tap(point(rect, x, y, flat ? null : front));
  const start = await page.evaluate(samplePanel);
  assert.deepEqual([start.time, start.city], [263, 81]);
  await select(127, 654); // 18:00 → 10:00
  const moving = await advance(125);
  assert.ok(moving.time > 127 && moving.time < start.time, JSON.stringify(moving));
  assert.notEqual(moving.landscape, start.landscape);
  assert.ok(moving.draws > start.draws);
  assert.notEqual((await read()).hash, hash, 'The intermediate texture must reach the visible phone');

  // Reverse while moving. A new target must start at the visible position.
  await select(331, 654); // 22:00
  const retarget = await page.evaluate(samplePanel);
  assert.ok(Math.abs(retarget.time - moving.time) <= 1, JSON.stringify({ moving, retarget }));
  const returning = await advance(125);
  assert.ok(returning.time > moving.time && returning.time < 331, JSON.stringify(returning));
  const night = await advance(200);
  assert.equal(night.time, 331);
  assert.notEqual(returning.landscape, night.landscape);
  assert.equal((await read()).degrees, '14');

  await select(309, 766); // Guilin → Huangshan
  const crossing = await advance(130);
  assert.ok(crossing.city > 81 && crossing.city < 309, JSON.stringify(crossing));
  assert.equal(crossing.time, 331);
  assert.notEqual(crossing.landscape, night.landscape);
  const final = await advance(200);
  assert.deepEqual([final.time, final.city], [331, 309]);
  assert.notEqual(crossing.landscape, final.landscape);
  const frame = await read();
  assert.deepEqual([frame.city, frame.degrees], ['安徽 · 黄山', '1']);
  assert.deepEqual(await advance(1000), final, 'Panel must stop painting at rest');
  assert.equal((await read()).copies, frame.copies);
  if (flat) return;

  const [x, y] = point(rect, 195, 400, front);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + rect.w * 0.16, y, { steps: 2 });
  await page.mouse.up();
  await settle();
  const rotated = await read();
  assert.notEqual(rotated.hash, frame.hash);
  assert.ok(rotated.copies > frame.copies);
  assert.deepEqual(await page.evaluate(samplePanel), final, 'Rotation must reuse the finished texture');
}

test('WebGL phone animates weather, reverses and reuses the settled panel', (t) => animate(t, false));
test('The 2D fallback animates the same weather controls and stops when settled', (t) => animate(t, true));
