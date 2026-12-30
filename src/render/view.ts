import { RegionPainter, type RegionFrame } from './regions';
import type { Element } from '../element';
import { allocate, context, resize, saved } from '../surface';
import { withOwner } from '../store/global';
import { Canvas, Painter, Values } from '../types';
import { Inputs, Reads } from './inputs';
import { Frames } from './frames';
import type { Placement } from './renderTree';
import { OcclusionIndex } from './occlusion';

export type Slot = (target: Element) => void;
interface DirectPatch {
  view: View;
  placement: Placement;
  x: number;
  y: number;
}
interface Layer {
  order?: OcclusionIndex;
  barrier: number;
  draw: Painter | RegionPainter;
  frame?: RegionFrame;
  reads: Reads;
  placements: Placement[];
  buffer?: Canvas;
  dirty: boolean;
}

export class View {
  readonly props = new Inputs('p:', false);
  readonly state = new Inputs('s:', true);
  readonly frames = new Frames(() => this.paint());
  parent?: Element;
  placements: Placement[] = [];
  private layers: Layer[] = [];
  private barrier = -1;
  private rawOutsidePainter = false;
  private stale = false;
  private pending?: Set<View>;
  directCount = 0;
  private initialized = false;
  private created = false;
  private painted = false;
  private drawing = false;
  private slots = new Map<string, Slot>();
  private staging?: Placement[];
  private layerIndex = -1;
  private sequence = 0;
  private active?: Canvas;
  private mounted?: Canvas;

  constructor(private host: Element) {}
  get canvas() {
    const canvas = this.active ?? this.mounted;
    if (!canvas) throw new Error('Attach the worker canvas before rendering');
    return canvas;
  }
  get ctx() {
    return context(this.canvas, this.active ? true : this.host.config.alpha);
  }
  nextKey() {
    return '@' + this.layerIndex + ':' + this.sequence++;
  }

  attach(canvas: Canvas) {
    this.mounted = canvas;
    this.resize();
  }
  resize() {
    const { width, height } = this.host.config;
    resize(this.canvas, width, height, this.host.PR);
    for (const layer of this.layers) {
      layer.dirty = true;
      layer.frame = undefined;
      if (layer.buffer) resize(layer.buffer, width, height, this.host.PR);
    }
  }

  private invalidate(keys: string[]) {
    if (!keys.length) return false;
    let dirty = false;
    for (const layer of this.layers) {
      if (keys.some((key) => layer.reads.has(key))) {
        layer.dirty = true;
        dirty = true;
      }
    }
    return dirty;
  }

  private bubble(): View {
    const parent = this.parent?.view;
    if (!parent) return this;
    for (const layer of parent.layers) {
      if (!layer.dirty && layer.placements.some((p) => p.child === this.host)) layer.dirty = true;
    }
    return parent.bubble();
  }

  update(patch: Values) {
    if (this.host.disposed) return Promise.resolve();
    if (!this.created) {
      Object.assign(this.host.state, patch);
      return Promise.resolve();
    }
    if (!this.invalidate(this.state.patch(patch))) return Promise.resolve();
    if (this.parent && this.host.config.direct) {
      let root: View = this;
      while (root.parent) root = root.parent.view;
      (root.pending ??= new Set()).add(this);
      return root.frames.request();
    }
    return this.bubble().frames.request();
  }

