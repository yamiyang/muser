import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = `
  import { ThreeElement, ThreeStage } from './src/index.ts';
  import { Element, Muser, useElement } from 'muser';
  import * as THREE from 'three';

  const plane = (Base) => class extends Base {
    state = { color: 0xff0000, ignored: 0 };
    synced = [];
    draws = 0;
    disposedResources = [];

    createScene({ scene, camera, own }) {
      const geometry = own(new THREE.PlaneGeometry(2, 2));
      const material = own(new THREE.MeshBasicMaterial({ toneMapped: false }));
      geometry.addEventListener('dispose', () => this.disposedResources.push('geometry'));
      material.addEventListener('dispose', () => this.disposedResources.push('material'));
      const mesh = new THREE.Mesh(geometry, material);
      // Count actual Three.js draws independently of the component's frame counter.
      mesh.onBeforeRender = (renderer) => {
        this.draws++;
        this.lastRenderer = renderer;
        const gl = renderer.getContext();
        this.target = {
          webgl2: gl instanceof WebGL2RenderingContext && !gl.isContextLost(),
          size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          aspect: camera.aspect,
        };
      };
      scene.add(mesh);
      return () => {
        const color = this.props.tint ?? this.state.color;
        this.synced.push(color);
        material.color.setHex(color);
      };
    }
  };
  const Model = plane(ThreeElement);
  const Stage = plane(ThreeStage);

  export function direct(canvas) {
    const stage = new Stage({ canvas, width: 48, height: 40, pixelRatio: 1 });
    return { stage, app: new Muser([stage]) };
  }

  class Swatch extends Element {
    state = { override: null };
    render() {
      return (brush) => brush.rect([0, 0, 64, 64], { fillStyle: this.state.override ?? this.props.color });
    }
  }

  class Panel extends Element {
    state = { color: '#ff0000' };
    paints = 0;
    render() {
      const swatch = useElement(Swatch, { key: 'swatch', width: 64, height: 64 });
      return () => {
        this.paints++;
        swatch({ color: this.state.color }).paste();
      };
    }
  }

  class Screen extends ThreeStage {
    state = { z: 5 };
    createScene({ scene, camera, own }) {
      const config = { key: 'panel', width: 64, height: 64, alpha: false, pixelRatio: 1 };
      this.map = this.panel(Panel, config, () => ({}));
      const material = own(new THREE.MeshBasicMaterial({ map: this.map, toneMapped: false }));
      this.display = new THREE.Mesh(own(new THREE.PlaneGeometry(2, 2)), material);
      scene.add(this.display);
      this.cover = new THREE.Mesh(this.display.geometry, own(new THREE.MeshBasicMaterial()));
      this.cover.position.z = 1;
      this.cover.visible = false;
      scene.add(this.cover);
      return () => { camera.position.z = this.state.z; };
    }
  }

  export function screen(canvas) {
    const stage = new Screen({ canvas, width: 64, height: 64, pixelRatio: 1 });
    return { stage, app: new Muser([stage]) };
  }

  export function observeDisposal(model) {
    const renderer = model.lastRenderer;
    const dispose = renderer.dispose.bind(renderer);
    let calls = 0;
    renderer.dispose = () => {
      calls++;
      dispose();
    };
    return () => calls;
  }

  class Board extends Element {
    render() {
      return () => {
        const { x = 8, width = 48, tint, pair, stage } = this.props;
        const first = useElement(stage ? Stage : Model, { key: 'first', width, height: 40, alpha: true });
        first({ tint }).paste({ x, y: 8 });
        if (pair) {
          const second = useElement(Model, { key: 'second', width: 48, height: 40, alpha: true });
          second({ tint: 0x00ff00 }).paste({ x: 96, y: 8 });
        }
      };
    }
  }

  export function mount(props = {}) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const root = new Board({ canvas, width: 160, height: 80, pixelRatio: 1, alpha: true });
    const app = new Muser([root]);
    try {
      app.render(props);
    } catch (error) {
      app.destroy();
      throw error;
    }
    const { first, second } = root.childMap;
    const ctx = canvas.getContext('2d');
    const pixel = (x = 32, y = 28) => Array.from(ctx.getImageData(x * root.PR, y * root.PR, 1, 1).data);
    const snapshot = () => [first.framesRendered, first.draws, pixel()];
    async function update(...patches) {
      const pending = patches.map((patch) => first.setState(patch));
      app.flush();
      await Promise.all(pending);
    }
    return { app, root, first, second, canvas, pixel, snapshot, update };
  }
`;

let browser;
let bundle;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'threeTest',
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, check) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: bundle });
  return page.evaluate(check);
}

