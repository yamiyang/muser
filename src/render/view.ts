import { InstanceTable, InstanceSchedule } from './instances';
import {
  SignalColumns,
  EffectPass,
  type Instruction,
  Observer,
  RenderEffect,
  untracked,
} from '../store/reactivity';
import { Presentation } from './presentation';
import { layerBitmap, LayerStack, type CachedLayer } from './layers';
import {
  Batch2D,
  Rectangles,
  layerMode,
  directMode,
  canRecord,
  commandMode,
  mayBatch,
  uploadBudget,
} from './webgl';
import { ComponentRenderer, RootRenderer } from './root';
import {
  Sprites,
  Paints,
  rgb,
  type Paint,
  type Fill,
  type Label,
  type Sprite,
  copySprite,
  copyPaint,
  ready,
  drawLabel,
  fillBox,
  roundPath,
} from './sprites';
import { findMove, copyMove } from './moves';
import { RegionPainter, type RegionFrame } from './regions';
import type { Picture, PictureGroup } from './picture';
import type { RenderNode } from './node';
import { checkSize, createSurface, context, resize, saved } from '../surface';
import { exchangeOwner, forOwners, getCurrentRenderElement, withOwner } from '../store/global';
import { Canvas, isDOM, Painter, Values } from '../types';
import { type Changes, Inputs, Reads } from './inputs';
import { Frames, reportFailure } from './frames';
import { haveOverlay, orderedDisjoint, type Placement } from './renderTree';
import { OcclusionIndex } from './occlusion';
import { HiddenFrame, localWindow, type WindowRect, type Command } from './hidden';
import type { PreparedPath } from './paths';

export type Slot = (target: RenderNode) => void;
const pixels = Symbol('private composition source');
const emptyLabel: Label = {
  value: '',
  x: 0,
  y: 0,
  font: '10px sans-serif',
  color: '#000000',
  align: 'left',
  baseline: 'alphabetic',
};
// Distinct components can be bound to the same externally supplied canvas.
// Such a source must be painted immediately before each paste.
const bindings = new WeakMap<Canvas, number>();
const emptySlots = new Map<string, Slot>();
interface DirectPatch {
  view: View;
  placement: Placement;
  generation?: object;
  x: number;
  y: number;
}
interface SpriteCopy {
  image: Sprite;
  fill: Fill;
  x: number;
  y: number;
}
interface RecoveryPatch {
  x: number;
  y: number;
  fill?: Fill;
  image?: Paint | Sprite;
  packet?: Rectangles;
  opaque: boolean;
}
interface Layer extends CachedLayer {
  order?: OcclusionIndex;
  barrier: number;
  draw: Painter | RegionPainter | RootRenderer | ComponentRenderer;
  frame?: RegionFrame;
  stateReads: Reads;
  propReads: Reads;
  sources?: Map<View, Reads>;
  surfaces?: Set<RenderNode>;
  composition?: object;
  placements: Placement[];
  dirty: boolean;
}

// One live subscription route per keyed renderer. No array of descendants
// or old frame is retained by a source. The parent's composition token is
// checked once per consecutive group of siblings, before any callbacks run.
class LeafRoute extends RenderEffect implements Layer {
  index = -1;
  lane = -1;
  // The record is also the renderer's one layer. Do not allocate a second
  // copy of its dirty bit or placement list just to schedule it directly.
  draw!: ComponentRenderer;
  stream?: ComponentRenderer['stream'];
  target?: object;
  inputs!: Readonly<Values>;
  dirty = true;
  barrier = -1;
  placements: Placement[] = [];
  stateReads!: Reads;
  propReads!: Reads;
  parent?: View;
  token?: object;
  view!: View;
  host!: RenderNode;
  constructor(readonly queue: LeafQueue) {
    super();
  }
  private notifying = false;
  notify() {
    if (this.join()) return;
    // A custom frame scheduler can synchronously write the same signal
    // during registration. Preserve the dependency graph's cycle guard.
    if (this.notifying) throw Error('Cyclic reactive invalidation');
    this.notifying = true;
    try {
      untracked(() => this.queue.notify(this));
    } finally {
      this.notifying = false;
    }
  }
  join() {
    const queue = this.queue;
    let entries = queue.entries;
    if (!entries || !this.token) return false;
    this.dirty = true;
    const prefix = queue.prefix;
    if (prefix >= 0) {
      // The common case consumes no queue slots. Duplicate writes may
      // arrive before or after another row, but never change first order.
      if (entries[prefix] === this) {
        this.index = prefix;
        queue.prefix = prefix + 1;
        return true;
      }
      if (this.index < prefix && entries[this.index] === this) return true;
      entries = queue.entries = entries.slice(0, prefix);
      queue.prefix = -1;
    }
    if (entries[this.index] !== this) {
      this.index = entries.length;
      entries.push(this);
    }
    return true;
  }
}
// One bounded program per root, in publication order. Compiling a row
// binds its live operation, not the result of executing application code.
// A partial or permuted queue cannot borrow the wrong instance address.
class LeafProgram {
  valid = true;
  readonly code: (Instruction | undefined)[];
  readonly columns?: SignalColumns;
  readonly instances?: InstanceTable;
  readonly mixed?: InstanceSchedule;
  readonly targets?: object[];
  readonly inputs?: object[];
  private permutation?: Uint32Array;
  readonly branches: { parent: View | undefined; token: object }[] = [];
  constructor(readonly rows: LeafRoute[]) {
    let previous: object | undefined;
    for (const row of rows) {
      if (row.token === previous) continue;
      previous = row.token!;
      this.branches.push({ parent: row.parent, token: previous });
    }
    this.code = rows.map((row) => {
      if (!row.stream || !row.target) return;
      const op = row.compile();
      if (!op?.transform || op.transform.target === row.target) return op;
    });
    this.columns = SignalColumns.bind(this.code);
    if (this.columns?.loop) {
      const definition = this.code[0]?.transform?.template;
      if (definition && this.code.every((op) => op?.transform?.template === definition))
        this.instances = new InstanceTable(definition(), this.columns, rows);
      if (!this.instances) {
        this.targets = rows.map((row) => row.target!);
        this.inputs = rows.map((row) => row.inputs);
      }
    } else if (!this.columns) this.mixed = InstanceSchedule.bind(this.code, rows);
    if (this.columns?.loop || this.mixed) for (let i = 0; i < rows.length; i++) rows[i].lane = i;
  }

  // Preserve the live storage and native addresses when a subset or
  // permutation of this program is notified. Membership is by identity,
  // never by key or a potentially stale lane number.
  remap(leaves: LeafRoute[]) {
    if ((!this.columns?.loop && !this.mixed) || leaves.length > this.rows.length) return;
    const order = (this.permutation ??= new Uint32Array(this.rows.length));
    for (let i = 0; i < leaves.length; i++) {
      const row = leaves[i];
      if (this.rows[row.lane] !== row) return;
      order[i] = row.lane;
    }
    return order;
  }
}
class LeafQueue {
  program?: LeafProgram;
  releaseProgram() {
    const plan = this.program;
    if (!plan) return;
    this.program = undefined;
    plan.valid = false;
    plan.columns?.release();
    plan.mixed?.release();
  }
  entries?: LeafRoute[];
  prefix = -1;
  start() {
    if (this.entries) return;
    this.entries = this.program?.rows ?? [];
    this.prefix = this.program ? 0 : -1;
  }
  consume() {
    const entries = this.entries!;
    const count = this.prefix;
    this.entries = undefined;
    this.prefix = -1;
    return count < 0 || count === entries.length ? entries : entries.slice(0, count);
  }
  private count = 0;
  private spare: LeafRoute[] = [];
  constructor(readonly notify: (route: LeafRoute) => void) {}

  create(view: View, host: RenderNode) {
    // Allocate scheduling metadata together for locality. Slots are
    // consumed once. No recycled slot can alias a retired component.
    if (this.count++ >= 32 && !this.spare.length)
      for (let i = 0; i < 128; i++) this.spare.push(new LeafRoute(this));
    const route = this.spare.pop() ?? new LeafRoute(this);
    route.view = view;
    route.host = host;
    return route;
  }
}

const emptyLayers: Layer[] = [];
export class View {
  // Keep the hot synchronous render scope together.
  private drawing = false;
  private staging?: Placement[];
  private layerIndex = -1;
  private sequence = 0;
  revision = 0;
  private failed = false;
  private queuedBy?: View;
  private component?: Layer;
  private composedIn?: object;
  readonly props = new Inputs();
  readonly state = new Inputs(this);
  /** @internal Notifications from the stable state proxy. */
  inputChanged(keys: Changes) {
    if ((this.initialized || this.readers?.size) && !this.host.disposed) reportFailure(this.schedule(keys));
  }
  // Renderers that track signals consume immutable props per declaration.
  // The snapshot changes only when a parent supplies different inputs.
  /** @internal */
  declare signalProps?: Readonly<Values>;
  private declare routeSignal?: LeafRoute;
  private declare queue?: LeafQueue;

  /** @internal Resolve the actual layer after setup, when it has a parent.
   * A frame owns exactly one queue. Mixed sources promote it, preserving
   * write order and the ordinary ancestor/descendant deduplication rules. */
  signalEffect(): RenderEffect {
    const root = this.root();
    const queue = (root.queue ??= new LeafQueue((route) => root.notifySignal(route)));
    const route = (this.routeSignal = queue.create(this, this.host));
    return route;
  }

  /** @internal Compatibility for adapters that still call track(). */
  signalObserver(): Observer {
    const route = this.signalEffect();
    return new Observer(() => route.notify(), { readOnly: true });
  }

  private notifySignal(route: LeafRoute) {
    if (this.host.disposed) return;
    if (route.token && !this.pending) {
      route.queue.start();
      route.join();
    } else {
      const view = route.view;
      const layer = view.component ?? view.layers[0];
      if (!layer || view.host.disposed) return;
      layer.dirty = true;
      if (this !== view) this.enqueue(view);
    }
    if (!this.frameQueue?.scheduled) {
      reportFailure(this.requestFrame());
      if (!this.frameQueue?.scheduled && route.queue.entries) this.expandLeaves(route.queue.consume());
    }
  }

  private expandLeaves(leaves: LeafRoute[]) {
    const pending: View[] = [];
    for (let i = 0; i < leaves.length; i++) {
      const item = leaves[i].view;
      item.pendingIndex = i;
      pending.push(item);
    }
    return (this.pending = pending);
  }

  private takeLeaves() {
    const leaves = this.queue!.consume();
    const root = this.layers[0];
    const program = this.queue!.program;
    if (
      !root.dirty &&
      !this.host.beforeRender &&
      !this.stale &&
      root.draw instanceof RootRenderer &&
      root.draw.refresh
    ) {
      // A full prefix is the previous identity-checked queue. Any change
      // of composition token, owner, props or lifetime retires its plan.
      if (program?.rows === leaves && program.valid) {
        for (const branch of program.branches) {
          if (!this.activeBranch(branch.parent, branch.token) || !program.valid) {
            this.expandLeaves(leaves);
            return;
          }
        }
        return leaves;
      }
      let verified: object | undefined;
      let i = 0;
      for (; i < leaves.length; i++) {
        const route = leaves[i];
        if (verified && route.token === verified) continue;
        if (!route.token || !this.activeBranch(route.parent, route.token)) break;
        verified = route.token;
      }
      if (i === leaves.length) return leaves;
    }
    this.expandLeaves(leaves);
  }

  private static dispatchLeaves(leaves: LeafRoute[]) {
    const queue = leaves[0]?.queue;
    const stream = leaves[0]?.stream;
    if (!queue || leaves.length < 32 || !stream?.changes || stream.active)
      return forOwners(leaves, (route) => route.host, View.refreshLeaf);
    let plan = queue.program;
    let order: Uint32Array | undefined;
    if (plan && leaves !== plan.rows) {
      order = plan.remap(leaves);
      if (!order) {
        queue.releaseProgram();
        plan = undefined;
      }
    }
    if (!plan) plan = queue.program = new LeafProgram(leaves);
    const pass = new EffectPass(plan);
    const changes = stream.changes;
    try {
      if (plan.columns?.loop || plan.mixed) View.runLoop(plan, pass, stream, leaves.length, order);
      else forOwners(leaves, (route) => route.host, View.refreshLeaf, pass);
      changes.programInstances = pass.executed + pass.loopRows;
      changes.transformInstances = pass.transforms + pass.loopRows;
      changes.packedInstances = pass.packed + pass.loopRows;
      changes.loopInstances = pass.loopRows;
      changes.cpuInstances = plan.instances || plan.mixed ? pass.loopRows : 0;
    } catch (error) {
      queue.releaseProgram();
      throw error;
    }
  }

