import type { Style } from './nodes';
import { utilityColor } from './palette';

const rules: Record<string, Style> = {
  flex: {},
  'flex-row': { flexDirection: 'row' },
  'flex-col': { flexDirection: 'column' },
  'flex-1': { flex: 1 },
  'flex-auto': { flexBasis: 'auto', flexGrow: 1, flexShrink: 1 },
  'flex-initial': { flexBasis: 'auto', flexGrow: 0, flexShrink: 1 },
  'flex-none': { flexBasis: 'auto', flexGrow: 0, flexShrink: 0 },
  grow: { flexGrow: 1 },
  'grow-0': { flexGrow: 0 },
  shrink: { flexShrink: 1 },
  'shrink-0': { flexShrink: 0 },
  'items-start': { alignItems: 'flex-start' },
  'items-center': { alignItems: 'center' },
  'items-end': { alignItems: 'flex-end' },
  'items-stretch': { alignItems: 'stretch' },
  'self-auto': { alignSelf: 'auto' },
  'self-start': { alignSelf: 'flex-start' },
  'self-end': { alignSelf: 'flex-end' },
  'self-center': { alignSelf: 'center' },
  'self-stretch': { alignSelf: 'stretch' },
  'justify-start': { justifyContent: 'flex-start' },
  'justify-center': { justifyContent: 'center' },
  'justify-end': { justifyContent: 'flex-end' },
  'justify-between': { justifyContent: 'space-between' },
  'justify-around': { justifyContent: 'space-around' },
  'justify-evenly': { justifyContent: 'space-evenly' },
  'overflow-hidden': { overflow: 'hidden' },
  'overflow-visible': { overflow: 'visible' },
  absolute: { position: 'absolute' },
  relative: { position: 'relative' },
  'font-sans': { fontFamily: 'system-ui, sans-serif' },
  'font-serif': { fontFamily: 'Georgia, serif' },
  'font-mono': { fontFamily: 'ui-monospace, monospace' },
  italic: { fontStyle: 'italic' },
  'not-italic': { fontStyle: 'normal' },
  'text-left': { textAlign: 'left' },
  'text-right': { textAlign: 'right' },
  'text-center': { textAlign: 'center' },
  underline: { textDecoration: 'underline' },
  'line-through': { textDecoration: 'line-through' },
  'no-underline': { textDecoration: 'none' },
  'basis-auto': { flexBasis: 'auto' },
};
const weights = ['thin', 'extralight', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black'];
const sizes: Record<string, number> = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  '2xl': 24,
  '3xl': 30,
  '4xl': 36,
  '5xl': 48,
  '6xl': 60,
  '7xl': 72,
  '8xl': 96,
  '9xl': 128,
};
const radii: Record<string, number> = {
  none: 0,
  xs: 2,
  sm: 2,
  md: 6,
  lg: 8,
  xl: 12,
  '2xl': 16,
  '3xl': 24,
  '4xl': 32,
  full: 9999,
};
const maxWidths: Record<string, number> = {
  xs: 320,
  sm: 384,
  md: 448,
  lg: 512,
  xl: 576,
  '2xl': 672,
  '3xl': 768,
  '4xl': 896,
  '5xl': 1024,
  '6xl': 1152,
  '7xl': 1280,
};
const breakpoints: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const sides: Record<string, string[]> = {
  x: ['Left', 'Right'],
  y: ['Top', 'Bottom'],
  t: ['Top'],
  b: ['Bottom'],
  l: ['Left'],
  r: ['Right'],
  '': [''],
};
const corners: Record<string, string[]> = {
  t: ['TopLeft', 'TopRight'],
  r: ['TopRight', 'BottomRight'],
  b: ['BottomLeft', 'BottomRight'],
  l: ['TopLeft', 'BottomLeft'],
  tl: ['TopLeft'],
  tr: ['TopRight'],
  bl: ['BottomLeft'],
  br: ['BottomRight'],
  '': [''],
};
const dimension: Record<string, string> = {
  'gap-x': 'columnGap',
  'gap-y': 'rowGap',
  gap: 'gap',
  leading: 'lineHeight',
  basis: 'flexBasis',
  w: 'width',
  h: 'height',
  'min-w': 'minWidth',
  'min-h': 'minHeight',
  'max-w': 'maxWidth',
  'max-h': 'maxHeight',
};
const own = (obj: object, k: string) => Object.prototype.hasOwnProperty.call(obj, k);
const edges = ['Top', 'Right', 'Bottom', 'Left'];
const shorthand: Record<string, string[]> = {
  gap: ['columnGap', 'rowGap'],
  padding: edges.map((k) => 'padding' + k),
  margin: edges.map((k) => 'margin' + k),
  borderWidth: edges.map((k) => 'border' + k + 'Width'),
  borderRadius: ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => 'border' + k + 'Radius'),
};
// A later shorthand must also reset the more specific utilities it replaces.
export function mergeStyle(target: Style, source?: Style) {
  if (!source) return target;
  for (const key of Object.keys(shorthand))
    if (Reflect.get(source, key) !== undefined)
      for (const field of shorthand[key]) Reflect.deleteProperty(target, field);
  if (source.flex !== undefined) {
    delete target.flexGrow;
    delete target.flexBasis;
    delete target.flexShrink;
  } else if (target.flex !== undefined && (source.flexBasis !== undefined || source.flexGrow !== undefined)) {
    target.flexGrow = target.flex;
    target.flexBasis = 0;
    delete target.flex;
  }
  return Object.assign(target, source);
}
type Length = number | `${number}%`;
function length(raw: string, percent: boolean, negative = false): Length | undefined {
  const sign = negative ? -1 : 1;
  if (raw === 'px') return sign;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const n = Number(raw) * 4;
    if (Number.isFinite(n)) return sign * n;
  }
  const exact = /^\[(-?\d+(?:\.\d+)?)(px|rem|%)\]$/.exec(raw);
  if (exact) {
    if (!Number.isFinite(Number(exact[1]))) return;
    const n = Number(exact[1]) * sign;
    if (exact[2] === '%') return percent ? `${n}%` : undefined;
    const px = n * (exact[2] === 'rem' ? 16 : 1);
    return Number.isFinite(px) ? px : undefined;
  }
  if (!percent) return;
  if (raw === 'full') return `${sign * 100}%`;
  const fraction = /^(\d+)\/(\d+)$/.exec(raw);
  if (fraction && Number(fraction[2]) > 0) {
    const v = (Number(fraction[1]) / Number(fraction[2])) * 100 * sign;
    if (Number.isFinite(v)) return `${v}%`;
  }
}
function utility(key: string): Style | undefined {
  if (own(rules, key)) return rules[key];
  const edge = /^(-?)(p|m)([xylrtb]?)-(.+)$/.exec(key);
  if (edge) {
    const [, neg, kind, axis, amount] = edge;
    const n = length(amount, false, !!neg);
    if (typeof n !== 'number' || (kind === 'p' && (neg || n < 0))) return;
    const out: Style = {};
    for (const suffix of sides[axis]) Reflect.set(out, (kind === 'p' ? 'padding' : 'margin') + suffix, n);
    return out;
  }
  if (key.startsWith('max-w-') && own(maxWidths, key.slice(6))) return { maxWidth: maxWidths[key.slice(6)] };
  const size = /^(gap(?:-[xy])?|leading|basis|size|[wh]|(?:min|max)-[wh])-(.+)$/.exec(key);
  if (size) {
    const [, field, amount] = size;
    const n = length(amount, !field.startsWith('gap') && field !== 'leading');
    if (n === undefined || parseFloat(String(n)) < 0 || (field === 'leading' && !n)) return;
    if (field === 'size') return { width: n, height: n };
    return { [dimension[field]]: n };
  }
  const inset = /^(-?)(inset(?:-[xy])?|left|right|top|bottom)-(.+)$/.exec(key);
  if (inset) {
    const [, neg, where, amount] = inset;
    const n = length(amount, true, !!neg);
    if (n === undefined) return;
    if (where === 'inset') return { left: n, right: n, top: n, bottom: n };
    if (where === 'inset-x') return { left: n, right: n };
    if (where === 'inset-y') return { top: n, bottom: n };
    return { [where]: n };
  }
  const radius = /^rounded(?:-(tl|tr|bl|br|l|r|t|b))?(?:-(.+))?$/.exec(key);
  if (radius) {
    const raw = radius[2];
    const n = !raw ? 4 : own(radii, raw) ? radii[raw] : length(raw, false);
    if (typeof n !== 'number' || n < 0) return;
    const out: Style = {};
    for (const side of corners[radius[1] ?? '']) Reflect.set(out, 'border' + side + 'Radius', n);
    return out;
  }
  const border = /^border(?:-([tlrbxy]))?(?:-(\d+|\[\d+(?:\.\d+)?px\]))?$/.exec(key);
  if (border) {
    const n = border[2]?.startsWith('[') ? parseFloat(border[2].slice(1)) : Number(border[2] ?? 1);
    if (!Number.isFinite(n)) return;
    const out: Style = {};
    for (const side of sides[border[1] ?? '']) Reflect.set(out, 'border' + side + 'Width', n);
    return out;
  }
  if (key.startsWith('font-')) {
    const name = key.slice(5);
    const weight = weights.indexOf(name) + 1;
    if (weight) return { fontWeight: weight * 100 };
    if (/^\[(?:[1-9]\d{0,2}|1000)\]$/.test(name)) return { fontWeight: parseInt(name.slice(1)) };
  }
  const paint = /^(bg|text|border)-(.+)$/.exec(key);
  if (!paint) return;
  const [, kind, name] = paint;
  if (kind === 'text') {
    const [raw, line, ...rest] = name.split('/');
    const size = own(sizes, raw) ? sizes[raw] : raw.startsWith('[') ? length(raw, false) : undefined;
    if (typeof size === 'number' && size > 0) {
      if (line === undefined) return { fontSize: size };
      const h = length(line, false);
      if (!rest.length && typeof h === 'number' && h > 0) return { fontSize: size, lineHeight: h };
      return;
    }
  }
  const c = utilityColor(name);
  if (c) return { [kind === 'bg' ? 'backgroundColor' : kind === 'text' ? 'color' : 'borderColor']: c };
}

