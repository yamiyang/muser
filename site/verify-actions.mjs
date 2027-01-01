import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: "export { Dropdown, Popconfirm, Popover, Menu } from 'motmot-ui/layers';",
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

async function mount(t, name, motion = false) {
  const page = await browser.newPage({
    viewport: { width: 420, height: 360 },
    deviceScaleFactor: 2,
    reducedMotion: motion ? 'no-preference' : 'reduce',
    hasTouch: true,
  });
  const errors = [];
  page.setDefaultTimeout(4500);
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent(
    '<!doctype html><body style="margin:0"><canvas id="root" style="position:absolute;left:16px;top:16px"></canvas>'
  );
  await page.addScriptTag({ content: bundle });
  await page.evaluate((name) => {
    const canvas = document.querySelector('#root');
    window.control = new UI[name]({ canvas, width: name === 'Menu' ? 300 : 140, height: 42 });
    window.log = [];
    window.props = {
      text: 'Actions',
      title: 'Save changes?',
      content: 'This replaces the previous version.',
      locale: 'en',
      value: 'first',
      options: [
        'first',
        { value: 'disabled', label: 'Unavailable', disabled: true },
        { value: 'last', label: 'Last action' },
      ],
      theme: { appearance: 'web', accent: '#2277dd' },
      onSelect(value) {
        log.push(value);
      },
      onChange(value) {
        log.push(value);
        update({ value });
      },
      onConfirm() {
        log.push('confirmed');
      },
      onCancel() {
        log.push('cancelled');
      },
    };
    window.update = (patch) => {
      window.props = { ...props, ...patch };
      control.init(props);
    };
    window.pixel = (x, y) => [...canvas.getContext('2d').getImageData(2 * x, 2 * y, 1, 1).data];
    control.init(props);
  }, name);
  return page;
}

const popup = (page) => page.locator('canvas:not(#root)');
const result = (page) => page.evaluate(() => window.log);

test('Menu renders the controlled route at 2x, skips disabled links and wraps keyboard navigation', async (t) => {
  const page = await mount(t, 'Menu');
  const blue = [34, 119, 221, 255];
  assert.deepEqual(await page.evaluate(() => pixel(50, 40)), blue);
  await page.mouse.click(166, 35);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await result(page), ['last']);
  assert.deepEqual(await page.evaluate(() => pixel(250, 40)), blue);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await page.mouse.click(66, 35);
  await page.keyboard.press('Enter');
  await page.evaluate(() => update({ disabled: true }));
  await page.mouse.click(266, 35);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await result(page), ['last', 'first', 'last', 'first', 'last', 'first']);
});

test('Dropdown supports repeatable commands, click, touch and keyboard without triggering disabled actions', async (t) => {
  const page = await mount(t, 'Dropdown');
  await page.mouse.click(66, 35);
  await popup(page).click({ position: { x: 42, y: 60 } });
  assert.equal(await popup(page).count(), 1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await popup(page).count(), 0);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await page.touchscreen.tap(66, 35);
  await popup(page).tap({ position: { x: 44, y: 24 } });
  assert.deepEqual(await result(page), ['last', 'last', 'first']);
  await page.mouse.click(66, 35);
  await page.mouse.click(380, 325);
  assert.equal(await popup(page).count(), 0);
  await page.mouse.click(66, 35);
  await page.keyboard.press('Escape');
  assert.equal(await popup(page).count(), 0);
});

