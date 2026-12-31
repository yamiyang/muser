import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Exercise world -> screen -> pointer -> local round trips through a tilted,
// scaled parent. The CSS size, backing resolution and stage size all differ.
const fixture = `
import { Mot } from 'motmot/core';
import { AmbientLight, DirectionalLight, Vector3, Color } from 'three';
import { ThreeStage, ThreeComponent, Slider3D, Segmented3D, Pad3D,
         Indicator3D, Progress3D, bindControls } from './src/index.ts';

const canvas = document.body.appendChild(document.createElement('canvas'));
const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
const log = [];
let camera, pointer;
canvas.addEventListener('pointerdown', e => {pointer = e.pointerId});

class Panel extends ThreeComponent {
  state = {
    level: .25, xy: {x:.5, y:.5}, selected: 0, options: ['A', 'B', 'C'],
    enabled: true, auxiliary: true, controlled: true, step: .25, theme: undefined,
  };
  render() {
    const update = key => value => {
      log.push([key, value]);
      if (this.state.controlled) this.setState({ [key]: value });
    };
    const level = update('level'), xy = update('xy'), selected = update('selected');
    return () => {
      const s = this.state;
      this.child(Slider3D, 'slide', { value: s.level, step: s.step, onChange: level, theme: s.theme })
        .group.position.set(-1.15,.82,0);
      this.child(Segmented3D, 'mode', { options: s.options, value: s.selected, onChange: selected, theme: s.theme })
        .group.position.set(-1.15,.12,0);
      if (s.enabled) this.child(Pad3D, 'xy', {value:s.xy, onChange: xy, theme: s.theme})
        .group.position.set(1.38,.18,0);
      this.child(Progress3D, 'meter', {value:s.level, theme:s.theme}).group.position.set(-1.15,-.45,0);
      this.child(Indicator3D, 'lamp', {active:s.enabled, theme:s.theme}).group.position.set(1.38,-1,0);
      if (s.auxiliary)
        this.child(Slider3D, 'aux', {value:.6}).group.position.set(-1.15,-.98,0);
    };
  }
}
class Stage extends ThreeStage {
  render(ctx) {
    camera = ctx.camera;
    camera.position.z = 6;
    camera.fov = 2 * Math.atan(1.6 / 6) * 180 / Math.PI;
    const sun = new DirectionalLight(0xffffff, 1.8);
    sun.position.set(-4,6,5);
    ctx.scene.background = new Color(0xc7cedd);
    ctx.scene.add(new AmbientLight(0xffffff, 1.9), sun);
    ctx.own(bindControls(this,canvas));
    return () => {
      const panel = this.child(Panel, 'panel', {});
      panel.group.rotation.set(-.11,.23,.06);
      panel.group.scale.set(.97,1.07,.9);
    };
  }
}
const stage = new Stage({ canvas, width:400, height:200, pixelRatio:2 });
const app = new Mot([stage]);
app.render();
canvas.style.cssText = 'position:absolute;left:34px;top:52px;width:720px;height:360px;touch-action:none';
const panel = stage.childMap.panel;
const get = key => panel.childMap[key];
window.demo = {
  canvas, app, stage, gl, panel, get, log,
  patch(values) { panel.setState(values); app.flush(); },
  point([id,x,y,z]) {
    const p = get(id).group.localToWorld(new Vector3(x,y,z)).project(camera);
    const r = canvas.getBoundingClientRect();
    return [r.left + (p.x + 1)*r.width/2, r.top + (1 - p.y)*r.height/2];
  },
  captured: () => canvas.hasPointerCapture(pointer),
  cancel: () => canvas.dispatchEvent(new PointerEvent('pointercancel', {pointerId:pointer})),
};
`;

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function mount(t, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 2, reducedMotion });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.evaluate(() => window.demo?.app.destroy());
    await page.close();
    assert.deepEqual(errors, []);
  });
  const time = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 60000));
  await page.addScriptTag({ content: bundle });
  const point = (...args) => page.evaluate((args) => demo.point(args), args);
  const move = async (...args) => page.mouse.move(...(await point(...args)));
  const click = async (...args) => page.mouse.click(...(await point(...args)));
  const flush = () => page.clock.runFor(32);
  const log = () => page.evaluate(() => demo.log);
  return { page, point, move, click, flush, log };
}

