import type { ControlHost } from './control-host';
type Editor = { readonly editing: boolean };
import type { Handle, Rect } from './nodes';
import { insets, hit, rect, windowOf, type Branch, type Live } from './tree';
import { semanticHost, type SemanticAccess, type SemanticItem } from './semantics';

// A scroll command is valid if a pointer can reach the container or any
// descendant. Only the uncommon covered-center case needs rectangle subtraction.
function canScroll(root: Branch, node: Branch, box: Rect) {
  let target: Branch | undefined = hit(root, box.x + box.width / 2, box.y + box.height / 2);
  while (target) {
    if (target === node) return true;
    target = target.parent;
  }
  let open = [{ x: box.x, y: box.y, right: box.x + box.width, bottom: box.y + box.height }];
  for (let child = node; child.parent; child = child.parent) {
    const parent = child.parent;
    const [first, past] = windowOf(parent);
    for (let i = past - 1; i >= first && parent.children[i] !== child; i--) {
      const mask = rect(parent.children[i]);
      const next: typeof open = [];
      for (const area of open) {
        const x = Math.max(area.x, mask.x),
          y = Math.max(area.y, mask.y);
        const right = Math.min(area.right, mask.x + mask.width);
        const bottom = Math.min(area.bottom, mask.y + mask.height);
        if (x >= right || y >= bottom) {
          next.push(area);
          continue;
        }
        if (area.x < x) next.push({ ...area, right: x });
        if (right < area.right) next.push({ ...area, x: right });
        if (area.y < y) next.push({ x, y: area.y, right, bottom: y });
        if (bottom < area.bottom) next.push({ x, y: bottom, right, bottom: area.bottom });
      }
      if (!next.length) return false;
      open = next;
    }
  }
  return true;
}

function itemsFor(
  root: Branch,
  handle: (live: Live) => Handle,
  zh: boolean,
  editors: Map<string, Editor>,
  controls: ControlHost
) {
  const items: SemanticItem[] = [];
  function visit(node: Branch, left: number, top: number, clip: Rect, parent?: string) {
    if (!node.semanticTree || items.length >= 2048) return;
    const p = node.props,
      custom = p.semantics;
    if (custom?.private) return;
    const x = left + node.box.x,
      y = top + node.box.y;
    const bx = Math.max(x, clip.x),
      by = Math.max(y, clip.y);
    const w = Math.min(x + node.box.width, clip.x + clip.width) - bx,
      h = Math.min(y + node.box.height, clip.y + clip.height) - by;
    if (w <= 0 || h <= 0) return;
    const bounds = { x: bx, y: by, width: w, height: h };
    const kind = node.spec.type,
      info =
        kind === 'control' || kind === 'layer'
          ? controls.describe?.(node.live.element, p.props!, zh)
          : undefined,
      known = kind === 'text' || kind === 'scroll' ? kind : info?.role,
      role = custom?.role ?? known ?? (custom?.name ? (custom.onPress ? 'button' : 'group') : undefined);
    if (role) {
      if (info?.private) return;
      const name =
        custom?.name ??
        info?.name ??
        (kind === 'text' ? p.text : kind === 'scroll' ? (zh ? '滚动区域' : 'Scroll area') : undefined);
      if (typeof name === 'string' && name) {
        const id = 'n' + node.live.id;
        const item: SemanticItem = { id, name, role, bounds, parent, shortcut: custom?.shortcut };
        const checked = info?.checked ?? custom?.checked;
        if (checked !== undefined) item.checked = checked;
        if (info?.disabled) item.disabled = true;
        if (!item.disabled) {
          const scroller = node.live.scroll;
          if (scroller) {
            if (canScroll(root, node, bounds))
              item.scroll = (delta) => handle(node.live).scrollTo(scroller.offset + delta);
          } else if ((info?.focusable || custom?.onPress) && hit(root, bx + w / 2, by + h / 2) === node) {
            if (info?.editor) editors.set(id, info.editor);
            if (info?.focusable) item.focus = () => handle(node.live).focus();
            if (custom?.onPress) item.press = custom.onPress;
            else if (info?.activate)
              item.press = () => {
                if (handle(node.live).focus()) info.activate!();
              };
          }
        }
        items.push(item);
        if (node.children.length) parent = id;
      }
    }
    if (p.runs && node.label?.rich) {
      const inset = insets(node.style);
      const included = new Set<number>();
      for (const part of node.label.rich.parts) {
        if (!part.run.onClick || included.has(part.index) || items.length >= 2048) continue;
        const lx = x + inset.left + part.x,
          ly = y + inset.top + part.y;
        const left = Math.max(bx, lx),
          top = Math.max(by, ly);
        const width = Math.min(bx + w, lx + part.width) - left,
          height = Math.min(by + h, ly + node.label.lineHeight) - top;
        if (width <= 0 || height <= 0 || hit(root, left + width / 2, top + height / 2) !== node) continue;
        included.add(part.index);
        items.push({
          id: 'n' + node.live.id + '-link' + part.index,
          name: part.run.text,
          role: 'link',
          bounds: { x: left, y: top, width, height },
          press: part.run.onClick,
        });
      }
    }
    const [first, past] = windowOf(node);
    const childY = y - (node.live.scroll?.offset ?? 0);
    for (let i = first; i < past && items.length < 2048; i++)
      visit(node.children[i], x, childY, bounds, parent);
  }
  if (root.semanticTree) visit(root, 0, 0, { x: 0, y: 0, width: root.box.width, height: root.box.height });
  return items;
}

