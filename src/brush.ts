import { roundPath, drawLabel, type Fill, type Label } from './render/sprites';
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
    readonly recording: boolean;
    record(command: Command, path?: Command): void;
    measureLabel(label: Label): number | undefined;
    deferFill(box: Fill): boolean;
    tryLabel(label: Label): number | undefined;
  };
  context: CanvasRenderingContext2D;
  canvas: Canvas;
  PR: number;
  config: { width: number; height: number };
}

export function createBrush(target: Target) {
  function unit(value: Unit, extent: number) {
    const amount = typeof value === 'number' ? value : parseFloat(value);
    return (typeof value === 'string' && value.endsWith('%') ? (extent * amount) / 100 : amount) * target.PR;
  }
  const x = (v: Unit) => unit(v, target.config.width);
  const y = (v: Unit) => unit(v, target.config.height);
  const box = ([a, b, w, h]: Coords): [number, number, number, number] => [x(a), y(b), x(w), y(h)];

  function defer(a: number, b: number, w: number, h: number, radius: number | null, style: Style) {
    return (
      a === 0 &&
      b === 0 &&
      typeof style.fillStyle === 'string' &&
      Object.prototype.propertyIsEnumerable.call(style, 'fillStyle') &&
      style.strokeStyle === undefined &&
      Object.keys(style).length === 1 &&
      target.view.deferFill({ width: w, height: h, color: style.fillStyle, radius })
    );
  }
  function styled<T>(style: Style, draw: (ctx: CanvasRenderingContext2D) => T) {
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
  function shape(style: Style, trace: (ctx: CanvasRenderingContext2D) => void) {
    styled(style, (ctx) => {
      ctx.beginPath();
      trace(ctx);
      ctx.closePath();
      if (style.fillStyle !== undefined) ctx.fill();
      if (style.strokeStyle !== undefined) ctx.stroke();
    });
  }
  function lines(segments: readonly Coords[], style: Style = {}) {
    styled(style, (ctx) => {
      ctx.beginPath();
      for (const [a, b, c, d] of segments) {
        ctx.moveTo(x(a), y(b));
        ctx.lineTo(x(c), y(d));
      }
      ctx.stroke();
    });
  }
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
      } else target.view.brushContext().clearRect(...box(coords));
    },
    rect(coords: Coords, style: Style) {
      if (target.view.recording) return recordBox(coords, undefined, style);
      if (target.view.recordingFill && defer(...box(coords), null, style)) return;
      styled(style, (ctx) => {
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
      shape(style, (ctx) => {
        ctx.moveTo(x(points[0][0]), y(points[0][1]));
        for (const [a, b] of points.slice(1)) ctx.lineTo(x(a), y(b));
      });
    },
    circle([a, b, r]: Coords, style: Style) {
      shape(style, (ctx) => ctx.arc(x(a), y(b), x(r), 0, 2 * Math.PI));
    },
    circleRect(coords: Coords, style: Style) {
      const [a, b, w, h] = box(coords);
      const r = Math.max(0, Math.min(x(coords[4] ?? 0), w / 2, h / 2));
      if (target.view.recording) return recordBox([a, b, w, h], r, style);
      if (target.view.recordingFill && defer(a, b, w, h, r, style)) return;
      shape(style, (ctx) => roundPath(ctx, a, b, w, h, r));
    },
    // muser-text can submit a fully specified, unconstrained run in backing pixels.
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
      styled(style, (ctx) =>
        width === undefined ? ctx.fillText(value, x(a), y(b)) : ctx.fillText(value, x(a), y(b), x(width))
      );
    },
    measure(value: string, style: Style = {}) {
      return styled(style, (ctx) => ctx.measureText(value).width / target.PR);
    },
    image(source: CanvasImageSource | OffscreenCanvas, coords: Coords, style: Style = {}) {
      target.view.sampleImage(source);
      styled(style, (ctx) => {
        if (coords.length === 2) ctx.drawImage(source, x(coords[0]), y(coords[1]));
        else ctx.drawImage(source, ...box(coords));
      });
    },
  };
}
export type Brush = ReturnType<typeof createBrush>;