const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];
const blue = [0, 0, 255, 255];
const blank = [0, 0, 0, 0];

test('WebGL2 paints into a 2D root and only changed, observed inputs schedule draws', async (t) => {
  const result = await run(t, async () => {
    const { app, first, snapshot, update } = threeTest.mount();
    const samples = [snapshot()];
    await update({ ignored: 1 });
    await update({ color: 0xff0000 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    samples.push(snapshot());
    await update({ color: 0x00ff00 }, { color: 0x0000ff });
    samples.push(snapshot());
    app.render({ tint: 0x00ff00 });
    samples.push(snapshot());
    app.destroy();
    return { samples, webgl2: first.target.webgl2, synced: first.synced };
  });
  assert.equal(result.webgl2, true);
  assert.deepEqual(result.samples, [
    [1, 1, red],
    [1, 1, red],
    [2, 2, blue],
    [3, 3, green],
  ]);
  assert.deepEqual(result.synced, [0xff0000, 0x0000ff, 0x00ff00]);
});

test('two models share a renderer, retain separate pixels and dispose their own resources once', async (t) => {
  const result = await run(t, () => {
    const { app, first, second, pixel } = threeTest.mount({ pair: true });
    const shared = first.lastRenderer === second.lastRenderer;
    const colors = [pixel(), pixel(120)];
    const released = threeTest.observeDisposal(first);
    first.destroy();
    const whileShared = released();
    app.destroy();
    app.destroy();
    return {
      shared,
      colors,
      releases: [whileShared, released()],
      draws: [first.draws, second.draws],
      disposed: [first.disposedResources.sort(), second.disposedResources.sort()],
    };
  });
  assert.deepEqual(result.draws, [1, 1]);
  assert.equal(result.shared, true);
  assert.deepEqual(result.releases, [0, 1]);
  assert.deepEqual(result.colors, [red, green]);
  assert.deepEqual(result.disposed, [
    ['geometry', 'material'],
    ['geometry', 'material'],
  ]);
});

test('DPR and layout changes resize the WebGL target and update the projection', async (t) => {
  const result = await run(t, () => {
    const { app, root, first, canvas, pixel } = threeTest.mount();
    const samples = [first.target];
    root.resize(160, 80, 2);
    samples.push(first.target);
    app.render({ width: 80 });
    samples.push(first.target);
    const center = pixel(48);
    app.destroy();
    return { samples, center, size: [canvas.width, canvas.height] };
  });
  assert.deepEqual(result.size, [320, 160]);
  assert.deepEqual(result.center, red);
  assert.deepEqual(
    result.samples.map((s) => s.size),
    [
      [48, 40],
      [96, 80],
      [160, 80],
    ]
  );
  assert.deepEqual(
    result.samples.map((s) => s.aspect),
    [1.2, 1.2, 2]
  );
});

test('a clipped model synchronizes state but waits to draw until it enters the parent', async (t) => {
  const result = await run(t, async () => {
    const { app, first, snapshot, update } = threeTest.mount({ x: 160 });
    const samples = [snapshot()];
    await update({ color: 0x00ff00 });
    samples.push(snapshot());
    const hiddenSync = first.synced.slice();
    app.render({ x: 8 });
    samples.push(snapshot());
    app.render({ x: -48 });
    await update({ color: 0x0000ff });
    samples.push(snapshot());
    app.render({ x: 8 });
    samples.push(snapshot());
    app.destroy();
    return { samples, hiddenSync };
  });
  assert.deepEqual(result.hiddenSync, [0xff0000, 0x00ff00]);
  assert.deepEqual(result.samples, [
    [0, 0, blank],
    [0, 0, blank],
    [1, 1, green],
    [1, 1, blank],
    [2, 2, blue],
  ]);
});

test('ThreeStage renders directly into WebGL2, batches via RAF and cancels on destroy', async (t) => {
  const result = await run(t, async () => {
    let copies = 0;
    for (const Context of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const drawImage = Context.prototype.drawImage;
      Context.prototype.drawImage = function (...args) {
        copies++;
        return drawImage.apply(this, args);
      };
    }
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const { stage, app } = threeTest.direct(canvas);
    const samples = [];
    // Read during the commit, before the browser may discard the WebGL back buffer.
    stage.rendered = stage.updated = () => {
      const gl = canvas.getContext('webgl2');
      if (!gl || gl !== stage.lastRenderer.getContext()) throw Error('Expected the root WebGL2 context');
      const pixel = new Uint8Array(4);
      gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      samples.push([
        stage.framesRendered,
        stage.draws,
        gl.drawingBufferWidth,
        gl.drawingBufferHeight,
        [...pixel],
      ]);
    };
    app.render();
    const released = threeTest.observeDisposal(stage);
    const first = stage.setState({ color: 0x00ff00 });
    const last = stage.setState({ color: 0x0000ff });
    const beforeFrame = stage.framesRendered;
    // No app.flush() here. Both promises must settle from the scheduled frame.
    await Promise.all([first, last]);
    stage.resize(70, 50, 1.5);
    const pending = stage.setState({ color: 0xff0000 });
    app.destroy();
    app.destroy();
    await pending;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { copies, beforeFrame, samples, disposed: stage.disposedResources.sort(), released: released() };
  });
  assert.equal(result.copies, 0);
  assert.equal(result.released, 1);
  assert.equal(result.beforeFrame, 1);
  assert.deepEqual(result.samples, [
    [1, 1, 48, 40, red],
    [2, 2, 48, 40, blue],
    [3, 3, 105, 75, blue],
  ]);
  assert.deepEqual(result.disposed, ['geometry', 'material']);
});

test('ThreeStage cannot claim the surface of a nested child', async (t) => {
  await assert.rejects(
    run(t, () => threeTest.mount({ stage: true })),
    /exclusive root canvas/
  );
});

test('destroying a never-visible layer releases scene resources without a late GPU draw', async (t) => {
  const result = await run(t, () => {
    const { app, first } = threeTest.mount({ x: 160 });
    app.destroy();
    return [first.framesRendered, first.draws, first.disposedResources.sort()];
  });
  assert.deepEqual(result, [0, 0, ['geometry', 'material']]);
});

test('panel and descendant state reach WebGL automatically while camera-only frames reuse the texture', async (t) => {
  const { samples, stableVersion } = await run(t, async () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const { stage, app } = threeTest.screen(canvas);
    // Count native uploads of this panel only, ignoring the renderer's internal textures.
    let uploads = 0;
    for (const name of ['texImage2D', 'texSubImage2D']) {
      const proto = WebGL2RenderingContext.prototype;
      const upload = proto[name];
      proto[name] = function (...args) {
        if (stage.map && args.at(-1) === stage.map.image) uploads++;
        return upload.apply(this, args);
      };
    }
    const frames = [];
    stage.rendered = stage.updated = () => {
      const gl = canvas.getContext('webgl2');
      const pixel = new Uint8Array(4);
      gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      frames.push([stage.framesRendered, stage.childMap.panel.paints, uploads, [...pixel]]);
    };
    app.render();
    const panel = stage.childMap.panel;
    // No parent write, explicit invalidation or flush between these updates.
    await panel.setState({ color: '#00ff00' });
    await panel.childMap.swatch.setState({ override: '#0000ff' });
    const version = stage.map.version;
    await stage.setState({ z: 4.5 });
    await stage.setState({ z: 4 });
    await stage.setState({ z: 3.5 });
    const stableVersion = version === stage.map.version;
    app.destroy();
    return { samples: frames, stableVersion };
  });
  assert.equal(stableVersion, true);
  assert.deepEqual(samples, [
    [1, 1, 1, red],
    [2, 2, 2, green],
    [3, 3, 3, blue],
    [4, 3, 3, blue],
    [5, 3, 3, blue],
    [6, 3, 3, blue],
  ]);
});

test('picking maps the displayed texture to the Muser subtree and respects a solid cover', async (t) => {
  const result = await run(t, async () => {
    const { stage, app } = threeTest.screen(document.createElement('canvas'));
    app.render();
    stage.resize(64, 64, 2);
    stage.map.offset.set(0.125, 0.25);
    await stage.invalidate();
    const panel = stage.childMap.panel;
    const swatch = panel.childMap.swatch;
    const received = [];
    swatch.addEventListener('click', ({ x, y, type }) => received.push([type, Math.round(x), Math.round(y)]));
    panel.addEventListener('click', ({ type }) => received.push(type));
    const hit = stage.pickPanel(32, 32);
    hit.dispatch(new Event('click'));
    const outside = stage.pickPanel(1, 1) === undefined;
    stage.cover.visible = true;
    await stage.invalidate();
    const blocked = stage.pickPanel(32, 32) === undefined;
    const scoped = stage.pickPanel(32, 32, stage.display)?.target === swatch;
    app.destroy();
    hit.dispatch(new Event('click'));
    return [
      hit.target === swatch,
      hit.panel === panel,
      received,
      outside,
      blocked,
      scoped,
      stage.pickPanel(32, 32) === undefined,
    ];
  });
  assert.deepEqual(result, [true, true, [['trigger', 40, 16], 'bubble'], true, true, true, true]);
});
