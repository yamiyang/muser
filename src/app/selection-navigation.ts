/// <reference lib="es2022.intl" />
import { graphemes } from 'motmot-text';
import { insets, rect, type Branch, type Live } from './tree';

export type Point = { live: Live; at: number; value: string; row?: number };
export function point(node: Branch, at: number, row?: number): Point {
  return { live: node.live, at, value: node.label!.value, row };
}
export function caret(p: Point) {
  const node = p.live.current!;
  const box = rect(node),
    padding = insets(node.style);
  const { x, y, row } = node.label!.box.caretAt(p.at, p.row);
  return {
    x: box.x + padding.left + x + (node.label!.align ? node.label!.lineOffset(row) : 0),
    y: box.y + padding.top + y,
    row,
    height: node.label!.lineHeight,
  };
}

// Avoid splitting a UTF-16 offset in a surrogate pair, combining sequence or CRLF.
// Populate on first keyboard selection, with the same lifetime as the shaped label.
const boundaries = new WeakMap<object, number[]>();
function cluster(p: Point, at: number, direction: number) {
  const label = p.live.current!.label!;
  let offsets = boundaries.get(label);
  if (!offsets) {
    offsets = [0];
    for (const g of graphemes(p.value)) offsets.push(offsets[offsets.length - 1] + g.length);
    boundaries.set(label, offsets);
  }
  let l = 0,
    r = offsets.length - 1;
  while (l < r) {
    const m = (l + r) >> 1;
    if (offsets[m] < at) l = m + 1;
    else r = m;
  }
  return offsets[Math.max(0, Math.min(offsets.length - 1, l + direction))];
}

let words: Intl.Segmenter | undefined;
export function wordAt(p: Point, x?: number) {
  const node = p.live.current!;
  // hitTest rounds to the nearest caret. A press just before that caret
  // belongs to the preceding glyph, not to the following space or word.
  const before = p.at === p.value.length || (x !== undefined && x < caret(p).x);
  const start = before ? cluster(p, p.at, -1) : p.at;
  if (typeof Intl.Segmenter === 'function') {
    words ??= new Intl.Segmenter(undefined, { granularity: 'word' });
    const part = words.segment(p.value).containing(start);
    if (part) return [point(node, part.index), point(node, part.index + part.segment.length)];
  }
  return [point(node, start), point(node, cluster(p, start, 1))];
}

export function extend(
  p: Point,
  key: string,
  adjacent: (step: number) => Branch | undefined,
  preferredX?: number
): Point {
  const node = p.live.current!;
  const box = node.label!.box;
  const { row, x } = caret(p);
  const line = box.lines[row];
  if (key === 'Home') return point(node, line.start, row);
  if (key === 'End') return point(node, line.end, row);
  const direction = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  if (!vertical) {
    const at = cluster(p, p.at, direction);
    if (at !== p.at) return point(node, at);
  }
  const next = vertical && box.lines[row + direction] ? node : adjacent(direction);
  if (!next || !vertical) {
    const dest = next ?? node;
    const end = next ? direction < 0 : direction > 0;
    return point(dest, end ? dest.label!.value.length : 0);
  }
  const lines = next.label!.box.lines;
  const target = next === node ? row + direction : direction > 0 ? 0 : lines.length - 1;
  const localX = (preferredX ?? x) - rect(next).x - insets(next.style).left;
  return point(
    next,
    lines[target].indexAt(localX - (next.label!.align ? next.label!.lineOffset(target) : 0)),
    target
  );
}

export function viewport(node: Branch) {
  const bounds = rect(node);
  let left = bounds.x,
    top = bounds.y,
    right = left + bounds.width,
    bottom = top + bounds.height;
  for (let p = node.parent; p; p = p.parent) {
    const b = rect(p);
    top = Math.max(top, b.y);
    bottom = Math.min(bottom, b.y + b.height);
    left = Math.max(left, b.x);
    right = Math.min(right, b.x + b.width);
  }
  return { left, top, right, bottom };
}
