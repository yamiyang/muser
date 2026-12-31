import type { Scope, Update } from './native';
import type { RenderNode, Brush } from 'motmot/core';
import { layout, type LayoutBox, type LayoutNode } from 'motmot-layout';
import { Label } from './label';
import { brushMeasure } from 'motmot-text';
import { defaultTheme } from 'motmot-ui';
import { ScrollState } from './scroll';
import type {
  Base,
  Handle,
  Rect,
  ScrollProps,
  TextProps,
  EditorProps,
  ControlProps,
  Node,
  Style,
} from './nodes';

export type Props = Base &
  TextProps &
  ScrollProps &
  Partial<EditorProps> &
  Partial<ControlProps<object>> & { text?: string; onClick?: () => void };
export interface Statistics {
  batches: number;
  batchedPainters: number;
  replays: number;
  renders: number;
  draws: number;
  nodes: number;
  measured: number;
  layouts: number;
  frames: number;
  paintedText: number;
  visited: number;
}
export interface Live {
  drawing?: import('./batch').Drawing;
  id: number;
  current?: Branch;
  target?: Handle;
  element?: RenderNode;
  picture?: import('./batch').LeafPicture;
  declared?: Props;
  scroll?: ScrollState;
  release?: () => void;
  notified?: number;
}
export interface Branch extends LayoutNode {
  input?: Node;
  scopes?: Scope[];
  spec: Node;
  props: Props;
  readonly live: Live;
  readonly style: Style;
  children: Branch[];
  parent?: Branch;
  box: LayoutBox;
  label?: Label;
  /** A token for repainting this group, independent of its position. */
  paint?: object;
  range?: [number, number];
  selectionIndex?: number;
  /** Skip unlabelled graphics subtrees when projecting a committed viewport. */
  semanticTree?: boolean;
}
export function invalidate(node?: Branch) {
  while (node) {
    node.paint = undefined;
    node = node.parent;
  }
}
export function rect(node: Branch): Rect {
  let { x, y, width, height } = node.box;
  for (let parent = node.parent; parent; parent = parent.parent) {
    x += parent.box.x;
    y += parent.box.y - (parent.live.scroll?.offset ?? 0);
  }
  return { x, y, width, height };
}
export function metrics(scroll: ScrollState) {
  return {
    scrollTop: scroll.offset,
    scrollHeight: scroll.contentHeight,
    clientHeight: scroll.viewportHeight,
  };
}
export function windowOf(node: Branch): [number, number] {
  const s = node.live.scroll;
  return s ? s.visible() : [0, node.children.length];
}
export function hit(node: Branch, x: number, y: number): Branch {
  const [start, end] = windowOf(node);
  y += node.live.scroll?.offset ?? 0;
  for (let i = end - 1; i >= start; i--) {
    const child = node.children[i],
      b = child.box;
    if (x >= b.x && y >= b.y && x < b.x + b.width && y < b.y + b.height) return hit(child, x - b.x, y - b.y);
  }
  return node;
}
export function insets(s: Style) {
  const p = s.padding ?? 0;
  return {
    left: s.paddingLeft ?? p,
    top: s.paddingTop ?? p,
    right: s.paddingRight ?? p,
    bottom: s.paddingBottom ?? p,
  };
}
function font(s: Style) {
  return (s.fontWeight ?? 400) + ' ' + (s.fontSize ?? 15) + 'pr ' + (s.fontFamily ?? 'system-ui, sans-serif');
}
function shallow(a: object | undefined, b: object | undefined) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) => Object.prototype.hasOwnProperty.call(b, k) && Object.is(Reflect.get(a, k), Reflect.get(b, k))
    )
  );
}

