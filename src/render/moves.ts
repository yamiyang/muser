import { saved } from '../surface';
import type { Position } from './renderTree';

// Choose one vertical run only. A second self-copy could read pixels already
// overwritten by the first. Disjoint slots and exact matches make either
// direction safe even when source and destination overlap.
export function findMove<T extends Position>(
  old: T[],
  cells: T[],
  dirty: number[],
  key: (item: T) => unknown,
  matches: (a: T, b: T) => boolean
) {
  const sources = new Map<unknown, T>();
  for (const i of dirty) sources.set(key(old[i]), old[i]);
  let start = 0,
    best = 0,
    length = 0,
    height = 0,
    bestHeight = 0;
  let source: T | undefined, dest: T | undefined;
  for (let k = 0; k < dirty.length; k++) {
    const b = cells[dirty[k]],
      a = sources.get(key(b));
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
    from = sources.get(key(to))!;
  return { from, to, height: bestHeight, best, length };
}

export function copyMove(
  ctx: CanvasRenderingContext2D,
  ratio: number,
  dirty: number[],
  move: {
    from: Position;
    to: Position;
    height: number;
    best: number;
    length: number;
  }
) {
  const { from, to, height, best, length } = move;
  const x = to.x * ratio,
    y = to.y * ratio,
    w = to.w * ratio,
    h = height * ratio;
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
