import { Element, Muser, useElement } from '../src';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = {
    clearRect: jest.fn(),
    save: jest.fn(),
    restore: jest.fn(),
    fillRect: jest.fn(),
    drawImage: jest.fn(),
    translate: jest.fn(),
  };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, ctx };
}
class Meter extends Element {
  state = { value: 1 };
  history: string[] = [];
  created() {
    this.history.push('create:' + this.state.value);
  }
  beforeRender() {
    this.history.push('before');
  }
  rendered() {
    this.history.push('ready');
  }
  updated() {
    this.history.push('update');
  }
  destroyed() {
    this.history.push('destroy');
  }
  render() {
    return () => {
      this.history.push('paint:' + this.state.value);
    };
  }
}
function clock() {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.set(++id, cb);
    return id;
  });
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  return {
    frames,
    step(time: number) {
      const callbacks = Array.from(frames.values());
      frames.clear();
      callbacks.forEach((cb) => cb(time));
    },
  };
}
afterEach(() => jest.restoreAllMocks());

test('plugins install once, release in reverse order, and root disposal is idempotent', () => {
  const { canvas } = surface();
  const root = new Meter({ canvas });
  const app = new Muser([root]);
  const install = jest.fn(() => () => {
    root.history.push('remove:a');
  });
  app
    .use(install)
    .use(install)
    .use(() => () => {
      root.history.push('remove:b');
    });
  app.render();
  app.destroy();
  app.destroy();
  expect(install).toHaveBeenCalledTimes(1);
  expect(root.history).toEqual(['create:1', 'before', 'paint:1', 'ready', 'remove:b', 'remove:a', 'destroy']);
  expect(() => app.render()).toThrow(/destroyed/);
});

test('animated values reach the exact endpoint; infinite motion is cancellable', () => {
  const timer = clock();
  jest.spyOn(performance, 'now').mockReturnValue(0);
  const root = new Meter(surface());
  root.init({});
  root.smoothState({ value: 9 }, 100);
  timer.step(50);
  expect(root.state.value).toBe(5);
  timer.step(100);
  timer.step(116);
  expect(root.state.value).toBe(9);
  expect(root.history.slice(-2)).toEqual(['paint:9', 'update']);
  const stop = root.infiniteState({ value: 2 });
  timer.step(132);
  stop();
  timer.step(148);
  expect(root.state.value).toBe(11);
  expect(timer.frames.size).toBe(0);
});

test('destroy cancels pending work and settles the pending update', async () => {
  const timer = clock();
  const root = new Meter(surface());
  root.init({});
  root.infiniteState({ value: 1 });
  const pending = root.setState({ value: 20 });
  root.destroy();
  await pending;
  expect(timer.frames.size).toBe(0);
  expect(root.history).not.toContain('paint:20');
});

test('uncached children redraw on each paste and disconnect on parent destroy', () => {
  const child = surface();
  class Root extends Element {
    render() {
      const tile = useElement(Meter, {
        key: 'tile',
        canvas: child.canvas,
        width: 10,
        height: 10,
        cache: false,
      });
      return () => {
        tile({}).paste().paste({ x: 10 });
      };
    }
  }
  const root = new Root(surface());
  root.init({});
  expect(child.ctx.clearRect).toHaveBeenCalledTimes(2);
  const tile = root.childMap.tile;
  root.destroy();
  expect(tile.disposed).toBe(true);
});

test('frame failures reject the pending update and later updates still work', async () => {
  const timer = clock();
  class Broken extends Element {
    state = { value: 0 };
    render() {
      return () => {
        if (this.state.value === 1) throw Error('bad frame');
      };
    }
  }
  const root = new Broken(surface());
  root.init({});
  const pending = root.setState({ value: 1 });
  timer.step(10);
  await expect(pending).rejects.toThrow('bad frame');
  const retry = root.setState({ value: 2 });
  timer.step(20);
  await retry;
  expect(root.state.value).toBe(2);
});

test('a redundant setState joins the outstanding frame, including its error', async () => {
  const timer = clock();
  const root = new Meter(surface());
  root.init({});
  const first = root.setState({ value: 2 });
  const duplicate = root.setState({ value: 2 });
  expect(timer.frames.size).toBe(1);
  const done = jest.fn();
  const check = Promise.allSettled([first, duplicate]);
  void duplicate.then(done, done);
  await Promise.resolve();
  const early = done.mock.calls.length;
  const failure = new Error('lost resource');
  root.beforeRender = () => {
    throw failure;
  };
  timer.step(10);
  expect(early).toBe(0);
  expect(await check).toEqual([first, duplicate].map(() => ({ status: 'rejected', reason: failure })));
  expect(timer.frames.size).toBe(0);
  root.beforeRender = () => {};
  const retry = root.setState({ value: 2 });
  timer.step(20);
  await retry;
  expect(root.history.slice(-2)).toEqual(['paint:2', 'update']);
});

