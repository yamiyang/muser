const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium, bundle } = require('./browser.cjs');

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

async function launch(t, source) {
  const page = await browser.newPage({ viewport: { width: 420, height: 260 }, deviceScaleFactor: 2 });
  t.after(() => page.close());
  await page.setContent('<!doctype html><body><div id="existing">Existing page</div></body>');
  await page.addScriptTag({ content: await bundle(source) });
  return page;
}

test('createApp() mounts a viewport canvas, preserves state on resize and removes its DOM on unmount', async (t) => {
  const page = await launch(t, `
    import { Button, View, component, createApp } from 'motmot';
    let mounts = 0, disposals = 0;
    const Counter = component(({ signal, onMount, onCleanup }) => {
      const count = signal(0);
      onMount(() => { mounts++; });
      onCleanup(() => { disposals++; });
      return () => (
        <View className="h-full bg-white">
          <Button testId="counter" onClick={() => count.update(v => v + 1)}>Count {count.value}</Button>
        </View>
      );
    });
    const app = createApp();
    app.render(<Counter />);
    window.sample = {
      app, lifecycle: () => [mounts, disposals],
      size: () => {
        const { x, y, width, height } = app.canvas.getBoundingClientRect();
        return [x, y, width, height, app.canvas.width, app.canvas.height];
      }
    };
  `);

  const size = () => page.evaluate(() => sample.size());
  assert.deepEqual(await size(), [0, 0, 420, 260, 840, 520]);
  assert.equal(await page.locator('canvas').count(), 1);
  assert.ok(await page.evaluate(() => document.fullscreenElement === null));
  await page.getByRole('button', { name: 'Count 0' }).click();
  await page.getByRole('button', { name: 'Count 1' }).waitFor();

  await page.setViewportSize({ width: 640, height: 390 });
  await page.waitForFunction(() => sample.app.canvas.width === 1280 && sample.app.canvas.height === 780);
  assert.deepEqual(await size(), [0, 0, 640, 390, 1280, 780]);
  assert.deepEqual(await page.evaluate(() => sample.lifecycle()), [1, 0]);
  await page.getByRole('button', { name: 'Count 1' }).click();
  await page.getByRole('button', { name: 'Count 2' }).waitFor();

  await page.evaluate(() => {
    sample.app.unmount();
    sample.app.unmount();
  });
  await page.setViewportSize({ width: 700, height: 420 });
  assert.deepEqual(await page.evaluate(() => sample.lifecycle()), [1, 1]);
  assert.equal(await page.locator('canvas, [data-motmot-mirror]').count(), 0);
  assert.equal(await page.locator('#existing').textContent(), 'Existing page');
});

test('a supplied canvas remains owned by its caller; a failed auto app still removes its canvas', async (t) => {
  const page = await launch(t, `
    import { Paint, createApp } from 'motmot';
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    const embedded = createApp(canvas, { width: 112, height: 70, pixelRatio: 1 });
    const own = createApp({ semantics: false });
    const hadMirror = own.canvas.hasAttribute('data-motmot-semantics');
    embedded.render(<Paint render={() => {}} />);
    embedded.unmount();
    let failure;
    try {
      own.render(<Paint height={20} render={() => { throw Error('drawing failed'); }} />);
    } catch (error) {
      failure = error.message;
    }
    window.result = {
      sameCanvas: embedded.canvas === canvas,
      managed: own.canvas.isConnected,
      supplied: canvas.isConnected,
      size: [canvas.width, canvas.height],
      failure, hadMirror,
    };
  `);

  assert.deepEqual(await page.evaluate(() => result), {
    sameCanvas: true,
    managed: false,
    supplied: true,
    size: [112, 70],
    failure: 'drawing failed',
    hadMirror: false,
  });
});
