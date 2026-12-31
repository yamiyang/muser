const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Observer, signal, computed } = require('../../../dist/app/reactivity.js');

test('immutable updates, Object.is, dynamic reads and disposal', () => {
  const chooseA = signal(true),
    a = signal(NaN),
    b = signal(10);
  let calls = 0;
  const view = new Observer(() => calls++);
  const render = () => view.track(() => (chooseA.value ? a.value + a.value : b.value));
  assert.ok(Number.isNaN(render()));
  a.value = NaN;
  b.value++;
  assert.equal(calls, 0);
  a.value = -0;
  a.value = 0;
  assert.equal(calls, 2);
  chooseA.value = false;
  assert.equal(render(), 11);
  a.value++;
  b.update((x) => x + 1);
  assert.equal(calls, 4);
  b.dispose();
  b.value = 17;
  b.update(() => assert.fail('disposed source must ignore updater'));
  assert.equal(b.value, 12);
  view.dispose();
  view.dispose();
  chooseA.value = true;
  assert.equal(calls, 4);
});

test('a staged declaration can roll back, fail or commit with a changed input', () => {
  const a = signal(1),
    b = signal(2);
  let calls = 0;
  const view = new Observer(() => calls++);
  view.track(() => a.value);
  const rejected = view.stage(() => b.value);
  b.value++;
  rejected.rollback();
  rejected.commit();
  assert.throws(
    () =>
      view.track(() => {
        void b.value;
        throw Error('broken');
      }),
    /broken/
  );
  b.value++;
  assert.equal(calls, 0);
  a.value++;
  assert.equal(calls, 1);
  const accepted = view.stage(() => b.value);
  b.value++;
  assert.equal(accepted.value, 4);
  assert.equal(calls, 1);
  accepted.commit();
  accepted.commit();
  a.value++;
  assert.equal(calls, 2, 'changed after read, before commit');
  b.value++;
  assert.equal(calls, 3);
  const stale = view.stage(() => a.value);
  view.track(() => b.value);
  stale.commit();
  a.value++;
  assert.equal(calls, 3);
  const cancelled = view.stage(() => a.value);
  view.dispose();
  cancelled.commit();
  a.value++;
  b.value++;
  assert.equal(calls, 3);
});

test('derived values are lazy, memoized and invalidated before a synchronous diamond read', () => {
  const x = signal(2);
  let leftReads = 0,
    totalReads = 0;
  const left = computed(() => {
    leftReads++;
    return x.value * 2;
  });
  const right = computed(() => x.value + 5);
  const total = computed(() => {
    totalReads++;
    return left.value + right.value;
  });
  const rendered = [];
  const view = new Observer(() => render());
  const render = () => view.track(() => rendered.push([x.value, total.value, left.value, total.value]));
  assert.deepEqual([leftReads, totalReads], [0, 0]);
  render();
  x.value = 4;
  x.value = 4;
  assert.deepEqual(rendered, [
    [2, 11, 4, 11],
    [4, 17, 8, 17],
  ]);
  assert.deepEqual([leftReads, totalReads], [2, 2]);
  view.dispose();
  x.value = 5;
  assert.equal(totalReads, 2);
  assert.equal(total.value, 20);
  assert.equal(totalReads, 3);
});

test('nested readers and invalidation callbacks cannot leak reads into their parent', () => {
  const parent = signal(0),
    child = signal(0),
    unrelated = signal(0);
  const events = [];
  const outer = new Observer(() => events.push('outer'));
  const inner = new Observer(() => {
    void unrelated.value;
    events.push('inner');
  });
  outer.track(() => {
    void parent.value;
    inner.track(() => child.value);
    child.value = 1;
    assert.throws(
      () =>
        inner.track(() => {
          void unrelated.value;
          throw Error('bad child');
        }),
      /bad child/
    );
  });
  child.value = 2;
  unrelated.value++;
  parent.value++;
  assert.deepEqual(events, ['inner', 'inner', 'outer']);
});

test('failed computed retains prior subscriptions, can recover and release inactive branches', () => {
  const mode = signal('a'),
    a = signal(3),
    b = signal(4);
  const derived = computed(() => {
    if (mode.value === 'error') {
      void b.value;
      throw Error('temporary');
    }
    return mode.value === 'a' ? a.value : b.value;
  });
  let calls = 0;
  const view = new Observer(() => calls++);
  const render = () => view.track(() => derived.value);
  assert.equal(render(), 3);
  mode.value = 'error';
  assert.throws(render, /temporary/);
  b.value++;
  assert.equal(calls, 1);
  mode.value = 'b';
  assert.equal(calls, 2);
  assert.equal(render(), 5);
  a.value++;
  assert.equal(calls, 2);
  b.value++;
  assert.equal(calls, 3);
  derived.dispose();
  b.value++;
  assert.equal(calls, 3);
});

