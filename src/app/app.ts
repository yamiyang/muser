import { bindShortcuts } from './shortcuts';
import { bindPointers, redraw } from './painting';
import { Update, type Scope } from './native';
import { bindFocusTraversal, blurDetachedUI, Input, Interactive } from 'motmot-ui';
import { type Handle, type Node, type Child } from './nodes';
import { Surface, retainWidgets } from './surface';
import { Selection } from './selection';
import { applicationSemantics } from './semantics-app';
import { bindScrolling, type ScrollState } from './scroll';
import {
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
  /** Diagnostic opt-out for pixel comparisons. Automatic painter batching is on by default. */
  painterBatching?: boolean;
  /** Set false to keep only the application's on-demand snapshot API. */
  semantics?: boolean;
  width?: number;
  height?: number;
  pixelRatio?: number;
  onError?: (error: unknown) => void;
}

function walk(node: Branch, visit: (node: Branch) => void) {
  visit(node);
  for (const child of node.children) walk(child, visit);
}
const owners = new WeakSet<HTMLCanvasElement>();

/** One application owns one canvas. A logical node can remain mounted without a visible surface. */
export function createApp(canvas: HTMLCanvasElement, options: Options = {}) {
  if (owners.has(canvas)) throw Error('Canvas already has a Motmot application');
  const previousTabIndex = canvas.getAttribute('tabindex');
  const stage = new Surface({
    canvas,
    alpha: true,
    passiveWheel: true,
    width: options.width ?? (canvas.clientWidth || canvas.width),
    height: options.height ?? (canvas.clientHeight || canvas.height),
    pixelRatio: options.pixelRatio,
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
  let destroyed = false,
    busy = false,
    closing = false;
  let pending: readonly Node[] | undefined;
  const cleanups = new Set<() => void>();
  const selection = new Selection(() => doc, paint, scrollChanged);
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
  function schedule(task: () => void) {
    queueMicrotask(() => {
      if (destroyed) return;
      try {
        task();
      } catch (error) {
        if (!options.onError) throw error;
        options.onError(error);
      }
    });
  }
  const dirty = new Set<Scope>();
  const semantics = applicationSemantics(
    canvas,
    options.semantics !== false,
    handle,
    () => !busy && !closing && !pending && !dirty.size
  );
  cleanups.add(semantics.destroy);
  cleanups.add(bindShortcuts(canvas, semantics.api));
  const frames = new Set<Promise<void>>();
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
    const frame = redraw(scope, queued);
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
      throw error;
    }
    // A focused editor may have just left the viewport. Drop its DOM session
    // immediately, keeping the keyed control itself until structural removal.
    blurDetachedUI(canvas);
    semantics.commit(root);
    selection.refresh();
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
        if (!live.current) return false;
        reveal(live.current);
        const el = live.element;
        if (!live.current || !(el instanceof Interactive) || el.disposed || !el.interactive) return false;
        el.focus();
        return !!el.host?.isCurrent(el);
      },
      select(start, end) {
        if (!live.current) return false;
        reveal(live.current);
        const el = live.element;
        if (!live.current || !(el instanceof Input) || !el.interactive || el.disposed) return false;
        el.select(start, end);
        return el.editing;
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
      if (doc && !force && (local || !doc.scopes.size))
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
        transaction
      );
    } catch (error) {
      transaction.rollback();
      throw error;
    }
    needsPlan = false;
    transaction.commit(doc?.scopes);
    selection.beforeCommit();
    for (const node of next.retired) dispose(node);
    for (const node of next.changed) {
      const ref = node.live.current?.props.ref;
      if (ref) attempt(() => ref(null));
    }
    const fresh: Branch[] = [];
    walk(next.root, (node) => {
      if (!node.live.current && node.props.onMount) fresh.push(node);
      node.live.current = node;
      if (node.scopes) for (const scope of node.scopes) scope.owner = node.live;
    });
    next.root.live.element = stage;
    doc = next;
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
  function render(...children: Child[]) {
    pending = undefined;
    run(children.filter((child): child is Node => !!child));
  }
  function resize(width: number, height: number, pixelRatio = stage.PR) {
    run(doc?.root.spec.children ?? [], width, height, pixelRatio, true);
  }
  function point(clientX: number, clientY: number) {
    // A detached canvas has no CSS box. Its host forwards logical coordinates.
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (clientX - bounds.left) * (bounds.width ? stage.config.width / bounds.width : 1),
      y: (clientY - bounds.top) * (bounds.height ? stage.config.height / bounds.height : 1),
    };
  }
  const pointers = bindPointers(canvas, () => doc?.root, point);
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
  cleanups.add(
    bindFocusTraversal(canvas, (reverse, active) => {
      if (!doc || closing) return false;
      const widgets = doc.widgets;
      const start = active
        ? widgets.findIndex((n) => n.live.element === active)
        : reverse
        ? widgets.length
        : -1;
      // Composite Elements can have their own tab stops. Preserve UI traversal there.
      if (active && start < 0) return false;
      const step = reverse ? -1 : 1;
      for (let i = start + step; i >= 0 && i < widgets.length; i += step) {
        const { live, props } = widgets[i];
        if (props.disabled || (props.component && !(props.component.prototype instanceof Interactive)))
          continue;
        if (handle(live).focus()) {
          const widget = live.element;
          if (widget instanceof Interactive) widget.props.onFocusVisible?.();
          return true;
        }
      }
      return false;
    })
  );
  cleanups.add(selection.bind(canvas, (e) => point(e.clientX, e.clientY)));
  const fonts = () => {
    if (doc && !destroyed) resize(stage.config.width, stage.config.height);
  };
  document.fonts?.addEventListener('loadingdone', fonts);
  document.fonts?.addEventListener('loadingerror', fonts);
  function unmount() {
    if (destroyed) return;
    closing = true;
    if (busy) return;
    destroyed = true;
    pending = undefined;
    dirty.clear();
    document.fonts?.removeEventListener('loadingdone', fonts);
    document.fonts?.removeEventListener('loadingerror', fonts);
    for (const cleanup of cleanups) attempt(cleanup);
    cleanups.clear();
    if (doc) {
      for (const scope of Array.from(doc.scopes).reverse()) scope.dispose(attempt);
      const nodes: Branch[] = [];
      walk(doc.root, (n) => nodes.push(n));
      doc = undefined;
      for (const node of nodes.reverse()) dispose(node);
    }
    attempt(() => stage.destroy());
    if (previousTabIndex === null) canvas.removeAttribute('tabindex');
    owners.delete(canvas);
    report();
  }
  return {
    render,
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
