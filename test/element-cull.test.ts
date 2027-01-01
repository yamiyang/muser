import { Element, Mot, pickAt, RootRenderer, useElement, type Brush } from '../src';
import { getCurrentRenderElement } from '../src/store/global';

// Snapshot a label at the moment of the native copy. A shared child can
// repaint the same canvas with different props several times in one frame.
const labels = new WeakMap<HTMLCanvasElement, string>();
const nativeText = jest.fn();
const nativeRect = jest.fn();
function context(canvas: HTMLCanvasElement) {
  const copies: [number, number, string | undefined][] = [];
  return {
    canvas,
    copies,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    fillStyle: '#000000',
    getTransform: () => ({ isIdentity: true }),
    save: jest.fn(),
    restore: jest.fn(),
    translate: jest.fn(),
    rotate: jest.fn(),
    clearRect: jest.fn(() => labels.delete(canvas)),
    fillRect(x: number, y: number, w: number, h: number) {
      nativeRect(x, y, w, h, this.fillStyle);
    },
    fillText(text: string) {
      nativeText(text);
      labels.set(canvas, text);
    },
    measureText(text: string) {
      return { width: String(text).length };
    },
    drawImage(source: HTMLCanvasElement, x: number, y: number) {
      copies.push([x, y, labels.get(source)]);
    },
  };
}
const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof context>>();
function surface(canvas: HTMLCanvasElement) {
  let ctx = contexts.get(canvas);
  if (!ctx) contexts.set(canvas, (ctx = context(canvas)));
  return ctx;
}
beforeEach(() => {
  jest.useFakeTimers();
  nativeText.mockClear();
  nativeRect.mockClear();
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(function (this: HTMLCanvasElement) {
      return surface(this) as unknown as CanvasRenderingContext2D;
    });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

interface Item {
  x: number;
  label: string;
  alternate?: boolean;
  other?: string;
}
class Tile extends Element<Omit<Item, 'x'>> {
  state = { n: 0, m: 0 };
  log: string[] = [];
  fail = false;
  created() {
    this.log.push('create');
  }
  beforeRender() {
    this.log.push('before');
  }
  rendered() {
    this.log.push('ready');
  }
  updated() {
    this.log.push('update');
  }
  destroyed() {
    this.log.push('destroy');
  }
  render() {
    return (brush: Brush) => {
      const label = this.props.alternate
        ? this.props.other + String(this.state.m)
        : this.props.label + String(this.state.n);
      this.log.push(label);
      if (this.fail) throw Error('tile failed');
      brush.rect([0, 0, 10, 10], { fillStyle: '#e8e8e8' });
      brush.text(label, [0, 8]);
      this.slot();
    };
  }
}

class Board extends Element<{ items: Item[] }> {
  render() {
    return () => {
      for (const item of this.props.items) {
        const tile = useElement(Tile, { key: 'same', width: 10, height: 10 });
        tile({ alternate: false, ...item }).paste({ x: item.x });
      }
    };
  }
}

test('rotated tiles keep state and cleanup while offscreen, then publish current pixels and hits', async () => {
  class Turn extends Element<{ x: number; angle: number }> {
    render() {
      const tile = useElement(Tile, { key: 'tile', width: 10, height: 10 });
      return () => tile({ label: 'A' }).rotate({ angle: this.props.angle }).paste({ x: this.props.x, y: 12 });
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Turn({ canvas, width: 40, height: 20 });
  const app = new Mot([root]);
  const ctx = surface(canvas);
  app.render({ x: 80, angle: Math.PI / 3 });
  const tile = root.childMap.tile as Tile;
  const pending = tile.setState({ n: 7 });
  app.flush();
  await pending;
  expect(tile.log).toEqual(['create', 'before', 'A0', 'ready', 'before', 'A7', 'update']);
  expect(nativeText).not.toHaveBeenCalled();
  expect(ctx.copies).toHaveLength(0);
  app.render({ x: 44, angle: Math.PI });
  expect(pickAt(root, 37, 7)?.target).toBe(tile);
  expect(ctx.copies).toEqual([[0, 0, 'A7']]);
  app.render({ x: 44, angle: 0 });
  expect(pickAt(root, 37, 7)?.target).toBe(root);
  expect(tile.log).toHaveLength(7);
  app.destroy();
  expect(tile.log.slice(7)).toEqual(['destroy']);
});

test('rotated bounds prevent direct updates only where the transformed sibling can cover pixels', async () => {
  class Pair extends Element<{ x: number; angle: number }> {
    frames = 0;
    render() {
      const tile = useElement(Tile, { key: 'tile', width: 10, height: 10, alpha: true });
      const top = useElement(Tile, { key: 'top', width: 10, height: 10 });
      return () => {
        this.frames++;
        tile({ label: 'under' }).paste({ x: 2, y: 2 });
        top({ label: 'over' }).rotate({ angle: this.props.angle }).paste({ x: this.props.x, y: 12 });
      };
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Pair({ canvas, width: 64, height: 24, alpha: true });
  const app = new Mot([root]);
  app.render({ x: 50, angle: Math.PI });
  const { tile, top } = root.childMap;
  expect(top.canRenderDirect()).toBe(false);
  expect(tile.canRenderDirect()).toBe(true);
  const pending = tile.setState({ n: 2 });
  expect(app.flush()).toBe(1);
  await pending;
  expect(root.frames).toBe(1);
  app.render({ x: 17, angle: Math.PI });
  expect(tile.canRenderDirect()).toBe(false);
  app.render({ x: 50, angle: 1e10 });
  expect(tile.canRenderDirect()).toBe(false);
  // A retained, externally configured destination invalidates the bounds proof.
  surface(canvas).shadowColor = 'red';
  app.render({ x: 50, angle: 0.4 });
  expect(tile.canRenderDirect()).toBe(false);
  app.destroy();
});

function mount(...items: Item[]) {
  const canvas = document.createElement('canvas');
  const root = new Board({ canvas, width: 40, height: 20 });
  const app = new Mot([root]);
  app.render({ items });
  return { app, root, canvas, tile: root.childMap.same as Tile, ctx: surface(canvas) };
}

test('an off-canvas child runs hooks and updates its own picture without copying it to the parent', async () => {
  const { app, tile, ctx } = mount({ x: 60, label: 'A' });
  expect(tile.log).toEqual(['create', 'before', 'A0', 'ready']);
  const first = tile.setState({ n: 1 });
  const next = tile.setState({ n: 2 });
  app.flush();
  await Promise.all([first, next]);
  expect(tile.log.slice(4)).toEqual(['before', 'A2', 'update']);
  expect(nativeText).not.toHaveBeenCalled();
  expect(nativeRect).not.toHaveBeenCalled();
  // Public access must materialize the latest frame, without rerunning the user painter.
  const exposed = tile.canvas as HTMLCanvasElement;
  expect(labels.get(exposed)).toBe('A2');
  expect(nativeText.mock.calls).toEqual([['A2']]);
  expect(nativeRect.mock.calls).toEqual([[0, 0, 10, 10, '#e8e8e8']]);
  expect(tile.log).toHaveLength(7);
  // Keeping this reference means subsequent writes must be observable immediately.
  const exposedUpdate = tile.setState({ n: 3 });
  app.flush();
  await exposedUpdate;
  expect(labels.get(exposed)).toBe('A3');
  expect(ctx.copies).toEqual([]);
  app.render({ items: [{ x: 2, label: 'A' }] });
  expect(ctx.copies).toEqual([[2, 0, 'A3']]);
  app.destroy();
});

test('prop and state branches change while hidden and follow the same key back on screen', async () => {
  const { app, tile, root, ctx } = mount({ x: 2, label: 'A', other: 'B' });
  const hidden = { x: -50, label: 'A', other: 'C' };
  app.render({ items: [hidden] });
  const unread = tile.setState({ m: 7 });
  expect(jest.getTimerCount()).toBe(0);
  await unread;
  app.render({ items: [{ ...hidden, alternate: true }] });
  expect(tile.log.slice(-3)).toEqual(['before', 'C7', 'update']);
  const count = tile.log.length;
  const ignored = tile.setState({ n: 9 });
  expect(jest.getTimerCount()).toBe(0);
  await ignored;
  expect(tile.log).toHaveLength(count);
  app.render({ items: [{ ...hidden, x: 3, alternate: true }] });
  app.render({ items: [{ ...hidden, x: 4, alternate: false }] });
  expect(root.childMap.same).toBe(tile);
  expect(ctx.copies).toEqual([
    [2, 0, 'A0'],
    [3, 0, 'C7'],
    [4, 0, 'A9'],
  ]);
  app.destroy();
});

test('multiple placements preserve earlier pictures and subscriptions across an invisible last paste', async () => {
  const items = [
    { x: 1, label: 'A' },
    { x: -30, label: 'B' },
    { x: 15, label: 'C' },
    { x: 70, label: 'D', alternate: true, other: 'Z' },
  ];
  const { app, tile, ctx } = mount(...items);
  expect(ctx.copies).toEqual([
    [1, 0, 'A0'],
    [15, 0, 'C0'],
  ]);
  expect(tile.log).toContain('B0');
  expect(tile.log).toContain('Z0');
  ctx.copies.length = 0;
  const change = tile.setState({ n: 8 });
  app.flush();
  await change;
  expect(ctx.copies).toEqual([
    [1, 0, 'A8'],
    [15, 0, 'C8'],
  ]);
  app.destroy();
});

test('one visible and one hidden paste do not publish the last props to the visible position', async () => {
  const { app, tile, ctx } = mount(
    { x: 2, label: 'first' },
    { x: 60, label: 'last', alternate: true, other: 'other' }
  );
  ctx.copies.length = 0;
  const update = tile.setState({ n: 5 });
  app.flush();
  await update;
  expect(ctx.copies).toEqual([[2, 0, 'first5']]);
  expect(tile.props.label).toBe('last');
  app.destroy();
});

test('a caller-supplied child canvas is immediately up to date even when its parent copy is clipped', () => {
  const child = document.createElement('canvas');
  class Caller extends Element {
    render() {
      const tile = useElement(Tile, { canvas: child, width: 10, height: 10 });
      return () => tile({ label: 'own' }).paste({ x: 50 });
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Caller({ canvas, width: 40, height: 20 });
  root.init({});
  expect(labels.get(child)).toBe('own0');
  expect(surface(canvas).copies).toEqual([]);
  root.destroy();
});

test('a hidden paint failure rejects the scheduled update and retrying the same state repairs the picture', async () => {
  const { app, tile, ctx } = mount({ x: 60, label: 'A' });
  tile.fail = true;
  const failed = expect(tile.setState({ n: 4 })).rejects.toThrow('tile failed');
  expect(() => app.flush()).toThrow('tile failed');
  await failed;
  expect(getCurrentRenderElement()).toBeNull();
  expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
  tile.fail = false;
  const retry = tile.setState({ n: 4 });
  app.flush();
  await retry;
  expect(tile.log.slice(-3)).toEqual(['before', 'A4', 'update']);
  app.render({ items: [{ x: 2, label: 'A' }] });
  expect(ctx.copies).toEqual([[2, 0, 'A4']]);
  app.destroy();
});

test('a manually owned child still invokes its slot and placement effect outside the parent', () => {
  const log: string[] = [];
  class Manual extends Element {
    tile = new Tile({ width: 10, height: 10 });
    render() {
      const { tile } = this.childs;
      return () =>
        tile({ x: 50, label: 'A' })
          .slot((child) => log.push(child === this.tile ? 'slot' : 'wrong child'))
          .process((parent) => log.push(parent === this ? 'effect' : 'wrong parent'))
          .paste({ x: 50 });
    }
  }
  const root = new Manual({ canvas: document.createElement('canvas'), width: 40, height: 20 });
  root.init({});
  expect(log).toEqual(['slot', 'effect']);
  root.destroy();
});

test('moving away removes the old hit target and disposal settles a pending hidden update once', async () => {
  const { app, canvas, tile } = mount({ x: 4, label: 'A' });
  const hit = jest.fn();
  tile.addEventListener('click', hit);
  const click = () => canvas.dispatchEvent(new MouseEvent('click', { clientX: 5, clientY: 3 }));
  click();
  app.render({ items: [{ x: 50, label: 'A' }] });
  click();
  app.render({ items: [{ x: 4, label: 'A' }] });
  click();
  expect(hit).toHaveBeenCalledTimes(2);
  app.render({ items: [{ x: 50, label: 'A' }] });
  const pending = tile.setState({ n: 5 });
  app.destroy();
  app.destroy();
  await pending;
  expect(tile.disposed).toBe(true);
  expect(tile.log.filter((s) => s === 'destroy')).toHaveLength(1);
  expect(jest.getTimerCount()).toBe(0);
  expect(tile.log).not.toContain('A5');
});

test('visible and hidden siblings can commit state in the same frame, then exchange places', async () => {
  class Pair extends Element<{ swap: boolean }> {
    left = new Tile({ width: 10, height: 10 });
    right = new Tile({ width: 10, height: 10 });
    render() {
      const { left, right } = this.childs;
      return () => {
        const { swap } = this.props;
        left({ label: 'L' }).paste({ x: swap ? -30 : 2 });
        right({ label: 'R' }).paste({ x: swap ? 20 : 60 });
      };
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Pair({ canvas, width: 40, height: 20 });
  const app = new Mot([root]);
  app.render({ swap: false });
  const { copies } = surface(canvas);
  copies.length = 0;
  const updates = [root.right.setState({ n: 7 }), root.left.setState({ n: 3 })];
  app.flush();
  await Promise.all(updates);
  expect(copies).toEqual([[2, 0, 'L3']]);
  expect(root.right.log).toContain('R7');
  copies.length = 0;
  app.render({ swap: true });
  expect(copies).toEqual([[20, 0, 'R7']]);
  app.destroy();
});

test('parent and hidden child keep their cross-component reads with unchanged child props', async () => {
  class Reader extends Element {
    state = { count: 0 };
    seen: string[] = [];
    render() {
      return (brush: Brush) => {
        const color = root.state.color;
        this.seen.push(color);
        brush.text(color, [0, 8]);
      };
    }
  }
  class Summary extends Element<{ x: number }> {
    state = { color: 'red' };
    reader = new Reader({ width: 10, height: 10 });
    render() {
      const { reader } = this.childs;
      return (brush: Brush) => {
        reader({}).paste({ x: this.props.x });
        brush.text(String(this.reader.state.count), [30, 8]);
      };
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Summary({ canvas, width: 40, height: 20 });
  const app = new Mot([root]);
  app.render({ x: 70 });
  const color = root.setState({ color: 'blue' });
  app.flush();
  await color;
  expect(root.reader.seen).toEqual(['red', 'blue']);
  const count = root.reader.setState({ count: 12 });
  app.flush();
  await count;
  expect(labels.get(canvas)).toBe('12');
  expect(surface(canvas).copies).toEqual([]);
  app.render({ x: 0 });
  expect(surface(canvas).copies).toEqual([[0, 0, 'blue']]);
  app.destroy();
});

test('a repeated projected surface keeps the state reads of its first projection', async () => {
  const frames: (string | undefined)[][] = [];
  class Projection extends Element {
    render() {
      const tile = useElement(Tile, { key: 'tile', width: 10, height: 10 });
      return new RootRenderer(() => {
        // Sample each texture immediately, before the same child repaints it.
        const sample = (alternate: boolean) =>
          labels.get(tile({ label: 'L', alternate, other: 'R' }).surface().canvas as HTMLCanvasElement);
        frames.push([sample(false), sample(true)]);
      });
    }
  }
  const root = new Projection({ canvas: document.createElement('canvas'), width: 20, height: 10 });
  const app = new Mot([root]);
  try {
    app.render();
    const pending = root.childMap.tile.setState({ n: 4 });
    app.flush();
    await pending;
    expect(frames).toEqual([
      ['L0', 'R0'],
      ['L4', 'R0'],
    ]);
  } finally {
    app.destroy();
  }
});

test('recording a hidden rectangle observes a style getter in the same order as a visible one', () => {
  class Swatch extends Element {
    render() {
      return (brush: Brush) => {
        let reads = 0;
        brush.rect([0, 0, 10, 10], {
          get fillStyle() {
            return reads++ ? 'blue' : 'red';
          },
        });
      };
    }
  }
  class Palette extends Element {
    render() {
      return () => {
        useElement(Swatch, { key: 'first', width: 10, height: 10 })({}).paste();
        useElement(Swatch, { key: 'second', width: 10, height: 10 })({}).paste({ x: 10 });
      };
    }
  }
  const root = new Palette({ canvas: document.createElement('canvas'), width: 10, height: 10 });
  try {
    root.init({});
    void root.childMap.second.canvas;
    expect(nativeRect.mock.calls.map((call) => call[4])).toEqual(['red', 'red']);
  } finally {
    root.destroy();
  }
});

test('hidden labels keep inherited state getters and report the displayed width', async () => {
  const widths: number[] = [];
  class Label {
    constructor(private owner: Caption) {}
    font = '12px monospace';
    color = 'red';
    align = 'left' as const;
    baseline = 'alphabetic' as const;
    x = 0;
    y = 8;
    get value() {
      return this.owner.state.text;
    }
  }
  class Caption extends Element {
    state = { text: 'A' };
    render() {
      const label = new Label(this);
      return (brush: Brush) => widths.push(brush.paintLabel(label));
    }
  }
  class List extends Element<{ x: number }> {
    render() {
      const caption = useElement(Caption, { key: 'caption', width: 40, height: 16 });
      return () => caption({}).paste({ x: this.props.x });
    }
  }
  const canvas = document.createElement('canvas');
  const root = new List({ canvas, width: 40, height: 16 });
  const app = new Mot([root]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
  function Surface(width: number, height: number) {
    return Object.assign(document.createElement('canvas'), { width, height });
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Surface });
  try {
    app.render({ x: 40 });
    const pending = root.childMap.caption.setState({ text: 'AAA' });
    app.flush();
    await pending;
    expect(widths).toEqual([1, 3]);
    app.render({ x: 0 });
    expect(surface(canvas).copies).toEqual([[0, 0, 'AAA']]);
  } finally {
    if (original) Object.defineProperty(globalThis, 'OffscreenCanvas', original);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
    app.destroy();
  }
});

test('a hidden row copies the original backing width before reusing a smaller child', () => {
  const widths: number[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
  // Use the lazy allocation path. The DOM fallback allocates at construction.
  function Surface(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    surface(canvas).drawImage = (source) => widths.push(source.width);
    return canvas;
  }
  class Row extends Element {
    render() {
      return () => {
        const tile = useElement(Tile, { key: 'tile', width: 20, height: 10 });
        tile({ label: 'first' }).paste();
        tile({ label: 'second' }, { width: 10 }).paste({ x: 20 });
      };
    }
  }
  class List extends Element {
    render() {
      return () => useElement(Row, { key: 'row', width: 30, height: 10 })({}).paste({ y: 10 });
    }
  }
  const root = new List({ canvas: document.createElement('canvas'), width: 30, height: 10 });
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Surface });
  try {
    root.init({});
    void root.childMap.row.canvas;
    expect(widths).toEqual([20, 10]);
  } finally {
    if (original) Object.defineProperty(globalThis, 'OffscreenCanvas', original);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
    root.destroy();
  }
});

test('a mounted native root cannot be adopted and destroyed by a 2D parent', () => {
  const draw = jest.fn();
  class Stage extends Element {
    render() {
      return new RootRenderer(draw);
    }
  }
  const stage = new Stage({ canvas: document.createElement('canvas'), width: 16, height: 16 });
  class Host extends Element {
    stage = stage;
    render() {
      return () => this.childs.stage({}).paste();
    }
  }
  const root = new Host({ canvas: document.createElement('canvas'), width: 16, height: 16 });
  try {
    stage.init({});
    expect(() => root.init({})).toThrow('exclusive root canvas');
    root.destroy();
    expect(stage.view.parent).toBeUndefined();
    expect(stage.disposed).toBe(false);
    expect(draw).toHaveBeenCalledTimes(1);
  } finally {
    root.destroy();
    stage.destroy();
  }
});

test('nested siblings share visibility checks only until either level changes its placements', async () => {
  class Row extends Element<{ order: string }> {
    render() {
      return () => {
        for (const [i, label] of Array.from(this.props.order).entries())
          useElement(Tile, { key: label, width: 10, height: 10, alpha: true })({ label }).paste({
            x: 10 * i,
          });
      };
    }
  }
  class Scene extends Element<{ order: string; x: number; cover?: boolean }> {
    render() {
      return () => {
        useElement(Row, { key: 'row', width: 20, height: 10, alpha: true })({
          order: this.props.order,
        }).paste({ x: this.props.x });
        if (this.props.cover)
          useElement(Tile, { key: 'top', width: 10, height: 10 })({
            label: 'cover',
          }).paste({ x: this.props.x });
      };
    }
  }
  const canvas = document.createElement('canvas');
  const root = new Scene({ canvas, width: 50, height: 20, alpha: true });
  const app = new Mot([root]);
  app.render({ order: 'AB', x: 4 });
  const { A, B } = root.childMap.row.childMap;
  const ctx = surface(canvas);
  async function update(n: number, direct = 2) {
    ctx.copies.length = 0;
    const done = Promise.all([A.setState({ n }), B.setState({ n })]);
    expect(app.flush()).toBe(direct);
    await done;
    for (const tile of [A, B] as Tile[])
      expect(tile.log.slice(-3)).toEqual(['before', tile.props.label + n, 'update']);
  }
  await update(1);
  await update(2);
  expect(ctx.copies).toEqual([
    [4, 0, 'A2'],
    [14, 0, 'B2'],
  ]);
  app.render({ order: 'BA', x: 13 });
  expect(root.childMap.row.view['previousPatch']).toBeUndefined();
  await update(3);
  expect(ctx.copies).toEqual([
    [23, 0, 'A3'],
    [13, 0, 'B3'],
  ]);
  app.render({ order: 'BA', x: 13, cover: true });
  await update(4, 0);
  expect(ctx.copies[ctx.copies.length - 1]).toEqual([13, 0, 'cover0']);
  app.destroy();
});

test('fractional grids keep the per-child bounds decision and ancestor updates', async () => {
  const hooks: string[] = [];
  class Row extends Element {
    updated() {
      hooks.push('row');
    }
    render() {
      return () => {
        for (const [i, label] of ['A', 'B'].entries())
          useElement(Tile, { key: label, width: 8.8, height: 8, alpha: true })({ label }).paste({
            x: i * 8.8,
          });
      };
    }
  }
  class Scene extends Element {
    updated() {
      hooks.push('root');
    }
    render() {
      return () => {
        useElement(Row, { key: 'row', width: 17.6, height: 8, alpha: true })({}).paste({ x: 10.4 });
      };
    }
  }
  const root = new Scene({
    canvas: document.createElement('canvas'),
    width: 28,
    height: 16,
    pixelRatio: 1.25,
    alpha: true,
  });
  const app = new Mot([root]);
  app.render();
  const { A, B } = root.childMap.row.childMap;
  // B's right edge rounds just outside the root in logical coordinates.
  expect(A.view.canRenderDirect()).toBe(true);
  expect(B.view.canRenderDirect()).toBe(false);
  const done = Promise.all([A.setState({ n: 1 }), B.setState({ n: 1 })]);
  expect(app.flush()).toBe(0);
  await done;
  expect(hooks.sort()).toEqual(['root', 'row']);
  app.destroy();
});

test('a cropped subview omits only bounded fills and fully realizes an exposed canvas', () => {
  class Sheet extends Element {
    render() {
      const tile = useElement(Tile, { key: 'tile', width: 10, height: 10 });
      return (b: Brush) => {
        b.rect([0, 0, 4, 4], { fillStyle: 'red' });
        b.rect([0, 0, 4, 4], { fillStyle: 'blue', shadowColor: 'green', shadowOffsetX: 9 });
        b.rect([0, 0, 4, 4], { fillStyle: 'gray', globalCompositeOperation: 'copy' });
        b.rect([-100000004, 0, 100000012, 4], { fillStyle: 'orange' });
        tile({ label: 'near' }).paste({ x: 15 });
      };
    }
  }
  class Root extends Element {
    render() {
      const sheet = useElement(Sheet, { key: 'sheet', width: 48, height: 12 });
      return () => sheet({}).paste({ x: -8 });
    }
  }
  const root = new Root({ canvas: document.createElement('canvas'), width: 20, height: 12 });
  try {
    root.init({});
    expect(nativeRect.mock.calls.map((c) => c[4])).toEqual(['blue', 'gray', 'orange', '#e8e8e8']);
    nativeRect.mockClear();
    void root.childMap.sheet.canvas;
    expect(nativeRect.mock.calls.map((c) => c[4])).toEqual(['red', 'blue', 'gray', 'orange']);
  } finally {
    root.destroy();
  }
});
