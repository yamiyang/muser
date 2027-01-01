import type { RenderNode, ElementConfig, Brush } from 'motmot/core';
import type { LayoutStyle, LayoutNode } from 'motmot-layout';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}
export interface Handle {
  readonly mounted: boolean;
  measure(): Rect | null;
  focus(): boolean;
  select(start?: number, end?: number): boolean;
  scrollTo(top: number): boolean;
  scrollToEnd(): boolean;
  scrollIntoView(): boolean;
  scrollMetrics(): ScrollMetrics | null;
}
export interface Style extends LayoutStyle {
  flex?: number;
  rowGap?: number;
  columnGap?: number;
  backgroundColor?: string;
  borderRadius?: number;
  borderColor?: string;
  overflow?: 'hidden' | 'visible';
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
  borderBottomLeftRadius?: number;
  borderBottomRightRadius?: number;
  borderWidth?: number;
  borderTopWidth?: number;
  borderBottomWidth?: number;
  borderLeftWidth?: number;
  borderRightWidth?: number;

  color?: string;
  fontSize?: number;
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  textDecoration?: 'underline' | 'line-through' | 'none';
  fontWeight?: string | number;
  fontFamily?: string;
  lineHeight?: number;
}
export interface Base {
  className?: string;
  semantics?: import('./semantics').Semantics;
  key?: string | number;
  testId?: string;
  style?: Style;
  ref?: (target: Handle | null) => void;
  onMount?: (target: Handle) => void | (() => void);
}
export interface ContainerProps extends Base {
  /** Suppress interaction variants without changing the box or hit area. */
  disabled?: boolean;
  /** Trap focus and restore the opener when this last root overlay is removed. */
  modal?: () => void;
  onHoverChange?: (hovered: boolean) => void;
  onPointerEnter?: (e: import('./native').LocalPointer) => void;
  onPointerLeave?: (e: import('./native').LocalPointer) => void;
  onPointerDown?: (e: import('./native').LocalPointer) => void;
  onPointerMove?: (e: import('./native').LocalPointer) => void;
  onPointerUp?: (e: import('./native').LocalPointer) => void;
  onPointerCancel?: (e: import('./native').LocalPointer) => void;
  onClick?: (e: import('./native').LocalPointer) => void;
}
export interface ScrollProps extends ContainerProps {
  maintainVisibleContentPosition?: boolean;
  /** True follows the bottom within 1 px. A number sets the tolerance. */
  followEnd?: boolean | number;
  onScroll?: (metrics: ScrollMetrics) => void;
}
export interface TextProps extends Base {
  runs?: readonly import('./rich').Inline[];
  selectable?: boolean;
}
export type Component<P extends object> = new (config: ElementConfig) => RenderNode<P>;
export interface ControlMetrics {
  readonly style: Readonly<Style>;
  readonly brush: Brush;
  readonly pixelRatio: number;
}
export interface ControlProps<P extends object> extends Base {
  component: Component<P>;
  props: P;
  measure?: LayoutNode['measure'];
  /** Compute natural content dimensions with the same style and DPR as paint. */
  measureContent?: (props: P, metrics: ControlMetrics) => LayoutNode['measure'];
  /** Project resolved, responsive properties into a leaf without mutating its declaration. */
  resolveStyle?: (props: P, style: Readonly<Style>) => P;
  /** Stretch an absolute overlay over the complete border box of its parent. */
  coverPadding?: boolean;
  disabled?: boolean;
}
export const types = ['view', 'column', 'row', 'scroll', 'text', 'control'] as const;
export type Kind = (typeof types)[number];
export interface Node {
  readonly type: Kind | 'component' | 'painter' | 'layer';
  readonly props: Base;
  readonly children: readonly Node[];
}
export type Child = Node | false | null | undefined;
function group(type: Kind, props: Base, children: readonly Child[]): Node {
  return { type, props, children: children.filter((item): item is Node => !!item) };
}
export const column = (props: ContainerProps, ...children: Child[]) => group('column', props, children);
export const row = (props: ContainerProps, ...children: Child[]) => group('row', props, children);
export const view = (props: ContainerProps, ...children: Child[]) => group('view', props, children);
export const scrollView = (props: ScrollProps, ...children: Child[]) => group('scroll', props, children);
export const text = (text: string, props: TextProps = {}): Node => ({
  type: 'text',
  props: Object.assign({ text }, props),
  children: [],
});
/** An existing Motmot Element is a leaf of the same tree, with normal keys and cleanup. */
export const control = <P extends object>(
  component: Component<P>,
  props: P,
  options: Base & { measure?: LayoutNode['measure'] } = {}
): Node => ({ type: 'control', props: { ...options, component, props } as ControlProps<P>, children: [] });
