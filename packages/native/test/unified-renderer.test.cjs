const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function open(t) {
  const f = await fixture(browser);
  t.after(f.close);
  await f.page.evaluate(() => {
    // Read the presented pixels without requesting a 2D context on the root.
    function pixels(c) {
      const copy = document.createElement('canvas');
      copy.width = c.width;
      copy.height = c.height;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(c, 0, 0);
      return ctx.getImageData(0, 0, copy.width, copy.height).data;
    }
    function make(width, height, painterBatching = true) {
      const c = document.body.appendChild(document.createElement('canvas'));
      const errors = [],
        mounted = [],
        cleaned = [],
        values = new Map(),
        draws = [];
      const app = M.createApp(c, { width, height, painterBatching, onError: (e) => errors.push(e.message) });
      const Cell = M.mot('canvas', ({ signal, onMount, onCleanup }) => {
        const state = signal(0);
        onMount(() => mounted.push(state));
        onCleanup(() => cleaned.push(state));
        return ({ ctx, props, pixelRatio }) => {
          const { id } = props;
          values.set(id, state);
          const n = state.value;
          draws.push(id);
          ctx.fillStyle = n % 2 ? '#92541d' : '#263238';
          ctx.beginPath();
          ctx.moveTo(3, 0);
          ctx.arcTo(28, 0, 28, 24, 3);
          ctx.arcTo(28, 24, 0, 24, 3);
          ctx.arcTo(0, 24, 0, 0, 3);
          ctx.arcTo(0, 0, 28, 0, 3);
          ctx.closePath();
          ctx.fill();
          ctx.font = '400 12px monospace';
          // Canvas ignores an invalid assignment and keeps the preceding valid font.
          if (n === 10) ctx.font = 'invalid 22px serif';
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String((id + n) % 100).padStart(2, '0'), 14, 12);
          if (n === 7) {
            // A read after a previously cacheable draw must see this exact draw in local space.
            const p = ctx.getImageData(4, 4, 1, 1).data;
            if (p[0] !== 0x92 || ctx.canvas.getContext('2d') !== ctx || ctx.getTransform().a !== pixelRatio)
              throw Error('Incorrect private painter state');
            ctx.clearRect(0, 0, 8, 8);
          }
          if (n === -1) throw Error('paint failure');
        };
      });
      const row = (key, ids, gap = 2) =>
        M.row(
          { key, style: { height: 26, gap } },
          ...ids.map((id) => Cell({ key: id, id, width: 28, height: 24 }))
        );
      return { c, app, row, values, mounted, cleaned, draws, errors };
    }
    function pair(width, height) {
      const runs = [make(width, height), make(width, height, false)];
      async function check(stage) {
        await Promise.all(runs.map((r) => r.app.flush()));
        const [a, b] = runs.map((r) => pixels(r.c));
        if (a.length !== b.length || !a.some((n) => n)) throw Error(stage + ' missing pixels');
        for (let i = 0; i < a.length; i++)
          if (a[i] !== b[i]) throw Error(stage + ' RGBA byte ' + i + ' differs: ' + a[i] + ' / ' + b[i]);
        return a;
      }
      return { runs, check };
    }
    Object.assign(window, { make, pair, pixels });
  });
  return f.page;
}

