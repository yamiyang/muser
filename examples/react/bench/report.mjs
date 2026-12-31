// Convert a trends.mjs run or a commit history into a standalone offline report.
import assert from 'node:assert/strict';
import { compareGrid } from './comparison.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const [input, output, ...rest] = process.argv.slice(2);
assert(input && output && !rest.length, 'Usage: node bench/report.mjs results.json report.html');
assert.notEqual(resolve(input), resolve(output), 'The report needs its own output file');
const run = JSON.parse(await readFile(input, 'utf8'));
const metrics = [
  [
    'medianMs',
    '提交中位数',
    '从提交数据开始计时。Motmot 在同步渲染完成时停止，React 在提交后读完布局时停止。',
  ],
  ['p95Ms', '提交 P95', '每轮有至少 95% 的提交在这个时间内完成，再取各轮中位数。'],
  ['cpuMs', '主线程 CPU', '用 Chromium 主线程的任务总时长除以实测更新次数，包含样式和布局工作。'],
  ['fcpMs', '首屏 FCP', '从新页面开始导航，到浏览器记录首次内容绘制。页面上只有一张网格。', true],
  ['mountMs', '首次挂载', '从应用入口执行到首次提交完成。浏览器可能稍后才绘制画面。', true],
  ['frameMs', '帧间隔', '连续两次动画帧回调的时间差，包含等待刷新和错过刷新的时间。'],
  ['frameP95Ms', '帧间隔 P95', '每轮帧间隔的第 95 百分位数，再取各轮中位数。'],
];
// A single run contains several frozen builds against one React baseline.
// Each history record instead contains its own paired DOM measurement.
const history = run.schema === 2;
if (history) {
  assert(Array.isArray(run.records) && run.records.length, 'No history records');
  const ids = new Set();
  for (const r of run.records) {
    assert(typeof r.id === 'string' && r.id && !ids.has(r.id), 'Missing or duplicate record ID');
    ids.add(r.id);
    assert(Number.isFinite(Date.parse(r.recordedAt)), 'Invalid timestamp for ' + r.id);
  }
} else {
  assert(run.modes.includes('auto') && run.modes.includes('dom'), 'Expected Motmot and React DOM');
  assert(run.cases.length > 0, 'No measured grids');
}
for (const record of history ? run.records : [run]) {
  for (const section of ['first', 'updates']) {
    const rows = record.summary[section];
    assert(Array.isArray(rows) && rows.length, 'No ' + section + ' data for ' + record.id);
    const groups = new Map();
    for (const row of rows) {
      const spec = section === 'first' ? String(row.size) : row.size + '/' + row.tiles;
      const modes = groups.get(spec) ?? new Set();
      assert(!modes.has(row.mode), 'Duplicate mode ' + row.mode + ' at ' + spec);
      modes.add(row.mode);
      groups.set(spec, modes);
      for (const [key, , , initial] of metrics) {
        if (!!initial !== (section === 'first')) continue;
        const n = row[key];
        assert(Number.isFinite(n) && n >= 0, 'Invalid ' + row.mode + ' ' + spec + ' ' + key);
        if (history && key === 'medianMs' && row.mode === 'dom')
          assert(n > 0, 'React DOM median must be positive for the time ratio');
      }
    }
    for (const [spec, modes] of groups) {
      const expected = history ? ['auto', 'dom'] : run.modes;
      assert(
        expected.every((m) => modes.has(m)),
        'Incomplete comparison at ' + spec
      );
    }
  }
}
if (history)
  metrics.unshift([
    'ratio',
    '耗时比',
    'Motmot 提交中位数 ÷ 同次 React DOM 提交中位数 × 100%。低于 100% 表示 Motmot 耗时更短。',
  ]);

