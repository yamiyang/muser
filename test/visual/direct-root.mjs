// Compare the externally supplied drawing buffer against ordinary Canvas.
// Never use root.context to sample a direct frame unless exercising exposure.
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
    globalName: 'muser',
  });
  source = bundle.outputFiles[0].text;
  const args = process.env.MUSER_ANGLE
    ? ['--enable-gpu', '--use-angle=' + process.env.MUSER_ANGLE]
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'];
  browser = await chromium.launch({ args });
});
after(async () => browser?.close());

async function exercise(scenario) {
  const { Element, Muser, useElement, configure2DBatching, get2DBatchStats } = window.muser;
  // Count submissions on the exact external canvas. An internal WebGL atlas
  // copied back through drawImage must never satisfy the direct-root test.
  let surface, gpuDraws, textureWrites, blits;
  const glAPI = WebGL2RenderingContext.prototype;
  for (const method of [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
    'blitFramebuffer',
    'texImage2D',
    'texSubImage2D',
  ]) {
    const invoke = glAPI[method];
    glAPI[method] = function (...args) {
      if (this.canvas === surface) {
        if (method.startsWith('tex')) textureWrites++;
        else if (method === 'blitFramebuffer') blits++;
        else gpuDraws++;
      }
      return invoke.apply(this, args);
    };
  }
  const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
  function samePixels(actual, expected, phase) {
    if (actual.length !== expected.length) throw Error(phase + ' backing size changed');
    const index = actual.findIndex((v, i) => v !== expected[i]);
    if (index !== -1)
      throw Error(phase + ' RGBA byte ' + index + ': ' + actual[index] + ' vs ' + expected[index]);
  }
  const reference = [];
  async function run(mode) {
    configure2DBatching(mode);
    const lateFont = scenario === 'late-font';
    const family = 'Delayed' + mode;
    const delayed = '400 12px ' + family + ', monospace';
    const offscreen = scenario === 'path-offscreen';
    const canvas = offscreen ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    if (!offscreen) document.body.appendChild(canvas);
    surface = canvas;
    gpuDraws = textureWrites = blits = 0;
    const direct = mode === 'direct' && scenario !== 'bound';
    const bound = scenario === 'bound' ? canvas.getContext('2d', { alpha: true }) : undefined;
    const log = [],
      cells = [],
      frames = [];
    let destroyed = 0;
    class Cell extends Element {
      state = { tick: 0 };
      created() {
        cells[this.props.i] = this;
        log.push('create', this.props.i);
      }
      beforeRender() {
        log.push('before', this.props.i);
      }
      rendered() {
        log.push('mounted', this.props.i);
      }
      updated() {
        log.push('updated', this.props.i, this.state.tick);
      }
      destroyed() {
        destroyed++;
        log.push('destroy', this.props.i);
      }
      render() {
        return (b) => {
          const { tick } = this.state;
          const n = this.props.i + tick;
          log.push('paint', this.props.i, tick);
          // Changing corner coverage must also erase the old opaque pixels.
          const color = ['#ee9327', '#0d38a1', '#2b6914', '#57052b'][n % 4];
          b.circleRect([0, 0, 28, 24, n % 2 ? 4 : 2], { fillStyle: color });
          b.text(String(n % 100).padStart(2, '0'), [14, 12], {
            font: lateFont && this.props.i % 2 === 0 ? delayed : '400 12pr monospace',
            fillStyle: '#ffffff',
            textAlign: 'center',
            textBaseline: 'middle',
          });
        };
      }
    }
    class Root extends Element {
      created() {
        log.push('root created');
      }
      beforeRender() {
        log.push('root before');
      }
      rendered() {
        log.push('root mounted');
      }
      updated() {
        log.push('root updated');
      }
      destroyed() {
        log.push('root destroyed');
        destroyed++;
      }
      render() {
        return () => {
          log.push('root paint');
          for (let i = 0; i < 400; i++)
            useElement(Cell, { key: String(i), width: 28, height: 24, alpha: true })({ i }).paste({
              x: (i % 20) * 30,
              y: Math.floor(i / 20) * 26,
            });
        };
      }
    }
    function read() {
      const { width, height } = canvas;
      const scratch = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
      scratch.drawImage(canvas, 0, 0);
      return scratch.getImageData(0, 0, width, height).data;
    }
    function capture(phase, visible = true) {
      const hooks = log.join('|');
      log.length = 0;
      const pixels = visible ? read() : undefined;
      if (mode === 'canvas') reference.push({ phase, hooks, pixels });
      else {
        const ref = reference[frames.length];
        if (ref.phase !== phase || ref.hooks !== hooks) throw Error('Hook trace diverged at ' + phase);
        if (visible) samePixels(pixels, ref.pixels, phase);
      }
      frames.push({ phase, gpuDraws, textureWrites, blits, ...get2DBatchStats(canvas) });
    }
    if (scenario.startsWith('path')) {
      // Keep the current path observable even when a later operation erases
      // part of its fill. Coordinates passed to isPointInPath are physical.
      function checkPath(ctx, x, pr) {
        const hit = ctx.isPointInPath((x + 5) * pr, 8 * pr);
        const outside = ctx.isPointInPath((x + 16) * pr, 19 * pr);
        // Chromium can change its antialiasing backend on a second read.
        // Read twice to exercise both DOM and OffscreenCanvas behavior.
        const hole = ctx.getImageData((x + 5) * pr, 8 * pr, 1, 1).data;
        const ink = ctx.getImageData((x + 2) * pr, 17 * pr, 1, 1).data;
        if (!hit || outside || hole[3] || ink[0] !== 225 || ink[3] !== 255)
          throw Error(mode + ' path geometry or prefix pixels unavailable');
      }
      class Shape extends Element {
        state = { step: 0 };
        rendered() {
          log.push('mounted');
          if (scenario === 'path-hooks') {
            this.pen = this.context;
            this.pen.fillStyle = '#0000ff';
            this.pen.fillRect(0, 0, 3, 3);
          }
        }
        updated() {
          log.push('updated', this.state.step);
          // This reference escaped on mount. Nothing asks Muser for the
          // context again before we read the visible drawing buffer.
          if (this.pen) {
            this.pen.fillStyle = '#ff00ff';
            this.pen.fillRect(0, 0, 3, 3);
          }
        }
        destroyed() {
          log.push('destroyed');
        }
        render() {
          return (b) => {
            const step = this.state.step;
            const x = 2 + step * 7;
            log.push('paint', step, this.PR);
            b.line([x + 2, 20, x + 21, 20], { lineWidth: 2, strokeStyle: '#1269aa' });
            const points = [
              [x, 4],
              [x + 20, 4],
              [x + 20, 12],
              [x + 9, 12],
              [x + 9, 25],
              [x, 25],
            ];
            b.poly(points, { fillStyle: '#e18509' });
            points[0][0] = 80;
            b.rect([x, 7, 11, 3], { fillStyle: '#182153' });
            b.clearRect([x + 4, 6, 3, 5]);
            if (step === 2 && scenario !== 'path-expose') {
              checkPath(b.ctx, x, this.PR);
              // Follow the GPU-compatible prefix with a translucent diagonal.
              b.poly(
                [
                  [x, 6],
                  [x + 27, 21],
                  [x + 7, 30],
                ],
                { fillStyle: '#448812', globalAlpha: 0.5 }
              );
            }
          };
        }
      }
      const shape = new Shape({ canvas, width: 56, height: 40, pixelRatio: 1, alpha: true });
      const app = new Muser([shape]);
      const shift = async (step) => {
        const update = shape.setState({ step });
        app.flush();
        await update;
      };
      app.render();
      capture('initial path');
      await shift(1);
      capture('overlapping path');
      shape.resize(62, 44, 2);
      capture('resized path');
      if (scenario === 'path-expose') {
        const expected = read();
        const ctx = shape.context;
        checkPath(ctx, 9, 2);
        samePixels(ctx.getImageData(0, 0, 124, 88).data, expected, 'exposed GPU path');
      }
      if (scenario === 'path-reattach') {
        const ctx = shape.context;
        for (const [step, policy] of [[4, mode], [5, 'canvas']]) {
          configure2DBatching(policy);
          shape.attach(canvas);
          await shift(step);
          if (shape.context !== ctx) throw Error('Reattaching the same canvas discarded the exposed context');
          samePixels(ctx.getImageData(0, 0, 124, 88).data, read(), 'reattached context ' + policy);
          capture('reattach ' + step);
        }
      }
      await shift(2);
      capture('path readback');
      await shift(3);
      capture('path after exposure');
      app.destroy();
      capture('destroy', false);
      if (!offscreen) canvas.remove();
      return frames;
    }
    const root = new Root({ canvas, width: 600, height: 520, pixelRatio: 1, alpha: true });
    const app = new Muser([root]);
    async function update(tick, count = 400) {
      const pending = [];
      for (let j = 0; j < count; j++) pending.push(cells[(j * 73) % 400].setState({ tick }));
      const copied = app.flush();
      await Promise.all(pending);
      if (copied !== count) throw Error('Lost direct component update at ' + tick + ': ' + copied);
    }
    const waitEvent = (type) =>
      new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('No ' + type)), 5000);
        canvas.addEventListener(
          type,
          (event) => {
            clearTimeout(timeout);
            resolve(event);
          },
          { once: true }
        );
      });
    app.render();
    if (cells.length !== 400) throw Error('Expected 400 independent leaves');
    capture('mount');
    await update(1);
    capture('dense');
    // Look up GL only after rendering. Never acquire it on behalf of the framework.
    const gl = direct && gpuDraws ? canvas.getContext('webgl2') : null;
    if (direct && (!gl || gl.canvas !== canvas || canvas.getContext('2d') !== null))
      throw Error('No WebGL2 presentation on the external canvas');
    if (bound && (bound !== canvas.getContext('2d') || root.context !== bound))
      throw Error('Lost the caller-owned 2D context');
    await update(2, 384);
    await raf();
    await raf();
    capture('partial');
    if (scenario === 'expose') {
      const expected = read();
      const ctx = root.context;
      if (!(ctx instanceof CanvasRenderingContext2D || ctx instanceof OffscreenCanvasRenderingContext2D))
        throw Error('Expected a real 2D context');
      if (root.context !== ctx) throw Error('Exposed 2D context changed identity');
      samePixels(ctx.getImageData(0, 0, 600, 520).data, expected, 'synchronized 2D read');
      // The gap is never covered by an updated cell. Both the saved context
      // and the presentation canvas must retain the caller's write there.
      ctx.fillStyle = '#ed0138';
      ctx.fillRect(28, 0, 2, 2);
      await update(3);
      capture('after exposure');
      const bytes = ctx.getImageData(0, 0, 600, 520).data;
      samePixels(bytes, read(), 'retained 2D reference');
      if (bytes[28 * 4] !== 237 || bytes[28 * 4 + 3] !== 255) throw Error('Raw write was erased');
    } else if (scenario === 'resize') {
      root.resize(607, 525, 2);
      if (canvas.width !== 1214 || canvas.height !== 1050 || cells[0].PR !== 2)
        throw Error('DPR resize did not reach the root and inherited leaves');
      capture('high DPR');
      await update(3, 17);
      capture('high DPR sparse');
      root.resize(600, 520, 1);
      capture('normal DPR');
    } else if (scenario === 'lost' || scenario === 'idle' || lateFont) {
      if (lateFont) {
        // A late font affects future paints. Restoring an idle frame must
        // preserve its original samples until each component actually updates.
        const advance = () => {
          const ctx = new OffscreenCanvas(1, 1).getContext('2d');
          ctx.font = delayed;
          return ctx.measureText('0123456789').width;
        };
        const before = advance();
        const face = new FontFace(family, 'local("Arial"), local("Liberation Sans"), local("DejaVu Sans")');
        document.fonts.add(await face.load());
        await document.fonts.ready;
        if (advance() === before) throw Error('The late font did not change text metrics');
      }
      let extension;
      if (direct) {
        extension = gl.getExtension('WEBGL_lose_context');
        const lost = waitEvent('webglcontextlost');
        extension.loseContext();
        const event = await lost;
        if (!event.defaultPrevented || !gl.isContextLost()) throw Error('GL restoration was not enabled');
      }
      // In one case recovery must work without an intervening paint. In
      // the other, pending writes must resolve even while GL is unavailable.
      if (scenario === 'lost') await update(3, 7);
      capture('while lost', false);
      if (direct) {
        const restored = waitEvent('webglcontextrestored');
        await new Promise((resolve) => setTimeout(resolve, 30));
        extension.restoreContext();
        await restored;
        if (gl.isContextLost()) throw Error('GL still lost');
      }
      await raf();
      await raf();
      capture('restored');
    }
    await update(4, 1);
    capture('sparse');
    await update(5);
    capture('dense again');
    const pending = cells[0].setState({ tick: 6 });
    app.destroy();
    app.destroy();
    await pending;
    if (destroyed !== 401) throw Error('Incorrect teardown count ' + destroyed);
    capture('destroy', false);
    const rejected = !canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    await raf();
    if (rejected || log.length || gpuDraws !== frames.at(-1).gpuDraws || blits !== frames.at(-1).blits)
      throw Error('Disposed root still handles WebGL events');
    canvas.remove();
    return frames;
  }
  return { canvas: await run('canvas'), direct: await run('direct') };
}

