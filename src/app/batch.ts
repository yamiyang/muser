import type { Branch, Statistics } from './tree';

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
          !drawing.ctx &&
          drawing.ops.length < 4096 &&
          (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
        ) {
          if (key !== 'fillStyle') drawing.styled = true;
          drawing.ops.push(key, value);
        } else Reflect.set(drawing.local(), key, value);
      },
    });
  }
  for (const key of Object.keys(paths) as Method[]) {
    const count = paths[key];
    const text = key === 'fillText' || key === 'strokeText';
    Object.defineProperty(proto, key, {
      value(this: Facade, ...args: unknown[]) {
        const drawing = this[owner];
        if (
          !drawing.ctx &&
          drawing.ops.length < 4096 &&
          args.length === count &&
          (!text || typeof args[0] === 'string') &&
          (key !== 'arcTo' || (typeof args[4] === 'number' && args[4] >= 0))
        ) {
          let i = text ? 1 : 0;
          while (i < count && Number.isFinite(args[i])) i++;
          if (i === count) {
            if (text) {
              if (drawing.end && (drawing.styledPrefix || key !== 'fillText')) drawing.split = false;
              drawing.text = true;
            }
            drawing.ops.push(key, ...(args as Entry[]));
            if (
              key === 'fill' ||
              key === 'stroke' ||
              key === 'strokeRect' ||
              (key === 'fillRect' && (drawing.end || args.some((n) => !Number.isInteger(n))))
            ) {
              drawing.end = drawing.ops.length;
              if (drawing.text) drawing.split = false;
              drawing.styledPrefix = drawing.styled;
            }
            return;
          }
        }
        const ctx = drawing.local();
        return Reflect.apply(ctx[key], ctx, args);
      },
    });
  }
  return proto;
}

// Chromium and WebKit can round the very same antialiased path differently
// after translation. Rasterize vector runs once at the original local origin.
// Keep this bounded and owned by one application, never a global image cache.
interface Tiles {
  images: Map<string, OffscreenCanvasRenderingContext2D>;
  area: number;
}
const tiles = new WeakMap<Statistics, Tiles>();

export class Drawing {
  end = 0;
  split = true;
  text = false;
  styled = false;
  styledPrefix = false;
  private image?: OffscreenCanvasRenderingContext2D;
  readonly ops: Entry[] = [];
  readonly facade: Facade;
  ctx?: Context;
  private width = 0;
  private height = 0;
  private ratio = 0;
  private token?: object;
  private drawing = false;
  constructor() {
    this.facade = Object.create((prototype ??= makePrototype()), { [owner]: { value: this } });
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
    if (!cache) tiles.set(stats, (cache = { images: new Map(), area: 0 }));
    const key = w + ',' + h + ',' + this.ratio + ':' + JSON.stringify(this.ops.slice(0, this.end));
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
      this.replay(ctx);
      this.ops.length = 0;
      if (!this.drawing) ctx.restore();
    }
    return this.ctx;
  }
  paint(
    node: Branch,
    stats: Statistics,
    dest: Context,
    x: number,
    y: number,
    ratio: number,
    inline: boolean
  ) {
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
      this.ops.length = 0;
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
        this.ctx?.beginPath();
        this.ctx?.restore();
      }
    } else stats.replays++;
    const tile =
      inline && this.end && !this.ctx ? this.vector(stats, width * ratio, height * ratio) : undefined;
    if (this.ctx || !inline || (this.end && !tile)) {
      const source = this.local().canvas;
      if (source.width && source.height) dest.drawImage(source, x, y, width * ratio, height * ratio);
      return;
    }
    stats.batchedPainters++;
    if (tile) {
      dest.drawImage(tile.canvas, x, y);
      if (!this.text) return;
    }
    this.begin(dest, x, y);
    try {
      if (tile) dest.fillStyle = tile.fillStyle;
      dest.rect(0, 0, width, height);
      dest.clip();
      dest.beginPath();
      this.replay(dest, this.end);
    } finally {
      dest.beginPath();
      dest.restore();
    }
  }
}

// An ordered run on either axis provides a linear-time proof of disjointness.
// Fractional device pixels require the original offscreen resampling step.
export function canShare(node: Branch, first: number, past: number, scroll: number, ratio: number) {
  // A document canvas can inherit CSS direction, em units, and currentColor.
  // Its context must never substitute for the children's private offscreen state.
  if (!node.parent || past - first < 2 || node.style.backgroundColor || typeof OffscreenCanvas !== 'function')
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
    } else if (child.spec.type === 'text') return false;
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
  return count >= 2;
}
