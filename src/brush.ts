import type { Rectangles } from './render/webgl';
import { preparePath, type PreparedPath } from './render/paths';
import { rgb, roundPath, drawLabel, type Fill, type Label } from './render/sprites';
import { saved } from './surface';
import { captureStyle, type Command } from './render/hidden';
import { RenderDirty } from './render/dirty';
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
    const slots = tools as Record<string, unknown>;
    for (const key of keys) slots[key] ??= operations[key](this.target);
    Object.defineProperties(tools, Object.getOwnPropertyDescriptors(accessors(this.target)));
    this.target = undefined;
  }

  get(tools: object, key: PropertyKey, receiver: unknown) {
    if (this.target) {
      if (key === 'ctx' || key === 'context') return this.target.context;
      if (key === 'canvas') return this.target.canvas;
      const cached = Reflect.get(tools, key, receiver);
      if (cached !== undefined || !Object.prototype.hasOwnProperty.call(operations, key)) return cached;
      const name = key as keyof typeof operations;
      return ((tools as Record<string, unknown>)[name] = operations[name](this.target));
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

function x(target: Target, v: Unit) {
  return unit(target, v, target.config.width);
}
function y(target: Target, v: Unit) {
  return unit(target, v, target.config.height);
}
function box(target: Target, [a, b, w, h]: Coords): [number, number, number, number] {
  return [x(target, a), y(target, b), x(target, w), y(target, h)];
}
function recordBox(target: Target, coords: Coords, radius: number | undefined, style: Style) {
  // Read style getters before testing the fill/stroke flags, exactly as
  // styled() does. No state or caller-owned arguments are read on replay.
  const { immutable, impact, wrap } = captureStyle(style, target.PR);
  const [a, b, w, h] = radius === undefined ? box(target, coords) : (coords as number[]);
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
  if (!immutable) return command(target.view.brushContext());
  // A shadow or destination-wide blend can affect pixels outside the box.
  // Keep paths too, since the current Canvas path survives save/restore.
  if (
    !trace &&
    !stroke &&
    !(impact & RenderDirty.Bounds) &&
    w > 0 &&
    h > 0 &&
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    Math.abs(a) + Math.abs(b) + w + h <= 65536
  ) {
    target.view.record((ctx, visible) => {
      if (
        visible &&
        (a >= visible.right || b >= visible.bottom || a + w <= visible.left || b + h <= visible.top)
      )
        return;
      command(ctx);
    });
  } else target.view.record(command, trace);
}
function drawLines(target: Target, segments: readonly Coords[], style: Style = {}) {
  if (target.view.canRecordPath) {
    const path = preparePath(
      'lines',
      segments,
      style,
      (value) => x(target, value),
      (value) => y(target, value)
    );
    if (path && target.view.recordPath(path)) return;
  }
  styled(target, style, (ctx) => {
    ctx.beginPath();
    for (const [a, b, c, d] of segments) {
      ctx.moveTo(x(target, a), y(target, b));
      ctx.lineTo(x(target, c), y(target, d));
    }
    ctx.stroke();
  });
}
// Each accessed command stays bound to its owner. Object methods preserve
// the original function names and non-constructible call signatures.
const operations = {
  clear(target: Target) {
    return {
      clear() {
        const ctx = target.view.brushContext();
        saved(ctx, () => {
          ctx.resetTransform();
          ctx.clearRect(0, 0, target.canvas.width, target.canvas.height);
        });
      },
    }.clear;
  },
  clearRect(target: Target) {
    return {
      clearRect(coords: Coords) {
        if (target.view.recording) {
          const bounds = box(target, coords);
          target.view.record((ctx) => ctx.clearRect(...bounds));
        } else {
          const stream = target.view.boxStream;
          if (stream) {
            const bounds = box(target, coords);
            if (stream !== target.view.boxStream || !stream.push(...bounds, '', 0))
              target.view.brushContext().clearRect(...bounds);
          } else target.view.brushContext().clearRect(...box(target, coords));
        }
      },
    }.clearRect;
  },
  rect(target: Target) {
    return {
      rect(coords: Coords, style: Style) {
        if (target.view.recording) return recordBox(target, coords, undefined, style);
        const stream = target.view.boxStream;
        if (stream || target.view.recordingFill) {
          const color = solid(style);
          if (color) {
            const bounds = box(target, coords);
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
          const bounds = box(target, coords);
          if (style.fillStyle !== undefined) ctx.fillRect(...bounds);
          if (style.strokeStyle !== undefined) ctx.strokeRect(...bounds);
        });
      },
    }.rect;
  },
  lines(target: Target) {
    return function lines(segments: readonly Coords[], style: Style = {}) {
      drawLines(target, segments, style);
    };
  },
  line(target: Target) {
    return {
      line(coords: Coords, style?: Style) {
        drawLines(target, [coords], style);
      },
    }.line;
  },
  poly(target: Target) {
    return {
      poly(points: readonly Coords[], style: Style) {
        if (!points.length) return;
        if (target.view.canRecordPath) {
          const path = preparePath(
            'poly',
            points,
            style,
            (value) => x(target, value),
            (value) => y(target, value)
          );
          if (path && target.view.recordPath(path)) return;
        }
        shape(target, style, (ctx) => {
          ctx.moveTo(x(target, points[0][0]), y(target, points[0][1]));
          for (const [a, b] of points.slice(1)) ctx.lineTo(x(target, a), y(target, b));
        });
      },
    }.poly;
  },
  circle(target: Target) {
    return {
      circle([a, b, r]: Coords, style: Style) {
        shape(target, style, (ctx) => ctx.arc(x(target, a), y(target, b), x(target, r), 0, 2 * Math.PI));
      },
    }.circle;
  },
  circleRect(target: Target) {
    return {
      circleRect(coords: Coords, style: Style) {
        const [left, top, width, height] = coords;
        const a = x(target, left),
          b = y(target, top),
          w = x(target, width),
          h = y(target, height);
        const r = Math.max(0, Math.min(x(target, coords[4] ?? 0), w / 2, h / 2));
        if (target.view.recording) return recordBox(target, [a, b, w, h], r, style);
        if (target.view.recordingFill && defer(target, a, b, w, h, r, style)) return;
        shape(target, style, (ctx) => roundPath(ctx, a, b, w, h, r));
      },
    }.circleRect;
  },
  // Already resolved arguments do not need property-descriptor checks.
  paintTextRun(target: Target) {
    return {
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
    }.paintTextRun;
  },
  paintLabel(target: Target) {
    return {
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
    }.paintLabel;
  },
  text(target: Target) {
    return {
      text(value: string, [a, b, width]: Coords, style: Style = {}) {
        if (target.view.recording && typeof value === 'string') {
          const { immutable, wrap } = captureStyle(style, target.PR);
          const left = x(target, a),
            top = y(target, b),
            limit = width === undefined ? undefined : x(target, width);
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
              x: x(target, a),
              y: y(target, b),
              font,
              color: style.fillStyle,
              align: style.textAlign,
              baseline: style.textBaseline,
            }) !== undefined
          )
            return;
        }
        styled(target, style, (ctx) =>
          width === undefined
            ? ctx.fillText(value, x(target, a), y(target, b))
            : ctx.fillText(value, x(target, a), y(target, b), x(target, width))
        );
      },
    }.text;
  },
  measure(target: Target) {
    return {
      measure(value: string, style: Style = {}) {
        return styled(target, style, (ctx) => ctx.measureText(value).width / target.PR);
      },
    }.measure;
  },
  image(target: Target) {
    return {
      image(source: CanvasImageSource | OffscreenCanvas, coords: Coords, style: Style = {}) {
        target.view.sampleImage(source);
        styled(target, style, (ctx) => {
          if (coords.length === 2) ctx.drawImage(source, x(target, coords[0]), y(target, coords[1]));
          else ctx.drawImage(source, ...box(target, coords));
        });
      },
    }.image;
  },
};
const keys = Object.keys(operations) as (keyof typeof operations)[];
type BrushAPI = { [K in keyof typeof operations]: ReturnType<(typeof operations)[K]> } & ReturnType<
  typeof accessors
>;

export function createBrush(target: Target): BrushAPI {
  // Allocate the public keys in their original order. Reflection or mutation
  // materializes the full API without changing any cached function identity.
  const tools = {
    canvas: undefined,
    ctx: undefined,
    context: undefined,
    clear: undefined,
    clearRect: undefined,
    rect: undefined,
    lines: undefined,
    line: undefined,
    poly: undefined,
    circle: undefined,
    circleRect: undefined,
    paintTextRun: undefined,
    paintLabel: undefined,
    text: undefined,
    measure: undefined,
    image: undefined,
  };
  return new Proxy(tools, new BrushAccess(target)) as unknown as BrushAPI;
}
type CoreBrush = ReturnType<typeof createBrush>;
// Adapters that implement the original Brush interface remain assignable.
export type Brush = Omit<CoreBrush, 'paintTextRun'> & Partial<Pick<CoreBrush, 'paintTextRun'>>;