async function compare(t, scenario) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: source });
  const frames = await page.evaluate(exercise, scenario);
  assert.equal(frames.canvas.length, frames.direct.length);
  assert.ok(frames.canvas.every((s) => !s.gpuDraws && !s.directDraws && !s.blits));
  if (scenario === 'bound') {
    assert.ok(frames.direct.every((s) => !s.gpuDraws && !s.directDraws && !s.blits));
    return;
  }
  const phase = (name) => frames.direct.find((s) => s.phase === name);
  if (scenario === 'path-hooks') {
    assert.ok(phase('initial path').directDraws > 0, 'Mount must reach the external WebGL root');
    assert.ok(phase('overlapping path').presentUploads > 0, 'No publication of the retained context');
    return;
  }
  if (scenario.startsWith('path')) {
    const ready = phase('resized path');
    assert.ok(ready.paths >= 6 && ready.directDraws >= 3 && ready.gpuDraws >= 3, JSON.stringify(ready));
    const end = phase('path after exposure');
    assert.equal(end.directDraws, ready.directDraws);
    assert.ok(end.presentUploads >= ready.presentUploads + 2 && end.blits >= ready.blits + 2);
    return;
  }
  const dense = phase('dense'),
    partial = phase('partial');
  assert.ok(dense.directDraws > 0 && dense.gpuDraws >= dense.directDraws, JSON.stringify(dense));
  assert.ok(
    partial.gpuDraws > dense.gpuDraws && partial.directDraws > dense.directDraws,
    'Partial batch never reached the presentation GL context'
  );
  if (scenario === 'expose') {
    const after = phase('after exposure');
    assert.equal(after.directDraws, partial.directDraws, 'Escaped context must disable direct batches');
    assert.ok(
      after.textureWrites > partial.textureWrites &&
        after.blits > partial.blits &&
        after.presentUploads > partial.presentUploads,
      'No CPU image publication'
    );
  }
  if (scenario === 'lost' || scenario === 'idle' || scenario === 'late-font')
    assert.ok(phase('restored').blits > phase('while lost').blits, 'Missing automatic restoration');
}

