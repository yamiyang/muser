import type { RenderNode } from '../render/node';

export class PaintStats {
  count = 0;
  last = -Infinity;
  duration = 0;
  layers: { count: number; duration: number }[] = [];
  private revision = -1;
  private times: number[] = [];

  record(revision: number, index: number, start: number, end: number) {
    if (this.revision !== revision) {
      this.revision = revision;
      this.count++;
      this.duration = 0;
      this.times.push(end);
    }
    this.last = end;
    this.duration += end - start;
    const layer = (this.layers[index] ??= { count: 0, duration: 0 });
    layer.count++;
    layer.duration = end - start;
  }

  rate(now: number) {
    let expired = 0;
    while (this.times[expired] <= now - 1000) expired++;
    if (expired) this.times.splice(0, expired);
    return this.times.length;
  }
}

// drawLayer is the shared boundary for fresh, cached multi-painter and direct
// updates. A call to paint() alone can return without drawing any layer.
// Keep this dependency on View internals here, off the SDK's hot path.
export class PaintMonitor {
  private watched = new Map<RenderNode, { stats: PaintStats; restore: () => void }>();

  watch(element: RenderNode) {
    const existing = this.watched.get(element);
    if (existing) return existing.stats;
    const stats = new PaintStats();
    const view = element.view;
    const draw = view['drawLayer'];
    const descriptor = Object.getOwnPropertyDescriptor(view, 'drawLayer');
    const measure: typeof draw = (layer, index, hidden, initial) => {
      const start = performance.now();
      draw.call(view, layer, index, hidden, initial);
      stats.record(view.revision, index, start, performance.now());
    };
    view['drawLayer'] = measure;
    const restore = () => {
      if (view['drawLayer'] !== measure) return;
      if (descriptor) Object.defineProperty(view, 'drawLayer', descriptor);
      else Reflect.deleteProperty(view, 'drawLayer');
    };
    this.watched.set(element, { stats, restore });
    return stats;
  }

  retain(visible: Set<RenderNode>) {
    for (const [element, item] of this.watched) {
      if (visible.has(element)) continue;
      item.restore();
      this.watched.delete(element);
    }
  }

  clear() {
    this.retain(new Set());
  }
}
