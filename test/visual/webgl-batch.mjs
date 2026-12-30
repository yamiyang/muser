// Exercise the public 2D API in a real browser. Capture both the exact backing
// pixels and hook order. A renderer silently using Canvas cannot pass the dense case.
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
  const { Element, Muser, configure2DBatching, get2DBatchStats, useElement, pickAt } = window.muser;
  let gl,
    requests = 0,
    draws = 0,
    instances = 0;
  const get = OffscreenCanvas.prototype.getContext;
  OffscreenCanvas.prototype.getContext = function (name, ...args) {
    if (name !== 'webgl2') return get.call(this, name, ...args);
    requests++;
    if (scenario === 'missing') return null;
    return (gl = get.call(this, name, ...args));
  };
  for (const method of ['drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method] = function (...args) {
      draws++;
      instances += args.at(-1);
      return draw.apply(this, args);
    };
  }
  // Digest the full RGBA readback in the browser to keep the test transport small.
  async function digest(buffer) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    return Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  // Mutable surfaces exercise both parent-driven props and leaf state. Moving
  // the same sources must not reuse stale positions or pixels.
  async function flat(mode) {
    configure2DBatching(mode);
    const canvas = document.createElement('canvas');
    const frames = [],
      submissions = [];
    const opaque = scenario === 'opaque';
    const options = opaque ? {} : { alpha: true };
    let paints = 0;
    class Mark extends Element {
      state = { tick: 0 };
      render() {
        return (b) => {
          paints++;
          const ink = (this.props.n + this.state.tick) % 2 ? '#58e390' : '#11ddfc';
          if (opaque) {
            if (this.props.n % 3) b.rect([0, 0, 16, 12], { fillStyle: ink });
            else b.circleRect([0, 0, 16, 12, 3], { fillStyle: ink });
            return;
          }
          b.rect([0, 0, 16, 12], { fillStyle: ink, globalAlpha: 0.4 });
          b.circle([8, 6, (this.props.n % 4) + 2], { fillStyle: '#152966' });
        };
      }
    }
    class Sheet extends Element {
      render() {
        return () => {
          const { salt, overlap, dy } = this.props;
          for (let i = 0; i < 384; i++) {
            useElement(Mark, { key: String(i), width: 16, height: 12, ...options })({
              n: i + salt,
            }).paste({
              x: overlap && i === 1 ? 7 : (i % 24) * 18,
              y: Math.floor(i / 24) * 14 + dy,
            });
          }
        };
      }
    }
    const sheet = new Sheet({ canvas, width: 432, height: 224, ...options, pixelRatio: 1 });
    const app = new Muser([sheet]);
    async function frame(phase, commit) {
      const before = instances;
      await commit();
      submissions.push(instances - before);
      const pixels = await digest(canvas.getContext('2d').getImageData(0, 0, 432, 224).data);
      frames.push({ phase, paints, pixels, key: pickAt(sheet, 8, 7).target.config.key });
    }
    const render = (phase, salt, dy = 0, overlap = false) =>
      frame(phase, () => app.render({ salt, dy, overlap }));
    const patch = (phase, tick, count = 384) =>
      frame(phase, async () => {
        const writes = Object.values(sheet.childMap)
          .slice(0, count)
          .map((cell) => cell.setState({ tick }));
        if (app.flush() !== count) throw Error('lost direct update');
        await Promise.all(writes);
      });
    await render('initial', 0);
    if (opaque) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f9e844';
      ctx.fillRect(16, 0, 2, 12);
      await patch('direct fill changes', 1);
      await patch('isolated change', 2, 1);
      await patch('second dense edit', 3);
    } else {
      await render('changed surface pixels', 1);
      await render('overlapping surfaces', 2, 0, true);
      await render('partially clipped', 2, -1);
      await render('fractional', 2, 0.5);
      await render('restored surfaces', 3);
    }
    const batches = get2DBatchStats(canvas).batches;
    app.destroy();
    return { frames, submissions, batches, draws };
  }
  if (scenario === 'flat' || scenario === 'opaque')
    return { reference: await flat('canvas'), result: await flat('webgl') };
  async function run(mode) {
    configure2DBatching(mode);
    const canvas = document.createElement('canvas');
    const rows = 40,
      cols = 60,
      total = rows * cols;
    const width = cols * 30,
      height = rows * 26;
    const cells = [],
      frames = [],
      trace = [];
    let mounts = 0,
      destroyed = 0,
      updates = 0,
      interrupt = -1,
      followUp;
    class Cell extends Element {
      state = { value: 0 };
      created() {
        this.id = this.props.id;
        cells[this.id] = this;
        mounts++;
        trace.push('create', this.id);
      }
      beforeRender() {
        trace.push('before', this.id);
      }
      rendered() {
        trace.push('mount', this.id);
      }
      updated() {
        updates++;
        trace.push('update', this.id);
        if (this.id === 0 && this.state.value === 19) followUp = this.setState({ value: 20 });
      }
      destroyed() {
        destroyed++;
        trace.push('destroy', this.id);
      }
      render() {
        return (b) => {
          const n = this.id + this.state.value + this.props.salt;
          trace.push('paint', this.id, n);
          b.circleRect([0, 0, 28, 24, 3], { fillStyle: n % 2 ? '#3165df' : '#253750' });
          if (this.id === interrupt) throw Error('interrupted tile');
          b.text(String(n % 100).padStart(2, '0'), [14, 12], {
            font: '400 12pr monospace',
            fillStyle: '#ffffff',
            textBaseline: 'middle',
            textAlign: 'center',
          });
        };
      }
    }
    class Replacement extends Cell {}
    class Row extends Element {
      render() {
        return () => {
          const { row, salt, replace } = this.props;
          for (let i = 0; i < cols; i++) {
            const id = row * cols + i;
            useElement(replace && id === 0 ? Replacement : Cell, {
              key: String(i),
              width: 28,
              height: 24,
              alpha: true,
            })({ id, salt }).paste({ x: 30 * i });
          }
        };
      }
    }
    class Board extends Element {
      render() {
        return () => {
          const { reverse, hide, overlap, replace, salt = 0 } = this.props;
          for (let slot = 0; slot < rows; slot++) {
            const row = reverse ? rows - 1 - slot : slot;
            const y = hide && row === 0 ? -26 : overlap && slot === 1 ? 7 : 26 * slot;
            useElement(Row, { key: String(row), width, height: 26, alpha: true })({
              row,
              salt,
              replace,
            }).paste({ y });
          }
        };
      }
    }
    const board = new Board({ width, height, canvas, pixelRatio: 1, alpha: true });
    const app = new Muser([board]);
    async function capture(phase) {
      const ctx = canvas.getContext('2d');
      const { width, height } = canvas;
      const pixels = await digest(ctx.getImageData(0, 0, width, height).data);
      const hooks = await digest(new TextEncoder().encode(trace.join(',')));
      trace.length = 0;
      const hits = [10, 36].map((y) => pickAt(board, 14, y)?.target.id);
      frames.push({ phase, width, height, pixels, hooks, hits, mounts, updates, destroyed });
    }
    function enqueue(value, count = total) {
      return cells.slice(0, count).map((cell) => cell.setState({ value }));
    }
    async function edit(value, count) {
      const writes = enqueue(value, count);
      const copied = app.flush();
      await Promise.all(writes);
      return copied;
    }
    app.render();
    await capture('mount');
    for (let i = 1; i <= 4; i++) await edit(i);
    const before = { draws, instances, updates };
    const direct = await edit(5);
    const dense = {
      draws: draws - before.draws,
      instances: instances - before.instances,
      updates: updates - before.updates,
      direct,
    };
    const batches = get2DBatchStats(canvas)?.batches ?? 0;
    await capture('dense');

    if (scenario === 'tree') {
      await edit(6, 1);
      await capture('one');
      await edit(7, 240);
      await capture('sparse');
      await edit(8);
      await capture('dense again');
      const pending = cells[0].setState({ value: 9 });
      const final = cells[0].setState({ value: 10 });
      app.flush();
      await Promise.all([pending, final]);
      await capture('two writes');
      await edit(10, 1);
      await capture('unchanged');
      const writes = enqueue(19);
      app.flush();
      if (!followUp || followUp === writes[0] || app.flush() !== 1)
        throw Error('the reentrant write must get its own commit');
      await Promise.all([...writes, followUp]);
      await capture('hook writes again');
      app.render({ salt: 12, reverse: true });
      await capture('reordered');
      app.render({ salt: 12, reverse: true });
      await capture('same props');
      app.render({ salt: 12, reverse: false, hide: true });
      await edit(11);
      await capture('offscreen update');
      app.render({ salt: 12, hide: false, overlap: true });
      await edit(12);
      await capture('overlap');
      const old = cells[0];
      app.render({ salt: 12, overlap: false, replace: true });
      if (!old.disposed || old === cells[0]) throw Error('key replacement retained a stale instance');
      await old.setState({ value: 1000 });
      await edit(13);
      await capture('replacement');
      board.resize(width, height, 2);
      await edit(14);
      await capture('DPR 2');
      board.resize(width - 7, height - 9, 1.25);
      await edit(15);
      await capture('fractional placement and clipping');
      board.resize(width, height, 1);
      await edit(16);
      await capture('restored');
    }
    if (scenario === 'failure') {
      interrupt = 1277;
      const writes = Promise.allSettled(enqueue(6));
      let error;
      try {
        app.flush();
      } catch (e) {
        error = e.message;
      }
      if (error !== 'interrupted tile' || !(await writes).every((w) => w.reason?.message === error))
        throw Error('a failed paint must reject the complete batch');
      await capture('interrupted');
      interrupt = -1;
      await edit(6);
      await capture('retry same values');
      await edit(7);
      await capture('subsequent frame');
    }
    if (scenario === 'lost' && mode === 'webgl') {
      const extension = gl.getExtension('WEBGL_lose_context');
      const lost = new Promise((resolve) =>
        gl.canvas.addEventListener('webglcontextlost', resolve, { once: true })
      );
      extension.loseContext();
      await lost;
    }
    let rejected = false;
    if (scenario === 'upload' && mode === 'webgl') {
      gl.bufferSubData = () => {
        rejected = true;
        throw Error('upload failed');
      };
    }
    const warm = scenario === 'silent' && mode === 'webgl' && get2DBatchStats(canvas);
    if (warm) {
      // All 100 possible label/color combinations are already in the atlas.
      // Bad offsets set INVALID_VALUE without throwing. Reusing the old vertex
      // buffer would draw the previous frame's labels at the same positions.
      const upload = gl.bufferSubData.bind(gl);
      gl.bufferSubData = (target, _offset, ...args) => {
        upload(target, -1, ...args);
        rejected = true;
      };
    }
    const checkpoint = draws;
    await edit(17);
    if (scenario === 'upload' && mode === 'webgl' && !rejected) throw Error('upload was never attempted');
    const finalStats = get2DBatchStats(canvas);
    await capture('final dense');
    if (scenario === 'tree') {
      const row = board.childMap['0'].canvas;
      const top = async (c) => digest(c.getContext('2d').getImageData(0, 0, width, 26).data);
      if ((await top(row)) !== (await top(canvas))) throw Error('stale intermediate canvas');
    }
    const queued = cells[0].setState({ value: 18 });
    app.destroy();
    app.destroy();
    await queued;
    await capture('destroy pending');
    return {
      frames,
      dense,
      batches,
      draws,
      requests,
      lastDraws: draws - checkpoint,
      warm,
      rejected,
      finalStats,
    };
  }
  return { reference: await run('canvas'), result: await run('webgl') };
}