// With fixed main sizes, default cross-axis stretch and no overflow, both
// axes are known on descent. Work only on the plain style snapshots. If any
// constraint needs flex distribution or measurement, discard the tentative
// boxes and let the layout engine solve the entire tree, exactly once.
function fixedBoxes(node: Branch, width: number, height: number, x = 0, y = 0): LayoutBox | undefined {
  if (
    node.measure ||
    !Number.isSafeInteger(width) ||
    width < 0 ||
    !Number.isSafeInteger(height) ||
    height < 0
  )
    return;
  const style = node.style;
  for (const key in style) {
    if (
      key !== 'width' &&
      key !== 'height' &&
      key !== 'flexDirection' &&
      key !== 'gap' &&
      key !== 'backgroundColor' &&
      key !== 'borderRadius'
    )
      return;
  }
  const row = style.flexDirection === 'row';
  if (!row && style.flexDirection !== undefined && style.flexDirection !== 'column') return;
  const gap = style.gap ?? 0;
  if (!Number.isSafeInteger(gap) || gap < 0) return;
  const children: LayoutBox[] = [];
  let cursor = 0;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    const w = !row && child.style.width === undefined ? width : child.style.width;
    const h = row && child.style.height === undefined ? height : child.style.height;
    if (typeof w !== 'number' || typeof h !== 'number') return;
    const next = cursor + (row ? w : h);
    if (next > (row ? width : height)) return;
    const box = fixedBoxes(child, w, h, row ? cursor : 0, row ? 0 : cursor);
    if (!box) return;
    children.push(box);
    cursor = next + gap;
  }
  return { x, y, width, height, children };
}

