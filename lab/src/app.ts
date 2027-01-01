import { TableHeader, TableElement, Columns, Sort, sortRows, Row } from 'motmot-table';
import { Button, Checkbox, Switch, Badge, Progress, Link } from 'motmot-ui/layers';

const el = (id: string) => document.getElementById(id)!;
const canvas = (id: string) => el(id) as HTMLCanvasElement;
const input = (id: string) => el(id) as HTMLInputElement;
const viewport = document.querySelector<HTMLElement>('.viewport')!;
const number = (n: number) => n.toLocaleString('en-US');
const selected = new Set<string>();
const names = [
  '便携式蓝牙音箱',
  '无线降噪耳机',
  '机械键盘',
  '智能运动手表',
  '桌面阅读灯',
  '多口充电器',
  '旅行收纳包',
  '磁吸移动电源',
  '折叠支架',
  '无线鼠标',
  '全景运动相机',
  '智能保温杯',
];
const variants = ['云雾白', '岩石灰', '松柏绿', '午夜蓝', '琥珀棕', '浅沙色'];
const stores = ['上海仓', '杭州仓', '北京仓', '深圳仓'];
const source = Array.from({ length: 100000 }, (_, i) => {
  const qty = (i * 137 + 374) % 501;
  return {
    sku: 'SKU-' + String(i + 1).padStart(6, '0'),
    name: names[i % names.length] + ' · ' + variants[(i * 5 + Math.floor(i / 12)) % 6],
    store: stores[(i * 3 + Math.floor(i / 5)) % 4],
    qty,
    price: ((i * 43 + 129) % 990) + 9,
    status: qty < 100 ? '低库存' : qty > 435 ? '充足' : '正常',
  };
});
type Item = (typeof source)[number];
let items: readonly Item[] = source;
let low = false;
let sort: Sort = { key: '', direction: 0 };
const header = new TableHeader({ canvas: canvas('head'), width: 1, height: 42 });
const table = new TableElement({ canvas: canvas('rows'), width: 1, height: 1 });
const toggle = new Switch({ canvas: canvas('low'), width: 36, height: 21 });
const download = new Button({ canvas: canvas('save'), width: 106, height: 38 });
const viewHeight = 50;
const palette = (qty: number) =>
  qty < 100
    ? ['#b34317', '#fff0e5', '#e68249']
    : qty > 435
    ? ['#355eaf', '#e9efff', '#6185d3']
    : ['#146953', '#e2f4ea', '#49a487'];
