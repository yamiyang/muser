import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: `export { Calendar, Carousel } from 'motmot-ui/layers';
                 export { Element, useElement, pickAt } from 'motmot/core';`,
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
    hasTouch: true,
    deviceScaleFactor: 2,
    reducedMotion: motion ? 'no-preference' : 'reduce',
    timezoneId: 'America/Los_Angeles',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><body style="margin:0"><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate((name) => {
    window.canvas = document.querySelector('canvas');
    const calendar = name === 'Calendar';
    window.view = new UI[name]({ canvas, width: calendar ? 280 : 276, height: calendar ? 258 : 110 });
    window.log = [];
    window.paint = [];
    window.accept = true;
    const ctx = canvas.getContext('2d'),
      draw = ctx.fillText;
    ctx.fillText = function (text, ...args) {
      paint.push(text);
      return draw.call(this, text, ...args);
    };
    window.pixel = (x, y) => [...ctx.getImageData(view.PR * x, view.PR * y, 1, 1).data];
    window.update = (value) => {
      log.push(value);
      if (accept) view.init({ value });
    };
    view.init({
      ...(calendar ? { value: '2024-01-31' } : { value: 0, items: ['One', 'Two', 'Three'] }),
      theme: { accent: '#2244ff', soft: '#e0efff', text: '#102033', surface: '#ffffff', muted: '#667788' },
      onChange: update,
    });
  }, name);
  return page;
}
const changes = (page) => page.evaluate(() => log);
const blue = [34, 68, 255, 255];

test('Calendar browses before commit and paints the actual leap day in either locale', async (t) => {
  const page = await mount(t, 'Calendar');
  assert.deepEqual(await page.evaluate(() => paint.slice(0, 8)), ['2024 年 1 月', ...'一二三四五六日']);
  await page.mouse.click(260, 20);
  await page.waitForFunction(() => paint.includes('2024 年 2 月'));
  assert.deepEqual(await changes(page), []);
  await page.mouse.click(140, 205);
  assert.deepEqual(await changes(page), ['2024-02-29']);
  const actual = await page.evaluate(() => {
    paint.length = 0;
    view.init({ locale: 'en' });
    return { title: paint.slice(0, 8), selected: pixel(140, 195), week: paint.slice(36, 43) };
  });
  assert.deepEqual(actual, {
    title: ['February 2024', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    selected: blue,
    week: ['26', '27', '28', '29', '1', '2', '3'],
  });
  await page.touchscreen.tap(178, 205);
  await page.mouse.click(20, 20);
  await page.waitForFunction(() => paint.slice(-50)[0] === 'February 2024');
  await page.keyboard.press('Enter');
  assert.deepEqual(await changes(page), ['2024-02-29', '2024-03-01', '2024-02-01']);
});

test('Calendar keyboard navigation clamps month ends, crosses DST, respects external dates and disabled', async (t) => {
  const page = await mount(t, 'Calendar');
  await page.locator('canvas').focus();
  for (const key of ['Tab', 'PageDown', 'Enter', 'Shift+PageDown', 'Space', 'ArrowRight', 'Enter'])
    await page.keyboard.press(key);
  assert.deepEqual(await changes(page), ['2024-02-29', '2025-02-28', '2025-03-01']);
  await page.evaluate(() => view.init({ value: '2024-03-10' }));
  for (const key of ['ArrowRight', 'Enter', 'ArrowDown', 'End', 'Space', 'Home', 'ArrowUp', 'Enter'])
    await page.keyboard.press(key);
  await page.evaluate(() => view.init({ value: '2024-12-31' }));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.evaluate(() => view.init({ disabled: true }));
  await page.mouse.click(26, 81);
  await page.keyboard.press('PageUp');
  await page.keyboard.press('Space');
  assert.deepEqual((await changes(page)).slice(3), ['2024-03-11', '2024-03-24', '2024-03-11', '2025-01-01']);
});

test('Calendar keeps the selected value controlled, including rejected and invalid inputs', async (t) => {
  const page = await mount(t, 'Calendar');
  await page.evaluate(() => {
    window.accept = false;
    view.init({ value: '2024-02-29' });
  });
  await page.mouse.click(102, 205);
  await page.keyboard.press('Enter');
  assert.deepEqual(await changes(page), ['2024-02-28', '2024-02-28']);
  assert.deepEqual(await page.evaluate(() => pixel(140, 195)), blue);
  const result = await page.evaluate(() => {
    view.init({ value: 'bad-date' });
    const safe = paint.slice(-50);
    view.resize(248, 236, 1.5);
    view.init({ value: '2100-01-31', locale: 'en' });
    return [safe[0], paint.slice(-50)[0], canvas.width, canvas.height];
  });
  assert.match(result[0], /^\d{4} 年 \d+ 月$/);
  assert.deepEqual(result.slice(1), ['January 2100', 372, 354]);
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Enter');
  assert.equal((await changes(page)).at(-1), '2100-02-28');
});

test('Carousel wraps arrows, jumps via dots and keyboard, and snaps when reduced motion is set', async (t) => {
  const page = await mount(t, 'Carousel');
  assert.deepEqual(await page.evaluate(() => paint), ['01 / 03', 'One']);
  await page.mouse.click(18, 92);
  assert.deepEqual(await page.evaluate(() => [paint.slice(-2), pixel(158, 92)]), [
    ['03 / 03', 'Three'],
    blue,
  ]);
  await page.touchscreen.tap(258, 92);
  await page.mouse.click(138, 92);
  await page.mouse.click(138, 92);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Space', 'Enter'])
    await page.keyboard.press(key);
  assert.deepEqual(await changes(page), [2, 0, 1, 2, 1, 0, 2, 0, 1]);
  await page.evaluate(() => {
    window.accept = false;
  });
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await page.evaluate(() => [log.at(-1), pixel(138, 92)]), [2, blue]);
  await page.evaluate(() => view.init({ disabled: true }));
  await page.keyboard.press('Home');
  await page.mouse.click(258, 92);
  assert.equal((await changes(page)).length, 10);
});