test('a signal edit in a 60-cell row paints once and does not replay 59 labels', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const { runs, check } = pair(1800, 1040);
    for (const { app, row } of runs) {
      const Grid = M.mot(
        () => () =>
          M.column(
            { style: { height: 1040 } },
            ...Array.from({ length: 40 }, (_, y) =>
              row(
                y,
                Array.from({ length: 60 }, (_, x) => y * 60 + x)
              )
            )
          )
      );
      app.render(Grid());
    }
    const first = await check('mount');
    const [fast, reference] = runs;
    const before = fast.app.stats();
    const operations = { fillText: 0, drawImage: 0 };
    const restore = [];
    for (const C of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      for (const op of Object.keys(operations)) {
        const native = C.prototype[op];
        C.prototype[op] = function (...args) {
          operations[op]++;
          return native.apply(this, args);
        };
        restore.push(() => {
          C.prototype[op] = native;
        });
      }
    }
    const id = 1234;
    fast.draws.length = 0;
    try {
      fast.values.get(id).value = 1;
      await fast.app.flush();
    } finally {
      for (const undo of restore) undo();
    }
    const after = fast.app.stats();
    const single = fast.draws.slice();
    reference.values.get(id).value = 1;
    const edited = await check('one cell');
    const start = 4 * ((Math.floor(id / 60) * 26 + 4) * 1800 + (id % 60) * 30 + 4);
    if (first[start] !== 0x26 || edited[start] !== 0x92) throw Error('Edited cell did not change color');
    for (const { values } of runs) {
      for (const index of [0, 1, 59, 60, id, 2399]) values.get(index).value++;
    }
    await check('several rows');
    for (const { values } of runs) for (const state of values.values()) state.value++;
    await check('dense edit');
    for (const { app } of runs) app.unmount();
    return {
      single,
      operations,
      paints: after.draws - before.draws,
      replays: after.replays - before.replays,
      layouts: after.layouts - before.layouts,
    };
  });
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(result.single, [1234]);
  assert.equal(result.paints, 1);
  assert.equal(result.layouts, 0);
  assert.equal(result.replays, 0, JSON.stringify(result));
  assert.ok(result.operations.fillText <= 1, JSON.stringify(result.operations));
  assert.ok(result.operations.drawImage < 60, JSON.stringify(result.operations));
});

test('cached rows survive overlay changes, failed drafts, reordered keys and readback at a new scale', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const { runs, check } = pair(400, 60);
    const ids = Array.from({ length: 12 }, (_, i) => i);
    const render = (keys, cover = false, gap = 2) => {
      for (const { app, row } of runs) {
        const overlay = cover
          ? [
              M.view({
                key: 'cover',
                style: {
                  position: 'absolute',
                  left: 124,
                  top: 2,
                  width: 18,
                  height: 32,
                  backgroundColor: '#fb923c',
                },
              }),
            ]
          : [];
        app.render(M.column({ style: { height: 60 } }, row(0, keys, gap), ...overlay));
      }
    };
    render(ids);
    await check('mount');
    const originals = runs.map((r) => r.values.get(4));
    for (const state of originals) state.value++;
    await check('direct edit');
    render(ids, true);
    await check('overlay added over edited layer');
    for (const state of originals) state.value++;
    const covered = await check('partly covered edit');
    if (covered[4 * (6 * 400 + 125)] !== 0xfb) throw Error('Edit escaped the overlay');
    render(ids);
    await check('overlay removed');
    let rejected = 0;
    for (const { app, row } of runs) {
      try {
        app.render(M.column({ style: { height: 60 } }, row(0, [4, 4])));
      } catch (e) {
        if (e.message.includes('Duplicate sibling key')) rejected++;
        else throw e;
      }
    }
    await check('draft rollback');
    for (const state of originals) state.value = 3;
    await Promise.resolve();
    render(ids.slice().reverse());
    await check('move before scheduled paint');
    for (const state of originals) state.value = 10;
    await check('invalid font after a valid assignment');
    for (const state of originals) state.value = 5;
    await check('resume cacheable draw');
    for (const r of runs) r.draws.length = 0;
    for (const state of originals) state.value = 7;
    await check('readback directly after cached draw');
    const firstRead = runs.map((r) => r.draws.slice());
    for (const state of originals) state.value = 6;
    await check('leave readback mode');
    for (const r of runs) r.app.resize(400, 60, 2);
    await check('density change');
    for (const r of runs) r.draws.length = 0;
    for (const state of originals) state.value = 7;
    await check('readback then erase');
    const promotions = runs.map((r) => r.draws.slice());
    for (const state of originals) state.value = 8;
    await check('edit after private promotion');
    render(ids, false, 1.25);
    await check('fractional placement');
    for (const state of originals) state.value = 9;
    await Promise.resolve();
    render(ids.filter((id) => id !== 4));
    await check('remove before scheduled paint');
    render(ids);
    await check('new instance with same key');
    return {
      rejected,
      firstRead,
      promotions,
      state: runs.map((r, i) => {
        const fresh = r.values.get(4) !== originals[i] && r.values.get(4).value === 0;
        const retired = r.cleaned.length === 1 && r.cleaned[0] === originals[i];
        r.app.unmount();
        r.app.unmount();
        return (
          fresh &&
          retired &&
          r.mounted.length === 13 &&
          r.cleaned.length === 13 &&
          new Set(r.cleaned).size === 13 &&
          !r.errors.length
        );
      }),
    };
  });
  assert.deepEqual(result, {
    rejected: 2,
    firstRead: [[4], [4]],
    promotions: [[4], [4]],
    state: [true, true],
  });
});

