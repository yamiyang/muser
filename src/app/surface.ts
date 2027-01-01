import { RenderNode, useRenderNode, type Brush } from 'motmot/core';
import { drawRich } from './rich';
import { decorated, frame } from './styles';
import { canShare, compose, paintRun } from './batch';
import { CanvasLeaf } from './painting';
import { brushLabel } from 'motmot-text';
import { insets, windowOf, type Branch, type Live, type Statistics } from './tree';

function background(b: Brush, style: Branch['style'], x: number, y: number, w: number, h: number) {
  const fillStyle = style.backgroundColor;
  if (!fillStyle || w <= 0 || h <= 0) return;
  if (style.borderRadius)
    b.circleRect([x, y, w, h, Math.min(style.borderRadius, w / 2, h / 2)], { fillStyle });
  else b.rect([x, y, w, h], { fillStyle });
}

// Text does not need an Element, a backing bitmap or a pointer listener per
// row. Its layout, hit testing and selection use the exact same line records.
function lineText(b: Brush, ratio: number, node: Branch, x: number, y: number) {
  const { box, style, range } = node;
  const inset = insets(style);
  const label = node.label!;
  const finish = decorated(style) ? frame(b.ctx, style, ratio, x, y, box.width, box.height) : undefined;
  if (!finish) background(b, style, x, y, box.width, box.height);
  const clip =
    label.width > box.width - inset.left - inset.right ||
    label.height > box.height - inset.top - inset.bottom;
  if (clip) {
    b.ctx.save();
    b.ctx.beginPath();
    b.ctx.rect(x * ratio, y * ratio, box.width * ratio, box.height * ratio);
    b.ctx.clip();
  }
  x += inset.left;
  y += inset.top;
  function drawLine(value: string, width: number, top: number) {
    const start = x + label.offset(width);
    const fillStyle = style.color ?? '#152136';
    brushLabel(b, ratio, value, [start, top + label.lineHeight / 2], {
      font: label.font,
      fillStyle,
      textAlign: 'left',
      textBaseline: 'middle',
    });
    if (style.textDecoration && style.textDecoration !== 'none')
      b.rect(
        [
          start,
          top + (style.textDecoration === 'underline' ? label.lineHeight - 2 : label.lineHeight / 2),
          width,
          1 / ratio,
        ],
        { fillStyle }
      );
  }
  if (label.rich) drawRich(b, ratio, node, x, y);
  else if (label.single && !range) {
    drawLine(label.value, label.width, y);
  } else {
    const lines = label.box.lines,
      bottom = b.ctx.canvas.height / ratio;
    for (let i = label.box.rowAt(-y); i < lines.length; i++) {
      const line = lines[i];
      if (line.y >= box.height || line.y + y >= bottom) break;
      const top = y + line.y;
      if (range && range[1] > line.start && range[0] < line.end) {
        const left = line.xAt(range[0]),
          right = line.xAt(range[1]);
        b.rect([x + label.offset(line.width) + left, top, right - left, label.lineHeight], {
          fillStyle: 'rgba(51,99,255,0.24)',
        });
      }
      drawLine(line.text, line.width, top);
    }
  }
  if (clip) b.ctx.restore();
  finish?.();
}

interface Frame {
  // Fraction of a backing pixel discarded by the parent when snapping this origin.
  phaseX?: number;
  phaseY?: number;
  offsetX?: number;
  offsetY?: number;
  batch: boolean;
  owner: Live;
  token: object;
  stats: Statistics;
}
function leaf(node: Branch) {
  if (node.spec.type !== 'control' && node.spec.type !== 'layer') return;
  const { component, props, resolveStyle } = node.props;
  return { ctor: component!, values: resolveStyle ? resolveStyle(props, node.style) : props! };
}

