import type { Rect } from './nodes';

export type SemanticRole =
  | 'radio'
  | 'dialog'
  | 'heading'
  | 'text'
  | 'button'
  | 'code'
  | 'link'
  | 'group'
  | 'list'
  | 'listitem'
  | 'scroll'
  | 'textbox'
  | 'img'
  | 'switch'
  | 'checkbox'
  | 'slider'
  | 'combobox';

export interface Semantics {
  /** Omit this subtree from both projections, including its control labels. */
  private?: boolean;
  checked?: boolean;
  role?: SemanticRole;
  name?: string;
  shortcut?: string;
  /** An explicit semantic equivalent for a custom interactive graphic. */
  onPress?: () => void;
}
export type SemanticAction = 'focus' | 'press' | 'scroll' | 'fill';
export interface SemanticItem {
  id: string;
  role: SemanticRole;
  name: string;
  bounds?: Rect;
  parent?: string;
  disabled?: boolean;
  checked?: boolean;
  filled?: boolean;
  description?: string;
  shortcut?: string;
  /** Replace the entire field value when the host explicitly enables it. */
  fill?: (text: string) => boolean;
  press?: () => void;
  focus?: () => void;
  scroll?: (deltaY: number) => void;
}
export interface SemanticRequest {
  version: string;
  id?: string;
  name?: string;
  action: SemanticAction;
  deltaY?: number;
  text?: string;
}
export type SemanticResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'disposed'
        | 'stale'
        | 'invalid'
        | 'missing'
        | 'ambiguous'
        | 'disabled'
        | 'unsupported'
        | 'unavailable';
    };
export type SemanticNode = Readonly<
  Omit<SemanticItem, SemanticAction> & { actions: readonly SemanticAction[] }
>;
export interface SemanticSnapshot {
  readonly schema: 'motmot/1';
  readonly version: string;
  readonly items: readonly SemanticNode[];
}
export interface SemanticAccess {
  snapshot(): SemanticSnapshot;
  perform(request: SemanticRequest): SemanticResult;
}
export interface SemanticOptions {
  name?: string;
  fixed?: boolean;
  /** Set false to keep the snapshot and action API without attaching a DOM mirror. */
  mirror?: boolean;
  /** The host owns the visual pointer surface and forwards real clicks itself. */
  pointer?: 'host' | 'native';
}
export interface SemanticHost extends SemanticAccess {
  readonly root: HTMLDivElement;
  commit(items: readonly SemanticItem[], size?: { width: number; height: number }): void;
  destroy(): void;
}
declare global {
  interface HTMLCanvasElement {
    readonly motmotSemantics?: SemanticAccess;
  }
}

