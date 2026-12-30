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

// Observe only canvases and browser drawing commands. All interaction goes
// through real mouse or touch input, including the curved glass hit test.
function observe(flat) {
  const view = (window.classic = { attempts: 0, copies: 0, paints: 0 });
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind === 'webgl2') {
      view.attempts++;
      if (flat) return null;
      view.gl = this;
    }
    return get.call(this, kind, ...args);
  };
  for (const type of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const text = type.prototype.fillText;
    type.prototype.fillText = function (s, x, y, ...args) {
      if (this.canvas.width === 960 && this.canvas.height === 720) {
        if (/^0[123]\s/.test(s)) {
          view.paints++;
          view.scene = s.slice(2).trim();
        }
        if (/^速度 /.test(s)) view.speed = parseFloat(s.slice(3));
      }
      if (this.canvas.id === 'site') {
        if (s === '展开屏幕' || s === '装回屏幕') view.screen = { label: s, x, y };
        if (s === '查看背面' || s === '回到正面') view.turn = { label: s, x, y };
      }
      return text.call(this, s, x, y, ...args);
    };
  }
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
    if (image === view.gl) view.copies++;
    if (
      this.canvas.id === 'site' &&
      image.width >= 720 &&
      image.width === image.height &&
      args.length === 4
    ) {
      view.frame = image;
      view.bounds = args;
    }
    return draw.call(this, image, ...args);
  };
}

function snapshot() {
  const { frame, bounds, screen, turn, copies, scene, attempts, speed, paints } = window.classic;
  const { top, left } = document.querySelector('#site').getBoundingClientRect();
  const [x, y, size] = bounds;
  const point = (a) => a && { label: a.label, x: a.x + left, y: a.y + top };
  const sample = document.createElement('canvas');
  sample.width = sample.height = 96;
  const ctx = sample.getContext('2d');
  ctx.drawImage(frame, 0, 0, 96, 96);
  const hash = (pixels) => new Uint32Array(pixels.data.buffer).reduce((n, v) => Math.imul(n, 31) + v, 0);
  return {
    scene,
    speed,
    copies,
    paints,
    attempts,
    screen: point(screen),
    turn: point(turn),
    rect: { x: x + left, y: y + top, size },
    image: hash(ctx.getImageData(0, 0, 96, 96)),
  };
}

// Project the face of the CRT independently of the renderer and raycaster.
const frontYaw = -0.39;
const pitch = 0.2;
function project({ x, y, size }, u, v, flat, expanded = false, yaw = frontYaw) {
  if (flat) {
    const [left, top, width] = expanded ? [40, 120, 640] : [134, 103, 452];
    return [x + (size * (left + (u * width) / 480)) / 720, y + (size * (top + (v * width) / 480)) / 720];
  }
  const X = (u / 480 - 0.5) * 4.18,
    Y = (0.5 - v / 360) * 3.135;
  const Z = 1.68 - 0.075 * (X / 2.09) ** 2 - 0.055 * (Y / 1.5675) ** 2;
  const { cos, sin } = Math;
  const depth = Z * cos(yaw) - X * sin(yaw);
  const a = expanded ? X * 1.635 : X * cos(yaw) + Z * sin(yaw);
  const b = expanded ? Y * 1.635 : (Y + 0.55) * cos(pitch) - depth * sin(pitch);
  const z = expanded ? 2.08 + (Z - 1.68) * 1.635 : (Y + 0.55) * sin(pitch) + depth * cos(pitch);
  const k = size / (2 * Math.tan((23 * Math.PI) / 360) * (21 - z));
  return [x + size / 2 + a * k, y + size / 2 - b * k];
}

async function open(t, { touch = false, flat = false, preview = false, motion = false } = {}) {
  const viewport = touch ? { width: 390, height: 844 } : { width: 1360, height: 900 };
  const page = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: touch ? 2 : 1,
    locale: 'zh-CN',
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(10000);
  await page.addInitScript(observe, flat);
  const target = new URL(url);
  if (preview) target.hash = '/experiments/desktop';
  await page.goto(target.href);
  await page.waitForFunction(() => window.classic.frame && window.classic.scene && window.classic.screen);
  const read = async () => {
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))
        )
    );
    return page.evaluate(snapshot);
  };
  const tap = async (target) => {
    const [x, y] = Array.isArray(target) ? target : [target.x, target.y];
    assert.ok(x > 0 && x < viewport.width && y > 65 && y < viewport.height, JSON.stringify({ x, y }));
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    return read();
  };
  const initial = await read();
  assert.ok(initial.attempts > 0);
  assert.equal(initial.copies > 0, !flat);
  assert.equal(initial.scene, '你好，世界');
  assert.equal(initial.speed, 1);
  assert.equal(initial.screen.label, '展开屏幕');
  assert.equal(initial.turn?.label, flat ? undefined : '查看背面');
  return { page, read, tap, initial };
}

// Sample just the waving glove on the rendered glass. The rest of the
// page (including the particles and the playback icon) can't affect this.
function gloveChanged([u, v]) {
  const { frame } = window.classic;
  const r = Math.floor(frame.width * 0.038);
  const pixels = frame
    .getContext('2d')
    .getImageData(Math.round(u * frame.width) - r, Math.round(v * frame.height) - r, 2 * r, 2 * r).data;
  const hash = new Uint32Array(pixels.buffer).reduce((n, value) => Math.imul(n, 31) + value, 0);
  window.firstGlove ??= hash;
  return window.firstGlove !== hash;
}

