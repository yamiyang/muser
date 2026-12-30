import type { Style } from '../brush';
import { rgb } from './sprites';

type Unit = number | string;
type Kind = 'poly' | 'lines';
export type Span = readonly [x: number, y: number, width: number, height: number, color: string, rgb: number];
export interface PreparedPath {
  readonly spans: readonly Span[];
  readonly trace: (ctx: CanvasRenderingContext2D) => void;
  readonly replay: (ctx: CanvasRenderingContext2D) => void;
}

// Limit both the sweep work and expansion of a single input command.
const maxPoints = 256;
const maxSpans = 1024;
const own = Object.prototype.hasOwnProperty;
function ordinary(a: unknown): a is readonly unknown[] {
  return (
    Array.isArray(a) &&
    Object.getPrototypeOf(a) === Array.prototype &&
    !own.call(a, Symbol.iterator) &&
    !own.call(a, 'slice') &&
    !own.call(a, 'constructor')
  );
}

// Capture only data properties. Fall back before evaluating any application
// getter: it may observe state, draw a prefix or throw partway through a path.
function capture(
  kind: Kind,
  coords: readonly (readonly Unit[])[],
  x: (v: Unit) => number,
  y: (v: Unit) => number
) {
  if (!ordinary(coords) || !coords.length || coords.length > maxPoints) return;
  const points: number[] = [];
  for (let i = 0; i < coords.length; i++) {
    const row = Object.getOwnPropertyDescriptor(coords, i)?.value;
    if (!ordinary(row)) return;
    for (let j = 0; j < (kind === 'poly' ? 2 : 4); j++) {
      const value = Object.getOwnPropertyDescriptor(row, j)?.value;
      if (typeof value !== 'number' && typeof value !== 'string') return;
      const n = j % 2 ? y(value) : x(value);
      if (!Number.isFinite(n) || Math.abs(n) > 8192) return;
      points.push(n);
    }
  }
  return points;
}

function trace(kind: Kind, points: number[]) {
  return (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    if (kind === 'lines') {
      for (let i = 0; i < points.length; i += 4) {
        ctx.moveTo(points[i], points[i + 1]);
        ctx.lineTo(points[i + 2], points[i + 3]);
      }
    } else {
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      ctx.closePath();
    }
  };
}

// Between consecutive vertex rows, the active vertical edges are constant.
// Group coincident crossings so retraced edges cancel and a double winding
// stays filled. Canvas uses the nonzero rule, including on self-intersections.
function fill(points: number[], color: string, spans: Span[]) {
  const ink = rgb(color);
  if (ink < 0 || !points.every(Number.isInteger)) return false;
  const edges = [];
  const rows = new Set<number>();
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    const a = points[i + 1],
      b = points[j + 1];
    if (a === b) continue;
    if (points[i] !== points[j]) return false;
    edges.push({ x: points[i], top: Math.min(a, b), bottom: Math.max(a, b), delta: a < b ? 1 : -1 });
    rows.add(a);
    rows.add(b);
  }
  edges.sort((a, b) => a.x - b.x);
  const ys = [...rows].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) {
    const top = ys[i - 1];
    let winding = 0,
      left = 0;
    for (let j = 0; j < edges.length; ) {
      const x = edges[j].x;
      const before = winding;
      do {
        const edge = edges[j++];
        if (edge.top <= top && top < edge.bottom) winding += edge.delta;
      } while (j < edges.length && edges[j].x === x);
      if (!before && winding) left = x;
      if (before && !winding) {
        if (spans.length >= maxSpans) return false;
        spans.push([left, top, x - left, ys[i] - top, color, ink]);
      }
    }
  }
  return true;
}

function stroke(points: number[], closed: boolean, style: Style, spans: Span[]) {
  const color = style.strokeStyle;
  const width = style.lineWidth ?? 1;
  if (typeof color !== 'string' || !Number.isInteger(width) || width <= 0 || width > 8192) return false;
  const ink = rgb(color);
  if (ink < 0) return false;
  const half = width / 2;
  // At a right-angle miter the opaque union of square-ended segments
  // exactly covers the outer corner. Reject reversals and degenerate joins.
  const cap = closed || style.lineCap === 'square' ? half : 0;
  let end = points.length;
  if (closed && points[end - 2] === points[0] && points[end - 1] === points[1]) end -= 2;
  for (let i = 0; i < end; i += closed ? 2 : 4) {
    const j = (i + 2) % end;
    const x = points[i],
      y = points[i + 1],
      u = points[j],
      v = points[j + 1];
    const vertical = x === u;
    if (vertical === (y === v)) return false;
    if (closed) {
      const next = (j + 2) % end;
      if (vertical === (u === points[next])) return false;
    }
    const left = Math.min(x, u) - (vertical ? half : cap);
    const top = Math.min(y, v) - (vertical ? cap : half);
    const w = vertical ? width : Math.abs(x - u) + cap * 2;
    const h = vertical ? Math.abs(y - v) + cap * 2 : width;
    if (![left, top, w, h].every(Number.isInteger) || spans.length >= maxSpans) return false;
    spans.push([left, top, w, h, color, ink]);
  }
  return true;
}

/** Prepare a whole path or nothing. A diagonal or subpixel edge needs the
 * browser's own coverage rasterizer. Coordinates here are in backing pixels. */
export function preparePath(
  kind: Kind,
  coordinates: readonly (readonly Unit[])[],
  style: Style,
  x: (v: Unit) => number,
  y: (v: Unit) => number
): PreparedPath | undefined {
  if (!style || typeof style !== 'object') return;
  const prototype = Object.getPrototypeOf(style);
  if (prototype !== Object.prototype && prototype !== null) return;
  for (const key of Object.getOwnPropertyNames(style)) {
    const field = Object.getOwnPropertyDescriptor(style, key);
    if (!field?.enumerable || !('value' in field)) return;
    if (key === 'lineCap' && (field.value === 'butt' || field.value === 'square')) continue;
    if (key === 'lineJoin' && field.value === 'miter') continue;
    if (key === 'lineWidth' && typeof field.value === 'number') continue;
    if ((key === 'strokeStyle' || key === 'fillStyle') && typeof field.value === 'string') continue;
    return;
  }
  const points = capture(kind, coordinates, x, y);
  if (!points) return;
  const spans: Span[] = [];
  if (kind === 'poly' && style.fillStyle !== undefined) {
    if (typeof style.fillStyle !== 'string' || !fill(points, style.fillStyle, spans)) return;
  }
  if (kind === 'lines' || style.strokeStyle !== undefined) {
    if (!stroke(points, kind === 'poly', style, spans)) return;
  }
  if (!spans.length) return;
  // A mixed painter must replay the original paths. Replacing a series of
  // strokes by fillRects changes how some Canvas backends batch and resolve
  // later antialiased edges, even when the prefix alone has identical pixels.
  const draw = trace(kind, points);
  const { fillStyle, strokeStyle, lineWidth, lineCap } = style;
  return {
    spans,
    trace: draw,
    replay(ctx) {
      ctx.save();
      try {
        if (lineWidth !== undefined) ctx.lineWidth = lineWidth;
        if (lineCap !== undefined) ctx.lineCap = lineCap;
        draw(ctx);
        if (kind === 'poly' && typeof fillStyle === 'string') {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (typeof strokeStyle === 'string') {
          ctx.strokeStyle = strokeStyle;
          ctx.stroke();
        }
      } finally {
        ctx.restore();
      }
    },
  };
}
