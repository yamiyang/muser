import type { ComponentRenderer, RootRenderer } from './root';
import type { Placement } from './renderTree';
import type { RegionPainter } from './regions';
import { createBrush, Brush } from '../brush';
import { Factory, factory } from '../children';
import { connect, Events, Listener } from '../events';
import { checkSize } from '../surface';
import { observeCanvasSize } from '../viewport';
import { View } from './view';
import { Motion } from './frames';
import { Canvas, Dispose, ElementConfig, Painter, Values } from '../types';

// Cleanup hooks may throw any value. Finish releasing resources before
// reporting the first failure to the caller of destroy().
export function disposeAll(tasks: Dispose[]) {
  let failed = false;
  let first: unknown;
  for (const task of tasks) {
    try {
      task();
    } catch (error) {
      if (!failed) first = error;
      failed = true;
    }
  }
  if (failed) throw first;
}

/** Renderer packages register their setup context by declaration merging. */
export interface RenderContexts {}

export type Renderer = Painter | Painter[] | RegionPainter | RootRenderer | ComponentRenderer;

/**
 * Physical owner of a View. Native surfaces supply a renderer directly.
 * A logical component can share a node with other components, so this
 * class knows nothing about a component's setup, signals or lifetime.
 */
export abstract class RenderNode<P extends object = object> {
  readonly view: View = new View(this);
  private declare eventBus?: Events;
  get events() {
    return (this.eventBus ??= new Events());
  }
  readonly props = this.view.props.proxy as P;
  // Native hosts start on the tracked storage. Class adapters may provide an
  // initial snapshot, which View imports exactly once at the first binding.
  state: Values = this.view.state.proxy;
  get data() {
    return this.state;
  }
  readonly childMap: Record<string, RenderNode> = Object.create(null);
  private declare factories?: Record<string, Factory<Values>>;
  get childs(): Record<string, Factory<Values>> {
    return (this.factories ??= new Proxy<Record<string, Factory<Values>>>(Object.create(null), {
      get: (_, key: string) => {
        const child = this.childMap[key] ?? Reflect.get(this, key);
        if (!(child instanceof RenderNode)) throw new Error('Unknown child: ' + key);
        const make = factory(this, child);
        this.childMap[key] = child;
        return make;
      },
    }));
  }
  readonly config: ElementConfig & {
    width: number;
    height: number;
    alpha: boolean;
    cache: boolean;
    direct: boolean;
    pixelRatio: number;
  };
  private tools?: Brush;
  get brush() {
    return (this.tools ??= createBrush(this));
  }
  disposed = false;
  private declare disconnect?: () => void;
  private declare animation?: Motion;
  private get motion() {
    return (this.animation ??= new Motion(
      () => this.state,
      (patch) => this.setState(patch)
    ));
  }

  constructor(config: ElementConfig = {}, surface = true) {
    const { canvas } = config;
    const scale = config.pixelRatio ?? globalThis.devicePixelRatio ?? 1;
    const provided = typeof canvas === 'object' ? canvas : undefined;
    this.config = {
      ...config,
      width: config.width ?? (provided?.width ?? 0) / scale,
      height: config.height ?? (provided?.height ?? 0) / scale,
      alpha: config.alpha ?? false,
      cache: config.cache ?? true,
      direct: config.direct ?? true,
      pixelRatio: scale,
    };
    if (!surface) return;
    if (typeof canvas !== 'string') {
      this.view.attach(provided);
      if (provided || typeof OffscreenCanvas !== 'function') this.disconnect = this.connectCanvas();
    }
  }

  abstract buildRenderer(): Renderer;

  // A mixed tree can expose a native host to legacy placement callbacks.
  // Core setup dispatches through buildRenderer(), never through this bridge.
  render(_host: this | RenderContexts[keyof RenderContexts]): Renderer {
    return this.buildRenderer();
  }
  created?(): void;
  beforeRender?(): void;
  rendered?(): void;
  updated?(): void;
  destroyed?(): void;

