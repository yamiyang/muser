import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const resolveDir = fileURLToPath(new URL('../../', import.meta.url));
async function bundle(contents) {
  return build({
    stdin: { contents, resolveDir },
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    keepNames: true,
  });
}

test('both application entry points omit the inspector when disabled', async () => {
  for (const path of ['@kinyo/ui/core', '@kinyo/ui']) {
    const result = await bundle(
      `import * as sdk from '${path}'; window.sdk = sdk; if (false) import('@kinyo/ui/inspector')`
    );
    assert.ok(!Object.keys(result.metafile.inputs).some((file) => file.includes('/inspector/')));
  }
});

test('real canvas picking, owner paints, clipboard, docking and cleanup', async (t) => {
  const app = await bundle(`
    import { Element, useElement } from '@kinyo/ui/core';
    import { installInspector } from '@kinyo/ui/inspector';
    class Card extends Element {
      render() { return (b) => b.rect([0, 0, 60, 40], { fillStyle: this.props.color }); }
    }
    class Scene extends Element {
      state = { tone: 'blue', accessToken: 'private' };
      render() {
        const card = useElement(Card, { width: 60, height: 40 });
        return [() => {}, () => card({color: this.state.tone}).paste({x:10, y:20})];
      }
    }
    const canvas = document.querySelector('canvas');
    const root = window.root = new Scene({ canvas, width: 180, height: 120 });
    root.init({});
    canvas.style.cssText = 'width:360px;height:240px';
    window.actions = [];
    for (const type of ['pointerdown','mousedown','touchstart','click']) canvas.addEventListener(type, () => actions.push(type));
    window.changes = [];
    window.showRegion = true;
    window.tool = installInspector(root, {
      onOpenChange: value => changes.push(value),
      regions: element => element === root || !window.showRegion ? [] : [{ name:'Scroll', x:5, y:3, width:35, height:22,
        children:[{name:'Badge', x:0, y:-6, width:28, height:19}] }]
    });
  `);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error));
  page.setDefaultTimeout(4500);
  await page.route('https://example.org/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><canvas></canvas></body>' })
  );
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('https://example.org/');
  await page.addScriptTag({ content: app.outputFiles[0].text });
  const inspector = page.locator('[data-motmot-inspector]');
  const selected = inspector.locator('[aria-selected=true]');
  await page.keyboard.press('Control+Shift+F8');
  const pick = inspector.getByTitle('Pick element');
  const overview = inspector.locator('#overview');
  const rootRow = inspector.getByRole('treeitem').first();
  const noSelection = async () => {
    await overview.waitFor();
    assert.equal(await selected.count(), 0);
    assert.equal(await inspector.locator('.highlight, .tag, .property').count(), 0);
    assert.equal(await inspector.getByTitle('Copy path').isVisible(), false);
    assert.equal(await pick.getAttribute('aria-pressed'), 'false');
  };
  await noSelection();
  await page.mouse.click(36, 50);
  assert.deepEqual(await page.evaluate(() => actions.splice(0)), ['pointerdown', 'mousedown', 'click']);
  await rootRow.hover();
  assert.equal(await inspector.locator('.tag').count(), 1);
  assert.equal(await selected.count(), 0);
  await page.mouse.move(36, 50);
  await noSelection();
  await rootRow.click();
  assert.ok(!(await inspector.locator('section').innerText()).includes('private'));
  assert.equal(await inspector.getByTitle('Copy accessToken').count(), 0);
  await selected.locator('button').click();
  await pick.click();
  await page.mouse.move(36, 50);
  assert.equal(await inspector.locator('.tag').innerText(), 'Badge · 28 × 19');
  await page.mouse.click(36, 50);
  assert.deepEqual(await page.evaluate(() => actions), []);
  assert.equal(await selected.locator('span').innerText(), 'Badge');
  assert.match(await inspector.locator('#owner').innerText(), /Owner:/);
  await inspector.getByTitle('Copy path').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /\/Scroll\[0\]\/Badge\[0\]$/);
  await inspector.getByTitle('Copy color').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'blue');
  await pick.click();
  await page.keyboard.press('Escape');
  assert.equal(await pick.getAttribute('aria-pressed'), 'false');
  assert.equal(await selected.locator('span').innerText(), 'Badge');
  await page.keyboard.press('Escape');
  await noSelection();
  await inspector.getByText('Flash paints').click();
  await page.evaluate(() => root.setState({ tone: 'green' }));
  await inspector.locator('.flash').first().waitFor();
  await noSelection();
  assert.equal(await overview.locator('tbody td').last().innerText(), '1');
  await inspector.getByText('Badge', { exact: true }).click();
  assert.equal(await inspector.locator('#metrics b').last().innerText(), '1');
  await page.evaluate(() => (window.showRegion = false));
  await noSelection();
  await page.mouse.click(36, 50);
  assert.deepEqual(await page.evaluate(() => actions.splice(0)), ['pointerdown', 'mousedown', 'click']);
  await inspector.getByTitle('Float').click();
  const before = await inspector.locator('section').boundingBox();
  await page.mouse.move(before.x + 50, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x - 50, before.y + 70);
  await page.mouse.up();
  const after = await inspector.locator('section').boundingBox();
  assert.equal(after.x, before.x - 100);
  await inspector.getByTitle('Dock').click();
  await page.setViewportSize({ width: 360, height: 640 });
  assert.equal((await inspector.locator('section.bottom').boundingBox()).width, 360);
  await inspector.getByTitle('Pick element').tap();
  await page.touchscreen.tap(36, 44);
  assert.equal(await selected.locator('span').innerText(), 'Card');
  assert.deepEqual(await page.evaluate(() => actions), []);
  await inspector.getByTitle('Clear selection').tap();
  await noSelection();
  await page.keyboard.press('Escape');
  assert.equal(await inspector.count(), 0);
  await page.evaluate(() => tool.destroy());
  await page.keyboard.press('Control+Shift+F8');
  assert.equal(await inspector.count(), 0);
  assert.deepEqual(await page.evaluate(() => changes), [true, false]);
  assert.deepEqual(errors, []);
});

test('a native app exposes semantic regions and tears down the optional inspector', async (t) => {
  const script = await bundle(`
    import { Button, createApp } from '@kinyo/ui';
    import { installInspector } from '@kinyo/ui/inspector';
    const app = createApp(document.querySelector('canvas'), { width: 240, height: 80 });
    window.actions = 0;
    app.render(Button({ width: 100, height: 40, text: 'Save', onClick() { actions++; } }));
    const tool = installInspector(app, { shortcut: false });
    Object.assign(window, { app, tool });
    tool.open();
  `);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 540 } });
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<body style="margin:0"><canvas></canvas></body>');
  await page.addScriptTag({ content: script.outputFiles[0].text });
  const inspector = page.locator('[data-motmot-inspector]');
  await inspector.getByTitle('Pick element').click();
  await page.mouse.click(30, 18);
  assert.equal(await inspector.locator('[aria-selected=true] span').innerText(), 'Save');
  assert.equal(await page.evaluate(() => actions), 0);
  await page.evaluate(() => app.unmount());
  assert.equal(await inspector.count(), 0);
  assert.equal(await page.evaluate(() => tool.isOpen), false);
  assert.deepEqual(errors, []);
});
