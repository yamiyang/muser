import { RenderNode, useRenderNode, type Brush } from 'motmot/core';
import { Button, Input, Textarea } from 'motmot-ui';
import { canShare, compose, paintRun } from './batch';
import { CanvasLeaf } from './painting';
import { brushLabel } from 'motmot-text';
import { insets, windowOf, type Branch, type Live, type Statistics } from './tree';

function background(b: Brush, style: Branch['style'], x: number, y: number, w: number, h: number) {
  const fillStyle = style.backgroundColor;
  if (!fillStyle || w <= 0 || h <= 0) return;
  if (style.borderRadius) b.circleRect([x, y, w, h, style.borderRadius], { fillStyle });
  else b.rect([x, y, w, h], { fillStyle });
}

// Text does not need an Element, a backing bitmap or a pointer listener per
// row. Its layout, hit testing and selection use the exact same line records.
function lineText(b: Brush, ratio: number, node: Branch, x: number, y: number) {
  const { box, style, range } = node;
  const inset = insets(style);
  const label = node.label!;
  background(b, style, x, y, box.width, box.height);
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
  if (label.single && !range) {
    brushLabel(b, ratio, label.value, [x, y + label.lineHeight / 2], {
      font: label.font,
      fillStyle: style.color ?? '#152136',
      textAlign: 'left',
      textBaseline: 'middle',
    });
  } else
    for (const line of label.box.lines) {
      if (line.y >= box.height) break;
      const top = y + line.y;
      if (range && range[1] > line.start && range[0] < line.end) {
        const left = line.xAt(range[0]),
          right = line.xAt(range[1]);
        b.rect([x + left, top, right - left, label.lineHeight], { fillStyle: 'rgba(51,99,255,0.24)' });
      }
      brushLabel(b, ratio, line.text, [x, top + label.lineHeight / 2], {
        font: label.font,
        fillStyle: style.color ?? '#152136',
        textAlign: 'left',
        textBaseline: 'middle',
      });
    }
  if (clip) b.ctx.restore();
}

interface Frame {
  batch: boolean;
  owner: Live;
  token: object;
  stats: Statistics;
}
function leaf(node: Branch) {
  const { key, style, testId, ref, onMount, onClick, semantics, ...props } = node.props;
  switch (node.spec.type) {
    case 'control':
      return { ctor: node.props.component!, values: node.props.props! };
    case 'button':
      return { ctor: Button, values: { ...props, action: onClick } };
    case 'textarea':
      return { ctor: Textarea, values: props };
    case 'input':
      return { ctor: Input, values: props };
  }
}

export function retainWidgets(widgets: Branch[]) {
  for (const node of widgets) {
    const live = node.live;
    if (!live.element || live.declared === node.props) continue;
    // The physical instance survived a scroll. Keep timers and destruction hooks
    // on the committed props, but leave its backing bitmap untouched.
    live.element.view.retainProps(leaf(node)!.values);
    live.declared = node.props;
  }
}
export class Surface extends RenderNode<Frame> {
  buildRenderer() {
    return (b: Brush) => {
      // Read the immutable paint token, never a closed-over layout snapshot.
      void this.props.token;
      const node = this.props.owner.current!;
      const stats = this.props.stats;
      const { width, height } = this.config;
      if (!node.parent && this.props.batch && compose(this.view, node, stats, this.PR)) return;
      background(b, node.style, 0, 0, width, height);
      const [first, past] = windowOf(node);
      const scroll = node.live.scroll?.offset ?? 0;
      const batch = this.props.batch;
      const share = batch && canShare(node, first, past, scroll, this.PR);
      if (share) stats.batches++;
      for (let i = first; i < past; i++) {
        const child = node.children[i],
          box = child.box;
        const x = box.x,
          y = box.y - scroll;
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
        const props = w?.values ?? { owner: child.live, token: (child.paint ??= {}), stats, batch };
        const handle = useRenderNode<object>(ctor, {
          key: String(child.live.id),
          width: box.width,
          height: box.height,
          alpha: true,
        })(props);
        child.live.element = handle.element;
        handle.paste({ x, y, replaceProps: !!w });
        if (w) child.live.declared = child.props;
      }
    };
  }
}
