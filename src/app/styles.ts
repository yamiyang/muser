import type { Style } from './nodes';

export function decorated(s: Style) {
  return !!(
    s.overflow === 'hidden' ||
    s.borderWidth ||
    s.borderTopWidth ||
    s.borderBottomWidth ||
    s.borderLeftWidth ||
    s.borderRightWidth ||
    s.borderTopLeftRadius !== undefined ||
    s.borderTopRightRadius !== undefined ||
    s.borderBottomLeftRadius !== undefined ||
    s.borderBottomRightRadius !== undefined
  );
}
function corners(s: Style) {
  const r = s.borderRadius ?? 0;
  return [
    s.borderTopLeftRadius ?? r,
    s.borderTopRightRadius ?? r,
    s.borderBottomRightRadius ?? r,
    s.borderBottomLeftRadius ?? r,
  ].map((v) => Math.max(0, v));
}
export function frame(
  ctx: CanvasRenderingContext2D,
  s: Style,
  pr: number,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const path = new Path2D();
  const r = corners(s).map((v) => v * pr);
  x *= pr;
  y *= pr;
  w *= pr;
  h *= pr;
  path.roundRect(x, y, w, h, r);
  ctx.save();
  if (s.backgroundColor) {
    ctx.fillStyle = s.backgroundColor;
    ctx.fill(path);
  }
  if (s.overflow === 'hidden') ctx.clip(path);
  return () => {
    ctx.restore();
    const a = s.borderWidth ?? 0;
    const widths = [
      s.borderTopWidth ?? a,
      s.borderRightWidth ?? a,
      s.borderBottomWidth ?? a,
      s.borderLeftWidth ?? a,
    ];
    if (!widths.some((v) => v > 0)) return;
    ctx.save();
    try {
      ctx.clip(path);
      ctx.strokeStyle = s.borderColor ?? '#000';
      const points = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
      for (let i = 0; i < 4; i++) {
        if (widths[i] <= 0) continue;
        const uniform = widths.every((v) => v === widths[0]);
        ctx.save();
        if (!uniform) {
          const wedge = new Path2D();
          const p = points[i],
            q = points[(i + 1) % 4];
          wedge.moveTo(p[0], p[1]);
          wedge.lineTo(q[0], q[1]);
          wedge.lineTo(x + w / 2, y + h / 2);
          wedge.closePath();
          ctx.clip(wedge);
        }
        ctx.lineWidth = widths[i] * pr * 2;
        ctx.stroke(path);
        ctx.restore();
        if (uniform) break;
      }
    } finally {
      ctx.restore();
    }
  };
}
