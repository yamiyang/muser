import { Element, Muser, useElement, type Brush } from '../src';
import { Sprites, type Label } from '../src/render/sprites';

const label: Label = {
  value: 'A',
  font: '12px monospace',
  align: 'center',
  baseline: 'middle',
  x: 4,
  y: 4,
  color: '#111111',
};
const box = { width: 8, height: 8, radius: null, color: '#ffeeff' };
const original = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
let available = true;
let lost = false;
let count = 0;
class Surface {
  constructor(public width: number, public height: number) {
    if (!available) throw Error('allocation failed');
    count++;
  }
  getContext() {
    return {
      canvas: this,
      clearRect() {},
      save() {},
      restore() {},
      drawImage() {},
      fillRect() {},
      fillText() {},
      measureText: () => ({ width: 4 }),
      isContextLost: () => lost,
    };
  }
}
beforeEach(() => {
  count = 0;
  lost = false;
  available = true;
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Surface });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'OffscreenCanvas', original);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  jest.restoreAllMocks();
});

test('a failed allocation or lost context never becomes a shared cache hit', () => {
  const pool = new Sprites();
  pool.get(box, label);
  available = false;
  expect(pool.get(box, label)).toBeUndefined();
  available = true;
  const first = pool.get(box, label);
  expect(first).toBeDefined();
  lost = true;
  expect(pool.get(box, label)).toBeUndefined();
  lost = false;
  const replacement = pool.get(box, label);
  expect(replacement).toBeDefined();
  expect(replacement).not.toBe(first);
  expect(pool.get(box, label)).toBe(replacement);
});

test.each([
  [128, 64],
  [8, 1024],
])('shared bitmap admission is bounded for %i-pixel tiles', (size, limit) => {
  const pool = new Sprites();
  const fill = { ...box, width: size, height: size };
  for (let n = 0; n < limit + 50; n++) {
    const run = { ...label, value: String(n) };
    pool.get(fill, run);
    const image = pool.get(fill, run);
    expect(!!image).toBe(n < limit);
  }
  expect(count).toBe(limit);
});

test('sparse edits avoid packing and promotion retains previously published pictures', () => {
  const pool = new Sprites();
  const run = (n: number) => pool.get(box, { ...label, value: String(n) }, true)!;
  const old = Array.from({ length: 12 }, (_, i) => run(i));
  expect(old.every((image) => !image.region)).toBe(true);
  expect(run(11)).toBe(old[11]);
  expect(pool.beginBatch(true)).toBe(pool);
  const dense = Array.from({ length: 12 }, (_, i) => run(i));
  expect(dense[11].region).toBeDefined();
  expect(dense[11].canvas).toBe(dense[10].canvas);
  expect(dense[11].canvas).not.toBe(old[11].canvas);
  expect(old[11].canvas.width).toBe(8);
  expect(pool.beginBatch()).toBe(pool);
  expect(run(11)).toBe(dense[11]);
});

test('a continuous stream of unique labels backs off, then samples again', () => {
  const pool = new Sprites();
  for (let i = 0; i < 1024; i++) pool.get(box, { ...label, value: String(i) });
  expect(count).toBe(0);
  for (let i = 0; i < 8; i++) expect(pool.beginBatch()).toBeUndefined();
  expect(pool.beginBatch()).toBe(pool);
});

test('loss rejects the pending frame and restoration invalidates a cached root; detach removes the listener', async () => {
  const canvas = document.createElement('canvas');
  let visible = '';
  const ctx = {
    save() {},
    restore() {},
    clearRect() {
      visible = '';
    },
    fillStyle: '',
    fillRect() {
      visible = this.fillStyle;
    },
    isContextLost: () => lost,
  };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  class Row extends Element {
    state = { color: '#ff0000' };
    render() {
      return (b: Brush) => b.rect([0, 0, 4, 4], { fillStyle: this.state.color });
    }
  }
  const root = new Row({ canvas, width: 4, height: 4 });
  const app = new Muser([root]);
  app.render();
  lost = true;
  const failed = root.setState({ color: '#00ff00' });
  const check = Promise.allSettled([failed]);
  expect(() => app.flush()).toThrow(/context.*lost/i);
  expect((await check)[0].status).toBe('rejected');
  lost = false;
  canvas.dispatchEvent(new Event('contextrestored'));
  app.flush();
  expect(visible).toBe('#00ff00');
  visible = '';
  canvas.dispatchEvent(new Event('contextrestored'));
  app.flush();
  expect(visible).toBe('#00ff00');
  app.destroy();
  const raf = jest.spyOn(window, 'requestAnimationFrame');
  canvas.dispatchEvent(new Event('contextrestored'));
  expect(raf).not.toHaveBeenCalled();
});

test('a lost deferred picture and unavailable fallback reject publication; retained pixels allow retry', () => {
  class LabelTile extends Element {
    render() {
      return (b: Brush) => {
        b.rect([0, 0, 8, 8], { fillStyle: box.color });
        b.paintLabel(label);
      };
    }
    rendered() {
      lost = true;
    }
  }
  class Board extends Element {
    render() {
      const tile = useElement(LabelTile, { alpha: true, width: 8, height: 8 });
      return () => tile({}).paste();
    }
  }
  const canvas = document.createElement('canvas');
  const ctx = { save() {}, restore() {}, clearRect() {}, drawImage: jest.fn() };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  const root = new Board({ canvas, width: 8, height: 8, pixelRatio: 1 });
  expect(() => root.init({})).toThrow(/context lost/);
  expect(ctx.drawImage).not.toHaveBeenCalled();
  lost = false;
  root.init({});
  expect(ctx.drawImage).toHaveBeenCalledTimes(1);
  root.destroy();
});
