import { saved } from '../surface';
import { RenderDirty as D } from './dirty';
import { brushProperty } from './properties';

// Store only engine-owned operations with captured backing-pixel arguments.
// Never store a user painter: it may subscribe to state or mount children.
export interface WindowRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Command = (ctx: CanvasRenderingContext2D, visible?: WindowRect) => void;

// Propagate an ancestor's visible window only through exact one-to-one
// copies. Sampling, rotation, filters or shadows need the whole source.
export function localWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  visible?: WindowRect
): WindowRect | undefined {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return;
  const left = Math.max(0, (visible?.left ?? 0) - x);
  const top = Math.max(0, (visible?.top ?? 0) - y);
  const right = Math.min(w, (visible?.right ?? ctx.canvas.width) - x);
  const bottom = Math.min(h, (visible?.bottom ?? ctx.canvas.height) - y);
  if ((!left && !top && right === w && bottom === h) || right <= left || bottom <= top) return;
  if (
    !visible &&
    (ctx.globalCompositeOperation !== 'source-over' ||
      (ctx.filter && ctx.filter !== 'none') ||
      ctx.shadowColor !== 'rgba(0, 0, 0, 0)' ||
      !ctx.getTransform?.()?.isIdentity)
  )
    return;
  return { left, top, right, bottom };
}

export class HiddenFrame {
  readonly commands: Command[] = [];
  hasCopies = false;
  private visible?: WindowRect;
  constructor(readonly background?: string) {}

  draw(ctx: CanvasRenderingContext2D, visible?: WindowRect) {
    const last = this.visible;
    if (
      last &&
      visible &&
      last.left <= visible.left &&
      last.top <= visible.top &&
      last.right >= visible.right &&
      last.bottom >= visible.bottom
    )
      return;
    // A failed copy must never make an incomplete surface reusable.
    this.visible = undefined;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (this.background) {
      ctx.fillStyle = this.background;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    for (const command of this.commands) command(ctx, visible);
    this.visible = visible;
  }
}

// Only immutable Canvas styles can be applied later. Gradients and patterns
// can be edited by the caller, so those take the immediate path.
export function captureStyle(style: object, ratio: number) {
  let immutable = true;
  let impact = D.None;
  const entries = Object.entries(style);
  for (const entry of entries) {
    const value = entry[1];
    if (value === undefined) continue;
    impact |= brushProperty(entry[0]);
    if (!['string', 'number', 'boolean'].includes(typeof value)) immutable = false;
    if (typeof value === 'string' && value.includes('pr'))
      entry[1] = value.replace(/([\d.]+)pr\b/g, (_, n) => Number(n) * ratio + 'px');
  }
  const wrap =
    (draw: Command): Command =>
    (ctx) =>
      saved(ctx, () => {
        for (const [key, value] of entries) if (value !== undefined) Reflect.set(ctx, key, value);
        draw(ctx);
      });
  return { immutable: immutable && impact !== D.Full, impact, wrap };
}
