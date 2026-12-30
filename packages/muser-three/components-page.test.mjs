import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const gallery = process.env.MUSER_KIT_URL ?? new URL('./dist/components/index.html', import.meta.url).href;
let browser;
before(async () => {
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function open(t, mobile = false, webgl = true) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 840 },
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  if (!webgl)
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (id, ...args) {
        return id === 'webgl2' ? null : get.call(this, id, ...args);
      };
    });
  const url = new URL(gallery);
  url.searchParams.set('lang', mobile ? 'en' : 'zh');
  await page.goto(url.href);
  return page;
}

async function displayed(page, text) {
  await page.waitForFunction(
    (text) => document.querySelector('#scene').getAttribute('aria-label')?.includes(text),
    text,
    { timeout: 4000 }
  );
}

test('the assembled kit responds to real picks, preserves settings and can reset the camera', async (t) => {
  const p = await open(t);
  await displayed(p, 'Knob3D · 72%');
  const drag = async (x, y, toX, toY) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(toX, toY, { steps: 4 });
    await p.mouse.up();
  };
  await drag(214, 480, 214, 448);
  await displayed(p, 'Knob3D · 92%');
  await p.mouse.click(405, 518);
  await displayed(p, 'Switch3D · OFF');
  await p.mouse.click(405, 518);
  await displayed(p, 'Switch3D · ON');
  await p.mouse.click(579, 532);
  await displayed(p, 'Button3D · 02 / 03');
  await p.mouse.click(284, 373);
  await displayed(p, 'BarSeries3D · CH');
  await p.locator('#gainLabel').click();
  await displayed(p, 'Label3D · GAIN');
  await p.locator('#try').click();
  await displayed(p, 'Label3D · 增益');
  await drag(495, 449, 597, 505);
  await p.locator('#reset').click();
  await p.mouse.click(214, 480);
  await displayed(p, 'Knob3D · 92%');
  await p.locator('#scene').press('ArrowDown');
  await displayed(p, 'Knob3D · 87%');
});

test('the English touch layout survives orientation changes and keeps its scene state', async (t) => {
  const p = await open(t, true);
  await displayed(p, 'Drag the blue knob');
  await p.touchscreen.tap(272, 289);
  await displayed(p, 'Button3D · 02 / 03');
  await p.touchscreen.tap(188, 282);
  await displayed(p, 'Switch3D · OFF');
  await p.setViewportSize({ width: 1000, height: 690 });
  await p.waitForFunction(() => document.querySelector('#scene').clientWidth > 400);
  await p.locator('#next').tap();
  await displayed(p, 'Button3D · 02 / 03');
  await p.setViewportSize({ width: 320, height: 700 });
  await p.waitForFunction(() => document.querySelector('#scene').clientWidth < 300);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.ok(
    await p.evaluate(
      () =>
        document.querySelector('#catalog').getBoundingClientRect().left >=
        document.querySelector('#home').getBoundingClientRect().right
    )
  );
  assert.match(await p.locator('#catalog').getAttribute('href'), /lang=en#\/components$/);
});

test('without WebGL 2 the kit still offers code and links to the component sources', async (t) => {
  const p = await open(t, false, false);
  assert.match(await p.locator('#message').textContent(), /WebGL 2/);
  await p.locator('#spectrum').click();
  await displayed(p, 'BarSeries3D');
  assert.match(await p.locator('#api').getAttribute('href'), /bar-series\.ts$/);
});
