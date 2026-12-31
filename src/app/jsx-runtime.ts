import type { Base, Node } from './nodes';
export { Fragment } from './primitives';

export namespace JSX {
  export type Element = Node;
  export interface ElementChildrenAttribute {
    children: unknown;
  }
  export interface IntrinsicAttributes {
    key?: Base['key'];
  }
  export interface IntrinsicElements {}
}

type Factory<P extends object> = (props: P) => Node;

/** JSX constructs the same native declarations as direct TypeScript calls. */
export function jsx<P extends object>(factory: Factory<P>, props: P, key?: Base['key']): Node {
  if (typeof factory !== 'function') {
    throw new TypeError('Unsupported native Motmot tag <' + String(factory) + '>. Use a Motmot component.');
  }
  const identity = key ?? (props as Base).key;
  const node = factory(key === undefined ? props : { ...props, key });
  if (!node || typeof node.type !== 'string' || !node.props || !Array.isArray(node.children)) {
    throw new TypeError('A Motmot component must return a native node');
  }
  // A wrapper component can omit forwarding its key. Leave cached declarations intact.
  if (identity === undefined || node.props.key === identity) return node;
  return { ...node, props: { ...node.props, key: identity } };
}
export const jsxs = jsx;

// TypeScript and esbuild use the classic call for a key after a spread.
export function createElement<P extends object>(
  factory: Factory<P>,
  props: P | null,
  ...children: unknown[]
): Node {
  const next = !children.length
    ? props ?? {}
    : { ...props, children: children.length === 1 ? children[0] : children };
  return jsx(factory, next as P);
}