// All validation, measurement and layout run on a draft. No live refs, scroll
// offsets, event handlers or component state change until the draft succeeds.
export function plan(
  roots: readonly Node[],
  previous: Branch | undefined,
  width: number,
  height: number,
  brush: Brush,
  ratio: number,
  allocate: () => number,
  stats: Statistics,
  force: boolean,
  transaction: Update
) {
  const live = previous ? new Set<Live>() : undefined;
  let count = 0;
  const byKey = new Map<number, Live>();
  const ids = new Map<string, Live>();
  const selection: Branch[] = [];
  const scrollers: Branch[] = [];
  const widgets: Branch[] = [];
  const retired: Branch[] = [];
  const changed: Branch[] = [];
  const spec: Node = { type: 'view', props: {}, children: roots };
  function visit(spec: Node, old?: Branch, parent?: Branch): Branch {
    let scopes: Scope[] | undefined;
    const input = spec;
    if (spec.type === 'component' || spec.type === 'painter') {
      const resolved = transaction.expand(spec, old);
      old = resolved.old;
      spec = resolved.spec;
      scopes = resolved.chain;
    } else if (old?.scopes) old = undefined;
    const props: Props = spec.props;
    const kind = spec.type;
    if (old && (old.spec.type !== kind || old.props.component !== props.component)) old = undefined;
    const identity: Live = old?.live ?? {
      id: allocate(),
      scroll: kind === 'scroll' ? new ScrollState() : undefined,
    };
    live?.add(identity);
    count++;
    if (typeof props.key === 'number') byKey.set(props.key, identity);
    if (props.testId !== undefined) {
      if (ids.has(props.testId)) throw Error('Duplicate testId: ' + props.testId);
      ids.set(props.testId, identity);
    }
    const style: Style = { ...props.style };
    if (kind === 'row') style.flexDirection = 'row';
    if (kind === 'column' || kind === 'scroll') style.flexDirection = 'column';
    if (style.flex !== undefined) {
      style.flexGrow = style.flex;
      style.flexBasis = 0;
    }
    if (parent?.live.scroll) style.flexShrink = 0;
    const node: Branch = { spec, props, live: identity, style, children: [], parent, box: undefined! };
    if (scopes) {
      node.input = input;
      node.scopes = scopes;
    }
    if (
      props.semantics ||
      kind === 'scroll' ||
      kind === 'text' ||
      kind === 'input' ||
      kind === 'textarea' ||
      kind === 'button' ||
      kind === 'control'
    )
      node.semanticTree = true;
    if (kind === 'scroll') scrollers.push(node);
    if (kind === 'input' || kind === 'textarea' || kind === 'button' || kind === 'control')
      widgets.push(node);
    if (kind === 'text') {
      if (props.selectable) node.selectionIndex = selection.push(node) - 1;
      const value = props.text ?? '',
        typeface = font(style),
        lineHeight = style.lineHeight ?? Math.ceil((style.fontSize ?? 15) * 1.4);
      if (!Number.isFinite(lineHeight) || lineHeight <= 0) throw RangeError('Invalid lineHeight');
      if (!force) node.label = old?.label;
      node.measure = (w) => {
        const label = node.label;
        if (
          label &&
          label.value === value &&
          label.font === typeface &&
          label.lineHeight === lineHeight &&
          label.limit === w
        )
          return label;
        return (node.label = new Label(value, typeface, lineHeight, w, brush, ratio, stats));
      };
    } else if (kind === 'button') {
      node.measure = () => ({
        width:
          Math.ceil(brushMeasure(brush, ratio, props.theme?.font ?? defaultTheme.font)(props.text ?? '')) +
          32,
        height: 40,
      });
    } else if (kind === 'input' || kind === 'textarea') {
      node.measure = () => ({ width: 180, height: kind === 'input' ? 40 : 82 });
    } else if (kind === 'control') {
      node.measure = props.measure;
    }
    if (spec.children.length) {
      const byKey = new Map<string | number, Branch>();
      if (old)
        for (const item of old.children) {
          const key = (item.input ?? item.spec).props.key;
          if (key !== undefined) byKey.set(key, item);
        }
      const seen = new Set<string | number>();
      node.children = spec.children.map((child, i) => {
        const key = child.props.key;
        if (key !== undefined && seen.has(key)) throw Error('Duplicate sibling key: ' + key);
        if (key !== undefined) seen.add(key);
        const match = key === undefined ? old?.children[i] : byKey.get(key);
        const branch = visit(
          child,
          (match?.input ?? match?.spec)?.props.key === key ? match : undefined,
          node
        );
        if (branch.semanticTree) node.semanticTree = true;
        return branch;
      });
    }
    return node;
  }
  const root = visit(spec, previous);
  const boxes = fixedBoxes(root, width, height) ?? layout(root, width, height);
  function resolve(node: Branch, box: LayoutBox) {
    node.box = box;
    const old = node.live.current;
    if (node.spec.type === 'text') {
      const inset = insets(node.style);
      node.measure!(Math.max(0, box.width - inset.left - inset.right));
    }
    // Layout measurements can close over a user-provided node. Never retain the previous tree.
    if (node.measure) node.measure = undefined;
    for (let i = 0; i < node.children.length; i++) resolve(node.children[i], box.children[i]);
    if (old?.props.ref !== node.props.ref) changed.push(node);
    if (
      old &&
      !force &&
      old.box.width === box.width &&
      old.box.height === box.height &&
      shallow(old.style, node.style) &&
      old.props.text === node.props.text &&
      node.children.length === old.children.length &&
      node.children.every((child, i) => {
        const prior = old.children[i];
        return (
          child.live === prior.live &&
          child.paint &&
          child.paint === prior.paint &&
          child.box.x === prior.box.x &&
          child.box.y === prior.box.y
        );
      })
    ) {
      // Only compare leaf props including callbacks for native controls.
      if (node.spec.type === 'text' || node.children.length || shallow(node.props, old.props))
        node.paint = old.paint;
    }
    node.paint ??= {};
  }
  resolve(root, boxes);
  function collect(node: Branch) {
    for (const child of node.children) collect(child);
    if (!live!.has(node.live)) retired.push(node);
  }
  if (previous) collect(previous);
  stats.nodes = count - 1;
  stats.layouts++;
  return { root, scopes: transaction.scopes, byKey, ids, widgets, changed, retired, selection, scrollers };
}
export type Plan = ReturnType<typeof plan>;

// A controlled edit changes leaf paint and event handlers, not message layout.
// Validate the entire candidate path before changing any retained declaration.
// Unknown measurements and all structural changes take the full draft path.
// Width must be independent of text at every level up to the first
// explicit constraint. An intrinsic-width row or auto-height label falls back.
function fixedText(node: Branch) {
  if (typeof node.style.height !== 'number' || node.props.selectable) return false;
  for (let child = node; child.parent; child = child.parent) {
    const s = child.style,
      p = child.parent.style;
    if (typeof s.width === 'number') return true;
    if (s.position === 'absolute' || p.flexDirection === 'row') return false;
    if ((s.alignSelf === 'auto' || !s.alignSelf ? p.alignItems ?? 'stretch' : s.alignSelf) !== 'stretch')
      return false;
  }
  return true;
}

