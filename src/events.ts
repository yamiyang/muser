import type { RenderNode } from './render/node';
import { isDOM } from './types';
import { contentBounds } from './viewport';
import { localPoint, Placement } from './render/renderTree';

export interface ElementEvent {
  name: string;
  event: Event;
  x: number;
  y: number;
  type: 'trigger' | 'bubble';
}
export type Listener = (event: ElementEvent) => void;
type Point = { x: number; y: number };
type Hits = Map<RenderNode, Point>;

export class Events {
  private listeners = new Map<string, Set<Listener>>();
  on(name: string, listener: Listener) {
    const group = this.listeners.get(name) ?? new Set<Listener>();
    this.listeners.set(name, group);
    group.add(listener);
    return () => {
      group.delete(listener);
    };
  }
  emit(event: ElementEvent) {
    this.listeners.get(event.name)?.forEach((listener) => listener(event));
  }
  clear() {
    this.listeners.clear();
  }
}

function visit(node: RenderNode, children: readonly Placement[], point: Point, event: Event, hits: Hits) {
  let bubble = false;
  for (let i = children.length - 1; i >= 0; i--) {
    const p = children[i];
    const local = localPoint(p, point.x, point.y);
    if (!local || p.child.disposed) continue;
    hits.set(p.child, local);
    visit(p.child, p.nested, local, event, hits);
    bubble = true;
    if (event.cancelBubble) return;
  }
  node.events.emit({ ...point, event, name: event.type, type: bubble ? 'bubble' : 'trigger' });
}

/** Client bounds of the area painted by this root. */
export function clientBounds(root: RenderNode) {
  const canvas = root.domCanvas;
  if (!canvas) throw new Error('Client coordinates require a mounted DOM canvas');
  return root.config.autoResize ? contentBounds(canvas) : canvas.getBoundingClientRect();
}

/** Convert a DOM pointer using the same logical viewport as picking. */
export function clientPoint(root: RenderNode, { clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>) {
  const rect = clientBounds(root);
  return {
    x: (clientX - rect.left) * (rect.width ? root.config.width / rect.width : 1),
    y: (clientY - rect.top) * (rect.height ? root.config.height / rect.height : 1),
  };
}

export function connect(root: RenderNode) {
  // Checking the surface type internally does not expose it to a painter.
  const canvas = root.domCanvas ?? root.view.canvas;
  if (!isDOM(canvas)) return () => {};
  let overRoot = false;
  let previous: Hits = new Map();
  const handle = (event: MouseEvent) => {
    const hits: Hits = new Map();
    const point = clientPoint(root, event);
    if (event.type !== 'mouseleave') visit(root, root.view.placements, point, event, hits);
    if (event.type === 'mouseleave') root.events.emit({ ...point, event, name: 'mouseleave', type: 'trigger' });
    for (const [node, pos] of previous)
      if (!hits.has(node)) node.events.emit({ ...pos, event, name: 'out', type: 'trigger' });
    for (const [node, pos] of hits)
      if (!previous.has(node)) node.events.emit({ ...pos, event, name: 'in', type: 'trigger' });
    const inside = event.type !== 'mouseleave';
    if (inside !== overRoot) root.events.emit({ ...point, event, name: inside ? 'in' : 'out', type: 'trigger' });
    overRoot = inside;
    previous = hits;
  };
  const names = ['click', 'dblclick', 'mousedown', 'mouseup', 'mousemove', 'mouseleave', 'wheel'] as const;
  for (const name of names)
    canvas.addEventListener(name, handle, { passive: name === 'wheel' && !!root.config.passiveWheel });
  return () => {
    for (const name of names) canvas.removeEventListener(name, handle);
    previous.clear();
  };
}

// A projected surface supplies logical coordinates directly, even if its
// backing canvas is detached or has no DOM event target (OffscreenCanvas).
function foreground(node: RenderNode, children: readonly Placement[], point: Point): RenderNode {
  for (let i = children.length - 1; i >= 0; i--) {
    const p = children[i];
    const local = localPoint(p, point.x, point.y);
    if (local && !p.child.disposed) return foreground(p.child, p.nested, local);
  }
  return node;
}

export function pickAt(root: RenderNode, x: number, y: number) {
  if (root.disposed || !(x >= 0 && y >= 0 && x < root.config.width && y < root.config.height)) return;
  const point = { x, y };
  return {
    x,
    y,
    target: foreground(root, root.view.placements, point),
    dispatch(event: Event) {
      if (!root.disposed) visit(root, root.view.placements, point, event, new Map());
    },
  };
}
