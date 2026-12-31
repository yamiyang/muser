import { RenderNode, type Brush } from 'motmot/core';
import type { Branch, Live, Statistics } from './tree';
import { hit, invalidate, rect } from './tree';
import type { PaintOptions, Scope } from './native';

interface Frame {
  owner: Live;
  token: object;
  stats: Statistics;
}

export class CanvasLeaf extends RenderNode<Frame> {
  buildRenderer() {
    return (brush: Brush) => {
      void this.props.token;
      const node = this.props.owner.current!;
      const scope = node.scopes![node.scopes!.length - 1];
      const { width, height } = this.config;
      const ctx = brush.ctx;
      // The backing store is private. Native paths, gradients and text work in
      // local logical coordinates even when nested in a scroller at high DPI.
      ctx.save();
      ctx.beginPath();
      try {
        ctx.setTransform(this.PR, 0, 0, this.PR, 0, 0);
        if (node.style.backgroundColor) {
          ctx.fillStyle = node.style.backgroundColor;
          ctx.fillRect(0, 0, width, height);
        }
        this.props.stats.draws++;
        scope.dirty = false;
        scope.observer.track(() =>
          scope.execute({ ctx, width, height, pixelRatio: this.PR, props: node.props })
        );
      } finally {
        ctx.beginPath();
        ctx.restore();
      }
    };
  }
}

// Signal-only edits bypass the layout tree. A hidden painter remembers the
// invalidation until its next visible placement, even through multiple edits.
export function redraw(scope: Scope, queued?: Set<Live>) {
  const branch = scope.owner?.current;
  if (!scope.active || !scope.dirty || !branch) return;
  const picture = branch.live.picture;
  const frame = picture?.placement?.request(picture);
  if (frame) return frame;
  const owner = branch.live.drawing ? branch.parent?.live : branch.live;
  const element = owner?.element;
  if (!element || element.disposed) return;
  let { x, y, width, height } = branch.box;
  for (let parent = branch.parent; parent; parent = parent.parent) {
    y -= parent.live.scroll?.offset ?? 0;
    const right = Math.min(parent.box.width, x + width),
      bottom = Math.min(parent.box.height, y + height);
    x = Math.max(0, x);
    y = Math.max(0, y);
    width = right - x;
    height = bottom - y;
    if (width <= 0 || height <= 0) {
      invalidate(branch);
      return;
    }
    x += parent.box.x;
    y += parent.box.y;
  }
  if (queued && owner) {
    if (queued.has(owner)) return;
    queued.add(owner);
  }
  return element.view.requestPaint();
}

type Handler = 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onClick';
export function bindPointers(
  canvas: HTMLCanvasElement,
  root: () => Branch | undefined,
  point: (x: number, y: number) => { x: number; y: number }
) {
  const binding = new AbortController();
  const held = new Map<number, Live>();
  // The browser only sees a single DOM target. Preserve the logical target
  // across capture, dragging, and a reconciliation between down and click.
  let released: number | undefined;
  function release(id: number) {
    held.delete(id);
    if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  function dispatch(name: Handler, event: PointerEvent) {
    const current = root();
    if (!current) return;
    const { x, y } = point(event.clientX, event.clientY);
    const id = event.pointerId;
    const captured = held.get(id);
    const node = captured ? captured.current : hit(current, x, y);
    if (name === 'onPointerDown') released = undefined;
    if (name === 'onPointerUp' || name === 'onPointerCancel') {
      released = name === 'onPointerUp' ? captured?.id : undefined;
      if (captured) release(id);
    }
    if (name === 'onClick') {
      const origin = released;
      released = undefined;
      if (event.detail && origin !== node?.live.id) return;
    }
    if (!node || node.spec.type !== 'painter') return;
    const opts = node.props as PaintOptions;
    const fn = opts[name];
    if (name === 'onPointerDown' && (fn || opts.onClick)) {
      held.set(id, node.live);
      if (event.isTrusted) canvas.setPointerCapture(id);
    }
    if (!fn) return;
    const box = rect(node);
    fn({
      x: x - box.x,
      y: y - box.y,
      width: box.width,
      height: box.height,
      pointerId: id,
      buttons: event.buttons,
      event,
    });
  }
  const handlers = {
    pointerdown: 'onPointerDown',
    pointermove: 'onPointerMove',
    pointerup: 'onPointerUp',
    pointercancel: 'onPointerCancel',
    click: 'onClick',
  } as const;
  for (const [name, fn] of Object.entries(handlers)) {
    canvas.addEventListener(name, (e) => dispatch(fn, e as PointerEvent), { signal: binding.signal });
  }
  canvas.addEventListener(
    'lostpointercapture',
    (event) => {
      if (held.has(event.pointerId)) dispatch('onPointerCancel', event);
    },
    { signal: binding.signal }
  );
  return {
    reconcile() {
      for (const [id, owner] of held) if (!owner.current) release(id);
    },
    dispose() {
      binding.abort();
      released = undefined;
      for (const id of held.keys()) release(id);
    },
  };
}
