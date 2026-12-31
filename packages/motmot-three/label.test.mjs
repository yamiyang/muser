import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = `
  import { Mot } from 'motmot/core';
  import { Raycaster, Vector2 } from 'three';
  import { ThreeStage } from './src/index.ts';
  import { Label3D } from './src/label.ts';

  class Stage extends ThreeStage {
    render({ camera }) {
      camera.position.z = 2;
      return () => {
        if (this.props.primary) this.child(Label3D, 'label', this.props.primary);
        if (this.props.other) this.child(Label3D, 'other', this.props.other).group.position.y = -0.65;
      };
    }
    hits() {
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(), this.projection.camera);
      return ray.intersectObject(this.projection.scene).length;
    }
  }
  export function mount() {
    const canvas = document.createElement('canvas');
    const stage = new Stage({ canvas, width: 256, height: 128, pixelRatio: 1 });
    const app = new Mot([stage]);
    return { canvas, stage, app };
  }
`;

async function check(t, callback) {
  const { outputFiles } = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'labels',
  });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  return page.evaluate(callback);
}

test('Label3D paints readable coverage, does not intercept hits and reuses the mask for tint and size', async (t) => {
  const result = await check(t, () => {
    const { stage, app, canvas } = labels.mount();
    const proto = CanvasRenderingContext2D.prototype;
    const draw = proto.fillText;
    const calls = [];
    proto.fillText = function (text, ...args) {
      calls.push(text);
      return draw.call(this, text, ...args);
    };
    const primary = { text: '苏州 88', height: 0.35, color: '#ff0000' };
    app.render({ primary });
    const gl = canvas.getContext('webgl2');
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    function coverage(channel) {
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels.filter((value, i) => i % 4 === channel && value > 160).length;
    }
    const mesh = stage.childMap.label.group.children[0];
    const map = mesh.material.alphaMap;
    const initial = { width: mesh.scale.x, red: coverage(0), version: map.version };
    app.render({ primary: { ...primary, color: '#00ff00', height: 0.175 } });
    const green = coverage(1);
    const reused = map === mesh.material.alphaMap && map.version === initial.version;
    const half = mesh.scale.x === initial.width / 2;
    const hits = stage.hits();
    app.render({ primary: { text: '' } });
    const hidden = !mesh.visible && coverage(1) === 0;
    app.render({ primary });
    const restored = mesh.visible && coverage(0) === initial.red;
    app.render({ primary: { ...primary, resolution: 160 } });
    app.render({ primary: { ...primary, resolution: 160, weight: 400 } });
    app.destroy();
    return { red: initial.red, green, half, hits, reused, hidden, restored, calls, error: gl.getError() };
  });
  assert(result.red > 80 && result.green > 10 && result.green < result.red);
  assert.equal(result.hits, 0);
  assert(result.half && result.reused && result.hidden && result.restored);
  assert.deepEqual(result.calls, ['苏州 88', '苏州 88', '苏州 88']);
  assert.equal(result.error, 0);
});

test('Label3D releases resized textures and unmounted siblings independently, sharing only the plane', async (t) => {
  const result = await check(t, () => {
    const { app, stage } = labels.mount();
    const releases = [];
    function watch(resource, name) {
      resource.addEventListener('dispose', () => releases.push(name));
    }
    const other = { text: 'MHz' };
    app.render({ primary: { text: '1' }, other });
    const mesh = stage.childMap.label.group.children[0];
    const sibling = stage.childMap.other.group.children[0];
    const shared = mesh.geometry === sibling.geometry && mesh.material !== sibling.material;
    watch(mesh.geometry, 'plane');
    watch(mesh.material, 'primary');
    watch(mesh.material.alphaMap, 'small');
    watch(sibling.material, 'sibling');
    watch(sibling.material.alphaMap, 'unit');
    app.render({ primary: { text: '大'.repeat(80), resolution: 512 }, other });
    const large = mesh.material.alphaMap;
    watch(large, 'large');
    const width = large.image.width;
    app.render({ primary: null, other });
    const unmounted = [...releases].sort();
    app.destroy();
    app.destroy();
    return { shared, width, unmounted, releases: releases.sort() };
  });
  assert(result.shared);
  assert(result.width <= 2048);
  assert.deepEqual(result.unmounted, ['large', 'primary', 'small']);
  assert.deepEqual(result.releases, ['large', 'plane', 'primary', 'sibling', 'small', 'unit']);
});