test('the illuminated lens projects onto its pick point even with a pre-bound WebGL context', async (t) => {
  const { page } = await mount(t);
  const { viewport, blue, red, picked } = await page.evaluate(() => {
    const { stage, get, point, gl, canvas, patch } = demo;
    const viewport = Array.from(gl.getParameter(gl.VIEWPORT));
    const [left, top] = point(['lamp', 0, 0, 0.1025]);
    const r = canvas.getBoundingClientRect();
    const x = (left - r.left) / r.width;
    const y = (top - r.top) / r.height;
    const picked =
      stage.pickObject(x * stage.config.width, y * stage.config.height)?.component === get('lamp');
    const read = () => {
      const pixel = new Uint8Array(4);
      gl.readPixels(
        Math.floor(x * canvas.width),
        Math.floor((1 - y) * canvas.height),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixel
      );
      return Array.from(pixel);
    };
    const blue = read();
    patch({ theme: { accent: 0xff1808 } });
    return { viewport, blue, red: read(), picked };
  });
  assert.deepEqual(viewport, [0, 0, 800, 400]);
  assert.equal(picked, true);
  assert.ok(blue[2] > blue[0] + 80 && red[0] > red[2] + 80, JSON.stringify({ blue, red }));
});

test('a tilted slider snaps track presses and drags without moving the other control', async (t) => {
  const { page, click, move, flush, log } = await mount(t);
  await click('slide', 0.56, 0, 0.119);
  await flush();
  assert.deepEqual(await log(), [['level', 0.75]]);
  await move('slide', 0.58, 0, 0.205);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => demo.captured()), true);
  await move('slide', 0.61, 0, 0.205);
  assert.equal((await log()).length, 1, 'grabbing off-center must not jump');
  await move('slide', 2, 0, 0.205);
  await move('slide', -4, 0, 0.205);
  await page.mouse.up();
  await flush();
  assert.deepEqual(await log(), [
    ['level', 0.75],
    ['level', 1],
    ['level', 0],
  ]);
  assert.deepEqual(
    await page.evaluate(() => [
      demo.get('slide').props.value,
      demo.get('aux').props.value,
      demo.get('meter').group.children[1].visible,
    ]),
    [0, 0.6, false]
  );
  await page.evaluate(() => demo.patch({ controlled: false, step: 0.1 }));
  await click('slide', -0.39, 0, 0.119);
  await flush();
  assert.deepEqual((await log()).at(-1), ['level', 0.3]);
  assert.equal(await page.evaluate(() => demo.get('slide').props.value), 0);
});

test('the pad tracks two axes through perspective, captures offscreen drags and cancels cleanly', async (t) => {
  const { page, point, move, flush, log } = await mount(t);
  await page.touchscreen.tap(...(await point('xy', -0.49, 0.35, 0.104)));
  await flush();
  const [key, p] = (await log())[0];
  assert.equal(key, 'xy');
  assert.ok(Math.abs(p.x - 0.15) < 0.012 && Math.abs(p.y - 0.75) < 0.012, JSON.stringify(p));
  await move('xy', -0.49, 0.35, 0.205);
  await page.mouse.down();
  await move('xy', 2, -1.8, 0.205);
  await flush();
  assert.deepEqual((await log()).at(-1), ['xy', { x: 1, y: 0 }]);
  await page.evaluate(() => demo.cancel());
  const count = (await log()).length;
  await page.mouse.move(44, 65);
  await page.mouse.up();
  assert.equal((await log()).length, count);
  assert.equal(await page.evaluate(() => demo.captured()), false);
});

test('segments select on matching release, reverse in flight, and settle without extra frames', async (t) => {
  const { page, move, click, log } = await mount(t);
  const x = () => page.evaluate(() => demo.get('mode').state.travel);
  const first = await x();
  assert.ok(first < 0);
  await move('mode', 0, 0, 0.1);
  await page.mouse.down();
  await move('mode', 0.76, 0, 0.1);
  await page.mouse.up();
  assert.deepEqual(await log(), []);
  await click('mode', 0.76, 0, 0.1);
  await page.clock.runFor(96);
  const middle = await x();
  assert.ok(first < middle && middle < -first);
  await click('mode', -0.76, 0, 0.1);
  await page.clock.runFor(96);
  const returning = await x();
  assert.ok(first < returning && returning < middle);
  await page.clock.runFor(200);
  assert.equal(await x(), first);
  assert.deepEqual(await log(), [
    ['selected', 2],
    ['selected', 0],
  ]);
  const frames = await page.evaluate(() => demo.stage.framesRendered);
  await page.clock.runFor(160);
  assert.equal(await page.evaluate(() => demo.stage.framesRendered), frames);
});

