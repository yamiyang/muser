// Compare exact RGBA bytes, painter effects and lifecycle events inside the
// same browser. Observe GL independently of Muser's own submission counters.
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
  const { Element, Muser, configure2DBatching, get2DBatchStats, useElement } = window.muser;
  let draws = 0,
    fills = 0,
    requests = 0,
    uploads = 0,
    armed = false,
    injected = false;
  // Fault only the third update, after observing successful command frames.
  // A failure before publication must fall back to the original painter output.
  for (const method of ['texImage2D', 'texSubImage2D', 'getError']) {
    const invoke = WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method] = function (...args) {
      const texture = method !== 'getError';
      if (texture) uploads++;
      if (armed && !injected && scenario === (texture ? 'upload' : 'gl-error')) {
        injected = true;
        if (texture) throw Error('injected texture upload failure');
        return this.INVALID_OPERATION;
      }
      return invoke.apply(this, args);
    };
  }
  for (const api of [HTMLCanvasElement, OffscreenCanvas]) {
    const get = api.prototype.getContext;
    api.prototype.getContext = function (type, ...args) {
      if (type === 'webgl2') {
        requests++;
        if (scenario === 'missing') return null;
      }
      return get.call(this, type, ...args);
    };
  }
  for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method] = function (...args) {
      draws++;
      return draw.apply(this, args);
    };
  }
  for (const api of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const fill = api.prototype.fillRect;
    api.prototype.fillRect = function (...args) {
      fills++;
      return fill.apply(this, args);
    };
  }
  const heterogeneous = scenario === 'materialize';
  const multi = scenario === 'multi';
  const textRun = scenario === 'text-run';
  const tiled = multi || heterogeneous || textRun || scenario === 'labels' || scenario === 'upload';
  const colors = ['#0102fd', '#ff8043', '#2a6b10', '#1f242d', '#ff00a1'];
  const reference = [];
  async function run(mode) {
    configure2DBatching(mode);
    const canvas = scenario === 'offscreen' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const log = [],
      reads = [],
      results = [];
    let failure = false,
      reentrant;
    const gradient = new OffscreenCanvas(1, 1).getContext('2d').createLinearGradient(0, 0, 112, 0);
    gradient.addColorStop(0, '#2455fd');
    gradient.addColorStop(1, 'rgba(255,80,5,0.25)');
    class Tile extends Element {
      state = { value: 0 };
      created() {
        log.push('create', this.props.index);
      }
      rendered() {
        log.push('mount', this.props.index);
      }
      updated() {
        log.push('update', this.props.index);
        if (this.props.index === 0 && this.state.value === 6) reentrant = this.setState({ value: 7 });
      }
      destroyed() {
        log.push('destroy', this.props.index);
      }
      render() {
        return (b) => {
          const value = this.props.index + this.state.value;
          log.push('tile', this.props.index, value);
          const fillStyle =
            scenario === 'upload' && this.state.value === 3 ? '#198785' : colors[value % colors.length];
          if (heterogeneous && this.props.index % 2) b.rect([0, 0, 28, 24], { fillStyle });
          else b.circleRect([0, 0, 28, 24, 3], { fillStyle });
          if (textRun) {
            // Use the object API as the reference for both returned advances
            // and rasterization. Revisit the same runs across a font epoch.
            const [align, baseline, x, y] = [
              ['left', 'top', 3, 2],
              ['center', 'middle', 14, 12],
              ['right', 'alphabetic', 25, 18],
            ][value % 3];
            const text = ['i', 'W', '12', 'Ab'][value % 4];
            const font = value % 2 ? '400 12px sans-serif' : '600 11px monospace';
            const color = value % 2 ? '#ffffff' : '#ffedca';
            const epoch = this.state.value >= 3 ? 1 : 0;
            const width =
              mode === 'canvas'
                ? b.paintLabel({ value: text, x, y, font, color, align, baseline, epoch })
                : b.paintTextRun(text, x, y, font, color, align, baseline, epoch);
            reads.push(width);
            return;
          }
          b.text(String(value % 100).padStart(2, '0'), [14, 12], {
            font: '400 12pr monospace',
            fillStyle: '#ffffff',
            textAlign: 'center',
            textBaseline: 'middle',
          });
        };
      }
    }
    // Keep the same state, keys and hooks as the label fixture, but only
    // issue partial paints. No operation provides a full-tile background.
    class Mark extends Tile {
      render() {
        return (b) => {
          const id = this.props.index;
          const step = this.state.value;
          const ink = (offset) => colors[(id + step + offset) % colors.length];
          log.push('mark', id, step);
          b.rect([1 + (step % 3), 1, 13, 12], { fillStyle: ink(0) });
          b.rect([8, 6 + (step % 2), 15, 11], { fillStyle: ink(1) });
          if (id % 4 === 0) b.clearRect([10, 7, 4, 6]);

          // A barrier in just one leaf must materialize the ordered prefix
          // without losing earlier siblings or repeating their callbacks.
          if (step === 3 && id === 213) b.rect([5, 3, 13, 8], { fillStyle: gradient });
          if (step === 4 && id === 204) {
            const ctx = b.ctx;
            reads.push(...ctx.getImageData(11, 8, 1, 1).data);
            reads.push(...ctx.getImageData(8, 8, 1, 1).data);
            ctx.fillStyle = '#3412a8';
            ctx.fillRect(3, 9, 5, 7);
          }
          b.rect([4, 10, 15, 10], { fillStyle: ink(2) });
        };
      }
    }
    class Root extends Element {
      state = { tick: 0 };
      created() {
        log.push('create root');
      }
      beforeRender() {
        log.push('before');
      }
      rendered() {
        log.push('mount root');
      }
      updated() {
        log.push('updated root');
      }
      destroyed() {
        log.push('destroy root');
      }
      render() {
        if (tiled)
          return () => {
            for (let i = 0; i < 400; i++) {
              const alpha = !heterogeneous || i % 4 < 2;
              useElement(multi ? Mark : Tile, { key: String(i), width: 28, height: 24, alpha })({
                index: i,
              }).paste({
                x: (i % 20) * 30,
                y: Math.floor(i / 20) * 26,
              });
            }
          };
        return (b) => {
          const tick = this.state.tick;
          log.push('paint', tick);
          // Reusing a style and coordinates must snapshot values at issue time.
          const style = { fillStyle: colors[0] };
          const box = [0, 0, 9, 9];
          for (let i = 0; i < 512; i++) {
            box[0] = (i % 32) * 8 + (tick % 2);
            box[1] = Math.floor(i / 32) * 8 + (tick % 3);
            style.fillStyle = colors[(i + tick) % colors.length];
            b.rect(box, style);
            if (failure && i === 303) throw Error('interrupted painter');
          }
          if (scenario === 'clear' && tick >= 3) {
            // A clear after a 2D-only command must also erase the fallback pixels.
            if (tick === 5) b.rect([11, 15, 130, 75], { fillStyle: gradient });
            b.clearRect([21, 34, 115, 87]);
            b.rect([23, 36, 44, 80], { fillStyle: '#90e9af' });
            b.clearRect([12, 73, 101, 5]);
          }
          if (scenario === 'mixed' && tick >= 3) {
            b.rect([15, 18, 151, 62], { fillStyle: gradient });
            b.rect([17, 5, 73, 47], { fillStyle: '#d395b0', globalAlpha: 0.57 });
            b.rect([2, 1, 8, 3], { fillStyle: '#1753cc' });
            // A raw reader must see the queued prefix immediately. Reuse the
            // reference again after brush calls so deferring past a read fails.
            const c = b.ctx;
            const sample = () => reads.push(...c.getImageData(3, 2, 1, 1).data);
            sample();
            c.fillStyle = '#df6084';
            c.fillRect(0, 0, 15, 9);
            b.clearRect([1, 1, 6, 5]);
            sample();
            c.save();
            c.translate(2, 1);
            c.beginPath();
            c.rect(0, 0, 18, 12);
            c.clip();
            b.rect([0, 0, 50, 30], { fillStyle: '#13ba35' });
            c.restore();
            sample();
            b.rect([-2.5, 72.75, 37, 15], { fillStyle: '#75ca36' });
          }
        };
      }
    }
    const root = new Root({
      canvas,
      width: tiled ? 600 : 264,
      height: tiled ? 520 : 136,
      pixelRatio: 1,
      alpha: true,
    });
    const app = new Muser([root]);
    const stats = () => ({ ...get2DBatchStats(canvas), gpuDraws: draws, fills, textureWrites: uploads });
    let previous = stats();
    function capture(phase) {
      const { width, height } = canvas;
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      const hooks = log.join('|');
      log.length = 0;
      if (mode === 'canvas') reference.push({ phase, hooks, data });
      else {
        const expected = reference[results.length];
        if (phase !== expected.phase || hooks !== expected.hooks) throw Error('hook mismatch at ' + phase);
        if (data.length !== expected.data.length) throw Error('dimensions changed at ' + phase);
        const offset = data.findIndex((v, i) => v !== expected.data[i]);
        if (offset !== -1) {
          const x = Math.floor(offset / 4) % width,
            y = Math.floor(offset / 4 / width);
          throw Error(
            `${phase} (${x}, ${y}) ${'RGBA'[offset % 4]}: ${data[offset]} vs ${expected.data[offset]}`
          );
        }
      }
      const current = stats();
      results.push({
        phase,
        commands: current.commands - previous.commands,
        draws: current.gpuDraws - previous.gpuDraws,
        fills: current.fills - previous.fills,
        uploads: current.uploads - previous.uploads,
        textureWrites: current.textureWrites - previous.textureWrites,
        fallbacks: current.fallbacks - previous.fallbacks,
      });
      previous = current;
    }
    app.render();
    capture('mount');
    for (let i = 1; i <= 6; i++) {
      armed = i === 3 && mode === 'native';
      const items = Object.values(root.childMap);
      const writes = tiled
        ? (i === 5 ? items.slice(0, 1) : items).map((cell) => cell.setState({ value: i }))
        : [root.setState({ tick: i })];
      failure = scenario === 'failure' && i === 4;
      if (failure) {
        const settled = Promise.allSettled(writes);
        let message;
        try {
          app.flush();
        } catch (e) {
          message = e.message;
        }
        if (message !== 'interrupted painter' || (await settled)[0].reason?.message !== message)
          throw Error('the failed paint must reject its update');
        failure = false;
        const retry = root.setState({ tick: i });
        app.flush();
        await retry;
      } else {
        const direct = app.flush();
        if (multi && i <= 2 && direct !== 400) throw Error('expected a direct update for all 400 leaves');
        await Promise.all(writes);
      }
      if (i === 3 && heterogeneous) {
        // Expose all four combinations after a successful GPU draw. The lazy
        // surfaces must match the published root including antialiased corners.
        for (let id = 0; id < 4; id++) {
          const ctx = root.childMap[id].context;
          const local = ctx.getImageData(0, 0, 28, 24).data;
          const published = canvas.getContext('2d').getImageData(id * 30, 0, 28, 24).data;
          const offset = local.findIndex((v, j) => v !== published[j]);
          if (offset !== -1) throw Error(mode + ' stale materialized tile ' + id + ' at byte ' + offset);
          // fillRect does not create a path. circleRect must restore its
          // original path even though the label was the last paint operation.
          if (ctx.isPointInPath(14, 12) !== (id % 2 === 0) || ctx.isPointInPath(0.25, 0.25))
            throw Error(mode + ' lost path on tile ' + id);
          reads.push(local[3]);
        }
      }
      capture('update ' + i);
    }
    if (tiled) {
      if (!reentrant) throw Error('missing reentrant write');
      app.flush();
      await reentrant;
      capture('hook follow-up');
    }
    if (scenario === 'rect') {
      root.resize(264, 136, 2);
      capture('high DPR');
    }
    const pending = tiled ? root.childMap['0'].setState({ value: 99 }) : root.setState({ tick: 99 });
    app.destroy();
    app.destroy();
    await pending;
    capture('destroy');
    return { results, reads, requests, injected };
  }
  return { canvas: await run('canvas'), native: await run('native') };
}