  // A raw context can be clipped, transformed, or painted anywhere. A normal
  // brush command instead forms a barrier for previously placed children.
  expose() {
    if (this.staging) this.barrier = Infinity;
    else if (this.drawing) this.rawOutsidePainter = true;
    if (!this.drawing && this.stale) {
      this.paint();
      // A read may refresh an intermediate canvas without a parent paste.
      for (const placement of this.parent?.view.placements ?? []) {
        if (placement.child === this.host) placement.nested = this.placements;
      }
    }
  }
  brushContext() {
    if (this.staging) this.barrier = Math.max(this.barrier, this.staging.length);
    else if (this.drawing) this.rawOutsidePainter = true;
    return this.ctx;
  }
  canRenderDirect() {
    return !!this.route();
  }
  private route(): DirectPatch | undefined {
    const target = this.host;
    const { width, height, alpha } = target.config;
    const ratio = target.PR;
    if (
      !this.parent ||
      !this.painted ||
      target.disposed ||
      !target.config.direct ||
      !target.config.cache ||
      width <= 0 ||
      height <= 0 ||
      !Number.isInteger(width * ratio) ||
      !Number.isInteger(height * ratio)
    )
      return;
    // An externally supplied canvas may already have an alpha-enabled context.
    if (!alpha && target.config.canvas && this.ctx.getContextAttributes?.().alpha) return;
    const box = { x: 0, y: 0, w: width, h: height };
    let node = target;
    let first: Placement | undefined;
    while (node.view.parent) {
      const parent = node.view.parent;
      const view = parent.view;
      const cfg = parent.config;
      if (
        parent.disposed ||
        !cfg.direct ||
        !cfg.cache ||
        view.rawOutsidePainter ||
        view.layers.length !== 1 ||
        view.layers[0].dirty ||
        parent.PR !== ratio
      )
        return;
      const layer = view.layers[0];
      const order = (layer.order ??= new OcclusionIndex(layer.placements, layer.barrier));
      const place = order.locate(node);
      if (
        !place ||
        !place.plain ||
        place.radians ||
        place.w !== node.config.width ||
        place.h !== node.config.height ||
        !Number.isInteger(place.x * ratio) ||
        !Number.isInteger(place.y * ratio) ||
        !Number.isInteger(place.w * ratio) ||
        !Number.isInteger(place.h * ratio)
      )
        return;
      box.x += place.x;
      box.y += place.y;
      if (
        box.x < 0 ||
        box.y < 0 ||
        box.x + width > cfg.width ||
        box.y + height > cfg.height ||
        (alpha && (cfg.backgroundColor || (!cfg.alpha && view.parent))) ||
        !order.exposed(place, target, box, alpha)
      )
        return;
      first ??= place;
      node = parent;
    }
    if (!first) return;
    return { view: this, placement: first, x: box.x * ratio, y: box.y * ratio };
  }

  private commitDirect() {
    const pending = this.pending!;
    this.pending = undefined;
    const patches: DirectPatch[] = [];
    // Validate the whole batch before drawing anything. A dirty ancestor, a
    // shared child or an occluded update sends the batch through normal paint.
    for (const view of pending) {
      const patch = view.route();
      if (!patch) {
        for (const item of pending) item.bubble();
        return;
      }
      patches.push(patch);
    }
    try {
      const ctx = this.ctx;
      for (const { view, placement, x, y } of patches) {
        view.paint();
        placement.nested = view.placements;
        // Parent bitmaps stay lazy. The next paste or explicit canvas read
        // rebuilds each stale intermediate surface from its current children.
        for (let parent = view.parent; parent && parent.view !== this; parent = parent.view.parent)
          parent.view.stale = true;
        const source = view.canvas;
        if (view.host.config.alpha) ctx.clearRect(x, y, source.width, source.height);
        ctx.drawImage(source, x, y);
      }
      this.directCount = patches.length;
    } catch (error) {
      for (const item of pending) item.bubble();
      throw error;
    }
  }

  render(props: object, slots = new Map<string, Slot>()) {
    this.invalidate(this.props.patch(props));
    if (slots.size || this.slots.size || !this.host.config.cache)
      this.layers.forEach((layer) => {
        layer.dirty = true;
      });
    this.slots = slots;
    this.paint();
  }

  slot(name: string) {
    const draw = this.slots.get(name);
    if (draw) saved(this.ctx, () => draw(this.host));
  }
  place(placement: Placement) {
    if (!this.staging) throw new Error('paste() must run in a parent painter');
    if (this.layers[this.layerIndex].draw instanceof RegionPainter)
      throw new Error('regions() cannot contain child placements');
    this.staging.push(placement);
  }

