import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Two dials, two buttons and a switch. CSS pixels, stage units and the WebGL
// drawing buffer all have different dimensions. Use actual captured pointers.
const fixture = `
  import { Mot } from 'motmot/core';
  import { ThreeStage, Knob3D, Button3D, Switch3D, bindControls } from './src/index.ts';

  const canvas = document.body.appendChild(document.createElement('canvas'));
  const presses = [], toggles = [];
  let pointer;
  canvas.addEventListener('pointerdown', e => { pointer = e.pointerId; });
  class Replacement extends Button3D {}

  class Panel extends ThreeStage {
    state = { a: 0.25, b: 0.75, checked: false, replace: false };
    render({ camera, own }) {
      camera.position.z = 5;
      camera.fov = 2 * Math.atan(1 / 5) * 180 / Math.PI;
      own(bindControls(this, canvas));
      return () => {
        for (const [id, sign] of [['a', -1], ['b', 1]]) {
          this.child(Knob3D, id, {
            value: this.state[id],
            onChange: value => this.setState({ [id]: value })
          }).group.position.x = sign * 2.4;
          const Button = id === 'a' && this.state.replace ? Replacement : Button3D;
          this.child(Button, 'key-' + id, { onPress: () => presses.push(id) }).group.position.x = sign * 1.2;
        }
        this.child(Switch3D, 'power', {
          checked: this.state.checked,
          onChange: checked => {
            toggles.push(checked);
            this.setState({ checked });
          }
        });
      };
    }
  }
  const stage = new Panel({ canvas, width: 300, height: 100, pixelRatio: 2 });
  const app = new Mot([stage]);
  app.render();
  canvas.style.cssText = 'position:absolute;left:80px;top:80px;width:480px;height:160px;touch-action:none';
  const handle = stage.pickObject(137, 50).mesh;
  window.panel = {
    app, stage, presses, toggles, handle,
    captured: () => canvas.hasPointerCapture(pointer),
    cancel: () => canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: pointer })),
    depth: () => stage.pickObject(90, 50).hit.point.z,
    values: () => [stage.childMap.a.props.value, stage.childMap.b.props.value],
  };
`;

let browser;
let bundle;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function mount(t, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 2, reducedMotion });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.evaluate(() => window.panel?.app.destroy());
    await page.close();
    assert.deepEqual(errors, []);
  });
  const time = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 60_000));
  await page.addScriptTag({ content: bundle });
  return page;
}

test('a knob captures drags outside the canvas, clamps at both ends and leaves its sibling alone', async (t) => {
  const page = await mount(t);
  const drag = async (x, y) => {
    await page.mouse.move(x, y);
    await page.clock.runFor(32);
    return page.evaluate(() => panel.values());
  };
  await page.mouse.move(128, 160);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => panel.captured()), true);
  assert.deepEqual(await drag(128, 120), [0.5, 0.75]);
  assert.ok(await page.evaluate(() => panel.stage.stats.updatedInstances > 0));
  assert.deepEqual(await drag(128, 4), [1, 0.75]);
  assert.deepEqual(await drag(128, 350), [0, 0.75]);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => panel.captured()), false);
  assert.deepEqual(await drag(200, 160), [0, 0.75]);
});

test('buttons depress, activate only on matching release and animate back after cancel', async (t) => {
  const page = await mount(t);
  const depth = () => page.evaluate(() => panel.depth());
  const idle = await depth();
  await page.mouse.move(224, 160);
  await page.mouse.down();
  await page.clock.runFor(32);
  const down = await depth();
  assert.ok(down < idle);
  assert.deepEqual(await page.evaluate(() => panel.presses), []);
  await page.evaluate(() => panel.cancel());
  await page.mouse.up();
  await page.clock.runFor(64);
  const returning = await depth();
  assert.ok(down < returning && returning < idle);
  await page.clock.runFor(128);
  assert.equal(await depth(), idle);

  await page.mouse.down();
  await page.mouse.move(416, 160);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => panel.presses), []);
  await page.mouse.click(224, 160);
  await page.touchscreen.tap(416, 160);
  assert.deepEqual(await page.evaluate(() => panel.presses), ['a', 'b']);
});

test('switch travel reverses in flight, settles at each end and stops requesting frames', async (t) => {
  const page = await mount(t);
  const x = () => page.evaluate(() => panel.handle.position.x);
  const start = await x();
  assert.ok(start < 0);
  await page.mouse.click(320, 160);
  await page.clock.runFor(96);
  const mid = await x();
  assert.ok(start < mid && mid < -start);
  await page.mouse.click(320, 160);
  await page.clock.runFor(112);
  const returning = await x();
  assert.ok(start < returning && returning < mid);
  await page.clock.runFor(160);
  assert.equal(await x(), start);
  await page.touchscreen.tap(320, 160);
  await page.clock.runFor(240);
  assert.equal(await x(), -start);
  assert.deepEqual(await page.evaluate(() => panel.toggles), [true, false, true]);
  const frames = await page.evaluate(() => panel.stage.framesRendered);
  await page.clock.runFor(160);
  assert.equal(await page.evaluate(() => panel.stage.framesRendered), frames);
});

test('reduced motion snaps the switch and button to their controlled endpoints', async (t) => {
  const page = await mount(t, 'reduce');
  const start = await page.evaluate(() => [panel.handle.position.x, panel.depth()]);
  await page.mouse.click(320, 160);
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => panel.handle.position.x), -start[0]);
  await page.mouse.move(224, 160);
  await page.mouse.down();
  await page.clock.runFor(32);
  assert.ok((await page.evaluate(() => panel.depth())) < start[1]);
  await page.mouse.up();
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => panel.depth()), start[1]);
});

test('replacing a pressed key or tearing down the stage cannot deliver a stale activation', async (t) => {
  const page = await mount(t);
  await page.mouse.move(224, 160);
  await page.mouse.down();
  await page.evaluate(() => {
    panel.stage.setState({ replace: true });
  });
  await page.clock.runFor(32);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => panel.presses), []);
  await page.mouse.click(224, 160);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => panel.captured()), true);
  await page.evaluate(() => panel.app.destroy());
  assert.equal(await page.evaluate(() => panel.captured()), false);
  await page.mouse.up();
  await page.clock.runFor(240);
  assert.deepEqual(await page.evaluate(() => panel.presses), ['a']);
});

test('two taps before the next animation frame use the latest committed switch value', async (t) => {
  const page = await mount(t);
  await page.mouse.click(320, 160);
  await page.mouse.click(320, 160);
  await page.clock.runFor(320);
  assert.deepEqual(await page.evaluate(() => panel.toggles), [true, false]);
  assert.ok(await page.evaluate(() => panel.handle.position.x < 0));
});
