import { ComponentRenderer, Element, Mot, RootRenderer } from '../src';

class Part extends Element {
  state = { value: 0, visible: true, retire: false, follow: false, watch: false };
  next?: Part;
  source?: Part;
  retry?: Promise<void>;
  failed = false;
  paints: number[] = [];
  disposedCount = 0;
  updated?: () => void;
  constructor() {
    super({}, false);
  }
  attachPart(part: Part) {
    this.childMap.part = this.next = part;
    part.view.bindParent(this);
  }
  destroyed() {
    this.disposedCount++;
  }
  render() {
    return new ComponentRenderer(() => {
      const value = this.state.value;
      if (this.failed) throw Error('interrupted component');
      this.paints.push(this.state.watch ? this.source!.state.value : value);
      if (this.state.follow && value === 1) this.retry = this.setState({ value: 2 });
      if (!this.next) return;
      if (this.state.retire) {
        this.next.destroy();
        this.next = undefined;
        delete this.childMap.part;
      } else if (this.state.visible) this.view.compose(this.next, {});
    });
  }
}

function mount() {
  class Stage extends Element {
    draws = 0;
    refreshes = 0;
    render() {
      return new RootRenderer(
        () => {
          this.draws++;
          for (const part of Object.values(this.childMap)) this.view.compose(part, {});
        },
        (_, refresh) => {
          this.refreshes++;
          refresh();
        }
      );
    }
  }
  const root = new Stage({ canvas: document.createElement('canvas'), width: 1, height: 1 });
  const branch = new Part(),
    member = new Part(),
    leaf = new Part(),
    peer = new Part();
  root.childMap.branch = branch;
  root.childMap.peer = peer;
  branch.view.bindParent(root);
  peer.view.bindParent(root);
  branch.attachPart(member);
  member.attachPart(leaf);
  const app = new Mot([root]);
  app.render();
  return { app, root, branch, member, leaf, peer };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test.each([true, false])(
  'fold adjacent dirty generations in either input order, leaf first = %s',
  async (reverse) => {
    const { app, root, branch, member, leaf, peer } = mount();
    const parts = [branch, member, leaf];
    if (reverse) parts.reverse();
    const frames = parts.map((part) => part.setState({ value: 1 }));
    expect(peer.setState({ value: 8 })).toBe(frames[0]);
    app.flush();
    await Promise.all(frames);
    expect([root.draws, root.refreshes]).toEqual([1, 1]);
    for (const part of parts) expect(part.paints).toEqual([0, 1]);
    expect(peer.paints).toEqual([0, 8]);
    app.destroy();
    for (const part of parts) expect(part.disposedCount).toBe(1);
  }
);

test('dirty parent can hide, reveal and retire a queued child without a late update', async () => {
  const { app, root, member, leaf } = mount();
  const hidden = leaf.setState({ value: 1 });
  expect(member.setState({ visible: false })).toBe(hidden);
  app.flush();
  await hidden;
  expect(leaf.paints).toEqual([0]);
  expect(leaf.disposedCount).toBe(0);
  const show = member.setState({ visible: true });
  app.flush();
  await show;
  expect(leaf.paints).toEqual([0, 1]);
  const retired = member.setState({ retire: true });
  expect(leaf.setState({ value: 2 })).toBe(retired);
  app.flush();
  await retired;
  await leaf.setState({ value: 3 });
  expect(leaf.paints).toEqual([0, 1]);
  expect(leaf.disposedCount).toBe(1);
  expect([root.draws, root.refreshes]).toEqual([1, 3]);
  app.destroy();
  expect(leaf.disposedCount).toBe(1);
  expect(jest.getTimerCount()).toBe(0);
});

test('a clean intermediate or an ancestor completion hook preserves ordered traversal', async () => {
  const { app, root, branch, member, leaf } = mount();
  const first = [leaf.setState({ value: 1 }), branch.setState({ value: 1 })];
  app.flush();
  await Promise.all(first);
  let updated = 0;
  branch.updated = () => updated++;
  const second = [member.setState({ value: 2 }), leaf.setState({ value: 2 })];
  app.flush();
  await Promise.all(second);
  expect([root.draws, root.refreshes, updated]).toEqual([3, 0, 1]);
  expect(leaf.paints).toEqual([0, 1, 2]);
  app.destroy();
});

test('a failed nested frame rejects every writer and a retry keeps render-time updates separate', async () => {
  const { app, root, member, leaf } = mount();
  leaf.failed = true;
  const pending = [leaf.setState({ value: 1, follow: true }), member.setState({ value: 1 })];
  const result = Promise.allSettled(pending);
  expect(() => app.flush()).toThrow('interrupted component');
  for (const outcome of await result) expect(outcome.status).toBe('rejected');
  expect(root.refreshes).toBe(1);
  leaf.failed = false;
  const retry = leaf.setState({ value: 1 });
  app.flush();
  await retry;
  expect(leaf.retry).toBeDefined();
  expect(leaf.retry).not.toBe(retry);
  expect(leaf.setState({ value: 2 })).toBe(leaf.retry);
  app.flush();
  await leaf.retry;
  expect(leaf.paints).toEqual([0, 1, 2]);
  app.destroy();
});

test('an independent leaf can start and stop cross-state reads and become a parent', async () => {
  const { app, leaf, peer } = mount();
  peer.source = leaf;
  const watch = peer.setState({ watch: true });
  app.flush();
  await watch;
  const update = leaf.setState({ value: 7 });
  app.flush();
  await update;
  const stop = peer.setState({ watch: false });
  app.flush();
  await stop;
  const nested = new Part();
  leaf.attachPart(nested);
  const compose = leaf.setState({ value: 8 });
  app.flush();
  await compose;
  const frame = nested.setState({ value: 12 });
  app.flush();
  await frame;
  expect(nested.paints).toEqual([0, 12]);
  expect(peer.paints).toEqual([0, 0, 7, 0]);
  app.destroy();
  expect(nested.disposedCount).toBe(1);
});

test('nested coalescing keeps sibling completion order independent of write order', async () => {
  const { app, root, member, leaf, peer } = mount();
  const calls: string[] = [];
  leaf.updated = () => calls.push('leaf');
  member.updated = () => calls.push('member');
  peer.updated = () => calls.push('peer');
  const frames = [peer.setState({ value: 1 }), leaf.setState({ value: 1 }), member.setState({ value: 1 })];
  app.flush();
  await Promise.all(frames);
  expect(calls).toEqual(['leaf', 'member', 'peer']);
  expect([root.draws, root.refreshes]).toEqual([1, 1]);
  app.destroy();
});

test('single-field writes separate missing, undefined, NaN and signed zero', async () => {
  const { app, leaf } = mount();
  expect(Object.getPrototypeOf(leaf.state)).toBeNull();
  const prior = leaf.setState({ value: undefined });
  expect(leaf.setState({ value: undefined })).toBe(prior);
  app.flush();
  await prior;
  const nan = leaf.setState({ value: NaN });
  expect(leaf.setState({ value: NaN })).toBe(nan);
  app.flush();
  await nan;
  for (const value of [0, -0]) {
    const update = leaf.setState({ value });
    app.flush();
    await update;
  }
  await leaf.setState({ ['__proto__']: undefined });
  expect(Object.prototype.hasOwnProperty.call(leaf.state, '__proto__')).toBe(true);
  await leaf.setState({ ['__proto__']: 42 });
  expect(Reflect.get(leaf.state, '__proto__')).toBe(42);
  expect(Object.getPrototypeOf(leaf.state)).toBeNull();
  expect(leaf.paints).toEqual([0, undefined, NaN, 0, -0]);
  app.destroy();
});

test('small prop records commit only after the last getter, even when reentered', () => {
  const props = new Part().view.props;
  props.patch({ a: 1, b: 2 }, true);
  props.patch(
    {
      a: 1,
      get b() {
        props.patch({ a: 9, c: 3 }, true);
        return 2;
      },
    },
    true
  );
  expect(Object.entries(props.proxy)).toEqual([
    ['a', 1],
    ['b', 2],
  ]);
  const log: string[] = [];
  const next = new Proxy<Record<string, unknown>>(
    { a: undefined, b: 4, c: 3 },
    {
      getOwnPropertyDescriptor(target, key) {
        log.push('descriptor ' + String(key));
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      get(target, key) {
        log.push('get ' + String(key));
        if (key === 'a') delete target.b;
        if (key === 'c') throw Error('read failed');
        return Reflect.get(target, key);
      },
    }
  );
  expect(() => props.patch(next, true)).toThrow('read failed');
  expect(log).toEqual(['descriptor a', 'get a', 'descriptor b', 'descriptor c', 'get c']);
  expect(Object.entries(props.proxy)).toEqual([
    ['a', 1],
    ['b', 2],
  ]);
  props.patch(Object.defineProperty({ a: undefined, b: 3 }, 'b', { enumerable: false }), true);
  expect(Object.entries(props.proxy)).toEqual([['a', undefined]]);
  props.patch({ x: 0, y: 1, z: 2 }, true);
  expect(Object.keys(props.proxy)).toEqual(['x', 'y', 'z']);
});
