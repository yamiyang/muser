import { lowerPicture, type Picture, type RenderNode } from 'motmot/core';
import { decorated } from './styles';
import type { Branch, Live, Statistics } from './tree';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// An inline painter shares a *physical* surface, never a component scope.
// Cache its local drawing commands so a sibling repaint doesn't run user code.
// Only operations independent of the destination can enter the stream. Reads,
// transforms, images, Path2D, compositing etc. promote this painter to a real,
// private context in the middle of the same draw, without retrying the callback.
const owner = Symbol('drawing');
type Facade = Context & { [owner]: Drawing };
let prototype: object | undefined;
const properties = [
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'lineCap',
  'lineJoin',
  'textAlign',
  'textBaseline',
  'font',
  'globalAlpha',
] as const;
const paths = {
  beginPath: 0,
  closePath: 0,
  moveTo: 2,
  lineTo: 2,
  rect: 4,
  fillRect: 4,
  strokeRect: 4,
  arcTo: 5,
  bezierCurveTo: 6,
  quadraticCurveTo: 4,
  fill: 0,
  stroke: 0,
  fillText: 3,
  strokeText: 3,
} as const;
type Method = keyof typeof paths;
type Property = (typeof properties)[number];
type Entry = Method | Property | string | number;
function makePrototype() {
  const native =
    typeof OffscreenCanvasRenderingContext2D === 'function'
      ? OffscreenCanvasRenderingContext2D.prototype
      : CanvasRenderingContext2D.prototype;
  // Delegate new browser APIs too. Native methods need an actual context receiver.
  const delegate = new Proxy(Object.create(native), {
    get(_, key, receiver: Facade) {
      const ctx = receiver[owner].local();
      const value = Reflect.get(ctx, key);
      return typeof value === 'function' && key !== 'constructor' ? value.bind(ctx) : value;
    },
    set(_, key, value, receiver: Facade) {
      return Reflect.set(receiver[owner].local(), key, value);
    },
  });
  const proto = Object.create(delegate);
  for (const key of properties) {
    Object.defineProperty(proto, key, {
      get(this: Facade) {
        return this[owner].local()[key];
      },
      set(this: Facade, value: unknown) {
        const drawing = this[owner];
        if (
          drawing.drawing &&
          !drawing.ctx &&
          drawing.size < 4096 &&
          (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
        ) {
          if (key !== 'fillStyle') drawing.styled = true;
          drawing.ops[drawing.size++] = key;
          drawing.ops[drawing.size++] = value;
        } else Reflect.set(drawing.local(), key, value);
      },
    });
  }
  for (const key of Object.keys(paths) as Method[]) {
    Object.defineProperty(proto, key, { value: recorder(key) });
  }
  return proto;
}

// Use fixed-arity emitters on the shared prototype. No rest arrays, spread
// calls or per-painter closures. Forward the original arguments unchanged for
// overloads, native WebIDL conversions, and errors (e.g. negative radii).
function forward(d: Drawing, key: Method, args: IArguments) {
  const ctx = d.local();
  return Reflect.apply(ctx[key], ctx, args);
}
function recorder(key: Method) {
  const count = paths[key];
  const text = key === 'fillText' || key === 'strokeText';
  return function (this: Facade) {
    const d = this[owner];
    if (
      !d.writable() ||
      arguments.length !== count ||
      (text && typeof arguments[0] !== 'string') ||
      (key === 'arcTo' && (!Number.isFinite(arguments[4]) || arguments[4] < 0))
    )
      return forward(d, key, arguments);
    const ops = d.ops;
    let i = d.size;
    ops[i++] = key;
    if (text) {
      if (d.end && (d.styledPrefix || key !== 'fillText')) d.split = false;
      d.text = true;
      ops[i++] = arguments[0];
    }
    let fractional = false;
    for (let j = text ? 1 : 0; j < count; j++) {
      const n = arguments[j];
      if (!Number.isFinite(n)) return forward(d, key, arguments);
      if (key === 'fillRect' && !Number.isInteger(n)) fractional = true;
      ops[i++] = n;
    }
    d.size = i;
    if (
      key === 'fill' ||
      key === 'stroke' ||
      key === 'strokeRect' ||
      (key === 'fillRect' && (d.end || fractional))
    )
      d.finishVector();
  };
}

// Chromium and WebKit can round the very same antialiased path differently
// after translation. Rasterize vector runs once at the original local origin.
// Keep this bounded and owned by one application, never a global image cache.
interface Tiles {
  images: Map<string, OffscreenCanvasRenderingContext2D>;
  recent: Map<
    Entry,
    {
      ops: Entry[];
      w: number;
      h: number;
      ratio: number;
      tile: OffscreenCanvasRenderingContext2D;
    }
  >;
  area: number;
}
const tiles = new WeakMap<Statistics, Tiles>();

function samePrefix(snapshot: Entry[], ops: Entry[], end: number) {
  if (snapshot.length !== end) return false;
  for (let i = 0; i < end; i++) if (!Object.is(snapshot[i], ops[i])) return false;
  return true;
}

// Keep identical text settings on the parent during a contiguous run.
// A changed style restores the initial state first: Canvas ignores invalid
// assignments and must not carry a previous sibling's values forward.
class TextRun {
  private snapshot?: Entry[];
  constructor(private readonly ctx: Context) {}
  reset() {
    if (this.snapshot) {
      this.ctx.restore();
      this.snapshot = undefined;
    }
  }
  apply(ops: Entry[], start: number) {
    const stop = ops.length - 4;
    if (stop <= start || ops[stop] !== 'fillText' || stop - start > 24 || (stop - start) % 2 !== 0) {
      this.reset();
      return start;
    }
    let i = start;
    const previous = this.snapshot;
    if (previous && previous.length === stop - start) {
      while (i < stop && previous[i - start] === ops[i]) i++;
      if (i === stop) return stop;
    }
    this.reset();
    let fill = false;
    for (i = start; i < stop; i += 2) {
      const key = ops[i];
      if (key === 'fillStyle') {
        const value = ops[i + 1];
        if (typeof value !== 'string' || !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value)) return start;
        fill = true;
      } else if (key !== 'font' && key !== 'textAlign' && key !== 'textBaseline') return start;
    }
    if (!fill) return start;
    this.snapshot = ops.slice(start, stop);
    this.ctx.save();
    for (i = start; i < stop; i += 2) Reflect.set(this.ctx, ops[i], ops[i + 1]);
    return stop;
  }
}