  /** Physical composition, for popup anchors, local hit testing and focus traversal. */
  get renderParent(): RenderNode | undefined {
    return this.view.parent;
  }
  get placedChildren(): readonly Readonly<Placement>[] {
    return this.view.placements;
  }
  /** Retire absent keyed layers even if another child's cleanup throws. */
  retainChildren(keys: ReadonlySet<string>) {
    const release: Dispose[] = [];
    for (const key of Object.keys(this.childMap)) {
      if (keys.has(key)) continue;
      const child = this.childMap[key];
      delete this.childMap[key];
      release.push(() => child.destroy());
    }
    disposeAll(release);
  }

  /** The mounted DOM event target, unchanged while a painter uses a buffer. */
  get domCanvas(): HTMLCanvasElement | undefined {
    return this.view.domCanvas;
  }
  get canvas() {
    this.view.expose();
    return this.view.canvas;
  }
  get context() {
    this.view.expose();
    return this.view.ctx;
  }
  get PR() {
    return this.config.pixelRatio;
  }
  private connectCanvas() {
    const disconnect = connect(this);
    const canvas = this.domCanvas;
    if (!canvas || !this.config.autoResize) return disconnect;
    const stop = observeCanvasSize(canvas, (width, height, ratio) => {
      if (!this.disposed) this.onCanvasResize(width, height, ratio);
    });
    return () => {
      stop();
      disconnect();
    };
  }
  protected onCanvasResize(width: number, height: number, ratio: number) {
    this.resize(width, height, ratio);
  }
  attach(canvas: Canvas) {
    this.disconnect?.();
    this.view.attach(canvas);
    this.disconnect = this.connectCanvas();
  }
  init(props: P) {
    if (this.disposed) throw new Error('Cannot render a destroyed element');
    this.view.render(props ?? {});
  }
  /** Whether a state update can bypass parent paints in the current composition. */
  canRenderDirect(): boolean {
    return this.view.canRenderDirect();
  }
  setState(patch: Values) {
    return this.view.update(patch);
  }
  smoothState(target: Values, duration: number) {
    if (this.disposed) return () => {};
    return this.motion.start(target, duration);
  }
  infiniteState(steps: Values) {
    if (this.disposed) return () => {};
    return this.motion.start(steps);
  }
  slot(name = 'default') {
    this.view.slot(name);
  }
  addEventListener(name: string, listener: Listener) {
    return this.events.on(name, listener);
  }
  changeCursor(cursor: string) {
    let root: RenderNode = this;
    while (root.view.parent) root = root.view.parent;
    const canvas = root.domCanvas;
    if (canvas) canvas.style.cursor = cursor;
  }
  /** Logical size and optional backing resolution. Resize all inherited
   * surfaces before repainting so a frame cannot mix old and new scales. */
  resize(width: number, height: number, pixelRatio = this.PR) {
    if (this.config.width === width && this.config.height === height && this.PR === pixelRatio) return;
    checkSize(width, height, pixelRatio);
    this.resizeTree(width, height, pixelRatio);
    this.view.refresh();
  }
  private resizeTree(width: number, height: number, pixelRatio: number) {
    const previous = this.PR;
    this.view.beforeResize();
    Object.assign(this.config, { width, height, pixelRatio });
    this.view.resize();
    if (previous !== pixelRatio) {
      for (const child of Object.values(this.childMap)) {
        if (!child.disposed && child.view.inheritsRatio && child.PR === previous)
          child.resizeTree(child.config.width, child.config.height, pixelRatio);
      }
    }
  }
  /** @internal Retained renderers can also own children hidden by an in-flight replacement. */
  protected childrenForDisposal(): RenderNode[] {
    return Object.values(this.childMap);
  }
  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    disposeAll([
      () => this.animation?.stop(),
      () => this.disconnect?.(),
      () => this.eventBus?.clear(),
      () => this.view.dispose(),
      ...this.childrenForDisposal().map((child) => () => child.destroy()),
      () => this.destroyed?.(),
    ]);
  }
}
