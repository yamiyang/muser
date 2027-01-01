import type { Child, Node } from './nodes';

export interface FrameCacheOptions {
  /** Dedicated canvas positioned over the live canvas by the application. */
  overlay: HTMLCanvasElement;
  /** Budget for retained, in-flight and displayed frame pixels. Defaults to 24 MiB. */
  maxBytes?: number;
}

export type FrameView = () => Child | readonly Child[];
export type FrameResult = 'hit' | 'miss' | 'cancelled';

interface Size {
  width: number;
  height: number;
  ratio: number;
}

interface Source {
  size(): Size;
  preview(canvas: HTMLCanvasElement, size: Size, children: readonly Node[]): Promise<() => void>;
  commit(children: readonly Child[]): void;
  suspend(paused: boolean): void;
}
interface Entry {
  bitmap: ImageBitmap;
  size: Size;
  bytes: number;
  used: boolean;
}
interface Navigation {
  raf?: number;
  task?: number;
  cancel(): void;
  skipPreview(): void;
}

function children(view: FrameView): readonly Child[] {
  const value = view();
  return Array.isArray(value) ? value : [value as Child];
}

// A preview is a drawing description. In particular, it cannot run a target
// component's setup, editor, layer or mount hooks before navigation.
function isStatic(node: Node): boolean {
  return (
    (node.type === 'view' || node.type === 'column' || node.type === 'row' || node.type === 'text') &&
    !node.props.onMount &&
    !node.props.ref &&
    node.children.every(isStatic)
  );
}

function same(a: Size, b: Size) {
  return a.width === b.width && a.height === b.height && a.ratio === b.ratio;
}