/** Project the committed viewport only. Never evaluate component, state, or painter functions here. */
export function applicationSemantics(
  canvas: HTMLCanvasElement,
  enabled: boolean,
  controls: ControlHost,
  handle: (live: Live) => Handle,
  ready: () => boolean
) {
  let host: ReturnType<typeof semanticHost> | undefined;
  let last: Branch | undefined;
  let disposed = false;
  let suspended = false;
  const doc = canvas.ownerDocument;
  const editors = new Map<string, Editor>();
  let focusListeners: AbortController | undefined;
  // While a field is active its IME textarea supplies the accessible name,
  // caret and editing semantics. Suppress only that duplicate label.
  function syncEditor() {
    if (!host || disposed) return;
    for (const [id, editor] of editors) {
      const element = host.root.querySelector('[data-motmot-id="' + id + '"]');
      if (!element) continue;
      if (editor.editing) {
        if (!element.hasAttribute('aria-hidden')) element.setAttribute('aria-hidden', 'true');
      } else if (element.hasAttribute('aria-hidden')) element.removeAttribute('aria-hidden');
    }
  }
  function mount() {
    const instance = (host ??= semanticHost(canvas, { pointer: 'native' }, enabled && !disposed, ready));
    if (disposed) instance.destroy();
    if (suspended) instance.root.inert = true;
    return instance;
  }
  function update() {
    const bridge = mount();
    if (!last) return;
    editors.clear();
    const zh = doc.documentElement.lang.toLowerCase().startsWith('zh');
    bridge.commit(itemsFor(last, handle, zh, editors, controls), last.box);
    if (!enabled) return;
    if (editors.size && !focusListeners) {
      const { signal } = (focusListeners = new AbortController());
      const changed = () => queueMicrotask(syncEditor);
      doc.addEventListener('focusin', changed, { signal });
      doc.addEventListener('focusout', changed, { signal });
    } else if (!editors.size && focusListeners) {
      focusListeners.abort();
      focusListeners = undefined;
    }
    syncEditor();
  }
  const api: SemanticAccess = {
    snapshot() {
      if (!host || !enabled) update();
      return host!.snapshot();
    },
    perform(request) {
      if (!host || !enabled) update();
      return host!.perform(request);
    },
  };
  return {
    api,
    suspend(paused: boolean) {
      suspended = paused;
      if (host) host.root.inert = paused;
    },
    commit(root: Branch) {
      if (disposed) return;
      last = root;
      // No observer, DOM or logical walk for canvases made entirely of unlabelled graphics.
      if (enabled && (host || root.semanticTree)) update();
    },
    destroy() {
      disposed = true;
      focusListeners?.abort();
      editors.clear();
      host?.destroy();
      last = undefined;
    },
  };
}
