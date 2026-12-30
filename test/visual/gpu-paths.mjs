import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, source;
before(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../../src/', import.meta.url)),
      contents: "export * from './index'; export { preparePath } from './render/paths';",
    },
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

test('nonzero sweep matches Canvas on crossings, repeated edges and reversed contours', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const accepted = await page.evaluate(() => {
    const { preparePath } = globalThis.muser;
    const a = new OffscreenCanvas(64, 64).getContext('2d');
    const b = new OffscreenCanvas(64, 64).getContext('2d');
    let state = 731;
    const next = () => ((state = (state * 48271) % 2147483647) % 14) * 4 + 4;
    const id = (v) => v;
    const style = { fillStyle: '#203cff' };
    let count = 0,
      stroked = 0;
    for (let i = 0; i < 256; i++) {
      const start = next();
      const points = [[start, next()]];
      // Zigzag back across earlier spans, deliberately allowing zero-length
      // edges and retracing. Close the contour with two orthogonal edges.
      for (let k = 0; k < 9; k++) {
        const x = next();
        points.push([x, points.at(-1)[1]], [x, next()]);
      }
      points.push([start, points.at(-1)[1]]);
      if (i % 2) points.reverse();
      if (i % 3 === 0) points.push(...points);
      const paint = i < 128 ? style : { ...style, lineWidth: 2 + (i % 4) * 2, strokeStyle: '#891' };
      const path = preparePath('poly', points, paint, id, id);
      if (!path) continue;
      a.clearRect(0, 0, 64, 64);
      b.clearRect(0, 0, 64, 64);
      a.beginPath();
      a.moveTo(...points[0]);
      for (const p of points.slice(1)) a.lineTo(...p);
      a.closePath();
      a.fillStyle = style.fillStyle;
      a.fill();
      if (paint.strokeStyle) {
        stroked++;
        a.strokeStyle = paint.strokeStyle;
        a.lineWidth = paint.lineWidth;
        a.stroke();
      } else count++;
      for (const [x, y, w, h, color] of path.spans) {
        b.fillStyle = color;
        b.fillRect(x, y, w, h);
      }
      const ref = a.getImageData(0, 0, 64, 64).data;
      const offset = b.getImageData(0, 0, 64, 64).data.findIndex((v, j) => v !== ref[j]);
      if (offset !== -1) throw Error('contour ' + i + ' diverges at byte ' + offset);
    }
    return { count, stroked };
  });
  assert.ok(accepted.count >= 120, 'exercise real geometry, not only rejection');
  assert.ok(accepted.stroked >= 15, 'exercise intersecting miter joins');
});

test('unsafe geometry and observable getters are left to the Canvas painter', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const rejected = await page.evaluate(() => {
    const { preparePath } = globalThis.muser;
    const id = (v) => v;
    const points = [
      [0, 0],
      [5, 0],
      [5, 5],
      [0, 5],
    ];
    const style = { fillStyle: '#124' };
    const strokeStyle = '#ecd';
    const getter = () => {
      throw Error('path eligibility invoked a getter');
    };
    const cases = [
      [
        'poly',
        [
          [0, 0],
          [5, 0],
          [5, 5],
        ],
        style,
      ],
      [
        'poly',
        [
          [0, 0],
          [5, 0],
          [5, 1.5],
          [0, 1.5],
        ],
        style,
      ],
      ['poly', Array(1000).fill([3, 3]), style],
      ['poly', points, { ...style, globalAlpha: 0.5 }],
      ['poly', points, { fillStyle: 'rgba(10,20,30,0.7)' }],
      ['poly', points, Object.defineProperty({}, 'fillStyle', { enumerable: true, get: getter })],
      ['poly', [Object.defineProperty([0, 0], '0', { get: getter }), ...points.slice(1)], style],
      ['lines', [[1, 1, 5, 1]], { strokeStyle }],
      ['lines', [[1, 1, 5, 1]], { strokeStyle, lineWidth: 2, lineCap: 'round' }],
      [
        'lines',
        [
          [1, 1, 5, 1],
          [2, 2, 2, NaN],
        ],
        { strokeStyle, lineWidth: 2 },
      ],
    ];
    return cases.map(([kind, coords, paint]) => !preparePath(kind, coords, paint, id, id));
  });
  assert.ok(rejected.every(Boolean), JSON.stringify(rejected));
});