async function compare(t, scenario) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('http://localhost/', (route) => route.fulfill({ body: '<!DOCTYPE html>' }));
  await page.goto('http://localhost/');
  await page.addScriptTag({ content: source });
  const { reference, result } = await page.evaluate(exercise, scenario);
  assert.equal(reference.draws, 0);
  assert.equal(reference.batches, 0);
  if (scenario === 'silent') {
    assert.ok(result.rejected, 'the invalid upload must return without throwing');
    assert.ok(result.warm.batches > 0 && result.warm.uploads > 0);
    assert.equal(result.finalStats.uploads, result.warm.uploads, 'no textures uploaded on the warm frame');
    assert.notEqual(reference.frames[1].pixels, reference.frames[2].pixels, 'labels must actually change');
  }
  assert.equal(result.frames.length, reference.frames.length);
  result.frames.forEach((frame, i) => assert.deepEqual(frame, reference.frames[i], frame.phase));
  if (scenario === 'silent') {
    assert.equal(result.finalStats.batches, result.warm.batches);
    assert.equal(result.finalStats.fallbacks, result.warm.fallbacks + 1);
  }
  if (scenario === 'opaque') {
    assert.equal(result.submissions[1], 384);
    assert.equal(result.submissions[3], 384);
    return;
  }
  if (scenario === 'flat') {
    assert.equal(result.submissions[1], 384);
    assert.equal(result.submissions[2], 0);
    assert.equal(result.submissions[4], 0);
    assert.equal(result.submissions[5], 384);
    assert.equal(result.frames[2].key, '1');
    return;
  }
  const { updates, direct, draws, instances } = result.dense;
  assert.equal(updates, 2400);
  assert.equal(direct, 2400);
  assert.ok(result.requests > 0);
  if (scenario === 'missing') {
    assert.equal(result.draws, 0);
    assert.equal(result.batches, 0);
  } else {
    assert.ok(result.batches > 0);
    assert.ok(draws > 0);
    assert.equal(instances, 2400);
  }
  if (scenario === 'lost' || scenario === 'upload') assert.equal(result.lastDraws, 0);
  const last = result.frames.at(-1);
  assert.equal(last.mounts, last.destroyed);
  assert.equal(last.pixels, result.frames.at(-2).pixels);
  return result.frames;
}

