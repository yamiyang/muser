import { findMove, copyMove } from './moves';
import { isDOM, type Canvas } from '../types';
import { allocate, context, saved } from '../surface';
import { haveOverlay, orderedDisjoint, type Position } from './renderTree';

export interface Region extends Position {
  /** Optional background painted before the local drawing callback. */
  fill?: string;
}

interface Cell extends Region {
  index: number;
  content: unknown;
}
interface Band {
  start: number;
  count: number;
  canvas: Canvas;
  offset: number;
}
export interface RegionFrame {
  band?: Band;
  cells: Cell[];
  ratio: number;
  background?: string;
  underlay?: Canvas;
  covered?: Position;
}

// A region painter owns a complete surface. Keep the previous frame on the
// View, never in a shared painter or in a global cache of canvases.
export class RegionPainter {
  constructor(
    readonly composite: (
      ctx: CanvasRenderingContext2D,
      ratio: number,
      background: string | undefined,
      reset: () => void,
      previous?: RegionFrame
    ) => RegionFrame | undefined
  ) {}
}

function matches(a: Cell, b: Cell) {
  return a.w === b.w && a.h === b.h && a.fill === b.fill && Object.is(a.content, b.content);
}

// Verify a new layout once. Bound the pairwise check for unusually large
// scenes. The normal full painter works at arbitrary sizes and pixel ratios.
function reusable(cells: Cell[], ctx: CanvasRenderingContext2D, ratio: number) {
  const ordered = orderedDisjoint(cells);
  if (!ordered && cells.length > 256) return false;
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    if (
      p.x < 0 ||
      p.y < 0 ||
      p.w <= 0 ||
      p.h <= 0 ||
      (p.x + p.w) * ratio > ctx.canvas.width ||
      (p.y + p.h) * ratio > ctx.canvas.height ||
      !Number.isInteger(p.x * ratio) ||
      !Number.isInteger(p.y * ratio) ||
      !Number.isInteger(p.w * ratio) ||
      !Number.isInteger(p.h * ratio)
    )
      return false;
    if (ordered) continue;
    for (let j = 0; j < i; j++) if (haveOverlay(p, cells[j])) return false;
  }
  return true;
}

type DrawCell = (index: number, replace: boolean, target?: CanvasRenderingContext2D, top?: number) => void;

function contiguous(a: Cell, b: Cell) {
  return a.x === b.x && a.w === b.w && a.h === b.h && a.y + a.h === b.y;
}

// Large canvas self-copies can snapshot the entire surface. Hold a circular
// strip of equally sized, opaque rows instead. After the first move only
// entering or changed rows need painting. Two blits handle the wrap point.
function rotateBand(
  ctx: CanvasRenderingContext2D,
  previous: RegionFrame,
  cells: Cell[],
  dirty: number[],
  draw: DrawCell,
  anchor: number,
  distance: number
): Band | undefined {
  const { cells: old, ratio, band } = previous;
  if (ctx.getContextAttributes?.().alpha !== false) return;
  let start = anchor,
    end = anchor;
  while (start > 0 && contiguous(cells[start - 1], cells[start])) start--;
  while (end + 1 < old.length && contiguous(cells[end], cells[end + 1])) end++;
  const first = cells[start],
    count = end - start + 1;
  const shift = distance / first.h;
  if (!Number.isInteger(shift) || Math.abs(shift) >= count) return;
  for (let i = start; i <= end; i++) {
    const fill = cells[i].fill;
    if (!fill || !opaqueHex.test(fill)) return;
  }
  const reuse = band?.start === start && band.count === count;
  const canvas = reuse
    ? band.canvas
    : backup(ctx, { ...first, h: count * first.h }, ratio, undefined, 2 ** 22);
  if (!canvas) return;
  const offset = ((reuse ? band.offset : 0) + shift + count) % count;
  const row = first.h * ratio;
  const target = context(canvas, false);
  for (let i = start; i <= end; i++) {
    const source = i + shift;
    if (source < start || source > end || !matches(cells[i], old[source]))
      draw(i, false, target, ((i - start + offset) % count) * row);
  }
  const x = first.x * ratio,
    y = first.y * ratio,
    w = first.w * ratio;
  const h = (count - offset) * row;
  ctx.drawImage(canvas, 0, offset * row, w, h, x, y, w, h);
  if (offset) ctx.drawImage(canvas, 0, 0, w, offset * row, x, y + h, w, offset * row);
  for (let i = dirty.length - 1; i >= 0; i--) if (dirty[i] >= start && dirty[i] <= end) dirty.splice(i, 1);
  return { start, count, canvas, offset };
}

function moveRun(
  ctx: CanvasRenderingContext2D,
  previous: RegionFrame,
  cells: Cell[],
  dirty: number[],
  draw: DrawCell
) {
  const { cells: old, ratio } = previous;

  const move = findMove(old, cells, dirty, (c) => c.content, matches);
  if (!move) return;
  const { to, from, best } = move;
  if (to.w * move.height * ratio * ratio > 2 ** 20 || previous.band) {
    const band = rotateBand(ctx, previous, cells, dirty, draw, dirty[best], from.y - to.y);
    if (band) return band;
  }
  copyMove(ctx, ratio, dirty, move);
}

