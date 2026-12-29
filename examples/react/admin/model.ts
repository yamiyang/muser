import type { Page } from './scene';

export type Status = 'pending' | 'shipped' | 'delivered' | 'refunded';
export type StockStatus = 'low' | 'out' | 'healthy';
export type Sort = 'amount' | 'stock' | 'date' | 'price';
export interface Order {
  kind: 'order';
  id: string;
  customer: string;
  city: string;
  product: string;
  sku: string;
  date: string; // MM-DD HH:mm
  day: number; // 0 = 2026-12-29
  quantity: number;
  amount: number;
  channel: string;
  status: Status;
  label: string;
}
export interface SKU {
  kind: 'sku';
  id: string;
  product: string;
  category: string;
  warehouse: string;
  price: number;
  stock: number;
  inbound: number;
  threshold: number;
  status: StockStatus;
  label: string;
}
export type Row = Order | SKU;
export interface Metric {
  name: string;
  value: number;
  change: number; // percentage points of relative growth, e.g. 8.2
  series: number[]; // oldest first
}
export interface Overview {
  metrics: Metric[]; // revenue, order count, average paid order, pending
  days: string[]; // MM-DD
  channels: { name: string; count: number }[];
  recent: Order[];
}
export interface Filter {
  id: string;
  label: string;
  count: number;
}

import { catalog, sales, dates, labels, stockStatus } from './data';