function report(data, metrics, compareGrid) {
  const $ = (id) => document.getElementById(id);
  const count = (n) => n.toLocaleString('zh-CN');
  const time = (v, digits = v < 1 ? 3 : 2) =>
    v.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const history = data.schema === 2;
  // Backfilled snapshots share the same timestamp and DOM baseline. Retain
  // ledger order even when commit dates or clocks differ across machines.
  const records = history ? data.records : [data];
  const unique = (items) => [...new Set(items)].sort((a, b) => a - b);
  const cases = history
    ? records.flatMap((r) => r.summary.updates.filter((v) => v.mode === 'auto'))
    : data.cases;
  const sizes = unique(cases.map((c) => c.size));
  const mountSizes = unique(records.flatMap((r) => r.summary.first.map((v) => v.size)));
  const loads = (n) => unique(cases.filter((c) => c.size === n).map((c) => c.tiles));
  const loadName = (n) => (n === size ? '全量' : '局部') + ' · ' + count(n);
  const standard = ['auto', 'direct', 'dom'];
  const historical = history ? [] : data.modes.filter((m) => !standard.includes(m));
  let size = sizes.includes(2400) ? 2400 : sizes.at(-1);
  let tiles = loads(size).at(-1);
  const metric = new URLSearchParams(location.search).get('metric');
  let key = metrics.find(([id]) => id === metric)?.[0] ?? metrics[0][0],
    selected = 'auto';
  let latest, timeline, order, current, all, measured;
  let recent = history;
  const initial = () => !!metrics.find(([id]) => id === key)[3];
  const version = (r) => (r.version ? 'v' + r.version : '当前版');
  const revisionCode = (r) => (r.commit || r.id).slice(0, 10);
  const name = (m) =>
    m === 'auto'
      ? version(latest) + ' 默认'
      : m === 'direct'
      ? version(latest) + ' Direct'
      : m === 'dom'
      ? 'React DOM ' + latest.react
      : m;
  const first = (mode, r = latest) => r.summary.first.find((v) => v.size === size && v.mode === mode);
  const update = (mode, r = latest) =>
    r.summary.updates.find((v) => v.size === size && v.tiles === tiles && v.mode === mode);
  const value = (mode, metric, record, mount) => {
    const row = (mount ? first : update)(mode, record);
    if (!row) return;
    if (metric === 'ratio')
      return mode === 'dom' ? 100 : (100 * row.medianMs) / update('dom', record).medianMs;
    return row[metric];
  };
  const read = (mode, record = latest) => value(mode, key, record, initial());
  const format = (v) => (key === 'ratio' ? time(v, 1) + '%' : time(v));
  const showMs = (v) => (Number.isFinite(v) ? time(v, 3) : '—');

  function series() {
    // Select FCP and mount by size alone. No value is inferred for a
    // missing workload and no DOM measurement is carried across records.
    const entries = history
      ? records.map((r) => [revisionCode(r), r, 'auto'])
      : [...historical, 'auto'].map((m) => [m === 'auto' ? version(data) : m, data, m]);
    all = entries.map(([label, record, mode]) => ({
      label,
      record,
      auto: read(mode, record),
      dom: read('dom', record),
      direct: mode === 'auto' ? read('direct', record) : undefined,
    }));
    measured = all.filter((p) => Number.isFinite(p.auto) && Number.isFinite(p.dom));
    timeline = recent ? measured.slice(-5) : measured;
    latest = timeline.at(-1).record;
    current = Number.isFinite(timeline.at(-1).direct) ? ['auto', 'direct'] : ['auto'];
    if (!current.includes(selected)) selected = 'auto';
    order = [...historical, ...standard.filter((m) => first(m) || update(m))];
  }

  function node(parent, tag, label, className) {
    const el = document.createElement(tag);
    if (label !== undefined) el.textContent = label;
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }
  function choices(id, items, value, change) {
    const group = $(id);
    group.replaceChildren();
    if (items.length === 1) return node(group, 'strong', items[0][1]);
    for (const [v, label] of items) {
      const button = node(group, 'button', label);
      button.setAttribute('aria-pressed', String(v === value));
      button.onclick = () => {
        change(v);
        render();
        group.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
      };
    }
  }
  function changeSize(n) {
    const target = (tiles / size) * n;
    const next = loads(n);
    tiles = next.includes(target) ? target : next.at(-1) ?? n;
    size = n;
  }
  function comparisons() {
    $('number').textContent = format(read(selected));
    $('version').textContent = history ? revisionCode(latest) : version(latest);
    $('rate').replaceChildren();
    function row(label, result) {
      const entry = node($('rate'), 'div');
      node(entry, 'span', label);
      node(entry, 'b', result);
    }
    const previous = timeline
      .slice(0, -1)
      .reverse()
      .find((p) => Number.isFinite(p[selected]));
    if (key === 'ratio') {
      row(selected === 'auto' ? 'Motmot 默认' : 'Direct', showMs(update(selected).medianMs) + ' ms');
      row('React DOM', showMs(update('dom').medianMs) + ' ms');
      if (previous) {
        const change = read(selected) - previous[selected];
        row('较 ' + previous.label, (change > 0 ? '+' : '') + change.toFixed(1) + ' 个百分点');
      }
      return;
    }
    const delta = (label, v) => {
      const d = v ? (100 * (read(selected) - v)) / v : NaN;
      row(
        '较 ' + label,
        !Number.isFinite(d)
          ? '—'
          : Math.abs(d) < 0.05
          ? '≈ 0%'
          : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + '%'
      );
    };
    if (history) {
      if (previous) delta(previous.label, previous[selected]);
    } else {
      if (historical.length) delta(historical[0], read(historical[0]));
      if (historical.length > 1) delta(historical.at(-1), read(historical.at(-1)));
    }
    if (selected === 'direct') delta('当前默认', read('auto'));
    delta('React DOM', read('dom'));
  }

  // Discrete, measured positions only. Direct always shares the release's x.
  function draw() {
    const svg = $('plot'),
      viewport = $('viewport');
    const w = Math.floor(svg.clientWidth),
      h = Math.floor(svg.clientHeight);
    if (w < 100) return;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.replaceChildren();
    const shape = (tag, attrs, text) => {
      const el = document.createElementNS(svg.namespaceURI, tag);
      for (const [k, value] of Object.entries(attrs)) el.setAttribute(k, value);
      if (text !== undefined) el.textContent = text;
      svg.appendChild(el);
      return el;
    };
    const peak = timeline.reduce((max, p) => Math.max(max, p.auto, p.dom, p.direct ?? 0), 0.001);
    const unit = 10 ** Math.floor(Math.log10(peak / 4));
    const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => 4 * n * unit >= peak) * unit;
    const y = (v) => h - 46 - ((h - 80) * v) / (4 * step);
    const left = w < 350 ? 58 : 70;
    const x = (i) =>
      timeline.length === 1
        ? w * 0.54
        : left + ((w - left - (w < 350 ? 48 : 60)) * i) / (timeline.length - 1);
    const text = (x, y, v, css = 'tick', anchor = 'middle') =>
      shape('text', { x, y, class: css, 'text-anchor': anchor }, v);
    $('scale').replaceChildren();
    for (let k = 0; k <= 4; k++) {
      const row = y(k * step);
      shape('line', { x1: 40, x2: w - 4, y1: row, y2: row, class: k ? 'grid' : 'axis' });
      node($('scale'), 'span', String(+(k * step).toPrecision(4))).style.top = row + 'px';
    }
    const curve = (m, css) =>
      shape('polyline', {
        points: timeline.map((p, i) => x(i) + ',' + y(p[m])).join(' '),
        class: css,
      });
    const paired = history && key !== 'ratio';
    if (paired && timeline.length > 1) curve('dom', 'baseline');
    else {
      const row = y(timeline[0].dom);
      shape('line', { x1: 40, x2: w - 4, y1: row, y2: row, class: 'baseline' });
    }
    if (timeline.length > 1) curve('auto', 'curve');
    const tip = $('tip');
    tip.hidden = true;
    for (const [i, p] of timeline.entries()) {
      const cx = x(i),
        cy = y(p.auto),
        domY = y(p.dom);
      const last = i === timeline.length - 1;
      const dual = Number.isFinite(p.direct);
      const dy = dual ? y(p.direct) : cy;
      if (paired) {
        shape('circle', { cx, cy: domY, r: 3.5, fill: '#798296' });
        if (Math.min(Math.abs(domY - cy), Math.abs(domY - dy)) > 49)
          text(cx, domY - 12, time(p.dom), 'reference');
      }
      shape('circle', { cx, cy, r: last || dual ? 9 : 6, class: 'point' });
      const above = dual ? cy <= dy : !(cy > 50 && cy - domY > 5 && cy - domY < 30);
      text(cx, cy + (above ? -17 : 25), format(p.auto), 'value');
      if (dual) {
        shape('path', { d: 'M' + cx + ' ' + (dy - 7) + 'l7 7-7 7-7-7Z', class: 'diamond' });
        text(cx, dy + (above ? 25 : -17), format(p.direct), 'value alternate');
      }
      const caption = p.label.length > 13 ? p.label.slice(0, 10) + '…' : p.label;
      text(cx, h - 8, caption, last ? 'latest' : 'tick');
      const hit = shape('rect', {
        x: cx - 38,
        y: 6,
        width: 76,
        height: h - 9,
        class: 'target',
        tabindex: '0',
        'aria-label': [p.label, format(p.auto), 'React DOM', format(p.dom)].join(' '),
      });
      const show = () => {
        tip.replaceChildren();
        node(tip, 'strong', p.label);
        for (const m of ['auto', ...(dual ? ['direct'] : []), 'dom']) {
          const row = node(tip, 'div');
          node(row, 'span', m === 'dom' ? 'React DOM' : m === 'direct' ? 'Direct' : 'Motmot');
          node(row, 'b', key === 'ratio' ? format(p[m]) : p[m].toFixed(4) + ' ms');
        }
        tip.hidden = false;
        const low = viewport.scrollLeft + 40;
        const high = viewport.scrollLeft + viewport.clientWidth - tip.offsetWidth - 4;
        const preferred = cx - tip.offsetWidth - 25 >= low ? cx - tip.offsetWidth - 25 : cx + 25;
        tip.style.left = Math.max(low, Math.min(high, preferred)) + 'px';
        tip.style.top = cy > h * 0.5 ? '8px' : h - tip.offsetHeight - 20 + 'px';
      };
      hit.onpointerenter = hit.onfocus = hit.onclick = show;
      hit.onpointerleave = hit.onblur = () => {
        tip.hidden = true;
      };
      hit.onkeydown = (e) => {
        if (e.key === 'Escape') tip.hidden = true;
      };
    }
    $('navigation').hidden = viewport.scrollWidth <= viewport.clientWidth + 1;
    viewport.scrollLeft = viewport.scrollWidth;
  }

  function changes(title) {
    const list = $('changes');
    list.replaceChildren();
    const dual = measured.some((p) => Number.isFinite(p.direct));
    const labels = [
      '提交',
      '变更说明',
      ...(key === 'ratio' ? ['耗时比'] : []),
      'Motmot 默认',
      ...(dual ? ['Direct'] : []),
      'React DOM',
    ];
    const head = node(node(list, 'thead'), 'tr');
    for (const label of labels) node(head, 'th', label);
    const body = node(list, 'tbody');
    for (const point of [...all].reverse()) {
      const r = point.record;
      const row = node(body, 'tr', undefined, r === latest ? 'selected' : '');
      const revision = node(row, 'th');
      revision.scope = 'row';
      if (r.commit && /^[a-f0-9]{7,40}$/i.test(r.commit)) {
        const a = node(revision, 'a', revisionCode(r) + ' ↗');
        a.href = 'https://github.com/yamiyang/motmot/commit/' + r.commit;
        a.title = r.commit;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      } else {
        node(revision, 'code', revisionCode(r));
      }
      if (r.commit && r.date) node(revision, 'small', '提交 ' + r.date.slice(0, 10));
      if (!r.commit) node(revision, 'small', '暂存树');
      const description = node(row, 'td', r.subject || '—');
      node(
        description,
        'small',
        version(r) + (r.backfill ? ' · 历史回测 ' : ' · 实测 ') + r.recordedAt.slice(0, 10)
      ).title = r.recordedAt;
      description.title = [r.cpu, 'Chromium ' + r.browser, 'React ' + r.react, r.graphics?.renderer].join(
        ' · '
      );
      if (key === 'ratio') node(row, 'td', Number.isFinite(point.auto) ? format(point.auto) : '—', 'active');
      for (const m of ['auto', ...(dual ? ['direct'] : []), 'dom']) {
        const v = key === 'ratio' ? update(m, r)?.medianMs : point[m];
        node(row, 'td', showMs(v));
      }
    }
    $('change-scope').textContent =
      (key === 'ratio' ? '提交中位数' : title) +
      ' · ms · ' +
      count(size) +
      ' 格' +
      (initial() ? '' : ' / 更新 ' + count(tiles) + ' 格');
  }

  function table(id, fields, source, active) {
    const el = $(id);
    el.replaceChildren();
    const head = node(node(el, 'thead'), 'tr');
    node(head, 'th', '渲染方案');
    for (const [metric, title] of fields) {
      const th = node(head, 'th', title, metric === active ? 'active' : '');
      if (active)
        th.onclick = () => {
          key = metric;
          render();
        };
    }
    const body = node(el, 'tbody');
    for (const mode of order) {
      if (id === 'gpu' && mode === 'dom') continue;
      const row = node(body, 'tr', undefined, mode === selected ? 'selected' : '');
      node(row, 'th', name(mode)).scope = 'row';
      for (const [metric, , , mount] of fields) {
        const v = source(mode, mount)?.[metric];
        const ratio = metric === 'ratio' ? value(mode, metric, latest, false) : undefined;
        const formatted = Number.isFinite(ratio)
          ? time(ratio, 1) + '%'
          : !Number.isFinite(v)
          ? '—'
          : active
          ? time(v, 3)
          : String(v);
        node(row, 'td', formatted, metric === active ? 'active' : '');
      }
    }
  }
  function overview() {
    const el = $('comparison');
    const english = new URLSearchParams(location.search).get('lang') === 'en';
    const t = (zh, en) => english ? en : zh;
    const label = selected === 'direct' ? 'Motmot Direct' : 'Motmot';
    $('pair-title').textContent = 'Motmot vs React DOM';
    $('pair').lang = english ? 'en' : 'zh-CN';
    $('pair-context').textContent = [
      history ? revisionCode(latest) : version(latest),
      latest.cpu, 'Chromium ' + latest.browser.split('.')[0], 'React ' + latest.react,
      count(size) + t(' 格', ' cells'),
      t('每次更新 ', 'Updating ') + count(tiles) + t(' 格', ' cells'),
    ].join(' · ');
    $('pair-info').textContent = t(
      '变化以 React DOM 为基准。负值表示 Motmot 更低，正值表示更高。pp 表示百分点。缺测或基准为零时不计算百分比。',
      'Change vs React DOM. Negative means lower for Motmot. pp means percentage points. No percentage is shown for missing data or a zero baseline.'
    );
    $('pair-method').textContent = t(
      '两端均已优化。React DOM 使用生产构建和 React.memo，Motmot 复用缓存图层。首屏独立加载 ' + latest.firstRounds + ' 轮，更新测试 ' + latest.rounds + ' 轮 × ' + latest.steps + ' 次。',
      'Production React DOM uses React.memo. Motmot reuses cached layers. ' + latest.firstRounds + ' independent loads and ' + latest.rounds + ' rounds of ' + latest.steps + ' updates.'
    );
    el.replaceChildren();
    const head = node(node(el, 'thead'), 'tr');
    for (const title of [t('指标', 'Metric') + ' · ms', 'React DOM', label, t('差值', 'Difference'), t('变化', 'Change')])
      node(head, 'th', title).scope = 'col';
    const body = node(el, 'tbody');
    for (const item of compareGrid(latest, size, tiles, selected)) {
      const active = item.key === (key === 'ratio' ? 'medianMs' : key);
      const row = node(body, 'tr', undefined, active ? 'focus-row' : '');
      row.dataset.metric = item.key;
      const heading = node(row, 'th');
      heading.scope = 'row';
      const suffix = item.unit === 'KiB' ? ' KiB' : '';
      node(heading, 'span', t(item.zh, item.en) + suffix, 'full');
      node(heading, 'span', t(item.shortZh, item.shortEn) + suffix, 'short');
      const max = Math.max(item.dom ?? 0, item.mot ?? 0);
      for (const [v, text] of [[item.dom, item.baseline], [item.mot, item.measured]]) {
        const cell = node(row, 'td');
        if (v && max) node(cell, 'i').style.width = 'calc((100% - 104px) * ' + v / max + ')';
        node(cell, 'span', text);
      }
      const rate = item.unit === '%' && item.difference !== '—';
      node(row, 'td', item.difference + (rate ? ' pp' : ''));
      const change = node(row, 'td', undefined, item.direction < 0 ? 'less' : item.direction > 0 ? 'more' : '');
      if (rate) {
        node(change, 'span', item.relative, 'full');
        node(change, 'span', item.difference + ' pp', 'short');
      } else node(change, 'span', item.relative);
    }
  }
  function render() {
    const options = initial() ? mountSizes : sizes;
    if (!options.includes(size)) changeSize(options.at(-1));
    series();
    const [, title, note] = metrics.find(([id]) => id === key);
    choices(
      'sizes',
      options.map((s) => [s, count(s) + ' 格']),
      size,
      changeSize
    );
    choices(
      'loads',
      initial() ? [[tiles, '初次加载']] : loads(size).map((n) => [n, loadName(n)]),
      tiles,
      (v) => {
        tiles = v;
      }
    );
    choices('metrics', metrics, key, (id) => {
      key = id;
    });
    $('period').hidden = !history || measured.length <= 5;
    if (!$('period').hidden)
      choices(
        'period',
        [
          [false, '全部'],
          [true, '最近 5 次'],
        ],
        recent,
        (v) => {
          recent = v;
        }
      );
    choices(
      'mode',
      current.map((id) => [id, id === 'auto' ? '默认' : 'Direct']),
      selected,
      (v) => {
        selected = v;
      }
    );
    $('metric').value = key;
    $('load-label').textContent = initial() ? '测试场景' : '每步更新';
    const ratios = key === 'ratio';
    $('direct').hidden = $('direct-note').hidden = !timeline.some((p) => Number.isFinite(p.direct));
    $('dom').textContent = ratios
      ? 'React DOM 100%'
      : history
      ? 'React DOM'
      : 'React DOM  ' + time(read('dom')) + ' ms';
    const primary = ratios && size === 2400 && tiles === 2400 && selected === 'auto';
    $('caption').textContent = primary ? '北极星指标 · 耗时比' : title + (ratios ? ' · %' : ' · ms');
    $('hint').textContent = ratios ? '百分比 · 越低越好' : '毫秒 · 耗时越低越好';
    $('note').textContent = note;
    $('scope').textContent =
      count(size) + ' 格' + (initial() ? ' / 首次加载' : ' / 每次更新 ' + count(tiles) + ' 格');
    $('sample').textContent =
      (history ? timeline.length + '/' + measured.length + ' 次记录 · ' : '') +
      (initial() ? latest.firstRounds + ' 轮独立加载' : latest.rounds + ' 轮 × ' + latest.steps + ' 次更新');
    $('scene').style.minWidth = (timeline.length <= 3 ? 0 : 130 + (timeline.length - 1) * 110) + 'px';
    $('plot').setAttribute(
      'aria-label',
      title +
        (ratios ? '，单位为百分比' : '，单位为毫秒') +
        '。' +
        timeline.map((p) => p.label + ' ' + format(p.auto)).join('，')
    );
    if (history) changes(title);
    environment();
    comparisons();
    overview();
    draw();
    table('measurements', metrics, (m, mount) => (mount ? first(m) : update(m)), key);
    $('gpu-count').textContent = initial() ? '首次挂载' : '每次更新';
    table(
      'gpu',
      [
        ['calls', 'GL 调用'],
        ['commands', '绘制指令'],
        ['glyphs', '字形'],
        ['paths', '路径'],
        ['directDraws', '根画布直绘'],
        ['presentUploads', '兼容上传'],
        ['uploads', '图集写入'],
      ],
      (m) => (initial() ? first(m) : update(m))
    );
  }
  for (const [id, title] of metrics) node($('metric'), 'option', title).value = id;
  $('metric').onchange = () => {
    key = $('metric').value;
    render();
  };
  function environment() {
    $('date').textContent = latest.recordedAt ? latest.recordedAt.slice(0, 10).replaceAll('-', '.') : '';
    $('environment').textContent =
      (history ? revisionCode(latest) + ' · ' : '') +
      latest.cpu +
      '  ·  Chromium ' +
      latest.browser +
      '  ·  React ' +
      latest.react +
      '  ·  DPR 1';
    $('backend').textContent = latest.graphics?.renderer || '未检测到 WebGL 2';
    $('sampling').textContent =
      (history ? '当前场景的最近记录为 ' + revisionCode(latest) + '。' : '') +
      '每组独立加载 ' +
      latest.firstRounds +
      ' 轮。更新测试每轮预热 ' +
      latest.warmup +
      ' 次，再采样 ' +
      latest.steps +
      ' 次，共 ' +
      latest.rounds +
      ' 轮。';
  }
  if (history) {
    $('history').hidden = false;
    $('history-note').hidden = !records.some((r) => r.backfill);
    $('table-title').textContent = '最近一次实测';
    $('method').textContent =
      '北极星指标取 2,400 格全量更新时 Motmot 默认模式与同次 React DOM 的提交中位数之比，越低越好。其他指标的灰色虚线连接每次 React DOM 的实测值。折线按记录顺序展示，缺测项在表中标为横线。蓝色面板使用当前场景最近一次有数据的记录。';
    $('validation').textContent =
      '短码链接到对应提交，暂存树只显示标识。硬件和浏览器差异可能影响结果，可下载完整历史摘要核对每次测量的环境和轮数。';
  }
  $('oldest').onclick = () => {
    $('viewport').scrollLeft = 0;
  };
  $('newest').onclick = () => {
    $('viewport').scrollLeft = $('viewport').scrollWidth;
  };
  $('viewport').onscroll = () => {
    $('tip').hidden = true;
  };
  $('download').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = history ? 'motmot-history.json' : 'motmot-trends.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  render();
  new ResizeObserver(draw).observe($('viewport'));
}

