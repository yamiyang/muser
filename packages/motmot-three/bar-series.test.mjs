import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = `
  import { Mot } from 'motmot/core';
  import { AmbientLight, Color } from 'three';
  import { ThreeStage } from './src/index.ts';
  import { BarSeries3D } from './src/bar-series.ts';

  class World extends ThreeStage {
    state = {
      bars: { values: [.5, .5, .5, .5], color: 0xff0000, highlight: 1, highlightColor: 0x00ff00 },
      x: 0, peer: false
    };
    render({ scene, camera }) {
      scene.add(new AmbientLight(0xffffff, Math.PI));
      camera.position.set(0, .5, 1 / Math.tan(camera.fov * Math.PI / 360));
      return () => {
        if (this.state.bars) this.child(BarSeries3D, 'main', this.state.bars).group.position.x = this.state.x;
        if (this.state.peer) this.child(BarSeries3D, 'peer', {values:[.1], color: 0x0000ff});
      };
    }
  }

  export function mount() {
    const canvas = document.createElement('canvas');
    const stage = new World({ canvas, width:320, height:160, pixelRatio:1 });
    const app = new Mot([stage]);
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
    const upload = gl.bufferSubData;
    let bytes = 0;
    gl.bufferSubData = function(target, offset, source, start, length) {
      if (target === gl.ARRAY_BUFFER) bytes += (length ?? source.length) * source.BYTES_PER_ELEMENT;
      return upload.apply(this, arguments);
    };
    const frames = [];
    stage.rendered = stage.updated = () => {
      const rgba = new Uint8Array(320 * 160 * 4);
      gl.readPixels(0, 0, 320, 160, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error');
      const sample = y => [40,120,200,280].map(x => {
        const i = (y*320+x)*4;
        return rgba[i] > 100 ? 'R' : rgba[i+1] > 100 ? 'G' : '.';
      }).join('');
      frames.push([stage.stats.calls, bytes, sample(60), sample(100)]);
      bytes = 0;
    };
    app.render();
    return {
      stage, app, frames, Color,
      main: () => stage.childMap.main.group.children[0],
      edit: patch => stage.setState({bars: {...stage.state.bars, ...patch}}),
      pick: (x, y) => {
        const result = stage.pickObject(x, y);
        if (result && result.component !== stage.childMap.main) throw Error('lost series ownership');
        return result?.hit.instanceId ?? null;
      }
    };
  }
`;

let browser, script;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'series',
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function run(t, fn) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: script });
  return page.evaluate(fn);
}

test('one WebGL draw, four bytes for a height edit and only two RGB records for selection', async (t) => {
  const frames = await run(t, async () => {
    const { app, frames, edit } = series.mount();
    await edit({ values: [0.5, 0.5, 1, 0.5] });
    await edit({ highlight: 3 });
    await edit({ values: [0.5, 0.5, 1, 0.5] });
    app.destroy();
    return frames;
  });
  assert.deepEqual(frames, [
    [1, 0, 'RGRR', '....'],
    [1, 4, 'RGRR', '..R.'],
    [1, 24, 'RRRG', '..R.'],
    [1, 0, 'RRRG', '..R.'],
  ]);
});

test('the upload for an isolated height change stays constant at 4,096 samples', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, frames, edit } = series.mount();
    const values = Array(4096).fill(0.25);
    await edit({ values });
    const changed = values.slice();
    changed[3265] = 0.9;
    await edit({ values: changed });
    const [calls, bytes] = frames.at(-1);
    const { triangles } = stage.stats;
    app.destroy();
    return { calls, bytes, triangles };
  });
  assert.deepEqual(result, { calls: 1, bytes: 4, triangles: 4096 * 12 });
});

test('hidden edits survive culling and the next visible frame consumes all dirty ranges', async (t) => {
  const frames = await run(t, async () => {
    const { stage, app, frames, edit } = series.mount();
    await stage.setState({ x: 20 });
    await edit({ values: [1, 0.5, 0.5, 0.5] });
    await edit({ values: [1, 0.5, 0.5, 1], highlight: 0 });
    await stage.setState({ x: 0 });
    await edit({ values: [1, 1, 0.5, 1] });
    app.destroy();
    return frames.slice(1);
  });
  assert.deepEqual(frames, [
    [0, 0, '....', '....'],
    [0, 0, '....', '....'],
    [0, 0, '....', '....'],
    [1, 32, 'GRRR', 'G..R'],
    [1, 4, 'GRRR', 'GR.R'],
  ]);
});

test('picking preserves data indices through gaps, invalid values and a resized chart', async (t) => {
  const result = await run(t, async () => {
    const { app, main, pick, edit } = series.mount();
    await edit({ values: [NaN, -4, Infinity, 7] });
    const samples = [40, 120, 200, 280].map((x) => pick(x, 100));
    const high = main().boundingBox.max.y;
    await edit({ values: [] });
    const empty = main().boundingBox.isEmpty() && main().count === 0;
    await edit({ values: [1, 0.5], width: 2, gap: 0.5, height: 1.25, depth: 0.5 });
    const box = main().boundingBox;
    const resized = [pick(120, 30), pick(160, 100), pick(200, 100), pick(200, 30)];
    app.destroy();
    return { samples, high, empty, resized, min: box.min.toArray(), max: box.max.toArray() };
  });
  assert.deepEqual(result, {
    samples: [null, null, null, 3],
    high: 1,
    empty: true,
    resized: [0, null, 1, null],
    min: [-0.75, 0, -0.25],
    max: [0.75, 1.25, 0.25],
  });
});

test('capacity growth releases the old buffers while siblings retain shared assets and their own data', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, main, edit, Color } = series.mount();
    await stage.setState({ peer: true });
    const old = main();
    const peer = stage.childMap.peer.group.children[0];
    const releases = [];
    const watch = (name, object) => object.addEventListener('dispose', () => releases.push(name));
    watch('old', old);
    watch('geometry', old.geometry);
    watch('material', old.material);
    watch('peer', peer);
    const shared = peer.geometry === old.geometry && peer.material === old.material;
    await edit({ values: [1, 1, 1, 1, 1] });
    const next = main();
    watch('new', next);
    await edit({ values: [0.4] });
    const retained = main() === next && old !== next && old.parent === null;
    await stage.setState({ bars: null });
    const before = releases.slice();
    const color = peer.getColorAt(0, new Color()).getHex();
    app.destroy();
    return { shared, retained, before, color, releases: releases.sort() };
  });
  assert.deepEqual(result, {
    shared: true,
    retained: true,
    before: ['old', 'new'],
    color: 0x0000ff,
    releases: ['geometry', 'material', 'new', 'old', 'peer'],
  });
});
