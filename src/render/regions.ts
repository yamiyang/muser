import { isDOM, type Canvas } from '../types';
import { allocate, context, saved } from '../surface';
import { haveOverlay, type Position } from './renderTree';

export interface Region extends Position {
  /** Optional background painted before the local drawing callback. */
  fill?: string;
}

interface Cell extends Region {
  content: unknown;
}
export interface RegionFrame {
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
  if (cells.length > 256) return false;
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
    for (let j = 0; j < i; j++) if (haveOverlay(p, cells[j])) return false;
  }
  return true;
}

// Choose one vertical run only. A second self-copy could read pixels already
// overwritten by the first. Disjoint slots and exact matches make either
// direction safe even when source and destination overlap.
function moveRun(ctx: CanvasRenderingContext2D, ratio: number, old: Cell[], cells: Cell[], dirty: number[]) {
  const sources = new Map<unknown, Cell>();
  for (const i of dirty) sources.set(old[i].content, old[i]);
  let start = 0,
    best = 0,
    length = 0,
    height = 0,
    bestHeight = 0;
  let source: Cell | undefined, dest: Cell | undefined;
  for (let k = 0; k < dirty.length; k++) {
    const b = cells[dirty[k]],
      a = sources.get(b.content);
    if (!a || a.x !== b.x || !matches(a, b)) {
      source = undefined;
      continue;
    }
    if (
      !source ||
      !dest ||
      source.x !== a.x ||
      source.w !== a.w ||
      a.y !== source.y + height ||
      b.y !== dest.y + height
    ) {
      start = k;
      height = 0;
      source = a;
      dest = b;
    }
    height += b.h;
    if (k - start + 1 > length) {
      best = start;
      length = k - start + 1;
      bestHeight = height;
    }
  }
  if (length < 2) return;
  const to = cells[dirty[best]],
    from = sources.get(to.content)!;
  const x = to.x * ratio,
    y = to.y * ratio,
    w = to.w * ratio,
    h = bestHeight * ratio;
  // Clipping bounds the effect of 'copy' on transparent canvases.
  saved(ctx, () => {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(ctx.canvas, x, from.y * ratio, w, h, x, y, w, h);
  });
  dirty.splice(best, length);
}

// Use the same canvas backend as the source. Transferring a DOM surface
// through an OffscreenCanvas can force a readback on the next frame.
// Only one covered rectangle is retained, up to 8 MiB of RGBA8 pixels.
function backup(ctx: CanvasRenderingContext2D, top: Cell, ratio: number, last?: Canvas) {
  const x = top.x * ratio,
    y = top.y * ratio,
    w = top.w * ratio,
    h = top.h * ratio;
  if (w * h > 2 ** 21 || !reusable([top], ctx, ratio)) return;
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

/**
 * Render a flat list of immutable regions in local CSS pixels. A custom
 * content token must identify all paint inputs besides size and fill.
 * The callback is a pure local canvas drawing, independent of screen position.
 */
export function regions<T extends Region>(
  read: () => readonly T[],
  paint: (ctx: CanvasRenderingContext2D, item: T) => void,
  content: (item: T) => unknown = (item) => item
) {
  return new RegionPainter((ctx, ratio, background, reset, previous) => {
    const items = read();
    const cells = items.map((item) => {
      const { x, y, w, h, fill } = item;
      return { x, y, w, h, fill, content: content(item) };
    });
    const old = previous?.cells;
    const partial =
      old &&
      ratio === previous.ratio &&
      background === previous.background &&
      old.length <= cells.length &&
      old.every((a, i) => {
        const b = cells[i];
        return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
      });
    function draw(i: number, replace: boolean) {
      const { x, y, w, h, fill } = cells[i];
      saved(ctx, () => {
        ctx.translate(x * ratio, y * ratio);
        ctx.scale(ratio, ratio);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        ctx.beginPath();
        if (!fill && background) ctx.fillStyle = background;
        if (replace && !(fill && opaqueHex.test(fill))) {
          ctx.clearRect(0, 0, w, h);
          if (background) {
            ctx.fillStyle = background;
            ctx.fillRect(0, 0, w, h);
          }
        }
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fillRect(0, 0, w, h);
        }
        paint(ctx, items[i]);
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
      if (dirty.length > 1) moveRun(ctx, ratio, old, cells, dirty);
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
      if (old.length === cells.length) return { cells, ratio, background, underlay };
    } else {
      reset();
      for (let i = 0; i < cells.length; i++) draw(i, false);
    }
    return reusable(cells, ctx, ratio) ? { cells, ratio, background } : undefined;
  });
}