export interface UtilityState {
  width?: number;
  dark?: boolean;
  hover?: boolean;
  active?: boolean;
  disabled?: boolean;
  groupHover?: boolean;
  groupActive?: boolean;
  groupDisabled?: boolean;
}
const variants = {
  hover: 'hover',
  active: 'active',
  disabled: 'disabled',
  'group-hover': 'groupHover',
  'group-active': 'groupActive',
  'group-disabled': 'groupDisabled',
} as const;
type Flag = (typeof variants)[keyof typeof variants];
interface Rule {
  style: Style;
  min: number;
  dark: boolean;
  flags: Flag[];
}
interface Classes {
  base: Style;
  variants: Rule[];
  group: boolean;
  interactive: boolean;
  grouped: boolean;
}
const cache = new Map<string, Classes>();
export function compile(value: string) {
  const hit = cache.get(value);
  if (hit) return hit;
  const result: Classes = { base: {}, variants: [], group: false, interactive: false, grouped: false };
  for (const token of value.split(/\s+/)) {
    if (!token) continue;
    if (token === 'group') {
      result.group = true;
      continue;
    }
    const parts = token.split(':');
    const style = utility(parts.pop()!);
    if (!style) throw new TypeError('Unsupported Motmot className utility: ' + token);
    if (!parts.length) {
      mergeStyle(result.base, style);
      continue;
    }
    let min = 0,
      dark = false;
    const flags: Flag[] = [];
    for (const key of parts) {
      if (own(breakpoints, key)) min = Math.max(min, breakpoints[key]);
      else if (key === 'dark') dark = true;
      else if (own(variants, key)) {
        if (
          Object.keys(style).some(
            (field) => !['backgroundColor', 'color', 'borderColor', 'textDecoration'].includes(field)
          )
        )
          throw new TypeError(
            'Motmot interaction variants accept colors and text decorations only: ' + token
          );
        flags.push(variants[key as keyof typeof variants]);
        if (key.startsWith('group-')) result.grouped = true;
        else result.interactive = true;
      } else throw new TypeError('Unsupported Motmot className variant: ' + token);
    }
    result.variants.push({ style, min, dark, flags });
  }
  // Base, viewport/theme, then hover/press/disabled. Later equal rules win.
  const priority = (r: Rule) =>
    r.flags.reduce((p, k) => Math.max(p, /disabled/i.test(k) ? 3 : /active/i.test(k) ? 2 : 1), 0);
  result.variants.sort(
    (a, b) => priority(a) - priority(b) || a.min - b.min || Number(a.dark) - Number(b.dark)
  );
  if (cache.size >= 512) cache.delete(cache.keys().next().value!);
  cache.set(value, result);
  return result;
}
export function resolveClasses(classes: Classes, state: UtilityState, inline?: Style): Style {
  const out = { ...classes.base };
  for (const rule of classes.variants) {
    if (rule.min > (state.width ?? 0) || (rule.dark && !state.dark) || !rule.flags.every((k) => state[k]))
      continue;
    mergeStyle(out, rule.style);
  }
  return mergeStyle(out, inline);
}
/** Resolve the native utility subset without touching the DOM or sharing mutable snapshots. */
export function motStyle(value: string, state: UtilityState = {}): Style {
  return resolveClasses(compile(value), state);
}