function summarize(orders: Order[], range: 7 | 30, en: boolean): Overview {
  const n = range * 2;
  const revenue = Array<number>(n).fill(0);
  const count = Array<number>(n).fill(0);
  const paid = Array<number>(n).fill(0);
  const pending = Array<number>(n).fill(0);
  const buckets = new Map<string, number>();
  for (const order of orders) {
    if (order.day >= n) break;
    const i = n - order.day - 1;
    if (order.day < range) {
      buckets.set(order.channel, (buckets.get(order.channel) ?? 0) + 1);
    }
    count[i]++;
    if (order.status !== 'refunded') {
      paid[i]++;
      revenue[i] += order.amount;
      if (order.status === 'pending') pending[i]++;
    }
  }
  const sum = (data: number[], start: number) => {
    let total = 0;
    for (let i = start; i < start + range; i++) total += data[i];
    return total;
  };
  function metric(name: string, data: number[], denominator?: number[]): Metric {
    const value = (start: number) =>
      sum(data, start) / (denominator ? Math.max(sum(denominator, start), 1) : 1);
    const current = value(range),
      prior = value(0);
    return {
      name,
      value: Math.round(current),
      change: prior ? Math.round(((current - prior) * 1000) / prior) / 10 : 0,
      series: data
        .slice(range)
        .map((v, i) => (denominator ? Math.round(v / Math.max(denominator[i + range], 1)) : v)),
    };
  }
  return {
    metrics: [
      metric(en ? 'Net sales' : '销售净额', revenue),
      metric(en ? 'Orders' : '订单数', count),
      metric(en ? 'Avg. order' : '客单价', revenue, paid),
      metric(en ? 'Pending' : '待发货', pending),
    ],
    days: dates.slice(0, range).reverse(),
    channels: Array.from(buckets, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    recent: orders.slice(0, 20),
  };
}

const statuses = ['pending', 'shipped', 'delivered', 'refunded'] as const;
const availability = ['low', 'out', 'healthy'] as const;

function numeric(row: Row, field: Sort): number {
  if (row.kind === 'order') return field === 'amount' ? row.amount : Number(row.id.slice(4));
  return field === 'price' ? row.price : row.stock;
}

function keywords(r: Row) {
  return (
    r.kind === 'order'
      ? [r.id, r.customer, r.city, r.product, r.sku, r.date, r.amount, r.channel, r.label]
      : [r.id, r.product, r.category, r.warehouse, r.price, r.label]
  )
    .join(' ')
    .toLowerCase();
}

export class Model {
  range: 7 | 30 = 30;
  filter = 'all';
  query = '';
  sort: Sort | null = null;
  desc = true;
  offset = 0;
  detail: Row | null = null;

  private skus: SKU[];
  private orders: Order[];
  private names: ReturnType<typeof labels>;
  private windows = new Map<number, Overview>();
  private view?: Row[];
  private facets?: Filter[];
  private searchIndex = new WeakMap<Row, string>();
  private capacity = 1;
  private writes = 0;
  private lastChange: [string, string | number] | null = null;

  constructor(public page: Page = 'overview', readonly en = false) {
    this.names = labels(en);
    this.skus = catalog(en);
    this.orders = sales(en, this.skus);
  }
  get overview() {
    let value = this.windows.get(this.range);
    if (!value) {
      value = summarize(this.orders, this.range, this.en);
      this.windows.set(this.range, value);
    }
    return value;
  }
  private get source(): Row[] {
    return this.page === 'inventory' ? this.skus : this.orders;
  }
  get total() {
    return this.source.length;
  }
  // Facets describe the whole dataset, independent of search or active tab.
  get filters(): Filter[] {
    if (!this.facets) {
      const options = this.page === 'inventory' ? availability : statuses;
      const counts: Record<string, number> = {};
      for (const row of this.source) counts[row.status] = (counts[row.status] ?? 0) + 1;
      this.facets = [
        { id: 'all', label: this.names.all, count: this.total },
        ...options.map((id) => ({ id, label: this.names[id], count: counts[id] ?? 0 })),
      ];
    }
    return this.facets;
  }
  get rows(): Row[] {
    if (this.page === 'overview') return this.overview.recent;
    if (this.view) return this.view;
    let list = this.source;
    if (this.filter !== 'all') list = list.filter((row) => row.status === this.filter);
    const needle = this.query.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) => {
        let text = this.searchIndex.get(row);
        if (text === undefined) {
          text = keywords(row);
          this.searchIndex.set(row, text);
        }
        return text.includes(needle);
      });
    }
    const field = this.sort;
    if (field) {
      if (list === this.source) list = list.slice();
      const dir = this.desc ? -1 : 1;
      list.sort((a, b) => dir * (numeric(a, field) - numeric(b, field)));
    }
    this.view = list;
    return list;
  }
  private clamp(offset: number) {
    return Math.max(0, Math.min(this.rows.length - this.capacity, offset));
  }
  visible(count: number) {
    this.capacity = Math.max(1, Math.trunc(count));
    this.offset = this.clamp(this.offset);
    return this.rows.slice(this.offset, this.offset + this.capacity);
  }
  private resetView() {
    this.view = undefined;
    this.detail = null;
    this.offset = 0;
  }
  private finish(change: [string, string | number]) {
    this.writes++;
    this.lastChange = change;
    this.facets = this.view = undefined;
    this.detail = null;
    this.offset = this.clamp(this.offset);
  }
  act(id: string): void {
    const separator = id.indexOf(':');
    const key = separator < 0 ? id : id.slice(0, separator);
    const arg = separator < 0 ? '' : id.slice(separator + 1);
    const number = Number(arg);
    switch (key) {
      case 'nav':
        if (arg === 'overview' || arg === 'orders' || arg === 'inventory') {
          this.page = arg;
          this.filter = 'all';
          this.query = '';
          this.sort = null;
          this.desc = true;
          this.facets = undefined;
          this.resetView();
        }
        break;
      case 'range':
        if (number === 7 || number === 30) this.range = number;
        break;
      case 'filter':
        if (this.filters.some((f) => f.id === arg)) {
          this.filter = arg;
          this.resetView();
        }
        break;
      case 'search':
        if (arg !== this.query) {
          this.query = arg;
          this.resetView();
        }
        break;
      case 'sort':
        if (
          (this.page === 'inventory' && (arg === 'stock' || arg === 'price')) ||
          (this.page === 'orders' && (arg === 'amount' || arg === 'date'))
        ) {
          this.desc = arg !== this.sort || !this.desc;
          this.sort = arg;
          this.resetView();
        }
        break;
      case 'top':
      case 'scroll':
        if (!this.detail && this.page !== 'overview' && Number.isSafeInteger(number)) {
          this.offset = this.clamp(key === 'top' ? number : this.offset + number);
        }
        break;
      case 'open':
        if (Number.isInteger(number) && number >= 0) this.detail = this.rows[this.offset + number] ?? null;
        break;
      case 'close':
        this.detail = null;
        break;
      case 'ship': {
        const item = this.detail;
        if (item?.kind !== 'order' || item.status !== 'pending') break;
        const index = this.orders.indexOf(item);
        this.orders[index] = { ...item, status: 'shipped', label: this.names.shipped };
        this.windows.clear();
        this.finish([item.id, 'shipped']);
        break;
      }
      case 'restock': {
        const item = this.detail;
        if (item?.kind !== 'sku') break;
        const index = this.skus.indexOf(item);
        const stock = item.stock + 50;
        const status = stockStatus(stock, item.threshold);
        this.skus[index] = { ...item, stock, status, label: this.names[status] };
        this.finish([item.id, stock]);
        break;
      }
    }
  }
  snapshot() {
    return {
      page: this.page,
      range: this.range,
      filter: this.filter,
      query: this.query,
      sort: this.sort,
      desc: this.desc,
      offset: this.offset,
      total: this.total,
      filtered: this.rows.length,
      visible: this.rows
        .slice(this.offset, this.offset + this.capacity)
        .map((r) => [r.id, r.status, r.kind === 'sku' ? r.stock : r.amount]),
      metrics: this.page === 'overview' ? this.overview.metrics.map((m) => m.value) : null,
      detail: this.detail?.id ?? null,
      writes: this.writes,
      lastChange: this.lastChange,
    };
  }
}
