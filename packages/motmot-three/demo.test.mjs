import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser;
before(async () => {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function openDemo(t, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 760 }, ...options });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  // Count real WebGL submissions independently of the demo's texture.onUpdate.
  await page.addInitScript(() => {
    window.canvasUploads = [];
    const proto = WebGL2RenderingContext.prototype;
    for (const name of ['texImage2D', 'texSubImage2D']) {
      const original = proto[name];
      proto[name] = function (...args) {
        const result = original.apply(this, args);
        const source = args.at(-1);
        if (source instanceof HTMLCanvasElement) window.canvasUploads.push([source.width, source.height]);
        return result;
      };
    }
  });
  await page.goto(new URL('./dist/index.html?test', import.meta.url).href);
  await page.waitForFunction(() => window.probe?.().frames > 0, null, { timeout: 5000 });
  return page;
}

async function snapshot(page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const state = await page.evaluate(() => ({
    ...window.probe(),
    actual: window.canvasUploads,
    label: document.getElementById('status').textContent,
  }));
  assert.equal(state.connected, true, 'the texture and stage must belong to one Motmot tree');
  assert.equal(state.uploads, state.actual.length);
  return state;
}

async function press(page, action, touch = false) {
  const { x, y } = await page.evaluate(
    (name) => window.probe().controls.find((control) => control.action === name),
    action
  );
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  return snapshot(page);
}

test('one native WebGL stage, no uploads on camera movement and accurate angled clicks', async (t) => {
  const page = await openDemo(t);
  const first = await snapshot(page);
  assert.deepEqual(first.actual, [[1920, 1120]]);
  assert.deepEqual([first.frames, first.paints, first.hz, first.on], [1, 1, 72, true]);
  const native = await page.evaluate(() => {
    const canvas = document.querySelector('#stage canvas');
    return canvas.getContext('webgl2') instanceof WebGL2RenderingContext && !canvas.getContext('2d');
  });
  assert(native);
  assert.deepEqual(await snapshot(page), first, 'idle UI should be still');

  const raised = await press(page, 'increase');
  assert.deepEqual([raised.hz, raised.frames, raised.paints, raised.uploads], [84, 2, 2, 2]);
  assert.match(raised.label, /84/);

  await page.mouse.move(120, 200);
  await page.mouse.down();
  await page.mouse.move(740, 490, { steps: 6 });
  await page.mouse.up();
  const moved = await snapshot(page);
  assert(moved.frames > raised.frames);
  assert.deepEqual([moved.yaw, moved.elev], [-0.94, 0.55]);
  assert.deepEqual([moved.paints, moved.uploads, moved.version], [2, 2, raised.version]);
  const off = await press(page, 'power');
  assert.deepEqual([off.on, off.paints, off.uploads], [false, 3, 3]);
  assert.match(off.label, /已关闭/);
  await page.locator('#home').click();
  const reset = await snapshot(page);
  assert.deepEqual([reset.yaw, reset.elev, reset.uploads], [first.yaw, first.elev, 3]);
});

test('batched writes and a no-op at the frequency limit, then a touch after reload', async (t) => {
  const page = await openDemo(t, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  await page.evaluate(() => {
    const stage = document.getElementById('stage');
    // Several state updates in one JS task must share a single Motmot frame.
    for (const key of ['+', '+', '+', '+', 'ArrowRight']) {
      stage.dispatchEvent(new KeyboardEvent('keydown', { key }));
    }
  });
  const high = await snapshot(page);
  assert.deepEqual([high.hz, high.frames, high.paints, high.uploads], [120, 2, 2, 2]);
  assert.deepEqual(await press(page, 'increase', true), high);
  await page.reload();
  const lower = await press(page, 'decrease', true);
  assert.deepEqual([lower.hz, lower.frames, lower.paints, lower.uploads], [60, 2, 2, 2]);
});

test('restoring WebGL uploads the existing panel once and preserves interaction', async (t) => {
  const page = await openDemo(t);
  const first = await snapshot(page);
  const supported = await page.evaluate(() => {
    const canvas = document.querySelector('#stage canvas');
    const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!ext) return false;
    canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 50), {
      once: true,
    });
    ext.loseContext();
    return true;
  });
  if (!supported) return t.skip('WEBGL_lose_context unavailable');
  await page.waitForFunction(() => window.canvasUploads.length > 1, null, { timeout: 5000 });
  const restored = await snapshot(page);
  assert.deepEqual([restored.uploads, restored.paints, restored.hz], [2, first.paints, first.hz]);
  const off = await press(page, 'power');
  assert.deepEqual([off.on, off.uploads], [false, 3]);
});
