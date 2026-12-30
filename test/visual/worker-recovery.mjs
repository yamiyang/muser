import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

async function pack(contents) {
  const resolveDir = fileURLToPath(new URL('../../src/', import.meta.url));
  const result = await build({ stdin: { contents, resolveDir }, bundle: true, write: false });
  return result.outputFiles[0].text;
}

async function open(t) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({
    content: await pack("import { WorkerBridge } from './index'; window.Bridge = WorkerBridge;"),
  });
  return page;
}

test(
  'a failed worker paint publishes no frame and the same worker can retry',
  { timeout: 15000 },
  async (t) => {
    const page = await open(t);
    const source = await pack(`
    import { Element, Muser } from './index';
    let fail = true;
    class Tile extends Element {
      render() {
        return (b) => {
          b.rect([0, 0, 8, 8], { fillStyle: this.props.ink });
          if (this.props.step === 2 && fail) {
            fail = false;
            b.rect([0, 0, 4, 4], { fillStyle: '#ff0000' });
            throw Error('interrupted paint');
          }
        };
      }
    }
    const tile = new Tile({ canvas: 'tile', width: 8, height: 8 });
    new Muser([tile]);
    // The website also exports its bitmap from a listener registered after Muser.
    self.addEventListener('message', ({ data }) => {
      if (data.event === 'render') {
        const pixel = Array.from(tile.context.getImageData(1, 1, 1, 1).data);
        self.postMessage({ event: 'frame', data: [data.data.step, ...pixel] });
      } else if (data.event === 'finish') self.postMessage('finished');
    });
  `);
    const result = await page.evaluate(async (script) => {
      const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
      const bridge = new window.Bridge(url, { tile: document.createElement('canvas') });
      try {
        const frames = [],
          errors = [],
          native = [];
        bridge.on.frame = (frame) => frames.push(frame);
        bridge.onerror = (event) => errors.push(event.message);
        const failed = new Promise((resolve) => {
          bridge.worker.onerror = (event) => {
            event.preventDefault();
            native.push(event.message);
            resolve();
          };
        });
        const finished = new Promise((resolve) => (bridge.on.finished = resolve));
        bridge.render({ step: 1, ink: '#207060' });
        bridge.render({ step: 2, ink: '#135789' });
        await failed;
        bridge.render({ step: 2, ink: '#135789' });
        bridge.render({ step: 3, ink: '#987654' });
        bridge.emit('finish');
        await finished;
        return { frames, errors, native };
      } finally {
        bridge.destroy();
        URL.revokeObjectURL(url);
      }
    }, source);
    assert.deepEqual(result.frames, [
      [1, 32, 112, 96, 255],
      [2, 19, 87, 137, 255],
      [3, 152, 118, 84, 255],
    ]);
    assert.equal(result.native.length, 1);
    assert.match(result.native[0], /interrupted paint/);
    assert.deepEqual(result.errors, result.native);
  }
);

test(
  'a missing surface rejects early work without partially binding the roots',
  { timeout: 15000 },
  async (t) => {
    const page = await open(t);
    const source = await pack(`
    import { Element, Muser } from './index';
    class Tile extends Element {
      attach(canvas) {
        super.attach(canvas);
        self.postMessage({ event: 'attached', data: this.config.canvas });
      }
      render() {
        return b => b.rect([0, 0, 8, 8], { fillStyle: this.props.ink ?? '#207060' });
      }
    }
    const roots = ['left', 'right'].map(canvas => new Tile({ canvas, width: 8, height: 8 }));
    new Muser(roots);
    self.addEventListener('message', ({ data }) => {
      if (data.event === 'render')
        self.postMessage({ event: 'frame', data: roots.map(t => Array.from(t.context.getImageData(1,1,1,1).data)) });
    });
  `);
    const result = await page.evaluate(async (script) => {
      const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
      const bridge = new window.Bridge(url, { left: document.createElement('canvas') });
      try {
        const attached = [];
        bridge.on.attached = (name) => attached.push(name);
        const failure = () =>
          new Promise((resolve) => {
            bridge.onerror = (event) => {
              event.preventDefault();
              resolve(event.message);
            };
          });
        const missing = await failure();
        const early = failure();
        bridge.render({ ink: '#ff0000' });
        const blocked = await early;
        const surfaces = { left: new OffscreenCanvas(8, 8), right: new OffscreenCanvas(8, 8) };
        bridge.emit('init', surfaces, Object.values(surfaces));
        const frame = new Promise((resolve) => (bridge.on.frame = resolve));
        bridge.render({});
        return { missing, blocked, pixels: await frame, attached };
      } finally {
        bridge.destroy();
        URL.revokeObjectURL(url);
      }
    }, source);
    assert.match(result.missing, /Missing worker canvas: right/);
    assert.match(result.blocked, /Initialize worker canvases/);
    assert.deepEqual(result.attached, ['left', 'right']);
    assert.deepEqual(result.pixels, [
      [32, 112, 96, 255],
      [32, 112, 96, 255],
    ]);
  }
);
