import type { Rectangles } from './render/webgl';
import { preparePath, type PreparedPath } from './render/paths';
import { rgb, roundPath, drawLabel, type Fill, type Label } from './render/sprites';
import { saved } from './surface';
import { captureStyle, type Command } from './render/hidden';
import type { Canvas } from './types';

type Unit = number | string;
type Coords = readonly Unit[];
const labelFields = ['font', 'color', 'align', 'baseline', 'value', 'x', 'y'] as const;
function isDataField(label: Label, key: keyof Label) {
  const descriptor = Object.getOwnPropertyDescriptor(label, key);
  return descriptor && 'value' in descriptor;
}
export type Style = Partial<
  Pick<
    CanvasRenderingContext2D,
    | 'font'
    | 'textAlign'
    | 'textBaseline'
    | 'fillStyle'
    | 'strokeStyle'
    | 'lineWidth'
    | 'lineJoin'
    | 'lineCap'
    | 'lineDashOffset'
    | 'miterLimit'
    | 'globalAlpha'
    | 'globalCompositeOperation'
    | 'imageSmoothingEnabled'
    | 'imageSmoothingQuality'
    | 'shadowColor'
    | 'shadowOffsetX'
    | 'shadowOffsetY'
    | 'shadowBlur'
  >
>;
interface Target {
  view: {
    brushContext(): CanvasRenderingContext2D;
    sampleImage(source: CanvasImageSource | OffscreenCanvas): void;
    readonly recordingFill: boolean;
    readonly boxStream?: Rectangles;
    readonly recording: boolean;
    record(command: Command, path?: Command): void;
    measureLabel(label: Label): number | undefined;
    deferFill(box: Fill): boolean;
    deferRect(x: number, y: number, w: number, h: number, color: string): boolean;
    readonly canRecordPath: boolean;
    recordPath(path: PreparedPath): boolean;
    tryLabel(label: Label): number | undefined;
  };
  context: CanvasRenderingContext2D;
  canvas: Canvas;
  PR: number;
  config: { width: number; height: number };
}

// Share stateless operations across brushes. Only the target-bound API and
// coordinate callbacks need to be allocated for each mounted component.
function unit(target: Target, value: Unit, extent: number) {
  if (typeof value === 'number') return value * target.PR;
  const amount = parseFloat(value);
  return (typeof value === 'string' && value.endsWith('%') ? (extent * amount) / 100 : amount) * target.PR;
}

function solid(style: Style) {
  if ('strokeStyle' in style || Object.keys(style).length !== 1) return;
  const field = Object.getOwnPropertyDescriptor(style, 'fillStyle');
  if (field?.enumerable && typeof field.value === 'string') return field.value as string;
}

function defer(
  target: Target,
  a: number,
  b: number,
  w: number,
  h: number,
  radius: number | null,
  style: Style
) {
  if (a !== 0 || b !== 0) return false;
  const color = solid(style);
  return !!color && target.view.deferFill({ width: w, height: h, color, radius });
}

function styled<T>(target: Target, style: Style, draw: (ctx: CanvasRenderingContext2D) => T) {
  const ctx = target.view.brushContext();
  return saved(ctx, () => {
    for (const [key, value] of Object.entries(style)) {
      if (value === undefined) continue;
      const v =
        typeof value === 'string' && value.includes('pr')
          ? value.replace(/([\d.]+)pr\b/g, (_, n) => Number(n) * target.PR + 'px')
          : value;
      Reflect.set(ctx, key, v);
    }
    return draw(ctx);
  });
}

function shape(target: Target, style: Style, trace: (ctx: CanvasRenderingContext2D) => void) {
  styled(target, style, (ctx) => {
    ctx.beginPath();
    trace(ctx);
    ctx.closePath();
    if (style.fillStyle !== undefined) ctx.fill();
    if (style.strokeStyle !== undefined) ctx.stroke();
  });
}

function accessors(target: Target) {
  return {
    get canvas() {
      return target.canvas;
    },
    get ctx() {
      return target.context;
    },
    get context() {
      return target.context;
    },
  };
}

// Keep the original own getters and key order even for inherited, reflected
// or frozen brushes. The three accessor descriptors are only needed when
// an application interacts with these properties.
class BrushAccess implements ProxyHandler<object> {
  constructor(private target?: Target) {}

  private prepare(tools: object) {
    if (!this.target) return;
    Object.defineProperties(tools, Object.getOwnPropertyDescriptors(accessors(this.target)));
    this.target = undefined;
  }

  get(tools: object, key: PropertyKey, receiver: unknown) {
    if (this.target) {
      if (key === 'ctx' || key === 'context') return this.target.context;
      if (key === 'canvas') return this.target.canvas;
    }
    return Reflect.get(tools, key, receiver);
  }

  getOwnPropertyDescriptor(tools: object, key: PropertyKey) {
    this.prepare(tools);
    return Reflect.getOwnPropertyDescriptor(tools, key);
  }

