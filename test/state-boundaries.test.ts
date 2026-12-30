import { Element, Muser } from '../src';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = { clearRect() {}, save() {}, restore() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, width: 100, height: 40 };
}

class Counter extends Element<{ start?: number }> {
  state = { count: 0 };
  painted: number[] = [];
  failure?: Error;
  render() {
    return () => {
      const value = this.state.count + (this.props.start ?? 0);
      if (this.failure) throw this.failure;
      this.painted.push(value);
    };
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test('nested data keeps its identity and a replacement invalidates the top-level read', async () => {
  class Table extends Element {
    state = { rows: [{ label: 'A' }] };
    labels: string[] = [];
    render() {
      return () => {
        this.labels.push(this.state.rows[0].label);
      };
    }
  }
  const root = new Table(surface());
  const initial = root.state.rows;
  const app = new Muser([root]);
  app.render();
  expect(root.state.rows).toBe(initial);
  initial[0].label = 'B';
  const same = root.setState({ rows: initial });
  expect(jest.getTimerCount()).toBe(0);
  await same;
  expect(root.labels).toEqual(['A']);
  const update = root.setState({ rows: [...initial] });
  app.flush();
  await update;
  expect(root.labels).toEqual(['A', 'B']);
  app.destroy();
});

test('reading another root does not subscribe its canvas or join its frame', async () => {
  const source = new Counter(surface());
  class Reader extends Element {
    state = { tick: 0 };
    snapshots: number[] = [];
    render() {
      return () => {
        void this.state.tick;
        this.snapshots.push(source.state.count);
      };
    }
  }
  const reader = new Reader(surface());
  const app = new Muser([source, reader]);
  app.render();
  const change = source.setState({ count: 1 });
  await reader.setState({ tick: 0 });
  expect(jest.getTimerCount()).toBe(1);
  app.flush();
  await change;
  expect(source.painted).toEqual([0, 1]);
  expect(reader.snapshots).toEqual([0]);
  const refresh = reader.setState({ tick: 1 });
  app.flush();
  await refresh;
  expect(reader.snapshots).toEqual([0, 1]);
  app.destroy();
});

test('a failed mount lets other roots render and can be retried with the same props', () => {
  const first = new Counter(surface()),
    second = new Counter(surface());
  const app = new Muser([first, second]);
  first.failure = Error('first failed');
  expect(() => app.render({ start: 3 })).toThrow(first.failure);
  expect(second.painted).toEqual([3]);
  first.failure = undefined;
  app.render({ start: 3 });
  expect(first.painted).toEqual([3]);
  expect(second.painted).toEqual([3]);
  app.destroy();
});

test('flush reports the first error and settles each root independently in that frame', async () => {
  const a = new Counter(surface()),
    b = new Counter(surface()),
    c = new Counter(surface());
  const app = new Muser([a, b, c]);
  app.render();
  a.failure = Error('first failed');
  c.failure = Error('last failed');
  const results = Promise.allSettled([
    a.setState({ count: 1 }),
    b.setState({ count: 2 }),
    c.setState({ count: 3 }),
  ]);
  expect(() => app.flush()).toThrow(a.failure);
  expect(jest.getTimerCount()).toBe(0);
  expect(b.painted).toEqual([0, 2]);
  expect(await results).toEqual([
    { status: 'rejected', reason: a.failure },
    { status: 'fulfilled', value: undefined },
    { status: 'rejected', reason: c.failure },
  ]);
  expect([a.state.count, b.state.count, c.state.count]).toEqual([1, 2, 3]);
  a.failure = c.failure = undefined;
  const retry = Promise.all([a.setState({ count: 1 }), c.setState({ count: 3 })]);
  app.flush();
  await retry;
  expect([a.painted, b.painted, c.painted]).toEqual([
    [0, 1],
    [0, 2],
    [0, 3],
  ]);
  app.destroy();
});

test('a throwing patch getter cannot partially write before mount or replace pending state', async () => {
  const root = new Counter(surface());
  const app = new Muser([root]);
  const bad = {
    count: 99,
    get other(): number {
      throw Error('read failed');
    },
  };
  expect(() => root.setState(bad)).toThrow('read failed');
  expect(root.state.count).toBe(0);
  app.render();
  const pending = root.setState({ count: 1 });
  expect(() => root.setState(bad)).toThrow('read failed');
  expect(root.state.count).toBe(1);
  expect(jest.getTimerCount()).toBe(1);
  app.flush();
  await pending;
  expect(root.painted).toEqual([0, 1]);
  app.destroy();
});

test('destroying one root settles duplicate pending writes and leaves its sibling scheduled', async () => {
  const first = new Counter(surface()),
    second = new Counter(surface());
  const app = new Muser([first, second]);
  app.render();
  const updates = [first.setState({ count: 1 }), first.setState({ count: 1 })];
  const pending = second.setState({ count: 2 });
  first.destroy();
  await Promise.all([...updates, first.setState({ count: 7 })]);
  expect(jest.getTimerCount()).toBe(1);
  app.flush();
  await pending;
  expect(first.painted).toEqual([0]);
  expect(second.painted).toEqual([0, 2]);
  app.destroy();
});

function click(canvas: HTMLCanvasElement, x: number, y = 2) {
  canvas.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y }));
}

test('each paste uses its own committed dimensions for click targets', () => {
  class Panel extends Element {
    tile = new Counter(surface());
    render() {
      const { tile } = this.childs;
      return () => {
        tile({}, { width: 25, height: 6 }).paste();
        tile({}, { width: 5, height: 12 }).paste({ x: 40 });
      };
    }
  }
  const setup = surface();
  const root = new Panel(setup);
  const hits: number[][] = [];
  root.tile.addEventListener('click', ({ x, y }) => hits.push([x, y]));
  root.init({});
  click(setup.canvas, 20);
  click(setup.canvas, 2, 9);
  click(setup.canvas, 44, 9);
  click(setup.canvas, 45);
  expect(hits).toEqual([
    [20, 2],
    [4, 9],
  ]);
  root.destroy();
});

test('a failed layout keeps its last hit targets until retry while a sibling commits', async () => {
  class Panel extends Element {
    state = { moved: false };
    tile = new Counter(surface());
    fail = false;
    render() {
      const { tile } = this.childs;
      return () => {
        const moved = this.state.moved;
        tile({}, { width: moved ? 5 : 25, height: 10 }).paste({ x: moved ? 40 : 0 });
        if (this.fail) throw Error('layout failed');
      };
    }
  }
  const left = surface(),
    right = surface();
  const first = new Panel(left),
    second = new Panel(right);
  const app = new Muser([first, second]);
  const hits: string[] = [];
  first.tile.addEventListener('click', ({ x }) => hits.push('first-' + x));
  second.tile.addEventListener('click', ({ x }) => hits.push('second-' + x));
  app.render();
  first.fail = true;
  const frame = Promise.allSettled([first.setState({ moved: true }), second.setState({ moved: true })]);
  expect(() => app.flush()).toThrow('layout failed');
  expect(jest.getTimerCount()).toBe(0);
  expect((await frame).map((p) => p.status)).toEqual(['rejected', 'fulfilled']);
  for (const { canvas } of [left, right]) {
    click(canvas, 20);
    click(canvas, 44);
  }
  expect(hits).toEqual(['first-20', 'second-4']);
  first.fail = false;
  const retry = first.setState({ moved: true });
  app.flush();
  await retry;
  click(left.canvas, 20);
  click(left.canvas, 44);
  expect(hits).toEqual(['first-20', 'second-4', 'first-4']);
  app.destroy();
});
