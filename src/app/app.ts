import { brushMeasure } from 'motmot-text';
import { bindShortcuts } from './shortcuts';
import { createFrameCache, type FrameCacheOptions } from './frame-cache';
import { bindPointers, redraw } from './painting';
import { Update, type Scope } from './native';
import { clientPoint, type RenderNode } from 'motmot/core';
import { trackLayerFrames } from './layer';
import { registerInspection } from './inspection';
import type { ControlHost } from './control-host';
import type { ControlProps } from './nodes';
import { type Handle, type Node, type Child } from './nodes';
import { Surface, retainWidgets } from './surface';
import { Selection } from './selection';
import { applicationSemantics } from './semantics-app';
import { bindScrolling, type ScrollState } from './scroll';
import {
  indexRows,
  within,
  hit,
  insets,
  invalidate,
  metrics,
  plan,
  rect,
  updateControls,
  type Branch,
  type Live,
  type Plan,
  type Statistics,
} from './tree';

export interface Options {
  controls?: ControlHost;
  /** Diagnostic opt-out for pixel comparisons. Automatic painter batching is on by default. */
  painterBatching?: boolean;
  /** Set false to keep only the application's on-demand snapshot API. */
  semantics?: boolean;
  width?: number;
  height?: number;
  pixelRatio?: number;
  /** Follow the CSS content box and device pixel ratio. Set both CSS dimensions. */
  autoResize?: boolean;
  /** Enable an explicit, bounded cache of first frames for navigation. */
  frameCache?: FrameCacheOptions;
  onError?: (error: unknown) => void;
}

/** Options for a canvas managed by the app. Its size and DPR follow the viewport. */
export type FullscreenOptions = Omit<Options, 'width' | 'height' | 'pixelRatio' | 'autoResize'>;

function walk(node: Branch, visit: (node: Branch) => void) {
  visit(node);
  for (const child of node.children) walk(child, visit);
}
const owners = new WeakSet<HTMLCanvasElement>();

/** Create and mount a canvas that follows the browser viewport. */
export function createApp(options?: FullscreenOptions): ReturnType<typeof mountApp>;
/** Mount onto a canvas managed by the caller. */
export function createApp(canvas: HTMLCanvasElement, options?: Options): ReturnType<typeof mountApp>;
export function createApp(target?: HTMLCanvasElement | FullscreenOptions, options: Options = {}) {
  if (target && 'getContext' in target) return mountApp(target, options);
  if (typeof document === 'undefined' || !document.body) {
    throw new Error('A fullscreen Kinyo app needs a browser document with a body');
  }
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    display: 'block',
    width: '100%',
    height: '100%',
    margin: '0',
    border: '0',
    padding: '0',
    touchAction: 'pinch-zoom',
  });
  // Follow the visible viewport when mobile browser controls change its height.
  const css = document.defaultView?.CSS;
  if (css?.supports('height', '100dvh')) canvas.style.height = '100dvh';
  document.body.appendChild(canvas);
  try {
    return mountApp(canvas, { ...target, autoResize: true }, true);
  } catch (error) {
    canvas.remove();
    throw error;
  }
}

