import type { Element } from './element';
import { isDOM } from './types';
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
type Hits = Map<Element, Point>;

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

function visit(node: Element, children: readonly Placement[], point: Point, event: Event, hits: Hits) {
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

// CSS owns layout. ResizeObserver handles container changes, while moving a
// window between screens can change just the backing resolution.
function followSize(root: Element, canvas: HTMLCanvasElement) {
  const win = canvas.ownerDocument.defaultView!;
  let density: MediaQueryList | undefined;
  // Use the browser's snapped *content* box, not the rounded clientWidth.
  // The same logical dimensions also size retained layers and hit testing.
  const measure = (entry?: ResizeObserverEntry) => {
    const ratio = win.devicePixelRatio || 1;
    const rect = entry?.contentRect ?? canvas.getBoundingClientRect();
    const width = rect.width * ratio;
    const height = rect.height * ratio;
    const device = entry?.devicePixelContentBoxSize?.[0];
    if (device) {
      const vertical = !win.getComputedStyle(canvas).writingMode.startsWith('horizontal');
      const w = vertical ? device.blockSize : device.inlineSize;
      const h = vertical ? device.inlineSize : device.blockSize;
      // Emulation can report host pixels alongside a different page DPR.
      // Snapping the two edges can change their distance by at most one pixel.
      if (Math.abs(w - width) <= 1 && Math.abs(h - height) <= 1) {
        root.resize(w / ratio, h / ratio, ratio);
        return;
      }
    }
    root.resize(Math.round(width) / ratio, Math.round(height) / ratio, ratio);
  };
  const resize = () => measure();
  const watchDensity = () => {
    resize();
    density = win.matchMedia?.(`(resolution: ${root.PR}dppx)`);
    density?.addEventListener('change', watchDensity, { once: true });
  };
  watchDensity();
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([entry]) => measure(entry)) : undefined;
  if (observer) {
    const pixels = typeof ResizeObserverEntry !== 'undefined' && 'devicePixelContentBoxSize' in ResizeObserverEntry.prototype;
    observer.observe(canvas, { box: pixels ? 'device-pixel-content-box' : 'content-box' });
  } else win.addEventListener('resize', resize);
  return () => {
    win.removeEventListener('resize', resize);
    observer?.disconnect();
    density?.removeEventListener('change', watchDensity);
  };
}

/** Convert pointer, touch or drag coordinates using the same grid as DOM picking. */
export function clientPoint(root: Element, event: Pick<MouseEvent, 'clientX' | 'clientY'>) {
  const canvas = root.view.domCanvas;
  if (!canvas) throw new Error('Client coordinates require a DOM canvas');
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (rect.width ? root.config.width / rect.width : 1),
    y: (event.clientY - rect.top) * (rect.height ? root.config.height / rect.height : 1),
  };
}

export function connect(root: Element) {
  // Checking the surface type internally does not expose it to a painter.
  const canvas = root.view.canvas;
  if (!isDOM(canvas)) return () => {};
  const stopSizing = root.config.autoResize ? followSize(root, canvas) : undefined;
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
    stopSizing?.();
    for (const name of names) canvas.removeEventListener(name, handle);
    previous.clear();
  };
}

// A projected surface supplies logical coordinates directly, even if its
// backing canvas is detached or has no DOM event target (OffscreenCanvas).
function foreground(node: Element, children: readonly Placement[], point: Point): Element {
  for (let i = children.length - 1; i >= 0; i--) {
    const p = children[i];
    const local = localPoint(p, point.x, point.y);
    if (local && !p.child.disposed) return foreground(p.child, p.nested, local);
  }
  return node;
}

export function pickAt(root: Element, x: number, y: number) {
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