test('nested 2D updates batch on WebGL2 and preserve pixels, picking and lifecycle', async (t) => {
  const frames = await compare(t, 'tree');
  const phase = (key) => frames.find((f) => f.phase === key);
  assert.deepEqual(phase('offscreen update').hits, [undefined, 60]);
  assert.deepEqual(phase('overlap').hits, [60, undefined]);
  assert.deepEqual(phase('reordered').hits, [2340, 2280]);
  assert.equal(phase('unchanged').updates, phase('two writes').updates);
  assert.equal(phase('hook writes again').updates, phase('unchanged').updates + 2401);
  assert.equal(phase('same props').updates, phase('reordered').updates);
  assert.equal(phase('replacement').destroyed, 1);
  assert.equal(phase('DPR 2').width, 3600);
});

test('a failed painter cannot publish a partial batch or strand pending state', async (t) => {
  const frames = await compare(t, 'failure');
  assert.equal(frames[1].pixels, frames[2].pixels);
  assert.notEqual(frames[2].pixels, frames[3].pixels);
});

test('props-driven 2D surfaces batch while overlap, clipping and fractional copies stay exact', async (t) => {
  await compare(t, 'flat');
});

test('opaque direct updates batch ordinary rectangles and preserve untouched gaps', async (t) => {
  await compare(t, 'opaque');
});

