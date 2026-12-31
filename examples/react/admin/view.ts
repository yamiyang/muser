import {
  Block,
  ink,
  muted,
  faint,
  rule,
  bg,
  white,
  accent,
  orange,
  peach,
  mint,
  teal,
  blue,
  count,
  money,
  type Icon,
} from './paint';
import type { Panel, Hit, Page } from './scene';
import { rowHeight as step, type Model, type Row, type Metric, type Overview, type Filter } from './model';

const colors = [orange, '#354967', '#41ad98', '#f4bd56'];
const statuses: Record<Row['status'], [string, string]> = {
  pending: ['#a45b05', '#fff3d9'],
  shipped: [blue, '#eaf1ff'],
  delivered: [teal, mint],
  refunded: [muted, '#eff1f5'],
  healthy: [teal, mint],
  low: ['#a45b05', '#fff3d9'],
  out: ['#c5463e', '#ffebe7'],
};
const initials = (name: string, en: boolean) =>
  en
    ? name
        .split(' ')
        .map((x) => x[0])
        .join('')
        .slice(0, 2)
    : name.slice(0, 1);
const headset = 62;
function trend(
  p: Block,
  series: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  base?: number
) {
  const min = base === undefined ? Math.min(...series) : 0,
    max = base ?? Math.max(...series);
  const points = series.map((v, i) => [
    Math.round((w * i) / (series.length - 1)),
    Math.round(h - (h * (v - min)) / (max - min || 1)),
  ]);
  let d = 'M' + points[0].join(' ');
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      mid = Math.round((a[0] + b[0]) / 2);
    d += 'C' + mid + ' ' + a[1] + ' ' + mid + ' ' + b[1] + ' ' + b[0] + ' ' + b[1];
  }
  if (base) p.path(d + 'L' + w + ' ' + h + 'H0Z', x, y, w, h, undefined, 0, '#f46a3214');
  p.path(d, x, y, w, h, color, base ? 2.6 : 1.8);
  return points;
}
function tag(p: Block, r: Row, x: number, y: number, en: boolean) {
  const [color, fill] = statuses[r.status];
  const w = en ? Math.max(r.label.length * 7 + 26, 64) : r.label.length * 12 + 32;
  p.box(x, y - 12, w, 24, fill, 12);
  p.box(x + 10, y - 3, 6, 6, color, 3);
  p.text(r.label, x + 22, y, 12, color, true);
}
function indicator(p: Block, row: Row, x: number, y: number, en: boolean) {
  const hue = (row.kind === 'order' ? row.customer.charCodeAt(0) : row.id.charCodeAt(3)) % 4;
  const fg = ['#7647a1', blue, teal, '#a05b27'][hue];
  p.box(x, y - 15, 30, 30, ['#f2e9ff', '#e7efff', mint, '#fff0de'][hue], row.kind === 'order' ? 15 : 7);
  if (row.kind === 'order') p.text(initials(row.customer, en), x + 15, y, en ? 11 : 13, fg, true, 'center');
  else p.icon('inventory', x + 15, y, fg);
}

