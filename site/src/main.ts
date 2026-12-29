import { Element as Node, Brush, Muser, useElement, ElementConfig } from 'muser';
import * as UI from 'muser-ui';
import { TableElement, TableHeader, Row, Sort, sortRows, Columns } from 'muser-table';
import { Pen, Action, mono, palettes, tokens, sans } from './design';
import { Sculpture, forms } from './art';
import { categories, colors, ctor, demos, Example, snippet } from './catalog';

const canvas = document.querySelector<HTMLCanvasElement>('#site')!;
const repo = 'https://github.com/yamiyang/muser/tree/canvas-site';
const routes = ['home', 'docs', 'components', 'examples'];
const labels = ['首页', '文档', '组件库', '示例'];
const W = () => document.documentElement.clientWidth;
let route = 'home',
  detail = '',
  mode = 0,
  mobileMenu = false,
  query = '',
  group = 0;
let mouse = { x: -1, y: -1 },
  actions: Action[] = [],
  focus = -1,
  notice = '',
  timeout = 0;
let angle = 0.18,
  form = 0,
  density = 38,
  hue = 18,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let dragging = false,
  dragStart = 0,
  angleStart = 0;
const values = new Map(demos.map((d) => [d.key, d.initial]));
let version = 0,
  frame = 0;
