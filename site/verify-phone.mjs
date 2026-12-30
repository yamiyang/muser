import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const url = new URL(process.env.MUSER_SITE_URL ?? new URL('./index.html', import.meta.url));
url.searchParams.set('lang', 'zh');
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
const front = [-0.39, 0.1, -0.115];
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
      Z = 0.418;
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

async function open(t, touch, flat) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1360, height: 900 },
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: touch ? 2 : 1,
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => {
    if (message.location().url?.endsWith('/favicon.ico')) return;
    if (message.type() === 'error' || /Using the 2D weather view/.test(message.text()))
      errors.push(message.text());
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addInitScript(observe, flat);
  await page.goto(url.href);
  await page.waitForFunction(() => window.phoneTest.frame && window.phoneTest.paints);
  // Exercise the scrolling strip as well as the fixed desktop canvas.
  if (touch) await page.evaluate(() => scrollTo(0, 130));
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        )
    );
  await settle();
  if (touch) assert.ok(await page.evaluate(() => scrollY > 0));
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
  const { page, tap, read, settle } = await open(t, touch, flat);
  // A fixed patch of the sky outside the phone must respond to a new time
  // and remain unchanged when only the phone rotates.
  const sky = () =>
    page.screenshot({
      clip: touch ? { x: 326, y: 465, width: 48, height: 75 } : { x: 1160, y: 385, width: 116, height: 125 },
    });
  const sunset = await sky();
  const initial = await read();
  assert.ok(initial.attempts > 0);
  assert.equal(initial.copies > 0, !flat);
  assert.ok(initial.opaque > 600, 'Empty phone image');
  assert.deepEqual([initial.city, initial.degrees], ['桂林 · 漓江', '17']);
  const { rect } = initial;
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
  await tap(point(rect, 263, 654, back));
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
  await tap([rect.x + rect.w / 4, rect.y + rect.h / 2]);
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
}

test('Desktop weather controls, rear occlusion and picking after rotation', (t) => exercise(t, false));
test('Touch weather controls and horizontal rotation after scrolling', (t) => exercise(t, true));
test('Without WebGL 2 the high-resolution weather panel remains interactive', (t) => exercise(t, true, true));