/** One application owns one canvas. A logical node can remain mounted without a visible surface. */
function mountApp(canvas: HTMLCanvasElement, options: Options, ownsCanvas = false) {
  const host = options.controls ?? {};
  if (owners.has(canvas)) throw Error('Canvas already has a Kinyo application');
  const cacheOptions = options.frameCache;
  if (cacheOptions) {
    if (cacheOptions.overlay === canvas || cacheOptions.overlay.ownerDocument !== canvas.ownerDocument)
      throw new TypeError('Frame caching requires a separate canvas in the same document');
    if (cacheOptions.maxBytes !== undefined && (!Number.isSafeInteger(cacheOptions.maxBytes) || cacheOptions.maxBytes < 0))
      throw new RangeError('Frame cache budget must be a non-negative number of bytes');
  }
  const previousTabIndex = canvas.getAttribute('tabindex');
  const stage = new Surface({
    canvas,
    alpha: true,
    passiveWheel: true,
    width: options.width ?? (canvas.clientWidth || canvas.width),
    height: options.height ?? (canvas.clientHeight || canvas.height),
    pixelRatio: options.pixelRatio,
    autoResize: options.autoResize,
  });
  owners.add(canvas);
  if (previousTabIndex === null) canvas.tabIndex = 0;
  const batch = options.painterBatching !== false;
  const stats: Statistics = {
    batches: 0,
    batchedPainters: 0,
    replays: 0,
    renders: 0,
    draws: 0,
    nodes: 0,
    measured: 0,
    layouts: 0,
    frames: 0,
    visited: 0,
    paintedText: 0,
  };
  let sequence = 0;
  // A failed batch can leave multiple committed scopes dirty. Revisit all
  // of them on the next component update without retrying a bad draft in a loop.
  let needsPlan = false;
  let doc: Plan | undefined;
  let opener: Live | undefined;
  let destroyed = false,
    busy = false,
    closing = false;
  let pending: readonly Node[] | undefined;
  const cleanups = new Set<() => void>();
  const selection = new Selection(() => doc, paint, scrollChanged, host.blur);
  const errors: unknown[] = [];
  function attempt(fn: () => void) {
    try {
      fn();
    } catch (error) {
      errors.push(error);
    }
  }
  function report() {
    if (!errors.length) return;
    const list = errors.splice(0);
    if (!options.onError) throw list[0];
    for (const error of list) options.onError(error);
  }
  // Immediate renders throw to their caller. Also notify onError on fatal
  // surface failures, without reporting a scheduled render twice.
  const reported = new WeakSet<Error>();
  function schedule(task: () => void) {
    queueMicrotask(() => {
      if (destroyed) return;
      try {
        task();
      } catch (error) {
        if (error instanceof Error && reported.has(error)) return;
        if (!options.onError) throw error;
        options.onError(error);
      }
    });
  }
  const dirty = new Set<Scope>();
  let framePaused = false;
  let previousInert = false;
  const semantics = applicationSemantics(
    canvas,
    options.semantics !== false,
    host,
    handle,
    () => !framePaused && !busy && !closing && !pending && !dirty.size
  );
  cleanups.add(semantics.destroy);
  cleanups.add(bindShortcuts(canvas, semantics.api));
  const frames = new Set<Promise<void>>();
  const frameCache = cacheOptions && createFrameCache(canvas, cacheOptions, {
    size: () => ({ width: stage.config.width ?? 0, height: stage.config.height ?? 0, ratio: stage.PR }),
    async preview(target, size, children): Promise<() => void> {
      const scratch = mountApp(target, {
        width: size.width, height: size.height, pixelRatio: size.ratio, semantics: false,
      });
      try {
        scratch.render(...children);
        await scratch.flush();
        return scratch.unmount;
      } catch (error) {
        scratch.unmount();
        throw error;
      }
    },
    commit: renderView,
    suspend(paused) {
      if (paused) previousInert = canvas.inert;
      framePaused = paused;
      canvas.inert = paused || previousInert;
      semantics.suspend(paused);
      if (paused) host.blur?.(canvas);
    },
  });
  function enqueue(scope: Scope) {
    if (closing || !scope.active) return;
    if (!dirty.size) schedule(drain);
    dirty.add(scope);
  }
  function drain() {
    const work = Array.from(dirty);
    dirty.clear();
    const components = work.filter((scope) => scope.active && scope.dirty && !scope.painter);
    try {
      if (doc && components.length) {
        const local = needsPlan ? undefined : components;
        run(doc.root.spec.children, undefined, undefined, undefined, false, local);
      }
    } finally {
      // Invalid drafts retain the committed tree. Independent painters still
      // need their frame when another component in this same batch failed.
      const queued = work.length > 1 ? new Set<Live>() : undefined;
      for (const scope of work) if (scope.painter) requestDraw(scope, queued);
    }
  }
  function requestDraw(scope: Scope, queued?: Set<Live>) {
    trackFrame(redraw(scope, queued));
  }
  cleanups.add(trackLayerFrames(stage, trackFrame));
  function trackFrame(frame?: Promise<void>) {
    if (!frame || frames.has(frame)) return;
    frames.add(frame);
    frame.then(
      () => frames.delete(frame),
      (error) => {
        frames.delete(frame);
        if (destroyed) return;
        unmount();
        (options.onError ?? console.error)(error);
      }
    );
  }
  async function flush() {
    // Let synchronous writes, lifecycle updates and bindings settle before
    // awaiting the core's shared frame, including any reentrant invalidation.
    do {
      await Promise.resolve();
      if (frames.size) await Promise.all(frames);
    } while (!destroyed && (dirty.size || frames.size || pending));
  }
  function paint() {
    if (!doc || destroyed) return;
    const root = doc.root;
    stats.frames++;
    try {
      stage.init({ owner: root.live, token: (root.paint ??= {}), stats, batch });
    } catch (error) {
      unmount();
      if (
        options.onError &&
        error instanceof Error &&
        /^(?:Canvas 2D context |WebGL context lost|Painter backing store unavailable)/.test(error.message)
      ) {
        reported.add(error);
        options.onError(error);
      }
      throw error;
    }
    // A focused editor may have just left the viewport. Drop its DOM session
    // immediately, keeping the keyed control itself until structural removal.
    host.blurDetached?.(canvas);
    semantics.commit(doc.modal ?? root);
    selection.refresh();
    pointers.refresh();
  }
  function reveal(node: Branch) {
    let changed = false;
    for (let p = node.parent; p; p = p.parent) {
      const s = p.live.scroll;
      if (!s) continue;
      const box = rect(node),
        top = box.y - rect(p).y;
      const delta =
        top < 0 || box.height > s.viewportHeight ? top : Math.max(0, top + box.height - s.viewportHeight);
      if (s.scrollTo(s.offset + delta)) changed = true;
    }
    if (changed) scrollChanged();
    return changed;
  }
  function handle(live: Live): Handle {
    if (live.target) return live.target;
    const move = (top: number) => {
      if (!live.current || !live.scroll?.scrollTo(top)) return false;
      scrollChanged();
      return true;
    };
    const target: Handle = {
      get mounted() {
        return !!live.current;
      },
      measure: () => (live.current ? rect(live.current) : null),
      scrollIntoView: () => !!live.current && reveal(live.current),
      scrollTo: move,
      scrollToEnd: () => move(Infinity),
      scrollMetrics: () => (live.current && live.scroll ? metrics(live.scroll) : null),
      focus() {
        if (framePaused || !live.current || (doc?.modal && !within(live.current, doc.modal))) return false;
        reveal(live.current);
        const el = live.element;
        return !!(live.current && el && !el.disposed && host.focus?.(el));
      },
      select(start, end) {
        if (framePaused || !live.current || (doc?.modal && !within(live.current, doc.modal))) return false;
        reveal(live.current);
        const el = live.element;
        return !!(live.current && el && !el.disposed && host.select?.(el, start, end));
      },
    };
    return (live.target = target);
  }
  function notify() {
    const current = doc;
    if (!current) return;
    for (const n of current.scrollers) {
      if (doc !== current || closing) return;
      const s = n.live.scroll!;
      if (n.live.notified === s.offset) continue;
      n.live.notified = s.offset;
      if (n.props.onScroll) attempt(() => n.props.onScroll!(metrics(s)));
    }
  }
  function scrollChanged() {
    if (!doc || destroyed || closing) return;
    for (const node of doc.scrollers) if (node.live.notified !== node.live.scroll!.offset) invalidate(node);
    paint();
    notify();
    if (!busy) report();
  }
  function dispose(node: Branch) {
    const live = node.live;
    live.current = undefined;
    if (node.props.ref) attempt(() => node.props.ref!(null));
    if (live.release) attempt(live.release);
    live.release = undefined;
    live.scroll = undefined;
    live.declared = undefined;
    live.drawing = undefined;
    live.picture = undefined;
    const el = live.element;
    live.element = undefined;
    if (el && el !== stage) {
      const parent = el.view.parent;
      if (parent) delete parent.childMap[live.id];
      attempt(() => el.destroy());
    }
  }
  function commit(
    roots: readonly Node[],
    width: number,
    height: number,
    ratio: number,
    force: boolean,
    local?: Scope[]
  ) {
    if (!Number.isFinite(ratio) || ratio <= 0) throw RangeError('Invalid pixel ratio');
    const transaction = new Update(enqueue, attempt, stats);
    // A layout miss reuses the staged renders without executing user code twice.
    let patched: Branch[] | undefined;
    try {
      if (doc && !force && (local || !doc.scopes.length))
        patched = updateControls(doc.root, roots, transaction, local);
    } catch (error) {
      transaction.rollback();
      throw error;
    }
    if (doc && patched) {
      transaction.commit();
      try {
        paint();
        retainWidgets(patched);
        notify();
      } catch (error) {
        closing = true;
        throw error;
      }
      return;
    }
    let next: Plan;
    try {
      next = plan(
        roots,
        doc?.root,
        width,
        height,
        stage.brush,
        ratio,
        () => ++sequence,
        stats,
        force,
        transaction,
        prefersDark,
        host
      );
    } catch (error) {
      transaction.rollback();
      throw error;
    }
    needsPlan = false;
    transaction.commit(doc?.scopes);
    const opening = next.modal && !doc?.modal,
      leaving = doc?.modal && !next.modal;
    if (opening) {
      const active = host.active?.(canvas);
      opener = active ? doc?.widgets.find((n) => n.live.element === active)?.live : undefined;
      host.dismiss?.(canvas);
      host.blur?.(canvas);
    }
    selection.beforeCommit();
    for (const node of next.retired) dispose(node);
    for (const node of next.changed) {
      const ref = node.live.current?.props.ref;
      if (ref) attempt(() => ref(null));
    }
    const fresh: Branch[] = [];
    for (const node of next.attaching) {
      if (!node.live.current && node.props.onMount) fresh.push(node);
      node.live.current = node;
      if (node.scopes) for (const scope of node.scopes) scope.owner = node.live;
    }
    next.attaching.length = 0;
    next.root.live.element = stage;
    doc = next;
    if (link && (!link.current?.props.runs?.[link.linkFocus!]?.onClick || opening)) focusLink();
    pointers.reconcile();
    for (const node of next.scrollers) {
      const s = node.live.scroll!,
        oldOffset = s.offset;
      let height = 0;
      const rows = node.children.map(({ box, live, style }) => {
        height = Math.max(height, box.y + box.height + (style.marginBottom ?? style.margin ?? 0));
        return { key: live.id, y: box.y, height: box.height };
      });
      s.update(rows, node.box.height, height + insets(node.style).bottom, node.props);
      indexRows(node);
      if (oldOffset !== s.offset) invalidate(node);
    }
    selection.afterCommit();
    try {
      stage.resize(width, height, ratio);
      paint();
      retainWidgets(next.widgets);
    } catch (error) {
      // A user painter may have changed the canvas before throwing. Fail closed
      // rather than keep dispatching events to a partially painted document.
      closing = true;
      throw error;
    }
    for (const node of next.changed) {
      if (node.props.ref) attempt(() => node.props.ref!(handle(node.live)));
    }
    for (const node of fresh)
      attempt(() => {
        const release = node.props.onMount!(handle(node.live));
        if (typeof release === 'function') node.live.release = release;
      });
    if (opening) {
      canvas.focus({ preventScroll: true });
      traverse(false);
    } else if (leaving) {
      if (!opener || !handle(opener).focus()) canvas.focus({ preventScroll: true });
      opener = undefined;
    }
    transaction.mount(handle);
    notify();
    next.changed.length = next.retired.length = 0;
  }
  function run(
    roots: readonly Node[],
    width = stage.config.width,
    height = stage.config.height,
    ratio = stage.PR,
    force = false,
    local?: Scope[]
  ) {
    if (destroyed || closing) throw Error('Cannot update an unmounted application');
    if (busy) {
      if (force) throw Error('Cannot resize during a commit');
      pending = roots;
      return;
    }
    busy = true;
    try {
      commit(roots, width, height, ratio, force, local);
    } catch (error) {
      needsPlan = true;
      throw error;
    } finally {
      busy = false;
      if (closing) unmount();
      else if (pending) {
        const queued = pending;
        schedule(() => {
          if (!destroyed && pending === queued) {
            pending = undefined;
            run(queued);
          }
        });
      }
    }
    report();
  }
  function renderView(children: readonly Child[]) {
    pending = undefined;
    run(children.filter((child): child is Node => !!child));
  }
  function render(...children: Child[]) {
    frameCache?.cancelNavigation();
    renderView(children);
  }
  function resize(width: number, height: number, pixelRatio = stage.PR) {
    if (stage.config.width !== width || stage.config.height !== height || stage.PR !== pixelRatio)
      frameCache?.api.clear();
    run(doc?.root.spec.children ?? [], width, height, pixelRatio, true);
  }
  stage.onLayoutSize = (width, height, ratio) => {
    if (stage.config.width !== width || stage.config.height !== height || stage.PR !== ratio)
      resize(width, height, ratio);
  };
  function point(clientX: number, clientY: number) {
    return clientPoint(stage, { clientX, clientY });
  }
  let pendingInk = false;
  function ink() {
    if (pendingInk) return;
    pendingInk = true;
    schedule(() => {
      pendingInk = false;
      paint();
    });
  }
  const pointers = bindPointers(canvas, () => doc?.root, point, ink);
  cleanups.add(pointers.dispose);
  cleanups.add(
    bindScrolling(
      canvas,
      (cx, cy) => {
        if (!doc) return [];
        const { x, y } = point(cx, cy),
          chain: ScrollState[] = [];
        for (let node: Branch | undefined = hit(doc.root, x, y); node; node = node.parent)
          if (node.live.scroll) chain.push(node.live.scroll);
        return chain;
      },
      scrollChanged,
      () => stage.config.height,
      () => selection.selectingTouch
    )
  );
  let link: Live | undefined;
  function focusLink(live?: Live, index?: number) {
    if (link) {
      link.linkFocus = undefined;
      invalidate(link.current);
      ink();
    }
    link = live;
    if (!live?.current) return;
    host.blur?.(canvas);
    canvas.focus({ preventScroll: true });
    reveal(live.current);
    live.linkFocus = index;
    invalidate(live.current);
    ink();
  }
  const linkKey = (e: KeyboardEvent) => {
    if (!link || e.defaultPrevented || e.isComposing || e.key !== 'Enter' || e.repeat) return;
    const run = link.current?.props.runs?.[link.linkFocus!];
    if (run?.onClick) {
      e.preventDefault();
      run.onClick();
    }
  };
  const clearLink = () => focusLink();
  canvas.addEventListener('keydown', linkKey);
  canvas.addEventListener('blur', clearLink);
  canvas.addEventListener('pointerdown', clearLink);
  cleanups.add(() => {
    canvas.removeEventListener('keydown', linkKey);
    canvas.removeEventListener('blur', clearLink);
    canvas.removeEventListener('pointerdown', clearLink);
  });
  function traverse(reverse: boolean, active?: RenderNode) {
    if (!doc || closing) return false;
    const modal = doc.modal;
    const widgets = modal ? doc.widgets.filter((n) => within(n, modal)) : doc.widgets;
    const step = reverse ? -1 : 1;
    function nextLink(live: Live, start?: number) {
      const runs = live.current?.props.runs;
      if (!runs) return false;
      for (let i = start ?? (reverse ? runs.length - 1 : 0); i >= 0 && i < runs.length; i += step) {
        if (runs[i].onClick) {
          focusLink(live, i);
          return true;
        }
      }
      return false;
    }
    const from = link ? widgets.findIndex((n) => n.live === link) : -1;
    if (link && from >= 0 && nextLink(link, link.linkFocus! + step)) return true;
    if (link) focusLink();
    const start =
      from >= 0
        ? from
        : active
        ? widgets.findIndex((n) => n.live.element === active)
        : reverse
        ? widgets.length
        : -1;
    // Composite Elements can have their own tab stops. Preserve UI traversal there.
    if (!modal && active && start < 0) return false;
    for (let j = 1; j <= widgets.length; j++) {
      let i = start + step * j;
      if (modal) i = (i + widgets.length * 2) % widgets.length;
      else if (i < 0 || i >= widgets.length) break;
      const { live, props } = widgets[i];
      if (nextLink(live)) return true;
      if (props.component && !host.tabStop?.(props as ControlProps<any>)) continue;
      if (handle(live).focus()) {
        if (live.element) host.focusVisible?.(live.element);
        return true;
      }
    }
    return !!modal;
  }
  if (host.bindTraversal) cleanups.add(host.bindTraversal(canvas, traverse));
  const escape = (event: KeyboardEvent) => {
    const close = doc?.modal?.props.modal;
    if (
      !close ||
      event.key !== 'Escape' ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.defaultPrevented ||
      event.repeat
    )
      return;
    if (event.target !== canvas && !host.editing?.(canvas)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!host.dismiss?.(canvas)) close();
  };
  canvas.ownerDocument.addEventListener('keydown', escape, true);
  cleanups.add(() => canvas.ownerDocument.removeEventListener('keydown', escape, true));
  cleanups.add(selection.bind(canvas, (e) => point(e.clientX, e.clientY)));
  let scheme: MediaQueryList | undefined;
  function prefersDark() {
    if (!scheme) {
      scheme = canvas.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
      scheme?.addEventListener('change', refreshLayout);
    }
    return scheme?.matches ?? false;
  }
  const refreshLayout = () => {
    frameCache?.api.clear();
    if (doc && !destroyed) resize(stage.config.width, stage.config.height);
  };
  if (frameCache) prefersDark();
  document.fonts?.addEventListener('loadingdone', refreshLayout);
  document.fonts?.addEventListener('loadingerror', refreshLayout);
  function unmount() {
    if (destroyed) return;
    closing = true;
    if (busy) return;
    destroyed = true;
    pending = undefined;
    dirty.clear();
    frameCache?.dispose();
    scheme?.removeEventListener('change', refreshLayout);
    document.fonts?.removeEventListener('loadingdone', refreshLayout);
    document.fonts?.removeEventListener('loadingerror', refreshLayout);
    for (const cleanup of cleanups) attempt(cleanup);
    cleanups.clear();
    if (doc) {
      for (let i = doc.scopes.length - 1; i >= 0; i--) doc.scopes[i].dispose(attempt);
      const nodes: Branch[] = [];
      walk(doc.root, (n) => nodes.push(n));
      doc = undefined;
      for (const node of nodes.reverse()) dispose(node);
    }
    attempt(() => stage.destroy());
    if (previousTabIndex === null) canvas.removeAttribute('tabindex');
    owners.delete(canvas);
    if (ownsCanvas) canvas.remove();
    report();
  }
  const app = {
    canvas,
    render,
    frameCache: frameCache?.api,
    resize,
    unmount,
    flush,
    /** Subscribe once. A burst of functional updates produces one view commit. */
    bind<S>(store: Store<S>, view: (state: S) => Child) {
      if (destroyed || closing) throw Error('Cannot bind an unmounted application');
      let active = true,
        queued = false;
      const update = () => {
        if (!active || queued) return;
        queued = true;
        schedule(() => {
          queued = false;
          if (active && !destroyed) render(view(store.get()));
        });
      };
      const unsubscribe = store.subscribe(update);
      const release = () => {
        active = false;
        unsubscribe();
        cleanups.delete(release);
      };
      cleanups.add(release);
      try {
        render(view(store.get()));
      } catch (error) {
        release();
        throw error;
      }
      return release;
    },
    /** Natural width in logical pixels, rounded up once at the active canvas DPR. */
    measureText(value: string, font = '400 15pr system-ui, sans-serif') {
      if (destroyed) throw Error('Cannot measure after unmount');
      const ratio = stage.PR;
      return Math.ceil(brushMeasure(stage.brush, ratio, font)(value) * ratio) / ratio;
    },
    find(testId: string) {
      const live = doc?.ids.get(testId);
      return live?.current ? handle(live) : null;
    },
    /** @internal React refs resolve after commit and before layout effects. */
    byKey(key: number) {
      const live = doc?.byKey.get(key);
      return live?.current ? handle(live) : null;
    },
    stats: () => ({ ...stats }),
    ...semantics.api,
    selectedText: () => selection.text(),
    selectAll: () => selection.all(),
    clearSelection: () => selection.clear(),
  };
  registerInspection(app, stage, cleanups);
  return app;
}
export interface Store<S> {
  get(): S;
  subscribe(listener: () => void): () => void;
}
export function createStore<S>(initial: S) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    update(reduce: (current: S) => S) {
      const next = reduce(value);
      if (Object.is(next, value)) return;
      value = next;
      for (const fn of Array.from(listeners)) if (listeners.has(fn)) fn();
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
