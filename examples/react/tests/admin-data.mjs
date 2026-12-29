import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../admin/model.ts', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const { Model } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('Both locales use the same 10,000 orders, prices and 1,200 warehouse SKUs', () => {
  const cn = new Model('inventory');
  const en = new Model('inventory', true);
  assert.equal(cn.rows.length, 1200);
  const index = new Map(cn.rows.map((s) => [s.id, s]));
  assert.equal(index.size, 1200);
  const stocks = (m) => m.rows.map((s) => [s.id, s.stock, s.threshold, s.inbound, s.price, s.status]);
  assert.deepEqual(stocks(cn), stocks(en));
  assert.notEqual(cn.rows[0].product, en.rows[0].product);
  for (const m of [cn, en]) m.act('nav:orders');
  assert.equal(cn.rows.length, 10000);
  assert.equal(new Set(cn.rows.map((r) => r.id)).size, 10000);
  for (const [i, order] of cn.rows.entries()) {
    const sku = index.get(order.sku);
    assert.equal(order.product, sku.product);
    assert.equal(order.amount, order.quantity * sku.price);
    if (i > 0) assert.ok(order.date <= cn.rows[i - 1].date);
    const match = en.rows[i];
    for (const key of ['id', 'day', 'date', 'amount', 'sku', 'quantity', 'status']) {
      assert.equal(match[key], order[key]);
    }
  }
  assert.notEqual(cn.rows[0].customer, en.rows[0].customer);
});

function totals(orders) {
  const paid = orders.filter((order) => order.status !== 'refunded');
  const net = paid.reduce((sum, order) => sum + order.amount, 0);
  return [net, orders.length, net / paid.length, orders.filter((r) => r.status === 'pending').length];
}

test('Both overview ranges reconcile with individual orders, refunds, previous periods and daily series', () => {
  const m = new Model('orders');
  const orders = m.rows;
  m.act('nav:overview');
  for (const days of [30, 7]) {
    m.act('range:' + days);
    const view = m.overview;
    assert.deepEqual(view.recent, orders.slice(0, view.recent.length));
    const selected = orders.filter((o) => o.day < days);
    const prior = totals(orders.filter((o) => o.day >= days && o.day < 2 * days));
    const now = totals(selected);
    assert.deepEqual(
      view.metrics.map((m) => m.value),
      now.map(Math.round)
    );
    assert.deepEqual(
      view.metrics.map((m) => m.change),
      now.map((value, i) => Math.round((1000 * (value - prior[i])) / prior[i]) / 10)
    );
    const series = view.days.map((date) =>
      totals(selected.filter((o) => o.date.startsWith(date))).map(Math.round)
    );
    assert.equal(series.length, days);
    view.metrics.forEach((metric, i) =>
      assert.deepEqual(
        metric.series,
        series.map((day) => day[i])
      )
    );
    assert.equal(view.channels.length, 4);
    assert.equal(
      view.channels.reduce((sum, ch) => sum + ch.count, 0),
      selected.length
    );
    for (const ch of view.channels) {
      assert.equal(ch.count, selected.filter((o) => o.channel === ch.name).length);
    }
  }
});

test('Filter, full-text search, sorting and virtual windows compose across all records', () => {
  const m = new Model('orders');
  const orders = m.rows;
  m.visible(12);
  m.act('scroll:8');
  assert.deepEqual(m.visible(12), orders.slice(8, 20));
  m.act('filter:pending');
  assert.equal(m.offset, 0);
  const pending = orders.filter((r) => r.status === 'pending');
  assert.equal(m.filters.find((f) => f.id === 'pending').count, pending.length);
  m.act('search:林');
  const matches = pending.filter((r) => r.customer.includes('林'));
  assert.ok(matches.length > 12);
  assert.deepEqual(m.rows, matches);
  m.act('sort:amount');
  assert.deepEqual(
    m.rows,
    matches.slice().sort((a, b) => b.amount - a.amount)
  );
  m.act('sort:amount');
  assert.deepEqual(
    m.rows,
    matches.slice().sort((a, b) => a.amount - b.amount)
  );
  m.act('scroll:10000');
  assert.deepEqual(m.visible(12), m.rows.slice(-12));
  assert.deepEqual(m.visible(15), m.rows.slice(-15));
  m.act('open:2');
  assert.equal(m.detail, m.rows.at(-13));
  m.act('scroll:-30');
  assert.equal(m.offset, m.rows.length - 15);
  m.act('close');
  m.act('top:0');
  assert.equal(m.offset, 0);
  m.act('search:absent');
  assert.deepEqual(m.visible(12), []);
  m.act('nav:inventory');
  assert.equal(m.query, '');
  assert.equal(m.filter, 'all');
  assert.equal(m.sort, null);
  m.act('search:fm-l');
  assert.equal(m.rows.length, 240);
  assert.ok(m.rows.every((s) => s.id.startsWith('FM-L')));
  m.act('sort:stock');
  assert.equal(m.rows[0].stock, Math.max(...m.rows.map((s) => s.stock)));
});

test('Shipping is single-use and refreshes cached aggregates, facets and search results', () => {
  const m = new Model();
  const month = m.overview;
  m.act('range:7');
  const week = m.overview;
  m.act('nav:orders');
  m.act('filter:pending');
  const before = m.rows.length;
  m.act('search:待发货');
  m.act('open:0');
  const id = m.detail.id;
  m.act('ship');
  assert.equal(m.detail, null);
  assert.equal(m.rows.length, before - 1);
  assert.equal(m.filters.find((f) => f.id === 'pending').count, before - 1);
  m.act('filter:all');
  m.act('search:' + id);
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].status, 'shipped');
  m.act('open:0');
  m.act('ship');
  assert.equal(m.snapshot().writes, 1);
  assert.deepEqual(m.snapshot().lastChange, [id, 'shipped']);
  m.act('nav:overview');
  assert.equal(m.overview.metrics[3].value, week.metrics[3].value - 1);
  m.act('range:30');
  assert.equal(m.overview.metrics[3].value, month.metrics[3].value - 1);
  assert.equal(m.overview.metrics[0].value, month.metrics[0].value);
  assert.equal(m.overview.recent[0].status, 'shipped');
});

test('Restocking at the bottom keeps the window filled and changes only the intended SKU', () => {
  const m = new Model('inventory', true);
  const before = new Map(m.rows.map((r) => [r.id, r.stock]));
  m.act('filter:low');
  m.visible(10);
  m.act('top:99999');
  const oldOffset = m.offset;
  m.act('open:9');
  const { id, stock } = m.detail;
  m.act('restock');
  assert.equal(m.offset, oldOffset - 1);
  assert.equal(m.visible(10).length, 10);
  assert.ok(!m.rows.some((r) => r.id === id));
  assert.deepEqual(m.snapshot().lastChange, [id, stock + 50]);
  m.act('nav:orders');
  m.act('nav:inventory');
  for (const sku of m.rows) assert.equal(sku.stock, before.get(sku.id) + (sku.id === id ? 50 : 0));
  m.act('search:' + id.toLowerCase());
  assert.equal(m.rows[0].status, 'healthy');
});
