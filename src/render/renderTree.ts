import type { Element } from '../element';

export interface Position {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function haveOverlay(a: Position, b: Position) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export interface Placement extends Position {
  child: Element;
  revision?: number;
  radians: number;
  plain: boolean;
  nested: readonly Placement[];
}

export function localPoint(p: Placement, x: number, y: number) {
  const dx = x - p.x,
    dy = y - p.y;
  const c = Math.cos(p.radians),
    s = Math.sin(p.radians);
  const u = dx * c + dy * s,
    v = dy * c - dx * s;
  const { width, height } = p.child.config;
  return u >= 0 && u < width && v >= 0 && v < height ? { x: u, y: v } : null;
}