test('unavailable WebGL2 retains working Canvas pixels and hooks', async (t) => {
  await compare(t, 'missing');
});

test('a rejected geometry upload falls back without re-running application code', async (t) => {
  await compare(t, 'upload');
});

test('a silent WebGL error on a warm atlas cannot publish stale labels', async (t) => {
  await compare(t, 'silent');
});

test('losing the WebGL context preserves the next 2D update and teardown', { timeout: 30000 }, async (t) => {
  await compare(t, 'lost');
});

// Exercise the unconfigured path in a worker as well as a normal DOM root.
// The small cell collection mixes cached labels with custom brush shapes.
test('auto in an OffscreenCanvas worker stays lazy, keeps identical pixels and survives burst changes', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const result = await page.evaluate(async (code) => {
    function task() {
      const { Element, Muser, useElement, configure2DBatching, get2DBatchStats } = self.muser;
      let contexts = 0;
      const get = OffscreenCanvas.prototype.getContext;
      OffscreenCanvas.prototype.getContext = function (type, ...args) {
        if (type === 'webgl2') contexts++;
        return get.call(this, type, ...args);
      };
      class Item extends Element {
        state = { n: 0 };
        render() {
          return (b) => {
            const n = this.state.n;
            if (this.props.index === 0) b.circle([7, 7, 5], { fillStyle: n % 2 ? '#889955' : '#441177' });
            else
              b.text(String(n % 3), [8, 8], {
                font: '11px monospace',
                fillStyle: '#012678',
                textAlign: 'center',
                textBaseline: 'middle',
              });
          };
        }
      }
      class Wall extends Element {
        render() {
          return () => {
            for (let i = 0; i < 400; i++)
              useElement(Item, { key: String(i), width: 16, height: 16, alpha: true })({ index: i }).paste({
                x: (i % 20) * 16,
                y: Math.floor(i / 20) * 16,
              });
          };
        }
      }
      function run(direct) {
        const canvas = new OffscreenCanvas(320, 320);
        const root = new Wall({ canvas, width: 320, height: 320, direct, alpha: true, pixelRatio: 1 });
        const app = new Muser([root]);
        app.render();
        const mount = contexts;
        const frames = [];
        const snapshots = [];
        for (let i = 1; i <= 14; i++) {
          const items = Object.values(root.childMap);
          for (const item of i === 11 ? items.slice(0, 1) : items) void item.setState({ n: i });
          app.flush();
          snapshots.push(get2DBatchStats(canvas));
          frames.push(canvas.getContext('2d').getImageData(0, 0, 320, 320).data);
        }
        app.destroy();
        return { frames, snapshots, mount };
      }
      const auto = run(true);
      const requests = contexts;
      // Simulate a GPU busy with a second canvas. Keep the real validation
      // and draw calls, including on software-only CI workers.
      OffscreenCanvas.prototype.getContext = function (type, ...args) {
        if (type !== 'webgl2') return get.call(this, type, ...args);
        const gl = get.call(this, type, { ...args[0], failIfMajorPerformanceCaveat: false });
        const extension = gl.getExtension.bind(gl);
        gl.getExtension = (name) => (name === 'WEBGL_debug_renderer_info' ? null : extension(name));
        const check = gl.getError.bind(gl);
        gl.getError = () => {
          const start = performance.now();
          while (performance.now() - start < 10) {
            /* simulate synchronous GPU wait */
          }
          return check();
        };
        return gl;
      };
      const busy = run(true);
      configure2DBatching('canvas');
      const ref = run(false);
      const diffs = auto.frames.map((a, i) => a.findIndex((x, j) => x !== ref.frames[i][j]));
      const busyDiffs = busy.frames.map((a, i) => a.findIndex((x, j) => x !== ref.frames[i][j]));
      self.postMessage({
        diffs,
        busyDiffs,
        final: busy.snapshots.at(-1),
        mount: auto.mount,
        requests,
        batches: auto.snapshots.map((s) => s.batches),
      });
    }
    const url = URL.createObjectURL(
      new Blob([code, ';(' + task.toString() + ')()'], { type: 'text/javascript' })
    );
    const worker = new Worker(url);
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => reject(Error(e.message));
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  }, source);
  assert.deepEqual(result.diffs, Array(14).fill(-1));
  assert.deepEqual(result.busyDiffs, result.diffs);
  assert.equal(result.final.batches, 3);
  assert.equal(result.final.backoffs, 1);
  assert.equal(result.final.fallbacks, 0);
  assert.equal(result.mount, 0);
  assert.equal(result.requests, 1);
  assert.equal(result.batches[10], result.batches[9]);
  if (process.env.MUSER_ANGLE === 'metal') assert.ok(result.batches.at(-1) > 0);
  if (!process.env.MUSER_ANGLE) assert.equal(result.batches.at(-1), 0);
});