// This function runs unmodified on both Window and DedicatedWorkerGlobalScope.
async function exercise() {
  const { Element, Muser, configure2DBatching, get2DBatchStats } = globalThis.muser;
  const reference = [];
  let draws = 0,
    paints = 0;
  for (const key of ['drawArraysInstanced', 'drawElementsInstanced', 'drawArrays', 'drawElements']) {
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto[key];
    proto[key] = function (...args) {
      draws++;
      return draw.apply(this, args);
    };
  }
  for (const key of ['stroke', 'fill', 'fillRect']) {
    const proto = OffscreenCanvasRenderingContext2D.prototype;
    const paint = proto[key];
    proto[key] = function (...args) {
      paints++;
      return paint.apply(this, args);
    };
  }
  async function run(mode, ratio) {
    configure2DBatching(mode);
    const hooks = [],
      samples = [],
      frames = [];
    class Board extends Element {
      state = { step: 0 };
      created() {
        hooks.push('created');
      }
      rendered() {
        hooks.push('mounted');
      }
      updated() {
        hooks.push('updated ' + this.state.step);
      }
      destroyed() {
        hooks.push('destroyed');
      }
      render() {
        return (b) => {
          const step = this.state.step;
          hooks.push('paint ' + step);
          if (step === 3 && ratio === 1) {
            // clearRect on a later frame must preserve the last line path.
            b.clearRect([1, 1, 5, 5]);
            samples.push(b.ctx.isPointInStroke(7 * ratio, 9 * ratio));
            return;
          }
          for (let i = 0; i < 64; i++) {
            const x = 3 + (i % 8) * 28;
            const y = 3 + Math.floor(i / 8) * 28;
            const points = [
              [x, y],
              [x + 18, y],
              [x + 18, y + 8],
              [x + 7, y + 8],
              [x + 7, y + 18],
              [x, y + 18],
            ];
            if (i % 2) points.reverse();
            const style = {
              fillStyle: (step + i) % 2 ? '#3791ee' : '#20b',
              strokeStyle: '#feac19',
              lineWidth: 2,
            };
            b.poly(points, style);
            points[0][0] = 0;
            style.fillStyle = '#123456';
            b.line([x + 1, y + 4, x + 21, y + 4], { strokeStyle: '#222', lineWidth: 2 });
            b.lines(
              [
                [x + 10, y + 18, x + 10, y + 2],
                [x + 21, y + 16, x + 5, y + 16],
              ],
              {
                strokeStyle: '#14eb99',
                lineWidth: 2,
                lineCap: 'square',
              }
            );
            b.line([x + 1, y + 12 + 0.5 / ratio, x + 19, y + 12 + 0.5 / ratio], { strokeStyle: '#300' });
          }
          const last = [
            [4, 9, 20, 9],
            [20, 9, 20, 17],
          ];
          b.lines(last, { lineWidth: 2, strokeStyle: '#f00' });
          last[0][1] = 40;
          b.clearRect([16, 9, 3, 4]);
          if (step === 3 && ratio === 2) {
            // A mixed prefix must materialize without rereading mutable
            // points. The diagonal, gradient and accessor must retain AA.
            const p = [
              [5, 5],
              [15, 5],
              [15, 22],
              [5, 22],
            ];
            b.poly(p, { fillStyle: '#ff1088' });
            p[0][0] = 400;
            samples.push(b.ctx.isPointInPath(6 * ratio, 6 * ratio));
            samples.push(...b.ctx.getImageData(8 * ratio, 8 * ratio, 1, 1).data);
          }
          if (step === 1) {
            const gradient = new OffscreenCanvas(1, 1).getContext('2d').createLinearGradient(0, 0, 81, 70);
            gradient.addColorStop(0, '#aa1523');
            gradient.addColorStop(1, '#264acc');
            b.poly(
              [
                [4, 6],
                [31, 52],
                [82, 19],
              ],
              { fillStyle: gradient }
            );
            b.line([2, 12, 90, 12], { strokeStyle: '#45e' });
            b.lines([[5, 9, 3, 25]], {
              get strokeStyle() {
                hooks.push('style getter');
                return '#354';
              },
            });
          }
        };
      }
    }
    const board = new Board({ alpha: true, width: 224, height: 224, pixelRatio: ratio });
    const app = new Muser([board]);
    // Observe the private surface without triggering the public escape
    // barrier. Only the deliberate b.ctx calls above should expose it.
    const canvas = board.view.canvas;
    try {
      for (let step = 0; step <= 3; step++) {
        const before = get2DBatchStats(canvas);
        const start = draws,
          startPaints = paints;
        if (step === 0) app.render();
        else {
          const pending = board.setState({ step });
          app.flush();
          await pending;
        }
        const current = get2DBatchStats(canvas);
        frames.push({
          paths: current.paths - before.paths,
          commands: current.commands - before.commands,
          draws: draws - start,
          paints: paints - startPaints,
        });
        const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        if (mode === 'canvas') reference[step] = rgba;
        else {
          const offset = rgba.findIndex((v, i) => v !== reference[step][i]);
          if (offset >= 0) throw Error('DPR ' + ratio + ' step ' + step + ' RGBA byte ' + offset);
        }
      }
    } finally {
      app.destroy();
    }
    return { frames, hooks, samples };
  }
  const output = [];
  for (const ratio of [1, 2]) output.push([await run('canvas', ratio), await run('native', ratio)]);
  return output;
}

