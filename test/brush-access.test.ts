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

test('lazy commands stay owner-bound across detached calls, reflection and user overrides', () => {
  const first = new Leaf(surface());
  const second = new Leaf(surface());
  const a = jest.fn();
  const b = jest.fn();
  first.context.fillRect = a;
  second.context.fillRect = b;
  const { rect } = first.brush;
  const inherited = Object.create(second.brush);
  const keyOrder = Reflect.ownKeys(first.brush);
  expect(rect).toBe(first.brush.rect);
  expect(rect).not.toBe(inherited.rect);
  rect.call(second.brush, [1, 2, 3, 4], { fillStyle: '#112233' });
  inherited.rect([5, 6, 7, 8], { fillStyle: '#445566' });
  expect(a.mock.calls).toEqual([[1, 2, 3, 4]]);
  expect(b.mock.calls).toEqual([[5, 6, 7, 8]]);
  expect(Object.getOwnPropertyDescriptor(first.brush, 'rect')?.value).toBe(rect);
  expect(Object.keys(first.brush)).toEqual(keyOrder);
  expect({ ...first.brush }.rect).toBe(rect);
  expect(Object.freeze(first.brush).rect).toBe(rect);
  const replacement = jest.fn();
  second.brush.rect = replacement;
  expect(inherited.rect).toBe(replacement);
  expect(Reflect.deleteProperty(second.brush, 'circle')).toBe(true);
  expect(second.brush.circle).toBeUndefined();
  expect(typeof first.brush.circle).toBe('function');
  first.destroy();
  second.destroy();
});