test.each([{ recovered: true }, { branch: true }])('a failed branch can retry with %j', async (patch) => {
  const timer = clock();
  let broken = true;
  class Panel extends Element {
    state = { branch: false, recovered: false };
    output = '';
    render() {
      return () => {
        if (this.state.branch && !this.state.recovered && broken) throw Error('interrupted');
        this.output = this.state.branch ? 'new' : 'old';
      };
    }
  }
  const root = new Panel(surface());
  root.init({});
  const frame = root.setState({ branch: true });
  timer.step(10);
  await expect(frame).rejects.toThrow('interrupted');
  expect(timer.frames.size).toBe(0);
  broken = false;
  const retry = root.setState(patch);
  timer.step(20);
  await retry;
  expect(root.output).toBe('new');
  await root.setState(patch);
  expect(timer.frames.size).toBe(0);
});

test('a newly active dependency changed during paint schedules a follow-up frame', async () => {
  const timer = clock();
  class Branch extends Element {
    state = { show: false, n: 0 };
    paints: number[] = [];
    next?: Promise<void>;
    render() {
      return () => {
        if (!this.state.show) return;
        const n = this.state.n;
        this.paints.push(n);
        if (!n) this.next = this.setState({ n: 1 });
      };
    }
  }
  const root = new Branch(surface());
  root.init({});
  const first = root.setState({ show: true });
  timer.step(10);
  await first;
  expect(root.paints).toEqual([0]);
  timer.step(20);
  await root.next;
  expect(root.paints).toEqual([0, 1]);
  expect(timer.frames.size).toBe(0);
});

test.each([true, false])('a first placement can enqueue child work with direct=%s', async (direct) => {
  const timer = clock();
  class Tile extends Meter {
    first?: Promise<void>;
    rendered() {
      this.first = this.setState({ value: 7 });
    }
  }
  class Parent extends Element {
    child = new Tile({ ...surface(), width: 10, height: 10, direct });
    render() {
      const { child } = this.childs;
      return () => {
        child({}).paste();
      };
    }
  }
  const root = new Parent(surface());
  root.init({});
  timer.step(10);
  await root.child.first;
  expect(root.child.history).toContain('paint:7');
  expect(timer.frames.size).toBe(0);
});

test('own-property checks and top-level writes and deletions stay reactive', async () => {
  const timer = clock();
  class Fields extends Element {
    state: { label?: string } = {};
    log: string[] = [];
    render() {
      return () => {
        this.log.push(
          Object.prototype.hasOwnProperty.call(this.state, 'label') ? String(this.state.label) : 'absent'
        );
      };
    }
  }
  const root = new Fields(surface());
  root.init({});
  const frame = root.setState({ label: undefined });
  timer.step(10);
  await frame;
  root.state.label = 'B';
  const duplicate = root.setState({ label: 'B' });
  timer.step(20);
  await duplicate;
  delete root.state.label;
  timer.step(30);
  expect(root.log).toEqual(['absent', 'undefined', 'B', 'absent']);
});

test('a parent painter can observe child state and drop the subscription when hidden', async () => {
  const timer = clock();
  class Source extends Element {
    state = { count: 0 };
    render() {
      return () => {};
    }
  }
  class Summary extends Element<{ visible: boolean }> {
    child = new Source(surface());
    seen: number[] = [];
    render() {
      const { child } = this.childs;
      return () => {
        child({}).paste();
        this.seen.push(this.props.visible ? this.child.state.count : -1);
      };
    }
  }
  const root = new Summary(surface());
  root.init({ visible: true });
  const update = root.child.setState({ count: 1 });
  timer.step(10);
  await update;
  expect(root.seen).toEqual([0, 1]);
  root.init({ visible: false });
  const hidden = root.child.setState({ count: 2 });
  expect(timer.frames.size).toBe(0);
  await hidden;
  root.init({ visible: true });
  expect(root.seen).toEqual([0, 1, -1, 2]);
});

test('a cached child that reads parent state updates even with unchanged props', async () => {
  const timer = clock();
  class Summary extends Element {
    seen: number[] = [];
    render() {
      return () => {
        this.seen.push(root.state.count);
      };
    }
  }
  class Parent extends Element {
    state = { count: 0 };
    child = new Summary(surface());
    render() {
      const { child } = this.childs;
      return () => {
        child({}).paste();
      };
    }
  }
  const root = new Parent(surface());
  root.init({});
  const update = root.setState({ count: 1 });
  timer.step(10);
  await update;
  expect(root.child.seen).toEqual([0, 1]);
  root.child.destroy();
  const after = root.setState({ count: 2 });
  expect(timer.frames.size).toBe(0);
  await after;
});

