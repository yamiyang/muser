import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: "export { Transfer } from 'motmot-ui/layers';",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    globalName: 'UI',
    write: false,
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--disable-accelerated-2d-canvas'] });
});
after(() => browser?.close());

async function open(t, initial = {}, width = 284) {
  const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><body style="margin:0"><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ initial, width }) => {
      window.canvas = document.querySelector('canvas');
      window.field = new UI.Transfer({ canvas, width, height: 214 });
      window.changes = [];
      window.accept = true;
      let props = {
        theme: { accent: '#1a32ee', appearance: 'web' },
        value: ['z'],
        options: ['a', { label: 'Locked', value: 'b', disabled: true }, 'c', 'z'],
        ...initial,
        onChange(value) {
          changes.push(value);
          if (accept) update({ value });
        },
      };
      window.update = (next) => {
        props = { ...props, ...next };
        field.init(props);
      };
      window.pixel = (x, y) => [...canvas.getContext('2d').getImageData(2 * x, 2 * y, 1, 1).data];
      update({});
    },
    { initial, width }
  );
  return page;
}

test('Transfer checks rows on either side and moves in list order, retaining disabled and unloaded keys', async (t) => {
  const page = await open(t, {
    value: ['z', 'unknown', 'd'],
    options: [
      'a',
      { label: 'Locked', value: 'b', disabled: true },
      'c',
      'z',
      { label: 'Fixed', value: 'd', disabled: true },
    ],
  });
  await page.mouse.click(55, 89);
  await page.mouse.click(142, 87);
  assert.deepEqual(await page.evaluate(() => changes), []);
  await page.mouse.click(55, 123);
  await page.mouse.click(55, 55);
  await page.mouse.click(212, 55);
  await page.waitForFunction(() => pixel(133, 87)[0] === 26 && pixel(133, 127)[0] === 26);
  await page.mouse.click(142, 87);
  await page.mouse.click(142, 127);
  await page.mouse.click(212, 18);
  await page.mouse.click(142, 127);
  assert.deepEqual(await page.evaluate(() => changes), [
    ['z', 'unknown', 'd', 'a', 'c'],
    ['unknown', 'd', 'a', 'c'],
    ['unknown', 'd'],
  ]);
});

test('Transfer handles keyboard focus, skips disabled items and supports select all and Escape', async (t) => {
  const page = await open(t);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  for (const key of [
    'ArrowDown',
    'Space',
    'Enter',
    'ArrowRight',
    'End',
    'Enter',
    'ArrowLeft',
    'Control+a',
    'Escape',
    'Home',
    'Enter',
  ])
    await page.keyboard.press(key);
  assert.deepEqual(await page.evaluate(() => changes), [['z', 'c'], ['z'], ['z', 'a']]);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => changes.at(-1)), ['z', 'a', 'c']);
  assert.equal(await page.evaluate(() => changes.length), 4);
});

test('Transfer does not commit rejected moves or keep stale checks across disabled and replaced options', async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.accept = false;
  });
  await page.mouse.click(43, 55);
  await page.mouse.click(142, 87);
  await page.mouse.click(142, 87);
  await page.evaluate(() => update({ options: ['z', { label: 'A', value: 'a', disabled: true }, 'new'] }));
  await page.mouse.click(142, 87);
  await page.mouse.click(43, 89);
  await page.evaluate(() => update({ value: ['new', 'z'] }));
  await page.mouse.click(142, 87);
  await page.mouse.click(142, 127);
  await page.evaluate(() => update({ disabled: true }));
  await page.mouse.click(220, 18);
  await page.mouse.click(142, 127);
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => changes), [
    ['z', 'a'],
    ['z', 'a'],
  ]);
  await page.evaluate(() => update({ disabled: false }));
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => changes.length), 2);
});

test('Transfer scrolls independently by wheel, scrollbar, page keys, Home and End on 10,000 rows', async (t) => {
  const page = await open(t, { value: [], options: Array.from({ length: 10000 }, (_, i) => String(i)) });
  const consumed = await page.evaluate(
    () =>
      !canvas.dispatchEvent(
        new WheelEvent('wheel', { clientX: 60, clientY: 60, deltaY: 3, deltaMode: 1, cancelable: true })
      )
  );
  assert.equal(consumed, true);
  await page.mouse.click(55, 55);
  await page.mouse.click(142, 87);
  await page.mouse.move(116, 50);
  await page.mouse.down();
  await page.mouse.move(116, 300);
  await page.mouse.up();
  await page.waitForFunction(() => pixel(116, 201)[0] < 240);
  await page.mouse.move(55, 191, { steps: 2 });
  await page.mouse.click(55, 191);
  await page.mouse.click(142, 87);
  for (const key of ['Home', 'PageDown', 'Enter', 'End', 'PageUp', 'Enter']) await page.keyboard.press(key);
  assert.deepEqual(await page.evaluate(() => changes), [
    ['3'],
    ['3', '9999'],
    ['3', '9999', '6'],
    ['3', '9999', '6', '9993'],
  ]);
});

test('Transfer handles compact touch targets, duplicates, locale updates and teardown', async (t) => {
  const page = await open(t, { locale: 'en', value: [], options: ['alpha', 'alpha', 'beta'] }, 238);
  const en = await page.evaluate(() => canvas.toDataURL());
  await page.evaluate(() => update({ locale: 'zh-CN' }));
  assert.notEqual(await page.evaluate(() => canvas.toDataURL()), en);
  await page.touchscreen.tap(22, 18);
  await page.touchscreen.tap(119, 87);
  await page.touchscreen.tap(182, 55);
  await page.touchscreen.tap(119, 127);
  assert.deepEqual(await page.evaluate(() => changes), [['alpha', 'beta'], ['beta']]);
  await page.evaluate(() => field.destroy());
  await page.touchscreen.tap(22, 18);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => changes.length), 2);
});

test('Transfer touch scrolling stays local to the chosen pane', async (t) => {
  const options = Array.from({ length: 30 }, (_, i) => String(i));
  const value = options.slice(15);
  const page = await open(t, { options, value }, 238);
  await page.touchscreen.tap(231, 204);
  await page.touchscreen.tap(184, 191);
  await page.touchscreen.tap(119, 127);
  await page.touchscreen.tap(51, 55);
  await page.touchscreen.tap(119, 87);
  const remaining = value.slice(0, -1);
  assert.deepEqual(await page.evaluate(() => changes), [remaining, [...remaining, '0']]);
});

test('Transfer survives data replacement mid-drag and does not submit an offscreen focus by mistake', async (t) => {
  const options = Array.from({ length: 24 }, (_, i) => String(i));
  const page = await open(t, { options, value: [] });
  await page.mouse.move(116, 50);
  await page.mouse.down();
  await page.evaluate(() => update({ options: [] }));
  await page.mouse.move(116, 170);
  await page.mouse.up();
  await page.evaluate((items) => update({ options: items }), options);
  await page.evaluate(() =>
    canvas.dispatchEvent(new WheelEvent('wheel', { clientX: 55, clientY: 55, deltaY: 340 }))
  );
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => changes), []);
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => changes), [['0']]);
});
