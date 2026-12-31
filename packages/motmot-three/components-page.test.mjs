import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const gallery = process.env.MOTMOT_KIT_URL ?? new URL('./dist/components/index.html', import.meta.url).href;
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

test('the XY panel shares a meter, keeps settings across panels, and releases old controls', async (t) => {
  const p = await open(t);
  await p.locator('#pad').click();
  await displayed(p, 'Pad3D · 0.65 / 0.82');
  await p.locator('#try').click();
  await displayed(p, 'Pad3D · 0.50 / 0.50');
  await p.locator('#mix').click();
  await displayed(p, 'Progress3D · 40%');
  await p.locator('#led').click();
  await p.locator('#try').click();
  await displayed(p, 'Indicator3D · OFF');
  await p.locator('#mix').click();
  await displayed(p, 'Progress3D · 0%');
  await p.locator('#mode').click();
  await p.locator('#try').click();
  await displayed(p, 'Segmented3D · X');
  await p.locator('#amount').click();
  await p.locator('#try').click();
  await displayed(p, 'Slider3D · 90%');
  await p.locator('#gain').click();
  await displayed(p, 'Knob3D · 72%');
  await p.locator('#pad').click();
  await displayed(p, 'Pad3D · 0.50 / 0.50');
  await p.locator('#amount').click();
  await displayed(p, 'Slider3D · 90%');
});

test('component deep links mount the right panel with touch and a working source link', async (t) => {
  const page = await open(t, true);
  const target = new URL(page.url());
  target.hash = 'Slider3D';
  await page.goto(target.href);
  await displayed(page, 'Slider3D · 80%');
  assert.match(await page.locator('#lang').getAttribute('href'), /lang=zh#Slider3D$/);
  await page.reload();
  await displayed(page, 'Slider3D · 80%');
  assert.match(await page.locator('#api').getAttribute('href'), /instruments\.ts$/);
  await page.locator('#scene').press('ArrowLeft');
  await displayed(page, 'Slider3D · 75%');
});