function select(row: Row, checked: boolean) {
  if (checked) selected.add(String(row.sku));
  else selected.delete(String(row.sku));
  draw();
}
function columns(width: number): Columns {
  return {
    check: {
      label: '',
      width: 48,
      fixed: true,
      formatter: (row) => ({
        element: Checkbox,
        config: { width: 18, height: 18 },
        props: {
          motion: false,
          value: selected.has(String(row.sku)),
          onChange: (value: boolean) => select(row, value),
        },
      }),
    },
    sku: { label: 'SKU', width: 135, sortable: true },
    name: { label: '商品名称', width: width - 48 - 135 - 108 - 115 - 150 - 110 - 118, sortable: true },
    store: { label: '仓库', width: 108 },
    qty: { label: '可用库存', width: 115, sortable: true, formatter: (r) => r.qty + ' 件' },
    level: {
      label: '库存水位',
      width: 150,
      formatter: (r) => ({
        element: Progress,
        config: { width: 110, height: 6 },
        props: { motion: false, value: r.qty, max: 500, color: palette(Number(r.qty))[2] },
      }),
    },
    status: {
      label: '状态',
      width: 110,
      formatter: (r) => ({
        element: Badge,
        config: { width: r.status === '低库存' ? 66 : 54, height: 24 },
        props: {
          text: r.status,
          color: palette(Number(r.qty))[0],
          background: palette(Number(r.qty))[1],
          theme: { font: '500 12pr system-ui' },
        },
      }),
    },
    price: {
      label: '单价',
      width: 118,
      sortable: true,
      fixed: 'right',
      formatter: (r) => '¥ ' + Number(r.price).toFixed(2),
    },
  };
}
let fields = columns(1020);
function draw() {
  const top = viewport.scrollTop;
  table.init({
    data: items,
    dataConfig: fields,
    config: { rowHeight: viewHeight },
    scrollTop: top,
    onRowClick: (r) => select(r, !selected.has(String(r.sku))),
  });
  const { start, end } = table.range;
  el('range').textContent = items.length
    ? '第 ' + number(start + 1) + ' – ' + number(end) + ' 行，共 ' + number(items.length) + ' 行'
    : '共 0 行';
  el('selection').textContent = '已选 ' + number(selected.size) + ' 项';
  el('clear').hidden = selected.size === 0;
  el('footnote').textContent =
    '当前绘制 ' + (end - start) + ' 行  /  数据集 ' + number(Number(input('count').value)) + ' 行';
}
function drawHeader() {
  header.init({
    config: fields,
    sort,
    onSort: (next) => {
      sort = next;
      refresh();
    },
  });
}
function fit() {
  if (el('tablePage').hidden || !items.length) return;
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  if (!w || !h) return;
  fields = columns(w);
  table.resize(w, h);
  header.resize(w, 42);
  drawHeader();
  draw();
}
function refresh() {
  const query = input('query').value.trim().toLowerCase();
  const store = input('store').value;
  const rows = source
    .slice(0, Number(input('count').value))
    .filter(
      (r) =>
        (!low || r.qty < 100) &&
        (!store || r.store === store) &&
        (!query || r.name.includes(query) || r.sku.toLowerCase().includes(query))
    );
  items = sortRows(rows, sort);
  viewport.scrollTop = 0;
  el('spacer').style.height = Math.max(viewport.clientHeight, items.length * viewHeight) + 'px';
  viewport.hidden = !items.length;
  el('empty').hidden = !!items.length;
  if (items.length) fit();
  else {
    drawHeader();
    draw();
  }
}
function exportCSV() {
  const chosen = selected.size ? source.filter((row) => selected.has(row.sku)) : items;
  const data = [
    'SKU,商品名称,仓库,可用库存,状态,单价',
    ...chosen.map((r) => [r.sku, r.name, r.store, r.qty, r.status, r.price].join(',')),
  ];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + data.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'motmot-inventory.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function flip() {
  low = !low;
  el('lowToggle').setAttribute('aria-checked', String(low));
  toggle.init({ value: low, onChange: flip });
  refresh();
}
toggle.init({ value: false, onChange: flip });
download.init({ text: '导出 CSV ↓', action: exportCSV });
el('export').onclick = (e) => {
  if (e.target === el('export')) exportCSV();
};
el('lowToggle').onclick = (e) => {
  if (e.target === el('lowToggle')) flip();
};
el('query').oninput = refresh;
el('store').onchange = refresh;
el('count').onchange = () => {
  selected.clear();
  refresh();
};
el('clear').onclick = () => {
  selected.clear();
  draw();
};
el('start').onclick = () => {
  viewport.scrollTop = 0;
};
viewport.onscroll = draw;
new ResizeObserver(fit).observe(viewport);
function tab(show: boolean) {
  el('tableTab').setAttribute('aria-selected', String(!show));
  el('galleryTab').setAttribute('aria-selected', String(show));
  el('tablePage').hidden = show;
  el('gallery').hidden = !show;
  if (!show) fit();
}
el('tableTab').onclick = () => tab(false);
el('galleryTab').onclick = () => tab(true);
function sample(title: string, label: string, w: number, h: number) {
  const item = document.createElement('article');
  item.className = 'card';
  item.innerHTML =
    '<h2>' + title + ' · <code>' + label + '</code></h2><div class="sample"><canvas></canvas></div>';
  el('cards').append(item);
  return { canvas: item.querySelector('canvas')!, width: w, height: h };
}
const button = new Button(sample('按钮', 'Button', 140, 40));
let presses = 0;
function press() {
  button.init({ text: '已点击 ' + ++presses + ' 次', action: press });
}
button.init({ text: '点击试用', action: press });
for (const widget of [
  new Checkbox(sample('复选框', 'Checkbox', 24, 24)),
  new Switch(sample('开关', 'Switch', 46, 26)),
]) {
  const change = (value: boolean) => widget.init({ value, onChange: change });
  change(true);
}
new Badge(sample('状态标签', 'Badge', 76, 28)).init({ text: '已入库' });
new Progress(sample('进度条', 'Progress', 168, 10)).init({ value: 0.7 });
new Link(sample('链接', 'Link', 124, 32)).init({
  text: '查看 GitHub ↗',
  href: 'https://github.com/yamiyang/motmot',
});
refresh();
