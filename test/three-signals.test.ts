import { computed, Observer, signal, untracked } from '../src/store/reactivity';

test('untracked isolates setup and cleanup, restores tracking on throw and preserves read-only mode', () => {
  const a = signal(1);
  const b = signal(2);
  const side = signal(3);
  const dirty = jest.fn();
  const outer = new Observer(dirty, { readOnly: true });
  const nested = new Observer(() => {});
  const render = () => {
    const left = a.value;
    expect(untracked(() => side.value)).toBe(3);
    expect(() => untracked(() => untracked(() => side.value++))).toThrow(/render/);
    expect(() =>
      untracked(() => {
        nested.track(() => side.value);
        throw Error('child failed');
      })
    ).toThrow('child failed');
    return left + b.value;
  };
  expect(outer.track(render)).toBe(3);
  expect(outer.track(render)).toBe(3);
  expect(untracked(() => ++side.value)).toBe(4);
  expect(dirty).not.toHaveBeenCalled();
  a.value++;
  b.value++;
  expect(dirty).toHaveBeenCalledTimes(2);
});

test('independent transform pairs keep tracking each input after stable frames, reorder and disposal', () => {
  const calls = new Uint16Array(4000);
  const items = Array.from(calls, (_, i) => {
    const angle = signal(0);
    const steer = signal(i);
    const view = new Observer(() => calls[i]++, { readOnly: true });
    const draw = () => steer.value + angle.value;
    view.track(draw);
    return { angle, steer, view, draw };
  });
  for (let frame = 1; frame <= 4; frame++) {
    for (const item of items) item.angle.value = frame;
    for (let i = items.length - 1; i >= 0; i--) {
      const { view, draw } = items[i];
      if (view.track(draw) !== i + frame) throw Error('Leaked transform at ' + i);
    }
  }
  expect(calls.every((n) => n === 4)).toBe(true);
  items.forEach(({ view, angle, steer }, i) => {
    if (i % 2) {
      view.dispose();
      view.dispose();
    } else view.track(() => angle.value + steer.value);
    angle.value++;
    steer.value++;
  });
  expect(calls.every((n, i) => n === (i % 2 ? 4 : 6))).toBe(true);
});

test('a stable re-track cancels a queued notification even when both sources stay identical', () => {
  const x = signal(0);
  const y = signal(1);
  const dirty = jest.fn();
  const render = () => x.value + y.value;
  const target = new Observer(dirty);
  const first = new Observer(() => {
    target.track(render);
    target.track(render);
  });
  first.track(() => y.value);
  target.track(render);
  y.value++;
  expect(dirty).not.toHaveBeenCalled();
  first.dispose();
  y.value++;
  x.value++;
  expect(dirty).toHaveBeenCalledTimes(2);
});

test('nested collections cannot reuse an active draft or leak reads after throws', () => {
  const x = signal(0);
  const y = signal(1);
  const other = signal(2);
  const invalidate = jest.fn();
  const outer = new Observer(invalidate, { readOnly: true });
  const inner = new Observer(() => {});
  const read = () => x.value + y.value;
  outer.track(read);
  outer.track(read);
  expect(
    outer.track(() => {
      const left = x.value;
      inner.track(() => other.value);
      inner.track(() => other.value);
      expect(() => inner.track(() => other.value++)).toThrow(/render/);
      return left + y.value;
    })
  ).toBe(1);
  expect(() =>
    outer.track(() => {
      void other.value;
      throw Error('interrupted');
    })
  ).toThrow('interrupted');
  other.value++;
  expect(invalidate).not.toHaveBeenCalled();
  x.value++;
  y.value++;
  expect(invalidate).toHaveBeenCalledTimes(2);
});