const request = () => {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      site.init({ version: ++version });
    });
};
const go = (path: string) => {
  if (location.hash === '#/' + path) readRoute();
  else location.hash = '/' + path;
};
function readRoute() {
  const [key, sub] = location.hash.replace(/^#\/?/, '').split('/');
  route = routes.includes(key) ? key : 'home';
  detail = sub ?? '';
  UI.blurUI(canvas);
  mobileMenu = false;
  focus = -1;
  scrollTo(0, 0);
  document.title = route === 'home' ? 'Muser · Canvas 组件框架' : labels[routes.indexOf(route)] + ' · Muser';
  request();
}
function toast(text: string) {
  notice = text;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => {
    notice = '';
    request();
  }, 1800);
  request();
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制到剪贴板');
  } catch {
    const e = document.createElement('textarea');
    e.style.cssText = 'opacity:0;position:fixed;inset:0;pointer-events:none';
    e.value = text;
    document.body.append(e);
    e.select();
    const ok = document.execCommand('copy');
    e.remove();
    toast(ok ? '已复制到剪贴板' : '浏览器未允许复制');
  }
}
function external(url = repo) {
  window.open(url, '_blank', 'noopener,noreferrer');
}
function draw<T extends object>(
  component: new (config: ElementConfig) => Node<T>,
  key: string,
  props: T,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const ctx = site.context;
  const child = useElement(component, { width: w, height: h, key, alpha: true });
  ctx.save();
  ctx.resetTransform();
  try {
    child(props).paste({ x: Math.round(x), y: Math.round(y) });
  } finally {
    ctx.restore();
  }
}
function navigate(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  g.box(0, 0, W(), y * 2, 0, p.bg);
  g.line(0, y * 2 - 0.5, W(), y * 2 - 0.5);
  g.logo(x, y);
  g.action(x, y - 22, 123, 44, 'Muser', () => go('home'));
  const toggle = (cx: number, name: string, tip: string, run: () => void) => {
    if (g.action(cx - 18, y - 18, 36, 36, tip, run)) g.circle(cx, y, 18, p.soft);
    g.icon(name, cx, y, p.ink, 20);
  };
  const dark = () => {
    mode = 1 - mode;
    request();
  };
  toggle(x + w - (mobile ? 62 : 143), mode ? 'sun' : 'moon', '切换主题', dark);
  if (mobile) {
    toggle(x + w - 16, mobileMenu ? 'close' : 'menu', '菜单', () => {
      mobileMenu = !mobileMenu;
      request();
    });
    if (mobileMenu) {
      g.box(0, 2 * y, W(), 254, 0, p.surface);
      g.line(0, 2 * y + 254, W(), 2 * y + 254);
      [...labels, 'GitHub ↗'].forEach((l, i) => {
        const ty = y * 2 + 27 + i * 49;
        g.text(l, x, ty, 16, routes[i] === route ? p.accent : p.ink, 550);
        g.action(x, ty - 22, w, 44, l, () => (i === 4 ? external() : go(routes[i])));
      });
    }
  } else {
    const cx = W() / 2;
    labels.forEach((name, i) => {
      const left = cx - 180 + i * 90;
      const hot = g.action(left, y - 21, 90, 42, name, () => go(routes[i]));
      g.text(
        name,
        left + 45,
        y,
        15,
        routes[i] === route ? p.ink : hot ? p.accent : p.body,
        routes[i] === route ? 650 : 450,
        'center'
      );
      if (route === routes[i]) g.box(left + 33, 2 * y - 3, 24, 3, 1, p.accent);
    });
    g.line(x + w - 113, y - 10, x + w - 113, y + 10, p.line);
    const hot = g.action(x + w - 104, y - 21, 105, 42, 'GitHub', () => external());
    const ink = hot ? p.accent : p.ink;
    g.text('GitHub', x + w - 88, y + 1, 15, ink, 600, 'left', 'Arial');
    g.arrow(x + w - 12, y, -Math.PI / 4, ink, 7);
  }
}
let artBounds = { x: 0, y: 0, w: 0, h: 0 };
function scene(g: Pen, x: number, y: number, w: number, h: number) {
  artBounds = { x, y, w, h: h - 43 };
  if (y + h < 0 || y > innerHeight) return;
  draw(Sculpture, 'sculpture', { angle, form, dark: !!mode, density, hue }, x, y, w, h - 43);
  const { p } = g;
  const by = y + h - 22;
  const start = x + w * 0.1;
  g.text('0' + (form + 1) + ' / 03', start, by, 12, p.muted, 500, 'left', mono);
  g.line(start + 67, by, start + 94, by, p.line);
  g.text(forms[form], start + 106, by, 13, p.body, 500);
  ['left', playing ? 'pause' : 'play', 'right'].forEach((icon, i) => {
    const cx = x + w * 0.9 - 94 + i * 40;
    const hot = g.action(
      cx - 18,
      by - 18,
      36,
      36,
      i === 0 ? '上一幅' : i === 2 ? '下一幅' : playing ? '暂停' : '播放',
      () => {
        if (i === 1) playing = !playing;
        else form = (form + (i === 0 ? 2 : 1)) % 3;
        request();
      }
    );
    g.circle(cx, by, 16.7, p.line);
    g.circle(cx, by, 15.7, hot ? p.soft : p.bg);
    g.icon(icon, cx, by, hot ? p.accent : p.ink, 18);
  });
}
function intro(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const h = mobile ? Math.min(370, w * 1.01) : Math.min(510, w * 0.43);
  const font = mobile ? Math.min(57, w / 7.45) : Math.min(76, w / 14.65);
  const ty = mobile ? y + 50 : y + Math.max(70, (h - font * 2.12 - 151) / 2);
  g.box(x, ty - 14, 145, 28, 14, p.pale);
  g.circle(x + 15, ty, 3.5, p.accent);
  g.text('v2.0.0-dev.0', x + 26, ty + 1, 13, p.accent, 550, 'left', mono);
  g.arrow(x + 129, ty, -Math.PI / 4, p.accent, 5);
  g.action(x, ty - 14, 145, 28, '版本说明', () => go('docs/changes'));
  const a = ty + font * 0.92 + 14,
    b = a + font * 1.17;
  let pos = x + g.text('用', x, a, font, p.ink, 720) + font * 0.18;
  const c = g.c;
  c.font = 'italic ' + Math.round(font * 1.14) + 'px Georgia, "Times New Roman",serif';
  c.fillStyle = p.accent;
  c.textBaseline = 'middle';
  c.fillText('Canvas', pos, a + font * 0.025);
  pos += c.measureText('Canvas').width + font * 0.17;
  g.text('构建', pos, a, font, p.ink, 720);
  const end = x + g.text('交互式界面', x, b, font, p.ink, 720);
  g.circle(end + font * 0.2, b + font * 0.33, font * 0.089, p.accent);
  const cy = b + font * 0.58 + 29,
    fs = mobile ? 14 : Math.min(18, w / 62);
  g.text(
    'Muser 是一个基于 TypeScript 的 Canvas 2D 组件框架。',
    x,
    cy,
    fs,
    p.body,
    400,
    'left',
    sans,
    mobile ? w : w * 0.5
  );
  g.text(
    '用可复用的组件，搭建表单、数据表格和可视化应用。',
    x,
    cy + fs * 1.76,
    fs,
    p.body,
    400,
    'left',
    sans,
    mobile ? w : w * 0.5
  );
  const btn = cy + fs * 1.76 + 36,
    bw = Math.min(150, (w - 12) / 2);
  g.button(x, btn, bw, '快速开始', () => go('docs'));
  g.button(x + bw + 12, btn, bw, '浏览组件', () => go('components'), false, 'grid');
  if (mobile) {
    scene(g, x, btn + 73, w, h);
    return btn + h + 101;
  }
  const area = Math.max(400, h);
  scene(g, x + w * 0.51, y + 25, w * 0.49, area - 8);
  return Math.max(y + area + 49, btn + 110);
}
function renderExample(g: Pen, d: Example, x: number, y: number, w: number) {
  const { p } = g;
  const id = d.key,
    val = values.get(id);
  const change = (v: unknown) => {
    values.set(id, v);
    request();
  };
  const props: Record<string, unknown> = { ...d.props, theme: tokens(p), onChange: change, value: val };
  if (id === 'Button') {
    props.text = val ? '已点击 ' + val + ' 次' : '点击试用';
    props.action = () => change(val + 1);
  }
  if (id === 'Collapse') props.open = val;
  if (id === 'Dialog') props.onConfirm = () => toast('已确认');
  const width = Math.min(d.w, w - 42);
  const dx = x + (w - width) / 2;
  draw(ctor(d), 'demo-' + id, props, dx, y - d.h / 2, width, d.h);
}
function item(g: Pen, d: Example, x: number, y: number, w: number) {
  const { p } = g;
  const h = 177;
  if (y + h < 0 || y > innerHeight + 40) return;
  g.box(x, y, w, h, 15, p.surface, p.line);
  const hot = g.action(x + 14, y + 10, w - 28, 44, d.label + '文档', () => go('components/' + d.key));
  const ink = hot ? p.accent : p.ink;
  const l = g.text(d.label, x + 23, y + 31, 16, ink, 610);
  g.text(d.key, x + l + 33, y + 32, 12, p.muted, 450, 'left', mono);
  g.arrow(x + w - 30, y + 31, -Math.PI / 4, hot ? p.accent : p.muted, 6);
  renderExample(g, d, x, y + 106, w);
  if (d.key === 'Slider')
    g.text(String(values.get('Slider')) + '%', x + w - 28, y + 149, 12, p.muted, 500, 'right', mono);
}
function home(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  y = intro(g, x, y, w, mobile);
  g.line(x, y, x + w, y);
  const { p } = g;
  const ty = y + (mobile ? 46 : 56);
  g.text('组件预览', x, ty, mobile ? 24 : 29, p.ink, 660);
  const link = '全部 ' + demos.length + ' 个组件';
  const hot = g.action(x + w - 135, ty - 19, 135, 38, link, () => go('components'));
  g.text(link, x + w - 26, ty, 14, hot ? p.accent : p.body, 520, 'right');
  g.arrow(x + w - 8, ty, 0, hot ? p.accent : p.body, 6);
  const top = ty + 42,
    gap = 18,
    cols = mobile ? 1 : 3,
    width = (w - gap * (cols - 1)) / cols;
  demos
    .slice(0, 3)
    .forEach((d, i) => item(g, d, x + (i % cols) * (width + gap), top + Math.floor(i / cols) * 195, width));
  const next = top + 195 * (mobile ? 3 : 1) + 30;
  g.box(x, next, w, mobile ? 190 : 148, 16, p.soft);
  g.icon('layers', x + 36, next + 40, p.accent, 24);
  g.text('同一张画布，十万行数据', x + 60, next + 40, mobile ? 17 : 21, p.ink, 630);
  g.text(
    '体验按可视区域绘制的虚拟表格，试试排序和翻页。',
    x + 26,
    next + 82,
    mobile ? 13 : 15,
    p.body,
    400,
    'left',
    sans,
    w - 52
  );
  g.button(mobile ? x + 26 : x + w - 174, next + (mobile ? 115 : 49), 145, '打开示例', () => {
    sample = 1;
    go('examples');
  });
  return next + (mobile ? 220 : 188);
}
function title(g: Pen, x: number, y: number, w: number, name: string, sub: string, mobile: boolean) {
  g.text(name, x, y + 60, mobile ? 33 : 44, g.p.ink, 690);
  g.text(sub, x, y + 111, mobile ? 14 : 16, g.p.body, 400, 'left', sans, w);
  return y + 162;
}
function chips(
  g: Pen,
  x: number,
  y: number,
  width: number,
  list: string[],
  active: number,
  choose: (n: number) => void
) {
  const { p } = g;
  let dx = x;
  list.forEach((label, i) => {
    const w = g.width(label, 14, 530) + 30;
    if (dx + w > x + width + 1) {
      dx = x;
      y += 44;
    }
    const hot = g.action(dx, y, w, 35, label, () => choose(i));
    g.box(dx, y, w, 35, 17.5, active === i ? p.ink : hot ? p.soft : p.bg, active === i ? '' : p.line);
    g.text(label, dx + w / 2, y + 17.5, 14, active === i ? p.bg : p.body, 510, 'center');
    dx += w + 10;
  });
  return y + 56;
}
function components(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const example = demos.find((d) => d.key === detail);
  const { p } = g;
  if (example) {
    const back = y + 44;
    const hot = g.action(x, back - 17, 130, 34, '返回组件库', () => go('components'));
    g.arrow(x + 8, back, Math.PI, hot ? p.accent : p.body);
    g.text('返回组件库', x + 27, back, 14, hot ? p.accent : p.body);
    const len = g.text(example.label, x, back + 70, mobile ? 29 : 38, p.ink, 650);
    g.text(example.key, x + len + 14, back + 73, mobile ? 17 : 23, p.muted, 470, 'left', mono, w - len - 15);
    g.text(example.description, x, back + 118, 15, p.body, 400, 'left', sans, w);
    g.box(x, back + 155, w, 175, 15, p.surface, p.line);
    renderExample(g, example, x, back + 242, w);
    return code(g, x, back + 362, w, snippet(example)) + 32;
  }
  const yy = title(
    g,
    x,
    y,
    w,
    '组件库',
    '在画布中直接操作 ' + demos.length + ' 个组件。点击名称查看用法和代码。',
    mobile
  );
  const sy = mobile ? yy - 18 : y + 48,
    sw = mobile ? w : 260;
  draw(
    UI.Input,
    'search',
    {
      value: query,
      placeholder: '搜索组件名称…',
      onChange: (v) => {
        query = v;
        request();
      },
      theme: tokens(p),
    },
    x + w - sw,
    sy,
    sw,
    43
  );
  const start = chips(g, x, mobile ? sy + 60 : yy - 10, w, categories, group, (i) => {
    group = i;
    request();
  });
  const list = demos.filter(
    (d) => (!group || d.group === group) && (d.key + d.label).toLowerCase().includes(query.toLowerCase().trim())
  );
  const cols = w > 970 ? 3 : w > 600 ? 2 : 1,
    gap = 18,
    width = (w - (cols - 1) * gap) / cols;
  if (!list.length) {
    g.text('没有匹配的组件', x + w / 2, start + 80, 17, p.muted, 500, 'center');
    g.button(
      x + w / 2 - 70,
      start + 120,
      140,
      '重置筛选',
      () => {
        group = 0;
        query = '';
        request();
      },
      false
    );
    return start + 258;
  }
  list.forEach((d, i) => item(g, d, x + (i % cols) * (width + gap), start + Math.floor(i / cols) * 195, width));
  return start + Math.ceil(list.length / cols) * 195 + 35;
}
function code(g: Pen, x: number, y: number, w: number, source: string, language = 'TypeScript') {
  const lines = source.split('\n'),
    wrap: string[] = [],
    size = w < 580 ? 12 : 14;
  const max = Math.max(25, Math.floor((w - 42) / (size * 0.62)));
  for (let s of lines) {
    while (g.width(s, size, 420, mono) > w - 42) {
      let i = Math.min(max, s.length - 1);
      while (i > 1 && g.width(s.slice(0, i), size, 420, mono) > w - 42) i--;
      const breakAt = Math.max(...[' ', ',', '(', '.', ':'].map((char) => s.lastIndexOf(char, i - 1)));
      if (breakAt > i * 0.44) i = breakAt + 1;
      wrap.push(s.slice(0, i));
      s = '  ' + s.slice(i).trimStart();
    }
    wrap.push(s);
  }
  const h = wrap.length * 23 + 85;
  g.box(x, y, w, h, 14, '#212220');
  g.text(language, x + 22, y + 26, 13, '#c5c7bf', 450, 'left', mono);
  const hot = g.action(x + w - 100, y + 8, 87, 36, '复制代码', () => copy(source));
  g.icon('copy', x + w - 72, y + 26, hot ? '#ff9865' : '#f5f4ec', 16);
  g.text('复制', x + w - 52, y + 26, 13, hot ? '#ff9865' : '#f5f4ec');
  g.line(x, y + 52, x + w, y + 52, '#3e403b');
  wrap.forEach((line, i) =>
    g.text(
      line,
      x + 21,
      y + 78 + 23 * i,
      size,
      line.trim().startsWith('//')
        ? '#99a49c'
        : /^(import|function|const|class)/.test(line)
        ? '#ffa572'
        : '#f4f2eb',
      420,
      'left',
      mono,
      w - 40
    )
  );
  return y + h;
}
const guides = [
  [
    '快速开始',
    'start',
    '安装与首次绘制',
    '准备一个 Canvas，将组件挂载到画布。',
    '使用 Node.js 22。点击右上角 GitHub，按说明克隆项目。在 muser-site 目录执行 npm run setup，再在同级应用中执行 npm install ../muser。',
    `import { Element, Muser, type Brush } from 'muser';

class Bar extends Element {
  state = { width: 140 };
  render() {
    return ({ rect }: Brush) => {
      rect([0, 0, this.state.width, 24], {
        fillStyle: '#ef581e'
      });
    };
  }
}

const bar = new Bar({
  canvas: document.querySelector('canvas')!,
  width: 300, height: 24
});
const app = new Muser([bar]);
app.render();
await bar.setState({ width: 260 });`,
  ],
  [
    '组件组合',
    'compose',
    '在父组件中使用子组件',
    '用 useElement 创建工厂，调用 paste 放置子组件。',
    '在 render 中创建子组件，使用稳定的 key 标识实例。绘制函数内读取的 props 和 state 会被追踪。相同子组件可以在多个位置绘制。',
    `import { Element, useElement, type Brush } from 'muser';

class Dot extends Element {
  render() {
    return (brush: Brush) => {
      brush.circle([10, 10, 9], { fillStyle: '#ef581e' });
    };
  }
}
class Group extends Element {
  render() {
    const dot = useElement(Dot, {
      key: 'dot', width: 20, height: 20, alpha: true
    });
    return () => dot({}).paste({ x: 12, y: 12 })
                        .paste({ x: 48, y: 12 });
  }
}`,
  ],
  [
    '状态与动画',
    'motion',
    '按帧更新',
    '状态变化会触发订阅它的绘制函数。',
    'setState 在同一根组件内合并帧请求。smoothState 对数值进行插值，infiniteState 按帧递增。它们都返回可主动调用的停止函数。',
    `// 在子类中声明 state = { x: 0, y: 0 }
await node.setState({ x: 40 });
const stop = node.smoothState({ x: 168 }, 800);
const cancel = node.infiniteState({ y: 1 });

// 停止动画，最后释放组件
stop();
cancel();
node.destroy();`,
  ],
  [
    '表单交互',
    'form',
    '受控输入框',
    '用 onChange 将编辑结果写回 value。',
    '先构建 muser-ui 再在应用中安装本地包。浏览器的文字输入服务负责输入法和粘贴；光标、选择区域和文本由画布绘制。',
    snippet(demos[0]),
  ],
  [
    '测试',
    'tests',
    '逐像素回归测试',
    '把绘制结果与已确认的基准图进行比较。',
    '在 muser 根目录运行下列命令。尺寸变化或任一 RGBA 通道变化都会导致失败。查看 test/visual/results 下的差异图后，再决定是否更新指定基准。',
    `npm ci
npm run test:visual:setup
npm run check

# 只验证一个场景
npm run test:visual -- layer-order`,
  ],
  [
    '版本说明',
    'changes',
    '2.0.0-dev.0',
    '当前为开发预览版，尚未发布至 npm。',
    '保留 Element、Muse、Muser 和 useElement 入口。created 现在在首次渲染前调用。每层绘制函数负责还原完整画面。旧版内部字段和深层路径不再兼容。',
    `// 注册和卸载插件
app.use(instance => {
  const root = instance.childs[0];
  return root.addEventListener('click', ({ x, y }) => {
    console.log(x, y);
  });
});
app.destroy();`,
  ],
];
function docs(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const i = Math.max(
    0,
    guides.findIndex((v) => v[1] === detail)
  );
  const section = guides[i],
    p = g.p;
  let top = y + 56;
  if (mobile)
    top =
      chips(
        g,
        x,
        y + 26,
        w,
        guides.map((a) => a[0]),
        i,
        (n) => go('docs/' + guides[n][1])
      ) + 20;
  else {
    g.text('开发文档', x, top, 17, p.ink, 650);
    guides.forEach(([name, target], j) => {
      const sy = top + 32 + j * 49;
      const hot = g.action(x, sy, 186, 42, name, () => go('docs/' + target));
      if (j === i || hot) g.box(x, sy, 186, 42, 8, i === j ? p.pale : p.soft);
      g.text(name, x + 15, sy + 21, 15, i === j ? p.accent : p.body, i === j ? 600 : 450);
    });
    x += 236;
    w -= 236;
  }
  g.text(section[2], x, top + 8, mobile ? 28 : 36, p.ink, 680);
  g.text(section[3], x, top + 60, 16, p.body, 450, 'left', sans, w);
  let line = '',
    cy = top + 109;
  for (const ch of section[4].match(/[a-zA-Z0-9.\/-]+|./gu) ?? []) {
    if (g.width(line + ch, 15) > w) {
      g.text(line, x, cy, 15, p.body);
      cy += 27;
      line = '';
    }
    line += ch;
  }
  g.text(line, x, cy, 15, p.body);
  const end = code(g, x, cy + 40, w, section[5], i === 4 ? 'Shell' : 'TypeScript');
  const next = guides[i + 1];
  g.button(
    x + w - 154,
    end + 28,
    154,
    next?.[0] ?? '组件库',
    () => go(next ? 'docs/' + next[1] : 'components'),
    false
  );
  return end + 120;
}
let sample = 0,
  identity = '',
  occupation = '',
  enabled = true,
  page = 1;