type Edit = { node: Branch; spec: Node; ancestor?: Branch };
function stageEdits(root: Branch, nextRoot: Node, edits: Edit[]) {
  function visit(node: Branch, next: Node): boolean {
    if (node !== root && node.input?.type === 'component') return node.input === next;
    if (next.type === 'component') return false;
    if (node.spec === next) return true;
    if (node.spec.type !== next.type || node.children.length !== next.children.length) return false;
    const a = node.props,
      b: Props = next.props;
    if (
      a.key !== b.key ||
      a.testId !== b.testId ||
      a.ref !== b.ref ||
      a.onMount !== b.onMount ||
      !shallow(a.semantics, b.semantics) ||
      !shallow(a.style, b.style)
    )
      return false;
    switch (next.type) {
      case 'painter': {
        // Painter props have no intrinsic measure. Stable bounds allow
        // ordinary values as well as signals without a second layout.
        const scope = node.scopes![node.scopes!.length - 1];
        if (!scope.matches(next)) return false;
        if (!scope.sameProps(b)) edits.push({ node, spec: next });
        return true;
      }
      case 'text':
        if (a.selectable !== b.selectable) return false;
        if (a.text === b.text) return true;
        if (!fixedText(node)) return false;
        edits.push({ node, spec: next });
        return true;
      case 'control':
        return false;
      case 'button':
        if (a.text !== b.text || a.theme?.font !== b.theme?.font) return false;
        break;
      case 'scroll':
        if (
          a.maintainVisibleContentPosition !== b.maintainVisibleContentPosition ||
          a.followEnd !== b.followEnd ||
          a.onScroll !== b.onScroll
        )
          return false;
        break;
    }
    const before = edits.length;
    for (let i = 0; i < next.children.length; i++)
      if (!visit(node.children[i], next.children[i])) return false;
    if (
      edits.length !== before ||
      next.type === 'button' ||
      next.type === 'input' ||
      next.type === 'textarea'
    )
      edits.push({ node, spec: next });
    return true;
  }
  return visit(root, nextRoot);
}

// Independent siblings may share a signal. Stage every change first. A dirty
// ancestor can remove a descendant or change its props, so plan that case
// from the top and never evaluate a child against an obsolete parent.
export function updateControls(root: Branch, roots: readonly Node[], transaction: Update, local?: Scope[]) {
  const edits: Edit[] = [];
  if (local) {
    const owners = local.length > 1 ? new Set(local.map((s) => s.owner)) : undefined;
    for (const scope of local) {
      const node = scope.owner?.current,
        chain = node?.scopes;
      if (!chain || !node) return;
      const last = chain.length - 1;
      if (chain[chain[last].painter ? last - 1 : last] !== scope) return;
      if (owners) for (let p = node.parent; p; p = p.parent) if (owners.has(p.live)) return;
    }
    for (const scope of local) {
      const node = scope.owner!.current!;
      const before = edits.length;
      if (!stageEdits(node, transaction.preview(scope), edits)) return;
      if (edits.length !== before) edits[before].ancestor = node.parent;
    }
  } else if (!stageEdits(root, { type: 'view', props: {}, children: roots }, edits)) return;
  const widgets: Branch[] = [];
  for (const { node, spec, ancestor } of edits) {
    if (ancestor) invalidate(ancestor);
    if (spec.type === 'button' || spec.type === 'input' || spec.type === 'textarea') widgets.push(node);
    node.spec = spec;
    node.props = spec.props;
    if (spec.type === 'painter') {
      if (node.input?.type === 'painter') node.input = spec;
      const scope = node.scopes![node.scopes!.length - 1];
      scope.output = spec;
      scope.props = spec.props;
    }
    if (node.label) node.label = node.label.withValue(node.props.text ?? '');
    node.paint = undefined;
  }
  return widgets;
}