test('a retained draft is independent of newer failed tracks, accepted tracks and older commits', () => {
  const a = signal(1);
  const b = signal(2);
  const c = signal(3);
  const dirty = jest.fn();
  const view = new Observer(dirty);
  const pair = () => a.value + b.value;
  view.track(pair);
  const stale = view.stage(() => a.value + c.value);
  view.track(pair);
  stale.commit();
  c.value++;
  expect(dirty).not.toHaveBeenCalled();
  const first = view.stage(pair);
  const next = view.stage(() => b.value + c.value);
  first.commit();
  expect(() =>
    view.track(() => {
      void a.value;
      throw Error('interrupted');
    })
  ).toThrow('interrupted');
  c.value++;
  next.commit();
  next.commit();
  expect(dirty).toHaveBeenCalledTimes(1);
  a.value++;
  b.value++;
  c.value++;
  expect(dirty).toHaveBeenCalledTimes(3);
  const rollback = view.stage(pair);
  rollback.rollback();
  rollback.commit();
  a.value++;
  expect(dirty).toHaveBeenCalledTimes(3);
});

test('reading the second field again after a write keeps its first observed version', () => {
  const a = signal(1);
  const b = signal(2);
  const dirty = jest.fn();
  const view = new Observer(dirty);
  view.track(() => a.value + b.value);
  view.track(() => {
    const value = a.value + b.value;
    b.value++;
    return value + b.value;
  });
  // One synchronous write and one stale draft at commit.
  expect(dirty).toHaveBeenCalledTimes(2);
  view.track(() => a.value + b.value);
  expect(dirty).toHaveBeenCalledTimes(2);
});

test('switching between two and more dependencies drops inactive edges including disposed inputs', () => {
  const a = signal(1);
  const b = signal(2);
  const c = signal(3);
  const d = computed(() => a.value + b.value);
  const dirty = jest.fn();
  const view = new Observer(dirty);
  const render = () => c.value + d.value;
  view.track(render);
  view.track(render);
  a.value++;
  expect(view.track(() => a.value + b.value + c.value + d.value)).toBe(11);
  b.value++;
  expect(dirty).toHaveBeenCalledTimes(2);
  view.track(render);
  const accepted = view.stage(render);
  d.dispose();
  accepted.commit();
  a.value++;
  b.value++;
  expect(dirty).toHaveBeenCalledTimes(2);
  c.value++;
  expect(dirty).toHaveBeenCalledTimes(3);
});

test('signal update and dispose remain independent when extracted as callbacks', () => {
  const a = signal(-0);
  const b = signal(0);
  const { update, dispose } = a;
  const dirty = jest.fn();
  const view = new Observer(dirty);
  view.track(() => a.value + b.value);
  update(() => 0);
  update(() => NaN);
  update(() => NaN);
  expect(dirty).toHaveBeenCalledTimes(2);
  expect(Object.keys(a)).toEqual(['value', 'update', 'dispose']);
  dispose();
  update(() => {
    throw Error('unmounted');
  });
  b.value++;
  expect(dirty).toHaveBeenCalledTimes(3);
  expect(a.value).toBeNaN();
});

test('local edges remain transactional across conditional reads, late writes, nested computed and overflow', () => {
  const dirty = jest.fn();
  const observer = new Observer(dirty, { readOnly: true });
  const inputs = Array.from({ length: 34 }, (_, i) => observer.localSignal(i));
  const double = computed(() => inputs[0].value * 2);
  const queue: (() => void)[] = [];
  const defer = (fn: () => void) => queue.push(fn);
  observer.track(() => inputs[0].value + double.value + inputs[33].value);
  inputs[0].value++;
  expect(dirty).toHaveBeenCalledTimes(1);
  expect(double.value).toBe(2);
  observer.track(() => inputs[2].value, defer);
  observer.track(() => inputs[1].value + inputs[30].value, defer);
  inputs[1].value++;
  for (const publish of queue.reverse()) publish();
  expect(dirty).toHaveBeenCalledTimes(2);
  inputs[2].value++;
  inputs[0].value++;
  inputs[33].value++;
  inputs[30].value++;
  expect(dirty).toHaveBeenCalledTimes(3);
  observer.stage(() => inputs[3].value).commit();
  inputs[1].value++;
  inputs[3].value++;
  expect(dirty).toHaveBeenCalledTimes(4);
  observer.dispose();
  inputs[3].value++;
  expect(dirty).toHaveBeenCalledTimes(4);
});