async function compare(t, scenario) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: source });
  const { canvas, native } = await page.evaluate(exercise, scenario);
  assert.deepEqual(native.reads, canvas.reads);
  assert.equal(native.results.length, canvas.results.length);
  assert.ok(canvas.results.every((s) => !s.draws && !s.commands));
  if (scenario === 'missing') {
    assert.ok(native.requests > 0);
    assert.ok(native.results.every((s) => !s.draws && !s.commands));
    return;
  }
  const submitted = native.results.slice(1, 5).filter((s) => s.commands > 0 && s.draws > 0);
  assert.ok(submitted.length > 0, JSON.stringify(native.results));
  if (scenario === 'text-run') {
    assert.ok(native.reads.every((width) => Number.isFinite(width) && width > 0));
    assert.ok(new Set(native.reads).size > 1, 'expected distinct text advances');
    assert.ok(native.results[3].commands > 0, 'updated font epoch must still batch');
  }
  if (scenario === 'rect' || scenario === 'offscreen') {
    assert.equal(canvas.results[1].fills, 512);
    for (const frame of native.results.slice(0, -1)) {
      assert.equal(frame.commands, 512, frame.phase);
      assert.equal(frame.draws, 1, frame.phase);
      assert.equal(frame.fills, 0, frame.phase);
      assert.equal(frame.uploads, 0, frame.phase);
      assert.equal(frame.textureWrites, 0, frame.phase);
    }
  }
  if (scenario === 'gl-error' || scenario === 'upload') {
    assert.equal(native.injected, true);
    const [, first, second, failed] = native.results;
    assert.ok(first.commands > 0 && second.commands > 0);
    assert.equal(failed.commands, 0);
    assert.equal(failed.fallbacks, 1);
  }
  if (scenario === 'multi') {
    // At least 1,200 fills and one hundred interleaved erases, in a single
    // ordered submission. Reject bitmap composition and silent 2D fallback.
    for (const frame of native.results.slice(1, 3)) {
      assert.ok(frame.commands >= 1300, JSON.stringify(frame));
      assert.equal(frame.draws, 1);
      assert.equal(frame.fills, 0);
      assert.equal(frame.textureWrites, 0);
    }
    assert.deepEqual(native.reads, [0, 0, 0, 0, 255, 0, 161, 255]);
  }
  if (scenario === 'materialize') {
    assert.ok(native.results[3].commands > 0);
    assert.ok(native.reads[0] < 255, 'rounded alpha corner should be partially transparent');
    assert.deepEqual(native.reads.slice(1), [255, 255, 255]);
  }
  if (scenario === 'mixed')
    assert.deepEqual(native.reads.slice(0, 12), [23, 83, 204, 255, 0, 0, 0, 0, 19, 186, 53, 255]);
}