test('a clipped row preserves hidden state and restores only the newest pixels on reveal', async (t) => {
  const p = await open(t);
  const ok = await p.evaluate(async () => {
    const { runs, check } = pair(240, 64);
    for (const { app, row } of runs) {
      app.render(
        M.ScrollView({
          testId: 'list',
          height: 42,
          children: Array.from({ length: 5 }, (_, y) =>
            row(
              y,
              Array.from({ length: 8 }, (_, x) => y * 8 + x)
            )
          ),
        })
      );
    }
    await check('mount');
    const move = (offset) => runs.forEach((r) => r.app.find('list').scrollTo(offset));
    const edit = (n) =>
      runs.forEach((r) => {
        r.values.get(3).value = n;
      });
    edit(1);
    await check('visible');
    move(11);
    edit(2);
    await check('top clipped');
    move(65);
    for (const r of runs) r.draws.length = 0;
    edit(3);
    await check('hidden');
    edit(4);
    await check('hidden again');
    const slept = runs.every((r) => !r.draws.includes(3));
    move(0);
    await check('reveal');
    const restored = runs.every((r) => r.draws.includes(3) && r.mounted.length === 40 && !r.cleaned.length);
    for (const { app } of runs) app.unmount();
    return slept && restored;
  });
  assert.ok(ok);
});

test('failed sparse submission cleans each scope once and lets a new application reuse the root', async (t) => {
  const p = await open(t);
  const outcome = await p.evaluate(async () => {
    const r = make(360, 26);
    const ids = Array.from({ length: 12 }, (_, i) => i);
    r.app.render(M.column({ style: { height: 26 } }, r.row(0, ids)));
    const original = pixels(r.c);
    r.values.get(2).value++;
    r.values.get(8).value = -1;
    let failure;
    try {
      await r.app.flush();
    } catch (error) {
      failure = error.message;
    }
    r.app.unmount();
    const next = M.createApp(r.c, { width: 360, height: 26 });
    next.render(M.column({ style: { height: 26 } }, r.row(0, ids)));
    const same = pixels(r.c).every((v, i) => v === original[i]);
    next.unmount();
    return { failure, errors: r.errors, same, cleaned: r.cleaned.length, distinct: new Set(r.cleaned).size };
  });
  assert.deepEqual(outcome, {
    failure: 'paint failure',
    errors: ['paint failure'],
    same: true,
    cleaned: 24,
    distinct: 24,
  });
});

test('reverse signal writes paint once each in the current keyed order', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const r = make(360, 26);
    const ids = Array.from({ length: 12 }, (_, i) => i);
    const render = () => r.app.render(M.column({ style: { height: 26 } }, r.row(0, ids)));
    render();
    [ids[2], ids[8]] = [ids[8], ids[2]];
    render();
    const before = r.app.stats();
    r.draws.length = 0;
    // The committed order differs both from creation order and from the
    // order of the invalidations. Repeated writes share the same frame.
    for (const id of [2, 5, 8, 5]) r.values.get(id).value++;
    await r.app.flush();
    const replays = r.app.stats().replays - before.replays;
    r.app.unmount();
    return { draws: r.draws, replays, errors: r.errors };
  });
  assert.deepEqual(result, { draws: [8, 5, 2], replays: 0, errors: [] });
});

