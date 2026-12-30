import { metrics, drawText, ellipsize, layoutText } from 'muser-text';
import type { Theme } from 'muser-ui';
export const sans = '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
export const mono = '"SFMono-Regular",Menlo,Consolas,monospace';
export const palettes = [
  {
    bg: '#f6f7fc',
    surface: '#ffffff',
    soft: '#eceef9',
    ink: '#151731',
    body: '#414966',
    muted: '#636b86',
    line: '#d9dcec',
    accent: '#5949cf',
    pale: '#e6e5ff',
  },
  {
    bg: '#090b18',
    surface: '#14172a',
    soft: '#1c2037',
    ink: '#f8f8ff',
    body: '#c8cde6',
    muted: '#969fbe',
    line: '#2b304a',
    accent: '#b6adff',
    pale: '#232343',
  },
];
export type Palette = (typeof palettes)[number];
// Palettes are immutable. Stable theme references let controls move without repainting.
const themes = new WeakMap<Palette, Theme>();
export function tokens(p: Palette): Theme {
  const cached = themes.get(p);
  if (cached) return cached;
  const theme = {
    surface: p.surface,
    accent: p.accent,
    hover: p === palettes[1] ? '#d7ceff' : '#4736af',
    soft: p.pale,
    muted: p.muted,
    text: p.ink,
    border: p === palettes[1] ? '#414767' : '#c6cadf',
    font: '450 14pr ' + sans,
  };
  themes.set(p, theme);
  return theme;
}