test('solid overlapping commands submit to WebGL and preserve order and DPR', (t) => compare(t, 'rect'));
test('an OffscreenCanvas root draws 512 commands in one pass with no texture uploads', (t) =>
  compare(t, 'offscreen'));
test('transparent clearRect punches holes in earlier draws in painter order', (t) => compare(t, 'clear'));
test('gradients, raw reads, clip, transformations and native writes see every prior command', (t) =>
  compare(t, 'mixed'));
test('a throwing painter rejects the frame and retrying the same state starts clean', (t) =>
  compare(t, 'failure'));
test('400 independent alpha leaves submit ordered partial rectangles and clears in one draw', (t) =>
  compare(t, 'multi'));
test('400 ordinary rounded labels publish GPU commands with unchanged per-cell hooks', (t) =>
  compare(t, 'labels'));
test('paintTextRun matches paintLabel advances, alignment, pixels and hooks across updates', (t) =>
  compare(t, 'text-run'));
test('mixed alpha and opaque tiles retain exact pixels and paths across raw context access', (t) =>
  compare(t, 'materialize'));
test('a GL error after a successful command frame replays the solid stream exactly once', (t) =>
  compare(t, 'gl-error'));
test('a failing label texture update retains the new pixels and hook order via fallback', (t) =>
  compare(t, 'upload'));
