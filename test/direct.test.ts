import { Element, Muser, type Brush } from '../src';
import { OcclusionIndex } from '../src/render/occlusion';
import { haveOverlay, type Placement } from '../src/render/renderTree';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = {
    save: jest.fn(),
    restore: jest.fn(),
    translate: jest.fn(),
    rotate: jest.fn(),
    drawImage: jest.fn(),
    clearRect: jest.fn(),
    fillRect: jest.fn(),
    beginPath: jest.fn(),
    clip: jest.fn(),
  };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, ctx };
}
class Tile extends Element {
  state = { color: 'red' };
  paints = 0;
  render() {
    return (b: Brush) => {
      this.paints++;
      b.rect([0, 0, 10, 10], { fillStyle: this.state.color });
    };
  }
}
const tile = (alpha = false) => new Tile({ canvas: surface().canvas, width: 10, height: 10, alpha });
class Stack extends Element<{ mode: string }> {
  tile = tile();
  cover = tile();
  paints = 0;
  render() {
    const { tile, cover } = this.childs;
    return (b: Brush) => {
      const mode = this.props.mode;
      this.paints++;
      if (mode === 'behind') cover({}).paste({ x: 4 });
      if (mode === 'background') b.rect([0, 0, 30, 20], { fillStyle: 'red' });
      if (mode === 'raw') b.ctx.clip();
      const child = tile({});
      if (mode === 'rotate') child.rotate({ angle: 0.2 });
      if (mode === 'effect') child.process(() => {});
      if (mode === 'slot') child.slot(() => {});
      child.paste({ x: mode === 'fractional' ? 0.5 : 0 });
      if (mode === 'twice') child.paste({ x: 20 });
      if (mode === 'overlap') cover({}).paste({ x: 9 });
      if (mode === 'edge') cover({}).paste({ x: 10 });
      if (mode === 'after') b.rect([0, 0, 4, 4], { fillStyle: 'white' });
    };
  }
}

test('paint order, exact overlap, alpha and conservative barriers decide direct eligibility', () => {
  const root = new Stack({ canvas: surface().canvas, width: 30, height: 20, alpha: true });
  expect(root.tile.canRenderDirect()).toBe(false);
  for (const mode of ['edge', 'behind', 'background']) {
    root.init({ mode });
    expect(root.tile.canRenderDirect()).toBe(true);
  }
  for (const mode of ['overlap', 'after', 'raw', 'fractional', 'rotate', 'effect', 'slot', 'twice']) {
    root.init({ mode });
    expect(root.tile.canRenderDirect()).toBe(false);
  }
  root.init({ mode: 'edge' });
  expect(root.tile.canRenderDirect()).toBe(true);
  root.config.direct = false;
  expect(root.tile.canRenderDirect()).toBe(false);
  root.destroy();
  const transparent = new Stack({ canvas: surface().canvas, width: 30, height: 20, alpha: true });
  transparent.tile = tile(true);
  for (const mode of ['edge', 'behind', 'background']) {
    transparent.init({ mode });
    expect(transparent.tile.canRenderDirect()).toBe(mode === 'edge');
  }
});

test('flush coalesces target changes and falls back atomically if one of the targets is covered', async () => {
  const { canvas, ctx } = surface();
  const root = new Stack({ canvas, width: 30, height: 20, alpha: true });
  const app = new Muser([root]);
  app.render({ mode: 'edge' });
  const first = root.tile.setState({ color: 'blue' });
  const second = root.tile.setState({ color: 'green' });
  const third = root.cover.setState({ color: 'green' });
  ctx.drawImage.mockClear();
  expect(app.flush()).toBe(2);
  expect(app.flush()).toBe(0);
  await Promise.all([first, second, third]);
  expect(root.paints).toBe(1);
  expect(root.tile.paints).toBe(2);
  expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  app.render({ mode: 'overlap' });
  const a = root.cover.setState({ color: 'blue' }),
    b = root.tile.setState({ color: 'red' });
  expect(app.flush()).toBe(0);
  await Promise.all([a, b]);
  expect(root.paints).toBe(3);
  expect(root.tile.paints).toBe(3);
  expect(root.cover.paints).toBe(3);
  app.destroy();
  expect(() => app.flush()).toThrow(/destroyed/);
});