/** @internal The app owns the cache and its optional presentation canvas. */
export function createFrameCache(canvas: HTMLCanvasElement, options: FrameCacheOptions, source: Source) {
  const overlay = options.overlay;
  const document = canvas.ownerDocument;
  const window = document.defaultView;
  const maxBytes = options.maxBytes ?? 24 * 1024 * 1024;
  const entries = new Map<string, Entry>();
  let bytes = 0;
  let preparing = 0;
  let showing = 0;
  let revision = 0;
  let disposed = false;
  let navigation: Navigation | undefined;
  let visibility = '';

  overlay.setAttribute('aria-hidden', 'true');
  overlay.hidden = true;

  function remove(key: string) {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    bytes -= entry.bytes;
    entry.bitmap.close();
  }

  function reserve(extra: number, keep?: string) {
    if (extra + preparing + showing > maxBytes) return false;
    while (extra + preparing + showing + bytes > maxBytes) {
      let oldest: string | undefined;
      for (const [key, entry] of entries) {
        if (key === keep) continue;
        oldest ??= key;
        if (!entry.used) {
          oldest = key;
          break;
        }
      }
      if (oldest === undefined) return false;
      remove(oldest);
    }
    return true;
  }

  function revealLive() {
    if (!showing) return;
    showing = 0;
    overlay.hidden = true;
    overlay.width = overlay.height = 0;
    canvas.style.visibility = visibility;
    source.suspend(false);
  }

  function cancelNavigation() {
    navigation?.cancel();
  }

  function clear() {
    revision++;
    for (const key of entries.keys()) remove(key);
    revealLive();
    navigation?.skipPreview();
  }

  function visibilityChanged() {
    if (document.hidden) clear();
  }

  document.addEventListener('visibilitychange', visibilityChanged);

  async function prepare(key: string, view: FrameView, signal?: AbortSignal): Promise<boolean> {
    if (disposed || !window?.createImageBitmap || signal?.aborted || document.hidden || navigation) return false;
    const size = source.size();
    const present = entries.get(key);
    if (present && same(size, present.size)) return true;
    if (preparing) return false;
    if (present) remove(key);
    const width = Math.round(size.width * size.ratio);
    const height = Math.round(size.height * size.ratio);
    const cost = width * height * 4;
    if (width <= 0 || height <= 0 || !Number.isSafeInteger(2 * cost) || !reserve(2 * cost)) return false;
    preparing = 2 * cost;
    const epoch = revision;
    const current = () => !disposed && !signal?.aborted && revision === epoch && same(size, source.size());
    let scratch: HTMLCanvasElement | undefined;
    let unmount: (() => void) | undefined;
    try {
      const nodes = children(view).filter((node): node is Node => !!node);
      if (!current() || !nodes.length || !nodes.every(isStatic)) return false;
      scratch = document.createElement('canvas');
      unmount = await source.preview(scratch, size, nodes);
      if (!current()) return false;
      const bitmap = await window.createImageBitmap(scratch);
      if (!current() || bitmap.width !== width || bitmap.height !== height) {
        bitmap.close();
        return false;
      }
      entries.set(key, { bitmap, size, bytes: cost, used: false });
      bytes += cost;
      return true;
    } catch {
      // Optional previews fail open. The real view still renders on entry.
      return false;
    } finally {
      try {
        unmount?.();
      } finally {
        if (scratch) scratch.width = scratch.height = 0;
        preparing = 0;
      }
    }
  }

  function show(key: string, isCurrent: () => boolean) {
    const entry = entries.get(key);
    if (!entry || !same(entry.size, source.size()) || !reserve(entry.bytes, key)) return false;
    try {
      overlay.width = entry.bitmap.width;
      overlay.height = entry.bitmap.height;
      const ctx = overlay.getContext('2d');
      if (!ctx || (ctx as { isContextLost?(): boolean }).isContextLost?.()) {
        overlay.width = overlay.height = 0;
        return false;
      }
      ctx.drawImage(entry.bitmap, 0, 0);
    } catch {
      overlay.width = overlay.height = 0;
      remove(key);
      return false;
    }
    entries.delete(key);
    entry.used = true;
    entries.set(key, entry);
    visibility = canvas.style.visibility;
    showing = entry.bytes;
    canvas.style.visibility = 'hidden';
    overlay.hidden = false;
    try {
      source.suspend(true);
      return isCurrent() && showing > 0;
    } catch {
      if (isCurrent()) revealLive();
      return false;
    }
  }

  function render(key: string, view: FrameView): Promise<FrameResult> {
    if (disposed) return Promise.resolve('cancelled');
    cancelNavigation();
    revision++;
    return new Promise((resolve, reject) => {
      let started = false;
      let hit = false;
      const unschedule = () => {
        if (job.raf !== undefined) window?.cancelAnimationFrame(job.raf);
        if (job.task !== undefined) window?.clearTimeout(job.task);
      };
      const job: Navigation = {
        cancel() {
          if (navigation !== job) return;
          unschedule();
          navigation = undefined;
          revealLive();
          resolve('cancelled');
        },
        skipPreview() {
          unschedule();
          queueMicrotask(commit);
        },
      };
      const finish = (callback: () => void) => {
        if (navigation !== job) return;
        navigation = undefined;
        revealLive();
        callback();
      };
      const commit = () => {
        if (navigation !== job || started) return;
        started = true;
        try {
          const result = hit && showing ? 'hit' : 'miss';
          const next = children(view);
          if (navigation !== job) return;
          // The reveal and live commit share a task. Real onMount callbacks
          // can focus the new controls before the browser paints the swap.
          revealLive();
          source.commit(next);
          finish(() => resolve(result));
        } catch (error) {
          finish(() => reject(error));
        }
      };
      navigation = job;
      hit = !!window && !document.hidden && !!window.requestAnimationFrame && show(key, () => navigation === job);
      if (navigation !== job) return;
      if (hit) {
        // This task runs after the browser gets a rendering opportunity for the
        // preview. A miss can start the normal commit immediately.
        job.raf = window!.requestAnimationFrame(() => {
          job.task = window!.setTimeout(commit, 0);
        });
      } else queueMicrotask(commit);
    });
  }

  return {
    api: { prepare, render, clear, stats: () => ({ entries: entries.size, bytes, maxBytes }) },
    cancelNavigation,
    dispose() {
      disposed = true;
      cancelNavigation();
      clear();
      document.removeEventListener('visibilitychange', visibilityChanged);
    },
  };
}
