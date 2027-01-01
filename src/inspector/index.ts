import type { RenderNode } from '../render/node';
import type { Plugin } from '../mot';
import { type InspectorRegion } from './tree';
import { mount } from './inspect';
import { inspectable, type InspectableApp } from '../app/inspection';

export type { InspectorRegion } from './tree';

export interface InspectorOptions {
  /** Default: Ctrl/Meta + Shift + F8. Set false for programmatic control only. */
  shortcut?: false | ((event: KeyboardEvent) => boolean);
  /** Called only while open. Return the current layout in logical coordinates. */
  regions?: (element: RenderNode) => readonly InspectorRegion[];
  onOpenChange?: (open: boolean) => void;
}

export interface Inspector {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  toggle(): void;
  destroy(): void;
}

function defaultShortcut(event: KeyboardEvent) {
  return (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key === 'F8';
}

/** Install a closed, read-only Inspector for one or more main-thread canvas roots. */
export function installInspector(
  target: InspectableApp | RenderNode | readonly RenderNode[],
  options: InspectorOptions = {}
): Inspector {
  const app = inspectable(target);
  const roots: readonly RenderNode[] = app ? [app.root as RenderNode] : Array.isArray(target) ? target : [target as RenderNode];
  if (!app && roots.some(root => !root.domCanvas))
    throw new TypeError('Inspector needs a live Kinyo app or mounted DOM render nodes');
  const settings: InspectorOptions = app && !options.regions ? {
    ...options,
    regions(root) {
      if (root !== app.root) return [];
      return (target as InspectableApp).snapshot().items.flatMap(item =>
        item.bounds ? [{ name: item.name, ...item.bounds }] : []
      );
    },
  } : options;
  const shortcut = options.shortcut ?? defaultShortcut;
  let active: AbortController | undefined;
  let destroyed = false;
  function open() {
    if (destroyed || active) return;
    const controller = (active = new AbortController());
    try {
      options.onOpenChange?.(true);
      if (!controller.signal.aborted) mount(roots, settings, controller.signal, close);
    } catch (error) {
      close();
      throw error;
    }
  }
  function close() {
    if (!active) return;
    active.abort();
    active = undefined;
    options.onOpenChange?.(false);
  }
  function toggle() {
    if (active) close();
    else open();
  }
  function keydown(event: KeyboardEvent) {
    if (!shortcut || !shortcut(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) toggle();
  }
  if (shortcut) window.addEventListener('keydown', keydown, true);
  const release = app?.onUnmount(destroy);
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    release?.();
    window.removeEventListener('keydown', keydown, true);
    close();
  }
  return {
    get isOpen() {
      return !!active;
    },
    open,
    close,
    toggle,
    destroy,
  };
}

export function inspectorPlugin(options?: InspectorOptions): Plugin {
  return (app) => installInspector(app.childs, options).destroy;
}
