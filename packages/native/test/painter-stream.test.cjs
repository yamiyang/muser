const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');

test('reused painter commands expose only the current frame, even during a native call', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const f = await fixture(browser);
  try {
    const outcome = await f.page.evaluate(async () => {
      function mount(painterBatching) {
        const canvas = document.createElement('canvas');
        const app = M.createApp(canvas, {
          width: 120,
          height: 24,
          pixelRatio: 1,
          painterBatching,
        });
        const frame = M.signal(0);
        const calls = [0, 0, 0, 0];
        const seen = [];
        const Tile = M.component('canvas', () => ({ ctx, width, height, props: { id } }) => {
          calls[id]++;
          const n = frame.value;
          ctx.fillStyle = '#abc';
          if (n === 1 || n === 3) {
            ctx.beginPath();
            ctx.moveTo(3, 0);
            ctx.arcTo(width, 0, width, height, 3);
            ctx.arcTo(width, height, 0, height, 3);
            ctx.arcTo(0, height, 0, 0, 3);
            ctx.arcTo(0, 0, width, 0, 3);
            ctx.closePath();
            ctx.fill();
            ctx.font = '12px monospace';
            ctx.fillStyle = '#333';
            ctx.fillText(String(id), 4, 14);
          } else if (n === 4) {
            ctx.fillRect(0, 0, 4, height);
            if (id === 0) {
              // A style read promotes mid-frame. The previous label and the
              // rest of its background must not reach the private canvas.
              seen.push(ctx.fillStyle, ctx.getImageData(12, 10, 1, 1).data[3]);
            } else if (id === 1) {
              // An invalid last argument must not replay a partial arc.
              try {
                ctx.arcTo(2, 0, 4, 6, -1);
              } catch (error) {
                seen.push(error.name);
              }
            } else if (id === 2) {
              ctx.fillText('compressed', 8, 15, 10);
            } else {
              ctx.fillRect(6, 4, 8, {
                valueOf() {
                  seen.push('converted');
                  return 6;
                },
              });
            }
            ctx.fillStyle = '#f60';
            ctx.fillRect(3, 1, 2, 3);
          } else {
            ctx.fillRect(0, 0, width, height);
          }
        });
        app.render(M.column({}, M.row({}, ...calls.map((_, id) => Tile({ id, width: 30, height: 24 })))));
        return { app, canvas, frame, calls, seen };
      }
      const runs = [mount(true), mount(false)];
      const copy = document.createElement('canvas');
      copy.width = 120;
      copy.height = 24;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      const pixels = ({ canvas }) => {
        ctx.clearRect(0, 0, 120, 24);
        ctx.drawImage(canvas, 0, 0);
        return ctx.getImageData(0, 0, 120, 24).data;
      };
      const first = runs[0].app.stats().batchedPainters;
      for (let n = 0; n <= 5; n++) {
        for (const run of runs) run.frame.value = n;
        await Promise.all(runs.map(({ app }) => app.flush()));
        const [a, b] = runs.map(pixels);
        if (!a.some(Boolean) || a.some((value, i) => value !== b[i]))
          throw Error('Wrong pixels at frame ' + n);
      }
      for (const run of runs) run.app.unmount();
      return {
        first,
        frames: runs.map(({ calls, seen }) => ({ calls, seen })),
      };
    });
    assert.equal(outcome.first, 4);
    for (const frame of outcome.frames) {
      assert.deepEqual(frame.calls, [6, 6, 6, 6]);
      assert.deepEqual(frame.seen, ['#aabbcc', 0, 'IndexSizeError', 'converted']);
    }
  } finally {
    await f.close();
  }
});
