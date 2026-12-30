import { Element, Muser } from '../src';

class Meter extends Element {
  state = { value: 0 };
  render() {
    return () => {
      void this.state.value;
    };
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test('a failing plugin cannot strand later cleanups, animations or pending updates', async () => {
  const canvas = document.createElement('canvas');
  const ctx = { save() {}, restore() {}, clearRect() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  const root = new Meter({ canvas });
  const app = new Muser([root]);
  const order: string[] = [];
  root.destroyed = () => order.push('root');
  app.use(() => () => order.push('first'));
  app.use(() => () => {
    order.push('second');
    app.destroy();
    throw Error('plugin failed');
  });
  app.render();
  const pending = root.setState({ value: 1 });
  root.infiniteState({ value: 1 });
  expect(jest.getTimerCount()).toBe(2);
  expect(() => app.destroy()).toThrow('plugin failed');
  app.destroy();
  expect(order).toEqual(['second', 'first', 'root']);
  expect(jest.getTimerCount()).toBe(0);
  await expect(pending).resolves.toBeUndefined();
});

test('throwing child hooks still release siblings, parents and other roots exactly once', () => {
  const root = new Meter();
  const other = new Meter();
  const first = new Meter();
  const second = new Meter();
  Object.assign(root.childMap, { first, second });
  const order: string[] = [];
  first.destroyed = () => {
    order.push('first');
    throw Error('child failed');
  };
  second.destroyed = () => order.push('second');
  root.destroyed = () => {
    order.push('root');
    throw Error('parent failed');
  };
  other.destroyed = () => order.push('other');
  const app = new Muser([root, other]);
  expect(() => app.destroy()).toThrow('child failed');
  app.destroy();
  root.destroy();
  expect(order).toEqual(['first', 'second', 'root', 'other']);
});

test('motion started during or after disposal is inert and still returns a cancellation function', () => {
  const root = new Meter();
  root.destroyed = () => {
    root.infiniteState({ value: 1 });
  };
  root.destroy();
  const smooth = root.smoothState({ value: 10 }, 100);
  const infinite = root.infiniteState({ value: 2 });
  expect(jest.getTimerCount()).toBe(0);
  smooth();
  infinite();
});
