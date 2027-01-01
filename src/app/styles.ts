import type { Style } from './nodes';

const rules: Record<string, Style> = {
  flex: {},
  'flex-row': { flexDirection: 'row' },
  'flex-col': { flexDirection: 'column' },
  'flex-1': { flex: 1 },
  grow: { flexGrow: 1 },
  'shrink-0': { flexShrink: 0 },
  'items-start': { alignItems: 'flex-start' },
  'items-center': { alignItems: 'center' },
  'items-end': { alignItems: 'flex-end' },
  'items-stretch': { alignItems: 'stretch' },
  'justify-between': { justifyContent: 'space-between' },
  'justify-center': { justifyContent: 'center' },
  'justify-end': { justifyContent: 'flex-end' },
  'justify-start': { justifyContent: 'flex-start' },
  'font-bold': { fontWeight: 700 },
  'font-medium': { fontWeight: 500 },
  'font-semibold': { fontWeight: 600 },
  'text-sm': { fontSize: 14 },
  'text-base': { fontSize: 16 },
  'text-xs': { fontSize: 12 },
  'text-lg': { fontSize: 18 },
  rounded: { borderRadius: 4 },
  'rounded-md': { borderRadius: 6 },
  'rounded-lg': { borderRadius: 8 },
  'rounded-xl': { borderRadius: 12 },
  'rounded-full': { borderRadius: 9999 },
  'overflow-hidden': { overflow: 'hidden' },
  absolute: { position: 'absolute' },
  relative: { position: 'relative' },
  border: { borderWidth: 1 },
  'w-full': { width: '100%' },
  'h-full': { height: '100%' },
};
const colors: Record<string, string> = {
  white: '#fff',
  black: '#000',
  transparent: 'transparent',
  'slate-100': '#f1f5f9',
  'slate-200': '#e2e8f0',
  'slate-500': '#64748b',
  'slate-900': '#0f172a',
  'blue-500': '#3b82f6',
  'blue-600': '#2563eb',
  'red-500': '#ef4444',
};
const fields: Record<string, string> = {
  p: 'padding',
  m: 'margin',
  gap: 'gap',
  w: 'width',
  h: 'height',
  'max-w': 'maxWidth',
  'max-h': 'maxHeight',
  'min-w': 'minWidth',
  'min-h': 'minHeight',
  top: 'top',
  left: 'left',
  bottom: 'bottom',
  right: 'right',
  rounded: 'borderRadius',
  leading: 'lineHeight',
};
const sides: Record<string, string[]> = {
  x: ['Left', 'Right'],
  y: ['Top', 'Bottom'],
  l: ['Left'],
  r: ['Right'],
  t: ['Top'],
  b: ['Bottom'],
  '': [''],
};
const cache = new Map<string, Style>();
/** Resolve only the documented utility subset. No stylesheet, DOM or build plugin. */
export function tw(value: string): Style {
  const hit = cache.get(value);
  if (hit) return { ...hit };
  const style: Style = {};
  for (const key of value.split(/\s+/)) {
    if (!key) continue;
    if (Object.prototype.hasOwnProperty.call(rules, key)) {
      Object.assign(style, rules[key]);
      continue;
    }
    const length =
      /^([pm]|gap|[wh]|(?:min|max)-[wh]|top|left|right|bottom|rounded|leading)([xylrtb]?)-(\d+(?:\.\d+)?|\[\d+(?:\.\d+)?(?:px|%)\])$/.exec(
        key
      );
    if (length && (!length[2] || length[1] === 'm' || length[1] === 'p')) {
      const raw = length[3];
      const n = raw.startsWith('[')
        ? raw.endsWith('%]')
          ? raw.slice(1, -1)
          : parseFloat(raw.slice(1))
        : Number(raw) * 4;
      if (typeof n === 'number' || /^(?:min-|max-)?[wh]$/.test(length[1])) {
        const prop = fields[length[1]];
        if (!length[2] && (prop === 'margin' || prop === 'padding'))
          for (const side of ['Top', 'Left', 'Right', 'Bottom']) Reflect.deleteProperty(style, prop + side);
        for (const side of sides[length[2]]) Reflect.set(style, prop + side, n);
        continue;
      }
    }
    const border = /^border(?:-([tlrb]))?(?:-(\d+))?$/.exec(key);
    if (border) {
      Reflect.set(style, 'border' + sides[border[1] ?? ''][0] + 'Width', Number(border[2] ?? 1));
      continue;
    }
    const color = /^(bg|text|border)-(.+)$/.exec(key);
    if (color) {
      const name = color[2],
        c = Object.prototype.hasOwnProperty.call(colors, name)
          ? colors[name]
          : /^\[#[\da-f]{3}(?:[\da-f]{3}|[\da-f]{5})?\]$/i.test(name)
          ? name.slice(1, -1)
          : undefined;
      if (c) {
        style[color[1] === 'bg' ? 'backgroundColor' : color[1] === 'text' ? 'color' : 'borderColor'] = c;
        continue;
      }
      if (color[1] === 'text' && /^\[\d+px\]$/.test(name)) {
        style.fontSize = parseInt(name.slice(1));
        continue;
      }
    }
    throw new TypeError('Unsupported Motmot className utility: ' + key);
  }
  if (cache.size >= 512) cache.clear();
  cache.set(value, style);
  return { ...style };
}

export function decorated(s: Style) {
  return !!(
    s.overflow === 'hidden' ||
    s.borderWidth ||
    s.borderTopWidth ||
    s.borderBottomWidth ||
    s.borderLeftWidth ||
    s.borderRightWidth ||
    s.borderTopLeftRadius !== undefined ||
    s.borderTopRightRadius !== undefined ||
    s.borderBottomLeftRadius !== undefined ||
    s.borderBottomRightRadius !== undefined
  );
}
function corners(s: Style) {
  const r = s.borderRadius ?? 0;
  return [
    s.borderTopLeftRadius ?? r,
    s.borderTopRightRadius ?? r,
    s.borderBottomRightRadius ?? r,
    s.borderBottomLeftRadius ?? r,
  ].map((v) => Math.max(0, v));
}
export function frame(
  ctx: CanvasRenderingContext2D,
  s: Style,
  pr: number,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const path = new Path2D();
  const r = corners(s).map((v) => v * pr);
  x *= pr;
  y *= pr;
  w *= pr;
  h *= pr;
  path.roundRect(x, y, w, h, r);
  ctx.save();
  if (s.backgroundColor) {
    ctx.fillStyle = s.backgroundColor;
    ctx.fill(path);
  }
  if (s.overflow === 'hidden') ctx.clip(path);
  return () => {
    ctx.restore();
    const a = s.borderWidth ?? 0;
    const widths = [
      s.borderTopWidth ?? a,
      s.borderRightWidth ?? a,
      s.borderBottomWidth ?? a,
      s.borderLeftWidth ?? a,
    ];
    if (!widths.some((v) => v > 0)) return;
    ctx.save();
    try {
      ctx.clip(path);
      ctx.strokeStyle = s.borderColor ?? '#000';
      const points = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
      for (let i = 0; i < 4; i++) {
        if (widths[i] <= 0) continue;
        const uniform = widths.every((v) => v === widths[0]);
        ctx.save();
        if (!uniform) {
          const wedge = new Path2D();
          const p = points[i],
            q = points[(i + 1) % 4];
          wedge.moveTo(p[0], p[1]);
          wedge.lineTo(q[0], q[1]);
          wedge.lineTo(x + w / 2, y + h / 2);
          wedge.closePath();
          ctx.clip(wedge);
        }
        ctx.lineWidth = widths[i] * pr * 2;
        ctx.stroke(path);
        ctx.restore();
        if (uniform) break;
      }
    } finally {
      ctx.restore();
    }
  };
}