test('different placements share observed keys and ignore scratch writes', async () => {
  const timer = clock();
  class Tile extends Element<{ left: boolean }> {
    state = { scratch: false };
    seen: number[] = [];
    render() {
      return () => {
        void this.setState({ scratch: this.props.left });
        this.seen.push(this.props.left ? root.state.count : -1);
      };
    }
  }
  class Board extends Element {
    state = { count: 0 };
    tile = new Tile(surface());
    render() {
      const { tile } = this.childs;
      return () => {
        tile({ left: true }).paste();
        tile({ left: false }).paste({ x: 10 });
      };
    }
  }
  const root = new Board(surface());
  root.init({});
  const update = root.setState({ count: 1 });
  timer.step(10);
  await update;
  expect(root.tile.seen).toEqual([0, -1, 1, -1]);
  expect(timer.frames.size).toBe(0);
});

test('a parent can observe state after binding a child and before its first paste', async () => {
  const timer = clock();
  class Board extends Element {
    child = new Meter(surface());
    seen: number[] = [];
    render() {
      const { child } = this.childs;
      return () => {
        this.seen.push(this.child.state.value);
        child({}).paste();
      };
    }
  }
  const root = new Board(surface());
  root.init({});
  const update = root.child.setState({ value: 3 });
  timer.step(10);
  await update;
  expect(root.seen).toEqual([1, 3]);
});

test('a scheduler failure rejects and an identical write can retry', async () => {
  const timer = clock();
  const root = new Meter(surface());
  root.init({});
  jest.mocked(window.requestAnimationFrame).mockImplementationOnce(() => {
    throw Error('unavailable');
  });
  await expect(root.setState({ value: 2 })).rejects.toThrow('unavailable');
  const retry = root.setState({ value: 2 });
  expect(timer.frames.size).toBe(1);
  timer.step(10);
  await retry;
  expect(root.history).toContain('paint:2');
});

test('a direct update stops listening to fields from a previous branch', async () => {
  const timer = clock();
  class Toggle extends Element {
    state = { show: true, n: 0 };
    render() {
      return () => {
        if (this.state.show) void this.state.n;
      };
    }
  }
  class Board extends Element {
    tile = new Toggle({ ...surface(), width: 10, height: 10 });
    render() {
      const { tile } = this.childs;
      return () => {
        tile({}).paste();
      };
    }
  }
  const root = new Board(surface());
  root.init({});
  expect(root.tile.canRenderDirect()).toBe(true);
  const first = root.tile.setState({ show: false });
  timer.step(10);
  await first;
  const ignored = root.tile.setState({ n: 2 });
  expect(timer.frames.size).toBe(0);
  await ignored;
});

test('a DPR-only resize repaints inherited surfaces together and preserves explicit scales', () => {
  const inner = surface(),
    pinned = surface(),
    middle = surface();
  let paints = 0;
  class Group extends Element {
    render() {
      const item = useElement(Meter, { key: 'item', canvas: inner.canvas, width: 5, height: 6 });
      const fixed = useElement(Meter, {
        key: 'fixed',
        canvas: pinned.canvas,
        width: 5,
        height: 6,
        pixelRatio: 2,
      });
      return () => {
        item({}).paste();
        fixed({}).paste({ x: 5 });
      };
    }
  }
  class Root extends Element {
    render() {
      const group = useElement(Group, { key: 'group', canvas: middle.canvas, width: 10, height: 6 });
      return () => {
        paints++;
        group({}).paste();
      };
    }
  }
  const root = new Root({ ...surface(), width: 10, height: 6, pixelRatio: 2 });
  root.init({});
  const item = root.childMap.group.childMap.item;
  root.resize(10, 6, 3);
  expect(root.childMap.group.childMap.item).toBe(item);
  expect([root.canvas.width, middle.canvas.width, inner.canvas.width, pinned.canvas.width]).toEqual([
    30, 30, 15, 10,
  ]);
  expect(inner.canvas.style.width).toBe('5px');
  root.resize(10, 6, 3);
  expect(paints).toBe(2);
  expect(() => root.resize(11, 7, 0)).toThrow(RangeError);
  expect([root.PR, root.config.width, item.PR]).toEqual([3, 10, 3]);
  root.resize(10, 6, 1.5);
  expect([root.canvas.height, middle.canvas.height, inner.canvas.height, pinned.canvas.height]).toEqual([
    9, 9, 9, 12,
  ]);
  expect(paints).toBe(3);
  root.destroy();
});