test('queued state cannot reuse old geometry after a simultaneous parent change', async () => {
  const root = new Stack({ canvas: surface().canvas, width: 30, height: 20 });
  const app = new Muser([root]);
  app.render({ mode: 'edge' });
  const pending = root.tile.setState({ color: 'blue' });
  app.render({ mode: 'overlap' });
  expect(app.flush()).toBe(0);
  await pending;
  expect(root.paints).toBe(2);
  expect(root.tile.paints).toBe(2);
  expect(root.tile.canRenderDirect()).toBe(false);
});

test('reading a stale ancestor surface materializes its latest contents once without repainting the root', async () => {
  class Root extends Element {
    row = new Stack({ canvas: surface().canvas, width: 30, height: 20, alpha: true });
    paints = 0;
    render() {
      const { row } = this.childs;
      return () => {
        this.paints++;
        row({ mode: 'edge' }).paste({ x: 10, y: 10 });
      };
    }
  }
  const root = new Root({ canvas: surface().canvas, width: 60, height: 40 });
  const app = new Muser([root]);
  app.render();
  const pending = root.row.tile.setState({ color: 'blue' });
  expect(app.flush()).toBe(1);
  await pending;
  expect(root.row.paints).toBe(1);
  expect(root.row.canvas).toBe(root.row.canvas);
  expect(root.row.paints).toBe(2);
  expect(root.paints).toBe(1);
});

test('bucketed candidates agree with a full reverse-order scan, also for oversized items and moving descendants', () => {
  const items: Placement[] = Array.from({ length: 640 }, (_, i) => ({
    x: ((i * 211) % 1301) - 140,
    y: ((i * 79) % 771) - 60,
    w: i === 555 ? 9000 : 17 + (i % 25),
    h: 31,
    child: {} as Element,
    radians: 0,
    plain: true,
    nested: [],
  }));
  const index = new OcclusionIndex(items, -1);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    expect(index.locate(item.child)).toBe(item);
    for (const transparent of [true, false])
      for (const dx of [0, 1, 3]) {
        const box = dx ? { x: item.x + dx, y: item.y + dx, w: 7, h: 9 } : item;
        const expected = !items.some(
          (other, j) => i !== j && (transparent || j > i) && haveOverlay(box, other)
        );
        expect(index.exposed(item, item.child, box, transparent)).toBe(expected);
      }
  }
});

test('an opaque intermediate context cannot be bypassed by a transparent descendant', () => {
  class Scene extends Element {
    row = new Stack({ canvas: surface().canvas, width: 30, height: 20, alpha: true });
    render() {
      const { row } = this.childs;
      return () => {
        row({ mode: 'edge' }).paste();
      };
    }
  }
  const scene = new Scene({ canvas: surface().canvas, width: 30, height: 20, alpha: true });
  scene.row.tile = tile(true);
  Object.assign(scene.row.canvas.getContext('2d')!, { getContextAttributes: () => ({ alpha: false }) });
  scene.init({});
  expect(scene.row.tile.canRenderDirect()).toBe(false);
  scene.destroy();
});

test('grouping follows translucent overlap chains through grid buckets and oversized items', () => {
  const items: Placement[] = Array.from({ length: 420 }, (_, i) => ({
    x: (i % 7) * 18 + 60,
    y: Math.floor(i / 7) * 64,
    w: 20,
    h: 9,
    child: {} as Element,
    radians: 0,
    plain: true,
    nested: [],
  }));
  items[12].w = 9000;
  const index = new OcclusionIndex(items, -1);
  for (const seed of [0, 6, 8, 12, 77, 400]) {
    const expected = new Set([items[seed], items[40]]);
    for (const p of expected) for (const q of items) if (haveOverlay(p, q)) expected.add(q);
    const result = index.connected(new Set([items[seed], items[40]]));
    expect(result).toEqual(expected);
    expect(result?.size).toBe(14);
  }
});

test('an extremely dense cluster abandons grouping instead of returning a partial closure', () => {
  const items: Placement[] = Array.from({ length: 160 }, () => ({
    x: 1,
    y: 1,
    w: 512,
    h: 516,
    child: {} as Element,
    radians: 0,
    plain: true,
    nested: [],
  }));
  expect(new OcclusionIndex(items, -1).connected(new Set([items[0]]))).toBeUndefined();
});
