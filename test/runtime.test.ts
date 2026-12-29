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
      const tile = useElement(Meter, { key: 'tile', canvas: child.canvas, width: 10, height: 10, cache: false });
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
