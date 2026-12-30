import { Element, Muser, regions } from 'muser';
import { family, type Mount, type Panel } from './scene';

const paths = new Map<string, Path2D>();
function path(d: string) {
  let value = paths.get(d);
  if (!value) {
    if (paths.size >= 512) paths.clear();
    value = new Path2D(d);
    paths.set(d, value);
  }
  return value;
}

// Match the alphabetic baseline of the DOM's centered line box. Measure each
// font once, not every label, and keep clipping independent of text scaling.
const fonts = new Map<number, string>();
function fontName(size: number, bold = false) {
  const key = bold ? -size : size;
  let name = fonts.get(key);
  if (!name) {
    name = (bold ? '700 ' : '400 ') + size + 'px ' + family;
    fonts.set(key, name);
  }
  return name;
}
const baselines = new Map<string, number>();
function baseline(ctx: CanvasRenderingContext2D, font: string) {
  let offset = baselines.get(font);
  if (offset === undefined) {
    const m = ctx.measureText('M');
    offset = Math.floor((m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
    baselines.set(font, offset);
  }
  return offset;
}

function paint(ctx: CanvasRenderingContext2D, panel: Panel) {
  // Canvas 'auto' can select different kerning than a DOM text run.
  ctx.fontKerning = 'normal';
  ctx.lineJoin = ctx.lineCap = 'round';
  let font = '';
  for (const item of panel.items) {
    const { x, y } = item;
    if (item.kind === 'text') {
      const next = fontName(item.size, item.bold);
      if (next !== font) ctx.font = font = next;
      const align = item.align ?? 'left';
      ctx.textAlign = align;
      ctx.fillStyle = item.color;
      if (item.width !== undefined) {
        const w = item.width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          x - (align === 'center' ? w / 2 : align === 'right' ? w : 0),
          y - item.size,
          w,
          2 * item.size
        );
        ctx.clip();
      }
      ctx.fillText(item.value, x, y + baseline(ctx, font));
      if (item.width !== undefined) ctx.restore();
    } else if (item.kind === 'path') {
      const shape = path(item.d);
      ctx.save();
      ctx.translate(x, y);
      if (item.fill) {
        ctx.fillStyle = item.fill;
        ctx.fill(shape);
      }
      if (item.stroke) {
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = item.line ?? 1;
        ctx.stroke(shape);
      }
      ctx.restore();
    } else {
      const { w, h, radius = 0, fill, stroke } = item;
      ctx.fillStyle = fill;
      if (!radius && !stroke) {
        ctx.fillRect(x, y, w, h);
        continue;
      }
      const inset = stroke ? 0.5 : 0;
      ctx.beginPath();
      ctx.roundRect(x + inset, y + inset, w - 2 * inset, h - 2 * inset, Math.max(0, radius - inset));
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    }
  }
}

class Dashboard extends Element<{ layout: Panel[] }> {
  render() {
    return regions(
      () => this.props.layout,
      paint,
      (panel) => panel.items
    );
  }
}

export const mount: Mount = (host, width, height, ratio) => {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  host.replaceChildren(canvas);
  const root = new Dashboard({ canvas, width, height, pixelRatio: ratio, backgroundColor: '#f6f7f9' });
  const app = new Muser([root]);
  return {
    render(panels, done) {
      app.render({ layout: panels });
      done();
    },
    destroy() {
      app.destroy();
      canvas.remove();
    },
  };
};