const tags: Partial<Record<SemanticRole, string>> = {
  button: 'button',
  heading: 'h2',
  text: 'p',
  code: 'pre',
  link: 'a',
};
const roles = new Set<SemanticRole>([
  'radio',
  'dialog',
  'heading',
  'text',
  'button',
  'code',
  'link',
  'group',
  'list',
  'listitem',
  'scroll',
  'textbox',
  'img',
  'switch',
  'checkbox',
  'slider',
  'combobox',
]);
const maxNodes = 2048;
const maxName = 16384;
function normalized(row: SemanticItem): SemanticNode {
  const actions: SemanticAction[] = [];
  const { id, name, role, parent, bounds, disabled, checked, shortcut } = row;
  if (!disabled) {
    if (typeof row.press === 'function') actions.push('press');
    if (typeof row.focus === 'function') actions.push('focus');
    if (typeof row.fill === 'function') actions.push('fill');
    if (typeof row.scroll === 'function') actions.push('scroll');
  }
  const box =
    bounds &&
    Object.freeze({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    });
  // Only copy known scalar fields. Never spread props, handlers or state into a public record.
  return Object.freeze({
    id,
    name: name.slice(0, maxName),
    role,
    actions: Object.freeze(actions),
    ...(box ? { bounds: box } : {}),
    ...(typeof parent === 'string' ? { parent } : {}),
    ...(disabled ? { disabled: true } : {}),
    ...(typeof checked === 'boolean' ? { checked } : {}),
    ...(typeof row.filled === 'boolean' ? { filled: row.filled } : {}),
    ...(typeof row.description === 'string' ? { description: row.description.slice(0, maxName) } : {}),
    ...(typeof shortcut === 'string' ? { shortcut } : {}),
  });
}
function same(a: SemanticNode, b: SemanticNode) {
  return (
    a.id === b.id &&
    a.role === b.role &&
    a.name === b.name &&
    a.parent === b.parent &&
    a.disabled === b.disabled &&
    a.checked === b.checked &&
    a.filled === b.filled &&
    a.description === b.description &&
    a.shortcut === b.shortcut &&
    a.bounds?.x === b.bounds?.x &&
    a.bounds?.y === b.bounds?.y &&
    a.bounds?.width === b.bounds?.width &&
    a.bounds?.height === b.bounds?.height &&
    a.actions.length === b.actions.length &&
    a.actions.every((k, i) => b.actions[i] === k)
  );
}
function visible(b: Rect) {
  return (
    Number.isFinite(b.x) &&
    Number.isFinite(b.y) &&
    Number.isFinite(b.width) &&
    Number.isFinite(b.height) &&
    b.width > 0 &&
    b.height > 0
  );
}
function setAttr(el: HTMLElement, name: string, value: string | undefined) {
  if (el.getAttribute(name) === (value ?? null)) return;
  if (value === undefined) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

let instances = 0;
/** Public low-level adapter for canvas hosts with their own display list. */
export function createSemantics(canvas: HTMLCanvasElement, options: SemanticOptions = {}): SemanticHost {
  return semanticHost(canvas, options, options.mirror !== false);
}
/** @internal */
export function semanticHost(
  canvas: HTMLCanvasElement,
  options: SemanticOptions,
  dom: boolean,
  ready = () => true
): SemanticHost {
  if (dom && canvas.motmotSemantics) throw Error('Canvas already owns a semantics host');
  const binding = new AbortController();
  const document = canvas.ownerDocument;
  const root = document.createElement('div');
  const scope = (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)) + '-' + ++instances;
  const original = canvas.getAttribute('data-motmot-semantics');
  let revision = 0,
    destroyed = false;
  let clientSized = false;
  let width = 0,
    height = 0;
  let index = new Map<string, SemanticItem>();
  const nodes = new Map<string, HTMLElement>();
  let prev = new Map<string, SemanticNode>();
  function snapshot(items: readonly SemanticNode[]): SemanticSnapshot {
    return Object.freeze({
      schema: 'motmot/1',
      version: scope + ':' + revision,
      items: Object.freeze(items),
    });
  }
  let current = snapshot([]);
  const perform = (request: SemanticRequest): SemanticResult => {
    if (destroyed) return { ok: false, reason: 'disposed' };
    if (!ready() || !canvas.isConnected) return { ok: false, reason: 'unavailable' };
    if (!request || request.version !== current.version) return { ok: false, reason: 'stale' };
    const { id, name, action, deltaY } = request;
    if ((id === undefined) === (name === undefined)) return { ok: false, reason: 'invalid' };
    let node = id !== undefined ? prev.get(id) : undefined;
    if (name !== undefined)
      for (const candidate of current.items)
        if (candidate.name === name) {
          if (node) return { ok: false, reason: 'ambiguous' };
          node = candidate;
        }
    if (!node) return { ok: false, reason: 'missing' };
    if (node.disabled) return { ok: false, reason: 'disabled' };
    if (!node.actions.includes(action)) return { ok: false, reason: 'unsupported' };
    // Visibility reads are confined to explicit actions, never the paint or scroll path.
    const surface = canvas as HTMLCanvasElement & {
      checkVisibility?: (options: { checkOpacity: boolean; checkVisibilityCSS: boolean }) => boolean;
    };
    if (
      canvas.closest('[hidden],[inert]') ||
      !canvas.getClientRects().length ||
      (surface.checkVisibility &&
        !surface.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }))
    )
      return { ok: false, reason: 'unavailable' };
    const handler = index.get(node.id)!;
    if (action === 'scroll') {
      if (typeof deltaY !== 'number' || !Number.isFinite(deltaY) || !deltaY)
        return { ok: false, reason: 'invalid' };
      handler.scroll!(deltaY);
    } else if (action === 'fill') {
      if (typeof request.text !== 'string' || request.text.length > maxName)
        return { ok: false, reason: 'invalid' };
      if (!handler.fill!(request.text)) return { ok: false, reason: 'unavailable' };
    } else if (action === 'focus') handler.focus!();
    else handler.press!();
    return { ok: true };
  };
  const access = Object.freeze({ snapshot: () => current, perform });
  let resize: ResizeObserver | undefined;
  if (dom) {
    Object.defineProperty(canvas, 'motmotSemantics', {
      value: access,
      configurable: true,
    });
    canvas.setAttribute('data-motmot-semantics', '1');
    root.dataset.motmotMirror = '1';
    root.setAttribute('role', 'group');
    const label = options.name ?? canvas.getAttribute('aria-label');
    if (label) root.setAttribute('aria-label', label);
    root.style.cssText =
      'position:' +
      (options.fixed ? 'fixed' : 'absolute') +
      ';left:0;top:0;overflow:hidden;contain:strict;opacity:0;pointer-events:none;margin:0;padding:0;border:0;';
    if (!options.fixed && typeof ResizeObserver !== 'undefined') {
      // The observer runs after layout. Commits never synchronously measure the DOM.
      resize = new ResizeObserver(() => {
        if (destroyed || !canvas.isConnected || !current.items.length) return;
        const fixed = getComputedStyle(canvas).position === 'fixed';
        const x = canvas.offsetLeft + canvas.clientLeft,
          y = canvas.offsetTop + canvas.clientTop;
        const w = canvas.clientWidth,
          h = canvas.clientHeight;
        if (root.parentNode !== canvas.parentNode) canvas.after(root);
        if (root.style.position !== (fixed ? 'fixed' : 'absolute'))
          root.style.position = fixed ? 'fixed' : 'absolute';
        for (const [key, n] of [
          ['left', x],
          ['top', y],
          ['width', w],
          ['height', h],
        ] as const) {
          if (root.style[key] !== n + 'px') root.style[key] = n + 'px';
        }
        clientSized = true;
      });
      resize.observe(canvas);
      if (canvas.parentElement) resize.observe(canvas.parentElement);
    }
    const { signal } = binding;
    function itemFor(event: Event) {
      const target = event.target as HTMLElement;
      const id = target.dataset?.motmotId;
      return id && nodes.get(id) === target ? prev.get(id) : undefined;
    }
    if (options.pointer === 'native') {
      // Route real gestures through the same hit-testing, press, selection, and scroll listeners.
      // Programmatic/AT activation instead invokes the named command below (detail === 0).
      let finger: HTMLElement | undefined;
      const delegate = (e: Event) => {
        if (e.defaultPrevented || (e.target !== finger && !itemFor(e))) return;
        const init = { bubbles: false, cancelable: e.cancelable };
        let copy: Event;
        if (e instanceof WheelEvent) copy = new WheelEvent(e.type, e);
        else if (typeof PointerEvent !== 'undefined' && e instanceof PointerEvent)
          copy = new PointerEvent(e.type, e);
        else if (e instanceof MouseEvent) copy = new MouseEvent(e.type, e);
        else if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
          // WebKit expects native TouchLists here. They are also accepted as
          // sequences in Chromium and Firefox, despite the DOM library type.
          copy = new TouchEvent(e.type, {
            ...init,
            touches: e.touches,
            targetTouches: e.targetTouches,
            changedTouches: e.changedTouches,
          } as unknown as TouchEventInit);
        } else return;
        if (!canvas.dispatchEvent(copy)) e.preventDefault();
        if (copy.bubbles) e.stopPropagation();
      };
      for (const event of [
        'pointerover',
        'pointermove',
        'pointerdown',
        'pointerup',
        'pointercancel',
        'mousedown',
        'mousemove',
        'mouseup',
        'dblclick',
        'wheel',
      ])
        root.addEventListener(event, delegate, { passive: false, signal });
      // Touch targets survive removal from the tree. Attach the rest of
      // this gesture to its original row so the next move/end still reaches
      // the canvas after a virtualized row scrolls out of the viewport.
      function releaseFinger() {
        finger?.removeEventListener('touchmove', delegate);
        finger?.removeEventListener('touchend', finish);
        finger?.removeEventListener('touchcancel', finish);
        finger = undefined;
      }
      function finish(e: Event) {
        delegate(e);
        releaseFinger();
      }
      signal.addEventListener('abort', releaseFinger, { once: true });
      root.addEventListener(
        'touchstart',
        (e) => {
          if (e.defaultPrevented || !itemFor(e)) return;
          releaseFinger();
          if (e.touches.length === 1) {
            finger = e.target as HTMLElement;
            finger.addEventListener('touchmove', delegate, { passive: false });
            finger.addEventListener('touchend', finish);
            finger.addEventListener('touchcancel', finish);
          }
          delegate(e);
        },
        { passive: false, signal }
      );
      root.addEventListener(
        'pointerleave',
        (e) => {
          if (e.relatedTarget !== canvas) canvas.dispatchEvent(new PointerEvent('pointerleave', e));
        },
        { signal }
      );
      root.addEventListener('mouseleave', (e) => canvas.dispatchEvent(new MouseEvent('mouseleave', e)), {
        signal,
      });
    }
    root.addEventListener(
      'click',
      (e) => {
        if (e.detail > 0 && options.pointer === 'host') return;
        if (e.detail > 0 && options.pointer === 'native' && itemFor(e)?.actions.includes('focus')) {
          e.stopPropagation();
          if (
            !canvas.dispatchEvent(
              typeof PointerEvent !== 'undefined' && e instanceof PointerEvent
                ? new PointerEvent('click', e)
                : new MouseEvent('click', e)
            )
          )
            e.preventDefault();
          return;
        }
        const node = itemFor(e);
        if (!node) return;
        e.preventDefault();
        if (node.actions.includes('press'))
          perform({ version: current.version, id: node.id, action: 'press' });
        else if (node.actions.includes('focus'))
          perform({ version: current.version, id: node.id, action: 'focus' });
      },
      { signal }
    );
    root.addEventListener(
      'focusin',
      (e) => {
        const node = itemFor(e);
        if (node?.actions.includes('focus'))
          perform({ version: current.version, id: node.id, action: 'focus' });
      },
      { signal }
    );
  }
  function patch(items: readonly SemanticNode[], byId: Map<string, SemanticNode>, resized: boolean) {
    // Expire outgoing rows before matching the surviving order. A one-row
    // scroll should never detach and reinsert the entire visible window.
    for (const [id, el] of nodes) {
      if (!byId.has(id)) {
        nodes.delete(id);
        el.remove();
      }
    }
    let next = root.firstChild;
    for (const item of items) {
      const old = prev.get(item.id);
      let el = nodes.get(item.id);
      if (!el || old?.role !== item.role) {
        if (el) {
          if (next === el) next = el.nextSibling;
          el.remove();
        }
        el = document.createElement(tags[item.role] ?? 'div');
        el.dataset.motmotId = item.id;
        el.dataset.motmotRole = item.role;
        el.style.cssText =
          'position:absolute;box-sizing:border-box;overflow:hidden;white-space:pre-wrap;padding:0;margin:0;border:0;';
        if (!tags[item.role] || item.role === 'link')
          el.setAttribute('role', item.role === 'scroll' ? 'region' : item.role);
        nodes.set(item.id, el);
      }
      if (old !== item || resized) {
        const text = item.role === 'textbox' ? '' : item.name;
        if (el.textContent !== text) el.textContent = text;
        if (!tags[item.role] || item.role === 'link') setAttr(el, 'aria-label', item.name);
        const focusable = item.actions.length || item.role === 'button' || item.role === 'link';
        setAttr(el, 'tabindex', focusable ? '-1' : undefined);
        setAttr(el, 'aria-disabled', item.disabled ? 'true' : undefined);
        setAttr(el, 'aria-checked', item.checked === undefined ? undefined : String(item.checked));
        setAttr(el, 'aria-keyshortcuts', item.shortcut);
        if (item.role === 'button') {
          const button = el as HTMLButtonElement;
          if (button.type !== 'button') button.type = 'button';
          if (button.disabled !== !!item.disabled) button.disabled = !!item.disabled;
        }
        if (options.pointer === 'native') {
          // Keep pointer capture on custom painters. Popovers recognize
          // their original canvas on window's pointerdown capture listener.
          const interactive = item.role !== 'combobox' && item.actions.includes('focus');
          el.style.pointerEvents = interactive ? 'auto' : 'none';
          el.style.cursor = item.role === 'textbox' ? 'text' : 'pointer';
        }
        const b = item.bounds;
        if (b && options.pointer === 'native' && width && height) {
          el.style.left = (b.x / width) * 100 + '%';
          el.style.top = (b.y / height) * 100 + '%';
          el.style.width = (b.width / width) * 100 + '%';
          el.style.height = (b.height / height) * 100 + '%';
        } else {
          el.style.left = (b?.x ?? 0) + 'px';
          el.style.top = (b?.y ?? 0) + 'px';
          el.style.width = (b?.width ?? 1) + 'px';
          el.style.height = (b?.height ?? 1) + 'px';
        }
      }
      if (next !== el) root.insertBefore(el, next);
      next = el.nextSibling;
    }
  }
  return {
    ...access,
    root,
    commit(rows, size) {
      if (destroyed) return;
      const items: SemanticNode[] = [];
      const listeners = new Map<string, SemanticItem>(),
        byId = new Map<string, SemanticNode>();
      let changed = false;
      for (const row of rows) {
        if (items.length >= maxNodes) break;
        if (
          typeof row.name !== 'string' ||
          !row.id ||
          typeof row.id !== 'string' ||
          !roles.has(row.role) ||
          (row.bounds && !visible(row.bounds))
        )
          continue;
        if (listeners.has(row.id)) throw Error('Duplicate semantics id: ' + row.id);
        const item = normalized(row),
          old = prev.get(row.id);
        const node = old && same(old, item) ? old : item;
        if (current.items[items.length] !== node) changed = true;
        listeners.set(row.id, {
          ...node,
          press: row.press,
          fill: row.fill,
          focus: row.focus,
          scroll: row.scroll,
        });
        items.push(node);
        byId.set(node.id, node);
      }
      const resized = !!size && (width !== size.width || height !== size.height);
      if (size) {
        width = size.width;
        height = size.height;
      }
      index = listeners;
      if (dom && items.length) {
        if (root.parentNode !== canvas.parentNode) canvas.after(root);
        if (size && !clientSized) {
          const w = size.width + 'px',
            h = size.height + 'px';
          if (root.style.width !== w) root.style.width = w;
          if (root.style.height !== h) root.style.height = h;
        }
      }
      if (!changed && !resized && items.length === current.items.length) return;
      revision++;
      current = snapshot(items);
      if (dom) {
        patch(items, byId, resized);
        if (!items.length) root.remove();
      }
      prev = byId;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      revision++;
      current = snapshot([]);
      binding.abort();
      resize?.disconnect();
      root.remove();
      root.replaceChildren();
      nodes.clear();
      index.clear();
      prev.clear();
      if (dom && canvas.motmotSemantics === access) {
        Reflect.deleteProperty(canvas, 'motmotSemantics');
        setAttr(canvas, 'data-motmot-semantics', original ?? undefined);
      }
    },
  };
}
