import sample from './results.json';
import type { Page } from './scene';
type Engine = 'dom' | 'motmot';
type Session = {
  act: (action: string, mirrored?: boolean) => void;
  first: Promise<number>;
  snapshot: () => unknown;
  mirror?: (id: string) => boolean;
};
type Stats = { load: number[]; update: number[] };
const engines: Engine[] = ['dom', 'motmot'];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const text = (id: string, value: string) => ($(id).textContent = value);
const query = new URLSearchParams(location.search);
const en = query.get('lang') === 'en';
const lang = en ? 'en' : 'zh';
const t = (zh: string, english: string) => (en ? english : zh);
const names = {
  overview: t('运营概览', 'Overview'),
  orders: t('订单管理', 'Orders'),
  inventory: t('库存管理', 'Inventory'),
};
const search = query.get('page');
let page: Page = search === 'orders' || search === 'inventory' ? search : 'overview';
const run = $<HTMLButtonElement>('run'),
  boards = $('boards');
const hosts = { dom: $<HTMLIFrameElement>('dom'), motmot: $<HTMLIFrameElement>('motmot') };
const live = (mode: Engine) => hosts[mode].contentWindow as Window & { admin: Session };
const actions = {
  overview: ['range:7', 'range:30', 'open:0', 'close'],
  orders: [
    'filter:pending',
    'sort:amount',
    'scroll:8',
    'open:0',
    'close',
    'scroll:-8',
    'sort:amount',
    'filter:all',
  ],
  inventory: [
    'filter:low',
    'sort:stock',
    'scroll:8',
    'open:0',
    'close',
    'scroll:-8',
    'sort:stock',
    'filter:all',
  ],
};
const trigger = (id: string, label: string, href: string) => {
  const el = $<HTMLAnchorElement>(id);
  el.textContent = label;
  el.href = href;
};
document.documentElement.lang = en ? 'en' : 'zh-CN';
document.title = t('管理端渲染对比', 'Admin rendering comparison') + ' · Motmot';
trigger('home', 'Motmot', '../../?lang=' + lang + '#/docs/react');
trigger('grid', t('网格测试', 'Grid test'), '../?compare=1&size=2400&lang=' + lang);
document.querySelector('h1')!.innerHTML = t(
  '同一套管理端，<span>两种渲染方式</span>',
  'One store, <span>two renderers</span>'
);
text(
  'dek',
  t(
    'React DOM 版和纯 Motmot 版均已优化。两边共用 10,000 笔订单和 1,200 个 SKU，操作实时同步。',
    'Both the React DOM and pure Motmot apps are optimized. They share 10,000 orders and 1,200 SKUs. Actions sync both ways.'
  )
);
text('hint', t('切换页面，或拖动分界线检查画面对齐', 'Switch pages or use the divider to compare pixels.'));
text('pure', t('纯 Motmot', 'Pure Motmot'));
text(
  'dom-optimization',
  t(
    '复用未变的 React 元素和样式对象，滚动时保留可见行节点。',
    'Reuses unchanged React elements, style objects and DOM nodes for visible rows.'
  )
);
text(
  'motmot-optimization',
  t(
    '复用未变的画布图层，滚动时可一次移动多行内容。',
    'Reuses canvas layers and can move a block of rows in a single copy.'
  )
);
text(
  'context',
  sample.cpu +
    ' · Chromium ' +
    sample.browser.split('.')[0] +
    ' · ' +
    sample.viewport.width +
    ' × ' +
    sample.viewport.height +
    ' · DPR ' +
    sample.dpr
);
text('more', t('优化方式与测试方法', 'Optimizations and test methodology'));
text(
  'optimizations',
  t(
    '两边共用业务逻辑和虚拟列表，只渲染可见行，并缓存筛选和排序结果。React DOM 版还用 CSS 的 contain: strict 隔离各面板的布局和绘制。布局稳定、图层互不遮挡等条件满足时，纯 Motmot 版可以将变化的图层直接绘制到根画布。',
    'Both apps share the same business logic and virtualized tables. They render only visible rows and cache filter and sort results. The React DOM app also uses CSS contain: strict to isolate layout and painting within each panel. With a stable layout and no overlap, Motmot can draw eligible updates directly onto the root canvas.'
  )
);
text(
  'description',
  t(
    '图表数据来自独立页面的生产构建。每一轮交替启动两端，各自用空 HTTP 缓存，从同一台电脑的本地服务读取预压缩资源。首次内容绘制（FCP）由浏览器报告。主线程耗时取自 Chromium 任务计时，不含 GPU。每个指标独立缩放，越短越好。',
    'Recorded medians use separate production pages, alternating launch order, fresh HTTP caches and precompressed responses from a local server. Chromium reports FCP and main-thread tasks. GPU work is excluded. Each metric has its own scale. Shorter is better.'
  )
);
text(
  'method',
  t(
    '交互包含切换日期或筛选、排序、滚动和开关详情。连续滚动逐行前进，每轮预热 12 行再测 80 行。现场复测在页面内依次重载两个应用，允许使用浏览器缓存，取提交后一次帧回调之后的任务作为近似值，受设备刷新率影响。两项测试都没有测量物理显示延迟。',
    'Updates include date changes or filtering, sorting, scrolling and opening and closing details. Continuous scrolling advances one row at a time for 12 warmups and 80 measured updates. The live test reloads one embedded app at a time with normal browser caching and observes a task following a frame callback after commit. Refresh rate affects these readings. Both tests exclude physical display latency.'
  )
);
text('source', t('查看命令、数据口径和测试代码 ↗', 'Commands, definitions and test source ↗'));
const runText = (s: string) => (run.querySelector('span')!.textContent = s);
const runLabel = t('本机快速复测', 'Run on this device');
runText(runLabel);
const ready = t(
  '打开任一独立页面，体验原尺寸操作。快速复测会重置两边的模拟数据。',
  'Open either app at full size to explore. A local run resets the simulated data.'
);
let locked = true;
function lock(on: boolean) {
  locked = on;
  run.disabled = on;
  boards.toggleAttribute('data-busy', on);
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((el) => (el.disabled = on));
}
function choice(group: string, id: string, label: string, action: () => void) {
  const btn = document.createElement('button');
  btn.textContent = label;
  btn.dataset.value = id;
  btn.onclick = () => {
    if (!locked) action();
  };
  $(group).append(btn);
}
function select(group: string, value: string) {
  $(group)
    .querySelectorAll('button')
    .forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.value === value)));
}
function report() {
  select('pages', page);
  const next = new URL(location.href);
  next.searchParams.set('page', page);
  history.replaceState(null, '', next.href);
  trigger('language', en ? '中文' : 'English', '?page=' + page + '&lang=' + (en ? 'zh' : 'en'));
  for (const mode of engines)
    trigger('open-' + mode, t('独立打开 ↗', 'Open app ↗'), mode + '.html?lang=' + lang + '&page=' + page);
  $('local').hidden = true;
  text(
    'report-title',
    names[page] +
      ' · ' +
      t('独立基准，' + sample.rounds + ' 轮中位数', 'Standalone median over ' + sample.rounds + ' runs')
  );
  $('report').replaceChildren();
  const data = sample.values[page];
  const metric = (key: 'fcp' | 'start' | 'update' | 'scroll' | 'gzip', title: string) => {
    const value = (mode: Engine) => Number((data[mode] as Record<string, number>)[key]);
    const peak = Math.max(value('motmot'), value('dom'));
    const el = document.createElement('div');
    el.className = 'metric';
    const name = document.createElement('strong');
    name.textContent = title;
    el.append(name);
    for (const mode of engines) {
      const bar = document.createElement('div');
      bar.className = 'bar ' + mode;
      const line = document.createElement('i');
      line.style.width = (value(mode) * 100) / peak + '%';
      const val = document.createElement('b');
      val.textContent = value(mode).toFixed(key === 'fcp' ? 0 : key === 'gzip' ? 1 : 2);
      bar.setAttribute('aria-label', (mode === 'dom' ? 'React DOM' : 'Motmot') + ' ' + val.textContent);
      bar.append(line, val);
      el.append(bar);
    }
    $('report').append(el);
  };
  metric('fcp', t('首次内容绘制', 'First contentful paint') + ' · ms');
  metric('start', t('首屏主线程', 'Load CPU') + ' · ms');
  metric('update', t('单次交互主线程', 'CPU per action') + ' · ms');
  if (page !== 'overview') metric('scroll', t('滚动一行主线程', 'CPU per scroll') + ' · ms');
  metric('gzip', 'JavaScript · gzip KiB');
}
function scale() {
  for (const frame of Object.values(hosts)) {
    const r = frame.parentElement!.getBoundingClientRect();
    frame.style.transform = 'scale(' + r.width / 1440 + ')';
  }
}
const observer = new ResizeObserver(scale);
for (const frame of Object.values(hosts)) observer.observe(frame.parentElement!);
function layout(wipe: boolean) {
  boards.classList.toggle('wipe', wipe);
  select('layout', wipe ? 'wipe' : 'side');
  scale();
}
choice('layout', 'side', t('并排', 'Side by side'), () => layout(false));
choice('layout', 'wipe', t('滑动对照', 'Wipe'), () => layout(true));
const handle = $('handle');
handle.setAttribute(
  'aria-label',
  t('左侧 React DOM，右侧纯 Motmot', 'React DOM on left, pure Motmot on right')
);
function split(percent: number) {
  const value = Math.min(98, Math.max(2, percent));
  boards.style.setProperty('--split', value + '%');
  handle.setAttribute('aria-valuenow', String(Math.round(value)));
}
handle.onpointerdown = (e) => handle.setPointerCapture(e.pointerId);
handle.onpointermove = (e) => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  const rect = boards.getBoundingClientRect();
  split(((e.clientX - rect.left) * 100) / rect.width);
};
handle.onkeydown = (e) => {
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    split(parseFloat(handle.getAttribute('aria-valuenow')!) + (e.key === 'ArrowRight' ? 3 : -3));
  }
};
function link() {
  for (const mode of engines) {
    const other = mode === 'dom' ? 'motmot' : 'dom';
    live(mode).admin.mirror = (id: string) => {
      if (locked) return true;
      if (id === 'lab') {
        run.scrollIntoView({ block: 'center' });
        return true;
      }
      if (id === 'locale') {
        location.href = $<HTMLAnchorElement>('language').href;
        return true;
      }
      if (id === 'export') return false;
      live(other).admin.act(id, true);
      if (id.startsWith('nav:') || id.startsWith('quick:')) {
        page = (live(other).admin.snapshot() as { page: Page }).page;
        report();
      }
      return false;
    };
  }
}
for (const key of Object.keys(names) as Page[])
  choice('pages', key, names[key], () => {
    page = key;
    for (const mode of engines) live(mode).admin.act('nav:' + key, true);
    report();
  });
