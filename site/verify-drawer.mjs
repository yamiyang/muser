import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: "export { Drawer } from 'motmot-ui/layers';",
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

async function mount(t, props = {}, motion = false) {
  const page = await browser.newPage({
    viewport: { width: 640, height: 420 },
    deviceScaleFactor: 2,
    reducedMotion: motion ? 'no-preference' : 'reduce',
    hasTouch: true,
  });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent(
    '<!doctype html><body style="margin:0;height:1900px"><canvas id="root"></canvas><button>Next</button>'
  );
  await page.addScriptTag({ content: bundle });
  await page.evaluate((initial) => {
    window.log = [];
    window.drawer = new UI.Drawer({ canvas: document.querySelector('#root') });
    window.props = {
      trigger: 'Details',
      title: 'Activity',
      text: 'Queued for review.',
      locale: 'en',
      theme: { appearance: 'web', accent: '#2277dd' },
      onOpenChange(open) {
        log.push(open);
      },
      onClose() {
        log.push('close');
      },
      ...initial,
    };
    window.update = (patch) => {
      window.props = { ...props, ...patch };
      drawer.init(props);
    };
    window.overlay = () => document.querySelector('canvas[role=dialog]');
    window.pixel = (x, y) => [
      ...overlay()
        .getContext('2d')
        .getImageData(2 * x, 2 * y, 1, 1).data,
    ];
    drawer.init(props);
  }, props);
  return page;
}

const modal = (page) => page.getByRole('dialog');
const log = (page) => page.evaluate(() => window.log);
const white = [255, 255, 255, 255];

test('Drawer keeps keyboard focus on the modal, then restores trigger focus for Escape and button activation', async (t) => {
  const page = await mount(t);
  await page.mouse.click(60, 20);
  assert.equal(await modal(page).getAttribute('aria-label'), 'Activity');
  assert.deepEqual(await page.evaluate(() => [overlay().width, overlay().height]), [1280, 840]);
  assert.deepEqual(await page.evaluate(() => pixel(450, 270)), white);
  assert.ok(await page.evaluate(() => pixel(100, 270)[3] < 150));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement === overlay()), true);
  await page.keyboard.press('Escape');
  assert.equal(await modal(page).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'root');
  await page.keyboard.press('Enter');
  assert.equal(await modal(page).count(), 1);
  await page.mouse.click(550, 380);
  assert.equal(await modal(page).count(), 0);
  assert.deepEqual(await log(page), [true, false, 'close', true, false, 'close']);
});

test('Drawer mask and close icon respond to touch on either edge after a narrow viewport resize', async (t) => {
  const page = await mount(t, { placement: 'left', width: 280 });
  await page.touchscreen.tap(65, 18);
  assert.deepEqual(await page.evaluate(() => pixel(70, 180)), white);
  await page.touchscreen.tap(77, 250);
  assert.equal(await modal(page).count(), 1);
  await page.touchscreen.tap(550, 260);
  assert.equal(await modal(page).count(), 0);
  await page.touchscreen.tap(65, 18);
  await page.setViewportSize({ width: 248, height: 320 });
  await page.waitForFunction(() => overlay()?.width === 496);
  assert.deepEqual(await page.evaluate(() => pixel(191, 120)), white);
  assert.ok(await page.evaluate(() => pixel(240, 120)[3] < 150));
  await page.touchscreen.tap(190, 26);
  assert.equal(await modal(page).count(), 0);
  assert.deepEqual(await log(page), [true, false, 'close', true, false, 'close']);
});

test('Controlled drawer requests visibility and stays open until the parent accepts a dismissal', async (t) => {
  const page = await mount(t, { open: false });
  await page.mouse.click(65, 18);
  assert.deepEqual(await log(page), [true]);
  assert.equal(await modal(page).count(), 0);
  await page.evaluate(() => update({ open: true }));
  await page.keyboard.press('Escape');
  assert.deepEqual(await log(page), [true, false, 'close']);
  assert.equal(await modal(page).count(), 1);
  await page.evaluate(() => update({ title: 'Current activity', text: 'Updated', placement: 'left' }));
  assert.equal(await modal(page).getAttribute('aria-label'), 'Current activity');
  assert.equal(await modal(page).getAttribute('aria-description'), 'Updated');
  assert.deepEqual(await page.evaluate(() => pixel(100, 240)), white);
  await page.evaluate(() => update({ open: false }));
  assert.equal(await modal(page).count(), 0);
  assert.deepEqual(await log(page), [true, false, 'close']);
});

test('Long content scrolls within the panel, and disabling or destroying an open drawer detaches it', async (t) => {
  const page = await mount(t, {
    text: 'First line\n' + 'This entry needs more space.\n'.repeat(45) + 'Last line.',
  });
  await page.mouse.click(70, 20);
  const top = await modal(page).evaluate((c) => c.toDataURL());
  await page.keyboard.press('End');
  const bottom = await modal(page).evaluate((c) => c.toDataURL());
  assert.notEqual(top, bottom);
  await page.keyboard.press('Home');
  assert.equal(await modal(page).evaluate((c) => c.toDataURL()), top);
  await page.mouse.move(450, 245);
  await page.mouse.wheel(0, 125);
  await page.waitForFunction((initial) => overlay().toDataURL() !== initial, top);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.evaluate(() => update({ disabled: true }));
  await page.mouse.click(70, 20);
  assert.equal(await modal(page).count(), 0);
  await page.evaluate(() => update({ disabled: false, onClose: () => drawer.destroy() }));
  await page.mouse.click(70, 20);
  await page.mouse.click(180, 100);
  assert.equal(await modal(page).count(), 0);
  assert.equal(await page.evaluate(() => drawer.disposed), true);
  assert.deepEqual(await log(page), [true, true, false]);
});

test('A controlled drawer can start open, accept requests synchronously and restore external focus', async (t) => {
  const page = await mount(t, { open: true, motion: false }, true);
  assert.deepEqual(await page.evaluate(() => pixel(330, 200)), white);
  await page.evaluate(() => update({ open: false }));
  await page.getByRole('button').focus();
  await page.evaluate(() => update({ open: true, onOpenChange: (open) => update({ open }) }));
  assert.equal(await page.evaluate(() => document.activeElement === overlay()), true);
  await page.keyboard.press('Enter');
  assert.equal(await modal(page).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BUTTON');
  assert.deepEqual(await log(page), ['close']);
});

test('Drawer animates from its edge and supports reversing direction and cleanup in flight', async (t) => {
  const page = await mount(t, {}, true);
  const origin = new Date('2026-01-01T10:00:00Z');
  await page.clock.install({ time: origin });
  await page.clock.pauseAt(new Date(origin.getTime() + 60_000));
  await page.mouse.click(70, 20);
  await page.clock.runFor(96);
  assert.deepEqual(await page.evaluate(() => pixel(622, 260)), white);
  assert.notDeepEqual(await page.evaluate(() => pixel(300, 260)), white);
  await page.clock.runFor(160);
  assert.deepEqual(await page.evaluate(() => pixel(300, 260)), white);
  await page.keyboard.press('Escape');
  await page.clock.runFor(80);
  assert.notDeepEqual(await page.evaluate(() => pixel(300, 260)), white);
  await page.evaluate(() => update({ open: true }));
  await page.clock.runFor(260);
  assert.equal(await modal(page).count(), 1);
  assert.deepEqual(await page.evaluate(() => pixel(300, 260)), white);
  await page.evaluate(() => {
    update({ open: false });
    drawer.destroy();
  });
  await page.clock.runFor(300);
  assert.equal(await modal(page).count(), 0);
});
