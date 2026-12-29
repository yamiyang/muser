import type { Element } from '../element';
import { allocate, context, resize, saved } from '../surface';
import { withOwner } from '../store/global';
import { Canvas, Painter, Values } from '../types';
import { Inputs, Reads } from './inputs';
import { Frames } from './frames';
import type { Placement } from './renderTree';

export type Slot = (target: Element) => void;
interface Layer {
  draw: Painter;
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
  private patch?: Placement;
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
      if (layer.placements.some((p) => p.child === this.host)) layer.dirty = true;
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
    // Opt-in fast path for a single opaque, topmost child of a root.
    // Other arrangements must recompose through the parent to preserve stacking.
    const parent = this.parent?.view;
    const cfg = this.host.config;
    if (cfg.direct && !cfg.alpha && parent && !parent.parent && parent.layers.length === 1) {
      const copies = parent.placements.filter((p) => p.child === this.host);
      const last = parent.placements[parent.placements.length - 1];
      if (
        copies.length === 1 &&
        copies[0] === last &&
        last.plain &&
        !last.radians &&
        Number.isInteger(last.x * parent.host.PR) &&
        Number.isInteger(last.y * parent.host.PR)
      ) {
        parent.patch = last;
        return parent.frames.request();
      }
    }
    return this.bubble().frames.request();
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
      if (typeof draw !== 'function') throw new TypeError('render() must return a painter or painter array');
      let buffer: Canvas | undefined;
      if (
        painters.length > 1 &&
        (typeof OffscreenCanvas !== 'undefined' || typeof CanvasRenderingContext2D !== 'undefined')
      ) {
        buffer = allocate();
        resize(buffer, host.config.width, host.config.height, host.PR);
      }
      return { draw, buffer, dirty: true, placements: [], reads: new Set() };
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
    this.layerIndex = index;
    this.sequence = 0;
    this.props.collect(reads);
    this.state.collect(reads);
    layer.dirty = false;
    try {
      const ctx = this.ctx;
      saved(ctx, () => {
        if (layer.buffer || this.layers.length === 1)
          this.reset(ctx, layer.buffer ? undefined : this.host.config.backgroundColor);
        layer.draw(this.host.brush);
      });
      layer.reads = reads;
      layer.placements = positions;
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
        const patch = this.patch;
        if (!initial && !this.layers.some((layer) => layer.dirty)) {
          if (patch) {
            const { child, x, y } = patch;
            const ratio = this.host.PR;
            child.view.paint();
            this.ctx.drawImage(
              child.canvas,
              x * ratio,
              y * ratio,
              child.config.width * ratio,
              child.config.height * ratio
            );
            patch.nested = child.view.placements;
            this.patch = undefined;
          }
          return;
        }
        this.patch = undefined;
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
    this.parent = undefined;
    this.layers = [];
    this.placements = [];
    this.slots.clear();
  }
}
