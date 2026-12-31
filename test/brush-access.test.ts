import { Element } from '../src';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = { clearRect() {}, save() {}, restore() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, width: 100, height: 40, ctx };
}

class Leaf extends Element {
  render() {
    return () => {};
  }
}

test('brush own accessors remain bound through inheritance, spread and reflection', () => {
  const a = surface();
  const b = surface();
  const first = new Leaf(a);
  const second = new Leaf(b);
  const brush = first.brush;
  const child = Object.create(brush);
  expect(child.ctx).toBe(a.ctx);
  expect(child.canvas).toBe(a.canvas);
  expect(Reflect.ownKeys(brush).slice(0, 3)).toEqual(['canvas', 'ctx', 'context']);
  expect(Object.keys(brush).slice(0, 3)).toEqual(['canvas', 'ctx', 'context']);
  const descriptor = Object.getOwnPropertyDescriptor(brush, 'context')!;
  expect(descriptor).toMatchObject({ enumerable: true, configurable: true, set: undefined });
  expect(descriptor.get!.call(second.brush)).toBe(a.ctx);
  const copy = { ...brush };
  expect(copy.ctx).toBe(a.ctx);
  expect(copy.context).toBe(a.ctx);
  expect(copy.canvas).toBe(a.canvas);
  expect(copy.rect).toBe(brush.rect);
  first.destroy();
  second.destroy();
});

test('the first brush reflection or mutation sees an ordinary configurable getter', () => {
  const first = new Leaf(surface());
  expect(Reflect.set(first.brush, 'ctx', undefined)).toBe(false);
  expect(first.brush.ctx).toBe(first.context);
  const second = new Leaf(surface());
  expect(Reflect.deleteProperty(second.brush, 'ctx')).toBe(true);
  expect(second.brush.ctx).toBeUndefined();
  expect(second.brush.context).toBe(second.context);
  const third = new Leaf(surface());
  Object.defineProperty(third.brush, 'canvas', { value: null });
  expect(third.brush.canvas).toBeNull();
  expect(Object.keys(third.brush)[0]).toBe('canvas');
  const fourth = new Leaf(surface());
  Object.freeze(fourth.brush);
  expect(Object.isFrozen(fourth.brush)).toBe(true);
  expect(fourth.brush.canvas).toBe(fourth.canvas);
  expect(fourth.brush.ctx).toBe(fourth.context);
  for (const leaf of [first, second, third, fourth]) leaf.destroy();
});