test('Dropdown scrolls beyond seven commands and dismisses obsolete commands on update', async (t) => {
  const page = await mount(t, 'Dropdown');
  await page.evaluate(() => update({ options: Array.from({ length: 12 }, (_, i) => 'action' + i) }));
  await page.mouse.click(66, 35);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await popup(page).hover({ position: { x: 36, y: 24 } });
  await popup(page).evaluate((c) => {
    window.scrolled = new Promise((resolve) => c.addEventListener('wheel', () => resolve(), { once: true }));
  });
  await page.mouse.wheel(0, 90);
  await page.evaluate(() => window.scrolled);
  await popup(page).click({ position: { x: 36, y: 24 } });
  assert.deepEqual(await result(page), ['action11', 'action1']);
  await page.mouse.click(66, 35);
  await page.evaluate(() => update({ options: ['replacement'] }));
  assert.equal(await popup(page).count(), 0);
  await page.mouse.click(66, 35);
  await page.evaluate(() => update({ disabled: true }));
  assert.equal(await popup(page).count(), 0);
  await page.keyboard.press('Enter');
  assert.deepEqual(await result(page), ['action11', 'action1']);
});

test('Popconfirm flips above the trigger, stays within the viewport, and separates dismissal from explicit actions', async (t) => {
  const page = await mount(t, 'Popconfirm');
  await page.locator('#root').evaluate((c) => {
    c.style.left = '275px';
    c.style.top = '310px';
  });
  await page.mouse.click(330, 330);
  const box = await popup(page).boundingBox();
  assert.ok(box.x >= 8 && box.x + box.width <= 412 && box.y >= 8 && box.y + box.height < 310);
  await popup(page).click({ position: { x: 18, y: 20 } });
  assert.deepEqual(await result(page), []);
  await popup(page).click({ position: { x: box.width - 56, y: box.height - 30 } });
  assert.equal(await popup(page).count(), 0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.mouse.click(330, 330);
  await page.mouse.click(40, 40);
  assert.deepEqual(await result(page), ['confirmed', 'cancelled']);
  assert.equal(await popup(page).count(), 0);
});

test('Popconfirm never calls a stale handler and permits destruction inside a callback', async (t) => {
  const page = await mount(t, 'Popconfirm');
  await page.mouse.click(66, 35);
  await page.evaluate(() => update({ title: 'A different operation?' }));
  assert.equal(await popup(page).count(), 0);
  await page.mouse.click(66, 35);
  await page.evaluate(() =>
    update({
      onConfirm() {
        log.push('latest');
        control.destroy();
      },
    })
  );
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.deepEqual(await result(page), ['latest']);
  assert.equal(await popup(page).count(), 0);
});

test('Popover wraps and scrolls text, then releases its popup on focus loss, disability and destruction', async (t) => {
  const page = await mount(t, 'Popover');
  await page.evaluate(() =>
    update({ content: 'First line\n第二行\n' + 'More details about the command. '.repeat(15) })
  );
  await page.touchscreen.tap(66, 35);
  const first = await popup(page).evaluate((c) => c.toDataURL());
  await page.keyboard.press('ArrowDown');
  assert.notEqual(await popup(page).evaluate((c) => c.toDataURL()), first);
  await page.keyboard.press('Tab');
  assert.equal(await popup(page).count(), 0);
  await page.mouse.click(66, 35);
  await page.evaluate(() => update({ disabled: true }));
  await page.mouse.click(66, 35);
  assert.equal(await popup(page).count(), 0);
  await page.evaluate(() => update({ disabled: false }));
  await page.mouse.click(66, 35);
  assert.equal(await popup(page).count(), 1);
  await page.evaluate(() => control.destroy());
  await page.keyboard.press('Enter');
  assert.equal(await popup(page).count(), 0);
});

test('Dropdown supports reversing the reveal and destroying during exit without orphan canvases', async (t) => {
  const page = await mount(t, 'Dropdown', true);
  await page.mouse.click(66, 35);
  await page.waitForFunction(() => document.querySelector('canvas:not(#root)')?.style.clipPath === '');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  assert.equal(await popup(page).count(), 1);
  await page.waitForFunction(() => document.querySelector('canvas:not(#root)')?.style.clipPath === '');
  await page.keyboard.press('Escape');
  await page.evaluate(() => control.destroy());
  assert.equal(await popup(page).count(), 0);
  assert.deepEqual(await result(page), []);
});