for (const worker of [false, true]) {
  test(
    'ordered polygon and stroke batches preserve pixels, hooks and paths on ' +
      (worker ? 'Worker' : 'Window'),
    async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());
      await page.addScriptTag({ content: source });
      const results = worker
        ? await page.evaluate(async (script) => {
            const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
            const task = new Worker(url);
            try {
              return await new Promise((resolve, reject) => {
                task.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data));
                task.onerror = (e) => reject(Error(e.message));
              });
            } finally {
              task.terminate();
              URL.revokeObjectURL(url);
            }
          }, source + '\n(' + exercise + ')().then(data => postMessage(data), e => postMessage({error: String(e)}))')
        : await page.evaluate(exercise);
      for (const [index, [canvas, native]] of results.entries()) {
        assert.deepEqual(native.hooks, canvas.hooks);
        assert.deepEqual(native.samples, canvas.samples);
        assert.deepEqual(native.samples, index === 0 ? [true] : [true, 255, 16, 136, 255]);
        assert.ok(canvas.frames.every((frame) => frame.paths === 0 && frame.draws === 0));
        for (const i of [0, 2]) {
          const frame = native.frames[i];
          assert.equal(frame.paths, 257, JSON.stringify(frame));
          assert.ok(frame.commands >= 257);
          assert.equal(frame.draws, 1);
          assert.equal(frame.paints, 0);
        }
      }
    }
  );
}

test('private child paths stay local through direct edits, clipping and failed GL submissions', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: source });
  const results = await page.evaluate(async () => {
    const { Element, Muser, useElement, configure2DBatching, get2DBatchStats } = globalThis.muser;
    const reference = [];
    const original = WebGL2RenderingContext.prototype.getError;
    let armed = false;
    WebGL2RenderingContext.prototype.getError = function () {
      if (!armed) return original.call(this);
      armed = false;
      return this.INVALID_OPERATION;
    };
    async function render(mode) {
      configure2DBatching(mode);
      const hooks = [],
        frames = [];
      class Cell extends Element {
        state = { tick: 0 };
        updated() {
          hooks.push(this.props.id, this.state.tick);
        }
        destroyed() {
          hooks.push('destroy', this.props.id);
        }
        render() {
          return (b) => {
            const tick = this.state.tick;
            const id = this.props.id;
            if (id % 2) b.rect([0, 0, 24, 20], { fillStyle: '#1ab' });
            b.line([3, 15, 21, 15], { strokeStyle: '#d22', lineWidth: 2 });
            // The first span fits, the second would escape into another cell.
            const right = tick === 2 && id === 22 ? 35 : 19;
            b.poly(
              [
                [2, 2],
                [8, 2],
                [8, 6],
                [right, 6],
                [right, 12],
                [2, 12],
              ],
              {
                fillStyle: (tick + id) % 2 ? '#ff20d4' : '#323afb',
              }
            );
          };
        }
      }
      class Stage extends Element {
        render() {
          return () => {
            for (let id = 0; id < 100; id++) {
              useElement(Cell, { key: String(id), width: 24, height: 20, alpha: id % 2 === 0 })({ id }).paste(
                { x: (id % 10) * 26, y: Math.floor(id / 10) * 22 }
              );
            }
          };
        }
      }
      const canvas = new OffscreenCanvas(260, 220);
      const readback = new OffscreenCanvas(260, 220).getContext('2d');
      const root = new Stage({ canvas, width: 260, height: 220, pixelRatio: 1, alpha: true });
      const app = new Muser([root]);
      try {
        app.render();
        for (let tick = 1; tick <= 4; tick++) {
          const previous = get2DBatchStats(canvas);
          const pending = Object.values(root.childMap).map((cell) => cell.setState({ tick }));
          armed = tick === 3 && mode === 'native';
          const direct = app.flush();
          await Promise.all(pending);
          const { paths, draws, fallbacks } = get2DBatchStats(canvas);
          frames.push({
            direct,
            paths: paths - previous.paths,
            draws: draws - previous.draws,
            fallbacks: fallbacks - previous.fallbacks,
          });
          readback.clearRect(0, 0, 260, 220);
          readback.drawImage(canvas, 0, 0);
          const pixels = readback.getImageData(0, 0, 260, 220).data;
          if (mode === 'canvas') reference[tick] = pixels;
          else {
            const diff = pixels.findIndex((v, i) => v !== reference[tick][i]);
            if (diff >= 0) throw Error('child update ' + tick + ' byte ' + diff);
          }
          if (tick === 3) {
            const ctx = root.childMap['0'].context;
            if (!ctx.isPointInPath(4, 4) || ctx.isPointInPath(13, 4)) throw Error('lost child contour');
            const parent = root.context;
            if (parent.isPointInPath(4, 4) || parent.isPointInPath(238, 202))
              throw Error('path leaked to parent');
            const actual = parent.getImageData(0, 0, 260, 220).data;
            if (actual.some((v, i) => v !== pixels[i])) throw Error('stale root after context exposure');
          }
        }
      } finally {
        app.destroy();
      }
      return { frames, hooks };
    }
    return [await render('canvas'), await render('native'), await render('direct')];
  });
  const [canvas, native, direct] = results;
  assert.deepEqual(native.hooks, canvas.hooks);
  assert.deepEqual(direct.hooks, canvas.hooks);
  assert.equal(direct.frames[0].paths, 200);
  assert.deepEqual(native.frames[0], { direct: 100, paths: 200, draws: 1, fallbacks: 0 });
  assert.equal(native.frames[2].fallbacks, 1);
  assert.equal(native.frames[2].paths, 0);
});