export function retainWidgets(widgets: Branch[]) {
  for (const node of widgets) {
    const live = node.live;
    if (node.props.runs) continue;
    if (!live.element || live.declared === node.props) continue;
    // The physical instance survived a scroll. Keep timers and destruction hooks
    // on the committed props, but leave its backing bitmap untouched.
    live.element.view.retainProps(leaf(node)!.values);
    live.declared = node.props;
  }
}
export class Surface extends RenderNode<Frame> {
  onLayoutSize?: (width: number, height: number, ratio: number) => void;
  protected override onCanvasResize(width: number, height: number, ratio: number) {
    if (this.onLayoutSize) this.onLayoutSize(width, height, ratio);
    else super.onCanvasResize(width, height, ratio);
  }
  private visibleTiles?: Set<Surface>;
  private releaseTiles() {
    if (this.disposed) return;
    const tiles = this.visibleTiles ?? Object.values(this.childMap);
    for (const tile of tiles) if (tile instanceof Surface) tile.releaseTiles();
    this.visibleTiles = undefined;
    this.view.releaseLayoutBitmap();
  }
  buildRenderer() {
    return (b: Brush) => {
      // Read the immutable paint token, never a closed-over layout snapshot.
      void this.props.token;
      const node = this.props.owner.current!;
      const stats = this.props.stats;
      const { width, height } = this.config;
      if (!node.parent && this.props.batch && compose(this.view, node, stats, this.PR)) return;
      const dx = this.props.offsetX ?? 0,
        dy = this.props.offsetY ?? 0;
      const cropped =
        !!dx || !!dy || node.box.width > width + 1 / this.PR || node.box.height > height + 1 / this.PR;
      const w = cropped ? node.box.width : width,
        h = cropped ? node.box.height : height;
      const finish = decorated(node.style) ? frame(b.ctx, node.style, this.PR, -dx, -dy, w, h) : undefined;
      if (!finish) background(b, node.style, -dx, -dy, w, h);
      try {
        const visible = cropped || node.live.scroll ? new Set<Surface>() : undefined;
        const [first, past] = windowOf(node);
        const scroll = node.live.scroll?.offset ?? 0;
        const batch = this.props.batch;
        const share = !cropped && batch && canShare(node, first, past, scroll, this.PR);
        if (share) stats.batches++;
        for (let i = first; i < past; i++) {
          const child = node.children[i],
            box = child.box;
          let x = box.x - dx,
            y = box.y - scroll - dy;
          if (cropped && (x >= width || y >= height || x + box.width <= 0 || y + box.height <= 0)) continue;
          if (share && child.spec.type === 'painter') {
            i = paintRun(node, i, past, scroll, this.PR, stats, b.ctx) - 1;
            continue;
          }
          stats.visited++;
          if (child.spec.type === 'text') {
            stats.paintedText++;
            lineText(b, this.PR, child, x, y);
            continue;
          }
          // A bubble containing only text has no native widget state. Draw it
          // in the viewport layer so walking the whole history cannot accumulate
          // one offscreen bitmap per visited bubble.
          if (
            node.live.scroll &&
            !cropped &&
            !decorated(child.style) &&
            !child.live.element &&
            !child.live.scroll &&
            (child.spec.type === 'row' || child.spec.type === 'column' || child.spec.type === 'view') &&
            child.children.every(
              (n) =>
                n.spec.type === 'text' &&
                n.box.x >= 0 &&
                n.box.y >= 0 &&
                n.box.x + n.box.width <= box.width &&
                n.box.y + n.box.height <= box.height
            )
          ) {
            background(b, child.style, x, y, box.width, box.height);
            for (const label of child.children) {
              stats.visited++;
              stats.paintedText++;
              lineText(b, this.PR, label, x + label.box.x, y + label.box.y);
            }
            continue;
          }
          if (child.live.drawing) {
            child.live.drawing.paint(child, stats, b.ctx, x * this.PR, y * this.PR, this.PR);
            continue;
          }
          const w = leaf(child);
          const ctor = w?.ctor ?? (child.spec.type === 'painter' ? CanvasLeaf : Surface);
          let tileWidth = box.width,
            tileHeight = box.height,
            offsetX = 0,
            offsetY = 0,
            phaseX = 0,
            phaseY = 0;
          if (ctor !== CanvasLeaf) {
            // Snap both edges, not the size, so neighboring siblings share an edge.
            const pr = this.PR;
            const originX = x * pr + (this.props.phaseX ?? 0),
              originY = y * pr + (this.props.phaseY ?? 0);
            const right = Math.round(originX + box.width * pr),
              bottom = Math.round(originY + box.height * pr);
            const left = Math.round(originX),
              top = Math.round(originY);
            phaseX = originX - left;
            phaseY = originY - top;
            x = left / pr;
            y = top / pr;
            tileWidth = (right - left) / pr;
            tileHeight = (bottom - top) / pr;
            if (!tileWidth || !tileHeight) continue;
            // Keep the logical subtree and its keys. Only the visible portion
            // of an oversized container gets a physical backing store.
            if (
              ctor === Surface &&
              (cropped ||
                node.live.scroll ||
                right - left > 8192 ||
                bottom - top > 8192 ||
                (right - left) * (bottom - top) > 16777216) &&
              (tileHeight > height + 1 / pr || tileWidth > width + 1 / pr)
            ) {
              const l = Math.max(0, left),
                t = Math.max(0, top);
              tileWidth = (Math.min(Math.round(width * pr), right) - l) / pr;
              tileHeight = (Math.min(Math.round(height * pr), bottom) - t) / pr;
              if (tileWidth <= 0 || tileHeight <= 0) continue;
              offsetX = (l - left) / pr;
              offsetY = (t - top) / pr;
              x = l / pr;
              y = t / pr;
            }
          }
          const props = w?.values ?? {
            owner: child.live,
            token: (child.paint ??= {}),
            stats,
            batch,
            offsetX,
            offsetY,
            phaseX,
            phaseY,
          };
          const handle = useRenderNode<object>(ctor, {
            key: String(child.live.id),
            width: tileWidth,
            height: tileHeight,
            alpha: true,
          })(props);
          child.live.element = handle.element;
          if (visible && handle.element instanceof Surface) visible.add(handle.element);
          handle.paste({ x, y, replaceProps: !!w });
          if (w) child.live.declared = child.props;
        }
        if (visible && this.visibleTiles)
          for (const tile of this.visibleTiles) if (!visible.has(tile)) tile.releaseTiles();
        this.visibleTiles = visible;
      } finally {
        if (finish) {
          // A later direct child update must still pass through the clip and border.
          void b.ctx;
          finish();
        }
      }
    };
  }
}