let sort: Sort = { key: '', direction: 0 };
let source: Row[] = [];
let data: readonly Row[] = [];
function examples(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const top = title(g, x, y, w, '交互示例', '试试组合表单、虚拟表格和实时绘图。', mobile);
  const sy = chips(g, x, top - 12, w, ['个人资料', '虚拟表格', '图形工坊'], sample, (i) => {
    sample = i;
    request();
  });
  const theme = tokens(p);
  if (sample === 0) {
    const width = Math.min(440, w - 48),
      xx = x + (w - width) / 2;
    g.box(x, sy, w, 408, 15, p.surface, p.line);
    g.text('个人资料', xx, sy + 42, 21, p.ink, 640);
    g.text('昵称', xx, sy + 94, 14, p.body, 510);
    draw(
      UI.Input,
      'identity',
      {
        value: identity,
        placeholder: '输入昵称',
        maxLength: 32,
        onChange: (v) => {
          identity = v;
          request();
        },
        theme,
      },
      xx,
      sy + 111,
      width,
      44
    );
    g.text('工作方向', xx, sy + 188, 14, p.body, 510);
    draw(
      UI.Select,
      'job',
      {
        value: occupation,
        options: choiceList(),
        onChange: (v) => {
          occupation = v;
          request();
        },
        theme,
      },
      xx,
      sy + 206,
      width,
      44
    );
    g.text('接收产品更新', xx, sy + 290, 14, p.body);
    draw(
      UI.Switch,
      'enabled',
      {
        value: enabled,
        onChange: (v) => {
          enabled = v;
          request();
        },
        theme,
      },
      xx + width - 47,
      sy + 276,
      46,
      26
    );
    draw(
      UI.Button,
      'save',
      {
        text: '保存到本机',
        theme,
        action: () => {
          if (!identity.trim() || !occupation) return toast('请填写昵称并选择工作方向');
          try {
            localStorage.setItem('muser-profile', JSON.stringify({ identity, occupation, enabled }));
            toast('资料已保存到本机');
          } catch {
            toast('浏览器未允许保存');
          }
        },
      },
      xx,
      sy + 334,
      width,
      45
    );
    return sy + 453;
  }
  if (sample === 1) {
    if (!source.length) {
      source = Array.from({ length: 100000 }, (_, i) => ({
        id: i + 1,
        name: ['机械键盘', '蓝牙音箱', '无线鼠标', '保温杯', '降噪耳机'][i % 5],
        stock: (i * 137 + 374) % 501,
        price: 9 + ((i * 17) % 279),
        store: ['上海仓', '杭州仓', '深圳仓'][i % 3],
      }));
      data = source;
    }
    const cols: Columns = mobile
      ? {
          id: { label: '序号', width: 78, sortable: true },
          name: { label: '名称', width: w - 158 },
          stock: { label: '库存', width: 80, sortable: true },
        }
      : {
          id: { label: '序号', width: 130, sortable: true },
          name: { label: '商品', width: w - 586 },
          store: { label: '仓库', width: 156 },
          stock: { label: '库存', width: 150, sortable: true },
          price: { label: '单价', width: 150, sortable: true },
        };
    const order = (s: Sort) => {
      sort = s;
      page = 1;
      data = sortRows(source, s);
      request();
    };
    g.text('100,000 行模拟数据，点击表头排序。', x, sy + 11, 14, p.body);
    draw(
      TableHeader,
      'head',
      {
        config: cols,
        sort,
        onSort: order,
        colors: { background: p.soft, line: p.line, text: p.body, accent: p.accent },
      },
      x,
      sy + 39,
      w,
      42
    );
    draw(
      TableElement,
      'rows',
      {
        data,
        dataConfig: cols,
        scrollTop: (page - 1) * 320,
        config: {
          rowHeight: 40,
          background: p.surface,
          gridColor: p.line,
          foreground: p.ink,
          activeColor: p.pale,
        },
        onRowClick: (r) => toast('商品编号 ' + r.id + ' · ' + r.name),
      },
      x,
      sy + 81,
      w,
      320
    );
    draw(
      UI.Pagination,
      'pg',
      {
        total: 12500,
        value: page,
        onChange: (v) => {
          page = v;
          request();
        },
        theme,
      },
      x,
      sy + 422,
      Math.min(310, w),
      40
    );
    if (!mobile) g.text('第 ' + page + ' / 12,500 页', x + w, sy + 442, 14, p.muted, 480, 'right');
    return sy + 506;
  }
  const sw = mobile ? w : w * 0.56,
    sh = Math.min(444, w * 1.02);
  scene(g, x, sy, sw, sh);
  const xx = mobile ? x : x + sw + 42,
    yy = mobile ? sy + sh + 28 : sy + 64,
    ww = mobile ? w : w - sw - 42;
  g.text('形态', xx, yy, 14, p.body, 530);
  draw(
    UI.Segmented,
    'shape',
    {
      options: forms,
      value: forms[form],
      onChange: (v) => {
        form = forms.indexOf(v);
        request();
      },
      theme,
    },
    xx,
    yy + 22,
    ww,
    40
  );
  g.text('图层数量', xx, yy + 103, 14, p.body, 530);
  g.text(String(density), xx + ww, yy + 103, 15, p.ink, 530, 'right', mono);
  draw(
    UI.Slider,
    'layers',
    {
      min: 10,
      max: 64,
      step: 1,
      value: density,
      onChange: (v) => {
        density = v;
        request();
      },
      theme,
    },
    xx,
    yy + 118,
    ww,
    38
  );
  const hues = [18, 41, 150, 211, 260, 333];
  g.text('色彩', xx, yy + 191, 14, p.body, 530);
  draw(
    UI.ColorPicker,
    'color',
    {
      value: colors[hues.indexOf(hue)],
      colors,
      onChange: (v) => {
        hue = hues[colors.indexOf(v)];
        request();
      },
      theme,
    },
    xx,
    yy + 210,
    Math.min(286, ww),
    40
  );
  return Math.max(sy + sh + 35, yy + 292);
}
function choiceList() {
  return ['产品设计', '前端开发', '数据分析', '内容运营', '其他'];
}
class Website extends Node<{ version: number }> {
  render() {
    return ({ ctx: c }: Brush) => {
      void this.props.version;
      const w = W(),
        h = innerHeight,
        mobile = w < 790;
      const tw = Math.min(1180, Math.floor(w - (mobile ? 40 : Math.max(92, w * 0.13)))),
        x = Math.round((w - tw) / 2),
        bar = mobile ? 65 : 78;
      const p = palettes[mode],
        g = new Pen(c, p, mouse);
      c.scale(this.PR, this.PR);
      c.fillStyle = p.bg;
      c.fillRect(0, 0, w, h);
      const y = bar - scrollY;
      artBounds = { x: 0, y: 0, w: 0, h: 0 };
      const pageFn =
        route === 'components' ? components : route === 'docs' ? docs : route === 'examples' ? examples : home;
      const end = Math.max(h - 85 - scrollY, pageFn(g, x, y, tw, mobile)),
        len = Math.ceil(end + scrollY + 85);
      document.body.style.height = len + 'px';
      document.body.style.background = p.bg;
      g.line(x, end, x + tw, end);
      g.text('Muser  /  Canvas 2D', x, end + 40, 12, p.muted, 480, 'left', mono);
      const hot = g.action(x + tw - 104, end + 18, 104, 42, '回到顶部', () => scrollTo(0, 0));
      g.text('回到顶部 ↑', x + tw, end + 40, 13, hot ? p.accent : p.muted, 500, 'right');
      g.actions = g.actions.filter((a) => a.y >= bar - 1 && a.y < h);
      if (mobileMenu) g.actions = [];
      navigate(g, x, bar / 2, tw, mobile);
      if (notice) {
        const ww = Math.min(w - 18, g.width(notice, 14) + 44);
        g.box((w - ww) / 2, h - 79, ww, 46, 12, p.ink);
        g.text(notice, w / 2, h - 56, 14, p.bg, 520, 'center', sans, ww - 20);
      }
      actions = g.actions;
      const a = actions[focus];
      if (a) g.box(a.x - 2, a.y - 2, a.w + 4, a.h + 4, 8, '', p.accent);
    };
  }
}
canvas.addEventListener(
  'touchstart',
  (e) => {
    const t = e.touches[0];
    if (insideArt(t.clientX, t.clientY)) {
      dragging = true;
      dragStart = t.clientX;
      angleStart = angle;
    }
  },
  { passive: true }
);
canvas.addEventListener(
  'touchmove',
  (e) => {
    if (dragging) {
      angle = angleStart + (e.touches[0].clientX - dragStart) / 70;
      request();
    }
  },
  { passive: true }
);
for (const evt of ['touchend', 'touchcancel'])
  canvas.addEventListener(evt, () => {
    dragging = false;
  });