test('Carousel clamps stale indices after updates and removes controls for zero or one slide', async (t) => {
  const page = await mount(t, 'Carousel');
  const actual = await page.evaluate(() => {
    view.init({ value: 1000 });
    const last = paint.slice(-2);
    view.init({ items: ['Only'] });
    const one = paint.slice(-2);
    view.init({ items: [] });
    const empty = paint.at(-1);
    view.init({ locale: 'en' });
    return { last, one, empty, en: paint.at(-1), interactive: view.interactive };
  });
  assert.deepEqual(actual, {
    last: ['03 / 03', 'Three'],
    one: ['01 / 01', 'Only'],
    empty: '暂无内容',
    en: 'No slides',
    interactive: false,
  });
  await page.mouse.click(258, 92);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await changes(page), []);
  await page.evaluate(() =>
    view.init({ items: Array.from({ length: 100 }, (_, i) => 'Item ' + i), value: 90 })
  );
  await page.mouse.click(158, 92);
  assert.deepEqual(await changes(page), [91]);
});

test('Carousel slides real child canvases, retargets across the seam and settles into one hittable slide', async (t) => {
  const page = await mount(t, 'Carousel', true);
  await page.evaluate(() => {
    class Tile extends UI.Element {
      created() {
        this.addEventListener('click', () => log.push(this.props.name));
      }
      render() {
        return (b) => b.rect([0, 0, '100%', '100%'], { fillStyle: this.props.color });
      }
    }
    window.frames = [];
    view.init({
      renderItem(item, box, index) {
        frames.push([index, box.x]);
        UI.useElement(Tile, { key: item, width: box.width, height: box.height })({
          name: item,
          color: ['#ff0000', '#00ff00', '#0000ff'][index],
        }).paste(box);
      },
    });
  });
  await page.mouse.click(18, 92);
  await page.waitForFunction(() => frames.some(([i, x]) => i === 2 && x < 0 && x > -276));
  await page.waitForFunction(() => view.view.placements.length === 1 && pixel(138, 31)[2] === 255);
  await page.mouse.click(138, 31);
  await page.mouse.click(258, 92);
  await page.waitForFunction(() => frames.some(([i, x]) => i === 0 && x > 0 && x < 276));
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => view.view.placements.length === 1 && pixel(138, 31)[1] === 255);
  await page.mouse.click(138, 31);
  assert.deepEqual(await changes(page), [2, 'Three', 0, 1, 'Two']);
  const result = await page.evaluate(() => {
    view.init({ motion: false, value: 2 });
    const last = frames.at(-1);
    const count = view.view.placements.length;
    const tile = UI.pickAt(view, 20, 20).target;
    view.destroy();
    return { last, count, disposed: tile.disposed };
  });
  assert.deepEqual(result, { last: [2, 0], count: 1, disposed: true });
});