// Use the same canvas backend as the source. Transferring a DOM surface
// through an OffscreenCanvas can force a readback on the next frame.
// Limit scratch memory to 8 MiB per overlay or 16 MiB per strip for RGBA8.
function backup(ctx: CanvasRenderingContext2D, top: Cell, ratio: number, last?: Canvas, limit = 2 ** 21) {
  const x = top.x * ratio,
    y = top.y * ratio,
    w = top.w * ratio,
    h = top.h * ratio;
  if (w * h > limit || !reusable([top], ctx, ratio)) return;
  const attrs = ctx.getContextAttributes?.();
  if (attrs?.colorSpace && attrs.colorSpace !== 'srgb') return;
  try {
    let canvas = last;
    if (!canvas || canvas.width !== w || canvas.height !== h) {
      canvas = isDOM(ctx.canvas) ? ctx.canvas.ownerDocument.createElement('canvas') : allocate();
      canvas.width = w;
      canvas.height = h;
    }
    const alpha = attrs?.alpha ?? true;
    const copy = context(canvas, alpha);
    if (alpha) copy.clearRect(0, 0, w, h);
    copy.drawImage(ctx.canvas, -x, -y);
    return canvas;
  } catch {
    // A second 2D surface is optional. Repaint on the next update.
    return;
  }
}

const opaqueHex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

// Test the clip in backing pixels. Rounding a fractional DPR can leave a
// visible sliver beyond the logical width or height. A negative extent draws
// back toward the origin, and invalid canvas transforms may be ignored.
function outside(x: number, y: number, w: number, h: number, width: number, height: number) {
  const endX = x + w;
  const endY = y + h;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(endX) || !Number.isFinite(endY))
    return false;
  return (
    width === 0 ||
    height === 0 ||
    w === 0 ||
    h === 0 ||
    (x <= 0 && endX <= 0) ||
    (x >= width && endX >= width) ||
    (y <= 0 && endY <= 0) ||
    (y >= height && endY >= height)
  );
}

/**
 * Render a flat list of immutable regions in local CSS pixels. A custom
 * content token must identify all paint inputs besides size and fill.
 * The callback is a pure local canvas drawing, independent of screen position.
 * Both paint and content can be skipped for regions outside the canvas.
 */
export function regions<T extends Region>(
  read: () => readonly T[],
  paint: (ctx: CanvasRenderingContext2D, item: T) => void,
  content: (item: T) => unknown = (item) => item
) {
  return new RegionPainter((ctx, ratio, background, reset, previous) => {
    const items = read();
    const identity = ctx.getTransform?.()?.isIdentity;
    const { width, height } = ctx.canvas;
    const cells: Cell[] = [];
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const { x, y, w, h } = item;
      if (identity && outside(x * ratio, y * ratio, w * ratio, h * ratio, width, height)) continue;
      cells.push({ index, x, y, w, h, fill: item.fill, content: content(item) });
    }
    const old = previous?.cells;
    const partial =
      identity &&
      old &&
      ratio === previous.ratio &&
      background === previous.background &&
      old.length <= cells.length &&
      old.every((a, i) => {
        const b = cells[i];
        return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
      });
    function draw(i: number, replace: boolean, target = ctx, top?: number) {
      const { index, x, y, w, h, fill } = cells[i];
      saved(target, () => {
        target.translate(top === undefined ? x * ratio : 0, top ?? y * ratio);
        target.scale(ratio, ratio);
        target.beginPath();
        target.rect(0, 0, w, h);
        target.clip();
        target.beginPath();
        if (!fill && background) target.fillStyle = background;
        if (replace && !(fill && opaqueHex.test(fill))) {
          target.clearRect(0, 0, w, h);
          if (background) {
            target.fillStyle = background;
            target.fillRect(0, 0, w, h);
          }
        }
        if (fill) {
          target.fillStyle = fill;
          target.fillRect(0, 0, w, h);
        }
        paint(target, items[index]);
      });
    }
    if (partial && old) {
      let underlay = previous.underlay;
      if (underlay && previous.covered) {
        const { x, y } = previous.covered;
        ctx.clearRect(x * ratio, y * ratio, underlay.width, underlay.height);
        ctx.drawImage(underlay, x * ratio, y * ratio);
      }
      const dirty: number[] = [];
      for (let i = 0; i < old.length; i++) if (!matches(old[i], cells[i])) dirty.push(i);
      const band = dirty.length > 1 ? moveRun(ctx, previous, cells, dirty, draw) : undefined;
      for (const i of dirty) draw(i, true);
      // Draw additional regions last. Back up the covered pixels of a
      // single overlay only after updating the layers behind it.
      if (cells.length === old.length + 1) {
        const top = cells[old.length];
        if (old.some((p) => haveOverlay(top, p))) {
          underlay = backup(ctx, top, ratio, underlay);
          draw(old.length, false);
          if (!underlay) return;
          cells.pop();
          return { cells, ratio, background, underlay, covered: top };
        }
      }
      for (let i = old.length; i < cells.length; i++) draw(i, false);
      if (old.length === cells.length) return { cells, ratio, background, underlay, band };
    } else {
      reset();
      for (let i = 0; i < cells.length; i++) draw(i, false);
    }
    return identity && reusable(cells, ctx, ratio) ? { cells, ratio, background } : undefined;
  });
}