export class Drawing {
  end = 0;
  split = true;
  text = false;
  styled = false;
  styledPrefix = false;
  private image?: OffscreenCanvasRenderingContext2D;
  readonly ops: Entry[] = [];
  // Overwrite the last stream to keep its capacity. Readers can only observe
  // the current prefix, including a promotion in the middle of a draw.
  size = 0;
  writable() {
    return this.drawing && !this.ctx && this.size < 4096;
  }
  finishVector() {
    this.end = this.size;
    if (this.text) this.split = false;
    this.styledPrefix = this.styled;
  }

  readonly facade: Facade;
  ctx?: Context;
  private width = 0;
  private height = 0;
  private ratio = 0;
  private token?: object;
  drawing = false;
  constructor() {
    this.facade = Object.defineProperty(Object.create((prototype ??= makePrototype())), owner, {
      value: this,
    });
  }
  private begin(ctx: Context, x: number, y: number) {
    ctx.save();
    ctx.beginPath();
    ctx.setTransform(this.ratio, 0, 0, this.ratio, x, y);
  }
  private replay(ctx: Context, start = 0, stop = this.ops.length) {
    const a = this.ops as any[];
    for (let i = start; i < stop; ) {
      const op = a[i++];
      switch (op) {
        case 'beginPath':
          ctx.beginPath();
          break;
        case 'closePath':
          ctx.closePath();
          break;
        case 'fill':
          ctx.fill();
          break;
        case 'stroke':
          ctx.stroke();
          break;
        case 'moveTo':
          ctx.moveTo(a[i++], a[i++]);
          break;
        case 'lineTo':
          ctx.lineTo(a[i++], a[i++]);
          break;
        case 'fillText':
          ctx.fillText(a[i++], a[i++], a[i++]);
          break;
        case 'strokeText':
          ctx.strokeText(a[i++], a[i++], a[i++]);
          break;
        case 'arcTo':
          ctx.arcTo(a[i++], a[i++], a[i++], a[i++], a[i++]);
          break;
        case 'rect':
          ctx.rect(a[i++], a[i++], a[i++], a[i++]);
          break;
        case 'fillRect':
          ctx.fillRect(a[i++], a[i++], a[i++], a[i++]);
          break;
        case 'strokeRect':
          ctx.strokeRect(a[i++], a[i++], a[i++], a[i++]);
          break;
        case 'quadraticCurveTo':
          ctx.quadraticCurveTo(a[i++], a[i++], a[i++], a[i++]);
          break;
        case 'bezierCurveTo':
          ctx.bezierCurveTo(a[i++], a[i++], a[i++], a[i++], a[i++], a[i++]);
          break;
        default:
          Reflect.set(ctx, op, a[i++]);
      }
    }
  }
  private vector(stats: Statistics, w: number, h: number) {
    if (!this.split || this.end > 256 || w * h > 65536) return;
    if (this.image && !this.image.isContextLost?.()) return this.image;
    let cache = tiles.get(stats);
    if (!cache) tiles.set(stats, (cache = { images: new Map(), recent: new Map(), area: 0 }));
    // The first argument (often a fill color) is only a hint. Verify every
    // operation, its dimensions and scale before sharing rasterized pixels.
    const hint = this.ops[1];
    const last = cache.recent.get(hint);
    if (
      last &&
      w === last.w &&
      h === last.h &&
      this.ratio === last.ratio &&
      samePrefix(last.ops, this.ops, this.end) &&
      !last.tile.isContextLost?.()
    )
      return (this.image = last.tile);
    const ops = this.ops.slice(0, this.end);
    const key = w + ',' + h + ',' + this.ratio + ':' + JSON.stringify(ops);
    let tile = cache.images.get(key);
    if (!tile || tile.isContextLost?.()) {
      if (cache.images.size >= 128 || cache.area + w * h > 524288) return;
      tile = new OffscreenCanvas(w, h).getContext('2d') ?? undefined;
      if (!tile) return;
      // Retain the parsed fill on the immutable tile. A subsequent invalid CSS
      // assignment in a text suffix must preserve the last valid fill color.
      tile.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      this.replay(tile, 0, this.end);
      cache.images.set(key, tile);
      cache.area += w * h;
    }
    cache.recent.set(hint, { ops, w, h, ratio: this.ratio, tile });
    return (this.image = tile);
  }
  local(): Context {
    if (!this.ctx) {
      const canvas = new OffscreenCanvas(
        Math.round(this.width * this.ratio),
        Math.round(this.height * this.ratio)
      );
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Painter backing store unavailable');
      this.ctx = ctx;
      // A promoted store is private to this painter. Asking its canvas for the
      // same context must return the same logical receiver, also on later frames.
      const native = canvas.getContext;
      const facade = this.facade;
      Object.defineProperty(canvas, 'getContext', {
        configurable: true,
        writable: true,
        value(this: OffscreenCanvas, ...args: unknown[]) {
          const result = Reflect.apply(native, this, args);
          return result === ctx ? facade : result;
        },
      });
      this.begin(ctx, 0, 0);
      this.replay(ctx, 0, this.size);
      this.ops.length = this.size = 0;
      if (!this.drawing) {
        // Canvas save/restore excludes the current path. An escaped facade
        // observes the same end-of-frame reset as the private painter.
        ctx.beginPath();
        ctx.restore();
      }
    }
    return this.ctx;
  }
  record(node: Branch, stats: Statistics, ratio: number) {
    const { width, height } = node.box;
    const scope = node.scopes![node.scopes!.length - 1];
    const token = (node.paint ??= {});
    if (
      this.token !== token ||
      scope.dirty ||
      this.ratio !== ratio ||
      this.width !== width ||
      this.height !== height
    ) {
      this.end = 0;
      this.text = this.styled = this.styledPrefix = false;
      this.split = true;
      this.image = undefined;
      this.token = token;
      this.width = width;
      this.height = height;
      this.ratio = ratio;
      this.size = 0;
      const ctx = this.ctx;
      if (ctx) {
        const w = Math.round(width * ratio),
          h = Math.round(height * ratio);
        if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
          ctx.canvas.width = w;
          ctx.canvas.height = h;
        } else ctx.clearRect(0, 0, w, h);
        this.begin(ctx, 0, 0);
      }
      stats.draws++;
      scope.dirty = false;
      this.drawing = true;
      try {
        const target = this.facade;
        if (node.style.backgroundColor) {
          target.fillStyle = node.style.backgroundColor;
          target.fillRect(0, 0, width, height);
        }
        scope.observer.track(() =>
          scope.execute({ ctx: target, width, height, pixelRatio: ratio, props: node.props })
        );
      } finally {
        this.drawing = false;
        if (this.ops.length !== this.size) this.ops.length = this.size;
        this.ctx?.beginPath();
        this.ctx?.restore();
      }
      return true;
    }
    return false;
  }
  paint(node: Branch, stats: Statistics, dest: Context, x: number, y: number, ratio: number, run?: TextRun) {
    const { width, height } = node.box;
    const picture = node.live.picture;
    if (!picture?.prepared && !this.record(node, stats, ratio)) stats.replays++;
    if (picture) node.live.picture = undefined;
    const tile = run && this.end && !this.ctx ? this.vector(stats, width * ratio, height * ratio) : undefined;
    if (this.ctx || !run || (this.end && !tile)) {
      const source = this.local().canvas;
      if (source.width && source.height) dest.drawImage(source, x, y, width * ratio, height * ratio);
      return;
    }
    stats.batchedPainters++;
    if (tile) {
      dest.drawImage(tile.canvas, x, y);
      if (!this.text) return;
    }
    const start = run.apply(this.ops, this.end);
    this.begin(dest, x, y);
    try {
      if (tile && start === this.end) dest.fillStyle = tile.fillStyle;
      dest.rect(0, 0, width, height);
      dest.clip();
      dest.beginPath();
      this.replay(dest, start);
    } finally {
      dest.beginPath();
      dest.restore();
    }
  }
}

