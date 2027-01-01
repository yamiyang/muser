// One root with several independent painters. A child atlas or a final
// whole-canvas upload cannot satisfy the per-layer assertions below.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, source;
before(async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../../src/index.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'motmot',
  });
  source = bundle.outputFiles[0].text;
  browser = await chromium.launch({
    args: process.env.MOTMOT_ANGLE
      ? ['--enable-gpu', '--use-angle=' + process.env.MOTMOT_ANGLE]
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'],
  });
});
after(async () => browser?.close());

async function exercise({ scenario, mode }) {
  const { Element, Mot, configure2DBatching, get2DBatchStats, useElement, pickAt } = window.motmot;
  const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const direct = mode === 'direct' && scenario !== 'bound';
  const big = scenario === 'budget';
  const count = big ? 16 : 8;
  const width = big ? 768 : 160,
    height = big ? 768 : 96;
  const canvas = scenario === 'offscreen' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
  const bound = scenario === 'bound' ? canvas.getContext('2d', { alpha: true }) : null;
  const reference = [],
    log = [];
  const rectangles = ['rectangles', 'auto-boxes', 'rasterize', 'solid-idle'].includes(scenario);
  const contexts = new Set();
  const getContext = OffscreenCanvas.prototype.getContext;
  OffscreenCanvas.prototype.getContext = function (type, options) {
    if (active && type === '2d' && !options?.willReadFrequently) contexts.add(this);
    return getContext.call(this, type, options);
  };
  let active,
    draws = 0,
    blits = 0,
    writes = 0,
    fail = false;
  let allocationFailures = 0,
    snapshot;
  const glApi = WebGL2RenderingContext.prototype;
  for (const key of [
    'drawArraysInstanced',
    'drawArrays',
    'blitFramebuffer',
    'texStorage2D',
    'texSubImage2D',
  ]) {
    const original = glApi[key];
    glApi[key] = function (...args) {
      if (active && (!direct || this.canvas === canvas)) {
        if (scenario === 'auto-lost' && this.canvas instanceof OffscreenCanvas) snapshot = this;
        if (key === 'blitFramebuffer') blits++;
        else if (key === 'texSubImage2D') writes++;
        else if (key === 'texStorage2D') {
          if (scenario === 'allocation' && allocationFailures++ === 0)
            throw Error('texture allocation failed');
          if (scenario === 'silent-allocation' && allocationFailures++ === 0) args[3] = -1;
        } else draws++;
      }
      return original.apply(this, args);
    };
  }
  function read(canvas) {
    const { width, height } = canvas;
    const scratch = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    scratch.drawImage(canvas, 0, 0);
    return scratch.getImageData(0, 0, width, height).data;
  }
  function equal(a, b, label) {
    if (a.length !== b.length) throw Error(label + ' changed resolution');
    const i = a.findIndex((v, i) => {
      if (v === b[i]) return false;
      // Canvas readback exposes straight RGB, which magnifies rounding
      // on translucent edges. Skia and WebGL can also round source-over
      // alpha differently. Keep fully transparent and opaque coverage exact.
      if (scenario !== 'fractional') return true;
      const alphaIndex = i - (i % 4) + 3;
      const actualAlpha = a[alphaIndex];
      const expectedAlpha = b[alphaIndex];
      const edge = expectedAlpha > 0 && expectedAlpha < 255;
      if (i % 4 === 3) return !edge || Math.abs(v - b[i]) > 2;
      const actual = Math.round((v * actualAlpha) / 255);
      const expected = Math.round((b[i] * expectedAlpha) / 255);
      // Multiple translucent layers can contribute rounding even over an opaque background.
      return Math.abs(actual - expected) > 3;
    });
    if (i !== -1) {
      const offset = i - (i % 4);
      throw Error(
        label +
          ' at ' +
          offset / 4 +
          ' expected ' +
          b.slice(offset, offset + 4) +
          ' got ' +
          a.slice(offset, offset + 4)
      );
    }
  }
  async function run(current) {
    configure2DBatching(current);
    const accelerated = current === mode;
    active = accelerated;
    const target = accelerated ? canvas : document.createElement('canvas');
    const frames = [];
    const stats = () => get2DBatchStats(target);
    function capture(phase, visible = true) {
      const hooks = log.splice(0).join('|');
      const pixels = visible ? read(target) : undefined;
      if (!accelerated) reference.push({ phase, hooks, pixels });
      else {
        const ref = reference[frames.length];
        if (phase !== ref.phase || hooks !== ref.hooks)
          throw Error(phase + ' hooks ' + hooks + ' vs ' + ref.hooks);
        if (visible) equal(pixels, ref.pixels, phase);
      }
      frames.push({
        phase,
        hooks,
        actualDraws: draws,
        blits,
        writes,
        allocationFailures,
        contexts: contexts.size,
        ...stats(),
      });
    }
    let child,
      reentrant,
      mounts = 0,
      removals = 0;
    class Handle extends Element {
      state = { color: '#d038cd' };
      created() {
        child = this;
        mounts++;
      }
      destroyed() {
        removals++;
      }
      render() {
        return (b) => b.rect([0, 0, 8, 8], { fillStyle: this.state.color });
      }
    }
    class Stack extends Element {
      state = { bottom: 0, center: 0, top: 0 };
      created() {
        log.push('create');
      }
      beforeRender() {
        log.push('before');
      }
      rendered() {
        log.push('mount');
      }
      updated() {
        log.push('update');
      }
      destroyed() {
        log.push('destroy');
      }
      render() {
        return Array.from({ length: count }, (_, i) => (b) => {
          let tick =
            i === 0 ? this.state.bottom : i === 3 ? this.state.center : i === count - 1 ? this.state.top : 0;
          if (scenario === 'dense') tick += this.state.epoch ?? 0;
          log.push('paint', i, tick);
          const x = 4 + ((i * 9 + 5 * tick) % 70);
          const y = 3 + ((i * 7 + tick) % 26);
          const fillStyle = ['#1b69ab', '#f4bc80', '#123b5c', '#fe4466'][(i + tick) % 4];
          b.rect([x, y, 64, 44], { fillStyle });
          // Keep the texture tests independent of the solid-rectangle path.
          const bitmap = scenario === 'mixed' ? i === 6 || (i === 3 && tick % 2) : !rectangles;
          if (scenario === 'children' && i === 3)
            useElement(Handle, { key: 'handle', width: 8, height: 8 })({}).paste({ x: 15 + 9 * tick, y: 83 });
          if (bitmap) b.rect([2, 92, 1, 1], { fillStyle: '#aabbccff', globalAlpha: 1 });
          if (scenario === 'alpha' || scenario === 'auto') {
            b.rect([x + 16, y + 27, 60, 21], { fillStyle: 'rgba(0,0,255,0.5)' });
          }
          if (scenario === 'fractional') {
            b.rect([x + 0.375, y + 6.5, 53.75, 43.5], { fillStyle: 'rgba(105,39,201,0.37)' });
          }
          // A static foreground covers the moving, sometimes erased layer.
          if (bitmap) b.clearRect([x + 9, y + 9, 13, 12]);
          if (bitmap && i === 3 && tick === 2) b.clearRect([0, 0, 160, 96]);
          if (i === 1 && scenario === 'raw') {
            const pen = b.ctx;
            pen.fillStyle = '#4466dd';
            pen.fillRect(1, 1, 8, 9);
            this.pen = pen;
          }
          if (scenario === 'reentrant' && i === 3 && tick === 1) {
            // This invalidates the next frame while the current layer is
            // still being painted. Both successive outputs must be visible.
            reentrant = this.setState({ center: 6 });
          }
          if (i === count - 1 && fail) throw Error('last painter');
        });
      }
    }
    const root = new Stack({
      canvas: target,
      width,
      height,
      pixelRatio: 1,
      cache: scenario !== 'cache-off',
      alpha: scenario !== 'opaque',
      backgroundColor: ['background', 'rebind', 'auto-background'].includes(scenario) ? '#ffe4d8' : undefined,
    });
    const app = new Mot([root]);
    const update = async (patch) => {
      const wait = root.setState(patch);
      app.flush();
      await wait;
    };
    app.render();
    capture('mount');
    if (scenario === 'dense') {
      await update({ epoch: 1 });
      capture('dense start');
      await update({ epoch: 0 });
      capture('dense again');
    }
    if (mode === 'auto') {
      for (let i = 1; i <= 12; i++) await update({ center: i + 3 });
      capture('warmed');
      if (accelerated && scenario === 'auto-lost' && snapshot && !snapshot.isContextLost()) {
        snapshot.getExtension('WEBGL_lose_context').loseContext();
        await raf();
        if (!snapshot.isContextLost()) throw Error('snapshot context still live');
      }
    } else if (
      !['raw', 'cache-off', 'bound', 'budget', 'allocation', 'silent-allocation'].includes(scenario)
    ) {
      // Exercise the complete transition, including its first allocation.
      await update({ center: 8 });
      capture('partial');
    }
    if (scenario === 'raw') {
      root.pen.fillStyle = '#f17733';
      root.pen.fillRect(0, 0, 9, 9);
    }
    await update({ center: 1 });
    capture('one');
    if (scenario === 'auto-background') root.config.backgroundColor = '#2ebea8';
    if (scenario === 'reentrant') {
      if (!reentrant) throw Error('missing nested update');
      app.flush();
      await reentrant;
      capture('nested');
    }
    if (!big) {
      // Once valid storage has been warmed, deliberately turn the next
      // upload into INVALID_VALUE. WebGL sets an error without throwing.
      let injected = false;
      if (accelerated && scenario === 'silent') {
        const gl = canvas.getContext('webgl2');
        const upload = gl.texSubImage2D.bind(gl);
        gl.texSubImage2D = (target, level, x, ...args) => {
          injected = true;
          // Queue a second, distinct error on the same shared GL context.
          gl.bindTexture(-1, null);
          upload(target, level, -1, ...args);
        };
      }
      await update({ center: 2 });
      if (accelerated && scenario === 'silent' && !injected) throw Error('missing test injection');
      capture('erase');
      const previous = root.setState({ top: 10 });
      await update({ bottom: 7, top: 11 });
      await previous;
      capture('two');
      if (scenario === 'children') {
        if (pickAt(root, 34, 84)?.target !== child || pickAt(root, 16, 84)?.target === child)
          throw Error('stale hit map');
        const wait = child.setState({ color: '#2967af' });
        app.flush();
        await wait;
        if (mounts !== 1) throw Error('child remounted');
        capture('child');
      }
      if (scenario === 'dense') {
        await update({ epoch: 1 });
        capture('all');
      }
      if (scenario === 'resize') {
        root.resize(180, 111, 2);
        capture('DPR');
        await update({ center: 4 });
        capture('DPR update');
        root.resize(width, height, 1);
        capture('original size');
      }
      if (scenario === 'expose') {
        const ctx = root.context;
        equal(ctx.getImageData(0, 0, width, height).data, read(target), 'read on exposure');
        await update({ bottom: 8 });
        if (ctx !== root.context) throw Error('root context identity changed');
        equal(ctx.getImageData(0, 0, width, height).data, read(target), 'retained root context');
        capture('read');
      }
      if (scenario === 'retry' || scenario === 'retry-lost') {
        fail = true;
        const result = root.setState({ bottom: 10, top: 14 }).then(
          () => false,
          (e) => e.message === 'last painter'
        );
        let threw = false;
        try {
          app.flush();
        } catch (e) {
          threw = e.message === 'last painter';
        }
        if (!threw || !(await result)) throw Error('frame failure was swallowed');
        fail = false;
        capture('failed');
      }
      if (scenario === 'rasterize') {
        // A retained 2D reference can apply a nontrivial clip to the whole
        // layer. Materialize each deferred layer before compositing it.
        const ctx = root.context;
        ctx.save();
        ctx.translate(0.75, 2.25);
        ctx.globalAlpha = 0.67;
        ctx.beginPath();
        ctx.arc(53, 42, 34.8, 0, 2 * Math.PI);
        ctx.clip();
        await update({ center: 3 });
        capture('clip');
        ctx.restore();
      }
      if (['lost', 'idle', 'solid-idle', 'retry-lost'].includes(scenario)) {
        const event = (type) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('missing ' + type)), 5000);
            canvas.addEventListener(
              type,
              (e) => {
                clearTimeout(timer);
                resolve(e);
              },
              { once: true }
            );
          });
        let extension;
        if (accelerated) {
          extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
          const lost = event('webglcontextlost');
          extension.loseContext();
          if (!(await lost).defaultPrevented) throw Error('restoration disabled');
        }
        if (scenario === 'lost') await update({ center: 5 });
        capture('unavailable', false);
        if (accelerated) {
          const restored = event('webglcontextrestored');
          await new Promise((resolve) => setTimeout(resolve, 30));
          extension.restoreContext();
          await restored;
        }
        await raf();
        await raf();
        capture('restored');
      }
      if (scenario === 'retry' || scenario === 'retry-lost') {
        await update({ top: 15 });
        capture('retry');
      }
      if (scenario === 'switch') {
        configure2DBatching('canvas');
        await update({ top: 10 });
        capture('disabled');
        configure2DBatching(current);
      }
      await update({ center: 9 });
      capture('last');
    }
    if (accelerated && bound && (root.context !== bound || canvas.getContext('2d') !== bound))
      throw Error('bound Canvas 2D context was replaced');
    const pending = root.setState({ center: 99 });
    app.destroy();
    app.destroy();
    await pending;
    if (scenario === 'children' && removals !== 1) throw Error('child disposed more than once');
    capture('disposed', false);
    if (scenario === 'rebind') {
      // Leave no texture, blend or clear-color state behind for a later
      // single-painter renderer using the same permanent root context.
      class Replacement extends Element {
        render() {
          return (b) => b.rect([4, 3, 8, 7], { fillStyle: '#e7782c' });
        }
      }
      const next = new Replacement({ canvas: target, width, height, pixelRatio: 1, alpha: true });
      next.init({});
      capture('replacement');
      next.destroy();
    }
    return frames;
  }
  await run('canvas');
  return run(mode);
}