test('unmount inside a sparse painter cancels the rest of the frame without a stale draw', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const r = make(360, 26);
    const Cell = M.mot('canvas', ({ signal, onMount, onCleanup }) => {
      const state = signal(0);
      onMount(() => r.mounted.push(state));
      onCleanup(() => r.cleaned.push(state));
      return ({ ctx, props }) => {
        r.values.set(props.id, state);
        r.draws.push(props.id);
        const n = state.value;
        ctx.fillStyle = n ? '#00ff00' : '#0000ff';
        ctx.fillRect(0, 0, 28, 24);
        if (props.id === 2 && n) r.app.unmount();
      };
    });
    const cells = Array.from({ length: 12 }, (_, id) => Cell({ key: id, id, width: 28, height: 24 }));
    r.app.render(M.column({ style: { height: 26 } }, M.row({ style: { height: 26, gap: 2 } }, ...cells)));
    r.draws.length = 0;
    r.values.get(2).value++;
    r.values.get(8).value++;
    await r.app.flush();
    r.app.unmount();
    return {
      draws: r.draws,
      errors: r.errors,
      mounted: r.mounted.length,
      cleaned: r.cleaned.length,
      distinct: new Set(r.cleaned).size,
    };
  });
  assert.deepEqual(result, { draws: [2], errors: [], mounted: 12, cleaned: 12, distinct: 12 });
});

test('retained contexts restore paths and styles before external reads and writes', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const { runs, check } = pair(120, 26);
    const contexts = runs.map((r) => {
      const refs = [];
      const Cell = M.mot('canvas', ({ signal }) => {
        const state = signal(0);
        return ({ ctx, props }) => {
          const { id } = props;
          if (refs[id] && refs[id] !== ctx) throw Error('Changed context identity on repaint');
          refs[id] = ctx;
          r.values.set(id, state);
          ctx.beginPath();
          ctx.rect(0, 0, 28, 24);
          ctx.closePath();
          ctx.fillStyle = state.value ? '#00f' : '#f00';
          ctx.fill();
        };
      });
      const cells = Array.from({ length: 4 }, (_, id) => Cell({ key: id, id, width: 28, height: 24 }));
      r.app.render(M.column({ style: { height: 26 } }, M.row({ style: { height: 26, gap: 2 } }, ...cells)));
      return refs;
    });
    const original = await check('retained mount');
    const batched = runs[0].app.stats().batchedPainters;
    const observations = contexts.map(([path, styled, plain]) => {
      // These must each be the first operation on a different retained
      // context. An earlier property read would force a private canvas.
      const inside = path.isPointInPath(8, 8);
      styled.fillStyle = '#0f0';
      styled.fillRect(0, 0, 3, 3);
      plain.fillRect(0, 0, 3, 3);
      return {
        inside,
        style: styled.fillStyle,
        explicit: Array.from(styled.getImageData(0, 0, 1, 1).data),
        implicit: Array.from(plain.getImageData(0, 0, 1, 1).data),
        identity: [path, styled, plain].every((ctx) => ctx.canvas.getContext('2d') === ctx),
      };
    });
    const untouched = await check('private edits before repaint');
    if (!untouched.every((byte, i) => byte === original[i])) throw Error('Private write leaked to root');
    for (const r of runs) for (const id of [0, 1, 2]) r.values.get(id).value++;
    const repainted = await check('retained contexts after repaint');
    if (repainted[2] !== 255 || repainted[0] !== 0) throw Error('Repaint did not publish new pixels');
    const styles = contexts.map((refs) => refs[1].fillStyle);
    for (const r of runs) r.app.unmount();
    return { observations, batched, styles };
  });
  const expected = {
    inside: false,
    style: '#00ff00',
    explicit: [0, 255, 0, 255],
    implicit: [0, 0, 0, 255],
    identity: true,
  };
  assert.deepEqual(result, {
    observations: [expected, expected],
    batched: 4,
    styles: ['#00ff00', '#00ff00'],
  });
});