test('cycles and impure derived writes fail without corrupting future tracking', () => {
  const a = computed(() => b.value);
  const b = computed(() => a.value);
  assert.throws(() => a.value, /cyclic/i);
  const x = signal(1);
  const impure = computed(() => x.value++);
  assert.throws(() => impure.value, /comput/i);
  assert.equal(x.value, 1);
  let calls = 0;
  const view = new Observer(() => calls++);
  assert.throws(() => view.track(() => view.track(() => x.value)), /cyclic/i);
  view.track(() => x.value);
  x.value++;
  assert.equal(calls, 1);
});

test('dispatch tolerates disposal, fresh subscriptions, re-tracking and thrown callbacks', () => {
  const x = signal(1),
    y = signal(1);
  const events = [];
  const first = new Observer(() => {
    events.push('first');
    removed.dispose();
    added.track(() => x.value);
    moved.track(() => y.value);
    first.dispose();
    throw Error('failed callback');
  });
  const removed = new Observer(() => events.push('removed'));
  const added = new Observer(() => events.push('added'));
  const moved = new Observer(() => events.push('moved'));
  const last = new Observer(() => events.push('last'));
  for (const view of [first, removed, moved, last]) view.track(() => x.value);
  assert.throws(() => x.value++, /failed callback/);
  assert.deepEqual(events, ['first', 'last']);
  x.value++;
  y.value++;
  assert.deepEqual(events, ['first', 'last', 'last', 'added', 'moved']);
});

test('disposing a signal during dispatch cancels queued notifications for that signal', () => {
  const a = signal(1),
    b = signal(2);
  const first = new Observer(() => a.dispose());
  let calls = 0;
  const second = new Observer(() => calls++);
  first.track(() => a.value);
  second.track(() => [a.value, b.value]);
  a.value++;
  assert.equal(calls, 0);
  b.value++;
  assert.equal(calls, 1);
});

test('read-only mode rejects state writes inside component and nested painter reads', () => {
  const s = signal(1);
  let count = 0;
  const view = new Observer(() => count++, { readOnly: true });
  const nested = new Observer(() => {});
  view.track(() => s.value);
  assert.throws(() => view.stage(() => s.value++), /render/);
  assert.throws(() => view.track(() => nested.track(() => s.update(() => assert.fail()))), /draw/);
  assert.equal(s.value, 1);
  s.update((x) => x + 1);
  assert.equal(count, 1);
  assert.equal(
    view.track(() => s.value),
    2
  );
});

test('disposing an intermediate signal cancels its pending observer without touching unrelated subscriptions', () => {
  const a = signal(1),
    b = signal(1),
    twice = computed(() => a.value * 2);
  const first = new Observer(() => twice.dispose());
  let calls = 0;
  const second = new Observer(() => calls++);
  first.track(() => a.value);
  second.track(() => [twice.value, b.value]);
  a.value++;
  assert.equal(calls, 0);
  b.value++;
  assert.equal(calls, 1);
});

test('wide fan-out invalidates every dependent exactly once and releases disposed instances', () => {
  const tick = signal(0);
  const calls = new Uint8Array(2400);
  const views = Array.from(calls, (_, index) => {
    const derived = computed(() => tick.value + index);
    const view = new Observer(() => calls[index]++);
    view.track(() => (index % 2 === 0 ? [derived.value, tick.value] : [derived.value]));
    return { view, derived };
  });
  tick.value++;
  assert.ok(calls.every((n) => n === 1));
  views.forEach(({ view, derived }, i) => {
    if (i % 2 === 0) {
      view.dispose();
      derived.dispose();
    } else view.track(() => derived.value);
  });
  tick.value++;
  assert.ok(calls.every((n, i) => n === 1 + (i % 2)));
});

test('signal methods remain bound and enumerable, subscriptions and disposal stay local', () => {
  const a = signal(3),
    b = signal(3);
  const { update, dispose } = a;
  const proxy = new Proxy(b, {});
  const events = [];
  const observer = new Observer(() => events.push(proxy.value));
  observer.track(() => proxy.value);
  assert.deepEqual(Object.keys(a), ['value', 'update', 'dispose']);
  assert.equal(JSON.stringify({ ...b }), '{"value":3}');
  update((n) => n + 1);
  assert.equal(a.value, 4);
  dispose();
  update(() => assert.fail('cannot update a disposed signal'));
  assert.deepEqual(events, []);
  proxy.value = 8;
  assert.equal(b.value, 8);
  assert.deepEqual(events, [8]);
  observer.dispose();
  b.dispose();
});