test('direct uses the external WebGL2 surface and preserves untouched pixels after partial batches', (t) =>
  compare(t, 'partial'));
test('direct falls back safely on an externally bound 2D canvas', (t) => compare(t, 'bound'));
test('reading root.context synchronizes pixels and retains subsequent 2D writes', (t) =>
  compare(t, 'expose'));
test('DPR changes and destruction with a pending update preserve lifecycle ordering', (t) =>
  compare(t, 'resize'));
test('lost GL contexts restore current state without duplicating user hooks', (t) => compare(t, 'lost'));
test('an idle WebGL2 root restores the last committed pixels without a new update', (t) =>
  compare(t, 'idle'));
test('a font loaded after the last frame only affects labels repainted after GL restoration', (t) =>
  compare(t, 'late-font'));
test('root path survives overlap, DPR resize, clearRect and external hit testing', (t) =>
  compare(t, 'path-expose'));
test('rendered and updated writes through a retained 2D context reach the visible WebGL root', (t) =>
  compare(t, 'path-hooks'));
test('reattaching the same WebGL root preserves its exposed context even after switching to Canvas', (t) =>
  compare(t, 'path-reattach'));
test('root brush readback exposes the exact prefix before a translucent diagonal', (t) =>
  compare(t, 'path-prefix'));
test('OffscreenCanvas preserves native coverage after repeated path reads', (t) =>
  compare(t, 'path-offscreen'));
