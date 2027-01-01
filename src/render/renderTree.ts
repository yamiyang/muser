import type { RenderNode } from './node';

export interface Position {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function haveOverlay(a: Position, b: Position) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// The running far edge proves disjointness in either axis. A parent
// may exclude its final overlay and test it separately against the run.
export function orderedDisjoint(items: readonly Position[], count = items.length) {
  let right = -Infinity,
    bottom = -Infinity;
  let row = true,
    column = true;
  for (let i = 0; i < count; i++) {
    const p = items[i];
    row &&= p.w >= 0 && p.x >= right;
    column &&= p.h >= 0 && p.y >= bottom;
    if (!row && !column) return false;
    right = p.x + p.w;
    bottom = p.y + p.h;
  }
  return true;
}

export interface Placement extends Position {
  child: RenderNode;
  revision?: number;
  radians: number;
  plain: boolean;
  nested: readonly Placement[];
  /** Derived, in the parent's logical coordinates. Only for plain rotations. */
  footprint?: Position;
}

// A paste rotates around its top left. Allow two backing pixels for
// antialiasing and native float conversions. Outside these numeric limits
// use the existing unbounded path (including for non-finite input).
export function rotatedBounds(x: number, y: number, w: number, h: number, radians: number, ratio: number) {
  if (
    !(
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(radians) &&
      ratio > 0 &&
      w > 0 &&
      h > 0 &&
      Math.abs(radians) <= 32 &&
      (Math.abs(x) + Math.abs(y) + w + h) * ratio <= 65536
    )
  )
    return;
  const c = Math.cos(radians),
    s = Math.sin(radians);
  const dx = c * w,
    dy = s * w,
    ex = -s * h,
    ey = c * h;
  const pad = 2 / ratio;
  return {
    x: x + Math.min(0, dx) + Math.min(0, ex) - pad,
    y: y + Math.min(0, dy) + Math.min(0, ey) - pad,
    w: Math.abs(dx) + Math.abs(ex) + 2 * pad,
    h: Math.abs(dy) + Math.abs(ey) + 2 * pad,
  };
}

export function localPoint(p: Placement, x: number, y: number) {
  const dx = x - p.x,
    dy = y - p.y;
  if (p.radians === 0) return dx >= 0 && dx < p.w && dy >= 0 && dy < p.h ? { x: dx, y: dy } : null;
  const c = Math.cos(p.radians),
    s = Math.sin(p.radians);
  const u = dx * c + dy * s,
    v = dy * c - dx * s;
  // A later paste can resize the same component without changing this copy.
  return u >= 0 && u < p.w && v >= 0 && v < p.h ? { x: u, y: v } : null;
}
