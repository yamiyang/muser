import { Element, Mot, useElement, type Brush } from 'motmot/core';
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

function paint(ctx: CanvasRenderingContext2D, panel: Panel, ratio: number) {
  ctx.scale(ratio, ratio);
  // Canvas 'auto' can select different kerning than a DOM text run.
  ctx.fontKerning = 'normal';
  ctx.fillStyle = panel.fill;
  ctx.fillRect(0, 0, panel.w, panel.h);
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

class Section extends Element<{ initial: Panel }> {
  state = { panel: undefined as Panel | undefined };
  created() {
    this.state.panel = this.props.initial;
  }
  render() {
    return (b: Brush) => paint(b.ctx, this.state.panel!, this.PR);
  }
}

class Dashboard extends Element {
  state = { layout: [] as Panel[] };
  render() {
    return () => {
      for (const p of this.state.layout) {
        useElement(Section, { key: p.key, width: p.w, height: p.h })({ initial: p }).paste(p);
      }
    };
  }
}

export const mount: Mount = (host, width, height, ratio) => {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  host.replaceChildren(canvas);
  const root = new Dashboard({ canvas, width, height, pixelRatio: ratio, backgroundColor: '#f6f7f9' });
  const app = new Mot([root]);
  // Retain the closed detail surface for the next record, at most one drawer.
  // It is absent from the root placements while closed and is destroyed with the root.
  let previous: Panel[] | undefined;
  return {
    render(panels, done) {
      if (!previous) {
        root.state.layout = panels;
        app.render();
      } else {
        let layout = panels.length !== previous.length;
        for (let i = 0; i < panels.length; i++) {
          const p = panels[i],
            old = previous[i];
          if (p === old) continue;
          if (!old || old.key !== p.key || old.x !== p.x || old.y !== p.y || old.w !== p.w || old.h !== p.h)
            layout = true;
          const layer = root.childMap[p.key] as Section | undefined;
          const oldPaint = layer?.state.panel;
          if (
            layer &&
            (oldPaint?.items !== p.items ||
              oldPaint.fill !== p.fill ||
              oldPaint.h !== p.h ||
              oldPaint.w !== p.w)
          )
            void layer.setState({ panel: p });
        }
        // An unchanged arrangement lets the core submit eligible updates
        // straight to the root. Recompose on moves, overlays and page changes.
        if (layout) {
          const current = new Set(panels.map((p) => p.key));
          for (const p of previous) {
            if (current.has(p.key) || p.key === 'drawer') continue;
            root.childMap[p.key].destroy();
            delete root.childMap[p.key];
          }
          void root.setState({ layout: panels });
        }
        app.flush();
      }
      previous = panels;
      done();
    },
    destroy() {
      app.destroy();
      canvas.remove();
    },
  };
};