test('missing WebGL2 falls back without losing updates or duplicating hooks', (t) => compare(t, 'missing'));

test('auto preserves reads, writes and antialiased clips on an app-supplied root', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const results = await page.evaluate(() => {
    const { Element, Muser, configure2DBatching } = window.muser;

    function run(mode, offscreen) {
      configure2DBatching(mode);
      const canvas = offscreen ? new OffscreenCanvas(8, 8) : document.createElement('canvas');
      // The application can keep this reference without ever accessing b.ctx.
      const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
      const samples = [];
      const frames = [];
      class Root extends Element {
        render() {
          return (b) => {
            // Exercise the dense path past warm-up, leaving the clip edge untouched.
            for (let i = 0; i < 400; i++) b.rect([3, 3, 2, 2], { fillStyle: '#112233' });
            b.rect([0, 0, 8, 8], { fillStyle: '#00ff00' });
            b.rect([0, 0, 8, 8], { fillStyle: this.props.tick % 2 ? '#ff00ff' : '#ff0000' });
            samples.push([...ctx.getImageData(4, 4, 1, 1).data]);
            ctx.fillStyle = '#0000ff';
            ctx.fillRect(3, 3, 2, 2);
          };
        }
      }
      const root = new Root({ canvas, width: 8, height: 8, pixelRatio: 1, alpha: true });
      const app = new Muser([root]);
      try {
        ctx.beginPath();
        ctx.arc(4, 4, 3.25, 0, 2 * Math.PI);
        ctx.clip();
        for (let tick = 0; tick < 12; tick++) {
          app.render({ tick });
          frames.push(ctx.getImageData(0, 0, 8, 8).data);
        }
        return { samples, frames };
      } finally {
        app.destroy();
      }
    }

    return [false, true].map((offscreen) => {
      const ref = run('canvas', offscreen);
      const auto = run('auto', offscreen);
      const center = (4 * 8 + 4) * 4;
      return {
        samples: auto.samples,
        diffs: auto.frames.map((bytes, i) => bytes.findIndex((v, j) => v !== ref.frames[i][j])),
        center: auto.frames.map((bytes) => [...bytes.slice(center, center + 4)]),
        hasAA: ref.frames[0].some((v, i) => i % 4 === 3 && v > 0 && v < 255),
      };
    });
  });
  // Some OffscreenCanvas backends use a binary clip mask even with a curved path.
  assert.ok(results[0].hasAA, 'the DOM reference must exercise partial clip coverage');
  for (const result of results) {
    assert.deepEqual(
      result.samples,
      Array.from({ length: 12 }, (_, tick) => [255, 0, tick % 2 ? 255 : 0, 255])
    );
    assert.deepEqual(result.center, Array(12).fill([0, 0, 255, 255]));
    assert.deepEqual(result.diffs, Array(12).fill(-1));
  }
});

test('automatic startup waits for sustained updates and retries when the UI recovers', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const actual = await page.evaluate(() => {
    const { Element, Muser } = window.muser;
    let now = 0,
      requests = 0;
    Object.defineProperty(performance, 'now', { value: () => now });
    const get = OffscreenCanvas.prototype.getContext;
    OffscreenCanvas.prototype.getContext = function (type, ...args) {
      if (type === 'webgl2') {
        requests++;
        return null;
      }
      return get.call(this, type, ...args);
    };
    class Board extends Element {
      render() {
        return (b) => {
          const fillStyle = this.props.frame % 2 ? '#f05020' : '#010203';
          for (let i = 0; i < 512; i++) b.rect([i % 32, i >> 5, 1, 1], { fillStyle });
        };
      }
    }
    const app = new Muser([new Board({ width: 32, height: 16, pixelRatio: 1, alpha: true })]);
    let frame = 0;
    for (let i = 0; i < 16; i++) {
      now += 100;
      app.render({ frame: frame++ });
    }
    const slow = requests;
    for (let i = 0; i < 12; i++) {
      now += 10;
      app.render({ frame: frame++ });
    }
    app.destroy();
    return { slow, requests };
  });
  assert.deepEqual(actual, { slow: 0, requests: 1 });
});