async function check(t, scenario, mode = 'direct') {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: source });
  const frames = await page.evaluate(exercise, { scenario, mode });
  const phase = (name) => frames.find((f) => f.phase === name);
  const one = phase('one'),
    mount = phase('warmed') ?? phase('partial') ?? phase('mount');
  for (const cold of ['mount', 'dense start', 'dense again']) {
    const frame = phase(cold);
    if (!frame) continue;
    assert.equal(frame.layerPeakBytes, 0, cold);
    assert.equal(frame.layerUploads, 0, cold);
    assert.equal(frame.layerDraws, 0, cold);
    assert.equal(frame.actualDraws, 0, cold);
  }
  assert.equal(one.hooks, 'before|paint|3|1|update');
  assert.equal(phase('disposed').hooks, 'destroy');
  assert.equal(phase('disposed').layerBytes, 0);
  for (const f of frames) {
    assert.ok(f.layerPeakBytes >= f.layerBytes && f.layerBytes >= 0, f.phase);
    assert.ok(f.layerPeakBytes <= 32 * 1024 * 1024, f.phase);
  }
  if (scenario === 'bound') {
    assert.equal(one.directDraws, 0);
    return;
  }
  if (['raw', 'budget', 'allocation', 'silent-allocation', 'cache-off'].includes(scenario)) {
    assert.equal(one.layerDraws, 0);
    if (scenario === 'budget' || scenario.endsWith('allocation')) assert.ok(one.layerFallbacks > 0);
    if (scenario.endsWith('allocation')) {
      assert.ok(one.allocationFailures > 0);
      assert.equal(one.writes, 0);
      assert.equal(one.layerBytes, 0);
      assert.ok(one.presentUploads > mount.presentUploads);
    }
    return;
  }
  if (mode === 'auto') {
    if (process.env.MOTMOT_ANGLE && !process.env.MOTMOT_ANGLE.includes('swiftshader')) {
      assert.ok(mount.layerDraws > 0 && mount.layerBytes > 0, JSON.stringify(mount));
      if (scenario === 'auto-lost') {
        assert.equal(one.layerBytes, 0);
        assert.equal(one.layerReuses, mount.layerReuses);
        return;
      }
      assert.equal(one.layerReuses, mount.layerReuses + 1);
      assert.equal(one.layerUploads, mount.layerUploads);
      if (scenario === 'auto-background') assert.equal(phase('erase').layerBytes, 0);
      assert.equal(phase('two').layerBytes, 0);
    }
    return;
  }
  assert.ok(one.actualDraws > mount.actualDraws, JSON.stringify(one));
  assert.equal(one.layerDraws - mount.layerDraws, 1);
  if (scenario === 'reentrant') {
    assert.equal(phase('nested').hooks, 'before|paint|3|6|update');
    assert.equal(phase('nested').layerUploads, one.layerUploads + 1);
  }
  if (scenario === 'rebind') {
    assert.ok(phase('replacement').directDraws > phase('disposed').directDraws);
    assert.equal(phase('replacement').layerBytes, 0);
  }
  if (scenario === 'silent') {
    assert.ok(phase('erase').layerFallbacks > one.layerFallbacks);
    assert.ok(phase('erase').presentUploads > one.presentUploads);
    assert.equal(phase('erase').layerBytes, 0);
    return;
  }
  if (['rectangles', 'rasterize', 'solid-idle'].includes(scenario)) {
    assert.equal(one.layerUploads, 0);
    assert.ok(one.layerCommands > 0);
    assert.equal(one.writes, 0);
    assert.equal(phase('two').contexts, 0);
    if (scenario === 'rasterize') {
      assert.equal(phase('clip').contexts, 8);
      assert.equal(phase('clip').layerBytes, 0);
    }
    if (scenario === 'solid-idle') assert.equal(phase('restored').contexts, 0);
    return;
  }
  if (scenario === 'mixed') {
    assert.ok(one.layerUploads > 0 && one.layerCommands > 0);
    assert.ok(phase('erase').layerCommands > one.layerCommands);
    return;
  }
  if (scenario === 'dense') {
    assert.equal(phase('all').layerBytes, 0);
    assert.ok(phase('all').presentUploads > phase('two').presentUploads);
    assert.ok(phase('last').layerDraws > phase('all').layerDraws);
  }
  if (scenario === 'switch') {
    assert.equal(phase('disabled').layerBytes, 0);
    assert.ok(phase('last').layerDraws > phase('disabled').layerDraws);
  }
  assert.equal(mount.layerUploads, 8);
  assert.equal(mount.writes, 8);
  assert.equal(one.layerUploads - mount.layerUploads, 1);
  assert.equal(one.writes - mount.writes, 1);
  assert.equal(one.layerUploadBytes - mount.layerUploadBytes, 160 * 96 * 4);
  assert.ok(one.layerBytes > 0);
  assert.equal(one.presentUploads, mount.presentUploads);
  if (mode === 'direct') assert.equal(one.blits, mount.blits);
  const two = phase('two');
  assert.equal(two.hooks, 'before|paint|0|7|paint|7|11|update');
  assert.equal(two.layerUploads - phase('erase').layerUploads, 2);
}

for (const scenario of [
  'children',
  'rebind',
  'reentrant',
  'dense',
  'silent',
  'mixed',
  'fractional',
  'allocation',
  'silent-allocation',
  'cache-off',
  'switch',
  'rectangles',
  'rasterize',
  'solid-idle',
  'opaque',
  'background',
  'offscreen',
  'alpha',
  'resize',
  'expose',
  'lost',
  'idle',
  'retry',
  'retry-lost',
  'raw',
  'bound',
  'budget',
]) {
  test('GPU layer composition matches Canvas pixels and hooks: ' + scenario, (t) => check(t, scenario));
}
test('ordinary layers composite on the default policy', (t) => check(t, 'auto', 'auto'));
test('default policy can reuse a static foreground above an updated opaque rectangle', (t) =>
  check(t, 'auto-boxes', 'auto'));
test('unavailable snapshot storage falls back before the next auto frame', (t) =>
  check(t, 'auto-lost', 'auto'));
test('forced offscreen composition retains the original canvas', (t) => check(t, 'offscreen-gpu', 'webgl'));
test('an auto snapshot includes the background in its validity check', (t) =>
  check(t, 'auto-background', 'auto'));
