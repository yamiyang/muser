import type { RenderNode } from '../render/node';
import { localPoint, type Placement } from '../render/renderTree';

/** Logical pixels relative to the parent region, or to the owning element. */
export interface InspectorRegion {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  children?: readonly InspectorRegion[];
}

export interface Entry {
  element: RenderNode;
  parent?: Entry;
  placement?: Placement;
  region: boolean;
  name: string;
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  children: Entry[];
}

// Do not stringify arbitrary objects (getters, custom toJSON, cycles, DOM editors).
// Keep a single, already redacted primitive representation for display and copy.
const secret =
  /pass(word|wd|phrase|code)?|pwd|secret|token|auth|cookie|session|credential|signature|bearer|api.?key|private.?key|access.?key|otp|^(pin|key)$|input|textarea|密码|令牌/i;
const credential =
  /(?:https?:|\/\/|[?&][^ ]+=|\S+:\S+@|(?:bearer|basic)\s+|eyJ[\w-]+\.[\w-]+\.|(?:pass\w*|secret|token|auth\w*|api.?key|cookie)\s*[:=])/i;
const hidden = '[redacted]';

function label(text: string) {
  return text.length > 256 || credential.test(text) ? hidden : text.slice(0, 100);
}

function own(object: object, key: string) {
  return Object.getOwnPropertyDescriptor(object, key)?.value;
}

export function properties(object: object, field = false) {
  const rows: { key: string; value: string; copyable: boolean }[] = [];
  const control = field || own(object, 'type') === 'password' || own(object, 'password') === true;
  for (const key of Object.keys(object).slice(0, 80)) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor || !('value' in descriptor)) continue;
    const value: unknown = descriptor.value;
    const sensitive =
      secret.test(key) ||
      (control && /value|text|content/i.test(key)) ||
      (typeof value === 'string' &&
        (control || value.length > 1024 || /value/i.test(key) || credential.test(value)));
    const primitive =
      value === null || ['undefined', 'number', 'string', 'boolean', 'bigint'].includes(typeof value);
    const text = sensitive
      ? hidden
      : primitive
      ? String(value)
      : Array.isArray(value)
      ? '[array]'
      : `[${typeof value}]`;
    rows.push({ key: label(key), value: text, copyable: primitive && !sensitive });
  }
  return rows;
}

export function inputs(element: RenderNode) {
  const props = own(element, 'props'),
    state = own(element, 'state');
  const field =
    /input|textarea/i.test(className(element)) ||
    !!(props && (own(props, 'password') === true || own(props, 'type') === 'password'));
  return { Props: props ? properties(props, field) : [], State: state ? properties(state, field) : [] };
}

function className(element: RenderNode) {
  const ctor = own(Object.getPrototypeOf(element), 'constructor');
  return label((ctor && own(ctor, 'name')) || 'RenderNode');
}

export function snapshot(
  roots: readonly RenderNode[],
  regions?: (element: RenderNode) => readonly InspectorRegion[]
) {
  function visit(
    element: RenderNode,
    index: number,
    parent?: Entry,
    placement?: Placement,
    region?: InspectorRegion
  ): Entry {
    const name = region ? label(region.name) : className(element);
    const entry: Entry = {
      element,
      parent,
      placement,
      region: !!region,
      name,
      path: `${parent?.path ?? ''}/${name.replace(/\//g, '∕')}[${index}]`,
      x: region?.x ?? placement?.x ?? 0,
      y: region?.y ?? placement?.y ?? 0,
      width: region?.width ?? placement?.w ?? element.config.width,
      height: region?.height ?? placement?.h ?? element.config.height,
      children: [],
    };
    // The same child can be pasted more than once with different geometry.
    // Follow each committed copy, never childMap or the child's latest layout.
    if (!region) {
      for (const p of placement?.nested ?? element.view.placements) {
        if (!p.child.disposed) entry.children.push(visit(p.child, entry.children.length, entry, p));
      }
    }
    const marks = region ? region.children : regions?.(element);
    for (const mark of marks ?? []) {
      entry.children.push(visit(element, entry.children.length, entry, undefined, mark));
    }
    return entry;
  }
  return roots.filter((root) => !root.disposed).map((root, i) => visit(root, i));
}

export function pick(entry: Entry, x: number, y: number): Entry | undefined {
  if (!(x >= 0 && y >= 0 && x < entry.width && y < entry.height)) return;
  for (let i = entry.children.length - 1; i >= 0; i--) {
    const child = entry.children[i];
    const point = child.placement ? localPoint(child.placement, x, y) : { x: x - child.x, y: y - child.y };
    const hit = point && pick(child, point.x, point.y);
    if (hit) return hit;
  }
  return entry;
}