export class Screen {
  private saved = new Map<string, { inputs: unknown[]; panel: Panel }>();
  private panes: Panel[] = [];
  // Map records to a fixed pool of slots for one viewport only. A one-row
  // scroll moves the existing DOM nodes or cached Motmot layers intact.
  private previousRows = new Map<Row, Panel>();
  private side: number;
  private x: number;
  private w: number;
  private en: boolean;
  private pageName: Record<Page, string>;
  pageRows = 0;
  tableTop = 0;
  chartDay = -1;
  searchFocus = false;
  focusId = '';
  constructor(readonly model: Model, readonly width: number, readonly height: number) {
    this.side = width < 1260 ? 190 : 216;
    this.x = this.side + 28;
    this.w = width - this.x - 28;
    this.en = model.en;
    this.pageName = this.en
      ? { overview: 'Overview', orders: 'Orders', inventory: 'Inventory' }
      : { overview: '运营概览', orders: '订单管理', inventory: '库存管理' };
  }
  private t = (zh: string, en: string) => (this.en ? en : zh);
  private block(
    key: string,
    x: number,
    y: number,
    w: number,
    h: number,
    inputs: unknown[],
    paint: (p: Block) => void,
    fill = bg
  ) {
    const prev = this.saved.get(key);
    if (
      prev &&
      prev.panel.x === x &&
      prev.panel.y === y &&
      prev.panel.w === w &&
      prev.panel.h === h &&
      prev.inputs.length === inputs.length &&
      prev.inputs.every((v, i) => v === inputs[i])
    ) {
      this.panes.push(prev.panel);
      return;
    }
    const panel = new Block(key, x, y, w, h, fill);
    paint(panel);
    this.panes.push(panel);
    this.saved.set(key, { inputs, panel });
  }
  build() {
    const { model: m, x, w, height: h, t, side, en } = this;
    this.panes = [];
    const overview = m.page === 'overview';
    this.block(
      'nav',
      0,
      0,
      side,
      h,
      [m.page, m.filter],
      (p) => {
        p.box(side - 1, 0, 1, h, rule);
        p.path('M0 6Q0 1 5 1H30L24 10H10V16H23L17 25H10V34H0Z', 24, 19, 30, 34, undefined, 0, orange);
        p.text('Forma', 62, 36, 26, ink, true);
        p.line(19, 76, side - 38);
        const link = (id: string, label: string, icon: Icon, cy: number, active: boolean) => {
          if (active) p.box(12, cy - 21, side - 25, 42, peach, 9);
          p.icon(icon, 36, cy, active ? accent : muted);
          p.text(label, 58, cy, 14, active ? accent : ink, active);
          p.hit(id, label, 12, cy - 21, side - 25, 42);
        };
        const quick = m.filter === 'low' || m.filter === 'pending';
        p.text(t('工作空间', 'WORKSPACE'), 24, 111, 11, faint, true);
        (['overview', 'orders', 'inventory'] as Page[]).forEach((key, i) =>
          link('nav:' + key, this.pageName[key], key, 151 + i * 48, m.page === key && !quick)
        );
        p.line(20, 290, side - 40);
        p.text(t('快捷视图', 'SAVED VIEWS'), 24, 324, 11, faint, true);
        link('quick:pending', t('等待发货', 'To ship'), 'clock', 366, m.filter === 'pending');
        link('quick:low', t('库存预警', 'Low stock'), 'warning', 414, m.filter === 'low');
        p.line(20, h - 186, side - 40);
        link('locale', en ? '简体中文' : 'English', 'globe', h - 155, false);
        link('lab', t('渲染性能对比', 'Render lab'), 'chart', h - 110, false);
        p.icon('link', side - 30, h - 110);
        p.line(20, h - 78, side - 40);
        p.box(22, h - 56, 34, 34, '#273852', 17);
        p.text('JL', 39, h - 39, 12, white, true, 'center');
        p.text(t('林嘉', 'Jia Lin'), 67, h - 48, 14, ink, true);
        p.text(t('店铺管理员', 'Store manager'), 67, h - 28, 12, muted);
      },
      white
    );
    this.block(
      'bar',
      side,
      0,
      this.width - side,
      headset,
      [m.page],
      (p) => {
        p.line(0, headset - 1, p.w);
        p.icon('store', 36, 31, ink);
        p.text('Forma Home', 55, 31, 14, ink, true);
        p.icon('right', 169, 31, faint);
        p.text(this.pageName[m.page], 190, 31, 14, muted);
        p.box(p.w - 287, 28, 7, 7, '#29ae83', 4);
        p.text(t('模拟店铺', 'Demo store'), p.w - 273, 31, 13, muted);
        p.box(p.w - 186, 22, 1, 18, rule);
        p.icon('calendar', p.w - 158, 31);
        p.text(t('2026 年 12 月 29 日', 'Dec 29, 2026'), p.w - 28, 31, 13, ink, false, 'right');
      },
      white
    );
    this.block('title', x, headset, w, 82, [m.page, m.range], (p) => {
      p.text(this.pageName[m.page], 0, 41, 25, ink, true);
      if (overview) {
        p.box(w - 184, 22, 184, 38, '#e9ecf1', 10);
        for (const [i, n] of [7, 30].entries()) {
          const lx = w - 181 + i * 89,
            selected = n === m.range;
          if (selected) p.box(lx, 25, 89, 32, white, 8, rule);
          const text = t('近 ' + n + ' 天', n + ' days');
          p.text(text, lx + 44, 41, 13, selected ? ink : muted, selected, 'center');
          p.hit('range:' + n, text, lx, 22, 89, 38);
        }
      } else {
        p.text(
          t('共 ' + count(m.total) + ' 条记录', count(m.total) + ' records'),
          en ? (m.page === 'inventory' ? 132 : 105) : 120,
          43,
          14,
          muted
        );
        p.box(w - 139, 22, 139, 38, ink, 9);
        p.icon('download', w - 115, 41, white);
        p.text(t('导出 CSV', 'Export CSV'), w - 96, 41, 14, white, true);
        p.hit('export', t('导出 CSV', 'Export CSV'), w - 139, 22, 139, 38);
      }
    });
    let y = 144;
    if (overview) y = this.dashboard(y, m.overview);
    this.list(y, overview);
    if (m.detail) this.drawer(m.detail);
    if (this.focusId) {
      const hit = this.hits().find((r) => r.id === this.focusId);
      if (hit && hit.h > 2) {
        const i = this.panes.findIndex((p) => p.hits.some((h) => h.id === hit.id));
        const original = this.panes[i];
        this.panes[i] = {
          ...original,
          items: [
            ...original.items,
            {
              kind: 'box',
              x: hit.x - original.x + 1,
              y: hit.y - original.y + 1,
              w: hit.w - 2,
              h: hit.h - 2,
              radius: 7,
              fill: 'transparent',
              stroke: blue,
            },
          ],
        };
      }
    }
    return this.panes;
  }
  hits() {
    const hits: Hit[] = [];
    for (const p of this.panes) {
      if (this.model.detail && p.key !== 'drawer') continue;
      for (const hit of p.hits) hits.push({ ...hit, x: hit.x + p.x, y: hit.y + p.y });
    }
    return hits;
  }
  private metric(p: Block, m: Metric, i: number) {
    const { w } = p;
    p.card();
    p.text(m.name, 18, 25, 13, muted, true);
    const value = i === 0 || i === 2 ? money(m.value) : count(m.value);
    p.text(value, 18, 59, w < 254 && value.length >= 9 ? 22 : 26, ink, true);
    const good = i === 3 ? m.change <= 0 : m.change >= 0;
    const color = good ? teal : '#c3433d';
    p.icon(m.change >= 0 ? 'up' : 'down', 26, 91, color);
    p.text(Math.abs(m.change).toFixed(1) + '%', 37, 91, 12, color, true);
    p.text(this.t('较上期', 'vs prior'), 96, 91, 12, faint);
    const sw = Math.min(w - 164, 98);
    trend(p, m.series, w - sw - 16, 68, sw, 27, [orange, '#4f79d9', '#2ba18b', '#cc8c2a'][i]);
  }
  private dashboard(y: number, o: Overview) {
    const { x, w, t, en } = this;
    const space = 16;
    o.metrics.forEach((m, i) => {
      const start = Math.floor((i * (w + space)) / 4);
      const end = Math.floor(((i + 1) * (w + space)) / 4) - space;
      this.block('metric' + i, x + start, y, end - start, 114, [m], (p) => this.metric(p, m, i));
    });
    y += 130;
    const lw = Math.floor((w - space) * 0.647),
      h = Math.max(242, Math.min(320, this.height - 630));
    this.block('chart', x, y, lw, h, [o, this.chartDay], (p) => {
      p.card();
      p.text(t('销售趋势', 'Sales trend'), 21, 29, 17, ink, true);
      p.box(lw - 146, 26, 16, 4, orange, 2);
      p.text(t('净销售额 (¥)', 'Net sales (¥)'), lw - 119, 29, 13, muted);
      const left = 70,
        top = 67,
        series = o.metrics[0].series,
        stepX = lw - left - 29,
        stepY = h - top - 44;
      const div = Math.max(1, 10 ** (Math.floor(Math.log10(Math.max(...series) || 1)) - 1));
      const max = 4 * div * Math.ceil(Math.max(...series, 1) / (4 * div));
      for (let i = 0; i <= 4; i++) {
        const yy = top + Math.round((i * stepY) / 4);
        const num = (max * (4 - i)) / 4;
        p.text(num >= 1000 ? num / 1000 + 'k' : String(num), left - 11, yy, 12, muted, false, 'right');
        p.line(left, yy, stepX);
      }
      const points = trend(p, series, left, top, stepX, stepY, orange, max);
      const focus = this.chartDay >= 0 && this.chartDay < series.length ? this.chartDay : series.length - 1;
      for (let i = 0; i < 7; i++) {
        const j = Math.round((i * (series.length - 1)) / 6);
        p.text(o.days[j].replace('-', '/'), left + points[j][0], h - 21, 12, muted, false, 'center');
      }
      const cx = left + points[focus][0],
        cy = top + points[focus][1];
      if (this.chartDay >= 0) {
        p.box(cx, top, 1, stepY, '#e7a487');
        const tx = Math.min(lw - 156, Math.max(left - 10, cx - 70)),
          ty = Math.max(44, cy - 46);
        p.box(tx, ty, 140, 32, ink, 7);
        p.text(o.days[focus], tx + 11, ty + 16, 12, '#ced4df');
        p.text(money(series[focus]), tx + 129, ty + 16, 12, white, true, 'right');
      }
      p.box(cx - 5, cy - 5, 10, 10, orange, 5);
      p.box(cx - 2, cy - 2, 4, 4, white, 2);
      p.hit('chart', t('每日销售额', 'Daily sales'), left, top, stepX, stepY);
    });
    this.block('channels', x + lw + space, y, w - lw - space, h, [o], (p) => {
      p.card();
      p.text(t('订单渠道', 'Orders by channel'), 21, 29, 17, ink, true);
      const cy = Math.round(h / 2) + 18,
        total = o.channels.reduce((s, v) => s + v.count, 0);
      const r = Math.min(Math.floor((p.w - 177) / 2) - 21, 72, Math.floor((h - 88) / 2));
      const cx = r + 33;
      let angle = -Math.PI / 2;
      const pt = (a: number) => [r + Math.cos(a) * r, r + Math.sin(a) * r].map((n) => n.toFixed(2)).join(' ');
      o.channels.forEach(({ name, count: n }, i) => {
        const rad = (2 * Math.PI * n) / total;
        p.path(
          'M' +
            pt(angle + 10 / r) +
            'A' +
            r +
            ' ' +
            r +
            ' 0 ' +
            (rad - 20 / r > Math.PI ? 1 : 0) +
            ' 1 ' +
            pt(angle + rad - 10 / r),
          cx - r,
          cy - r,
          2 * r,
          2 * r,
          colors[i],
          17
        );
        angle += rad;
        const lx = cx + r + 29,
          yy = cy - 54 + i * 36;
        p.box(lx, yy - 4, 9, 9, colors[i], 3);
        p.text(name, lx + 17, yy, 13, muted);
        p.text(((100 * n) / total).toFixed(1) + '%', p.w - 20, yy, 13, ink, true, 'right');
      });
      p.text(count(total), cx, cy - 7, r < 53 ? 17 : 21, ink, true, 'center');
      p.text(t('总订单', 'Orders'), cx, cy + 14, 12, muted, false, 'center');
    });
    return y + h + 16;
  }
  private toolbar(p: Block, filters: Filter[]) {
    const { model: m, t, en } = this;
    const field = p.w >= 1020 ? 268 : 224,
      fx = p.w - field - 19;
    let tx = 16;
    const step = Math.min(en ? 121 : 103, Math.floor((fx - tx - 12) / filters.length));
    for (const f of filters) {
      const active = m.filter === f.id;
      const w = step - 3;
      if (active) p.box(tx, 16, w, 34, peach, 8);
      p.text(
        f.label + '  ' + count(f.count),
        tx + Math.round(w / 2),
        33,
        13,
        active ? accent : muted,
        active,
        'center'
      );
      p.hit('filter:' + f.id, f.label, tx, 12, w, 42);
      tx += step;
    }
    p.box(fx, 15, field, 36, white, 9, this.searchFocus ? orange : '#d8dde5');
    p.icon('search', fx + 18, 33);
    const hint =
      m.page === 'orders'
        ? t('搜索订单、顾客或商品', 'Order, customer or item')
        : t('搜索 SKU、商品或仓库', 'SKU, product or location');
    p.text(m.query || hint, fx + 36, 33, 13, m.query ? ink : faint, false, 'left', field - 64);
    if (this.searchFocus && !m.query) p.box(fx + 34, 25, 1, 16, accent);
    p.hit('focus', hint, fx, 15, field, 36);
    if (m.query) {
      p.icon('close', p.w - 36, 33);
      p.hit('search:', t('清除搜索', 'Clear'), p.w - 53, 14, 34, 37);
    }
  }
  private list(y: number, overview: boolean) {
    const { model: m, t, x, w, en } = this;
    const sku = m.page === 'inventory';
    const cols = (
      sku
        ? [0, 0.117, 0.365, 0.472, 0.585, 0.692, 0.784, 0.883]
        : [0, 0.122, 0.276, 0.479, 0.586, 0.715, 0.832]
    ).map((v) => 20 + Math.floor((w - 42) * v));
    const head = overview ? 53 : 66,
      bar = head + 40;
    const available = this.height - y - bar - 20;
    const rows = Math.max(
      1,
      Math.min(overview ? 20 : 100, Math.floor((available - (overview ? 11 : 46)) / step))
    );
    const rh = overview ? Math.min(62, Math.floor((available - 11) / rows)) : step;
    this.tableTop = y + bar;
    this.pageRows = rows;
    const data = m.visible(rows),
      len = m.rows.length;
    this.block(
      'table',
      x,
      y,
      w,
      bar,
      [m.page, m.sort, m.desc, m.filter, m.query, this.searchFocus, overview ? null : m.filters],
      (p) => {
        p.box(0, 0, w, bar + 14, white, 14, rule);
        if (overview) {
          p.text(t('最近订单', 'Recent orders'), 20, 27, 17, ink, true);
          const all = t('全部订单', 'All orders');
          p.text(all, w - 48, 27, 13, accent, true, 'right');
          p.icon('go', w - 28, 27, accent);
          p.hit('nav:orders', all, w - 138, 6, 132, 42);
        } else this.toolbar(p, m.filters);
        p.box(1, head, w - 2, 40, '#f8f9fb');
        p.line(1, head, w - 2);
        p.line(1, bar - 1, w - 2);
        const labels = sku
          ? en
            ? ['SKU', 'Product', 'Category', 'Warehouse', 'Unit price', 'On hand', 'Incoming', 'Status']
            : ['商品 SKU', '商品名称', '类别', '仓库', '单价', '现货', '在途', '库存状态']
          : en
          ? ['Order ID', 'Customer', 'Product', 'Channel', 'Placed', 'Amount', 'Status']
          : ['订单编号', '顾客', '商品名称', '下单渠道', '下单时间', '实付金额', '订单状态'];
        labels.forEach((text, i) => {
          const sort = overview
            ? null
            : sku
            ? i === 4
              ? 'price'
              : i === 5
              ? 'stock'
              : null
            : i === 4
            ? 'date'
            : i === 5
            ? 'amount'
            : null;
          p.text(text, cols[i], head + 20, 12, sort && m.sort === sort ? accent : muted, true);
          if (sort) {
            p.icon(
              m.sort === sort ? (m.desc ? 'down' : 'up') : 'flip',
              cols[i] + (en ? Math.round(text.length * 6.7) : Math.min(4, text.length) * 12) + 14,
              head + 20,
              m.sort === sort ? accent : faint
            );
            p.hit('sort:' + sort, text, cols[i] - 6, head, cols[i + 1] - cols[i], 40);
          }
        });
      }
    );
    const end = this.tableTop + rows * rh;
    const active = m.detail?.id;
    // Keep the thumb outside row bounds. A single overlapping strip would
    // invalidate direct updates for every row in the viewport.
    const trackVisible = !overview && len > rows;
    const rowWidth = trackVisible ? w - 9 : w;
    const rowStart = this.panes.length;
    const nextRows = new Map<Row, Panel>();
    const reserved = new Set(data.map((r) => this.previousRows.get(r)?.key));
    let nextKey = 0;
    data.forEach((r, i) => {
      const selected = active === r.id;
      const fill = selected ? '#fff8f2' : white;
      const prior = this.previousRows.get(r);
      const top = this.tableTop + rh * i - m.inset;
      if (prior && prior.h === rh && prior.w === rowWidth && prior.fill === fill) {
        const panel =
          prior.y === top && prior.hits[0].id === 'open:' + i
            ? prior
            : {
                ...prior,
                y: top,
                hits: [{ ...prior.hits[0], id: 'open:' + i }],
              };
        nextRows.set(r, panel);
        this.panes.push(panel);
        return;
      }
      while (reserved.has('row' + nextKey)) nextKey++;
      const key = prior?.key ?? 'row' + nextKey++;
      const p = new Block(key, x, top, rowWidth, rh, fill);
      p.box(0, 0, 1, rh, rule);
      if (!trackVisible) p.box(w - 1, 0, 1, rh, rule);
      p.line(0, rh - 1, rowWidth);
      const cy = Math.floor(rh / 2);
      p.text(r.id, cols[0], cy, 13, ink, true);
      indicator(p, r, cols[1], cy, en);
      if (r.kind === 'order') {
        p.text(r.customer, cols[1] + 40, cy, 13, ink, true);
        p.text(r.product, cols[2], cy, 13, ink);
        p.text(r.channel, cols[3], cy, 13, muted);
        p.text(r.date, cols[4], cy, 13, muted);
        p.text(money(r.amount), cols[5], cy, 13, ink, true);
        tag(p, r, cols[6], cy, en);
      } else {
        p.text(r.product, cols[1] + 40, cy, 13, ink, true);
        p.text(r.category, cols[2], cy, 13, muted);
        p.text(r.warehouse, cols[3], cy, 13, muted);
        p.text(money(r.price), cols[4], cy, 13, ink);
        p.text(count(r.stock), cols[5], cy - 5, 13, ink, true);
        const tw = cols[6] - cols[5] - 24;
        p.box(cols[5], cy + 8, tw, 4, rule, 2);
        if (r.stock)
          p.box(
            cols[5],
            cy + 8,
            Math.min(tw, Math.max(2, Math.round((tw * r.stock) / (4 * r.threshold)))),
            4,
            r.status === 'healthy' ? '#41ad98' : orange,
            2
          );
        p.text(count(r.inbound), cols[6], cy, 13, muted);
        tag(p, r, cols[7], cy, en);
      }
      p.icon('right', w - 24, cy, faint);
      p.hit('open:' + i, r.id + ' ' + r.product);
      nextRows.set(r, p);
      this.panes.push(p);
    });
    this.previousRows = nextRows;
    if (m.inset) {
      // Clip just the two boundary rows in the shared scene. Retain complete rows
      // above in the viewport cache, so moving a row never clips it permanently.
      const first = this.panes[rowStart],
        last = this.panes[rowStart + rows];
      const h = rh - m.inset;
      this.panes[rowStart] = {
        ...first,
        y: this.tableTop,
        h,
        items: first.items.map((item) => ({ ...item, y: item.y - m.inset })),
        hits: [{ ...first.hits[0], h }],
      };
      this.panes[rowStart + rows] = { ...last, h: m.inset, hits: [{ ...last.hits[0], h: m.inset }] };
    }
    if (data.length < rows) {
      this.block(
        'empty',
        x,
        this.tableTop + data.length * rh,
        w,
        (rows - data.length) * rh,
        [len === 0],
        (p) => {
          p.box(0, 0, 1, p.h, rule);
          p.box(w - 1, 0, 1, p.h, rule);
          if (len === 0) {
            p.icon('search', Math.floor(w / 2), Math.floor(p.h / 2) - 38);
            p.text(
              t('没有匹配的记录', 'No matching records'),
              Math.floor(w / 2),
              Math.floor(p.h / 2),
              16,
              ink,
              true,
              'center'
            );
            p.text(
              t('清除搜索与筛选', 'Clear search and filters'),
              Math.floor(w / 2),
              Math.floor(p.h / 2) + 36,
              14,
              accent,
              true,
              'center'
            );
            p.hit(
              'nav:' + m.page,
              t('重置', 'Reset'),
              Math.floor(w / 2) - 105,
              Math.floor(p.h / 2) + 16,
              210,
              42
            );
          }
        },
        white
      );
    }
    if (trackVisible) {
      const track = rows * rh,
        thumb = Math.max(28, Math.round((track * rows) / len));
      this.block(
        'scrollbar',
        x + w - 9,
        this.tableTop,
        9,
        track,
        [m.offset, len, m.inset],
        (p) => {
          p.box(8, 0, 1, track, rule);
          p.box(1, Math.round(((track - thumb) * m.scrollTop) / m.maxScroll), 5, thumb, '#c6ccd6', 3);
          p.hit('scrollbar', t('滚动位置', 'Scroll position'));
        },
        white
      );
    }
    this.block('foot', x, end, w, overview ? 11 : 46, [m.page, m.offset, len, rows, data.length], (p) => {
      p.box(0, -16, w, p.h + 16, white, 14, rule);
      if (overview) return;
      p.line(0, 0, w);
      const a = m.offset,
        b = a + data.length;
      p.text(
        (len ? count(a + 1) + ' – ' + count(b) : '0') + '   /   ' + count(len) + t(' 条记录', ' records'),
        19,
        23,
        13,
        muted
      );
      p.text(
        t('滚动浏览 · 点击行查看详情', 'Scroll to browse · Click a row for details'),
        w - 112,
        23,
        12,
        muted,
        false,
        'right'
      );
      for (const i of [0, 1]) {
        const left = w - 89 + i * 37,
          disabled = i ? a + rows >= len : !m.scrollTop;
        p.box(left, 8, 30, 30, white, 7, rule);
        p.icon(i ? 'down' : 'up', left + 15, 23, disabled ? '#c9cdd4' : ink);
        if (!disabled)
          p.hit(
            'scroll:' + (i ? rows : -rows),
            i ? t('向下', 'Next rows') : t('向上', 'Previous rows'),
            left,
            8,
            30,
            30
          );
      }
    });
  }
  private drawer(row: Row) {
    const { height: h, width: w, t, en } = this;
    const order = row.kind === 'order';
    this.block(
      'drawer',
      w - 432,
      0,
      432,
      h,
      [row],
      (p) => {
        p.box(0, 0, 1, h, '#ccd1d9');
        p.box(1, 0, 3, h, '#f0f2f5');
        p.text(
          order ? t('订单详情', 'Order details') : t('商品详情', 'Stock details'),
          28,
          37,
          20,
          ink,
          true
        );
        p.icon('close', 395, 37, ink);
        p.hit('close', t('关闭', 'Close'), 372, 14, 46, 46);
        p.line(24, 71, 384);
        p.text(row.id, 28, 111, 24, ink, true);
        tag(p, row, 300, 111, en);
        p.box(25, 151, 382, 90, bg, 12);
        p.icon('inventory', 56, 196, ink);
        p.text(row.product, 83, 184, 16, ink, true);
        p.text(
          order ? row.sku + '    × ' + row.quantity : row.category + '    ' + row.warehouse,
          83,
          210,
          14,
          muted
        );
        const fields = order
          ? [
              [t('实付金额', 'Paid'), money(row.amount)],
              [t('下单渠道', 'Channel'), row.channel],
              [t('下单时间', 'Placed at'), '2026-' + row.date],
              [t('收件人', 'Recipient'), row.customer],
              [t('收货城市', 'Destination'), row.city],
            ]
          : [
              [t('商品单价', 'Unit price'), money(row.price)],
              [t('当前库存', 'On hand'), String(row.stock)],
              [t('在途数量', 'Incoming'), String(row.inbound)],
              [t('预警阈值', 'Reorder at'), String(row.threshold)],
              [t('现货总值', 'Stock value'), money(row.stock * row.price)],
            ];
        fields.forEach(([k, v], i) => {
          p.text(k, 29, 285 + i * 54, 14, muted);
          p.text(v, 402, 285 + i * 54, 15, ink, true, 'right');
          p.line(28, 312 + i * 54, 375);
        });
        const write = order ? row.status === 'pending' : true;
        if (write) {
          p.text(
            order
              ? t('确认后，订单状态将更新为运输中。', 'Confirm to move this order to Shipped.')
              : t(
                  '登记额外到货 50 件，现货将变为 ' + (row.stock + 50) + ' 件。',
                  'Add 50 units to bring on-hand stock to ' + (row.stock + 50) + '.'
                ),
            28,
            h - 109,
            13,
            muted
          );
        }
        const action = write ? (order ? 'ship' : 'restock') : 'close';
        const label = write
          ? order
            ? t('确认发货', 'Confirm shipment')
            : t('入库 50 件', 'Receive 50 units')
          : t('返回', 'Back');
        p.box(26, h - 78, 380, 46, write ? accent : ink, 9);
        p.text(label, 216, h - 55, 15, white, true, 'center');
        p.hit(action, label, 26, h - 78, 380, 46);
      },
      white
    );
  }
}
