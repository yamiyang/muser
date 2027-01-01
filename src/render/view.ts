import { Presentation } from './presentation';
import { Batch2D, Rectangles, directMode, canRecord, commandMode, mayBatch, uploadBudget } from './webgl';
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
import { getCurrentRenderElement, withOwner } from '../store/global';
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
interface Layer {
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
  buffer?: Canvas;
  dirty: boolean;
}

const emptyLayers: Layer[] = [];
export class View {
  readonly props = new Inputs();
  readonly state = new Inputs(this);
  /** @internal Notifications from the stable state proxy. */
  inputChanged(keys: Changes) {
    if ((this.initialized || this.readers?.size) && !this.host.disposed) reportFailure(this.schedule(keys));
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
  private declare composedIn?: object;
  private declare component?: Layer;
  directCount = 0;
  private initialized = false;
  private created = false;
  private painted = false;
  private failed = false;
  private placedAt = -1;
  private repeating = false;
  private drawing = false;
  private slots = emptySlots;
  private staging?: Placement[];
  private layerIndex = -1;
  private sequence = 0;
  private declare active?: Canvas;
  private declare retained?: { ratio: number; background?: string };
  // Only the final placement can overlap a retained, otherwise disjoint layout.
  private declare overlaid?: boolean;
  private reusing = false;
  private deferredReset = false;
  private owned = false;
  private opaque = false;
  // These are populated for most freshly mounted leaves. Give them
  // stable slots instead of growing each instance during a traversal.
  private queuedBy?: View;
  revision = 0;
  private declare compositor?: Batch2D;
  private declare gpu?: Presentation;
  private declare device?: Batch2D;
  private declare complete?: Rectangles;
  private declare journal?: Map<View | Picture, RecoveryPatch>;
  private declare group?: PictureGroup;
  private declare orderedPictures?: Picture[];
  private declare edits?: Set<Picture>;

  // The shadow already contains all earlier Canvas operations. Retain only
  // the most recent absolute replacement per exposed, stationary child.
  // Never ask a user painter to repeat itself, even after GL context loss.
  private syncRoot() {
    const ctx = this.gpu?.ctx;
    if (!ctx) return;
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
    return this.recordingRects ?? (this.staging ? this.packet : undefined);
  }
  get canRecordPath() {
    return !!this.boxStream || (this.canBeginPacket() && !this.recording);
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
    if (this.active) return context(this.active, true);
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
          this.syncRoot();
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
      this.opaque = !(ctx.getContextAttributes?.().alpha ?? this.host.config.alpha);
      this.mountedContext = ctx;
      (this.gpu?.ctx.canvas ?? this.mounted!).addEventListener?.('contextrestored', this);
    }
    return this.mountedContext;
  }
  // A restored 2D context has an empty backing store, even if none of
  // the painter's state or props changed during the outage.
  handleEvent(event: Event) {
    if (event.target !== (this.gpu?.ctx.canvas ?? this.mounted) || this.host.disposed || !this.initialized)
      return;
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

  private detach() {
    this.orderedPictures = this.group = this.edits = undefined;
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
      if (layer.buffer) resize(layer.buffer, width, height, this.host.PR);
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
    const queue = (this.pending ??= []);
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
    if (root.drawing && !root.staging) {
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

  // Unrelated logical descendants can update their retained objects directly.
  // If a parent is also dirty it may remove, move or replace these children,
  // so defer to the ordinary top-down declarations in that case.
  private independent(pending: View[]) {
    if (this.layers[0].dirty || this.host.beforeRender || this.stale) return false;
    // A composition token identifies one particular parent declaration.
    // Bind and disposal clear it. Validate an identical route just once
    // for consecutive siblings, without caching across commits.
    let verified: object | undefined;
    for (const item of pending) {
      if (verified && verified === item.composedIn) continue;
      let node = item;
      while (node !== this) {
        const parent = node.parent?.view;
        if (!parent || !node.composedIn || node.composedIn !== parent.layers[0]?.composition) return false;
        if (node.composedIn === verified) break;
        if (parent.layers[0].dirty || parent.host.beforeRender || parent.host.disposed) return false;
        node = parent;
      }
      verified = item.composedIn;
    }
    return true;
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
      if (this.layers[0].draw.refresh && this.independent(pending)) return pending;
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
    if (!this.drawing && !this.pending && !this.stale && !this.layers.some((layer) => layer.dirty)) return;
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
    (layer.surfaces ??= new Set()).add(child);
    const view = child.view;
    view.invalidate(view.props.patch(props, true), true);
    if (!view.initialized || view.failed || view.layers.length !== 1 || view.layers[0].dirty) view.paint();
    if (this.host.disposed || child.disposed) return;
    if (!(view.layers[0]?.draw instanceof ComponentRenderer))
      throw Error('compose() requires a ComponentRenderer');
    // A token is valid only for a successfully composed child of this
    // exact layer declaration. No child keeps its siblings alive.
    view.component = view.layers[0];
    view.composedIn = layer.composition ??= {};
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
    placement.child.view.placedAt = this.revision;
    this.staging.push(placement);
  }

  bindParent(parent: RenderNode) {
    // A previously mounted root bypasses setup() on a cache hit.
    if (this.layers[0]?.draw instanceof RootRenderer)
      throw new Error('RootRenderer requires an exclusive root canvas');
    this.bindState();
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
    const first = initial && !component;
    if (!component) {
      if (!first) {
        this.dropHidden();
        this.packet = this.fill = this.picture = this.sprite = undefined;
        // A deferred repaint may fail before its first write. Transfer the
        // committed pixels before starting it, exactly like a backed layer.
        if (this.strip) this.realizeStrip(this.strip);
      }
      if (layer.buffer) this.active = layer.buffer;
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
    if (!first && !this.repeating) {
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
      if (!first) {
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
        if (!first) layer.order = undefined;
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
        if (layer.buffer) this.active = undefined;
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
      view.drawLayer(layer, 0, false);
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
          if (this.group && single && !single.dirty && !logical && !initial) {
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
        if (!initial && !logical && !(single ? single.dirty : this.layers.some((layer) => layer.dirty)))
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
        if (logical) {
          try {
            (this.layers[0].draw as RootRenderer).refresh!(this.surface(), () => {
              for (const view of logical) withOwner(view.host, View.refreshComponent);
            });
          } catch (error) {
            for (const view of logical) view.bubble();
            throw error;
          }
        } else if (single) {
          this.drawLayer(single, 0, hidden, initial);
        } else {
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
        // Composite all cached layers in declaration order, even after a partial update.
        if (this.layers[0]?.buffer) {
          const ctx = this.ctx;
          saved(ctx, () => {
            this.reset(ctx, this.host.config.backgroundColor);
            for (const { buffer } of this.layers) if (buffer) ctx.drawImage(buffer, 0, 0);
          });
        }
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
    this.pending = undefined;
    this.composedIn = this.component = undefined;
    this.parent = undefined;
    for (const layer of this.layers) this.unsubscribe(layer);
    if (this.readers) for (const layer of this.readers.keys()) layer.sources?.delete(this);
    this.readers = undefined;
    this.layers = emptyLayers;
    this.placements = [];
    this.slots.clear();
  }
}
