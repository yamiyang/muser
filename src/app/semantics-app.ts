import { Button, Checkbox, Input, Interactive, Link, Select, Slider, Switch } from 'motmot-ui';
import type { Handle, Rect } from './nodes';
import { insets, hit, rect, windowOf, type Branch, type Live } from './tree';
import { semanticHost, type SemanticAccess, type SemanticItem, type SemanticRole } from './semantics';

function roleOf(node: Branch): SemanticRole | undefined {
  switch (node.spec.type) {
    case 'text':
      return 'text';
    case 'button':
      return 'button';
    case 'input':
    case 'textarea':
      return 'textbox';
    case 'scroll':
      return 'scroll';
    case 'control': {
      const el = node.live.element;
      if (el instanceof Button) return 'button';
      if (el instanceof Input) return 'textbox';
      if (el instanceof Switch) return 'switch';
      if (el instanceof Checkbox) return 'checkbox';
      if (el instanceof Select) return 'combobox';
      if (el instanceof Slider) return 'slider';
      if (el instanceof Link) return 'link';
    }
  }
}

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

function itemsFor(root: Branch, handle: (live: Live) => Handle, zh: boolean, editors: Map<string, Input>) {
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
      known = roleOf(node),
      role = custom?.role ?? known ?? (custom?.name ? (custom.onPress ? 'button' : 'group') : undefined);
    if (role) {
      const el = node.live.element;
      const direct = kind === 'button' || kind === 'input' || kind === 'textarea';
      const data =
        kind === 'control'
          ? (p.props as {
              password?: boolean;
              label?: string;
              placeholder?: string;
              disabled?: boolean;
              text?: string;
              value?: unknown;
            })
          : p;
      if ((known === 'textbox' || kind === 'control') && data?.password) return;
      let name = custom?.name;
      if (name === undefined) {
        switch (known) {
          case 'button':
          case 'text':
          case 'link':
            name = data?.text;
            break;
          case 'textbox':
            name = data?.label ?? data?.placeholder ?? (zh ? '输入框' : 'Input');
            break;
          case 'switch':
            name = zh ? '开关' : 'Switch';
            break;
          case 'checkbox':
            name = zh ? '复选框' : 'Checkbox';
            break;
          case 'slider':
            name = zh ? '滑块' : 'Slider';
            break;
          case 'combobox':
            name = data?.placeholder ?? (zh ? '选择' : 'Select');
            break;
          case 'scroll':
            name = zh ? '滚动区域' : 'Scroll area';
            break;
        }
      }
      if (typeof name === 'string' && name) {
        const id = 'n' + node.live.id;
        const item: SemanticItem = { id, name, role, bounds, parent, shortcut: custom?.shortcut };
        if (custom?.checked !== undefined) item.checked = custom.checked;
        if (data?.disabled) item.disabled = true;
        if ((known === 'switch' || known === 'checkbox') && typeof data?.value === 'boolean')
          item.checked = data.value;
        const widget = (direct || kind === 'control') && el instanceof Interactive ? el : undefined;
        if (widget && !widget.interactive) item.disabled = true;
        if (!item.disabled) {
          const scroller = node.live.scroll;
          if (scroller) {
            if (canScroll(root, node, bounds))
              item.scroll = (delta) => handle(node.live).scrollTo(scroller.offset + delta);
          } else if ((widget || custom?.onPress) && hit(root, bx + w / 2, by + h / 2) === node) {
            if (widget instanceof Input) editors.set(id, widget);
            if (widget) item.focus = () => handle(node.live).focus();
            if (custom?.onPress) item.press = custom.onPress;
            else if (
              widget &&
              (known === 'button' ||
                known === 'link' ||
                known === 'checkbox' ||
                known === 'switch' ||
                known === 'combobox')
            )
              item.press = () => {
                if (widget.disposed || !widget.interactive || !handle(node.live).focus()) return;
                widget.activate(widget.config.width / 2, widget.config.height / 2);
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
  handle: (live: Live) => Handle,
  ready: () => boolean
) {
  let host: ReturnType<typeof semanticHost> | undefined;
  let last: Branch | undefined;
  let disposed = false;
  const doc = canvas.ownerDocument;
  const editors = new Map<string, Input>();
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
    return instance;
  }
  function update() {
    const bridge = mount();
    if (!last) return;
    editors.clear();
    const zh = doc.documentElement.lang.toLowerCase().startsWith('zh');
    bridge.commit(itemsFor(last, handle, zh, editors), last.box);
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