const site = new Website({
  canvas,
  width: W(),
  height: innerHeight,
  pixelRatio: Math.min(2, devicePixelRatio || 1),
});
const app = new Muser([site]);
function hit(x: number, y: number) {
  return [...actions].reverse().find((a) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h);
}
function insideArt(x: number, y: number) {
  const b = artBounds;
  return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
}
function header(y: number) {
  return y < (W() < 790 ? 65 : 78) || mobileMenu;
}
canvas.addEventListener('mousemove', (e) => {
  const prev = hit(mouse.x, mouse.y);
  mouse = { x: e.clientX, y: e.clientY };
  const a = hit(mouse.x, mouse.y);
  if (a || insideArt(mouse.x, mouse.y) || prev)
    canvas.style.cursor = a ? 'pointer' : insideArt(mouse.x, mouse.y) ? 'grab' : 'default';
  if (a !== prev) request();
});
canvas.addEventListener('mouseleave', () => {
  mouse = { x: -1, y: -1 };
  canvas.style.cursor = 'default';
  request();
});
canvas.addEventListener(
  'mousedown',
  (e) => {
    focus = -1;
    if (header(e.clientY)) {
      UI.blurUI(canvas);
      e.stopImmediatePropagation();
      return;
    }
    if (insideArt(e.clientX, e.clientY)) {
      dragging = true;
      dragStart = e.clientX;
      angleStart = angle;
      canvas.style.cursor = 'grabbing';
    }
  },
  true
);
window.addEventListener('mousemove', (e) => {
  if (dragging) {
    angle = angleStart + (e.clientX - dragStart) / 70;
    request();
  }
});
window.addEventListener('mouseup', () => {
  dragging = false;
});
canvas.addEventListener(
  'click',
  (e) => {
    const a = hit(e.clientX, e.clientY);
    if (header(e.clientY) || a) {
      e.stopImmediatePropagation();
      if (mobileMenu && !a) {
        mobileMenu = false;
        request();
      }
      a?.run();
    }
  },
  true
);
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'Escape') {
    mobileMenu = false;
    focus = -1;
    request();
  }
  if (e.key === 'Tab' && document.activeElement !== canvas) {
    canvas.focus({ preventScroll: true });
    e.preventDefault();
    focus = 0;
    request();
  } else if (focus >= 0 && e.key === 'Tab') {
    e.preventDefault();
    focus = (focus + (e.shiftKey ? -1 : 1) + actions.length) % actions.length;
    request();
  } else if (focus >= 0 && e.key === 'Enter') {
    e.preventDefault();
    actions[focus]?.run();
    focus = -1;
    request();
  }
});
window.addEventListener('hashchange', readRoute);
window.addEventListener(
  'scroll',
  () => {
    focus = -1;
    request();
  },
  { passive: true }
);
window.addEventListener('resize', () => {
  site.resize(W(), innerHeight);
  request();
});
try {
  const profile = JSON.parse(localStorage.getItem('muser-profile') ?? 'null');
  if (profile) {
    identity = profile.identity;
    occupation = profile.occupation;
    enabled = profile.enabled;
  }
} catch {}
history.scrollRestoration = 'manual';
readRoute();
app.render({ version: 0 });
let last = 0;
function loop(now: number) {
  if (now - last >= 40) {
    if (playing && !dragging && artBounds.h && artBounds.y + artBounds.h > 0 && artBounds.y < innerHeight) {
      angle += Math.min(65, now - last) * 0.00033;
      request();
    }
    last = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
