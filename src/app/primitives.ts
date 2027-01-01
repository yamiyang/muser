import {
  button,
  column,
  control,
  input,
  row,
  scrollView,
  text,
  textarea,
  view,
  type ActionProps,
  type Base,
  type Child,
  type ControlProps,
  type EditorProps,
  type Node,
  type ScrollProps,
  type Style,
  type TextProps,
} from './nodes';

import { mergeStyle, style as resolveStyle } from './utilities';
export type Props = Base & Style;
export type Children = Child | true | string | number | readonly Children[];
type Container = Props & import('./nodes').ContainerProps & { children?: Children };
type Label = string | number | boolean | null | undefined | readonly Label[];
type Caption = { children?: Label; text?: string | number };

// Keep shorthand props and style={} in sync as the supported layout API grows.
const styleFields = {
  width: 1,
  height: 1,
  minWidth: 1,
  minHeight: 1,
  maxWidth: 1,
  maxHeight: 1,
  flex: 1,
  flexDirection: 1,
  flexBasis: 1,
  flexGrow: 1,
  flexShrink: 1,
  justifyContent: 1,
  alignItems: 1,
  alignSelf: 1,
  gap: 1,
  rowGap: 1,
  columnGap: 1,
  padding: 1,
  paddingTop: 1,
  paddingRight: 1,
  paddingBottom: 1,
  paddingLeft: 1,
  margin: 1,
  marginTop: 1,
  marginRight: 1,
  marginBottom: 1,
  marginLeft: 1,
  position: 1,
  left: 1,
  top: 1,
  right: 1,
  bottom: 1,
  backgroundColor: 1,
  borderRadius: 1,
  borderColor: 1,
  overflow: 1,
  borderTopLeftRadius: 1,
  borderTopRightRadius: 1,
  borderBottomLeftRadius: 1,
  borderBottomRightRadius: 1,
  borderWidth: 1,
  borderTopWidth: 1,
  borderBottomWidth: 1,
  borderLeftWidth: 1,
  borderRightWidth: 1,
  color: 1,
  fontSize: 1,
  fontStyle: 1,
  textAlign: 1,
  textDecoration: 1,
  fontWeight: 1,
  fontFamily: 1,
  lineHeight: 1,
} satisfies Record<keyof Style, 1>;
const styleKeys = new Set(Object.keys(styleFields));

/** Direct props override nested styles without changing the caller's objects. */
export function normalize<P extends Props>(props: P): Omit<P, keyof Style> & Base {
  const result: Record<string, unknown> = {};
  let style: Record<string, unknown> | undefined = props.style && { ...props.style };
  for (const key of Object.keys(props)) {
    if (key === 'style') continue;
    const value = props[key as keyof P];
    if (styleKeys.has(key)) {
      if (value !== undefined) (style ??= {})[key] = value;
    } else result[key] = value;
  }
  // Keep conditional declarations separate from inline overrides until
  // the root viewport and the committed interaction state are known.
  if (props.className && !props.className.includes(':'))
    result.style = mergeStyle(resolveStyle(props.className), style);
  else if (style) result.style = style;
  return result as Omit<P, keyof Style> & Base;
}

/** Same result as `{ ...props, ...normalize(props) }` in one pass for painter declarations. */
export function withStyle<P extends Props>(props: P): P {
  const result: Record<string, unknown> = {};
  const keys = Object.keys(props);
  let merged = false;
  for (const key of keys) {
    const value = props[key as keyof P];
    if (styleKeys.has(key)) {
      if (value !== undefined) merged = true;
      result[key] = value;
    } else if (key !== 'style') result[key] = value;
  }
  if (props.className) return { ...props, ...normalize(props) };
  if (props.style || merged) {
    const style: Record<string, unknown> = props.style ? { ...props.style } : {};
    for (const key of keys) {
      if (!styleKeys.has(key)) continue;
      const value = props[key as keyof P];
      if (value !== undefined) style[key] = value;
    }
    result.style = style;
  }
  return result as P;
}

// Root and keyed fragments use a single View. Unkeyed child fragments expand
// in place so a Row's children still participate in the same flex layout.
const fragments = new WeakSet<Node>();
export function collect(value: Children, output: Node[] = []): Node[] {
  if (value == null || typeof value === 'boolean') return output;
  if (Array.isArray(value)) {
    for (const child of value) collect(child, output);
  } else if (typeof value === 'string' || typeof value === 'number') {
    output.push(text(String(value)));
  } else if (
    typeof value === 'object' &&
    'type' in value &&
    'props' in value &&
    Array.isArray(value.children)
  ) {
    if (fragments.has(value)) {
      for (const child of value.children) output.push(child);
    } else output.push(value);
  } else throw new TypeError('Expected a Motmot node, text or a list of children');
  return output;
}

function caption(value: Label): string {
  if (value == null || typeof value === 'boolean') return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(caption).join('');
  throw new TypeError('Text and Button only accept text children');
}

export function Fragment({ children, key }: Pick<Container, 'children' | 'key'> = {}): Node {
  const node = view(key === undefined ? {} : { key }, ...collect(children));
  if (key === undefined) fragments.add(node);
  return node;
}
export function View({ children, ...props }: Container = {}): Node {
  return view(normalize(props), ...collect(children));
}
export function Column({ children, ...props }: Container = {}): Node {
  return column(normalize(props), ...collect(children));
}
export function Row({ children, ...props }: Container = {}): Node {
  return row(normalize(props), ...collect(children));
}
export function ScrollView({ children, ...props }: Container & ScrollProps = {}): Node {
  return scrollView(normalize(props), ...collect(children));
}
export function Text({ children, text: value, ...props }: Props & TextProps & Caption = {}): Node {
  return text(caption(children ?? value), normalize(props));
}
export function Button({ children, text: value, ...props }: Props & ActionProps & Caption): Node {
  return button(caption(children ?? value), normalize(props));
}
export function Input(props: Props & EditorProps): Node {
  return input(normalize(props));
}
export function Textarea(props: Props & EditorProps): Node {
  return textarea(normalize(props));
}
export function Control<P extends object>({ component, props, ...options }: Props & ControlProps<P>): Node {
  return control(component, props, normalize(options));
}