  // One outer exception boundary for the entire generated loop. A row
  // that gains a dependency or declares children still commits in order.
  private static runLoop(
    plan: LeafProgram,
    pass: EffectPass,
    stream: NonNullable<LeafRoute['stream']>,
    length: number,
    order?: Uint32Array
  ) {
    const { rows, columns } = plan;
    const changes = stream.changes!;
    const previous = getCurrentRenderElement();
    let active: LeafRoute | undefined;
    let collecting = false;
    try {
      const enter = (index: number) => {
        const row = rows[index],
          host = row.host,
          view = row.view;
        exchangeOwner(host);
        if (
          !plan.valid ||
          !row.token ||
          !row.dirty ||
          row.stream !== stream ||
          stream.active ||
          stream.changes !== changes ||
          'beforeRender' in host ||
          'updated' in host ||
          view.drawing ||
          view.failed ||
          view.stale ||
          view.mounted ||
          view.pending ||
          view.queuedBy ||
          view.replayRequired ||
          host.disposed ||
          !row.beginRow(pass)
        ) {
          View.refreshLeaf(host, row, pass, index);
          return false;
        }
        active = row;
        collecting = true;
        view.drawing = true;
        view.revision++;
        stream.active = host;
        changes.push(row.target!);
        view.staging = row.placements;
        view.sequence = view.layerIndex = 0;
        row.dirty = false;
        return true;
      };
      const leave = (result: unknown) => {
        const row = active!,
          view = row.view;
        if (result && typeof (result as Promise<unknown>).then === 'function')
          throw TypeError('3D updates must be synchronous');
        collecting = false;
        row.closeRow(pass, true);
        stream.active = undefined;
        if (stream.finishActive) View.finishDeclaration(stream);
        view.staging = undefined;
        view.layerIndex = -1;
        if (!row.host.disposed) {
          const layer: Layer = row;
          if (layer.surfaces || layer.sources || layer.placements.length) view.unlinkLeaf();
          if (view.replayRequired) row.dirty = true;
          else {
            row.host.updated?.();
            if (view.mountedContext) view.checkContext();
          }
        }
        if (view.replayRequired) view.replayRequired = false;
        view.drawing = false;
        active = undefined;
      };
      const { instances, mixed } = plan;
      if (instances) {
        const { targets, fields, render, columns } = instances;
        for (let offset = 0; offset < length; offset++) {
          const lane = order ? order[offset] : offset;
          if (!instances.accepts(lane)) {
            const row = rows[lane];
            exchangeOwner(row.host);
            View.refreshLeaf(row.host, row, pass, lane);
          } else if (enter(lane)) leave(render(targets[lane], fields, columns.values, lane));
        }
      } else if (mixed) {
        for (let offset = 0; offset < length; offset++) {
          const index = order ? order[offset] : offset;
          const table = mixed.tables[index];
          if (!table) {
            const row = rows[index];
            exchangeOwner(row.host);
            View.refreshLeaf(row.host, row, pass, index);
          } else if (enter(index)) {
            const lane = mixed.lanes[index];
            leave(table.render(table.targets[lane], table.fields, table.columns.values, lane));
          }
        }
      } else
        columns!.loop!({
          targets: plan.targets!,
          inputs: plan.inputs!,
          signals: columns!.values,
          order,
          length,
          enter,
          leave,
        });
    } finally {
      exchangeOwner(previous);
      if (active) {
        const view = active.view;
        if (collecting) active.closeRow(pass, false);
        stream.active = undefined;
        view.staging = undefined;
        view.layerIndex = -1;
        view.failed = active.dirty = true;
        if (view.replayRequired) view.replayRequired = false;
        view.drawing = false;
        if (stream.finishActive) View.finishDeclaration(stream);
      }
    }
  }

  private static finishDeclaration(stream: NonNullable<LeafRoute['stream']>) {
    const finish = stream.finishActive!;
    stream.finishActive = undefined;
    finish();
  }

  private activeBranch(parent: View | undefined, token: object | undefined) {
    while (parent && token && parent.layers[0]?.composition === token) {
      if (parent === this) return true;
      if (parent.host.beforeRender || parent.host.disposed || parent.layers[0].dirty) return false;
      token = parent.composedIn;
      parent = parent.parent?.view;
    }
    return false;
  }

  private declare readers?: Map<Layer, View>;
  // Only a root with scheduled work needs a frame queue. Optional internal
  // fields are initialized on use to keep mounting large trees cheap.
  private declare frameQueue?: Frames;
  get frames() {
    return (this.frameQueue ??= new Frames(() => this.paint()));
  }
  parent?: RenderNode;
  inheritsRatio?: boolean;
  placements: Placement[] = [];
  private layers: Layer[] = emptyLayers;
  private barrier = -1;
  private declare rawOutsidePainter?: boolean;
  private declare stale?: boolean;
  private declare pending?: View[];
  private pendingIndex = -1;
  directCount = 0;
  private initialized = false;
  private created = false;
  private painted = false;
  private placedAt = -1;
  private repeating = false;
  private slots = emptySlots;
  private declare active?: Canvas;
  private declare retained?: { ratio: number; background?: string };
  // Only the final placement can overlap a retained, otherwise disjoint layout.
  private declare overlaid?: boolean;
  private reusing = false;
  private deferredReset = false;
  private owned = false;
  private opaque = false;
  private declare compositor?: Batch2D;
  private declare gpu?: Presentation;
  private declare device?: Batch2D;
  private declare layerStack?: LayerStack;
  private declare layerContext?: CanvasRenderingContext2D;
  private declare layerCompatible?: boolean;
  private declare denseLayers?: boolean;
  private declare layerBoxes?: Rectangles;
  private declare spareBoxes?: Rectangles;
  private declare syncLayers?: boolean;
  private declare layerBackground?: string;
  private declare complete?: Rectangles;
  private declare journal?: Map<View | Picture, RecoveryPatch>;
  private declare group?: PictureGroup;
  private declare orderedPictures?: Picture[];
  private declare edits?: Set<Picture>;

  // The shadow already contains all earlier Canvas operations. Retain only
  // the most recent absolute replacement per exposed, stationary child.
  // Never ask a user painter to repeat itself, even after GL context loss.
  private syncRoot(restored = false) {
    const ctx = this.gpu?.ctx;
    if (!ctx) return;
    if (this.syncLayers) {
      // A painter can throw after changing its private buffer. When possible
      // expose the last published frame, never a half-completed layer stack.
      if (restored || this.gpu!.gl.isContextLost()) this.copyLayers(ctx, this.layerBackground);
      else {
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.drawImage(this.gpu!.canvas, 0, 0);
        this.syncLayers = undefined;
      }
    }
    if (this.complete) {
      this.complete.replay(ctx);
      this.complete = undefined;
    }
    if (!this.journal?.size) return;
    let tile: CanvasRenderingContext2D | undefined;
    let lastOpaque: boolean | undefined;
    for (const { x, y, fill, image, packet, opaque } of this.journal.values()) {
      const { width, height } = (packet ?? fill)!;
      ctx.clearRect(x, y, width, height);
      if (packet) {
        saved(ctx, () => {
          ctx.translate(x, y);
          packet.replay(ctx, true);
        });
      } else {
        if (image) {
          if ('rgb' in image) {
            if (copyPaint(ctx, fill!, image, x, y)) continue;
          } else if (ready(image)) {
            copySprite(ctx, image, x, y);
            continue;
          }
        }
        const label = image?.label;
        // Keep local text phases, edge clipping and the parent's current path.
        if (!tile || tile.canvas.width !== width || tile.canvas.height !== height || lastOpaque !== opaque) {
          tile = context(new OffscreenCanvas(width, height), !opaque);
          lastOpaque = opaque;
        }
        tile.clearRect(0, 0, width, height);
        fillBox(tile, fill!);
        if (label?.value) drawLabel(tile, label, undefined, fill!.scale);
        ctx.drawImage(tile.canvas, x, y);
      }
    }
    this.journal.clear();
  }

  // Keep one recovery record per committed leaf. A retained image, never
  // a user callback, is the source of truth if GL loses its context.
  private retainPatch(source: View | Picture, x: number, y: number) {
    const journal = (this.journal ??= new Map());
    let patch = journal.get(source);
    if (!patch) {
      patch = { x, y, opaque: false };
      journal.set(source, patch);
    }
    patch.x = x;
    patch.y = y;
    if (source instanceof View) {
      patch.opaque = !source.host.config.alpha;
      patch.fill = source.fill;
      patch.image = source.picture ?? source.sprite;
      patch.packet = source.packet;
      if (source.packet) source.rectangles = undefined;
    } else {
      patch.fill = source.fill;
      patch.image = source.picture ?? source.sprite;
    }
  }
  private declare pool?: Sprites;
  private declare paints?: Paints;
  private declare commands?: Paints;
  private declare picture?: Paint;
  private declare rectangles?: Rectangles;
  private declare recordingRects?: Rectangles;
  private declare packet?: Rectangles;
  // A private transparent leaf may contribute several quads to the root.
  // Keep local bounds, so one child's erases can never reach its siblings.
  private canBeginPacket() {
    return (
      !!this.batch &&
      this.painted &&
      !!this.parent &&
      this.staging?.length === 0 &&
      !this.escaped &&
      commandMode() &&
      !this.sprite &&
      !this.picture &&
      (this.fill ? this.fill.radius === null : this.host.config.alpha && this.barrier === -1)
    );
  }
  private beginPacket() {
    if (!this.canBeginPacket()) return;
    const list = (this.rectangles ??= new Rectangles(this.pixelWidth, this.pixelHeight));
    list.reset();
    list.canErase = this.host.config.alpha;
    if (
      this.fill &&
      !list.push(0, 0, this.fill.width, this.fill.height, this.fill.color, rgb(this.fill.color))
    )
      return;
    return list;
  }
  private commitPacket(list: Rectangles) {
    this.fill = undefined;
    this.packet = list;
    this.barrier = 0;
  }
  deferRect(x: number, y: number, w: number, h: number, color: string) {
    const list = this.beginPacket();
    if (!list) return false;
    const ink = rgb(color);
    if (ink < 0 || !list.push(x, y, w, h, color, ink)) return false;
    this.commitPacket(list);
    return true;
  }
  get boxStream() {
    return this.layerBoxes ?? this.recordingRects ?? (this.staging ? this.packet : undefined);
  }
  get canRecordPath() {
    return !this.layerBoxes && (!!this.boxStream || (this.canBeginPacket() && !this.recording));
  }
  recordPath(path: PreparedPath) {
    const stream = this.boxStream;
    const list = stream ?? this.beginPacket();
    if (!list) return false;
    // The native diagnostic can use an externally supplied canvas. Existing
    // pen state on that context must not silently change the stroke geometry.
    if (!this.owned && !list.paths) {
      const ctx = this.ensureContext();
      if (
        ctx.lineWidth !== 1 ||
        ctx.lineCap !== 'butt' ||
        ctx.lineJoin !== 'miter' ||
        ctx.miterLimit !== 10 ||
        ctx.getLineDash().length
      )
        return false;
    }
    const start = list.count;
    for (const span of path.spans) {
      if (!list.push(...span)) {
        // No partial polygon may survive a local bound or capacity failure.
        list.count = start;
        return false;
      }
    }
    if (!stream) this.commitPacket(list);
    list.recordPath(start, path.replay);
    this.untraced = path.trace;
    return true;
  }
  // A raw read, child paste or unsupported brush operation must observe the
  // exact prefix synchronously and consume the remaining painter normally.
  private finishRects(submit = false) {
    const list = this.recordingRects;
    this.recordingRects = undefined;
    if (!list?.count) return;
    this.barrier = Math.max(0, this.barrier);
    const ctx = this.ensureContext();
    // A caller retaining its original canvas can inspect its path directly.
    if (list.paths && !this.owned) this.restorePath();
    const root = this.root();
    if (
      submit &&
      !this.host.disposed &&
      commandMode() &&
      mayBatch(list.count) &&
      this.plainSurface(ctx) &&
      list.submit(
        this === root && this.device && !this.host.config.backgroundColor
          ? this.device
          : (root.compositor ??= new Batch2D(root.surface())),
        ctx
      )
    ) {
      if (this.gpu?.drawn) this.complete = list;
      return;
    }
    list.replay(ctx);
  }
  private declare mounting?: Sprites | null;
  private fresh?: boolean;
  private declare readsPixels?: boolean;
  private declare replayRequired?: boolean;
  private batch?: Sprites;
  private declare escaped?: boolean;
  private fill?: Fill;
  private untraced?: Fill | Command;
  private declare hidden?: HiddenFrame;
  private declare measuring?: CanvasRenderingContext2D;
  private sprite?: Sprite;
  private declare strip?: SpriteCopy[];
  private declare mounted?: Canvas;
  private declare mountedContext?: CanvasRenderingContext2D;

  constructor(private host: RenderNode) {}
  get recordingFill() {
    return !!this.batch;
  }
  // A private leaf can stage a solid box. Any other command must observe
  // its pixels first. No raw canvas that escaped to an app is eligible.
  deferFill(box: Fill) {
    if (
      !this.batch ||
      this.fill ||
      this.sprite ||
      this.picture ||
      !this.staging ||
      this.barrier !== -1 ||
      this.staging.length ||
      box.width !== this.pixelWidth ||
      box.height !== this.pixelHeight ||
      (box.radius !== null && !Number.isFinite(box.radius)) ||
      !/^#(?:[a-f0-9]{3}){1,2}$/i.test(box.color)
    )
      return false;
    this.fill = box;
    this.barrier = 0;
    return true;
  }

  tryLabel(label: Label) {
    if (
      !this.batch ||
      (!this.fill && (this.barrier !== -1 || !this.staging || this.staging.length)) ||
      this.sprite ||
      this.picture ||
      label.value.length > 128 ||
      label.font.length > 256
    )
      return;
    if (this.commands && this.fill) {
      const picture = this.commands.get(this.fill, label, !this.host.config.alpha);
      if (picture) {
        this.picture = picture;
        if (this.fill.radius !== null) this.untraced = this.fill;
        return picture.width;
      }
    }
    if (
      !Number.isFinite(label.x) ||
      !Number.isFinite(label.y) ||
      !/\dpx\s/.test(label.font) ||
      !/^#(?:[a-f0-9]{3}){1,2}$/i.test(label.color)
    )
      return;
    // A standalone label is the same operation on an initially clear tile.
    const fill = this.fill ?? {
      width: this.pixelWidth,
      height: this.pixelHeight,
      color: '#00000000',
      radius: null,
    };
    const image = this.batch.get(fill, label, !this.mounted, !this.host.config.alpha);
    if (!image) return;
    this.fill = fill;
    this.barrier = 0;
    this.sprite = image;
    if (this.fill.radius !== null) this.untraced = this.fill;
    return image.width;
  }

