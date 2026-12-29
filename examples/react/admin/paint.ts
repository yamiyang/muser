import type { Panel, Item, Hit } from './scene';

export const ink = '#1a2231',
  muted = '#677181',
  faint = '#8b94a3',
  rule = '#e6e9ee',
  bg = '#f6f7f9',
  white = '#ffffff',
  accent = '#e95825',
  orange = '#f46a32',
  peach = '#fff0e8',
  teal = '#14836b',
  mint = '#e6f6f0',
  blue = '#3668c6';
export const count = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const money = (n: number) => '¥' + count(n);
const icons = {
  overview: 'M2 2h6v8H2zM12 2h6v4h-6zM2 14h6v4H2zM12 10h6v8h-6z',
  orders: 'M3 6h14l1 12H2L3 6ZM7 7V5a3 3 0 0 1 6 0v2',
  inventory: 'M10 1.5 18 6v8l-8 4.5L2 14V6zM2 6l8 4.5L18 6M10 10.5v8M6 4l8 4.5',
  clock: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 5v5l3 2',
  warning: 'M8.5 3a1.7 1.7 0 0 1 3 0l7 12a1.7 1.7 0 0 1-1.5 2.5H3a1.7 1.7 0 0 1-1.5-2.5zM10 7v4M10 14v.3',
  search: 'M14.5 8.5a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM13 13l5 5',
  right: 'M8 5l5 5-5 5',
  left: 'M12 5l-5 5 5 5',
  go: 'M3 10h14M12 5l5 5-5 5',
  close: 'M5 5l10 10M5 15 15 5',
  check: 'M4 10l4 4 8-9',
  link: 'M5 15 15 5M6 5h9v9',
  calendar: 'M3 5h14v13H3zM3 9h14M7 2v5M13 2v5',
  download: 'M10 2v10M6 8l4 4 4-4M3 13v4h14v-4',
  chart: 'M3 3v14h14M7 13V8M11 13V4M15 13v-3',
  store:
    'M2 8l2-5h12l2 5M2 8a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0M4 10v7h12v-7M8 17v-4h4v4',
  globe: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M13 10a3 8 0 1 1-6 0 3 8 0 1 1 6 0M2 10h16',
  up: 'M10 16V4M5 9l5-5 5 5',
  down: 'M10 4v12M5 11l5 5 5-5',
  flip: 'M7 16V4M4 7l3-3 3 3M13 4v12M10 13l3 3 3-3',
};
export type Icon = keyof typeof icons;
export class Block implements Panel {
  items: Item[] = [];
  hits: Hit[] = [];
  constructor(
    public key: string,
    public x: number,
    public y: number,
    public w: number,
    public h: number,
    public fill = bg
  ) {}
  box(x: number, y: number, w: number, h: number, fill: string, radius = 0, stroke?: string) {
    this.items.push({ kind: 'box', x, y, w, h, fill, radius, stroke });
  }
  text(
    value: string,
    x: number,
    y: number,
    size = 14,
    color = ink,
    bold = false,
    align: 'left' | 'center' | 'right' = 'left',
    width?: number
  ) {
    this.items.push({ kind: 'text', value, x, y, size, color, bold, align, width });
  }
  path(d: string, x: number, y: number, w: number, h: number, stroke?: string, line = 1.6, fill?: string) {
    this.items.push({ kind: 'path', x, y, w, h, d, stroke, line, fill });
  }
  icon(name: Icon, x: number, y: number, color = muted) {
    this.path(icons[name], x - 10, y - 10, 20, 20, color);
  }
  hit(id: string, label: string, x = 0, y = 0, w = this.w, h = this.h) {
    this.hits.push({ id, label, x, y, w, h });
  }
  card() {
    this.box(0, 0, this.w, this.h, white, 14, rule);
  }
  line(x: number, y: number, w: number, fill = rule) {
    this.box(x, y, w, 1, fill);
  }
}
