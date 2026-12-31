import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser;
before(async () => {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function open(t, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1180, height: 800 }, ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const remote = process.env.MOTMOT_FLEET_URL;
  if (!remote) await page.context().setOffline(true);
  await page.addInitScript(() => {
    window.nativeDraws = 0;
    const proto = WebGL2RenderingContext.prototype;
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = proto[method];
      proto[method] = function (...args) {
        window.nativeDraws++;
        return original.apply(this, args);
      };
    }
  });
  const url = new URL(remote || './dist/fleet/index.html', import.meta.url);
  url.search = '?test';
  await page.goto(url.href);
  await page.waitForFunction(() => window.fleetStatus?.().frames > 0);
  assert.equal(await page.locator('canvas').count(), 1);
  return page;
}

async function snapshot(page, index) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  return page.evaluate((id) => ({ ...window.fleetStatus(id), draws: window.nativeDraws }), index);
}

test('one stage shares 1,000 cars across draw modes, stays idle and measures both paths', async (t) => {
  const page = await open(t);
  const start = await snapshot(page);
  assert.deepEqual([start.cars, start.wheels, start.batching], [1000, 4000, true]);
  assert.equal(start.instances, 6000);
  assert.equal(start.calls, start.draws);
  assert(start.calls > 0 && start.calls < 20);
  assert.deepEqual(await snapshot(page), start, 'no ongoing draw loop');
  await page.click('#plain');
  const plain = await snapshot(page);
  assert.equal(plain.batching, false);
  assert.equal(plain.calls, 6000);
  assert.equal(plain.calls, plain.draws - start.draws);
  assert.equal(plain.triangles, start.triangles);
  await page.click('#batch');
  const back = await snapshot(page);
  assert.equal(back.calls, back.draws - plain.draws);
  assert.equal(back.calls, start.calls);
  assert.deepEqual([back.yaw, back.pitch, back.zoom], [start.yaw, start.pitch, start.zoom]);
  await page.click('#compare');
  await page.waitForSelector('#results');
  const measured = await snapshot(page);
  assert.equal(measured.busy, false);
  assert.equal(measured.batching, true);
  assert.equal(measured.draws - back.draws, (plain.calls + back.calls) * 6);
  assert.equal(await page.textContent('#singleCalls'), '6,000 次');
  assert.equal(await page.textContent('#batchCalls'), start.calls + ' 次');
  for (const id of ['#batchTime', '#singleTime']) assert.match(await page.textContent(id), /^\d+\.\d{2} ms$/);
});

test('touch selection, orbit and separate car and front-wheel states survive refocusing', async (t) => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true });
  const first = await snapshot(page, 521);
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.touchscreen.tap(first.x, first.y);
  const close = await snapshot(page);
  assert.equal(close.focus, 521);
  assert(close.zoom > 1);
  await page.tap('#home');
  await page.mouse.move(120, 140);
  await page.mouse.down();
  await page.mouse.move(230, 185, { steps: 3 });
  await page.mouse.up();
  assert.notEqual((await snapshot(page)).yaw, first.yaw);
  await page.tap('#home');
  await page.tap('#prev');
  assert.equal((await snapshot(page)).focus, 520);
  await page.tap('#wheel');
  const turned = await snapshot(page);
  assert.notEqual(turned.steer, 0);
  assert.equal(turned.updatedInstances, 1);
  await page.tap('#paint');
  const changed = await snapshot(page);
  assert.notEqual(changed.paint, turned.paint);
  await page.tap('#next');
  const other = await snapshot(page);
  assert.deepEqual([other.focus, other.steer, other.paint], [521, 0, close.paint]);
  await page.tap('#prev');
  const restored = await snapshot(page);
  assert.deepEqual([restored.focus, restored.steer, restored.paint], [520, turned.steer, changed.paint]);
});
