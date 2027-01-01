import { RenderNode, type Brush } from 'motmot/core';
import type { Branch, Live, Statistics } from './tree';
import { hit, invalidate, rect, insets, setInteraction } from './tree';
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
  point: (x: number, y: number) => { x: number; y: number },
  repaint: () => void
) {
  const binding = new AbortController();
  const held = new Map<number, Live>();
  // The browser only sees a single DOM target. Preserve the logical target
  // across capture, dragging, and a reconciliation between down and click.
  let released: number | undefined;
  let hover: Live[] = [];
  let link: Live | undefined;
  function linkAt(node: Branch | undefined, x: number, y: number) {
    if (!node?.label?.rich) return;
    const box = rect(node),
      padding = insets(node.style);
    const px = x - box.x - padding.left,
      py = y - box.y - padding.top;
    return node.label.rich.parts.find(
      (p) =>
        p.run.onClick && px >= p.x && px < p.x + p.width && py >= p.y && py < p.y + node.label!.lineHeight
    );
  }
  let last: PointerEvent | undefined;
  const opts = (node: Branch) => node.props as PaintOptions;
  function local(node: Branch, event: PointerEvent, x: number, y: number) {
    const box = rect(node);
    return {
      x: x - box.x,
      y: y - box.y,
      width: box.width,
      height: box.height,
      pointerId: event.pointerId,
      buttons: event.buttons,
      pointerType: event.pointerType || 'mouse',
      event,
      stopPropagation: () => event.stopPropagation(),
      preventDefault: () => event.preventDefault(),
    };
  }
  // Logical enter/leave compare keyed ancestor chains. Moving between two
  // children, including mirrored accessible controls, keeps the row hovered.
  function move(event: PointerEvent, leave = false) {
    if (event.pointerType === 'touch' || binding.signal.aborted) return;
    const current = root();
    if (!current) return;
    last = leave ? undefined : event;
    const { x, y } = point(event.clientX, event.clientY);
    let node: Branch | undefined =
      leave || x < 0 || y < 0 || x >= current.box.width || y >= current.box.height
        ? undefined
        : hit(current, x, y);
    const part = linkAt(node, x, y);
    const owner = part ? node!.live : undefined;
    if (link !== owner || link?.linkHover !== part?.index) {
      if (link) {
        link.linkHover = undefined;
        invalidate(link.current);
      }
      link = owner;
      if (owner) {
        owner.linkHover = part!.index;
        invalidate(owner.current);
      }
      canvas.style.cursor = owner ? 'pointer' : '';
      repaint();
    }
    const path: Live[] = [];
    for (; node; node = node.parent) path.push(node.live);
    path.reverse();
    const old = hover;
    let i = 0;
    while (i < old.length && old[i] === path[i]) i++;
    hover = path;
    function notify(live: Live, enter: boolean) {
      const n = live.current;
      if (!n || binding.signal.aborted || hover !== path) return;
      if (setInteraction(live, 'hover', enter)) repaint();
      opts(n).onHoverChange?.(enter);
      if (live.current === n) opts(n)[enter ? 'onPointerEnter' : 'onPointerLeave']?.(local(n, event, x, y));
    }
    for (let j = old.length - 1; j >= i; j--) notify(old[j], false);
    for (; i < path.length; i++) notify(path[i], true);
  }
  canvas.addEventListener('pointerover', (e) => move(e), { signal: binding.signal });
  canvas.addEventListener(
    'pointerleave',
    (e) => {
      if (
        e.relatedTarget instanceof Element &&
        e.relatedTarget.closest('[data-motmot-mirror]')?.previousElementSibling === canvas
      )
        return;
      move(e, true);
    },
    { signal: binding.signal }
  );
  function release(id: number) {
    held.delete(id);
    if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  // Track a primary press separately from painter capture. A release
  // outside the canvas, browser blur or a cancelled touch must also clear it.
  let pressing: { id: number; path: Live[] } | undefined;
  function endPress(event?: PointerEvent) {
    if (!pressing || (event && event.pointerId !== pressing.id)) return;
    const path = pressing.path;
    pressing = undefined;
    for (const live of path) if (setInteraction(live, 'pressed', false)) repaint();
  }
  for (const event of ['pointerup', 'pointercancel'] as const)
    canvas.ownerDocument.addEventListener(event, endPress, { capture: true, signal: binding.signal });
  canvas.ownerDocument.defaultView?.addEventListener(
    'blur',
    () => {
      endPress();
      if (last) move(last, true);
    },
    { signal: binding.signal }
  );
  function dispatch(name: Handler, event: PointerEvent) {
    if (name === 'onPointerMove') move(event);
    const current = root();
    if (!current) return;
    const { x, y } = point(event.clientX, event.clientY);
    const id = event.pointerId;
    const captured = held.get(id);
    const node = captured ? captured.current : hit(current, x, y);
    if (name === 'onPointerDown') {
      released = undefined;
      if (event.button === 0 && (!pressing || pressing.id === id || event.isPrimary)) {
        endPress();
        const path: Live[] = [];
        for (let n = node; n; n = n.parent) {
          if (!n.restyle && !n.groupTargets) continue;
          path.push(n.live);
          if (setInteraction(n.live, 'pressed', true)) repaint();
        }
        if (path.length) pressing = { id, path };
      }
    }
    if (name === 'onPointerUp' || name === 'onPointerCancel') {
      endPress(event);
      released = name === 'onPointerUp' ? captured?.id : undefined;
      if (captured) release(id);
    }
    if (name === 'onClick') {
      const origin = released;
      released = undefined;
      if (event.detail && (origin !== undefined || node?.spec.type === 'painter') && origin !== node?.live.id)
        return;
    }
    if (!node) return;
    if (name === 'onClick') {
      const part = linkAt(node, x, y);
      if (part) {
        if (!node.range || node.range[0] === node.range[1]) part.run.onClick?.();
        return;
      }
    }
    if (
      name === 'onPointerDown' &&
      node.spec.type === 'painter' &&
      (opts(node).onPointerDown || opts(node).onClick)
    ) {
      held.set(id, node.live);
      if (event.isTrusted) canvas.setPointerCapture(id);
    }
    // Native controls own activation (including the keyboard and AT paths).
    if (name === 'onClick' && ['button', 'control', 'input', 'textarea'].includes(node.spec.type)) return;
    for (let n: Branch | undefined = node; n; n = n.parent) {
      if (n.live.current !== n || binding.signal.aborted) return;
      if (
        n.spec.type === 'painter' ||
        n.spec.type === 'view' ||
        n.spec.type === 'row' ||
        n.spec.type === 'column' ||
        n.spec.type === 'scroll'
      )
        opts(n)[name]?.(local(n, event, x, y));
      if (event.cancelBubble) break;
    }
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
      endPress(event);
      if (held.has(event.pointerId)) dispatch('onPointerCancel', event);
    },
    { signal: binding.signal }
  );
  return {
    refresh() {
      if (last) move(last);
    },
    reconcile() {
      for (const [id, owner] of held) if (!owner.current) release(id);
    },
    dispose() {
      binding.abort();
      hover = [];
      pressing = undefined;
      last = undefined;
      released = undefined;
      for (const id of held.keys()) release(id);
    },
  };
}