for (const flat of [false, true]) {
  test('Classic waves automatically ' + (flat ? 'on touch without WebGL' : 'in 3D'), async (t) => {
    const { page, initial, tap, read } = await open(t, { motion: true, flat, touch: flat });
    const glove = project({ x: 0, y: 0, size: 1 }, 344, 100, flat);
    await page.waitForFunction(gloveChanged, glove, { polling: 100 });
    const scroll = (y) => page.evaluate((top) => scrollTo(0, top), y);
    const awayAndBack = async () => {
      await scroll(1200);
      await page.waitForFunction(() => scrollY > innerHeight);
      const away = await read();
      await page.waitForTimeout(300);
      assert.equal((await read()).copies, away.copies);
      await scroll(0);
      await page.waitForFunction(() => scrollY === 0);
      await read();
    };
    if (!flat) {
      await awayAndBack();
      const resumed = await read();
      await page.waitForFunction((n) => window.classic.copies > n, resumed.copies);
    }
    const play = project(initial.rect, 157, 258, flat);
    const paused = await tap(play);
    await awayAndBack();
    await page.waitForTimeout(350);
    const still = await read();
    assert.equal(still.image, paused.image);
    assert.equal(still.copies, paused.copies);
    await tap(play);
    await page.evaluate(() => {
      delete window.firstGlove;
    });
    await page.waitForFunction(gloveChanged, glove, { polling: 100 });
  });
}

test('Classic speed drag, rotation, rear occlusion and playback stay independent', async (t) => {
  const { page, tap, read, initial } = await open(t);
  const { rect } = initial;
  const point = (x, yaw) => project(rect, x, 258, false, false, yaw);
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 3 });
    await page.mouse.up();
    return read();
  };
  const low = await tap(point(330));
  const high = await drag(point(330), point(410));
  assert.ok(low.speed < 1 && high.speed > 1);
  assert.ok(high.paints > low.paints);
  assert.notEqual(low.image, high.image);
  const reset = await tap(point(293));
  assert.equal(reset.speed, initial.speed);
  const rear = await tap(initial.turn);
  assert.equal(rear.turn.label, '回到正面');
  assert.notEqual(rear.image, initial.image);
  assert.equal(rear.paints, reset.paints, 'Turning the case must reuse the screen texture');
  const blocked = await tap(point(231, Math.PI + frontYaw));
  assert.equal(blocked.scene, initial.scene);
  if (blocked.turn.label === '回到正面') await tap(blocked.turn);

  const [x, y] = project(rect, 240, 150, false).map(Math.round);
  const dx = Math.round(rect.size * 0.12);
  const turned = await drag([x, y], [x + dx, y]);
  assert.notEqual(turned.image, initial.image);
  const yaw = frontYaw + (5.6 * dx) / rect.size;
  const next = await tap(point(231, yaw));
  assert.equal(next.scene, '漓江风帆');
  assert.notEqual(next.image, turned.image);
  const playing = await tap(point(157, yaw));
  await page.waitForFunction((n) => window.classic.copies >= n + 2, playing.copies);
  assert.notEqual((await read()).image, playing.image);
  const paused = await tap(point(157, yaw));
  assert.equal(paused.scene, next.scene);
  // At the reduced-motion rate the player would emit two more frames here.
  await page.waitForTimeout(350);
  assert.equal((await read()).copies, paused.copies);
});

for (const flat of [false, true]) {
  test(
    'Classic touch controls and state across expansion ' + (flat ? 'without WebGL' : 'in 3D'),
    async (t) => {
      const { tap, initial, page, read } = await open(t, { touch: true, flat });
      const next = await tap(project(initial.rect, 231, 258, flat));
      assert.equal(next.scene, '漓江风帆');
      assert.notEqual(next.image, initial.image);
      const expanded = await tap(next.screen);
      assert.equal(expanded.screen.label, '装回屏幕');
      assert.equal(expanded.scene, next.scene);
      assert.notEqual(expanded.image, next.image);
      const last = await tap(project(expanded.rect, 231, 258, flat, true));
      assert.equal(last.scene, '银河漫游');
      const restored = await tap(last.screen);
      assert.equal(restored.scene, last.scene);
      assert.equal(restored.screen.label, '展开屏幕');
      await page.evaluate(() => scrollTo(0, 56));
      const moved = await read();
      assert.ok(Math.abs(moved.rect.y + 56 - initial.rect.y) < 1);
      assert.equal((await tap(project(moved.rect, 83, 258, flat))).scene, '漓江风帆');
    }
  );
}

test('Labs transport controls the CRT but never changes the public home scene', async (t) => {
  const { page, read, tap, initial } = await open(t, { preview: true });
  const { x, y, size } = initial.rect;
  const key = (u) => [x + size * u, y + size * 0.799];
  const next = await tap(key(0.52));
  assert.equal(next.scene, '漓江风帆');
  assert.notEqual(next.image, initial.image);
  await page.mouse.move(...key(0.666));
  await page.mouse.down();
  await page.mouse.move(...key(0.725), { steps: 4 });
  await page.mouse.up();
  const faster = await read();
  assert.ok(faster.speed > 1);
  // A release on another control does not activate either one.
  await page.mouse.move(...key(0.52));
  await page.mouse.down();
  await page.mouse.move(...key(0.22));
  await page.mouse.up();
  assert.equal((await read()).scene, next.scene);
  await page.evaluate(() => (location.hash = '/home'));
  await page.waitForFunction(() => window.classic.scene === '你好，世界' && window.classic.speed === 1);
  const home = await read();
  assert.notEqual(home.image, initial.image);
  await page.goBack();
  await page.waitForFunction(() => window.classic.scene === '漓江风帆');
  assert.equal((await read()).speed, faster.speed);
});