// Do not let shared text state escape into a widget, another layer, or
// the next frame. A painter may throw or promote to a private canvas here.
export function paintRun(
  node: Branch,
  first: number,
  past: number,
  scroll: number,
  ratio: number,
  stats: Statistics,
  dest: Context
) {
  const run = new TextRun(dest);
  let i = first;
  try {
    for (; i < past; i++) {
      const child = node.children[i];
      if (child.spec.type !== 'painter') break;
      const { x, y } = child.box;
      stats.visited++;
      const drawing = (child.live.drawing ??= new Drawing());
      drawing.paint(child, stats, dest, x * ratio, (y - scroll) * ratio, ratio, run);
    }
  } finally {
    run.reset();
  }
  return i;
}

// An ordered run on either axis provides a linear-time proof of disjointness.
// Fractional device pixels require the original offscreen resampling step.
export function canShare(
  node: Branch,
  first: number,
  past: number,
  scroll: number,
  ratio: number,
  flatten = false
) {
  // A document canvas can inherit CSS direction, em units, and currentColor.
  // Its context must never substitute for the children's private offscreen state.
  if (
    (!flatten && (!node.parent || past - first < 2)) ||
    decorated(node.style) ||
    node.style.backgroundColor ||
    typeof OffscreenCanvas !== 'function'
  )
    return false;
  let right = -Infinity,
    bottom = -Infinity,
    horizontal = true,
    vertical = true,
    count = 0;
  for (let i = first; i < past; i++) {
    const child = node.children[i];
    if (child.spec.type === 'painter') {
      if (child.live.element) return false;
      count++;
    } else if (
      child.spec.type === 'text' ||
      (flatten &&
        (child.live.element ||
          (child.spec.type !== 'row' && child.spec.type !== 'column' && child.spec.type !== 'view')))
    )
      return false;
    const { x, y, width, height } = child.box;
    if (
      width <= 0 ||
      height <= 0 ||
      x < 0 ||
      y - scroll < 0 ||
      x + width > node.box.width ||
      y - scroll + height > node.box.height ||
      !Number.isInteger(x * ratio) ||
      !Number.isInteger((y - scroll) * ratio) ||
      !Number.isInteger(width * ratio) ||
      !Number.isInteger(height * ratio)
    )
      return false;
    horizontal &&= x >= right;
    vertical &&= y >= bottom;
    if (!horizontal && !vertical) return false;
    right = x + width;
    bottom = y + height;
  }
  return (flatten && count === 0) || (!!node.parent && count >= 2);
}

