import { findMove, copyMove } from './moves';
import { RegionPainter, type RegionFrame } from './regions';
import type { Element } from '../element';
import { createSurface, context, resize, saved } from '../surface';
import { withOwner } from '../store/global';
import { Canvas, Painter, Values } from '../types';
import { Inputs, Reads } from './inputs';
import { Frames } from './frames';
import { haveOverlay, type Placement } from './renderTree';
import { OcclusionIndex } from './occlusion';

export type Slot = (target: Element) => void;
const emptySlots = new Map<string, Slot>();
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
  private slots = emptySlots;
  private staging?: Placement[];
  private layerIndex = -1;
  private sequence = 0;
  private active?: Canvas;
  private retained?: { ratio: number; background?: string };
  private reusing = false;
  private owned = false;
  private opaque = false;
  private queuedBy?: View;
  revision = 0;
  private mounted?: Canvas;
  private mountedContext?: CanvasRenderingContext2D;

  constructor(private host: Element) {}
  get canvas() {
    const canvas = this.active ?? this.mounted;
    if (!canvas) throw new Error('Attach the worker canvas before rendering');
    return canvas;
  }
  get ctx() {
    if (this.active) return context(this.active, true);
    if (!this.mountedContext) {
      const ctx = context(this.canvas, this.host.config.alpha);
      // An earlier getContext() may have chosen a different alpha mode.
      this.opaque = !(ctx.getContextAttributes?.().alpha ?? this.host.config.alpha);
      this.mountedContext = ctx;
    }
    return this.mountedContext;
  }
  nextKey() {
    return '@' + this.layerIndex + ':' + this.sequence++;
  }

  attach(canvas?: Canvas) {
    this.queuedBy?.release();
    this.mountedContext = undefined;
    this.opaque = false;
    this.owned = !canvas;
    if (!canvas) {
      this.mounted = createSurface(this.host.config.width, this.host.config.height, this.host.PR);
      return;
    }
    this.mounted = canvas;
    this.resize();
  }
  resize() {
    this.queuedBy?.release();
    this.retained = undefined;
    this.revision++;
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
    this.queuedBy?.release();
    this.release();
    if (!this.staging) {
      this.retained = undefined;
      this.revision++;
    }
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
    this.queuedBy?.release();
    this.release();
    if (!this.staging) {
      this.retained = undefined;
      this.revision++;
    }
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
    if (!alpha && !this.opaque) return;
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
        if (view.parent?.view === this) placement.revision = view.revision;
        // Parent bitmaps stay lazy. The next paste or explicit canvas read
        // rebuilds each stale intermediate surface from its current children.
        for (let parent = view.parent; parent && parent.view !== this; parent = parent.view.parent)
          parent.view.stale = true;
        const source = view.canvas;
        if (view.host.config.alpha) ctx.clearRect(x, y, source.width, source.height);
        ctx.drawImage(source, x, y);
      }
      this.revision++;
      this.directCount = patches.length;
    } catch (error) {
      this.retained = undefined;
      for (const item of pending) item.bubble();
      throw error;
    }
  }

  render(props: object, slots = emptySlots) {
    this.queuedBy?.release();
    this.invalidate(this.props.patch(props));
    if (slots.size || this.slots.size || !this.host.config.cache)
      this.layers.forEach((layer) => {
        layer.dirty = true;
      });
    this.slots = slots;
    if (
      this.initialized &&
      !this.drawing &&
      !this.pending &&
      !this.stale &&
      !this.layers.some((layer) => layer.dirty)
    )
      return;
    this.paint();
  }

  slot(name: string) {
    const draw = this.slots.get(name);
    if (draw) {
      this.expose();
      saved(this.ctx, () => draw(this.host));
    }
  }
  // A previously disjoint composition can be replaced in order. Keep the
  // already committed prefix, restore the untouched suffix before a raw
  // read, arbitrary painter command, or the first incompatible placement.
  private applyPending() {
    const entries = this.staging!;
    const old = this.placements;
    const dirty: number[] = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      item.child.view.queuedBy = undefined;
      if (item.child !== old[i].child || item.revision !== old[i].revision) dirty.push(i);
    }
    const scale = this.host.PR,
      ctx = this.ctx;
    // A large self-copy may materialize the entire source canvas. Native
    // children already have bitmaps, so paste those directly on large roots.
    if (
      dirty.length > 1 &&
      entries.length === old.length &&
      ctx.canvas &&
      ctx.canvas.width * ctx.canvas.height <= 2 ** 21
    ) {
      const move = findMove(
        old,
        entries,
        dirty,
        (p) => p.child,
        (a, b) => a.revision === b.revision && a.w === b.w && a.h === b.h
      );
      if (move) copyMove(ctx, scale, dirty, move);
    }
    for (const i of dirty) {
      const p = entries[i];
      ctx.drawImage(p.child.view.canvas, p.x * scale, p.y * scale);
    }
  }
  private release() {
    if (!this.reusing) return;
    this.reusing = false;
    this.applyPending();
    const old = this.placements;
    const scale = this.host.PR,
      ctx = this.ctx,
      background = this.host.config.backgroundColor;
    for (let i = this.staging!.length; i < old.length; i++) {
      const p = old[i],
        x = p.x * scale,
        y = p.y * scale,
        w = p.w * scale,
        h = p.h * scale;
      ctx.clearRect(x, y, w, h);
      if (background) ctx.fillRect(x, y, w, h);
    }
  }

  // Exact, opaque copies only. External contexts may be transformed or
  // resized independently, and raw painters can resize a child backing store.
  private plainSurface(ctx: CanvasRenderingContext2D) {
    const { width, height } = this.host.config;
    return (
      ctx.canvas &&
      ctx.canvas.width === Math.round(width * this.host.PR) &&
      ctx.canvas.height === Math.round(height * this.host.PR) &&
      ctx.globalAlpha === 1 &&
      ctx.globalCompositeOperation === 'source-over' &&
      (!ctx.filter || ctx.filter === 'none') &&
      ctx.shadowColor === 'rgba(0, 0, 0, 0)' &&
      ctx.getTransform?.().isIdentity
    );
  }

  private canReuse(p: Placement) {
    const child = p.child,
      view = child.view,
      ratio = this.host.PR;
    return (
      p.plain &&
      !p.radians &&
      !child.config.alpha &&
      view.owned &&
      view.opaque &&
      child.config.cache &&
      child.config.direct &&
      child.PR === ratio &&
      view.canvas.width === p.w * ratio &&
      view.canvas.height === p.h * ratio
    );
  }

  deferCopy(placement: Placement) {
    if (!this.reusing) return false;
    const p = this.placements[this.staging!.length];
    const { child, x, y, w, h } = placement;
    if (!p || p.x !== x || p.y !== y || p.w !== w || p.h !== h || !this.canReuse(placement)) {
      this.release();
      return false;
    }
    child.view.queuedBy = this;
    return true;
  }

  private retainable(items: Placement[]) {
    if (
      !items.length ||
      items.length > 256 ||
      this.barrier !== -1 ||
      this.rawOutsidePainter ||
      this.layers.length !== 1 ||
      !this.host.config.cache ||
      !this.host.config.direct
    )
      return false;
    if (!this.plainSurface(this.ctx)) return false;
    const ratio = this.host.PR;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      if (
        !this.canReuse(p) ||
        p.w <= 0 ||
        p.h <= 0 ||
        p.x < 0 ||
        p.y < 0 ||
        p.x + p.w > this.host.config.width ||
        p.y + p.h > this.host.config.height ||
        !Number.isInteger(p.x * ratio) ||
        !Number.isInteger(p.y * ratio) ||
        !Number.isInteger(p.w * ratio) ||
        !Number.isInteger(p.h * ratio)
      )
        return false;
      for (let j = 0; j < i; j++) if (haveOverlay(p, items[j])) return false;
    }
    return true;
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
        buffer = createSurface(host.config.width, host.config.height, host.PR);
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
        const { backgroundColor, cache, direct } = this.host.config;
        const previous = this.retained;
        this.retained = undefined;
        this.reusing =
          !!previous &&
          cache &&
          direct &&
          !this.rawOutsidePainter &&
          this.host.PR === previous.ratio &&
          backgroundColor === previous.background &&
          this.plainSurface(ctx);
        if (this.reusing) {
          if (backgroundColor) ctx.fillStyle = backgroundColor;
        } else if (layer.buffer || this.layers.length === 1)
          this.reset(ctx, layer.buffer ? undefined : backgroundColor);
        layer.draw(this.host.brush);
        if (this.reusing && positions.length === this.placements.length) {
          this.reusing = false;
          this.applyPending();
          this.retained = previous;
        } else {
          this.release();
          if (this.retainable(positions))
            this.retained = { ratio: this.host.PR, background: backgroundColor };
        }
      });
      layer.reads = reads;
      layer.placements = positions;
      layer.order = undefined;
      layer.barrier = this.barrier;
    } catch (error) {
      this.retained = undefined;
      layer.dirty = true;
      throw error;
    } finally {
      this.props.collect();
      this.state.collect();
      if (this.reusing) for (const p of positions) p.child.view.queuedBy = undefined;
      this.reusing = false;
      this.staging = undefined;
      this.active = undefined;
      this.layerIndex = -1;
    }
  }

  paint() {
    if (this.host.disposed) return;
    this.queuedBy?.release();
    if (this.drawing) throw new Error('Recursive render for the same element');
    this.drawing = true;
    try {
      withOwner(this.host, () => {
        const initial = !this.initialized;
        if (initial) this.setup();
        this.directCount = 0;
        if (this.pending) this.commitDirect();
        if (this.stale) {
          this.retained = undefined;
          this.stale = false;
          for (const layer of this.layers) layer.dirty = true;
        }
        if (!initial && !this.layers.some((layer) => layer.dirty)) return;
        this.revision++;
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
        this.placements =
          this.layers.length === 1
            ? this.layers[0].placements
            : this.layers.flatMap((layer) => layer.placements);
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
    this.queuedBy?.release();
    this.frames.stop();
    this.pending = undefined;
    this.parent = undefined;
    this.layers = [];
    this.placements = [];
    this.slots.clear();
  }
}
