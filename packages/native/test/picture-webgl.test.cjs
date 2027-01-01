const { test } = require('node:test');
const { chromium, fixture } = require('./browser.cjs');

test('component painters submit to the WebGL root and keep Canvas pixels through readback', async (t) => {
  const args = process.env.MOTMOT_ANGLE
    ? ['--enable-gpu', '--use-angle=' + process.env.MOTMOT_ANGLE]
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'];
  const browser = await chromium.launch({ args });
  t.after(() => browser.close());
  const f = await fixture(
    browser,
    "import { configure2DBatching } from 'motmot/core'; window.setMode = configure2DBatching;"
  );
  try {
    await f.page.evaluate(async () => {
      let root, draws, blits;
      // Ignore atlas work and draws into intermediate framebuffers.
      const proto = WebGL2RenderingContext.prototype;
      for (const op of [
        'drawArrays',
        'drawElements',
        'drawArraysInstanced',
        'drawElementsInstanced',
        'blitFramebuffer',
      ]) {
        const invoke = proto[op];
        proto[op] = function (...args) {
          if (this.canvas === root && !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) {
            if (op === 'blitFramebuffer') blits++;
            else draws++;
          }
          return invoke.apply(this, args);
        };
      }
      async function run(pixelRatio, reference) {
        const direct = !!reference;
        setMode(direct ? 'direct' : 'canvas');
        root = document.body.appendChild(document.createElement('canvas'));
        const app = M.createApp(root, { width: 360, height: 26, pixelRatio, painterBatching: direct });
        const states = [],
          frames = [];
        const Cell = M.component('canvas', ({ signal }) => {
          const state = signal(0);
          states.push(state);
          return ({ ctx }) => {
            const n = state.value;
            ctx.fillStyle = n % 2 ? '#92541d' : '#263238';
            ctx.fillRect(0, 0, 28, 24);
            ctx.font = '400 12px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';
            ctx.fillText(String(n), 14, 12);
            if (n === 3) {
              if (ctx.getImageData(4, 4, 1, 1).data[0] !== 0x92 || ctx.getTransform().a !== pixelRatio)
                throw Error('Readback lost local pixels or scale');
              ctx.clearRect(0, 0, 8, 8);
            }
          };
        });
        const row = M.row(
          { style: { height: 26, gap: 2 } },
          ...Array.from({ length: 12 }, (_, key) => Cell({ key, width: 28, height: 24 }))
        );
        const copy = document.createElement('canvas');
        copy.width = 360 * pixelRatio;
        copy.height = 26 * pixelRatio;
        const ctx = copy.getContext('2d', { willReadFrequently: true });
        for (const step of ['mount', 'single', 'all', 'readback', 'after']) {
          draws = blits = 0;
          if (step === 'mount') app.render(M.column({ style: { height: 26 } }, row));
          else if (step === 'all') states.forEach((s) => s.value++);
          else states[5].value++;
          await app.flush();
          const phase = 'DPR ' + pixelRatio + ' ' + step;
          if (direct && frames.length < 3 && (!draws || blits))
            throw Error(phase + ' root draws=' + draws + ', blits=' + blits);
          if (root.width !== copy.width || root.height !== copy.height) throw Error(phase + ' backing size');
          ctx.clearRect(0, 0, copy.width, copy.height);
          ctx.drawImage(root, 0, 0);
          const bytes = ctx.getImageData(0, 0, copy.width, copy.height).data;
          const anchor = 4 * (copy.width * 4 + 150 * pixelRatio + 4);
          const red = step === 'readback' ? 0 : step === 'single' ? 0x92 : 0x26;
          if (bytes[anchor] !== red || bytes[anchor + 3] !== (red ? 255 : 0))
            throw Error(phase + ' stale pixels');
          if (direct) {
            const expected = reference[frames.length];
            const i = bytes.findIndex((v, j) => v !== expected[j]);
            if (i !== -1) throw Error(phase + ' RGBA byte ' + i + ': ' + bytes[i] + ' vs ' + expected[i]);
          }
          frames.push(bytes);
        }
        app.unmount();
        root.remove();
        return frames;
      }
      for (const ratio of [1, 1.5, 2]) await run(ratio, await run(ratio));
    });
  } finally {
    await f.close();
  }
});