// Keep the placement on the logical owner, never on an escaped context.
// A retained canvas must not keep the application or its signal graph alive.
export class LeafPicture implements Picture {
  declare fill: Picture['fill'];
  declare label: Picture['label'];
  declare sprite: Picture['sprite'];
  declare picture: Picture['picture'];
  declare placement: Picture['placement'];
  order = 0;
  prepared = false;
  x = 0;
  y = 0;
  constructor(private live: Live, private stats: Statistics, public ratio: number) {}
  prepare() {
    const node = this.live.current!;
    const drawing = (this.live.drawing ??= new Drawing());
    if (!this.prepared && !drawing.record(node, this.stats, this.ratio)) this.stats.replays++;
    this.prepared = true;
    return !drawing.ctx && lowerPicture(this, drawing.ops, node.box.width, node.box.height, this.ratio);
  }
  published() {
    this.prepared = false;
    this.stats.batchedPainters++;
    this.sprite = this.picture = undefined;
  }
}

// Only collapse transparent containers when every ancestor proves
// containment and disjointness. Complete the proof before executing even
// one painter. A fallback must observe the same callback order and identity.
export function compose(view: RenderNode['view'], root: Branch, stats: Statistics, ratio: number) {
  const pictures: LeafPicture[] = [];
  let visited = 0,
    groups = 0;
  function collect(node: Branch, x: number, y: number): boolean {
    if (node.live.scroll || !canShare(node, 0, node.children.length, 0, ratio, true)) return false;
    let run = false;
    for (const child of node.children) {
      visited++;
      const left = x + child.box.x * ratio,
        top = y + child.box.y * ratio;
      if (child.spec.type === 'painter') {
        run = true;
        const item = (child.live.picture ??= new LeafPicture(child.live, stats, ratio));
        item.order = pictures.length;
        item.ratio = ratio;
        item.x = left;
        item.y = top;
        pictures.push(item);
      } else if (!collect(child, left, top)) return false;
    }
    if (run) groups++;
    return true;
  }
  if (!collect(root, 0, 0) || !pictures.length || !view.composePictures(pictures)) return false;
  stats.batches += groups;
  stats.visited += visited;
  return true;
}