  set(tools: object, key: PropertyKey, value: unknown, receiver: unknown) {
    this.prepare(tools);
    return Reflect.set(tools, key, value, receiver);
  }

  defineProperty(tools: object, key: PropertyKey, descriptor: PropertyDescriptor) {
    this.prepare(tools);
    return Reflect.defineProperty(tools, key, descriptor);
  }

  deleteProperty(tools: object, key: PropertyKey) {
    this.prepare(tools);
    return Reflect.deleteProperty(tools, key);
  }

  preventExtensions(tools: object) {
    this.prepare(tools);
    return Reflect.preventExtensions(tools);
  }
}

export function createBrush(target: Target) {
  const x = (v: Unit) => unit(target, v, target.config.width);
  const y = (v: Unit) => unit(target, v, target.config.height);
  const box = ([a, b, w, h]: Coords): [number, number, number, number] => [x(a), y(b), x(w), y(h)];

  function recordBox(coords: Coords, radius: number | undefined, style: Style) {
    // Read style getters before testing the fill/stroke flags, exactly as
    // styled() does. No state or caller-owned arguments are read on replay.
    const { immutable, wrap } = captureStyle(style, target.PR);
    const [a, b, w, h] = radius === undefined ? box(coords) : (coords as number[]);
    const trace =
      radius === undefined
        ? undefined
        : (ctx: CanvasRenderingContext2D) => {
            ctx.beginPath();
            roundPath(ctx, a, b, w, h, radius);
            ctx.closePath();
          };
    const fill = style.fillStyle !== undefined,
      stroke = style.strokeStyle !== undefined;
    const command = wrap((ctx) => {
      if (trace) {
        trace(ctx);
        if (fill) ctx.fill();
        if (stroke) ctx.stroke();
      } else {
        if (fill) ctx.fillRect(a, b, w, h);
        if (stroke) ctx.strokeRect(a, b, w, h);
      }
    });
    if (immutable) target.view.record(command, trace);
    else command(target.view.brushContext());
  }
  function lines(segments: readonly Coords[], style: Style = {}) {
    if (target.view.canRecordPath) {
      const path = preparePath('lines', segments, style, x, y);
      if (path && target.view.recordPath(path)) return;
    }
    styled(target, style, (ctx) => {
      ctx.beginPath();
      for (const [a, b, c, d] of segments) {
        ctx.moveTo(x(a), y(b));
        ctx.lineTo(x(c), y(d));
      }
      ctx.stroke();
    });
  }
  const tools = {
    canvas: undefined,
    ctx: undefined,
    context: undefined,
    clear() {
      const ctx = target.view.brushContext();
      saved(ctx, () => {
        ctx.resetTransform();
        ctx.clearRect(0, 0, target.canvas.width, target.canvas.height);
      });
    },
    clearRect(coords: Coords) {
      if (target.view.recording) {
        const bounds = box(coords);
        target.view.record((ctx) => ctx.clearRect(...bounds));
      } else {
        const stream = target.view.boxStream;
        if (stream) {
          const bounds = box(coords);
          if (stream !== target.view.boxStream || !stream.push(...bounds, '', 0))
            target.view.brushContext().clearRect(...bounds);
        } else target.view.brushContext().clearRect(...box(coords));
      }
    },
    rect(coords: Coords, style: Style) {
      if (target.view.recording) return recordBox(coords, undefined, style);
      const stream = target.view.boxStream;
      if (stream || target.view.recordingFill) {
        const color = solid(style);
        if (color) {
          const bounds = box(coords);
          if (stream) {
            const ink = rgb(color);
            if (ink >= 0 && stream === target.view.boxStream && stream.push(...bounds, color, ink)) return;
          } else if (
            bounds[0] === 0 &&
            bounds[1] === 0 &&
            target.view.deferFill({ width: bounds[2], height: bounds[3], color, radius: null })
          )
            return;
          if (!stream && target.view.deferRect(...bounds, color)) return;
          return styled(target, style, (ctx) => ctx.fillRect(...bounds));
        }
      }
      styled(target, style, (ctx) => {
        const bounds = box(coords);
        if (style.fillStyle !== undefined) ctx.fillRect(...bounds);
        if (style.strokeStyle !== undefined) ctx.strokeRect(...bounds);
      });
    },
    lines,
    line(coords: Coords, style?: Style) {
      lines([coords], style);
    },
    poly(points: readonly Coords[], style: Style) {
      if (!points.length) return;
      if (target.view.canRecordPath) {
        const path = preparePath('poly', points, style, x, y);
        if (path && target.view.recordPath(path)) return;
      }
      shape(target, style, (ctx) => {
        ctx.moveTo(x(points[0][0]), y(points[0][1]));
        for (const [a, b] of points.slice(1)) ctx.lineTo(x(a), y(b));
      });
    },
    circle([a, b, r]: Coords, style: Style) {
      shape(target, style, (ctx) => ctx.arc(x(a), y(b), x(r), 0, 2 * Math.PI));
    },
    circleRect(coords: Coords, style: Style) {
      const [left, top, width, height] = coords;
      const a = x(left),
        b = y(top),
        w = x(width),
        h = y(height);
      const r = Math.max(0, Math.min(x(coords[4] ?? 0), w / 2, h / 2));
      if (target.view.recording) return recordBox([a, b, w, h], r, style);
      if (target.view.recordingFill && defer(target, a, b, w, h, r, style)) return;
      shape(target, style, (ctx) => roundPath(ctx, a, b, w, h, r));
    },
    // Primitive arguments need no property-descriptor probes. Keep the
    // object overload for arbitrary application labels, including getters.
    paintTextRun(
      value: string,
      x: number,
      y: number,
      font: string,
      color: string,
      align: CanvasTextAlign,
      baseline: CanvasTextBaseline,
      epoch: number
    ) {
      const label = { value, x, y, font, color, align, baseline, epoch };
      if (target.view.recording) {
        const measured = target.view.measureLabel(label);
        if (measured !== undefined) {
          target.view.record((ctx) => saved(ctx, () => drawLabel(ctx, label)));
          return measured;
        }
      }
      if (target.view.recordingFill) {
        const width = target.view.tryLabel(label);
        if (width !== undefined) return width;
      }
      const ctx = target.view.brushContext();
      return saved(ctx, () => drawLabel(ctx, label));
    },
    paintLabel(label: Label) {
      // Accessors may subscribe to state. Let drawLabel read them in its
      // normal order, and never enumerate unrelated fields on the label.
      if (target.view.recording && labelFields.every((key) => isDataField(label, key))) {
        const { font, color, align, baseline, value, x, y } = label;
        const snapshot = { font, color, align, baseline, value, x, y };
        const measured = target.view.measureLabel(snapshot);
        if (measured !== undefined) {
          target.view.record((ctx) => saved(ctx, () => drawLabel(ctx, snapshot)));
          return measured;
        }
      }
      if (
        target.view.recordingFill &&
        labelFields.every((key) => isDataField(label, key)) &&
        (!('epoch' in label) || isDataField(label, 'epoch'))
      ) {
        const width = target.view.tryLabel(label);
        if (width !== undefined) return width;
      }
      const ctx = target.view.brushContext();
      return saved(ctx, () => drawLabel(ctx, label));
    },
    text(value: string, [a, b, width]: Coords, style: Style = {}) {
      if (target.view.recording && typeof value === 'string') {
        const { immutable, wrap } = captureStyle(style, target.PR);
        const left = x(a),
          top = y(b),
          limit = width === undefined ? undefined : x(width);
        const command = wrap((ctx) => {
          if (limit === undefined) ctx.fillText(value, left, top);
          else ctx.fillText(value, left, top, limit);
        });
        if (immutable) target.view.record(command);
        else command(target.view.brushContext());
        return;
      }
      if (
        target.view.recordingFill &&
        width === undefined &&
        style.font &&
        typeof style.fillStyle === 'string' &&
        style.textAlign &&
        style.textBaseline &&
        Object.keys(style).length === 4 &&
        Object.keys(style).every(
          (k) => k === 'font' || k === 'fillStyle' || k === 'textAlign' || k === 'textBaseline'
        )
      ) {
        const font = style.font.replace(/([\d.]+)pr\b/g, (_, n) => Number(n) * target.PR + 'px');
        if (
          target.view.tryLabel({
            value,
            x: x(a),
            y: y(b),
            font,
            color: style.fillStyle,
            align: style.textAlign,
            baseline: style.textBaseline,
          }) !== undefined
        )
          return;
      }
      styled(target, style, (ctx) =>
        width === undefined ? ctx.fillText(value, x(a), y(b)) : ctx.fillText(value, x(a), y(b), x(width))
      );
    },
    measure(value: string, style: Style = {}) {
      return styled(target, style, (ctx) => ctx.measureText(value).width / target.PR);
    },
    image(source: CanvasImageSource | OffscreenCanvas, coords: Coords, style: Style = {}) {
      target.view.sampleImage(source);
      styled(target, style, (ctx) => {
        if (coords.length === 2) ctx.drawImage(source, x(coords[0]), y(coords[1]));
        else ctx.drawImage(source, ...box(coords));
      });
    },
  };
  type BrushAPI = Omit<typeof tools, keyof ReturnType<typeof accessors>> & ReturnType<typeof accessors>;
  return new Proxy(tools, new BrushAccess(target)) as BrushAPI;
}
type CoreBrush = ReturnType<typeof createBrush>;
// Adapters that implement the original Brush interface remain assignable.
export type Brush = Omit<CoreBrush, 'paintTextRun'> & Partial<Pick<CoreBrush, 'paintTextRun'>>;