function load(mode: Engine) {
  return new Promise<number>((resolve, reject) => {
    const frame = hosts[mode];
    frame.onload = () => {
      const app = live(mode).admin;
      if (!app?.first) reject(Error('App not loaded'));
      else resolve(app.first);
    };
    frame.src = './' + mode + '.html?page=' + page + '&lang=' + lang + '&lab=1';
  });
}
async function step(win: ReturnType<typeof live>, id: string) {
  return new Promise<number>((resolve) => {
    const start = performance.now();
    win.addEventListener(
      'admin:commit',
      () => {
        win.requestAnimationFrame(() => win.setTimeout(() => resolve(performance.now() - start), 0));
      },
      { once: true }
    );
    win.admin.act(id, true);
  });
}
function median(v: number[]) {
  const sorted = v.slice().sort((a, b) => a - b);
  return ((sorted[(v.length - 1) >> 1] + sorted[v.length >> 1]) / 2).toFixed(1);
}
async function compare() {
  const data: Record<Engine, Stats> = { dom: { load: [], update: [] }, motmot: { load: [], update: [] } };
  for (let i = 0; i < 4; i++) {
    runText(t('复测中 ', 'Running ') + (i + 1) + ' / 4');
    let state;
    for (const mode of i % 2 ? [...engines].reverse() : engines) {
      const d = data[mode];
      d.load.push(await load(mode));
      const win = live(mode);
      for (const action of actions[page]) d.update.push(await step(win, action));
      const current = JSON.stringify(win.admin.snapshot());
      if (state && state !== current) throw Error('Divergent actions');
      state = current;
    }
  }
  const line = (label: string, key: keyof Stats) =>
    label + '  React DOM ' + median(data.dom[key]) + ' ms  /  Motmot ' + median(data.motmot[key]) + ' ms';
  text(
    'local',
    t('本机 4 轮中位数，允许缓存。', 'Local medians across four runs with caching. ') +
      line(t('重载至首帧', 'Reload to frame'), 'load') +
      '  ·  ' +
      line(t('操作至下一帧', 'Action to frame'), 'update')
  );
  $('local').hidden = false;
}
async function launch(test = false) {
  lock(true);
  text(
    'note',
    test
      ? t('两个应用正轮流加载和操作，请保持页面在前台。', 'Running one app at a time. Keep this tab visible.')
      : t('加载两种实现…', 'Loading both apps…')
  );
  try {
    if (test) await compare();
    else await Promise.all(engines.map(load));
    link();
    lock(false);
    text('note', ready);
  } catch (err) {
    console.error(err);
    text('note', t('未完成对比，请刷新重试。', 'Unable to finish the comparison. Reload to retry.'));
    run.disabled = false;
  } finally {
    runText(runLabel);
  }
}
run.onclick = () => {
  void launch(true);
};
report();
layout(false);
void launch();