const encode = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
const html = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Motmot · 渲染性能趋势</title>
<style>
:root{--blue:#163fff;--ink:#10131b;--muted:#586174;--rule:#dce1ec;--soft:#f1f4fa;--pale:#edf2ff}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);background:white;font:15px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",Arial,sans-serif;font-variant-numeric:tabular-nums}
main,header{width:min(1280px,90%);margin:auto}
header,.lead,.switches,.bar,.legend,.mode-head,.foot,.heading,.rate div,.tip div,.range,.brand,.download,.tag{display:flex;align-items:center;justify-content:space-between;gap:15px}
header{min-height:78px;border-bottom:1px solid var(--ink)}
.brand{font:italic 700 32px/1 Georgia,serif;letter-spacing:-1.5px;gap:12px}
.brand svg{width:41px;fill:var(--blue)}
.tag{gap:22px;color:var(--muted);font:13px ui-monospace,monospace}
button,select{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
button:focus-visible,select:focus-visible{outline:2px solid currentColor;outline-offset:3px}
.download{font:600 13px -apple-system,"PingFang SC",sans-serif;gap:7px;color:var(--ink);border:1px solid var(--rule);border-radius:7px;padding:9px 13px}
.download:hover{background:var(--soft)}
.lead{margin:50px 0 34px;align-items:flex-end}
h1,h2,p{margin:0}
h1{font-size:clamp(36px,4.2vw,64px);line-height:1.08;letter-spacing:-.05em;font-weight:700}
h1:after{content:"";display:inline-block;width:.17em;height:.17em;margin-left:.08em;background:var(--blue);border-radius:50%}
.switches{gap:24px;flex-wrap:wrap}
.range{gap:10px;color:var(--muted);font-size:14px}
.group{display:inline-flex;align-items:center;border-radius:9px;background:var(--soft);padding:3px;gap:2px;white-space:nowrap;color:var(--ink)}
.group button,.group strong{display:block;padding:7px 14px;font-weight:600;border-radius:6px}
.group button[aria-pressed=true]{background:white;box-shadow:0 1px 5px #101f5125;color:var(--blue)}
.group button:hover{color:var(--blue)}
.bar{border-bottom:1px solid var(--rule);color:var(--muted)}
.tabs{display:flex;gap:clamp(16px,2.4vw,34px)}
.tabs button{font-size:15px;font-weight:550;padding:13px 0 15px;border-bottom:3px solid transparent;margin-bottom:-1px}
.tabs button:hover,.tabs button[aria-pressed=true]{color:var(--blue)}
.tabs button[aria-pressed=true]{border-color:var(--blue)}
#metric{display:none}
.hint,.foot,.heading p,details p{font-size:14px;color:var(--muted)}
.hint{white-space:nowrap}
.chart{display:grid;grid-template-columns:minmax(0,1fr) minmax(290px,26%);gap:4%;margin:30px 0 0}
figure{margin:0;min-width:0}
.legend{justify-content:flex-start;gap:22px;flex-wrap:wrap;color:var(--ink);font-size:14px;font-weight:550}
.legend i{display:inline-block;margin:0 8px 1px 0;vertical-align:middle}
.dot{width:10px;height:10px;background:var(--blue);border-radius:100%}
.dia{width:9px;height:9px;background:var(--ink);transform:rotate(45deg)}
.dash{width:24px;border-top:2px dashed #798296}
.scroll{overflow-x:auto;overscroll-behavior-x:contain}
.scene{position:relative}
#plot{width:100%;height:clamp(250px,22vw,310px);display:block;overflow:visible}
.tick,.latest{font:13px ui-monospace,monospace;fill:var(--muted)}
.latest{font-weight:700;fill:var(--blue)}
.grid,.axis,.baseline{stroke:var(--rule);stroke-width:1}
.axis{stroke:#adb6c8}
.baseline{fill:none;stroke:#798296;stroke-dasharray:6 5;stroke-width:1.8}
.reference{fill:#586174;font-size:13px;paint-order:stroke;stroke:white;stroke-width:4}
.curve{fill:none;stroke:var(--blue);stroke-width:3.5;stroke-linejoin:round;stroke-linecap:round}
.point{fill:white;stroke:var(--blue);stroke-width:3}
.diamond{fill:var(--ink);stroke:white;stroke-width:1}
.value{font:650 16px -apple-system,Arial,sans-serif;fill:var(--blue);paint-order:stroke;stroke:white;stroke-width:5;stroke-linejoin:round}
.alternate{fill:var(--ink)}
.target{fill:transparent;cursor:crosshair;outline:none}
.target:focus-visible{stroke:var(--blue);stroke-width:1;stroke-dasharray:4 3}
.tip{position:absolute;z-index:2;pointer-events:none;background:#10131bf8;color:white;min-width:192px;border-radius:9px;padding:12px 15px;font-size:13px}
.tip div{gap:20px;margin-top:5px}
.tip div span{color:#bdc9ea}
.panel{background:var(--blue);color:white;padding:22px 24px;border-radius:12px;display:flex;flex-direction:column}
.mode-head{gap:8px}
#version{font:14px ui-monospace,monospace}
#mode{font-size:13px;background:#ffffff28;color:white;gap:0}
#mode button,#mode strong{padding:5px 11px}
#mode button:hover{color:inherit}
#mode button[aria-pressed=true]{color:var(--blue)}
#caption{font-size:14px;opacity:.85;margin:18px 0 2px}
#number{font:500 clamp(50px,5vw,72px)/1.08 "Helvetica Neue",Arial,sans-serif;letter-spacing:-.015em;overflow-wrap:anywhere}
.rate{margin-top:auto;padding-top:8px}
.rate div{border-top:1px solid #ffffff55;padding-top:7px;margin-top:7px;font-size:14px}
.rate b{font-size:16px;white-space:nowrap}.rate span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.foot{margin:20px 0 44px;align-items:baseline}
#sample{text-align:right;white-space:nowrap}
h2{font-size:25px;letter-spacing:-.03em}
.heading{margin-bottom:14px;align-items:baseline}
table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap;font-size:15px}
td,th{border-bottom:1px solid var(--rule);padding:13px 15px}
th:first-child{text-align:left;padding-left:4px}
tbody th{font-weight:525;background:white}th:first-child{position:sticky;left:0;z-index:1}
thead th{font-size:14px;background:#f7f9fc;color:var(--muted);font-weight:500}
thead th:first-child{padding-left:12px}
#measurements thead th:not(:first-child){cursor:pointer}
.selected{font-weight:650;color:var(--blue)}
.selected th{font-weight:650}
.active{background:var(--pale);color:var(--blue);font-weight:600}
details{padding:19px 0;border-bottom:1px solid var(--rule)}
summary{cursor:pointer;font-size:16px;font-weight:600}
details p{margin:12px 0}
footer{margin:36px 0 60px;color:var(--muted);overflow-wrap:anywhere;font-size:14px}
footer strong{color:var(--ink);display:block;margin-bottom:6px}
[hidden]{display:none!important}
@media(min-width:1500px){.panel{padding:26px 30px}}
@media(max-width:1080px){.lead{flex-wrap:wrap;margin:35px 0 21px;gap:22px}.chart{gap:24px}.tabs{gap:18px}.tabs button{font-size:14px}.range{font-size:13px}.switches{gap:16px}.group button{padding:6px 10px}.panel{padding:18px}}
@media(max-width:920px){.chart{display:block}.panel{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;column-gap:24px}.mode-head{grid-column:1/-1}#number{grid-column:1}#caption{margin:12px 0 0}.rate{grid-column:2;grid-row:2/4;padding:0}.tabs{gap:14px}.hint{font-size:12px}}
@media(max-width:810px){.tabs{display:none}#metric{display:block;padding:10px 8px;border-radius:7px;color:var(--blue);background:var(--pale);font-weight:600}.bar{padding-bottom:14px}.foot{display:block;margin:16px 0 32px}#sample{text-align:left;margin-top:5px}.heading{flex-wrap:wrap;gap:4px}h2{font-size:22px}header{min-height:62px}.chart{margin-top:20px}.legend{font-size:13px;gap:15px}#plot{height:238px}.switches,.range{gap:8px}.switches{justify-content:flex-start}.rate div{font-size:12px}.rate b{font-size:14px}}
@media(max-width:560px){main,header{width:92%}.brand{font-size:26px;gap:7px}.brand svg{width:32px}.tag{gap:10px}.tag time{display:none}.lead{margin:30px 0 15px;gap:19px}.range{display:block}.range>span{display:none}.group button,.group strong{font-size:12px;padding:6px 8px}.panel{padding:17px;column-gap:12px}.rate div{gap:5px}.rate b{font-size:13px}#number{font-size:clamp(30px,9.7vw,50px)}.panel{grid-template-columns:repeat(2,minmax(0,1fr))}#caption{font-size:13px}.legend{gap:12px;font-size:12px}.legend i{margin-right:6px}.tick,.latest{font-size:11px}.value{font-size:14px}.heading p,.foot,footer,details p{font-size:13px}.switches{justify-content:space-between;width:100%}td,th{font-size:13px;padding:11px 9px}.download{padding:7px 10px}}
@media(max-width:370px){.panel{grid-template-columns:minmax(0,.7fr) minmax(0,1fr);column-gap:8px;padding:14px}.group button,.group strong{padding:6px 5px}.rate span{white-space:normal;overflow-wrap:anywhere}#number{font-size:28px}.legend{gap:7px;font-size:11px}#caption{font-size:12px}}
#chart-tools{display:flex;align-items:center;gap:10px;margin-left:auto}
#period button{padding:4px 10px;font-size:13px}
#navigation{display:flex;gap:6px}
@media(max-width:610px){#chart-tools{width:100%;justify-content:space-between;flex-direction:row-reverse}#period{margin-left:auto}}
.plot-area{position:relative}
#scale{position:absolute;inset:0 auto 28px 0;width:39px;background:white;pointer-events:none}
#scale span{position:absolute;right:6px;transform:translateY(-50%);color:var(--muted);font:12px ui-monospace,monospace}
#history-note{font-size:13px;color:var(--muted);margin:-3px 0 15px}
#navigation button{padding:1px 8px;border:1px solid var(--rule);border-radius:5px;line-height:21px;color:var(--blue)}
#navigation button:hover{background:var(--soft)}
#history{margin-bottom:38px}
#changes th:first-child{width:130px;padding-left:10px}
#changes td:nth-child(2),#changes th:nth-child(2){text-align:left}
#changes td:nth-child(2){white-space:normal;min-width:200px;max-width:520px;overflow-wrap:anywhere}
#changes small{display:block;font-size:12px;font-weight:400;color:var(--muted);margin-top:4px}
#changes a,#changes code{font:600 14px ui-monospace,monospace}
#changes a{color:var(--blue);text-decoration:none}
#changes a:hover{text-decoration:underline}
@media(max-width:940px){.tabs{gap:10px}.tabs button{font-size:13px}}
@media(max-width:560px){#changes td:nth-child(2){min-width:135px}#changes th:first-child{padding-left:4px}#navigation{gap:4px}#navigation button{padding:0 5px}}
#pair{margin:0 0 38px}
#pair .heading{margin:0 0 12px;flex-wrap:wrap;gap:5px 16px}
#pair p{color:var(--muted);font-size:13px;line-height:1.6}
#pair-info{margin-top:12px}
#comparison{table-layout:fixed}
#comparison .short,#comparison td .short{display:none}
#comparison th,#comparison td{padding:10px 14px;position:relative}
#comparison th:first-child{width:30%;text-align:left}
#comparison :is(th,td):nth-child(2),#comparison :is(th,td):nth-child(3){width:21%}
#comparison :is(th,td):nth-child(3){color:var(--blue);font-weight:650}
#comparison tr.focus-row>*{background:var(--pale);font-weight:650}
#comparison tbody tr:hover>*{background:#f3f6fd}
#comparison td i{display:block;position:absolute;top:50%;transform:translateY(-50%);height:6px;background:#b0b8c6;border-radius:4px;left:14px;}
#comparison td:nth-child(3) i{background:var(--blue)}
#comparison .less span,#comparison .more span{font-weight:650;display:inline-block;border-radius:6px;padding:2px 8px;margin:-2px -8px}
#comparison .less span{color:#103ac7;background:#e2ebff}
#comparison .more span{color:#923808;background:#ffebd9}
@media(max-width:920px){#comparison td i{display:none}#comparison td,#comparison th{font-size:14px;padding:10px 7px}}
@media(max-width:740px){
 #comparison :is(th,td):nth-child(4),#comparison .full{display:none}
 #comparison .short,#comparison td .short{display:inline}
 #comparison td .full{display:none}
 #comparison th:first-child{width:32%}
 #comparison :is(th,td):nth-child(2){width:25%}
 #comparison :is(th,td):nth-child(3){width:21%}
 #comparison td,#comparison th{font-size:clamp(11px,3.2vw,14px);padding:10px 4px;white-space:normal;overflow-wrap:anywhere}
 #comparison .less span,#comparison .more span{padding:2px 4px;margin:-2px -2px}
 #pair p{font-size:12px}#pair{margin-bottom:25px}
}
</style>
<header>
<div class="brand"><svg aria-hidden="true" viewBox="0 0 41 26"><path d="M8 0h9L9 26H0zM20 0h9l-8 26h-9zM32 0h9l-8 26h-9z"/></svg>Motmot</div>
<div class="tag"><time id="date"></time><button class="download" id="download"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1v9m-4-4 4 4 4-4M2 11v3h12v-3"/></svg>原始数据</button></div>
</header>
<main>
<div class="lead">
<h1>渲染性能对比</h1>
<div class="switches">
<div class="range"><span>网格规模</span><div class="group" id="sizes" role="group" aria-label="网格规模"></div></div>
<div class="range"><span id="load-label">每步更新</span><div class="group" id="loads" role="group" aria-label="每步更新"></div></div>
</div>
</div>
<section id="pair" aria-labelledby="pair-title">
<div class="heading"><h2 id="pair-title"></h2><p id="pair-context"></p></div>
<table id="comparison" aria-labelledby="pair-title" aria-describedby="pair-info pair-method"></table>
<p id="pair-info"></p><p id="pair-method"></p>
</section>
<h2>版本趋势</h2>
<div class="bar">
<div class="tabs" id="metrics" role="group" aria-label="指标"></div>
<select id="metric" aria-label="指标"></select>
<div class="hint" id="hint">毫秒 · 耗时越低越好</div>
</div>
<div class="chart">
<figure>
<figcaption class="legend">
<span><i class="dot"></i>Motmot 默认</span>
<span id="direct"><i class="dia"></i>Direct</span>
<span><i class="dash"></i><span id="dom"></span></span>
<span id="chart-tools">
<span id="period" class="group" role="group" aria-label="时间范围" hidden></span>
<span id="navigation" hidden><button id="oldest" aria-label="查看最早记录" title="最早">←</button><button id="newest" aria-label="查看最新记录" title="最新">→</button></span>
</span>
</figcaption>
<div class="plot-area">
<div id="viewport" class="scroll"><div class="scene" id="scene"><svg xmlns="http://www.w3.org/2000/svg" id="plot" role="img"></svg><div class="tip" id="tip" hidden></div></div></div>
<div id="scale" aria-hidden="true"></div>
</div>
</figure>
<aside class="panel" aria-live="polite">
<div class="mode-head"><span id="version"></span><div id="mode" class="group" role="group" aria-label="当前版渲染策略"></div></div>
<div id="caption"></div><div id="number"></div><div id="rate" class="rate"></div>
</aside>
</div>
<div class="foot"><p id="note"></p><p id="sample"></p></div>
<section id="history" hidden>
<div class="heading"><h2>性能变更记录</h2><p id="change-scope"></p></div>
<p id="history-note" hidden>历史回测使用旧版构建，在同一批测试中共用 React DOM 基线。提交日期对应代码变更，回测日期对应实际测量。</p>
<div class="scroll"><table id="changes" aria-label="历史版本与测量记录"></table></div>
</section>
<section>
<details ${history ? '' : 'open'}><summary><span id="table-title">各版本耗时</span> · ms</summary><p id="scope"></p>
<div class="scroll"><table id="measurements" aria-label="各版本耗时（毫秒）"></table></div></details>
<details><summary>GPU 绘制计数</summary>
<p><span id="gpu-count"></span>的平均次数。GL 调用仅统计浏览器实际执行的 draw 调用，兼容上传单独计数。横线表示该版本未提供计数。</p>
<div class="scroll"><table id="gpu" aria-label="GPU 绘制计数"></table></div>
</details>
<details open><summary>如何测量</summary>
<p id="sampling"></p>
<p>每个方案轮流在独立页面运行，网格全部可见，更新同一批格子。React DOM 使用生产构建、Flex 布局和 React.memo，复用未变化的格子。Motmot 开启图层缓存和局部直绘，默认策略允许回退 Canvas 2D。<span id="direct-note">Direct 使用当前版本的同一份代码，另选 WebGL 2 根画布，在图中与当前默认版本共用横坐标。</span></p>
<p id="method">默认折线按快照输入顺序连接各版本实测点，虚线是本次 React DOM 的固定对照值。右侧百分比为所选方案相对于各基线的耗时变化，负值表示耗时减少。表格的首屏数据仅由网格规模决定。</p>
<p>提交和帧间隔先逐轮统计，再取各轮中位数。FCP 从本地 gzip 页面导航开始测量。动画帧间隔受刷新率影响，主线程耗时不含 GPU 执行时间，以上指标均不能代表物理显示延迟。</p>
<p id="validation">计时结束后核对 DOM 格子的位置、尺寸、文字和颜色，并比较 Motmot 各版本首屏与末帧的全部 RGBA 字节。</p>
</details>
</section>
<footer><strong id="environment"></strong><span id="backend"></span></footer>
</main>
<script>(${report.toString()})(${encode(run)},${encode(metrics)},${compareGrid.toString()});</script>
</html>`;
await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, html + '\n');
