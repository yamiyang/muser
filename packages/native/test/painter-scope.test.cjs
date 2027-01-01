const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Observer, signal, computed } = require('../../../dist/app/reactivity.js');
const { fixture, chromium } = require('./browser.cjs');

test('changing the first dependency preserves subscription order across fan-out and fan-in', () => {
  const a = signal(0);
  const b = signal(1);
  const calls = [];
  const left = new Observer(() => calls.push('left'));
  const right = new Observer(() => calls.push('right'));
  left.track(() => a.value);
  right.track(() => a.value);
  left.track(() => b.value + a.value + b.value);
  a.value++;
  left.track(() => a.value + b.value);
  a.value++;
  left.track(() => b.value);
  a.value++;
  left.track(() => a.value);
  b.value++;
  a.value++;
  assert.deepEqual(calls, ['left', 'right', 'left', 'right', 'right', 'right', 'left']);
  left.dispose();
  right.track(() => 0);
  a.value++;
  assert.equal(calls.length, 7);
});

test('commit checks the first read version, drops disposed dependencies and ignores failed drafts', () => {
  const a = signal(0);
  const b = signal(1);
  const c = signal(2);
  let calls = 0;
  const view = new Observer(() => calls++);
  const draft = view.stage(() => {
    const sum = a.value + b.value;
    a.value++;
    return sum + a.value + c.value;
  });
  b.dispose();
  draft.commit();
  assert.equal(calls, 1);
  const discarded = view.stage(() => c.value);
  discarded.rollback();
  assert.throws(
    () =>
      view.track(() => {
        void c.value;
        throw Error('aborted');
      }),
    /aborted/
  );
  a.value++;
  c.value++;
  assert.equal(calls, 3);
  const pending = view.stage(() => a.value + c.value);
  a.dispose();
  c.value++;
  pending.commit();
  assert.equal(calls, 5);
  c.value++;
  assert.equal(calls, 6);
  const after = view.stage(() => c.value);
  view.dispose();
  after.commit();
  c.value++;
  assert.equal(calls, 6);
});

test('dispatch skips re-tracked readers even if they subscribed to the very same input', () => {
  const a = signal(0);
  const b = computed(() => a.value + 1);
  const seen = [];
  const first = new Observer(() => {
    seen.push(second.track(() => b.value));
    first.dispose();
  });
  const second = new Observer(() => seen.push(b.value));
  first.track(() => b.value);
  second.track(() => b.value);
  a.value++;
  a.value++;
  assert.deepEqual(seen, [2, 3]);
});

test('a failed painter tree rolls back replacements and disposes new scopes before mount', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const f = await fixture(browser);
  try {
    const result = await f.page.evaluate(async () => {
      const app = M.createApp(canvas);
      const events = [];
      const states = [];
      const Cell = M.component('canvas', function () {
        // Zero declared parameters must not disable setup or its lifetime checks.
        const { signal, onMount, onCleanup } = arguments[0];
        const id = states.length;
        const state = signal(0);
        states.push(state);
        onCleanup(() => events.push('clean ' + id + ':' + state.value));
        onMount(() => {
          events.push('mount ' + id);
          return () => events.push('stop ' + id);
        });
        return ({ props }) => events.push('draw ' + props.name + ':' + state.value);
      });
      const cell = (key, name) => Cell({ key, name, width: 30, height: 20 });
      app.render(M.row({}, cell(0, 'original')));
      try {
        app.render(M.row({}, cell(0, 'edited'), cell(1, 'new'), cell(1, 'duplicate')));
      } catch (error) {
        events.push(error.message);
      }
      states[1].value++;
      states[0].value++;
      await app.flush();
      app.render(M.row({}, cell(0, 'accepted')));
      app.unmount();
      app.unmount();
      states[0].value++;
      return { events, values: states.map((s) => s.value) };
    });
    assert.deepEqual(result, {
      events: [
        'draw original:0',
        'mount 0',
        'clean 1:0',
        'Duplicate sibling key: 1',
        'draw original:1',
        'draw accepted:1',
        'stop 0',
        'clean 0:1',
      ],
      values: [1, 0],
    });
  } finally {
    await f.close();
  }
});