  // The Canvas current path outlives save/restore and even clearRect.
  // Recreate it before arbitrary commands, including on a later frame.
  private restorePath() {
    const path = this.untraced;
    if (!path) return;
    const ctx = this.ensureContext();
    if (typeof path === 'function') path(ctx);
    else {
      ctx.beginPath();
      roundPath(ctx, 0, 0, path.width, path.height, path.radius!);
      ctx.closePath();
    }
    this.untraced = undefined;
  }
  private checkContext() {
    const ctx = this.mountedContext as (CanvasRenderingContext2D & { isContextLost?(): boolean }) | undefined;
    if (ctx?.isContextLost?.()) throw new Error('Canvas 2D context lost');
  }

  // A hidden frame may depend on child canvases. A second paste, resize,
  // raw read or destruction must publish the old copy before mutating it.
  private dropHidden() {
    if (!this.hidden) return;
    for (const p of this.staging ?? this.placements) {
      const child = p.child.view;
      if (child.queuedBy === this) child.queuedBy = undefined;
    }
    this.hidden = undefined;
  }
  // Store immutable copies, never child views. A later paste or hook can
  // change a child before its parent is sampled. Raw reads, scaling and
  // effects still get an isolated canvas with the original composition.
  private sealStrip() {
    const entries = this.staging!;
    if (
      entries.length < 2 ||
      this.host.disposed ||
      this.mounted ||
      !this.host.config.alpha ||
      this.host.config.backgroundColor ||
      this.barrier !== -1 ||
      this.escaped ||
      !orderedDisjoint(entries, entries.length)
    )
      return false;
    const width = this.pixelWidth,
      height = this.pixelHeight,
      scale = this.host.PR;
    const strip: SpriteCopy[] = new Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
      const p = entries[i];
      const view = p.child.view;
      const image = view.sprite,
        fill = view.fill;
      const x = p.x * scale,
        y = p.y * scale;
      if (
        !image ||
        !fill ||
        !ready(image) ||
        view.opaque ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        y < 0 ||
        x + fill.width > width ||
        y + fill.height > height ||
        p.w * scale !== fill.width ||
        p.h * scale !== fill.height ||
        !p.child.config.alpha
      )
        return false;
      strip[i] = { image, fill, x, y };
    }
    for (const p of entries) p.child.view.queuedBy = undefined;
    this.deferredReset = false;
    this.strip = strip;
    return true;
  }
  private realizeStrip(strip: SpriteCopy[]) {
    const ctx = this.ensureContext();
    ctx.clearRect(0, 0, this.pixelWidth, this.pixelHeight);
    for (const { image, fill, x, y } of strip) {
      if (ready(image)) copySprite(ctx, image, x, y);
      else {
        // Preserve local clipping and path antialiasing after an atlas loss.
        const tile = context(new OffscreenCanvas(fill.width, fill.height), true);
        fillBox(tile, fill);
        if (image.label.value) drawLabel(tile, image.label);
        if ((tile as CanvasRenderingContext2D & { isContextLost?(): boolean }).isContextLost?.())
          throw new Error('Canvas 2D context lost');
        ctx.drawImage(tile.canvas, x, y);
      }
    }
    this.checkContext();
    this.strip = undefined;
  }
  private realize() {
    if (this.layerBoxes) {
      const boxes = this.layerBoxes;
      this.layerBoxes = undefined;
      const ctx = this.beginLayer(this.layers[this.layerIndex]);
      if (boxes.count) boxes.replay(ctx);
      this.spareBoxes = boxes;
    }
    if (this.strip) this.realizeStrip(this.strip);
    if (this.recordingRects) this.finishRects();
    if (this.packet) {
      this.packet.replay(this.ensureContext());
      this.checkContext();
      this.packet = undefined;
    }
    const hidden = this.hidden;
    if (hidden) {
      const ctx = this.ensureContext();
      // A mid-painter read must retain the enclosing saved state, including
      // the layer background. Outside the painter, restore that state here.
      if (this.fresh) hidden.draw(ctx);
      else saved(ctx, () => hidden.draw(ctx));
      this.checkContext();
      this.dropHidden();
    }
    const fill = this.fill;
    if (!fill) return;
    const sprite = this.sprite;
    const ctx = this.ensureContext();
    saved(ctx, () => {
      // When the painter continues (e.g. with a stroke) keep antialiasing
      // on the original surface until all overlapping paths are finished.
      if (sprite && !this.drawing && ready(sprite)) copySprite(ctx, sprite, 0, 0);
      else if (this.drawing || !this.picture || !copyPaint(ctx, fill, this.picture, 0, 0)) {
        if (fill.radius !== null) this.untraced = undefined;
        fillBox(ctx, fill);
        if (sprite) drawLabel(ctx, sprite.label);
        else if (this.picture?.label.value) drawLabel(ctx, this.picture.label);
      }
    });
    // A deferred copy may run after the child painter already returned.
    // Leave the recorded commands intact if even the fallback context failed.
    this.checkContext();
    this.fill = this.picture = this.sprite = undefined;
  }

  private get pixelWidth() {
    return this.mounted?.width ?? Math.round(this.host.config.width * this.host.PR);
  }
  private get pixelHeight() {
    return this.mounted?.height ?? Math.round(this.host.config.height * this.host.PR);
  }
  private surface() {
    if (!this.mounted && this.owned) {
      this.mounted = createSurface(this.host.config.width, this.host.config.height, this.host.PR);
      bindings.set(this.mounted, 1);
    }
    const canvas = this.active ?? this.mounted;
    if (!canvas) throw new Error('Attach the worker canvas before rendering');
    return canvas;
  }
  // Internal blits can consume immutable pixels. Public canvas/context
  // access first materializes a private copy, preserving identity and paths.
  private get [pixels]() {
    if (this.sprite && !this.sprite.region && ready(this.sprite)) return this.sprite.canvas;
    return this.canvas;
  }
  blit(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    visible?: WindowRect,
    identity = false
  ) {
    const strip = this.strip;
    // Only a plain translation preserves clipping and alpha. Validate
    // the whole source before writing the first pixel of the destination.
    if (
      strip &&
      this.parent &&
      this.pixelWidth === w &&
      this.pixelHeight === h &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      this.parent.view.plainSurface(ctx) &&
      strip.every((stamp) => ready(stamp.image))
    ) {
      for (const stamp of strip) copySprite(ctx, stamp.image, x + stamp.x, y + stamp.y);
      return;
    }
    this.blitSource(ctx, x, y, w, h, visible, identity);
  }

  private blitSource(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    visible?: WindowRect,
    identity = false
  ) {
    const hidden = this.hidden;
    if (hidden?.hasCopies && w === this.pixelWidth && h === this.pixelHeight) {
      const window = localWindow(ctx, x, y, w, h, visible);
      if (window) {
        const local = this.ensureContext();
        saved(local, () => hidden.draw(local, window));
        this.checkContext();
        ctx.drawImage(local.canvas, x, y);
        return;
      }
    }
    if (
      this.sprite?.region &&
      ready(this.sprite) &&
      w === this.pixelWidth &&
      h === this.pixelHeight &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      (identity || ctx.getTransform?.().isIdentity)
    ) {
      copySprite(ctx, this.sprite, x, y);
      return;
    }
    const source = this[pixels];
    if (!source.width || !source.height) return;
    // Fractional DPR division can leave sub-ulp residue on aligned edges.
    if (Math.abs(source.width - w) < 1e-8 && Math.abs(source.height - h) < 1e-8)
      ctx.drawImage(
        source,
        Math.abs(x - Math.round(x)) < 1e-8 ? Math.round(x) : x,
        Math.abs(y - Math.round(y)) < 1e-8 ? Math.round(y) : y
      );
    else ctx.drawImage(source, x, y, w, h);
  }

  get domCanvas(): HTMLCanvasElement | undefined {
    return this.mounted && isDOM(this.mounted) ? this.mounted : undefined;
  }
  get canvas() {
    this.realize();
    return this.surface();
  }
  get ctx() {
    this.realize();
    if (this.active) return this.layerContext ?? context(this.active, true);
    return this.ensureContext();
  }
  private ensureContext() {
    if (!this.mountedContext) {
      const canvas = this.surface();
      const alpha = this.host.config.alpha;
      if (
        !this.parent &&
        !(this.layers[0]?.draw instanceof RootRenderer) &&
        (Presentation.has(canvas) ||
          (!this.escaped &&
            !this.alias() &&
            (directMode() || ('dataset' in canvas && canvas.dataset?.motmotRenderer === 'webgl2'))))
      ) {
        this.gpu = Presentation.create(canvas, alpha, () => {
          this.syncRoot(true);
          this.discardStack(true);
          this.device?.restored();
        });
        if (this.gpu) {
          this.device = new Batch2D(canvas, this.gpu);
          if (this.gpu.exposed) this.escaped = true;
        }
      }
      const ctx = this.gpu?.ctx ?? context(canvas, alpha);
      if (this.fresh) ctx.save();
      // An earlier getContext() may have chosen a different alpha mode.
      const attrs = ctx.getContextAttributes?.() as
        | { alpha?: boolean; colorSpace?: string; colorType?: string }
        | undefined;
      this.opaque = !(attrs?.alpha ?? this.host.config.alpha);
      // A canvas cannot switch formats once its 2D context is bound.
      if (this.layers[0]?.buffer)
        this.layerCompatible =
          (!attrs?.colorSpace || attrs.colorSpace === 'srgb') &&
          (!attrs?.colorType || attrs.colorType === 'unorm8');
      this.mountedContext = ctx;
      (this.gpu?.ctx.canvas ?? this.mounted!).addEventListener?.('contextrestored', this);
    }
    return this.mountedContext;
  }
  // A restored 2D context has an empty backing store, even if none of
  // the painter's state or props changed during the outage.
  handleEvent(event: Event) {
    if (this.host.disposed || !this.initialized) return;
    if (
      event.target !== (this.gpu?.ctx.canvas ?? this.mounted) &&
      !this.layers.some((layer) => layer.buffer === event.target)
    )
      return;
    this.discardStack();
    this.retained = undefined;
    for (const layer of this.layers) {
      layer.frame = undefined;
      layer.dirty = true;
    }
    reportFailure(this.bubble().frames.request());
  }
  nextKey() {
    return '@' + this.layerIndex + ':' + this.sequence++;
  }

  private alias() {
    return (!this.owned || this.escaped) && this.mounted && (bindings.get(this.mounted) ?? 0) > 1;
  }

  private discardStack(restored = false) {
    this.layerStack?.dispose(restored);
    this.layerStack = undefined;
  }

  private detach() {
    this.orderedPictures = this.group = this.edits = undefined;
    this.discardStack();
    this.syncLayers = this.spareBoxes = undefined;
    this.strip = undefined;
    this.packet = this.rectangles = this.recordingRects = undefined;
    this.paints = this.commands = this.previousPatch = this.mask = undefined;
    this.compositor?.dispose();
    this.compositor = undefined;
    (this.gpu?.ctx.canvas ?? this.mounted)?.removeEventListener?.('contextrestored', this);
    this.device?.dispose();
    this.gpu?.dispose();
    if (this.gpu) this.gpu = this.device = this.complete = this.journal = undefined;
    if (this.mounted) bindings.set(this.mounted, (bindings.get(this.mounted) ?? 1) - 1);
  }

  attach(canvas?: Canvas) {
    // The first attachment has no old surface to flush. In particular, an
    // unmounted leaf needs none of the optional drawing or resource fields.
    if (this.mounted || this.owned) {
      this.queuedBy?.release();
      this.dropHidden();
      this.detach();
      this.batch = this.fill = this.picture = this.sprite = this.untraced = undefined;
      this.mountedContext = undefined;
      this.layerCompatible = undefined;
      this.opaque = false;
    }
    this.owned = !canvas;
    if (!canvas) {
      checkSize(this.host.config.width, this.host.config.height, this.host.PR);
      if (this.mounted) this.mounted = undefined;
      return;
    }
    this.mounted = canvas;
    bindings.set(canvas, (bindings.get(canvas) ?? 0) + 1);
    this.resize();
  }
  /** @internal Native layout surfaces only. Never discard a user canvas or control. */
  releaseLayoutBitmap() {
    if (!this.owned || !this.mounted || !this.parent || this.alias() || this.drawing || this.host.disposed)
      return;
    const tile = this.mounted;
    this.attach();
    this.resize();
    // Detach first so deferred copies can finish against the old store.
    tile.width = 0;
  }
  // A queued copy may still need to allocate its original dimensions. Do
  // this before RenderNode changes its logical size or inherited pixel ratio.
  beforeResize() {
    this.queuedBy?.release();
  }
  resize() {
    this.discardStack();
    this.syncLayers = this.spareBoxes = undefined;
    this.strip = undefined;
    this.packet = this.rectangles = this.recordingRects = undefined;
    this.queuedBy?.release();
    this.dropHidden();
    this.batch = this.fill = this.picture = this.sprite = this.untraced = undefined;
    this.retained = undefined;
    this.revision++;
    const { width, height } = this.host.config;
    if (!this.mounted && this.owned) checkSize(width, height, this.host.PR);
    else resize(this.surface(), width, height, this.host.PR, this.owned || !this.host.config.autoResize);
    if (this.gpu) {
      this.complete = this.journal = undefined;
      resize(this.gpu.ctx.canvas, width, height, this.host.PR);
    }
    for (const layer of this.layers) {
      layer.dirty = true;
      layer.frame = undefined;
      if (layer.buffer) {
        layer.boxes = undefined;
        resize(layer.buffer, width, height, this.host.PR);
      }
    }
  }

  private invalidate(keys: Changes, props = false) {
    if (keys === undefined) return false;
    let dirty = false;
    for (const layer of this.layers) {
      if ((props ? layer.propReads : layer.stateReads).intersects(keys)) {
        layer.dirty = true;
        dirty = true;
      }
    }
    return dirty;
  }

  private bubble(stop?: View): View {
    const parent = this.parent?.view;
    if (!parent || parent === stop) return this;
    for (const layer of parent.layers) {
      if (
        !layer.dirty &&
        (layer.surfaces?.has(this.host) || layer.placements.some((p) => p.child === this.host))
      )
        layer.dirty = true;
    }
    return parent.bubble(stop);
  }

  update(patch: Values) {
    if (this.host.disposed) return Promise.resolve();
    if (!this.created && this.host.state !== this.state.proxy) {
      // Evaluate getters before applying any write, including before mount.
      for (const [key, value] of Object.entries(patch))
        Object.defineProperty(this.host.state, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      return Promise.resolve();
    }
    const keys = this.state.write(patch);
    if (!this.readers && this.layers.length === 1 && this.state.intersects(keys)) {
      (this.component ?? this.layers[0]).dirty = true;
      const root = this.root();
      if (this.parent) root.enqueue(this);
      return root.requestFrame();
    }
    return this.schedule(keys);
  }

  private root(): View {
    let node: View = this;
    while (node.parent) node = node.parent.view;
    return node;
  }

  // Track state read by another painter in this root. Keep the common
  // self-read case free of subscription maps and ancestor walks.
  observe(key: PropertyKey) {
    const reader = getCurrentRenderElement()?.view;
    if (!reader || reader === this || !reader.staging || this.host.disposed) return false;
    const layer = reader.layers[reader.layerIndex];
    let keys = layer.sources?.get(this);
    if (!keys) {
      if (reader.root() !== this.root()) return false;
      if (reader.routeSignal?.token) reader.unlinkLeaf();
      keys = new Reads();
      (layer.sources ??= new Map()).set(this, keys);
      (this.readers ??= new Map()).set(layer, reader);
    }
    keys.add(key);
    return true;
  }

  private unsubscribe(layer: Layer) {
    if (!layer.sources) return;
    for (const source of layer.sources.keys()) source.readers?.delete(layer);
    layer.sources.clear();
  }

  requestPaint() {
    if (this.host.disposed || !this.initialized) return Promise.resolve();
    for (const layer of this.layers) layer.dirty = true;
    return this.schedule(undefined, true);
  }

  // Each commit detaches its queue before running user code. A reentrant
  // write therefore schedules a new frame even for the same component.
  private enqueue(view: View) {
    const queue = this.queue?.entries ? this.expandLeaves(this.queue.consume()) : (this.pending ??= []);
    const index = view.pendingIndex;
    if (index >= 0 && index < queue.length && queue[index] === view) return;
    view.pendingIndex = queue.length;
    queue.push(view);
  }

  private schedule(keys: Changes, force = false) {
    const dirty = force || this.invalidate(keys);
    const root = this.root();
    // Even identical writes must wait for an outstanding commit. A failed
    // root keeps its latest state and retries on the next explicit update.
    let needed = dirty || root.failed;
    if (this.readers && keys !== undefined) {
      for (const [layer, reader] of this.readers) {
        const reads = layer.sources!.get(this)!;
        if (!reads.intersects(keys)) continue;
        layer.dirty = needed = true;
        if (reader.parent) root.enqueue(reader);
      }
    }
    if (!needed) return root.frames.completion ?? Promise.resolve();
    // Resolve the parent chain against committed placements. During a
    // child's first rendered() hook its parent has not recorded it yet.
    if (dirty && this.parent) root.enqueue(this);
    return root.requestFrame();
  }

  private requestFrame() {
    try {
      return this.frames.request();
    } catch (error) {
      this.failed = true;
      return Promise.reject(error);
    }
  }

  // A raw context can be clipped, transformed, or painted anywhere. A normal
  // brush command instead forms a barrier for previously placed children.
  private samplePixels(root: View) {
    root.readsPixels = true;
    // A scene refresh commits logical components directly. Only the 2D
    // patch pass can abort and replay through ordered parent placements.
    if (root.drawing && !root.staging && !(root.layers[0]?.draw instanceof RootRenderer)) {
      // New children can still be absent from committed placements.
      for (let node: View | undefined = this; node && node !== root; node = node.parent?.view)
        if (node.drawing) node.replayRequired = true;
    }
  }

  // Brush.image can receive a previously saved reference. The public
  // canvas getter alone cannot observe that dependency.
  sampleImage(source: CanvasImageSource | OffscreenCanvas) {
    if (this.drawing && bindings.get(source as Canvas)) this.samplePixels(this.root());
  }

  expose() {
    if (this.gpu) {
      this.syncRoot();
      this.gpu.expose();
    }
    if (this.layerStack) this.discardStack();
    const reader = getCurrentRenderElement()?.view;
    if (reader && reader !== this && reader.drawing) {
      const root = this.root();
      if (root === reader.root()) reader.samplePixels(root);
    }
    if (
      this.fresh ||
      (this.painted && this.owned && !this.mountedContext && !(this.layers[0]?.draw instanceof RootRenderer))
    )
      this.ensureContext();
    this.escaped = true;
    this.batch = undefined;
    this.realize();
    this.restorePath();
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
    this.realize();
    this.restorePath();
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
  private declare previousPatch?: DirectPatch;
  // A transparent container that can be replaced in its entirety proves
  // visibility for each disjoint, plain child it encloses. Share that proof
  // only while planning this batch, before any painter or hook runs.
  private containerRoute() {
    // On other pixel grids, adding two integral device offsets can round
    // differently than the logical-coordinate bounds checks in route().
    const ratio = this.host.PR;
    if (ratio !== 1 && ratio !== 2 && ratio !== 4) return;
    const cfg = this.host.config;
    if (
      !this.parent ||
      this.hidden ||
      this.rawOutsidePainter ||
      this.readsPixels ||
      this.escaped ||
      !cfg.alpha ||
      cfg.backgroundColor ||
      this.opaque ||
      this.layers.length !== 1 ||
      this.layers[0].dirty ||
      this.layers[0].draw instanceof RootRenderer
    )
      return;
    const layer = this.layers[0];
    const order = (layer.order ??= new OcclusionIndex(layer.placements, layer.barrier));
    if (!order.independent) return;
    const route = this.route();
    if (route && Number.isSafeInteger(route.x) && Number.isSafeInteger(route.y)) return route;
  }

  private routeWithin(container: DirectPatch, order: OcclusionIndex): DirectPatch | undefined {
    const host = this.host,
      cfg = host.config,
      ratio = host.PR;
    // A replacement layer has a fresh generation. An obsolete patch
    // retains neither the old spatial index nor its siblings.
    const cached = this.previousPatch;
    const p = cached?.generation === order.generation ? cached.placement : order.locate(host);
    if (
      !p ||
      !this.owned ||
      this.escaped ||
      !this.painted ||
      host.disposed ||
      !cfg.direct ||
      !cfg.cache ||
      (!cfg.alpha && !this.opaque) ||
      ratio !== container.view.host.PR ||
      p.w !== cfg.width ||
      p.h !== cfg.height ||
      p.w <= 0 ||
      p.h <= 0 ||
      p.x < 0 ||
      p.y < 0 ||
      p.x + p.w > container.placement.w ||
      p.y + p.h > container.placement.h ||
      !Number.isInteger(p.w * ratio) ||
      !Number.isInteger(p.h * ratio) ||
      !Number.isInteger(p.x * ratio) ||
      !Number.isInteger(p.y * ratio)
    )
      return this.route();
    const x = container.x + p.x * ratio,
      y = container.y + p.y * ratio;
    if (cached?.generation === order.generation && cached.x === x && cached.y === y) return cached;
    return (this.previousPatch = { view: this, placement: p, x, y, generation: order.generation });
  }

  private route(): DirectPatch | undefined {
    const target = this.host;
    const { width, height, alpha } = target.config;
    const ratio = target.PR;
    if (
      !this.parent ||
      !this.painted ||
      target.disposed ||
      this.alias() ||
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
        view.hidden ||
        view.readsPixels ||
        (view.parent && (view.escaped || view.alias())) ||
        view.layers.length !== 1 ||
        view.layers[0].draw instanceof RootRenderer ||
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
        (alpha && (cfg.backgroundColor || ((!cfg.alpha || view.opaque) && view.parent))) ||
        !order.exposed(place, target, box, alpha)
      )
        return;
      first ??= place;
      node = parent;
    }
    if (!first) return;
    const x = box.x * ratio,
      y = box.y * ratio;
    const existing = this.previousPatch;
    if (existing && existing.placement === first && existing.x === x && existing.y === y) return existing;
    return (this.previousPatch = { view: this, placement: first, x, y });
  }

  private topChild(view: View) {
    while (view.parent && view.parent.view !== this) view = view.parent.view;
    return view;
  }

  // Only replay a committed, plain root composition. A dirty root can
  // change geometry and arbitrary brush calls cannot be replayed from it.
  private partition(blocked: View[], patches: DirectPatch[]) {
    const layer = this.layers[0];
    if (
      !patches.length ||
      this.layers.length !== 1 ||
      layer.dirty ||
      layer.barrier !== -1 ||
      this.escaped ||
      this.rawOutsidePainter ||
      !this.plainSurface(this.ctx)
    )
      return;
    const order = layer.order!;
    const affected = new Set<Placement>();
    for (const view of blocked) {
      if (view.host.disposed || !view.host.config.direct || !view.host.config.cache || view.alias()) return;
      const owner = order.locate(this.topChild(view).host);
      if (!owner) return;
      affected.add(owner);
    }
    const ratio = this.host.PR;
    // Fractional or transformed sampling can extend past a nominal edge.
    for (const p of layer.placements) {
      if (
        !p.plain ||
        p.radians ||
        !Number.isInteger(p.x * ratio) ||
        !Number.isInteger(p.y * ratio) ||
        !Number.isInteger(p.w * ratio) ||
        !Number.isInteger(p.h * ratio)
      )
        return;
    }
    if (!order.connected(affected) || affected.size === layer.placements.length) return;
    const group = layer.placements.filter((p) => affected.has(p));
    for (const p of group) {
      const child = p.child,
        view = child.view;
      if (
        this.outside(p.x, p.y, p.w, p.h) ||
        view.hidden ||
        order.locate(child) !== p ||
        child.disposed ||
        !child.config.cache ||
        !child.config.direct ||
        !view.owned ||
        view.escaped ||
        child.PR !== ratio ||
        p.w <= 0 ||
        p.h <= 0 ||
        p.w !== child.config.width ||
        p.h !== child.config.height ||
        view.pixelWidth !== p.w * ratio ||
        view.pixelHeight !== p.h * ratio
      )
        return;
    }
    const direct: DirectPatch[] = [];
    for (const patch of patches) {
      const top = order.locate(this.topChild(patch.view).host);
      if (!top) return;
      if (affected.has(top)) blocked.push(patch.view);
      else direct.push(patch);
    }
    if (!direct.length) return;
    for (const view of blocked) view.bubble(this);
    return { group, direct };
  }

  private replay(ctx: CanvasRenderingContext2D, group: Placement[]) {
    const ratio = this.host.PR,
      background = this.host.config.backgroundColor;
    saved(ctx, () => {
      if (background) ctx.fillStyle = background;
      // All resets precede all blits. A translucent layer is applied once.
      for (const p of group) {
        const x = p.x * ratio,
          y = p.y * ratio,
          w = p.w * ratio,
          h = p.h * ratio;
        ctx.clearRect(x, y, w, h);
        if (background) ctx.fillRect(x, y, w, h);
      }
      for (const p of group) ctx.drawImage(p.child.view[pixels], p.x * ratio, p.y * ratio);
    });
    for (const p of group) {
      p.revision = p.child.view.revision;
      p.nested = p.child.view.placements;
    }
  }

  private matchesSource(p: Placement) {
    const child = p.child,
      view = child.view;
    return (
      !child.disposed &&
      !!view.parent &&
      child.PR === this.host.PR &&
      p.w === child.config.width &&
      p.h === child.config.height &&
      (view.mounted
        ? view.mounted.width === p.w * child.PR && view.mounted.height === p.h * child.PR
        : Number.isInteger(p.w * child.PR) && Number.isInteger(p.h * child.PR)) &&
      !view.alias()
    );
  }

  // Only the outermost queued branch needs to run. Its declaration will
  // paint a retained dirty child, or retire it without painting it. Never
  // infer this from dirtiness alone: the parent must be in this exact queue.
  private branches(pending: View[]) {
    if (this.layers[0].dirty || this.host.beforeRender || this.stale) return;
    // A composition token identifies one particular parent declaration.
    // Bind and disposal clear it. Validate an identical route just once
    // for consecutive siblings, without caching across commits.
    let verified: object | undefined;
    let branches: View[] | undefined;
    scan: for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      if (verified && verified === item.composedIn) {
        branches?.push(item);
        continue;
      }
      let node = item;
      while (node !== this) {
        const parent = node.parent?.view;
        if (!parent || !node.composedIn || node.composedIn !== parent.layers[0]?.composition) return;
        if (node.composedIn === verified) break;
        if (parent.host.beforeRender || parent.host.disposed) return;
        if (parent.layers[0].dirty) {
          // A clean intermediate component could cache its declaration,
          // leaving a grandchild unvisited. Keep the full traversal in that
          // case and for a stale, failed or detached parent.
          if (node !== item || pending[parent.pendingIndex] !== parent || parent.failed || parent.stale)
            return;
          branches ??= pending.slice(0, i);
          continue scan;
        }
        node = parent;
      }
      branches?.push(item);
      verified = item.composedIn;
    }
    return branches ? this.orderBranches(branches, pending) : pending;
  }

  // Mixed generations previously followed declaration order, even when
  // writes arrived in reverse. Follow only the affected composition paths,
  // and keep the full pass if skipping an ancestor would omit a hook.
  private orderBranches(branches: View[], pending: View[]) {
    const parents = new Set<View>();
    for (const item of branches) {
      for (let parent = item.parent?.view; parent && parent !== this; parent = parent.parent?.view) {
        if (parents.has(parent)) break;
        if (parent.host.updated) return;
        parents.add(parent);
      }
    }
    if (branches.length === 1) return branches;
    const ordered: View[] = [];
    const visit = (view: View) => {
      const children = view.layers[0].surfaces;
      if (!children) return;
      for (const child of children) {
        const node = child.view;
        if (node.parent !== view.host) continue;
        if (parents.has(node)) visit(node);
        else if (pending[node.pendingIndex] === node) ordered.push(node);
      }
    };
    visit(this);
    if (ordered.length === branches.length) return ordered;
  }

  // A transparent, disjoint tree can publish its logical leaves directly.
  // The placement is valid only for this particular committed root frame.
  composePictures(items: Picture[]) {
    if (
      !this.drawing ||
      this.parent ||
      this.escaped ||
      this.rawOutsidePainter ||
      this.active ||
      this.reusing ||
      this.deferredReset ||
      this.alias() ||
      this.host.config.backgroundColor ||
      this.layers.length !== 1 ||
      !this.staging ||
      this.staging.length ||
      this.barrier !== -1 ||
      this.recordingRects?.count ||
      !this.plainSurface(this.ctx)
    )
      return false;
    this.finishRects();
    if (!this.submitPictures(items, false)) return false;
    const group: PictureGroup = {
      request: (item) => {
        if (this.group !== group || this.host.disposed) return;
        (this.edits ??= new Set()).add(item);
        return this.requestFrame();
      },
    };
    for (const item of items) item.placement = group;
    this.orderedPictures = items;
    this.group = group;
    this.barrier = 0;
    return true;
  }

  // Shared by physical views and logical leaves. A cold mount uses a
  // short-lived index. All incremental frames reuse the same bounded pools.
  private beginEdits(count: number) {
    return (this.pool ??= new Sprites(count < 8)).beginBatch(count >= 64);
  }

  private compositorFor(ctx: CanvasRenderingContext2D) {
    return this.device ?? (this.compositor ??= new Batch2D(ctx.canvas));
  }

  private commandCache(pool: Sprites, batch?: Batch2D) {
    return batch?.acceptsCommands ? (this.paints ??= new Paints()).beginBatch(true, pool) : undefined;
  }

  private submitPictures(items: Picture[], partial: boolean) {
    const ctx = this.ctx;
    // Do not touch the destination until every painter has finished.
    // If the drawing changes kind, the normal composition consumes the
    // already recorded prefix without invoking any painter a second time.
    for (const item of items) if (!item.prepare() || this.host.disposed) return false;
    if (this.host.disposed || this.escaped || !this.plainSurface(ctx)) return false;
    // Check fonts after the callbacks. A cold cache can decline admission,
    // but a sparse edit must not have to replay the entire application.
    const pool = (partial && this.beginEdits(items.length)) || Sprites.mount(!this.painted);
    if (!pool) return false;
    const batch = mayBatch(items.length) ? this.compositorFor(ctx) : undefined;
    const commands = this.commandCache(pool, batch);
    let count = items.length;
    for (const item of items) {
      const box = item.fill,
        label = item.label ?? emptyLabel;
      const paint = (item.picture = box.scale ? undefined : commands?.get(box, label, false));
      if (paint) {
        if (paint.glyphs) count += paint.glyphs.length - 2;
      } else {
        const sprite = (item.sprite = pool.get(box, label, true, false));
        if (!sprite) return false;
      }
    }
    const submitted = batch && this.submitPatches(ctx, batch, items, count, partial);
    if (!submitted) {
      if (this.gpu) this.syncRoot();
      if (partial) this.clearPatches(ctx, items);
      for (const item of items) {
        if (item.picture) {
          if (copyPaint(ctx, item.fill, item.picture, item.x, item.y)) continue;
        } else if (ready(item.sprite!)) {
          copySprite(ctx, item.sprite!, item.x, item.y);
          continue;
        }
        // The source can be lost between atlas packing and Canvas fallback.
        // The original renderer must see an empty composition on retry.
        if (!partial) this.clearPatches(ctx, items);
        return false;
      }
    } else if (this.gpu) {
      for (const item of items) this.retainPatch(item, item.x, item.y);
    }
    for (const item of items) item.published();
    return true;
  }

  // Only submit copies after the ordinary paint, dependency tracking and
  // lifecycle work has succeeded. No user callback runs inside the GPU pass.
  private batchDirect(ctx: CanvasRenderingContext2D, patches: DirectPatch[]) {
    if (
      this.escaped ||
      (!mayBatch(patches.length) &&
        (!commandMode() || patches.length < 2 || !patches.some((p) => p.view.packet))) ||
      !this.plainSurface(ctx)
    )
      return false;
    let budget = uploadBudget();
    let quads = patches.length;
    for (const { view } of patches) {
      if (view.packet) quads += view.packet.count - 1 + (this.gpu && view.host.config.alpha ? 1 : 0);
      else if (view.picture?.glyphs) quads += view.picture.glyphs.length - 2;
      if (this.gpu && !view.packet && !view.fill) return false;
      if (
        !view.owned ||
        view.escaped ||
        view.hidden ||
        view.rawOutsidePainter ||
        (!view.picture &&
          !view.packet &&
          !view.sprite &&
          (view.strip || view.fill || --budget < 0 || !(view.mounted instanceof OffscreenCanvas)))
      )
        return false;
    }
    if (!mayBatch(quads)) return false;
    return this.submitPatches(ctx, this.compositorFor(ctx), patches, quads, true);
  }

  // Only the source adapter differs. Ordering, device policy, image packing,
  // clearing and presentation are identical for both kinds of placement.
  private submitPatches(
    ctx: CanvasRenderingContext2D,
    batch: Batch2D,
    patches: DirectPatch[] | Picture[],
    quads: number,
    partial: boolean
  ) {
    return batch.run(
      ctx,
      quads,
      (atlas) => {
        let i = 0;
        for (const p of patches) {
          const { x, y } = p;
          if (!('view' in p)) {
            i = atlas.appendImage(i, x, y, p.fill, p.picture ?? p.sprite!);
            if (i < 0) return false;
            continue;
          }
          const view = p.view;
          if (view.packet) {
            if (this.gpu && view.host.config.alpha) atlas.erase(i++, x, y, view.pixelWidth, view.pixelHeight);
            if (!commandMode() || !atlas.append(i, x, y, view.packet)) return false;
            i += view.packet.count;
            continue;
          }
          const image = view.picture ?? view.sprite;
          if (image) {
            i = atlas.appendImage(i, x, y, view.fill, image);
            if (i < 0) return false;
          } else if (!atlas.add(i++, x, y, view.mounted as OffscreenCanvas, view.revision)) return false;
        }
        return true;
      },
      partial ? () => this.clearPatches(ctx, patches) : undefined
    );
  }

  private declare mask?: { bounds: Float64Array; path: Path2D };
  private clearPatches(ctx: CanvasRenderingContext2D, patches: DirectPatch[] | Picture[]) {
    const ratio = this.host.PR;
    // Only integer, disjoint placements reach this point. The destination
    // can contain external pixels in every gap. Never clear a bounding box.
    if (patches.length >= 384 && typeof Path2D === 'function' && this.plainSurface(ctx)) {
      // Compare backing coordinates, not object identity: a retained leaf
      // can move or resize, and two same-length subsets need different masks.
      const size = patches.length * 4;
      const previous = this.mask?.bounds;
      const bounds = previous?.length === size ? previous : new Float64Array(size);
      let changed = previous !== bounds;
      let i = 0;
      for (const p of patches) {
        const physical = 'view' in p;
        const w = physical ? (p.view.host.config.alpha ? p.placement.w * ratio : 0) : p.fill.width;
        const h = physical ? p.placement.h * ratio : p.fill.height;
        if (
          !changed &&
          bounds[i] === p.x &&
          bounds[i + 1] === p.y &&
          bounds[i + 2] === w &&
          bounds[i + 3] === h
        ) {
          i += 4;
          continue;
        }
        changed = true;
        bounds[i++] = p.x;
        bounds[i++] = p.y;
        bounds[i++] = w;
        bounds[i++] = h;
      }
      if (changed) {
        this.mask = undefined;
        const path = new Path2D();
        for (let j = 0; j < size; j += 4)
          if (bounds[j + 2]) path.rect(bounds[j], bounds[j + 1], bounds[j + 2], bounds[j + 3]);
        this.mask = { bounds, path };
      }
      ctx.save();
      try {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000';
        ctx.fill(this.mask!.path);
      } finally {
        ctx.restore();
      }
      return;
    }
    for (const p of patches) {
      if (!('view' in p)) ctx.clearRect(p.x, p.y, p.fill.width, p.fill.height);
      else if (p.view.host.config.alpha)
        ctx.clearRect(p.x, p.y, p.placement.w * ratio, p.placement.h * ratio);
    }
  }

  private commitDirect() {
    const pending = this.pending!;
    this.pending = undefined;
    if (this.layers[0]?.draw instanceof RootRenderer) {
      if (this.layers[0].draw.refresh) {
        const branches = this.branches(pending);
        if (branches) return branches;
        // A manual destroy can detach the last queued object before flush.
        // Submit the changed scene without running a retired callback or
        // replaying a parent that would immediately recreate the same key.
        if (!this.layers[0].dirty && !this.stale && pending.every((item) => item.host.disposed)) return [];
      }
      for (const view of pending) if (!view.host.disposed) view.bubble();
      return;
    }
    let patches: DirectPatch[] = [];
    let blocked: View[] | undefined;
    let group: Placement[] | undefined;
    let parent: RenderNode | undefined, container: DirectPatch | undefined;
    for (let i = 0; i < pending.length; i++) {
      const view = pending[i];
      if (view.parent !== parent) {
        parent = view.parent;
        container = parent && pending[i + 1]?.parent === parent ? parent.view.containerRoute() : undefined;
      }
      const patch = container ? view.routeWithin(container, container.view.layers[0].order!) : view.route();
      if (patch) patches.push(patch);
      else (blocked ??= []).push(view);
    }
    if (blocked) {
      const plan = this.partition(blocked, patches);
      if (!plan) {
        for (const item of pending) item.bubble();
        return;
      }
      group = plan.group;
      patches = plan.direct;
    }
    try {
      const ctx = this.ctx;
      if (group) {
        this.retained = undefined;
        for (const p of group) {
          const view = p.child.view;
          if (view.stale || view.layers.some((layer) => layer.dirty)) view.paint();
        }
      }
      // Keep unmaterialized leaves eligible even for sparse writes. For a
      // small batch of existing surfaces a private redraw is cheaper.
      const dense = patches.length >= 64;
      const share = dense || patches.some((p) => !p.view.mounted);
      const pool = share ? this.beginEdits(patches.length) : undefined;
      const commands =
        pool && !this.escaped && mayBatch(patches.length) && commandMode()
          ? this.commandCache(pool, this.compositorFor(ctx))
          : undefined;
      for (const { view } of patches) {
        const cfg = view.host.config;
        if (
          pool &&
          !view.rawOutsidePainter &&
          view.owned &&
          !view.escaped &&
          view.layers.length === 1 &&
          typeof view.layers[0].draw === 'function' &&
          !view.placements.length &&
          !cfg.backgroundColor &&
          (view.mounted
            ? view.mounted.width * view.mounted.height
            : cfg.width * cfg.height * cfg.pixelRatio ** 2) <= 16384 &&
          typeof OffscreenCanvas !== 'undefined' &&
          (!view.mounted || view.mounted instanceof OffscreenCanvas)
        ) {
          view.batch = pool;
          view.commands = commands;
        }
        try {
          if (view.batch && !view.mounted) withOwner(view.host, View.refreshComponent);
          else view.paint();
        } finally {
          view.batch = view.commands = undefined;
        }
      }
      if (this.host.disposed) return;
      // Painters may expose, resize or reattach a surface. Never let an
      // outdated plan overwrite an unrelated sibling or its hit geometry.
      if (
        this.readsPixels ||
        this.rawOutsidePainter ||
        this.mountedContext !== ctx ||
        this.layers[0].dirty ||
        (group && (!this.plainSurface(ctx) || !group.every((p) => this.matchesSource(p)))) ||
        !patches.every((p) => this.matchesSource(p.placement))
      ) {
        this.retained = undefined;
        for (const item of pending) item.bubble();
        this.layers[0].dirty = true;
        return;
      }
      // Finish every user painter before publishing any child to the root.
      if (group) {
        if (this.gpu) this.syncRoot();
        this.replay(ctx, group);
      }
      const submitted = !(group && this.gpu) && this.batchDirect(ctx, patches);
      if (!submitted) {
        if (this.gpu) this.syncRoot();
        this.clearPatches(ctx, patches);
      }
      for (const { view, placement, x, y } of patches) {
        placement.nested = view.placements;
        if (view.parent?.view === this) placement.revision = view.revision;
        // Parent bitmaps stay lazy. The next paste or explicit canvas read
        // rebuilds each stale intermediate surface from its current children.
        for (let parent = view.parent; parent && parent.view !== this; parent = parent.view.parent)
          parent.view.stale = true;
        if (submitted) {
          if (this.gpu) this.retainPatch(view, x, y);
          continue;
        }
        // A rejected submission must not allocate a private Canvas per leaf.
        // Recover the same recorded paint through the ordinary sprite cache.
        if (view.picture && pool) {
          const image = pool.get(view.fill!, view.picture.label, true, !view.host.config.alpha);
          if (image) {
            view.sprite = image;
            view.picture = undefined;
          }
        }
        if (view.sprite?.region && ready(view.sprite)) {
          copySprite(ctx, view.sprite, x, y);
          continue;
        }
        const source = view[pixels];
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

  /** Update a retained child's snapshot while it is outside the viewport.
   * Its next placement consumes the dirty layers. No mount or paint is scheduled. */
  retainProps(props: object) {
    if (!this.host.disposed) this.invalidate(this.props.patch(props, true), true);
  }

  render(props: object, slots = emptySlots, hidden = false, replaceProps = false) {
    this.queuedBy?.release();
    const changed = this.props.patch(props, replaceProps);
    // Read getters before deciding whether this is still the first paint.
    // A getter is allowed to initialize the child reentrantly.
    if (!this.initialized) {
      this.slots = slots;
      return this.paint(hidden);
    }
    this.invalidate(changed, true);
    if (slots.size || this.slots.size || !this.host.config.cache || this.alias())
      this.layers.forEach((layer) => {
        layer.dirty = true;
      });
    this.slots = slots;
    if (
      !this.drawing &&
      !this.pending &&
      !this.queue?.entries &&
      !this.stale &&
      !this.layers.some((layer) => layer.dirty)
    )
      return;
    this.paint(hidden);
  }

  slot(name: string) {
    const draw = this.slots.get(name);
    if (draw) {
      this.expose();
      saved(this.ctx, () => draw(this.host));
    }
  }
  // A single opaque cover needs no extra bitmap. If removed, the suffix has
  // already been cleared. Recover only the intersections with unchanged
  // children. A changed child always replaces its whole previous rectangle.
  private applyPending() {
    const entries = this.staging!;
    const old = this.placements;
    const last = old.length - 1;
    const cover = this.overlaid ? old[last] : undefined;
    const removed = cover && entries.length < old.length;
    const dirty: number[] = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      item.child.view.queuedBy = undefined;
      if (
        item.child !== old[i].child ||
        item.revision !== old[i].revision ||
        (removed && haveOverlay(item, cover))
      )
        dirty.push(i);
    }
    const scale = this.host.PR,
      ctx = this.ctx;
    if (cover) {
      // The old root can contain overlay pixels inside a row. Never use it
      // as a move source. Reapply a retained cover after changes beneath it.
      if (
        !removed &&
        dirty.length &&
        dirty[dirty.length - 1] !== last &&
        dirty.some((i) => haveOverlay(entries[i], cover))
      )
        dirty.push(last);
    } else if (
      // Large self-copies can snapshot the whole source canvas.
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
    if (
      !cover &&
      !this.parent &&
      mayBatch(dirty.length) &&
      this.batchCopies(
        ctx,
        dirty.map((i) => entries[i]),
        scale
      )
    )
      return;
    for (const i of dirty) {
      const p = entries[i];
      if (removed && p.child === old[i].child && p.revision === old[i].revision) {
        const x = Math.max(p.x, cover.x) * scale;
        const y = Math.max(p.y, cover.y) * scale;
        const w = Math.min(p.x + p.w, cover.x + cover.w) * scale - x;
        const h = Math.min(p.y + p.h, cover.y + cover.h) * scale - y;
        ctx.drawImage(p.child.view[pixels], x - p.x * scale, y - p.y * scale, w, h, x, y, w, h);
      } else ctx.drawImage(p.child.view[pixels], p.x * scale, p.y * scale);
    }
  }
  // The normal deferred composition path can also batch a root redeclared
  // from props. A monotone strip check proves no pair needs alpha blending.
  private batchCopies(ctx: CanvasRenderingContext2D, entries: Placement[], ratio: number) {
    if (
      this.parent ||
      !this.host.config.direct ||
      !this.host.config.cache ||
      this.gpu ||
      !mayBatch(entries.length) ||
      this.escaped ||
      !this.plainSurface(ctx)
    )
      return false;
    let row = -1,
      right = 0,
      bottom = 0,
      budget = uploadBudget();
    for (const p of entries) {
      const view = p.child.view;
      const x = p.x * ratio,
        y = p.y * ratio;
      if (y >= bottom) {
        row = y;
        right = 0;
      }
      if (
        y < 0 ||
        y !== row ||
        x < right ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        view.hidden ||
        view.escaped ||
        view.stale ||
        view.packet ||
        (view.picture?.glyphs?.length ?? 0) > 2 ||
        view.host.disposed ||
        view.rawOutsidePainter ||
        view.pixelWidth !== p.w * ratio ||
        view.pixelHeight !== p.h * ratio ||
        (!view.picture &&
          !view.sprite &&
          (view.strip || view.fill || --budget < 0 || !(view.mounted instanceof OffscreenCanvas)))
      )
        return false;
      right = x + view.pixelWidth;
      bottom = Math.max(bottom, y + view.pixelHeight);
    }
    const batch = this.compositorFor(ctx);
    return batch.run(ctx, entries.length, (atlas) => {
      for (let i = 0; i < entries.length; i++) {
        const p = entries[i],
          view = p.child.view,
          image = view.sprite;
        if (view.picture) {
          if (!commandMode() || !atlas.paint(i, p.x * ratio, p.y * ratio, view.fill!, view.picture))
            return false;
          continue;
        }
        const source = image?.canvas ?? (view.mounted as OffscreenCanvas);
        if (
          (image && !ready(image)) ||
          !atlas.add(
            i,
            p.x * ratio,
            p.y * ratio,
            source,
            image?.region?.sheet.revision ?? image?.revision ?? view.revision,
            image?.region
          )
        )
          return false;
      }
      return true;
    });
  }

  private release() {
    if (this.hidden) this.realize();
    if (this.deferredReset) {
      this.deferredReset = false;
      const ctx = this.ctx,
        ratio = this.host.PR;
      const entries = this.staging!;
      for (const p of entries) p.child.view.queuedBy = undefined;
      // During the first paint the private destination was already cleared.
      if (this.painted) this.reset(ctx, this.host.config.backgroundColor);
      if (!this.batchCopies(ctx, entries, ratio)) {
        // No callback can transform a private context between these copies.
        const identity = this.owned && !this.escaped && ctx.getTransform?.().isIdentity;
        for (const p of entries)
          p.child.view.blit(ctx, p.x * ratio, p.y * ratio, p.w * ratio, p.h * ratio, undefined, identity);
      }
      return;
    }
    if (!this.reusing) return;
    // Clear removed positions first. The last one can hide earlier children.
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
    this.reusing = false;
    this.applyPending();
  }

  // Exact, opaque copies only. External contexts may be transformed or
  // resized independently, and raw painters can resize a child backing store.
  plainSurface(ctx: CanvasRenderingContext2D) {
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
      !view.alias() &&
      view.opaque &&
      child.config.cache &&
      child.config.direct &&
      child.PR === ratio &&
      view.pixelWidth === p.w * ratio &&
      view.pixelHeight === p.h * ratio
    );
  }

  private deferHidden(placement: Placement, hidden: HiddenFrame) {
    const { child, plain, radians, x, y, w, h } = placement;
    const source = child.view;
    if (
      plain &&
      !radians &&
      source.owned &&
      !source.escaped &&
      w > 0 &&
      h > 0 &&
      source.pixelWidth &&
      source.pixelHeight
    ) {
      const ratio = this.host.PR;
      source.queuedBy = this;
      hidden.hasCopies = true;
      const left = x * ratio,
        top = y * ratio,
        width = w * ratio,
        height = h * ratio;
      hidden.commands.push((ctx, visible) => {
        if (
          visible &&
          (left >= visible.right ||
            top >= visible.bottom ||
            left + width <= visible.left ||
            top + height <= visible.top)
        )
          return;
        source.blit(ctx, left, top, width, height, visible);
      });
      return true;
    }
    this.realize();
    return false;
  }

  deferCopy(placement: Placement) {
    if (this.hidden) return this.deferHidden(placement, this.hidden);
    // On the first plain paste, queue siblings on a private intermediate
    // surface. Let all their atlas writes finish before sampling the pages.
    // A brush command, hook reading pixels or repeated source flushes the
    // same prefix as on later frames. Never defer a caller-owned target.
    if (
      !this.painted &&
      !this.staging?.length &&
      placement.child.view.sprite &&
      this.parent &&
      this.owned &&
      !this.active &&
      !this.escaped &&
      !this.rawOutsidePainter &&
      this.barrier === -1 &&
      this.layers.length === 1 &&
      this.host.config.cache &&
      this.host.config.direct &&
      (this.fresh || (this.mountedContext && this.plainSurface(this.mountedContext)))
    )
      this.deferredReset = true;
    if (this.deferredReset) {
      const { child, plain, radians, w, h } = placement;
      const view = child.view;
      if (
        plain &&
        !radians &&
        view.owned &&
        !view.escaped &&
        !view.hidden?.hasCopies &&
        w > 0 &&
        h > 0 &&
        view.pixelWidth === w * this.host.PR &&
        view.pixelHeight === h * this.host.PR
      ) {
        view.queuedBy = this;
        return true;
      }
      this.release();
      return false;
    }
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
      this.barrier !== -1 ||
      this.rawOutsidePainter ||
      this.layers.length !== 1 ||
      !this.host.config.cache ||
      !this.host.config.direct
    )
      return false;
    if (!this.plainSurface(this.ctx)) return false;
    const ordered = orderedDisjoint(items, items.length - 1);
    if (!ordered && items.length > 256) return false;
    let overlaid = false;
    const ratio = this.host.PR;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      if (
        p.w <= 0 ||
        p.h <= 0 ||
        p.x < 0 ||
        p.y < 0 ||
        p.x + p.w > this.host.config.width ||
        p.y + p.h > this.host.config.height ||
        !this.canReuse(p) ||
        !Number.isInteger(p.x * ratio) ||
        !Number.isInteger(p.y * ratio) ||
        !Number.isInteger(p.w * ratio) ||
        !Number.isInteger(p.h * ratio)
      )
        return false;
      if (ordered && i !== items.length - 1) continue;
      for (let j = 0; j < i; j++) {
        if (!haveOverlay(p, items[j])) continue;
        if (i !== items.length - 1) return false;
        overlaid = true;
        break;
      }
    }
    this.overlaid = overlaid;
    return true;
  }

  // A retained renderer can abandon declarations across several levels.
  // Keep the next explicit commit responsible for rebuilding those links.
  retryComposition() {
    for (const layer of this.layers) layer.dirty = true;
  }

  // Link a logical child to the invoking layer. Never sample its canvas.
  compose(child: RenderNode, props: object) {
    const layer = this.layers[this.layerIndex];
    if (
      !layer ||
      !this.staging ||
      getCurrentRenderElement() !== this.host ||
      child.view.parent !== this.host ||
      child.disposed
    )
      throw Error('compose() requires a live child of the active component');
    if (this.routeSignal?.token) this.unlinkLeaf();
    (layer.surfaces ??= new Set()).add(child);
    const view = child.view;
    if (view.signalProps && !view.initialized) {
      view.signalProps = view.props.initializeProps(props);
      // An input getter may have synchronously initialized the child.
      if (view.layers.length) view.layers[0].dirty = true;
    } else {
      const changes = view.props.patch(props, true);
      if (view.signalProps && changes !== undefined) {
        view.signalProps = view.props.snapshot();
        if (view.layers.length) view.layers[0].dirty = true;
      } else view.invalidate(changes, true);
    }
    if (!view.initialized || view.failed || view.layers.length !== 1 || view.layers[0].dirty) view.paint();
    if (this.host.disposed || child.disposed) return;
    if (!(view.layers[0]?.draw instanceof ComponentRenderer))
      throw Error('compose() requires a ComponentRenderer');
    // A token is valid only for a successfully composed child of this
    // exact layer declaration. No child keeps its siblings alive.
    view.component = view.layers[0];
    view.composedIn = layer.composition ??= {};
    const route = view.routeSignal;
    if (route && !view.component.surfaces && !view.component.sources && !view.component.placements.length) {
      if (
        route.token &&
        (route.inputs !== view.signalProps ||
          route.parent !== this ||
          route.token !== view.composedIn ||
          route.stream !== route.draw.stream ||
          route.target !== route.draw.target)
      )
        route.queue.releaseProgram();
      route.parent = this;
      route.inputs = view.signalProps!;
      route.stream = route.draw.stream;
      route.target = route.draw.target;
      route.token = view.composedIn;
    } else if (route) view.unlinkLeaf();
  }

  // A projected surface belongs to the same tree and frame. Its renderer
  // supplies the hit mapping, so it has no rectangular 2D placement.
  project(child: RenderNode, props: object, slots?: Map<string, Slot>) {
    const layer = this.layers[this.layerIndex];
    if (!(layer?.draw instanceof RootRenderer) || !this.staging)
      throw Error('surface() requires an active RootRenderer');
    (layer.surfaces ??= new Set()).add(child);
    const view = child.view;
    view.render(props, slots);
    // A second projection in the same frame must retain the union of
    // the component's subscriptions, just like two rectangular pastes.
    view.placedAt = this.revision;
    return { canvas: view.canvas, revision: view.revision };
  }

  checkPlacement() {
    if (this.recordingRects || this.packet) this.realize();
    if (!this.staging) throw new Error('paste() must run in a parent painter');
    if (this.layers[this.layerIndex].draw instanceof RootRenderer)
      throw new Error('RootRenderer owns its surface exclusively');
    if (this.layers[this.layerIndex].draw instanceof RegionPainter)
      throw new Error('regions() cannot contain child placements');
  }

  place(placement: Placement) {
    if (!this.staging) throw new Error('paste() must run in a parent painter');
    if (this.routeSignal?.token) this.unlinkLeaf();
    placement.child.view.placedAt = this.revision;
    this.staging.push(placement);
  }

  bindParent(parent: RenderNode) {
    // A previously mounted root bypasses setup() on a cache hit.
    if (this.layers[0]?.draw instanceof RootRenderer)
      throw new Error('RootRenderer requires an exclusive root canvas');
    this.bindState();
    if (this.routeSignal) this.unlinkLeaf();
    if (this.composedIn || this.component) this.composedIn = this.component = undefined;
    this.parent = parent;
  }

  bindState() {
    if (this.host.state === this.state.proxy) return;
    this.state.patch(this.host.state);
    this.host.state = this.state.proxy;
  }

  private setup() {
    const host = this.host;
    if (!this.created) {
      this.bindState();
      this.created = true;
      host.created?.();
      if (host.disposed) return;
    }
    this.sequence = 0;
    const result = host.buildRenderer();
    if (host.disposed) return;
    // A single painter needs neither a temporary painter array nor a map
    // callback. drawLayer still stages a fresh placement list before commit.
    if (typeof result === 'function' || result instanceof ComponentRenderer) {
      if (typeof result !== 'function' && !this.parent)
        throw new Error('ComponentRenderer requires a single child renderer');
      if (this.routeSignal && result instanceof ComponentRenderer) {
        const layer = this.routeSignal;
        layer.draw = result;
        layer.stateReads = this.state;
        layer.propReads = this.props;
        this.placements = layer.placements;
        this.layers = [layer];
        this.initialized = true;
        return;
      }
      const layer: Layer = {
        draw: result,
        buffer: undefined,
        barrier: -1,
        dirty: true,
        placements: this.placements,
        stateReads: this.state,
        propReads: this.props,
      };
      this.layers = [layer];
      this.initialized = true;
      return;
    }
    this.setupLayers(result);
  }

  private setupLayers(result: ReturnType<RenderNode['buildRenderer']>) {
    const host = this.host;
    const painters = Array.isArray(result) ? result : [result];
    this.layers = painters.map((draw) => {
      if (draw instanceof ComponentRenderer && (!this.parent || painters.length !== 1))
        throw new Error('ComponentRenderer requires a single child renderer');
      if (draw instanceof RootRenderer && (this.parent || painters.length !== 1))
        throw new Error('RootRenderer requires an exclusive root canvas');
      if (
        typeof draw !== 'function' &&
        !(draw instanceof ComponentRenderer) &&
        !(draw instanceof RootRenderer) &&
        !(draw instanceof RegionPainter && painters.length === 1)
      )
        throw new TypeError('render() must return a painter or painter array');
      let buffer: Canvas | undefined;
      if (
        painters.length > 1 &&
        (typeof OffscreenCanvas !== 'undefined' || typeof CanvasRenderingContext2D !== 'undefined')
      ) {
        buffer = createSurface(host.config.width, host.config.height, host.PR);
        buffer.addEventListener?.('contextrestored', this);
      }
      return {
        draw,
        buffer,
        barrier: -1,
        dirty: true,
        placements: [],
        stateReads: painters.length === 1 ? this.state : new Reads(),
        propReads: painters.length === 1 ? this.props : new Reads(),
      };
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

  // On first use, share a root's bounded label cache across all new
  // leaves. Unsupported commands materialize the normal private surface.
  private drawFresh(layer: Layer) {
    const cfg = this.host.config;
    if (
      !this.parent ||
      !this.owned ||
      this.escaped ||
      this.rawOutsidePainter ||
      !cfg.cache ||
      !cfg.direct ||
      cfg.backgroundColor ||
      this.layers.length !== 1 ||
      typeof layer.draw !== 'function' ||
      (!this.batch && (!this.pixelWidth || !this.pixelHeight)) ||
      typeof OffscreenCanvas !== 'function'
    )
      return false;
    let large = false;
    if (!this.batch) {
      if (this.painted) return false;
      const root = this.root();
      if (!root.host.config.cache || !root.host.config.direct) return false;
      if (this.pixelWidth * this.pixelHeight > 16384) {
        if (!cfg.alpha) return false;
        large = true;
        if (canRecord(true)) {
          this.recordingRects = this.rectangles ??= new Rectangles();
          this.recordingRects.reset();
          this.recordingRects.canErase = true;
        }
      } else {
        // Drop the temporary index after mounting so initial pictures
        // cannot evict the working set of later frames.
        if (root.mounting === undefined) root.mounting = Sprites.mount(!root.painted) ?? null;
        if (!root.mounting) return false;
        this.batch = root.mounting;
      }
    }
    this.fresh = true;
    try {
      // Large private containers used to enter through drawSurface. Keep
      // the unbound invocation and its path / rectangle recording semantics.
      if (large) {
        const painter = layer.draw;
        painter(this.host.brush);
      } else layer.draw(this.host.brush);
      // Only seal at painter completion. Mid-paint reads flush the prefix.
      if (this.recordingRects) this.finishRects(true);
      if (this.deferredReset) {
        if (this.sealStrip()) return true;
        this.release();
      }
      if (this.fill && !this.sprite && !this.picture && this.batch) {
        this.picture = this.commands?.get(this.fill, emptyLabel, !cfg.alpha);
        if (!this.picture) this.sprite = this.batch.get(this.fill, emptyLabel, !this.mounted, !cfg.alpha);
        if ((this.picture || this.sprite) && this.fill.radius !== null) this.untraced = this.fill;
      }
      if (!this.sprite && !this.picture && !this.packet) {
        this.realize();
        // An empty opaque component must still materialize its black backing.
        if (!cfg.alpha) this.ensureContext();
      } else if (!cfg.alpha) this.opaque = true;
      return true;
    } catch (error) {
      this.sprite = this.picture = this.fill = undefined;
      throw error;
    } finally {
      this.fresh = false;
      if (this.recordingRects) this.recordingRects = undefined;
      this.batch = undefined;
      this.mountedContext?.restore();
    }
  }

  get recording() {
    return !!this.hidden && !!this.staging && getCurrentRenderElement() === this.host;
  }

  record(command: Command, path?: Command) {
    if (!this.recording) {
      command(this.brushContext());
      return;
    }
    this.barrier = Math.max(this.barrier, this.staging!.length);
    this.hidden!.commands.push(command);
    // The current path survives a clear and a save/restore. Keep the latest
    // one even when a newer hidden frame replaces all earlier pixels.
    if (path) this.untraced = path;
  }

  // A label's width is observable synchronously, including while hidden.
  measureLabel(label: Label) {
    if (!this.recording || typeof OffscreenCanvas !== 'function') return;
    const root = this.root();
    const ctx = (root.measuring ??= context(new OffscreenCanvas(1, 1), true));
    ctx.save();
    try {
      ctx.font = label.font;
      ctx.textAlign = label.align;
      ctx.textBaseline = label.baseline;
      return ctx.measureText(label.value).width;
    } finally {
      ctx.restore();
    }
  }

  // Bounding boxes are only a proof of clipping on an untransformed,
  // ordinary source-over destination. Check actual backing extents too.
  clippedBounds(x: number, y: number, w: number, h: number) {
    const { width, height } = this.host.config;
    if (!(x >= width || y >= height || x + w <= 0 || y + h <= 0)) return false;
    const pr = this.host.PR;
    if (
      !(
        w > 0 &&
        h > 0 &&
        Number.isFinite(x * pr) &&
        Number.isFinite(y * pr) &&
        Number.isFinite(w * pr) &&
        Number.isFinite(h * pr)
      )
    )
      return false;
    if (
      !(
        x * pr >= this.pixelWidth ||
        y * pr >= this.pixelHeight ||
        x * pr + w * pr <= 0 ||
        y * pr + h * pr <= 0
      )
    )
      return false;
    return true;
  }

  outside(x: number, y: number, w: number, h: number) {
    if (!this.clippedBounds(x, y, w, h)) return false;
    if (this.recording) return true;
    // Private canvases remain under Motmot's control until a raw context
    // escapes. A supplied surface can be transformed even between pastes.
    return (
      (this.owned && !this.escaped && !this.rawOutsidePainter && this.barrier !== Infinity) ||
      this.plainSurface(this.ctx)
    );
  }

  skipCopy(placement: Placement) {
    if (this.reusing || this.deferredReset) this.release();
    this.place(placement);
  }

  private drawHidden(layer: Layer) {
    if (
      !this.parent ||
      !this.owned ||
      this.escaped ||
      this.rawOutsidePainter ||
      this.layers.length !== 1 ||
      typeof layer.draw !== 'function' ||
      !this.pixelWidth ||
      !this.pixelHeight
    )
      return false;
    this.retained = undefined;
    this.hidden = new HiddenFrame(this.host.config.backgroundColor);
    this.fresh = true;
    this.mountedContext?.save();
    try {
      layer.draw(this.host.brush);
      return true;
    } catch (error) {
      this.dropHidden();
      throw error;
    } finally {
      this.fresh = false;
      this.mountedContext?.restore();
    }
  }

  private drawLayer(layer: Layer, index: number, hidden: boolean, initial = false) {
    const painter = layer.draw;
    const component = painter instanceof ComponentRenderer;
    // Setup constructs an empty layer. No previous reads, subscriptions,
    // or GPU resources need clearing until we repaint or retry a failure.
    if (!component) {
      if (!initial) {
        this.dropHidden();
        this.packet = this.fill = this.picture = this.sprite = undefined;
        // A deferred repaint may fail before its first write. Transfer the
        // committed pixels before starting it, exactly like a backed layer.
        if (this.strip) this.realizeStrip(this.strip);
      }
      if (layer.buffer) {
        this.active = layer.buffer;
        // Track actual paints separately from dirty. A signal written during
        // this paint may already have invalidated the next frame.
        layer.changed = true;
      }
      this.barrier = -1;
    }
    // A child can have different dependencies at each placement. Keep
    // the union for this composition, including cached earlier copies.
    const parent = this.parent?.view;
    this.repeating =
      !!parent?.staging &&
      (parent.repeating ||
        this.placedAt === parent.revision ||
        (parent.layers.length > 1 &&
          parent.layers.some(
            (other, i) => i !== parent.layerIndex && other.placements.some((p) => p.child === this.host)
          )));
    const positions: Placement[] = component && !layer.placements.length ? layer.placements : [];
    this.staging = positions;
    this.layerIndex = index;
    this.sequence = 0;
    if (!initial && !this.repeating) {
      layer.propReads.clear();
      layer.stateReads.clear();
      this.unsubscribe(layer);
    }
    // Record into the live dependency set so a write after a read in this
    // branch schedules a follow-up frame.
    this.props.collect(layer.propReads);
    this.state.collect(layer.stateReads);
    layer.dirty = false;
    try {
      if (!initial) {
        layer.surfaces?.clear();
        layer.composition = undefined;
      }
      if (component) painter.draw();
      else this.drawSurface(layer, painter, positions, hidden);
      // A cached patch references its old nested placements. Release those
      // children even if the next layout never takes another direct route.
      if (layer.placements.length) this.previousPatch = undefined;
      layer.placements = positions;
      if (!component) {
        if (layer.order && !layer.order.rebind(positions, this.barrier)) layer.order = undefined;
        layer.barrier = this.barrier;
      }
    } catch (error) {
      this.packet = this.fill = this.picture = this.sprite = undefined;
      this.retained = undefined;
      layer.dirty = true;
      throw error;
    } finally {
      this.repeating = false;
      this.props.collect();
      this.state.collect();
      this.staging = undefined;
      this.layerIndex = -1;
      if (!component) {
        if (this.reusing || this.deferredReset) for (const p of positions) p.child.view.queuedBy = undefined;
        this.reusing = this.deferredReset = false;
        if (layer.buffer) {
          this.active = undefined;
          this.layerContext = undefined;
          this.layerBoxes = undefined;
        }
      }
    }
  }

  private drawRegion(ctx: CanvasRenderingContext2D, layer: Layer, painter: RegionPainter) {
    const config = this.host.config;
    // Never reuse partially written pixels after an exception.
    const previous = this.rawOutsidePainter ? undefined : layer.frame;
    layer.frame = undefined;
    const frame = painter.composite(
      ctx,
      this.host.PR,
      config.backgroundColor,
      () => this.reset(ctx, config.backgroundColor),
      config.cache ? previous : undefined
    );
    if (config.cache && !this.rawOutsidePainter) layer.frame = frame;
  }

  // Retained component updates never need the Canvas surface machinery.
  private drawSurface(
    layer: Layer,
    painter: Painter | RootRenderer | RegionPainter,
    positions: Placement[],
    hidden: boolean
  ) {
    if (painter instanceof RootRenderer) {
      painter.draw(this.surface());
    } else if (layer.buffer && typeof painter === 'function') {
      this.drawBuffered(layer, painter);
    } else if (!(hidden && this.drawHidden(layer)) && (this.mounted || !this.drawFresh(layer))) {
      const ctx = this.ctx;
      saved(ctx, () => {
        if (painter instanceof RegionPainter) return this.drawRegion(ctx, layer, painter);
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
        } else if (layer.buffer || this.layers.length === 1) {
          // A plain parent can stage its copies without a second full-size
          // canvas. A brush, raw access or repeated source flushes the prefix.
          this.deferredReset =
            !layer.buffer &&
            this.painted &&
            layer.placements.length > 0 &&
            layer.barrier === -1 &&
            !this.rawOutsidePainter &&
            !this.escaped &&
            this.plainSurface(ctx);
          if (!this.deferredReset) this.reset(ctx, layer.buffer ? undefined : backgroundColor);
        }
        // Erases are transparent writes only on a freshly cleared destination.
        if (
          (!this.parent || (!this.batch && this.pixelWidth * this.pixelHeight > 16384)) &&
          canRecord(this.owned || !!this.gpu) &&
          !this.escaped &&
          !this.rawOutsidePainter &&
          !this.active &&
          !this.reusing &&
          !this.deferredReset &&
          this.layers.length === 1 &&
          typeof OffscreenCanvas === 'function' &&
          !this.alias() &&
          this.plainSurface(ctx)
        ) {
          this.recordingRects = this.rectangles ??= new Rectangles();
          this.recordingRects.reset();
          this.recordingRects.canErase = !backgroundColor;
        }
        try {
          painter(this.host.brush);
          if (this.recordingRects) this.finishRects(true);
          if (this.commands && this.batch && this.fill && !this.sprite && !this.picture) {
            this.picture = this.commands.get(this.fill, emptyLabel, !this.host.config.alpha);
            if (this.picture && this.fill.radius !== null) this.untraced = this.fill;
          }
        } finally {
          this.recordingRects = undefined;
        }
        if (this.reusing && positions.length === this.placements.length) {
          this.reusing = false;
          this.applyPending();
          this.retained = previous;
        } else {
          if (this.hidden || this.deferredReset || this.reusing) this.release();
          if (this.retainable(positions))
            this.retained = { ratio: this.host.PR, background: backgroundColor };
        }
      });
    }
  }

  private beginLayer(layer: Layer) {
    // A layer owns one context. Reacquiring it for every brush command can
    // dominate a dense redraw. Keep it scoped to this painter, including
    // calls from a nested child that sample its parent.
    const buffer = layer.buffer!;
    const ctx = (this.layerContext = layer.ctx ??= context(buffer, true));
    ctx.save();
    ctx.clearRect(0, 0, buffer.width, buffer.height);
    return ctx;
  }

  private drawBuffered(layer: Layer, painter: Painter) {
    const buffer = layer.buffer!;
    try {
      // Don't probe known bitmap painters on a fully invalidated frame.
      // The first partial update can promote a newly solid layer again.
      if (
        (!this.painted || ((this.gpu || layerMode() !== 'auto') && (layer.boxes || !this.denseLayers))) &&
        this.canComposeLayers() &&
        buffer.width <= 8192 &&
        buffer.height <= 8192
      ) {
        const list = (this.layerBoxes =
          layer.boxes ?? this.spareBoxes ?? new Rectangles(buffer.width, buffer.height));
        this.spareBoxes = undefined;
        list.reset();
        list.canErase = false;
      } else this.beginLayer(layer);
      layer.boxes = undefined;
      layer.pendingRaster = false;
      painter(this.host.brush);
      if (this.layerBoxes) {
        // A brush barrier replays the prefix synchronously in realize().
        layer.boxes = this.layerBoxes;
        this.layerBoxes = undefined;
        layer.pendingRaster = true;
      }
    } finally {
      this.layerContext?.restore();
    }
  }

  private canComposeLayers() {
    return (
      !this.parent &&
      !this.escaped &&
      !this.alias() &&
      !this.rawOutsidePainter &&
      this.host.config.cache &&
      typeof OffscreenCanvas === 'function' &&
      layerMode() !== 'canvas' &&
      (layerMode() !== 'auto' || this.layers.length >= 4 || !!this.gpu)
    );
  }

  private copyLayers(ctx: CanvasRenderingContext2D, background?: string) {
    saved(ctx, () => {
      this.reset(ctx, background);
      for (const layer of this.layers) {
        if (layer.boxes && this.gpu && !this.escaped) layer.boxes.replay(ctx);
        else if (layer.buffer) ctx.drawImage(layerBitmap(layer), 0, 0);
      }
    });
    this.syncLayers = undefined;
  }

  private compositeLayers() {
    const ctx = this.ctx;
    const background = this.host.config.backgroundColor;
    let composed = false;
    const canFreeze =
      this.gpu ||
      layerMode() !== 'auto' ||
      (!this.layers[0].changed && !this.layers[1]?.changed && !this.layers[2]?.changed);
    // No previous pixels can be reused on mount. A full bitmap redraw
    // likewise needs one presentation, not a shader and N texture uploads.
    if (
      this.painted &&
      canFreeze &&
      (!this.denseLayers || this.layers.some((layer) => layer.boxes)) &&
      this.layerCompatible &&
      this.canComposeLayers() &&
      this.plainSurface(ctx)
    ) {
      if (this.layerStack?.changedMode) this.discardStack();
      const stack = (this.layerStack ??= new LayerStack(this.surface(), this.gpu));
      composed = stack.composite(ctx, this.layers, background, this.opaque);
      if (composed && this.gpu) {
        this.syncLayers = true;
        this.layerBackground = background;
      }
    } else this.discardStack();
    if (!composed) this.copyLayers(ctx, background);
    for (const layer of this.layers) layer.changed = false;
  }

  // An independent retained leaf has no placements, surfaces or subscriptions
  // to rebuild. Still stage it with live input tracking: its callback can start
  // composing children, subscribe to a sibling, or write after reading state.
  private drawLeaf(layer: Layer) {
    this.staging = layer.placements;
    this.layerIndex = this.sequence = 0;
    const trackInputs = !this.signalProps;
    if (trackInputs) {
      this.props.restart();
      this.state.restart();
    }
    layer.dirty = false;
    try {
      (layer.draw as ComponentRenderer).draw();
    } finally {
      if (trackInputs) {
        this.props.collect();
        this.state.collect();
      }
      this.staging = undefined;
      this.layerIndex = -1;
    }
  }

  private unlinkLeaf() {
    const route = this.routeSignal;
    if (route) {
      route.queue.releaseProgram();
      route.parent = route.token = undefined;
    }
  }

  // Keep the live owner and active declaration scope even on the direct path.
  // A callback may create a child, acquire a foreign dependency or throw.
  private static refreshLeaf(host: RenderNode, route: LeafRoute, pass: EffectPass | undefined, index: number) {
    const layer: Layer = route;
    const view = route.view;
    if (
      !route.token ||
      host.beforeRender ||
      view.drawing ||
      view.failed ||
      view.stale ||
      view.mounted ||
      view.pending ||
      view.queuedBy ||
      view.replayRequired
    )
      return View.refreshComponent(host);
    if (!layer.dirty) return;
    view.drawing = true;
    view.revision++;
    try {
      const stream = route.stream;
      if (stream?.changes && !stream.active) {
        // Execute the compiled inputs and transform directly into this
        // transaction. A declaration can still add a child before it exits.
        stream.changes.push(route.target!);
        stream.active = host;
        view.staging = layer.placements;
        view.sequence = view.layerIndex = 0;
        layer.dirty = false;
        try {
          if (pass && !('updated' in host)) route.run(route.inputs, pass, index, route.target);
          else route.run(route.inputs);
        } finally {
          stream.active = undefined;
          if (stream.finishActive) View.finishDeclaration(stream);
          view.staging = undefined;
          view.layerIndex = -1;
        }
      } else view.drawLeaf(layer);
      if (host.disposed) return;
      if (layer.surfaces || layer.sources || layer.placements.length) view.unlinkLeaf();
      if (view.replayRequired) {
        layer.dirty = true;
      } else {
        host.updated?.();
        if (view.mountedContext) view.checkContext();
      }
    } catch (error) {
      view.failed = layer.dirty = true;
      throw error;
    } finally {
      if (view.replayRequired) view.replayRequired = false;
      view.drawing = false;
    }
  }

  // Reuse the single-layer commit for both retained components and a
  // previously painted private leaf. Keep dependency tracking in drawLayer.
  // A painter can begin composing children or escape to Canvas at any time.
  private static refreshComponent(host: RenderNode) {
    const view = host.view;
    if (host.disposed) return;
    const layer = view.component ?? (view.batch && view.layers[0]);
    if (
      !layer ||
      !view.painted ||
      view.failed ||
      view.drawing ||
      view.pending ||
      view.stale ||
      view.mounted ||
      view.queuedBy ||
      view.replayRequired
    )
      return view.paint();
    if (!layer.dirty) return;
    view.drawing = true;
    try {
      view.directCount = 0;
      view.revision++;
      host.beforeRender?.();
      if (host.disposed) return;
      if (
        view.component &&
        !layer.placements.length &&
        !layer.surfaces &&
        !layer.sources &&
        !view.parent?.view.staging
      )
        view.drawLeaf(layer);
      else view.drawLayer(layer, 0, false);
      if (view.replayRequired) {
        layer.dirty = true;
        view.retained = undefined;
        return;
      }
      view.placements = layer.placements;
      if (!host.disposed) host.updated?.();
      if (view.mountedContext) view.checkContext();
    } catch (error) {
      view.failed = layer.dirty = true;
      view.retained = undefined;
      throw error;
    } finally {
      if (view.replayRequired) view.replayRequired = false;
      view.drawing = false;
    }
  }

  paint(hidden = false) {
    if (this.host.disposed) return;
    this.queuedBy?.release();
    if (this.drawing) throw new Error('Recursive render for the same element');
    this.drawing = true;
    this.failed = false;
    try {
      withOwner(this.host, () => {
        const initial = !this.initialized;
        if (initial) {
          this.setup();
          if (this.host.disposed) return;
        }
        this.directCount = 0;
        const before = this.revision;
        if (this.gpu) this.gpu.drawn = false;
        const leaves = this.queue?.entries && this.takeLeaves();
        const logical = this.pending && this.commitDirect();
        if (this.gpu && before !== this.revision && !this.gpu.drawn) this.device!.present();
        if (this.stale) {
          this.retained = undefined;
          this.stale = false;
          for (const layer of this.layers) layer.dirty = true;
        }
        const single = this.layers.length === 1 ? this.layers[0] : undefined;
        const edits = this.edits;
        if (edits) {
          this.edits = undefined;
          if (this.group && single && !single.dirty && !logical && !leaves && !initial) {
            // Signal writes can arrive in any order. Preserve the callback
            // order of a full frame, even for disjoint drawings.
            const all = this.orderedPictures!;
            const ordered =
              edits.size === all.length
                ? all
                : edits.size * 8 >= all.length
                ? all.filter((item) => edits.has(item))
                : Array.from(edits).sort((a, b) => a.order - b.order);
            if (
              !this.escaped &&
              !this.alias() &&
              this.plainSurface(this.ctx) &&
              this.submitPictures(ordered, true)
            ) {
              this.directCount = edits.size;
              this.revision++;
              if (this.gpu && !this.gpu.drawn) this.device!.present();
              return;
            }
            if (this.host.disposed) return;
            single.dirty = true;
          }
        }
        if (
          !initial &&
          !leaves &&
          !logical &&
          !(single ? single.dirty : this.layers.some((layer) => layer.dirty))
        )
          return;
        this.orderedPictures = this.group = undefined;
        this.revision++;
        if (this.gpu) {
          if (this.journal?.size) this.syncRoot();
          this.gpu.drawn = false;
        }
        if (this.mask) this.mask = undefined;
        this.host.beforeRender?.();
        // beforeRender may have read the last published pixels.
        if (this.complete) this.complete = undefined;
        if (this.host.disposed) return;
        if (leaves || logical) {
          try {
            (this.layers[0].draw as RootRenderer).refresh!(this.surface(), () => {
              if (leaves) View.dispatchLeaves(leaves);
              else forOwners(logical!, (item) => item.host, View.refreshComponent);
            });
          } catch (error) {
            if (leaves) for (const route of leaves) route.view.bubble();
            else for (const view of logical!) view.bubble();
            throw error;
          }
        } else if (single) {
          this.drawLayer(single, 0, hidden, initial);
        } else {
          if (this.layers[0]?.buffer) this.denseLayers = initial || this.layers.every((layer) => layer.dirty);
          for (let i = 0; i < this.layers.length; i++) {
            const layer = this.layers[i];
            if (layer.dirty) this.drawLayer(layer, i, hidden);
          }
        }
        if (this.host.disposed) return;
        if (this.replayRequired) {
          // This speculative pass sampled a different surface. Only the
          // ordered retry may publish placements and completion hooks.
          for (const layer of this.layers) layer.dirty = true;
          this.retained = undefined;
          return;
        }
        if (this.layers[0]?.buffer) this.compositeLayers();
        if (this.gpu && !this.gpu.drawn) this.device!.present();
        this.placements = single ? single.placements : this.layers.flatMap((layer) => layer.placements);
        const first = !this.painted;
        this.painted = true;
        const hook = first ? this.host.rendered : this.host.updated;
        if (hook) {
          hook.call(this.host);
          // A completion hook may write through an older retained 2D reference.
          if (this.gpu && this.escaped && !this.host.disposed) this.device!.present();
        }
      });
      this.checkContext();
    } catch (error) {
      // Also covers hooks and compositing. A failed frame may have changed
      // its input dependencies or only partially updated cached pixels.
      if (this.syncLayers && !this.gpu!.gl.isContextLost()) this.syncRoot();
      this.failed = true;
      this.retained = undefined;
      for (const layer of this.layers) {
        layer.dirty = true;
        layer.frame = undefined;
      }
      throw error;
    } finally {
      if (this.replayRequired) this.replayRequired = false;
      if (!this.parent) this.mounting = undefined;
      this.drawing = false;
    }
  }

  refresh() {
    if (this.initialized && !this.parent?.view.drawing) this.bubble().paint();
  }
  dispose() {
    this.queuedBy?.release();
    this.dropHidden();
    this.measuring = undefined;
    this.detach();
    this.fill = this.picture = this.sprite = this.pool = this.batch = this.untraced = undefined;
    this.frameQueue?.stop();
    if (this.routeSignal) this.unlinkLeaf();
    if (this.queue) {
      this.queue.releaseProgram();
      this.queue.entries = undefined;
    }
    this.routeSignal = this.queue = undefined;
    this.pending = this.signalProps = undefined;
    this.composedIn = this.component = undefined;
    this.parent = undefined;
    for (const layer of this.layers) {
      layer.buffer?.removeEventListener?.('contextrestored', this);
      this.unsubscribe(layer);
    }
    if (this.readers) for (const layer of this.readers.keys()) layer.sources?.delete(this);
    this.readers = undefined;
    this.layers = emptyLayers;
    this.placements = [];
    this.slots.clear();
  }
}