// Keep line breaks independent of the paragraph's current scroll position.
const paragraphs = new Map<string, ReturnType<typeof layoutText>>();
const forgetLayouts = () => paragraphs.clear();
if (typeof document !== 'undefined') {
  document.fonts?.addEventListener('loadingdone', forgetLayouts);
  document.fonts?.addEventListener('loadingerror', forgetLayouts);
}
export type Action = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  run: (pointerX?: number, pointerY?: number) => void;
  cursor: string;
};
export class Pen {
  actions: Action[] = [];
  record?: (region: { x: number; y: number; w: number; h: number; label: string }) => void;
  constructor(
    public c: CanvasRenderingContext2D,
    public p: Palette,
    public mouse: { x: number; y: number },
    // Logical height of the whole backing strip, including the mobile scroll buffer.
    readonly height: number
  ) {}
  visible(y: number, height: number) {
    return y + height >= -1 && y <= this.height + 1;
  }
  // Fixed line height and no paragraph gaps in layout(). Keep a line of bleed at each edge.
  visibleLines({ lines, lineHeight }: ReturnType<typeof layoutText>, y: number) {
    const first = Math.max(0, Math.ceil(-y / lineHeight) - 1);
    const last = Math.max(0, Math.floor((this.height - y) / lineHeight) + 2);
    return lines.slice(first, last);
  }
  hot(x: number, y: number, w: number, h: number) {
    return this.mouse.x >= x && this.mouse.x < x + w && this.mouse.y >= y && this.mouse.y < y + h;
  }
  action(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    run: (pointerX?: number, pointerY?: number) => void,
    cursor = 'pointer'
  ) {
    this.actions.push({ x, y, w, h, label, run, cursor });
    return this.hot(x, y, w, h);
  }
  box(x: number, y: number, w: number, h: number, r: number, fill: string, edge = '') {
    const c = this.c;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (edge) {
      c.lineWidth = 1;
      c.strokeStyle = edge;
      c.stroke();
    }
  }
  line(x: number, y: number, u: number, v: number, color = this.p.line, width = 1) {
    const c = this.c;
    c.lineWidth = width;
    c.strokeStyle = color;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
  }
  circle(x: number, y: number, r: number, color: string) {
    const c = this.c;
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  font(size: number, weight = 400, family = sans) {
    this.c.font = weight + ' ' + size + 'px ' + family;
  }
  width(text: string, size = 14, weight = 400, family = sans) {
    this.font(size, weight, family);
    return metrics(this.c, text).width;
  }
  layout(value: string, width: number, lineHeight: number, size: number, weight = 400, code = false) {
    const key = [width, lineHeight, size, weight, +code, devicePixelRatio, value].join('\n');
    const hit = paragraphs.get(key);
    if (hit) return hit;
    const box = layoutText(value, {
      width,
      lineHeight,
      wrap: code ? 'code' : undefined,
      measure: (s) => this.width(s, size, weight, code ? mono : sans),
    });
    if (paragraphs.size >= 48) paragraphs.delete(paragraphs.keys().next().value);
    paragraphs.set(key, box);
    return box;
  }
  heading(value: string, x: number, y: number, width: number, size: number) {
    if (!this.visible(y - size, 2 * size)) return;
    const natural = this.width(value, size, 680);
    const fitted = natural <= width ? size : Math.floor((size * (width - 1)) / natural);
    return this.text(value, x, y, fitted, this.p.ink, 680);
  }
  text(
    text: string,
    x: number,
    y: number,
    size = 14,
    color = this.p.ink,
    weight = 400,
    align: CanvasTextAlign = 'left',
    family = sans,
    max?: number
  ) {
    const c = this.c;
    this.font(size, weight, family);
    if (!this.visible(y - size, 2 * size)) {
      // A few adjacent labels use the painted width for their placement.
      const measure = (value: string) => metrics(c, value).width;
      return measure(max === undefined ? text : ellipsize(text, max, measure));
    }
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    const width = drawText(c, text, x, y, max).width;
    if (this.record && width) {
      const w = Math.min(width, max ?? width);
      const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      this.record({ x: left, y: y - size * 0.6, w, h: size * 1.2, label: 'Text' });
    }
    return width;
  }
  arrow(x: number, y: number, angle = 0, color = this.p.ink, r = 7) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    this.line(-r, 0, r, 0, color, 1.65);
    this.line(r * 0.2, -r * 0.8, r, 0, color, 1.65);
    this.line(r * 0.2, r * 0.8, r, 0, color, 1.65);
    c.restore();
  }
  icon(name: string, x: number, y: number, color: string, size = 20) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.scale(size / 24, size / 24);
    c.strokeStyle = color;
    c.lineWidth = 1.8;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const paths: Record<string, string> = {
      store: 'M-9 -4 L-7 -9 H7 L9 -4 V-2 Q6 2 3 -2 Q0 2 -3 -2 Q-6 2 -9 -2 Z M-7 0 V9 H7 V0 M-2 9 V4 H2 V9',
      grid: 'M-10 -10 h7 v7 h-7 Z M3 -10 h7 v7 h-7 Z M-10 3 h7 v7 h-7 Z M3 3 h7 v7 h-7 Z',
      menu: 'M-9 -5 H9 M-9 1 H9 M-9 7 H9',
      close: 'M-7 -7 L7 7 M-7 7 L7 -7',
      copy: 'M-8 -3 V-9 H3 V-5 M-4 -5 H8 V9 H-4 Z',
      moon: 'M9 4 A10 10 0 0 1 -3 -9 A9 9 0 1 0 9 4 Z',
      sun: 'M-5 0 A5 5 0 1 1 5 0 A5 5 0 1 1 -5 0 M0 -8 V-11 M0 8 V11 M8 0 H11 M-8 0 H-11 M6 6 l2 2 M-6 6 l-2 2 M6 -6 l2 -2 M-6 -6 l-2 -2',
      pause: 'M-3 -6 V6 M3 -6 V6',
      play: 'M-4 -7 L6 0 L-4 7Z',
      code: 'M-6 -5 L-11 0 L-6 5 M6 -5 L11 0 L6 5 M2 -8 L-2 8',
      layers: 'M-10 -5 L0 -10 L10 -5 L0 0Z M-10 0 L0 5 L10 0 M-10 5 L0 10 L10 5',
      left: 'M3 -6 L-3 0 L3 6',
      right: 'M-3 -6 L3 0 L-3 6',
      check: 'M-8 0 L-2 6 L8 -6',
    };
    c.stroke(new Path2D(paths[name]));
    c.restore();
  }
  logo(x: number, y: number) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.fillStyle = this.p.accent;
    c.fill(
      new Path2D('M0 12 L7 -12 L15 -12 L8 12Z M11 12 L18 -12 L26 -12 L19 12Z M22 12 L29 -12 L37 -12 L30 12Z')
    );
    c.restore();
    this.text('Muser', x + 43, y + 1, 24, this.p.ink, 730, 'left', 'Arial, sans-serif');
  }
  button(x: number, y: number, w: number, label: string, run: () => void, primary = true, icon = 'arrow') {
    if (!this.visible(y, 50)) return;
    const p = this.p,
      hot = this.action(x, y, w, 50, label, run);
    const fg = primary ? p.bg : p.ink;
    this.box(
      x,
      y,
      w,
      50,
      10,
      primary ? (hot ? p.accent : p.ink) : hot ? p.soft : p.surface,
      primary ? '' : p.line
    );
    this.text(label, x + w / 2 - 13, y + 25, 15, fg, 600, 'center', sans, w - 52);
    if (icon === 'arrow') this.arrow(x + w - 23, y + 25, 0, fg);
    else this.icon(icon, x + w - 23, y + 25, fg, 16);
  }
}