test('option replacement cancels stale activation, disposes labels and respects reduced motion', async (t) => {
  const { page, click, move, flush, log } = await mount(t, 'reduce');
  await click('mode', 0, 0, 0.1);
  await flush();
  assert.equal(await page.evaluate(() => demo.get('mode').state.travel), 0);
  await move('mode', 0.76, 0, 0.1);
  await page.mouse.down();
  await page.evaluate(() => {
    const label = demo.get('mode').childMap['2'];
    window.removed = label;
    window.released = 0;
    label.group.children[0].material.alphaMap.addEventListener('dispose', () => released++);
    demo.patch({ options: ['A', 'B'] });
  });
  await page.mouse.up();
  assert.deepEqual(await log(), [['selected', 1]]);
  assert.deepEqual(await page.evaluate(() => [removed.disposed, released]), [true, 1]);
  await page.evaluate(() => demo.patch({ options: [] }));
  await click('mode', 0, 0, 0.1);
  assert.equal((await log()).length, 1);
  assert.deepEqual(await page.evaluate(() => Object.keys(demo.get('mode').childMap)), []);
  await page.evaluate(() => demo.patch({ options: ['Day', 'Night'], selected: 0 }));
  await click('mode', 0.56, 0, 0.1);
  await flush();
  assert.equal(await page.evaluate(() => demo.get('mode').props.value), 1);
});

test('a removed pad cannot receive stale moves, and destruction releases pointer capture', async (t) => {
  const { page, move, log } = await mount(t);
  await move('xy', 0, 0, 0.206);
  await page.mouse.down();
  await page.evaluate(() => demo.patch({ enabled: false }));
  await page.mouse.move(100, 70);
  await page.mouse.up();
  assert.deepEqual(await log(), []);
  await page.evaluate(() => demo.patch({ enabled: true }));
  await move('xy', 0, 0, 0.206);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => demo.captured()), true);
  await page.evaluate(() => demo.app.destroy());
  assert.equal(await page.evaluate(() => demo.captured()), false);
  await page.mouse.up();
});

test('themes isolate custom materials, share default geometry and release resources once', async (t) => {
  const { page } = await mount(t);
  const result = await page.evaluate(() => {
    const { get, patch, app, gl, stage } = demo;
    const batches = stage.stats.batches;
    const shared = get('slide').group.children[0];
    const other = get('aux').group.children[0];
    const same = shared.material === other.material && shared.geometry === other.geometry;
    const baseColor = other.material.color.getHex();
    const releases = [0, 0, 0];
    shared.geometry.addEventListener('dispose', () => releases[0]++);
    shared.material.addEventListener('dispose', () => releases[1]++);
    patch({ theme: { surface: 0x251427, accent: '#e63411', track: 0x424243, ink: 0xffffff } });
    const custom = shared.material;
    custom.addEventListener('dispose', () => releases[2]++);
    const own = custom !== other.material && other.material.color.getHex() === baseColor;
    const lamp = get('lamp').group.children[1];
    const glow = lamp.material.emissive.getHex();
    patch({ theme: { surface: 0x442345, accent: 0x948325 }, level: 2 });
    const reused = custom === shared.material && custom.color.getHex() === 0x442345;
    const bar = get('meter').group.children[1];
    const full = [bar.visible, bar.position.x, bar.scale.x];
    patch({ enabled: false, level: NaN, theme: undefined, auxiliary: false });
    const off = lamp.material.emissive.getHex();
    const reset = shared.material.color.getHex() === baseColor && !bar.visible;
    const before = [...releases];
    const error = gl.getError();
    app.destroy();
    app.destroy();
    return { same, own, glow, off, reused, full, reset, before, releases, error, batches };
  });
  assert.ok(result.same && result.own && result.reused && result.reset, JSON.stringify(result));
  assert.equal(result.glow, 0xe63411);
  assert.equal(result.off, 0);
  assert.deepEqual(result.full, [true, 0, 1]);
  assert.deepEqual(result.before, [0, 0, 0]);
  assert.deepEqual(result.releases, [1, 1, 1]);
  assert.equal(result.error, 0);
  assert.ok(result.batches > 0);
});
