import type { Scope, Update } from './native';
import type { RenderNode, Brush } from 'motmot/core';
import { layout, type LayoutBox, type LayoutNode } from 'motmot-layout';
import { compile, resolveClasses } from './utilities';
import { Label } from './label';
import { brushMeasure } from 'motmot-text';
import { Typography, defaultTheme, type TypographyProps } from 'motmot-ui';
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
  Omit<ScrollProps, 'onClick'> &
  Partial<EditorProps> &
  Partial<ControlProps<object>> & {
    pressableDisabled?: boolean;
    coverPadding?: boolean;
    gridRow?: boolean;
    modal?: () => void;
    text?: string;
    onClick?: () => void;
  };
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
  hover?: boolean;
  pressed?: boolean;
  linkHover?: number;
  linkFocus?: number;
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
  groupTargets?: Branch[];
  providesText?: boolean;
  textParent?: Branch;
  textTargets?: Branch[];
  restyle?: () => boolean;

  input?: Node;
  scopes?: Scope[];
  spec: Node;
  props: Props;
  readonly live: Live;
  readonly style: Style;
  children: Branch[];
  parent?: Branch;
  box: Rect;
  label?: Label;
  /** A token for repainting this group, independent of its position. */
  paint?: object;
  range?: [number, number];
  selectionIndex?: number;
  flowIndex?: number;
  /** Skip unlabelled graphics subtrees when projecting a committed viewport. */
  semanticTree?: boolean;
}
export function within(node: Branch, ancestor: Branch) {
  for (let p: Branch | undefined = node; p; p = p.parent) if (p === ancestor) return true;
  return false;
}
export function invalidate(node?: Branch) {
  while (node) {
    node.paint = undefined;
    node = node.parent;
  }
}
const typography = [
  'fontSize',
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'lineHeight',
  'textAlign',
  'color',
  'textDecoration',
] as const;
const paintKeys = ['backgroundColor', 'borderColor', 'color', 'textDecoration'] as const;
function inheritText(target: Style, ancestor?: Branch) {
  for (let p = ancestor; p; p = p.textParent) {
    for (const key of typography)
      if (target[key] === undefined && p.style[key] !== undefined) Reflect.set(target, key, p.style[key]);
  }
}
// Resolve typography along styled containers only. Keep existing imperative
// styles local on trees that never opted into utilities. Dynamic parents
// subscribe only their dependent labels, not every branch in the scene.
function attachVariants(
  node: Branch,
  classes: ReturnType<typeof compile> | undefined,
  width: number,
  dark: boolean
) {
  const parent = node.parent;
  const text = node.spec.type === 'text';
  if (classes?.group) node.groupTargets = [];
  const dynamic = classes?.interactive || classes?.grouped;
  if (dynamic && !['view', 'row', 'column', 'scroll', 'text'].includes(node.spec.type))
    throw new TypeError('Use a native container, Text or Pressable for interaction utilities');
  const dynamicInk =
    dynamic &&
    classes?.variants.some(
      (r) => r.flags.length && (r.style.color !== undefined || r.style.textDecoration !== undefined)
    );
  if (dynamicInk && !text) node.textTargets = [];
  const ancestor = parent?.providesText ? parent : parent?.textParent;
  let subscribed = false;
  if (text) {
    inheritText(node.style, ancestor);
    for (let p = ancestor; p; p = p.textParent) {
      if (p.textTargets) {
        p.textTargets.push(node);
        subscribed = true;
      }
    }
  } else if (classes && (dynamicInk || typography.some((k) => node.style[k] !== undefined))) {
    // The next descendant needs this container and its inherited defaults.
    node.textParent = ancestor;
    node.providesText = true;
  } else if (ancestor) node.textParent = ancestor;
  if (!dynamic && !subscribed) return;
  let group: Branch | undefined;
  if (classes?.grouped) {
    group = parent;
    while (group && !group.groupTargets) group = group.parent;
    group?.groupTargets?.push(node);
  }
  node.restyle = () => {
    const disabled = node.props.pressableDisabled;
    const groupDisabled = group?.props.pressableDisabled;
    const next = classes
      ? resolveClasses(
          classes,
          {
            width,
            dark,
            disabled,
            hover: !disabled && node.live.hover,
            active: !disabled && node.live.pressed,
            groupHover: !groupDisabled && group?.live.hover,
            groupActive: !groupDisabled && group?.live.pressed,
            groupDisabled,
          },
          node.props.style
        )
      : { ...node.props.style };
    if (text) inheritText(next, ancestor);
    let changed = false;
    const inkChanged = next.color !== node.style.color || next.textDecoration !== node.style.textDecoration;
    for (const key of paintKeys) {
      if (next[key] === node.style[key]) continue;
      if (next[key] === undefined) delete node.style[key];
      else Reflect.set(node.style, key, next[key]);
      changed = true;
    }
    if (inkChanged && node.textTargets) for (const target of node.textTargets) target.restyle?.();
    if (changed) invalidate(node);
    return changed;
  };
  node.restyle();
}
export function setInteraction(live: Live, field: 'hover' | 'pressed', value: boolean) {
  if (!!live[field] === value) return false;
  live[field] = value;
  const node = live.current;
  let changed = node?.restyle?.() ?? false;
  if (node?.groupTargets) for (const target of node.groupTargets) if (target.restyle?.()) changed = true;
  return changed;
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
  return (
    (s.fontStyle === 'italic' ? 'italic ' : '') +
    (s.fontWeight ?? 400) +
    ' ' +
    (s.fontSize ?? 15) +
    'pr ' +
    (s.fontFamily ?? 'system-ui, sans-serif')
  );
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

// Leaf nodes never mutate their children array, so they can share this one.
const emptyChildren: Branch[] = [];

// With fixed main sizes, default cross-axis stretch and no overflow, both
// axes are known on descent. Work only on the plain style snapshots. If any
// constraint needs flex distribution or measurement, discard the tentative
// boxes and let the layout engine solve the entire tree, exactly once.
function placeFixed(node: Branch, width: number, height: number, cursor: number) {
  if (node.measure) return false;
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
      return false;
  }
  const direction = style.flexDirection;
  if (direction !== undefined && direction !== 'column' && direction !== 'row') return false;
  const gap = style.gap ?? 0;
  if (!Number.isSafeInteger(gap) || gap < 0) return false;
  const parent = node.parent;
  const row = parent?.style.flexDirection === 'row';
  if (parent) {
    const w = !row && style.width === undefined ? parent.box.width : style.width;
    const h = row && style.height === undefined ? parent.box.height : style.height;
    if (typeof w !== 'number' || typeof h !== 'number') return false;
    if (cursor + (row ? w : h) > (row ? parent.box.width : parent.box.height)) return false;
    width = w;
    height = h;
  }
  if (!Number.isSafeInteger(width) || width < 0 || !Number.isSafeInteger(height) || height < 0) return false;
  node.box = { x: row ? cursor : 0, y: row ? 0 : cursor, width, height };
  return true;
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
  transaction: Update,
  prefersDark: () => boolean
) {
  const live = previous ? new Set<Live>() : undefined;
  let fixed = true;
  const attaching: Branch[] = [];
  const byKey = new Map<number, Live>();
  const ids = new Map<string, Live>();
  const selection: Branch[] = [];
  const scrollers: Branch[] = [];
  const widgets: Branch[] = [];
  const retired: Branch[] = [];
  const changed: Branch[] = [];
  let modal: Branch | undefined;
  const spec: Node = { type: 'view', props: {}, children: roots };
  function visit(spec: Node, old?: Branch, parent?: Branch, cursor = 0): Branch {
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
    if (typeof props.key === 'number') byKey.set(props.key, identity);
    if (props.testId !== undefined) {
      if (ids.has(props.testId)) throw Error('Duplicate testId: ' + props.testId);
      ids.set(props.testId, identity);
    }
    const classes = props.className ? compile(props.className) : undefined;
    const dark = !!classes?.variants.some((rule) => rule.dark) && prefersDark();
    const style: Style = classes ? resolveClasses(classes, { width, dark }, props.style) : { ...props.style };
    if (parent && props.gridRow) style.gap = parent.style.columnGap ?? parent.style.gap;
    if (parent && props.coverPadding) {
      const pad = insets(parent.style);
      style.left = -pad.left;
      style.right = -pad.right;
      style.top = -pad.top;
      style.bottom = -pad.bottom;
    }
    if (kind === 'row') style.flexDirection = 'row';
    if (kind === 'column' || kind === 'scroll') style.flexDirection = 'column';
    const axisGap = style.flexDirection === 'row' ? style.columnGap : style.rowGap;
    if (axisGap !== undefined) {
      if (style.columnGap === undefined) style.columnGap = style.gap ?? 0;
      style.gap = axisGap;
    }
    if (style.flex !== undefined) {
      style.flexGrow = style.flex;
      style.flexBasis = 0;
    }
    if (parent?.live.scroll) style.flexShrink = 0;
    const node: Branch = {
      spec,
      props,
      live: identity,
      style,
      children: emptyChildren,
      parent,
      box: undefined!,
      input: scopes ? input : undefined,
      scopes,
      paint: previous ? undefined : {},
    };
    if (classes || parent?.providesText || parent?.textParent) attachVariants(node, classes, width, dark);
    attaching.push(node);
    if (props.modal) {
      if (modal) throw Error('Only one Dialog can be open at a time');
      modal = node;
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
      if (props.runs && props.runs.map((r) => r.text).join('') !== props.text)
        throw TypeError('RichText runs must match text');
      if (props.runs?.some((r) => r.onClick)) widgets.push(node);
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
          label.runs === props.runs &&
          label.value === value &&
          label.font === typeface &&
          label.align === style.textAlign &&
          label.lineHeight === lineHeight &&
          label.limit === w
        )
          return label;
        return (node.label = new Label(
          value,
          typeface,
          lineHeight,
          w,
          brush,
          ratio,
          stats,
          props.runs,
          style.textAlign
        ));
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
      if (!node.measure && props.component === Typography) {
        const t = props.props as TypographyProps;
        if (t.maxLines === 1) {
          const measure = brushMeasure(brush, ratio, t.font ?? t.theme?.font ?? defaultTheme.font);
          node.measure = () => ({
            width: Math.ceil(measure(t.text) * ratio) / ratio,
            height: t.lineHeight ?? 22,
          });
        }
      }
    }
    if (fixed) fixed = placeFixed(node, width, height, cursor);
    if (spec.children.length) {
      let offset = 0;
      const byKey = old && new Map<string | number, Branch>();
      if (old && byKey)
        for (const item of old.children) {
          const key = (item.input ?? item.spec).props.key;
          if (key !== undefined) byKey.set(key, item);
        }
      const seen = new Set<string | number>();
      node.children = spec.children.map((child, i) => {
        const key = child.props.key;
        if (key !== undefined && seen.has(key)) throw Error('Duplicate sibling key: ' + key);
        if (key !== undefined) seen.add(key);
        const match = key === undefined ? old?.children[i] : byKey?.get(key);
        const branch = visit(
          child,
          (match?.input ?? match?.spec)?.props.key === key ? match : undefined,
          node,
          offset
        );
        if (fixed)
          offset += (style.flexDirection === 'row' ? branch.box.width : branch.box.height) + (style.gap ?? 0);
        if (branch.semanticTree) node.semanticTree = true;
        return branch;
      });
    }
    if (old?.props.ref !== props.ref) changed.push(node);
    return node;
  }
  const root = visit(spec, previous);
  function resolve(node: Branch, measured?: LayoutBox) {
    if (measured) node.box = measured;
    const box = node.box;
    const old = node.live.current;
    if (node.spec.type === 'text') {
      const inset = insets(node.style);
      node.measure!(Math.max(0, box.width - inset.left - inset.right));
    }
    // Layout measurements can close over a user-provided node. Never retain the previous tree.
    if (node.measure) node.measure = undefined;
    for (let i = 0; i < node.children.length; i++) resolve(node.children[i], measured?.children[i]);
    if (
      old &&
      !force &&
      old.box.width === box.width &&
      old.box.height === box.height &&
      shallow(old.style, node.style) &&
      old.props.runs === node.props.runs &&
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
  // A first, fixed-size tree has no measurements or retained paint to resolve.
  if (!fixed || previous) resolve(root, fixed ? undefined : layout(root, width, height));
  function collect(node: Branch) {
    for (const child of node.children) collect(child);
    if (!live!.has(node.live)) retired.push(node);
  }
  if (previous) collect(previous);
  stats.nodes = attaching.length - 1;
  stats.layouts++;
  if (modal) {
    if (modal.parent !== root || root.children[root.children.length - 1] !== modal)
      throw Error('Dialog must be the last root child');
    const inside = (item: Branch) => within(item, modal!);
    const active = selection.filter(inside);
    active.forEach((item, i) => (item.selectionIndex = i));
    return {
      root,
      modal,
      attaching,
      scopes: transaction.scopes,
      byKey,
      ids,
      widgets,
      changed,
      retired,
      selection: active,
      scrollers,
    };
  }
  return {
    root,
    modal,
    attaching,
    scopes: transaction.scopes,
    byKey,
    ids,
    widgets,
    changed,
    retired,
    selection,
    scrollers,
  };
}
export type Plan = ReturnType<typeof plan>;

// Only plain, fixed-viewport columns have independent vertical tracks.
// Absolute children, percentages, flex redistribution and clamping require
// the ordinary transactional layout when a line breaks.
export function indexRows(list: Branch) {
  const style = list.style;
  const fixedHeight = typeof style.height === 'number' && style.flexBasis === undefined;
  const flexible = style.flexBasis === 0 && list.parent?.style.flexDirection !== 'row';
  if (
    !(fixedHeight || flexible) ||
    (style.justifyContent && !['start', 'flex-start'].includes(style.justifyContent))
  )
    return;
  if (list.children.some((n) => !flowItem(n))) return;
  const state = list.live.scroll!;
  list.children.forEach((child, i) => {
    child.flowIndex = i;
    Object.defineProperty(child.box, 'y', { enumerable: true, configurable: true, get: () => state.rowY(i) });
  });
}
function flowItem(n: Branch) {
  const s = n.style;
  return (
    (s.marginTop ?? s.margin ?? 0) >= 0 &&
    (s.marginBottom ?? s.margin ?? 0) >= 0 &&
    s.position !== 'absolute' &&
    !s.flexGrow &&
    s.flexBasis === undefined &&
    s.top === undefined &&
    s.bottom === undefined &&
    typeof s.height !== 'string' &&
    typeof s.minHeight !== 'string' &&
    typeof s.maxHeight !== 'string'
  );
}
// Reuse the layout algorithm for a single message. The synthetic parent
// supplies identical constraints, including percentage widths and padding.
// Do not run arbitrary Control measurements or mutate a committed draft.
function reflowRow(node: Branch, value: string, runs: TextProps['runs']) {
  let row = node;
  while (row.parent && !row.parent.live.scroll) row = row.parent;
  const list = row.parent,
    i = row.flowIndex;
  if (!list || i === undefined || !fixedText(list)) return;
  const state = list.live.scroll!;
  const labels = new Map<Branch, Label>();
  let supported = true;
  function copy(n: Branch): LayoutNode {
    const item: LayoutNode = { style: n.style, children: n.children.map(copy) };
    if (n.label) {
      const before = n.label;
      item.measure = (w) => {
        const current = labels.get(n) ?? before;
        if (current.limit === w && (n !== node || current !== before)) return current;
        const next =
          n === node ? before.withValue(value, runs, w) : before.withValue(before.value, before.runs, w);
        labels.set(n, next);
        return next;
      };
    } else if (n.live.scroll) supported = false;
    else if (
      n.spec.type === 'control' ||
      n.spec.type === 'button' ||
      n.spec.type === 'input' ||
      n.spec.type === 'textarea'
    ) {
      if (n.style.width === undefined || n.style.height === undefined || n.props.measure) supported = false;
    }
    return item;
  }
  const entry = copy(row);
  if (!supported) return;
  const box = layout({ style: list.style, children: [entry] }, list.box.width, list.box.height).children[0];
  function prepare(n: Branch, b: LayoutBox, item: LayoutNode) {
    if (n.label) {
      const padding = insets(n.style);
      item.measure!(Math.max(0, b.width - padding.left - padding.right));
    }
    n.children.forEach((child, j) => prepare(child, b.children[j], item.children![j]));
  }
  prepare(row, box, entry);
  const delta = box.height - row.box.height;
  function apply(n: Branch, b: LayoutBox) {
    const label = labels.get(n);
    if (label) n.label = label;
    n.paint = undefined;
    n.box.x = b.x;
    if (n !== row) n.box.y = b.y;
    n.box.width = b.width;
    n.box.height = b.height;
    n.children.forEach((child, j) => apply(child, b.children[j]));
  }
  return () => {
    apply(row, box);
    if (delta) state.resizeRow(i, delta, list.props);
    invalidate(list);
  };
}

// A controlled edit changes leaf paint and event handlers, not message layout.
// Validate the entire candidate path before changing any retained declaration.
// Unknown measurements and all structural changes take the full draft path.
// Width must be independent of text at every level up to the first
// explicit constraint. When width depends on content, remeasure the enclosing row.
function fixedText(node: Branch) {
  if (node.props.selectable && node.range) return false;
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

type Edit = { resize?: () => void; label?: Label; node: Branch; spec: Node; ancestor?: Branch };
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
      a.modal !== b.modal ||
      a.pressableDisabled !== b.pressableDisabled ||
      a.gridRow !== b.gridRow ||
      a.coverPadding !== b.coverPadding ||
      a.testId !== b.testId ||
      a.className !== b.className ||
      a.ref !== b.ref ||
      a.onMount !== b.onMount ||
      ((next.type === 'scroll' || next.type === 'view' || next.type === 'row' || next.type === 'column') &&
        Object.keys({ ...a, ...b }).some(
          (k) => k.startsWith('on') && Reflect.get(a, k) !== Reflect.get(b, k)
        )) ||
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
        if (a.text === b.text && a.runs === b.runs) return true;
        // Interactive runs participate in focus order. Rebuild the widget
        // map before changing their targets, even if the text did not change.
        if (
          a.runs?.some((r) => r.onClick) ||
          b.runs?.some((r) => r.onClick) ||
          (b.runs && b.runs.map((r) => r.text).join('') !== b.text)
        )
          return false;
        if (node.range) return false;
        const value = b.text ?? '';
        if (fixedText(node)) {
          const label = node.label!.withValue(value, b.runs);
          if (typeof node.style.height === 'number' || label.height === node.label!.height) {
            edits.push({ node, spec: next, label });
            return true;
          }
        }
        const resize = reflowRow(node, value, b.runs);
        if (!resize) return false;
        edits.push({ node, spec: next, resize });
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
  // Batch multiple resizing rows through the regular anchor calculation.
  if (edits.some((e) => e.resize) && edits.filter((e) => e.resize || e.label).length > 1) return;
  for (const { node, spec, ancestor, label, resize } of edits) {
    resize?.();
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
    if (label) node.label = label;
    node.paint = undefined;
  }
  return widgets;
}