  private setup() {
    const host = this.host;
    if (!this.created) {
      this.state.patch(host.state);
      host.state = this.state.proxy;
      this.created = true;
      host.created?.();
    }
    this.sequence = 0;
    const result = host.render(host);
    const painters = Array.isArray(result) ? result : [result];
    this.layers = painters.map((draw) => {
      if (typeof draw !== 'function' && !(draw instanceof RegionPainter && painters.length === 1))
        throw new TypeError('render() must return a painter or painter array');
      let buffer: Canvas | undefined;
      if (
        painters.length > 1 &&
        (typeof OffscreenCanvas !== 'undefined' || typeof CanvasRenderingContext2D !== 'undefined')
      ) {
        buffer = allocate();
        resize(buffer, host.config.width, host.config.height, host.PR);
      }
      return { draw, buffer, barrier: -1, dirty: true, placements: [], reads: new Set() };
    });
    this.initialized = true;
  }

  private reset(ctx: CanvasRenderingContext2D, background?: string) {
    const { width, height } = this.canvas;
    ctx.clearRect?.(0, 0, width, height);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawLayer(layer: Layer, index: number) {
    const reads: Reads = new Set();
    const positions: Placement[] = [];
    this.active = layer.buffer;
    this.staging = positions;
    this.barrier = -1;
    this.layerIndex = index;
    this.sequence = 0;
    this.props.collect(reads);
    this.state.collect(reads);
    layer.dirty = false;
    try {
      const ctx = this.ctx;
      saved(ctx, () => {
        if (layer.draw instanceof RegionPainter) {
          const config = this.host.config;
          // Never reuse partially written pixels after an exception.
          const previous = this.rawOutsidePainter ? undefined : layer.frame;
          layer.frame = undefined;
          const frame = layer.draw.composite(
            ctx,
            this.host.PR,
            config.backgroundColor,
            () => this.reset(ctx, config.backgroundColor),
            config.cache ? previous : undefined
          );
          if (config.cache && !this.rawOutsidePainter) layer.frame = frame;
          return;
        }
        if (layer.buffer || this.layers.length === 1)
          this.reset(ctx, layer.buffer ? undefined : this.host.config.backgroundColor);
        layer.draw(this.host.brush);
      });
      layer.reads = reads;
      layer.placements = positions;
      layer.order = undefined;
      layer.barrier = this.barrier;
    } catch (error) {
      layer.dirty = true;
      throw error;
    } finally {
      this.props.collect();
      this.state.collect();
      this.staging = undefined;
      this.active = undefined;
      this.layerIndex = -1;
    }
  }

  paint() {
    if (this.host.disposed) return;
    if (this.drawing) throw new Error('Recursive render for the same element');
    this.drawing = true;
    try {
      withOwner(this.host, () => {
        const initial = !this.initialized;
        if (initial) this.setup();
        this.directCount = 0;
        if (this.pending) this.commitDirect();
        if (this.stale) {
          this.stale = false;
          for (const layer of this.layers) layer.dirty = true;
        }
        if (!initial && !this.layers.some((layer) => layer.dirty)) return;
        this.host.beforeRender?.();
        this.layers.forEach((layer, i) => {
          if (layer.dirty) this.drawLayer(layer, i);
        });
        // Composite all cached layers in declaration order, even after a partial update.
        if (this.layers[0]?.buffer) {
          const ctx = this.ctx;
          saved(ctx, () => {
            this.reset(ctx, this.host.config.backgroundColor);
            for (const { buffer } of this.layers) if (buffer) ctx.drawImage(buffer, 0, 0);
          });
        }
        this.placements = this.layers.flatMap((layer) => layer.placements);
        if (!this.painted) {
          this.painted = true;
          this.host.rendered?.();
        } else this.host.updated?.();
      });
    } finally {
      this.drawing = false;
    }
  }

  refresh() {
    if (this.initialized && !this.parent?.view.drawing) this.bubble().paint();
  }
  dispose() {
    this.frames.stop();
    this.pending = undefined;
    this.parent = undefined;
    this.layers = [];
    this.placements = [];
    this.slots.clear();
  }
}
