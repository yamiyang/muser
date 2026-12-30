import { ReactPreview } from './react';
import { drawRuns } from 'muser-text';
import { typography } from './typography';
import { ParticleField } from './particles';
import { RemoteLayer } from './remote';
import { ScrollWindow } from './scroll';
import { Tutorial, guideText } from './tutorial';
import { Entrance } from './entrance';
import { CanvasLab, dotMark } from './lab';
import { t, en, locale, switchLanguage } from './locale';
import { Element as Node, Brush, Muser, useElement, ElementConfig } from 'muser';
import * as UI from 'muser-ui';
import { TableElement, TableHeader, Row, Sort, sortRows, Columns } from 'muser-table';
import { Pen, Action, mono, palettes, tokens, sans } from './design';
import { Sculpture, forms } from './art';
import { categories, colors, ctor, demos, Example, snippet } from './catalog';

const canvas = document.querySelector<HTMLCanvasElement>('#site')!;
document.documentElement.lang = locale;
canvas.setAttribute(
  'aria-label',
  t('Muser 官网，按 Tab 切换控件，回车确认', 'Muser. Press Tab to move between controls and Enter to select.')
);
if (en)
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute(
      'content',
      'Build Canvas 2D interfaces in TypeScript. Explore interactive controls, virtual tables and guides.'
    );
const repo = 'https://github.com/yamiyang/muser';
const samples = ['profile', 'table', 'studio'];
const routes = ['home', 'docs', 'components', 'examples'];
const labels = [t('首页', 'Home'), t('文档', 'Docs'), t('组件库', 'Components'), t('示例', 'Examples')];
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
let lastScroll = -Infinity;
function scrolling() {
  return performance.now() - lastScroll < 120;
}
let angle = 0.18,
  form = 0,
  density = 38,
  hue = 18,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let dragging = false,
  dragStart = 0,
  dragTop = 0,
  angleStart = 0;
const values = new Map(demos.map((d) => [d.key, d.initial]));
let version = 0,
  frame = 0;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
// The gallery animates props only. User edits always live in values.
let preview: Map<Example['key'], unknown> | undefined;
let previewTimer = 0;
function stopPreview() {
  clearTimeout(previewTimer);
  if (preview) {
    preview = undefined;
    request();
  }
}
function playPreview() {
  stopPreview();
  if (motionPreference.matches || lab.mode) return;
  previewTimer = window.setTimeout(() => {
    preview = new Map<Example['key'], unknown>([
      ['WaveSlider', 18],
      ['OrbitDial', 24],
      ['FieldPad', { x: 0.81, y: 0.69 }],
      ['SpectrumPicker', 55],
      ['LiquidGauge', 85],
      ['MagneticTabs', t('强烈', 'Bold')],
    ]);
    request();
    previewTimer = window.setTimeout(stopPreview, 680);
  }, 220);
}
let entrance: Entrance | undefined;
let started: number | undefined;
let fan = 0;
let fanTarget = 0;
let opening = false;
function finishOpening() {
  if (!opening) return;
  opening = false;
  entrance = undefined;
  introLayer.clear();
  request();
}
const strip = new ScrollWindow(canvas);
const touchScreen = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
let pageLength = 0;
let navigation: Action[] = [];
let dirty = false;
function paintViewport() {
  const width = W(),
    ratio = devicePixelRatio || 1,
    height = strip.height;
  // resize() synchronously repaints the tree, including inherited layers.
  if (site.config.width !== width || site.config.height !== height || site.PR !== ratio)
    site.resize(width, height, ratio);
  else site.init({ version: ++version });
}
function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const update = dirty;
    dirty = false;
    // The lab samples a single viewport. The inventory and editor also need
    // viewport coordinates, as do transient overlays and keyboard focus.
    if (
      touchScreen &&
      W() < 920 &&
      route !== 'examples' &&
      !lab.mode &&
      !mobileMenu &&
      !notice &&
      focus < 0 &&
      !(document.activeElement instanceof HTMLTextAreaElement)
    ) {
      if (strip.follow(W(), devicePixelRatio || 1, pageLength) && !update) return;
    } else strip.reset();
    paintViewport();
  });
}
function request() {
  dirty = true;
  schedule();
}
const sculptureLayer = new RemoteLayer('sculpture', canvas, request);
const introLayer = new RemoteLayer('entrance', canvas, request);
const lab = new CanvasLab(canvas, request, () => {
  stopPreview();
  UI.blurUI(canvas);
  fanTarget = fan = 0;
  focus = -1;
  mobileMenu = false;
  dragging = false;
  mouse = { x: -1, y: -1 };
});
const go = (path: string) => {
  if (location.hash === '#/' + path) readRoute();
  else location.hash = '/' + path;
};
let reactPreview: ReactPreview | undefined;
let tutorial: Tutorial | undefined;
function readRoute() {
  strip.reset();
  pageLength = 0;
  sculptureLayer.clear();
  localPreview = false;
  reactPreview?.destroy();
  reactPreview = undefined;
  tutorial?.destroy();
  tutorial = undefined;
  stopPreview();
  finishOpening();
  fanTarget = fan = 0;
  if (lab.mode) lab.close(true);
  const [key, sub] = location.hash.replace(/^#\/?/, '').split('/');
  route = routes.includes(key) ? key : 'home';
  detail = sub ?? '';
  if (route === 'components' && (!detail || detail === 'canvas')) {
    group = detail === 'canvas' ? 6 : 0;
    if (group === 6 && !new URL(location.href).searchParams.has('lab')) playPreview();
    query = '';
  }
  if (route === 'examples') sample = Math.max(0, samples.indexOf(detail));
  UI.blurUI(canvas);
  mobileMenu = false;
  focus = -1;
  scrollTo(0, 0);
  document.title =
    route === 'home'
      ? t('Muser · Canvas 组件框架', 'Muser · Canvas UI for TypeScript')
      : labels[routes.indexOf(route)] + ' · Muser';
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
    toast(t('已复制到剪贴板', 'Copied to clipboard'));
  } catch {
    const e = document.createElement('textarea');
    e.style.cssText = 'opacity:0;position:fixed;inset:0;pointer-events:none';
    e.value = text;
    document.body.append(e);
    e.select();
    const ok = document.execCommand('copy');
    e.remove();
    toast(
      ok ? t('已复制到剪贴板', 'Copied to clipboard') : t('浏览器未允许复制', 'Clipboard access blocked')
    );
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
  const left = Math.round(x),
    top = Math.round(y);
  if (lab.mode)
    lab.regions.push({
      x: left,
      y: top,
      w,
      h,
      label: key.startsWith('demo-') ? key.slice(5) : key,
    });
  const ctx = site.context;
  const child = useElement(component, { width: w, height: h, key, alpha: true });
  ctx.save();
  try {
    const pr = site.PR;
    if (Number.isInteger(pr) || !w || !h) ctx.resetTransform();
    else {
      // Keep logical bounds for input. Only the copy is snapped to match the
      // rounded backing dimensions, so scrolling never resamples the layer.
      const px = left * pr,
        py = top * pr,
        sx = Math.round(w * pr) / (w * pr),
        sy = Math.round(h * pr) / (h * pr);
      ctx.setTransform(sx, 0, 0, sy, Math.round(px) - px * sx, Math.round(py) - py * sy);
    }
    return child(props).paste({ x: left, y: top }).element;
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
  const labX = x + (mobile ? (w < 301 ? 114 : 126) : 139);
  const iconOnly = mobile || w < (en ? 980 : 900);
  const labW = iconOnly ? 29 : 119;
  const labHot = g.action(labX, y - 17, labW, 34, 'Canvas Lab', () => lab.open());
  g.box(labX, y - 14, labW, 28, 14, labHot ? p.ink : p.pale);
  dotMark(g, labX + (iconOnly ? 14.5 : 17), y, labHot ? p.bg : p.accent);
  if (!iconOnly) g.text('Canvas Lab', labX + 32, y + 0.5, 13, labHot ? p.bg : p.accent, 610);
  const toggle = (cx: number, name: string, tip: string, run: () => void) => {
    if (g.action(cx - 18, y - 18, 36, 36, tip, run)) g.circle(cx, y, 18, p.soft);
    g.icon(name, cx, y, p.ink, 20);
  };
  const dark = () => {
    mode = 1 - mode;
    request();
  };
  const languageX = x + w - (mobile ? 109 : 191);
  const language = t('EN', '中文');
  const languageHot = g.action(languageX - 21, y - 18, 42, 36, language, switchLanguage);
  g.box(languageX - 20, y - 13, 40, 26, 7, languageHot ? p.soft : p.bg, p.line);
  g.text(language, languageX, y + 0.5, 12, languageHot ? p.accent : p.ink, 600, 'center');
  toggle(x + w - (mobile ? 62 : 143), mode ? 'sun' : 'moon', t('切换主题', 'Toggle theme'), dark);
  if (mobile) {
    toggle(x + w - 16, mobileMenu ? 'close' : 'menu', t('菜单', 'Menu'), () => {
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
      const left = cx - (en ? 220 : 180) + i * (en ? 106 : 90);
      const hot = g.action(left, y - 21, en ? 106 : 90, 42, name, () => go(routes[i]));
      g.text(
        name,
        left + (en ? 53 : 45),
        y,
        15,
        routes[i] === route ? p.ink : hot ? p.accent : p.body,
        routes[i] === route ? 650 : 450,
        'center'
      );
      if (route === routes[i]) g.box(left + (en ? 41 : 33), 2 * y - 3, 24, 3, 1, p.accent);
    });
    g.line(x + w - 113, y - 10, x + w - 113, y + 10, p.line);
    const hot = g.action(x + w - 104, y - 21, 105, 42, 'GitHub', () => external());
    const ink = hot ? p.accent : p.ink;
    g.text('GitHub', x + w - 88, y + 1, 15, ink, 600, 'left', 'Arial');
    g.arrow(x + w - 12, y, -Math.PI / 4, ink, 7);
  }
}
let localPreview = false;
let artBounds = { x: 0, y: 0, w: 0, h: 0 };
function scene(g: Pen, x: number, y: number, w: number, h: number) {
  artBounds = { x, y, w, h: h - 43 };
  if (y + h < 0 || y > strip.height) return;
  const landing = opening && started !== undefined ? Entrance.landing(performance.now() - started) : 0;
  const props = { angle, form, dark: !!mode, density, hue, fan, landing };
  const renderer = localPreview ? 'local' : sculptureLayer.paint(g.c, x, y, w, h - 43, site.PR, props);
  // First paint must be complete before sampling the page for the opening wave.
  if (renderer !== 'worker') draw(Sculpture, 'sculpture', props, x, y, w, h - 43);
  else if (lab.mode) lab.regions.push({ ...artBounds, label: 'sculpture' });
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
      i === 0
        ? t('上一幅', 'Previous')
        : i === 2
        ? t('下一幅', 'Next')
        : playing
        ? t('暂停', 'Pause')
        : t('播放', 'Play'),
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
  return renderer;
}
function intro(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const h = mobile ? Math.min(370, w * 1.01) : Math.min(510, w * 0.43);
  const font = en
    ? mobile
      ? Math.min(60, w / 8.1)
      : Math.min(68, w / 16.6)
    : mobile
    ? Math.min(57, w / 7.45)
    : Math.min(76, w / 14.65);
  const ty = mobile ? y + 50 : y + Math.max(70, (h - font * 2.12 - 151) / 2);
  const a = ty + font * 0.92 + 14,
    b = a + font * 1.17;
  const cy = b + font * 0.58 + 29,
    fs = mobile ? 14 : Math.min(18, w / 62);
  const btn = cy + fs * 1.76 + 36,
    bw = Math.min(150, (w - 12) / 2);
  if (btn + 110 > 0) {
    g.box(x, ty - 14, 145, 28, 14, p.pale);
    g.circle(x + 15, ty, 3.5, p.accent);
    g.text('v2.0.0-dev.0', x + 26, ty + 1, 13, p.accent, 550, 'left', mono);
    g.arrow(x + 129, ty, -Math.PI / 4, p.accent, 5);
    g.action(x, ty - 14, 145, 28, t('版本说明', 'Release notes'), () => go('docs/changes'));
    g.font(font, 720);
    g.c.fillStyle = p.ink;
    g.c.textBaseline = 'middle';
    const title = drawRuns(
      g.c,
      [
        { text: t('用', 'Build'), gap: font * 0.18 },
        {
          text: 'Canvas',
          font: 'italic ' + Math.round(font * 1.14) + 'px Georgia, "Times New Roman",serif',
          color: p.accent,
          dy: font * 0.025,
          gap: font * 0.17,
        },
        { text: t('构建', 'UIs') },
      ],
      x,
      a
    );
    if (lab.mode)
      title.forEach(({ x, y, metrics: m }, i) =>
        lab.regions.push({
          x: x - m.actualBoundingBoxLeft,
          y: y - m.actualBoundingBoxAscent,
          w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
          label: i === 1 ? 'Canvas' : 'Text',
        })
      );
    const end = x + g.text(t('交互式界面', 'in TypeScript'), x, b, font, p.ink, 720);
    g.circle(end + font * 0.2, b + font * 0.33, font * 0.089, p.accent);
    g.text(
      t(
        mobile
          ? 'Muser 用 TypeScript 构建 Canvas 界面。'
          : 'Muser 是一个基于 TypeScript 的 Canvas 2D 组件框架。',
        mobile
          ? 'Muser brings reusable controls to Canvas.'
          : 'Muser brings components and events to Canvas 2D.'
      ),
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
      mobile
        ? t('用组件搭建表单、表格和可视化应用。', 'Compose forms, tables and live graphics.')
        : t(
            '用可复用的组件，搭建表单、数据表格和可视化应用。',
            'Compose forms, virtual tables and live graphics.'
          ),
      x,
      cy + fs * 1.76,
      fs,
      p.body,
      400,
      'left',
      sans,
      mobile ? w : w * 0.5
    );
    g.button(x, btn, bw, t('互动教程', 'Try tutorial'), () => go('docs/start'));
    g.button(x + bw + 12, btn, bw, t('浏览组件', 'Components'), () => go('components'), false, 'grid');
    const hintY = btn + 83;
    const hint = mobile
      ? t('轻触，让整页化为粒子', 'Tap to scatter the entire page')
      : t('按住空格，让整页化为粒子', 'Hold Space to scatter the entire page');
    const hintHot = g.action(x, hintY - 17, Math.min(w, 285), 34, hint, () => lab.open());
    const ink = hintHot ? p.accent : p.body;
    if (mobile) dotMark(g, x + 8, hintY, p.accent);
    else {
      g.box(x, hintY - 10, 31, 20, 5, p.surface, hintHot ? p.accent : p.line);
      g.line(x + 7, hintY, x + 7, hintY + 3, ink, 1.25);
      g.line(x + 7, hintY + 3, x + 24, hintY + 3, ink, 1.25);
      g.line(x + 24, hintY + 3, x + 24, hintY, ink, 1.25);
    }
    g.text(hint, x + (mobile ? 24 : 41), hintY, 13, ink, 480);
  }
  if (mobile) {
    scene(g, x, btn + 110, w, h);
    return btn + h + 138;
  }
  const area = Math.max(400, h);
  scene(g, x + w * 0.51, y + 25, w * 0.49, area - 8);
  return Math.max(y + area + 49, btn + 110);
}
function renderExample(g: Pen, d: Example, x: number, y: number, w: number) {
  const { p } = g;
  const id = d.key,
    val = preview?.get(id) ?? values.get(id);
  const change = (v: unknown) => {
    values.set(id, v);
    request();
  };
  const props: Record<string, unknown> = { ...d.props, theme: tokens(p), onChange: change, value: val };
  if (id === 'Button') {
    props.text = val ? (en ? 'Clicks · ' + val : '已点击 ' + val + ' 次') : t('点击试用', 'Click me');
    props.action = () => change(val + 1);
  }
  if (id === 'Collapse') props.open = val;
  if (en) props.locale = locale;
  if (id === 'Dialog') props.onConfirm = () => toast(t('已确认', 'Confirmed'));
  const width = Math.min(d.w, w - 42);
  const dx = x + (w - width) / 2;
  draw(ctor(d), 'demo-' + id, props, dx, y - d.h / 2, width, d.h);
}
function item(g: Pen, d: Example, x: number, y: number, w: number, expanded = false) {
  const { p } = g;
  const h = expanded ? 226 : 177;
  if (!g.visible(y, h)) return;
  g.box(x, y, w, h, 15, p.surface, p.line);
  const hot = g.action(x + 14, y + 10, w - 28, 44, d.label + t('文档', 'Docs'), () =>
    go('components/' + d.key)
  );
  const ink = hot ? p.accent : p.ink;
  const l = g.text(d.label, x + 23, y + 31, 16, ink, 610);
  if (!en) g.text(d.key, x + l + 33, y + 32, 12, p.muted, 450, 'left', mono);
  g.arrow(x + w - 30, y + 31, -Math.PI / 4, hot ? p.accent : p.muted, 6);
  renderExample(g, d, x, y + (expanded ? 119 : 106), w);
  if (expanded && d.hint) g.text(d.hint, x + w / 2, y + 200, 13, p.muted, 450, 'center', sans, w - 30);
  if (d.key === 'Slider')
    g.text(String(values.get('Slider')) + '%', x + w - 28, y + 149, 12, p.muted, 500, 'right', mono);
}
function compareAdmin() {
  const base = location.protocol === 'file:' ? 'https://yamiyang.github.io/muser/' : location.href;
  const href = new URL('react/admin/', base);
  href.searchParams.set('lang', en ? 'en' : 'zh');
  external(href.href);
}
function compareReact() {
  const base = location.protocol === 'file:' ? 'https://yamiyang.github.io/muser/' : location.href;
  const href = new URL('react/', base);
  href.searchParams.set('compare', '1');
  href.searchParams.set('lang', en ? 'en' : 'zh');
  external(href.href);
}

function home(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  y = intro(g, x, y, w, mobile);
  g.line(x, y, x + w, y);
  const { p } = g;
  const ty = y + (mobile ? 46 : 56);
  const motionLabel = t('组件交互', 'Try the controls');
  const motionHot = g.action(x, ty - 20, mobile ? 145 : 260, 42, motionLabel, () => go('components'));
  const labelWidth = g.text(
    motionLabel,
    x,
    ty,
    mobile ? 18 : 29,
    motionHot ? p.accent : p.ink,
    660,
    'left',
    sans,
    mobile ? w - 173 : 230
  );
  g.arrow(x + labelWidth + 14, ty, 0, p.accent, 6);
  const link = en ? 'All ' + demos.length + ' controls' : '全部 ' + demos.length + ' 个组件';
  const hot = g.action(x + w - 145, ty - 19, 145, 38, link, () => go('components'));
  g.text(link, x + w - 26, ty, 14, hot ? p.accent : p.body, 520, 'right', sans, Math.min(140, w - 158));
  g.arrow(x + w - 8, ty, 0, hot ? p.accent : p.body, 6);
  const top = ty + 42,
    gap = 18,
    cols = mobile ? 1 : 3,
    width = (w - gap * (cols - 1)) / cols;
  demos
    .slice(0, 6)
    .forEach((d, i) => item(g, d, x + (i % cols) * (width + gap), top + Math.floor(i / cols) * 195, width));
  const next = top + 195 * (mobile ? 6 : 2) + 30;
  const height = mobile ? 190 : 148;
  function preview(top: number, icon: string, title: string, sub: string, label: string, run: () => void) {
    if (top + height < 0 || top > strip.height) return;
    g.box(x, top, w, height, 16, p.soft);
    g.icon(icon, x + 36, top + 40, p.accent, 24);
    g.text(title, x + 60, top + 40, mobile ? 17 : 21, p.ink, 630, 'left', sans, w - (mobile ? 78 : 260));
    g.text(sub, x + 26, top + 82, mobile ? 13 : 15, p.body, 400, 'left', sans, w - (mobile ? 52 : 226));
    g.button(mobile ? x + 26 : x + w - 188, top + (mobile ? 115 : 49), 159, label, run);
  }
  preview(
    next,
    'store',
    t('同一个管理端，两种渲染', 'One store, two renderers'),
    mobile
      ? t('React DOM 和纯 Muser 均已优化', 'React DOM and Muser, both optimized')
      : t(
          'React DOM 和纯 Muser 均已优化。对比两版的首屏加载与交互耗时。',
          'Compare load and interaction times for optimized React DOM and pure Muser apps.'
        ),
    t('管理端对比', 'Compare apps'),
    compareAdmin
  );
  preview(
    next + height + gap,
    'grid',
    t('同一组数据，三种渲染方式', 'One grid, three renderers'),
    t('React DOM、React + Muser、纯 Muser', 'React DOM, React + Muser and pure Muser'),
    t('同屏对比', 'Compare live'),
    compareReact
  );
  preview(
    next + 2 * (height + gap),
    'layers',
    t('同一张画布，十万行数据', '100,000 rows. One canvas.'),
    t('连续滚动十万行，看看画布实际绘制了几行。', 'Scroll to see how many rows get painted.'),
    t('打开示例', 'Try the table'),
    () => go('examples/table')
  );
  return next + height * 3 + gap * 2 + (mobile ? 30 : 40);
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
    if (g.visible(y, 35)) {
      const hot = g.action(dx, y, w, 35, label, () => choose(i));
      g.box(dx, y, w, 35, 17.5, active === i ? p.ink : hot ? p.soft : p.bg, active === i ? '' : p.line);
      g.text(label, dx + w / 2, y + 17.5, 14, active === i ? p.bg : p.body, 510, 'center');
    }
    dx += w + 10;
  });
  return y + 56;
}
function components(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const example = demos.find((d) => d.key === detail);
  const { p } = g;
  if (example) {
    let back = y + 44;
    const hot = g.action(x, back - 17, 130, 34, t('返回组件库', 'All controls'), () =>
      go(example.group === 6 ? 'components/canvas' : 'components')
    );
    g.arrow(x + 8, back, Math.PI, hot ? p.accent : p.body);
    g.text(t('返回组件库', 'All controls'), x + 27, back, 14, hot ? p.accent : p.body);
    const len = g.text(en ? example.key : example.label, x, back + 70, mobile ? 29 : 38, p.ink, 650);
    if (!en)
      g.text(
        example.key,
        x + len + 14,
        back + 73,
        mobile ? 17 : 23,
        p.muted,
        470,
        'left',
        mono,
        w - len - 15
      );
    back = guideText(g, example.description, x, back + 118, w) - 118;
    g.box(x, back + 155, w, 175, 15, p.surface, p.line);
    renderExample(g, example, x, back + 242, w);
    return code(g, x, back + 362, w, snippet(example)) + 32;
  }
  const yy = title(
    g,
    x,
    y,
    w,
    group === 6 ? t('Canvas 动效', 'Canvas Motion') : t('组件库', 'Components'),
    group === 6
      ? t(
          '在画布上直接拖动、旋转或点按。点击名称查看源码示例。',
          'Drag, turn or tap a control. Open its title for code.'
        )
      : en
      ? 'Try all ' + demos.length + ' controls. Open a title for code.'
      : '试用 ' + demos.length + ' 个组件，点击名称查看代码。',
    mobile
  );
  const sy = mobile ? yy - 18 : y + 48,
    sw = mobile ? w : 260;
  if (sy + 43 > 0)
    draw(
      UI.Input,
      'search',
      {
        value: query,
        placeholder: t('搜索组件名称…', 'Find a component…'),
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
    if (i === 6) return go('components/canvas');
    if (detail === 'canvas') {
      detail = '';
      history.replaceState(null, '', '#/components');
    }
    group = i;
    request();
  });
  if (group === 6 && !motionPreference.matches && !mobile) {
    const replay = t('重播动效', 'Replay motion');
    const hot = g.action(x + w - 155, start - 56, 155, 35, replay, playPreview);
    g.text('↻  ' + replay, x + w - 4, start - 38, 14, hot ? p.accent : p.body, 550, 'right');
  }
  const list = demos.filter(
    (d) =>
      (!group || d.group === group) && (d.key + d.label).toLowerCase().includes(query.toLowerCase().trim())
  );
  const cols = w > 970 ? 3 : w > 600 ? 2 : 1,
    gap = 18,
    width = (w - (cols - 1) * gap) / cols;
  if (!list.length) {
    g.text(t('没有匹配的组件', 'No matching components'), x + w / 2, start + 80, 17, p.muted, 500, 'center');
    g.button(
      x + w / 2 - 70,
      start + 120,
      140,
      t('重置筛选', 'Reset filters'),
      () => {
        go('components');
      },
      false
    );
    return start + 258;
  }
  const stride = group === 6 ? 244 : 195;
  const first = Math.max(0, Math.floor(-start / stride)) * cols;
  const stop = Math.min(list.length, (Math.floor((g.height + 1 - start) / stride) + 1) * cols);
  for (let i = first; i < stop; i++) {
    item(g, list[i], x + (i % cols) * (width + gap), start + Math.floor(i / cols) * stride, width, group === 6);
  }
  return start + Math.ceil(list.length / cols) * stride + 35;
}
function code(g: Pen, x: number, y: number, w: number, source: string, language = 'TypeScript') {
  const size = w < 580 ? 12 : 14;
  const block = g.layout(source, w - 42, 23, size, 420, true);
  const h = block.height + 85;
  if (!g.visible(y, h)) return y + h;
  g.box(x, y, w, h, 14, '#212220');
  if (g.visible(y, 52)) {
    g.text(language, x + 22, y + 26, 13, '#c5c7bf', 450, 'left', mono);
    const hot = g.action(x + w - 100, y + 8, 87, 36, t('复制代码', 'Copy code'), () => copy(source));
    g.icon('copy', x + w - 72, y + 26, hot ? '#ff9865' : '#f5f4ec', 16);
    g.text(t('复制', 'Copy'), x + w - 52, y + 26, 13, hot ? '#ff9865' : '#f5f4ec');
    g.line(x, y + 52, x + w, y + 52, '#3e403b');
  }
  g.visibleLines(block, y + 78).forEach(({ text: line, y: offset }) =>
    g.text(
      line,
      x + 21,
      y + 78 + offset,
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
declare const REACT_SOURCE: string;
declare const TEXT_SOURCE: string;
declare const TABLE_SOURCE: string;
const guides = [
  [t('互动教程', 'Tutorial'), 'start'],
  [
    t('组件组合', 'Composition'),
    'compose',
    t('在父组件中使用子组件', 'Compose child views'),
    t(
      '用 useElement 创建工厂，调用 paste 放置子组件。',
      'Create a child with useElement and place it with paste.'
    ),
    t(
      '在 render 中创建子组件，使用稳定的 key 标识实例。绘制函数内读取的 props 和 state 会被追踪。相同子组件可以在多个位置绘制。',
      'Give each child a stable key. Read state and props inside the returned painter so Muser knows which layers to redraw. Call paste twice to draw the same child at two positions.'
    ),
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
    t('状态与动画', 'Motion'),
    'motion',
    t('按帧更新', 'Animate state'),
    t('状态变化会触发订阅它的绘制函数。', 'Update the layers that read a changed field.'),
    t(
      'setState 在同一根组件内合并帧请求。smoothState 对数值进行插值，infiniteState 按帧递增。它们都返回可主动调用的停止函数。',
      'setState batches updates per root. smoothState interpolates a number over time. infiniteState adds a fixed amount each frame. Both return a function you can call to stop the animation.'
    ),
    `// Declare state in the subclass. state = { x: 0, y: 0 }
await node.setState({ x: 40 });
const stop = node.smoothState({ x: 168 }, 800);
const cancel = node.infiniteState({ y: 1 });

// Stop animations before disposal
stop();
cancel();
node.destroy();`,
  ],
  [
    t('安装生态包', 'Install packages'),
    'ecosystem',
    t('安装 Muser 生态包', 'Set up the ecosystem'),
    t('一次克隆，使用同一份 Muser 运行时。', 'One checkout, one shared Muser runtime.'),
    t(
      '使用 Git、Node.js 22 和 npm 10。2.0 是源码预览版，npm 默认版本仍是 1.x。递归克隆会取回 packages 下的六个子模块，包括 React 渲染器和 Vite 插件。已有核心仓库可从 npm run setup 开始，它会初始化缺少的子模块、构建各包并安装 Chromium。',
      'Use Git, Node.js 22 and npm 10. The 2.0 source preview uses six submodules under packages. The default npm release is still 1.x. Already cloned the core? Start at npm run setup to fetch missing submodules, build the packages and install Chromium.'
    ),
    `git clone --recurse-submodules https://github.com/yamiyang/muser.git
cd muser
npm run setup
npm run verify`,
    'Shell',
  ],
  [
    t('接入 React', 'React'),
    'react',
    t('让 React 绘制画布', 'React on Canvas'),
    t('点一列，观察重绘与复用。', 'Tap a column to inspect a React update.'),
    t(
      '这里运行着真正的 React 组件。每次点击只改变一列的状态。关闭图层缓存再点一次，比较重绘数。切换 Worker，观察同一份状态在两个线程之间如何保留。',
      'This mixer runs a React component. Tap a column, then turn off the layer cache and tap again. Compare repaint counts. Switch threads and watch React keep the same state.'
    ),
    REACT_SOURCE.trim(),
    'Counter.tsx',
  ],
  [
    t('文字排版', 'Typography'),
    'text',
    t('画布上的文字', 'Canvas typography'),
    t('换行后，光标还跟得上吗？', 'Can the caret follow a line break?'),
    t(
      '点击文字，再切换栏宽。Muser Text 用同一份排版结果绘制文字、查找点击的字符和定位光标。运行示例前，在页面里添加一个 canvas 元素。',
      'Click a character and change the line width. Muser Text uses the same lines for drawing, hit testing and caret placement. Add a canvas element to try the code below.'
    ),
    TEXT_SOURCE.trim(),
  ],
  [
    t('表单交互', 'Forms'),
    'form',
    t('受控输入框', 'Controlled input'),
    t('用 onChange 将编辑结果写回 value。', 'Write edits back to value in onChange.'),
    t(
      '按「安装生态包」接入 muser-ui，在页面加入 <canvas></canvas>。透明文本框接入输入法和粘贴服务，光标、选区和文本由画布绘制。',
      'Follow Install packages for muser-ui and add <canvas></canvas> to your page. A temporary transparent textarea provides composition, paste and mobile keyboard input. Muser paints text, selection and the caret.'
    ),
    snippet(demos[0]),
  ],
  [
    t('虚拟表格', 'Virtual grid'),
    'table',
    t('点击表头排序', 'Sort from the header'),
    t('把表头和数据区分别挂到两个画布上。', 'Mount the header and body on separate canvases.'),
    t(
      '安装生态包后，在页面加入 <canvas id="head"></canvas> 和 <canvas id="rows"></canvas>，把两者设为 display: block。连续点击三次库存列，依次查看升序、降序和原始顺序。sortRows 对副本排序，缺失值排在最后。',
      'After installing the packages, add <canvas id="head"></canvas> and <canvas id="rows"></canvas> with display: block. Click Stock three times for ascending, descending and original order. sortRows sorts a copy and keeps missing values last.'
    ),
    en ? TABLE_SOURCE.trim() : TABLE_SOURCE.trim().replace("'Stock'", "'库存'").replace("'en'", "'zh-CN'"),
  ],
  [
    t('离屏渲染', 'Workers'),
    'worker',
    t('把画笔交给 Worker', 'Draw in a worker'),
    t('拖动图形，再切换渲染方式。', 'Drag the stack and switch renderers.'),
    t(
      '首页叠层、开场动画和粒子场都用 WorkerBridge 绘制离屏图层。主线程负责输入与合成。暂停旋转后切换线程，比较同一角度的画面。',
      'The homepage stack, opening wave and particles use WorkerBridge for offscreen layers. The main thread handles input and composition. Pause the stack to compare the same frame.'
    ),
    `import { WorkerBridge } from 'muser';

const canvas = document.querySelector('canvas')!;
const bridge = new WorkerBridge('./paint.js', { tile: canvas });
bridge.render({ color: '#ef581e' });
window.addEventListener('pagehide', () => bridge.destroy(), { once: true });`,
    'main.ts',
  ],
  [
    t('测试', 'Testing'),
    'tests',
    t('逐像素回归测试', 'Pixel regression'),
    t('把绘制结果与已确认的基准图进行比较。', 'Compare each frame with an approved PNG.'),
    t(
      '在 muser 根目录运行下列命令。尺寸变化或任一 RGBA 通道变化都会导致失败。查看 test/visual/results 下的差异图后，再决定是否更新指定基准。',
      'Run the commands below in muser. A change to dimensions or any RGBA channel fails the test. Review the expected, actual and diff images under test/visual/results before updating a baseline.'
    ),
    `npm ci
npm run test:visual:setup
npm run check

# Run a single scene
npm run test:visual -- layer-order`,
    'Shell',
  ],
  [
    t('版本说明', 'Release notes'),
    'changes',
    '2.0.0-dev.0',
    t('当前为开发预览版，尚未发布至 npm。', 'Development preview. Build from the GitHub source.'),
    t(
      '保留 Element、Muse、Muser 和 useElement 入口。created 现在在首次渲染前调用。每层绘制函数负责还原完整画面。旧版内部字段和深层路径不再兼容。',
      'Element, Muse, Muser and useElement remain public. The created hook now runs before the first paint. Each layer must redraw its full contents. Migrate deep imports to the public package entry.'
    ),
    `// Register a plugin with a cleanup function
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
    g.text(t('开发文档', 'Guides'), x, top, 17, p.ink, 650);
    guides.forEach(([name, target], j) => {
      const sy = top + 32 + j * 49;
      if (!g.visible(sy, 42)) return;
      const hot = g.action(x, sy, 186, 42, name, () => go('docs/' + target));
      if (j === i || hot) g.box(x, sy, 186, 42, 8, i === j ? p.pale : p.soft);
      g.text(name, x + 15, sy + 21, 15, i === j ? p.accent : p.body, i === j ? 600 : 450);
    });
    x += 236;
    w -= 236;
  }
  let end: number;
  if (i === 0) {
    tutorial ??= new Tutorial(request);
    let cy = tutorial.paint(g, x, top + 8, w, code, copy) + 16;
    const example = new URL(
      location.protocol === 'file:' ? '../examples/blocks/index.html' : 'blocks/',
      location.href
    );
    example.searchParams.set('lang', en ? 'en' : 'zh');
    const links = [
      [t('独立示例', 'Standalone demo'), example.href],
      ['README', repo + '/blob/master/' + t('README_CN.md', 'README.md')],
      ['Codex Skill', repo + '/tree/master/.agents/skills/muser'],
    ];
    let dx = x;

    for (const [label, href] of links) {
      const size = g.width(label, 14, 550) + 20;
      if (dx + size > x + w) {
        dx = x;
        cy += 34;
      }
      const hot = g.action(dx, cy - 16, size, 32, label, () => external(href));
      const color = hot ? p.ink : p.accent;
      g.text(label, dx, cy, 14, color, 550);
      g.arrow(dx + size - 8, cy, -Math.PI / 4, color, 5);
      dx += size + 19;
    }
    end = cy + 12;
  } else {
    g.heading(section[2], x, top + 8, w, mobile ? 28 : 36);
    const subtitle = g.layout(section[3], w, 23, 16, 450);
    for (const line of g.visibleLines(subtitle, top + 60))
      g.text(line.text.trim(), x, top + 60 + line.y, 16, p.body, 450);
    end = guideText(g, section[4], x, top + 86 + subtitle.height, w);
    if (section[1] === 'worker') {
      const top = end + 30,
        height = Math.min(360, w + 12);
      g.box(x, top, w, height + 62, 14, p.surface, p.line);
      const span = Math.min(w, 535);
      const result = scene(g, x + (w - span) / 2, top + 48, span, height);
      const label =
        result === 'worker'
          ? t('Worker 渲染中', 'Worker active')
          : result === 'loading'
          ? t('Worker 启动中', 'Starting worker')
          : t('主线程渲染', 'Main thread');
      g.circle(x + 22, top + 27, 4, result === 'worker' ? p.accent : p.muted);
      g.text(label, x + 35, top + 27, 14, p.ink, 560);
      if (sculptureLayer.available) {
        const toggle = localPreview ? t('启用 Worker', 'Use worker') : t('切到主线程', 'Use main thread');
        const hot = g.action(x + w - 137, top + 6, 126, 42, toggle, () => {
          localPreview = !localPreview;
          sculptureLayer.clear();
          request();
        });
        g.box(x + w - 135, top + 10, 120, 34, 9, hot ? p.pale : p.soft);
        g.text(toggle, x + w - 75, top + 27, 13, hot ? p.accent : p.ink, 550, 'center');
      }
      end = guideText(
        g,
        t(
          '先用一张独立画布试试。在页面加入 <canvas></canvas>，在获取绘图上下文之前，把画布以 tile 命名交给 WorkerBridge。下面的代码需要浏览器支持离屏画布。',
          'Start with a dedicated <canvas></canvas>. Transfer it as tile before requesting any context. This minimal example needs offscreen canvas support.'
        ),
        x,
        top + height + 101,
        w
      );
    }
    if (section[1] === 'react') {
      reactPreview ??= new ReactPreview(request);
      end = reactPreview.paint(g, x, end + 28, w);
      end = guideText(
        g,
        t(
          '计数来自最近一次画布提交。点击后，变化的子层和需要重新合成的父层都计入重绘。复用数不代表节省的时间比例。',
          'Counts reflect the last Canvas commit. Repaints include changed children and parents that recomposite them. Reuse counts do not predict a speedup.'
        ),
        x,
        end + 30,
        w
      );
      const open = t('打开 Vite 示例', 'Open Vite demo');
      const href = new URL('react/', location.href);
      href.searchParams.set('lang', en ? 'en' : 'zh');
      const stack = w < 424;
      g.button(x, end + 24, 220, t('三种渲染方式同屏对比', 'Compare renderers'), compareReact);
      g.button(
        stack ? x : x + 232,
        end + (stack ? 86 : 24),
        192,
        open,
        () => external(location.protocol === 'file:' ? repo + '/tree/master/examples/react' : href.href),
        false
      );
      end += stack ? 144 : 82;
      end = guideText(
        g,
        t(
          '先暂停，选 2,400 格，每步只改 1 格。关闭纯 Muser 的直绘，单步一次，需要贴回所在行的 60 个格子，再合成 40 行。打开直绘再试一次。Muser 确认这个格子在各级父层都没被挡住，就直接贴到根画布。中间缓存等下一次读取或合成时再刷新。',
          'Pause, choose 2,400 tiles and step one tile at a time. With Direct off, Pure Muser copies 60 tiles into a row and 40 rows onto the stage. Turn Direct on and step again. Muser checks for occlusion at every level and copies the exposed tile straight to the root. Intermediate caches refresh on the next read or composition.'
        ),
        x,
        end + 22,
        w
      );
      end = guideText(
        g,
        t(
          '原生组件的 setState 默认自动判断。调用 tile.canRenderDirect() 查看当前结果。遮挡、重复贴图、旋转或无法判断的自定义绘制会触发普通合成。给根或子树设置 direct: false 可关闭。若已有自己的帧循环，可在多次 setState 后调用 app.flush()，返回本次直绘的组件数。',
          'Native setState checks eligibility automatically. Inspect it with tile.canRenderDirect(). Overlap, repeated placements, rotations or untracked drawing can require normal composition. Set direct: false on a subtree to opt out. In your own frame loop, app.flush() commits queued updates and returns the number of direct copies.'
        ),
        x,
        end + 22,
        w
      );
      g.heading(t('1   在现有应用中安装', '1   Install in an existing app'), x, end + 44, w, 20);
      end = guideText(
        g,
        t(
          '先按「安装生态包」构建源码预览版。以下命令在与 muser 同级的 Vite + React 19.3 应用中运行。使用 Node.js 22.12 或更高的 22.x 版本。',
          'Build the source preview from Install packages. Run these commands in a Vite app next to the muser checkout. Use React 19.3 and Node 22.12 or later in the 22.x series.'
        ),
        x,
        end + 79,
        w
      );
      end = code(
        g,
        x,
        end + 26,
        w,
        'npm install ../muser ../muser/packages/muser-text ../muser/packages/muser-layout\nnpm install ../muser/packages/muser-ui ../muser/packages/muser-table ../muser/packages/muser-react\nnpm install -D ../muser/packages/vite-plugin-muser',
        'Shell'
      );
      g.heading(t('2   启用转换插件', '2   Enable JSX conversion'), x, end + 44, w, 20);
      end = guideText(
        g,
        t(
          '把 muser() 放在 react() 前面。链接本地包时，让 React 和 React DOM 解析到同一份依赖。',
          'Place muser() before react(). Deduplicate React and React DOM when linking local packages.'
        ),
        x,
        end + 79,
        w
      );
      end = code(
        g,
        x,
        end + 26,
        w,
        `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import muser from 'vite-plugin-muser';

export default defineConfig({
  plugins: [muser(), react()],
  resolve: { dedupe: ['react', 'react-dom'] },
});`,
        'vite.config.ts'
      );
      g.heading(t('3   用 JSX 写一个计数器', '3   Write a JSX counter'), x, end + 44, w, 20);
      end = guideText(
        g,
        t(
          '在 vite-env.d.ts 中引入下方类型声明。将计数器保存为 Counter.tsx，导入后在页面中使用 <Counter />。点按按钮即可触发 React 状态更新。',
          'Add the type reference to vite-env.d.ts. Save Counter.tsx, import Counter and mount <Counter /> in your page. Tap the button to update React state.'
        ),
        x,
        end + 79,
        w
      );
      end = code(g, x, end + 26, w, '/// <reference types="vite-plugin-muser/client" />', 'vite-env.d.ts');
    }
    if (section[1] === 'text') end = typography(g, x, end + 30, w, request);
    end = code(g, x, end + 36, w, section[5], section[6]);
    const note = (heading: string, text: string) => {
      g.heading(heading, x, end + 45, w, 19);
      end = guideText(g, text, x, end + 82, w);
    };
    if (section[1] === 'worker') {
      note(
        t('在 Worker 里挂载组件', 'Mount a component in the worker'),
        t(
          '在 paint.ts 里用相同的名称绑定画布。将两个入口分别打包成 main.js 和 paint.js，通过本地 HTTP 服务打开页面，只在页面里引入 main.js。',
          'Bind the same name in paint.ts. Bundle each entry as main.js and paint.js. Serve over HTTP and load only main.js from your HTML.'
        )
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        `import { Element, Muser, type Brush } from 'muser';

class Tile extends Element<{ color: string }> {
  render() {
    return ({ circleRect }: Brush) => {
      circleRect([8, 8, 48, 48, 8], { fillStyle: this.props.color });
    };
  }
}

new Muser([new Tile({
  canvas: 'tile', width: 64, height: 64, pixelRatio: 1, alpha: true
})]);`,
        'paint.ts'
      );
      end = code(g, x, end + 22, w, 'npx esbuild main.ts paint.ts --bundle --outdir=. --servedir=.', 'Shell');
      note(
        t('官网怎样合成整页', 'How the site composites a frame'),
        t(
          '官网交给 Worker 的是单独的图层。每次只提交一帧，Worker 返回 ImageBitmap，主画布合成后再画控件。图层替换时释放旧位图，切页时结束对应线程。浏览器不支持或启动失败时，官网改用主线程绘制。',
          'The site transfers separate layers. Each worker renders one frame at a time and hands an ImageBitmap to the main canvas for composition. Old bitmaps are closed and workers stop on navigation. Unsupported browsers and startup failures use the main thread.'
        )
      );
    } else if (section[1] === 'react') {
      note(
        t('组件与边界', 'Supported components'),
        t(
          '也可以直接从 muser-react 导入 Canvas、View、Text、Button、Input、Select、Slider、Switch 和 Table，省去插件。给 Canvas 设置 worker 即可启用内置 Worker。外部 Context 通过 contexts={[ThemeContext]} 显式传入。宿主应用负责无障碍语义。',
          'Without a plugin, import Canvas, View, Text, Button, Input, Select, Slider, Switch and Table from muser-react. Set worker on Canvas to use its bundled worker. Bridge outer providers with contexts={[ThemeContext]}. Supply accessibility semantics in the host.'
        )
      );
      note(
        t('迁移已有 JSX', 'Migrating existing JSX'),
        t(
          '插件只处理开头带 /* @muser */ 的文件。有 Canvas 时，只转换其内部的 div、span、p、button 和受控文本输入框。没有 Canvas 时，整个标记文件被视作画布子组件。支持内联样式、单行 Flex 容器和嵌套布局。依赖外部 CSS、DOM 引用或原生事件的部分请留在画布外。',
          'Only files marked /* @muser */ opt in. Within Canvas, the plugin maps div, span, p, button and controlled text inputs. A marked file with no Canvas is a dedicated Canvas component. Use inline styles and nested single-line flex boxes. Keep DOM refs, browser events and stylesheet-driven content outside.'
        )
      );
      note(
        t('哪些工作交给 Worker？', 'What runs off-thread?'),
        t(
          'React 和事件回调留在主线程。Worker 接收变化的节点，完成布局、绘制和命中检测。输入框、选择器、滑块、开关和表格会让整张画布回到主线程。可单独拆分重绘频繁的画布。',
          'React and callbacks stay on the main thread. A worker receives changed nodes, computes layout, paints and hit-tests. Input, Select, Slider, Switch and Table switch the entire canvas to the main thread. Separate heavy graphics into their own canvas.'
        )
      );
      note(
        t('在自己的设备上比较', 'Compare on your device'),
        t(
          '同屏页显示响应时间。先固定每步更新 24 格，在 240 格和 2,400 格之间切换。再把大网格改成每步更新 240 格，对比相同的 10% 更新比例。要看主线程耗时，在 muser 根目录运行下方命令。每种模式使用独立页面，主线程计时不含 Worker 开销。',
          'The live view measures response time. Change 24 tiles per step and switch between 240 and 2,400 tiles. Then change 240 tiles on the larger grid to compare both at 10%. Run the command below from the muser root to measure main-thread work on separate pages. These times exclude worker work.'
        )
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        'npm run bench --prefix examples/react -- --size=2400 --tiles=24 --compare',
        'Shell'
      );
      g.button(x, end + 30, 206, t('管理端对比', 'Compare store apps'), compareAdmin);
      end = guideText(
        g,
        t(
          '打开订单管理，选择待发货，按实付金额排序，点击第一行确认发货。左右两边同步执行，拖动分界线检查文字与图标是否对齐。独立测试会轮换启动顺序，在空缓存页面测量首次内容绘制和主线程耗时。连续滚动测试每次只显示一条新记录。',
          'In Orders, filter pending orders, sort by amount and ship the first order. Both views update together. Drag the divider to check labels and icons. The standalone test alternates launch order and measures first contentful paint and main-thread time on pages with empty caches. Each scroll exposes one new row.'
        ),
        x,
        end + 104,
        w
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        'npm run build --prefix examples/react\nnpm run bench:admin --prefix examples/react -- --rounds=12 --steps=6\nnpm run bench:admin --prefix examples/react -- --scroll --rounds=12 --warmup=12 --steps=80',
        'Shell'
      );
    } else if (section[1] === 'text') {
      note(
        t('从点击到光标', 'From clicks to carets'),
        t(
          'hitTest 返回浏览器选区使用的 UTF-16 下标。组合表情可能占多个下标，点击时只会落在完整字符的边界。改变栏宽后重新排版，再把原下标传给 caretAt。示例按从左到右的顺序定位光标。',
          'hitTest returns a UTF-16 offset compatible with browser selections. A joined emoji can span multiple offsets. Clicks snap to its edges. After resizing, lay out the text again and pass the same offset to caretAt. Caret positioning assumes left-to-right text.'
        )
      );
      note(
        t('在项目中使用', 'Use it in a project'),
        t(
          '正文用 word 换行，代码用 code，控件和表格用 brushLabel 按宽度省略。用 lineHeight 控制行高，paragraphGap 调整段间距。主线程和 Worker 都可使用 metrics。字体变化后调用 clearMetrics 并重新排版。',
          'Use word wrapping for prose, code for snippets and brushLabel for bounded control and table labels. Set lineHeight and paragraphGap in logical pixels. Use metrics on the main thread or in a worker. After changing fonts, call clearMetrics and lay out the text again.'
        )
      );
    } else if (section[1] === 'ecosystem') {
      note(
        t('接入应用', 'In your app'),
        t(
          '在互动教程创建的 my-app 目录运行下面的命令。第一行安装核心与文字排版，第二行按需安装控件和表格。两个扩展包都依赖 muser-text。',
          'Run this in my-app from the tutorial. Install the runtime and Muser Text first. Add UI and Table as needed. Both use the same text package.'
        )
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        'npm install ../muser ../muser/packages/muser-text\nnpm install ../muser/packages/muser-ui ../muser/packages/muser-table',
        'Shell'
      );
      note(
        t('联调与验证', 'Verify changes'),
        t(
          '打开 site/index.html 浏览官网，或用 lab/index.html 试用库存表格。修改组件后运行 npm run build --prefix packages/muser-ui，表格则替换为 packages/muser-table。再运行 npm run verify 检查交互与像素。',
          'Open site/index.html for the site or lab/index.html for inventory. Rebuild an edited package with npm run build --prefix packages/muser-ui or substitute packages/muser-table. Run npm run verify to check interactions and pixels.'
        )
      );
    } else if (section[1] === 'form') {
      note(
        t('焦点与输入', 'Focus and input'),
        t(
          'Tab 切换画布内的控件，方向键选择，回车确认，Esc 关闭浮层。切换页面前调用 blurUI(canvas)，卸载时调用 destroy()。宿主页面负责无障碍语义，密码遮罩只影响显示。',
          'Tab moves focus, arrows select, Enter confirms and Escape closes overlays. Use blurUI(canvas) before navigation and destroy() on disposal. Provide accessibility semantics in the host. Password masking only changes the display.'
        )
      );
      note(
        t('值与语言', 'Values and locale'),
        t(
          'MultiSelect 返回字符串数组。日期格式为 YYYY-MM-DD，时间为 HH:mm。Steps 和 Breadcrumb 从 0 开始，Pagination 页码从 1 开始，total 是总页数。locale 可选 zh-CN 或 en，业务文案由应用提供。',
          'MultiSelect returns a string array. Dates use YYYY-MM-DD and times use HH:mm. Steps and Breadcrumb start at 0. Pagination starts at 1 and total counts pages. Set locale to zh-CN or en and supply your own application labels.'
        )
      );
    } else if (section[1] === 'table') {
      note(
        t('只画可见行', 'Paint the viewport'),
        t(
          '下方库存示例把十万行放在同一条滚动轴上。移动上方滑块可以直接定位，角标显示当前绘制行数。让宿主滚动区表示总行数乘行高，把 scrollTop 和 scrollLeft 传给表体，同步表头的 scrollLeft。body.range 给出可见范围，包含 start，不含 end。排序仍会处理完整数据集。',
          'The inventory example below scrolls all 100,000 rows in one list. Drag the slider to jump and watch the painted row count. Size the scroll area to row count times row height. Pass scrollTop and scrollLeft to the body and mirror scrollLeft on the header. body.range includes start and excludes end. Sorting still processes all rows.'
        )
      );
      note(
        t('固定列和自定义单元格', 'Pinned columns and custom cells'),
        t(
          '列宽为正数，行高固定。普通单元格默认显示省略号。将列的 overflow 设为 clip 可直接裁剪。fixed 可取 true、left 或 right。格式化函数可以返回值或 { element, config, props }。单元格离开视口后会被销毁，请按记录 ID 在数据模型中保存选择和编辑状态。',
          'Use positive column widths and a fixed row height. Plain cells use an ellipsis by default. Set column overflow to clip to crop the full label. Set fixed to true, left or right. A formatter returns a value or { element, config, props }. Cells are destroyed outside the viewport, so keep edits and selections by record ID in your data model.'
        )
      );
      g.button(x, end + 32, 184, t('试用库存表格', 'Try the grid'), () => go('examples/table'));
      end += 82;
    }
  }
  const next = guides[i + 1];
  g.button(
    x + w - 174,
    end + 28,
    174,
    next?.[0] ?? t('组件库', 'Components'),
    () => go(next ? 'docs/' + next[1] : 'components'),
    false
  );
  return end + 120;
}
let sample = 0,
  identity = '',
  occupation = '',
  enabled = true;
let sort: Sort = { key: '', direction: 0 };
let source: Row[] = [];
let data: readonly Row[] = [];
let tableStyle:
  | {
      width: number;
      mobile: boolean;
      palette: Pen['p'];
      cols: Columns;
      colors: { background: string; line: string; text: string; accent: string };
    }
  | undefined;
function examples(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const top =
    sample === 1
      ? y + scrollY + 32
      : title(
          g,
          x,
          y,
          w,
          t('交互示例', 'Examples'),
          t('试试组合表单、虚拟表格和实时绘图。', 'Edit a form, explore a large table or draw in real time.'),
          mobile
        );
  const sy = chips(
    g,
    x,
    top - 12,
    w,
    [t('个人资料', 'Profile'), t('虚拟表格', 'Table'), t('图形工坊', 'Studio')],
    sample,
    (i) => {
      go('examples/' + samples[i]);
    }
  );
  const theme = tokens(p);
  if (sample === 0) {
    const width = Math.min(440, w - 48),
      xx = x + (w - width) / 2;
    g.box(x, sy, w, 408, 15, p.surface, p.line);
    g.text(t('个人资料', 'Profile'), xx, sy + 42, 21, p.ink, 640);
    g.text(t('昵称', 'Display name'), xx, sy + 94, 14, p.body, 510);
    draw(
      UI.Input,
      'identity',
      {
        value: identity,
        placeholder: t('输入昵称', 'Your name'),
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
    g.text(t('工作方向', 'Role'), xx, sy + 188, 14, p.body, 510);
    draw(
      UI.Select,
      'job',
      {
        value: occupation,
        locale,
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
    g.text(t('接收产品更新', 'Receive product updates'), xx, sy + 290, 14, p.body);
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
        text: t('保存到本机', 'Save on this device'),
        theme,
        action: () => {
          if (!identity.trim() || !occupation)
            return toast(t('请填写昵称并选择工作方向', 'Enter a name and select a role'));
          try {
            localStorage.setItem('muser-profile', JSON.stringify({ identity, occupation, enabled }));
            toast(t('资料已保存到本机', 'Saved on this device'));
          } catch {
            toast(t('浏览器未允许保存', 'Storage access blocked'));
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
        name: [
          t('机械键盘', 'Keyboard'),
          t('蓝牙音箱', 'Speaker'),
          t('无线鼠标', 'Mouse'),
          t('保温杯', 'Flask'),
          t('降噪耳机', 'Headphones'),
        ][i % 5],
        stock: (i * 137 + 374) % 501,
        price: 9 + ((i * 17) % 279),
        store: [t('上海仓', 'Shanghai'), t('杭州仓', 'Hangzhou'), t('深圳仓', 'Shenzhen')][i % 3],
      }));
      data = source;
    }
    if (!tableStyle || tableStyle.width !== w || tableStyle.mobile !== mobile || tableStyle.palette !== p) {
      const cols: Columns = mobile
        ? {
            id: { label: t('序号', 'ID'), width: 90, sortable: true },
            name: { label: t('名称', 'Item'), width: w - 170 },
            stock: { label: t('库存', 'Stock'), width: 80, sortable: true },
          }
        : {
            id: { label: t('序号', 'ID'), width: 130, sortable: true },
            name: { label: t('商品', 'Product'), width: w - 586 },
            store: { label: t('仓库', 'Warehouse'), width: 156 },
            stock: { label: t('库存', 'Stock'), width: 150, sortable: true },
            price: { label: t('单价', 'Unit price'), width: 150, sortable: true },
          };
      tableStyle = {
        width: w,
        mobile,
        palette: p,
        cols,
        colors: { background: p.soft, line: p.line, text: p.body, accent: p.accent },
      };
    }
    const { cols, colors: headerColors } = tableStyle;
    // The document is the scroll surface. Only the header, controls and viewport occupy canvas memory.
    const rowHeight = 40;
    const compact = w < 720;
    const headY = sy + (compact ? 76 : 45);
    const bodyY = headY + 42;
    const height = Math.max(1, innerHeight - bodyY);
    const limit = data.length * rowHeight - height;
    const order = (s: Sort) => {
      sort = s;
      data = sortRows(source, s, locale);
      scrollTo(0, 0);
      request();
    };
    if (!compact) {
      g.text(
        t('滚动浏览全部数据，点击表头排序', 'Scroll all rows or select a header to sort'),
        x + w,
        sy - 38,
        14,
        p.body,
        450,
        'right'
      );
    }
    draw(
      TableHeader,
      'head',
      {
        config: cols,
        sort,
        onSort: order,
        colors: headerColors,
      },
      x,
      headY,
      w,
      42
    );
    const table = draw(
      TableElement,
      'rows',
      {
        data,
        dataConfig: cols,
        scrollTop: scrollY,
        config: {
          rowHeight: 40,
          background: p.surface,
          gridColor: p.line,
          foreground: p.ink,
          activeColor: p.pale,
        },
        onRowClick: (r) => toast(t('商品编号 ', 'Item ') + r.id + ' · ' + r.name),
      },
      x,
      bodyY,
      w,
      height
    ) as TableElement;
    const { start, end, offset } = table.range;
    const format = (n: number) => n.toLocaleString('en-US');
    const range = format(start + 1) + '–' + format(end) + ' / ' + format(data.length);
    g.text(range, x, sy + 11, compact ? 14 : 17, p.ink, 620, 'left', mono, compact ? w - 103 : 252);
    const label = t('绘制 ' + (end - start) + ' 行', end - start + ' painted');
    const badge = g.width(label, 13, 580) + 22;
    const bx = compact ? x + w - badge : x + Math.min(252, g.width(range, 17, 620, mono)) + 18;
    g.box(bx, sy - 3, badge, 28, 7, p.pale);
    g.text(label, bx + badge / 2, sy + 11, 13, p.accent, 580, 'center');

    const span = compact ? w : Math.min(483, w * 0.47);
    const left = x + w - span;
    const center = sy + (compact ? 47 : 11);
    const jump = (caption: string, pos: number, target: number) => {
      const hot = g.action(pos, center - 18, 46, 36, caption, () => scrollTo(0, target));
      g.text(caption, pos + 23, center, 14, hot ? p.accent : p.body, 520, 'center');
    };
    jump(t('首行', 'First'), left, 0);
    jump(t('末行', 'Last'), x + w - 46, limit);
    draw(
      UI.Slider,
      'table-position',
      {
        motion: false,
        min: 0,
        max: data.length - 1,
        step: 1,
        value: Math.round((offset / limit) * (data.length - 1)),
        onChange: (v) => scrollTo(0, Math.round((limit * v) / (data.length - 1))),
        theme,
      },
      left + 48,
      center - 19,
      span - 96,
      38
    );
    return bodyY + data.length * rowHeight - scrollY;
  }
  const sw = mobile ? w : w * 0.56,
    sh = Math.min(444, w * 1.02);
  scene(g, x, sy, sw, sh);
  const xx = mobile ? x : x + sw + 42,
    yy = mobile ? sy + sh + 28 : sy + 64,
    ww = mobile ? w : w - sw - 42;
  g.text(t('形态', 'Shape'), xx, yy, 14, p.body, 530);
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
  g.text(t('图层数量', 'Layers'), xx, yy + 103, 14, p.body, 530);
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
  g.text(t('色彩', 'Color'), xx, yy + 191, 14, p.body, 530);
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
  return [
    t('产品设计', 'Design'),
    t('前端开发', 'Engineering'),
    t('数据分析', 'Analytics'),
    t('内容运营', 'Content'),
    t('其他', 'Other'),
  ];
}
let pageBackground = '';
class Website extends Node<{ version: number }> {
  render() {
    return ({ ctx: c }: Brush) => {
      void this.props.version;
      const w = this.config.width,
        h = this.config.height,
        mobile = w < (en ? 1030 : 920);
      const tw = Math.min(1180, Math.floor(w - (mobile ? 40 : Math.max(92, w * 0.13)))),
        x = Math.round((w - tw) / 2),
        bar = mobile ? 65 : 78;
      const p = palettes[mode],
        g = new Pen(c, p, strip.header ? { x: mouse.x, y: strip.localY(mouse.y) } : mouse, h);
      lab.regions = [];
      if (lab.mode === 'bounds') g.record = (region) => lab.regions.push(region);
      c.scale(this.PR, this.PR);
      c.fillStyle = p.bg;
      c.fillRect(0, 0, w, h);
      const top = strip.top;
      const y = bar - top;
      artBounds = { x: 0, y: 0, w: 0, h: 0 };
      const pageFn =
        route === 'components'
          ? components
          : route === 'docs'
          ? docs
          : route === 'examples'
          ? examples
          : home;
      const footer = route === 'examples' && sample === 1 ? 0 : 85;
      const end = Math.max(innerHeight - footer - top, pageFn(g, x, y, tw, mobile)),
        len = Math.ceil(end + top + footer);
      if (len !== pageLength) {
        pageLength = len;
        document.body.style.height = len + 'px';
        if (touchScreen && mobile && route !== 'examples') schedule();
      }
      if (pageBackground !== p.bg) document.body.style.background = pageBackground = p.bg;
      if (footer && g.visible(end, footer)) {
        g.line(x, end, x + tw, end);
        g.text('Muser  /  Canvas 2D', x, end + 40, 12, p.muted, 480, 'left', mono);
        const hot = g.action(x + tw - 104, end + 18, 104, 42, t('回到顶部', 'Back to top'), () =>
          scrollTo(0, 0)
        );
        g.text(
          t('回到顶部 ↑', 'Back to top ↑'),
          x + tw,
          end + 40,
          13,
          hot ? p.accent : p.muted,
          500,
          'right'
        );
      }
      g.actions = g.actions.filter((a) => a.y >= bar - 1 && a.y < h);
      if (mobileMenu) g.actions = [];
      if (lab.mode) lab.regions = lab.regions.filter((r) => r.y + r.h > bar);
      const header = strip.header?.getContext('2d');
      if (header) {
        header.setTransform(this.PR, 0, 0, this.PR, 0, 0);
        const nav = new Pen(header, p, mouse, bar);
        navigate(nav, x, bar / 2, tw, mobile);
        navigation = nav.actions;
      } else navigate(g, x, bar / 2, tw, mobile);
      if (notice) {
        const ww = Math.min(w - 18, g.width(notice, 14) + 44);
        g.box((w - ww) / 2, h - 79, ww, 46, 12, p.ink);
        g.text(notice, w / 2, h - 56, 14, p.bg, 520, 'center', sans, ww - 20);
      }
      if (opening) {
        // The opening wave covers the visible screen, never the extra scroll area.
        const viewport = innerHeight;
        const now = performance.now();
        started ??= now;
        const time = now - started;
        if (time >= Entrance.duration) finishOpening();
        else {
          const renderer = introLayer.paint(
            c,
            0,
            0,
            w,
            viewport,
            this.PR,
            { kind: 'entrance', time, bg: p.bg },
            () => ({ pixels: ParticleField.sample(canvas, w, viewport), bar })
          );
          if (renderer === 'local') {
            entrance ??= new Entrance(ParticleField.sample(canvas, w, viewport), w, viewport, bar);
            entrance.paint(c, p.bg, time);
          } else if (renderer === 'loading') {
            // Keep the header live and the initial wave visible during worker startup.
            new Entrance(undefined, w, viewport, bar).paint(c, p.bg, time);
          }
          request();
        }
      }
      if (lab.mode) lab.paint(g, w, h, this.PR, !!mode, bar);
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
    if (header(t.clientY) || hit(t.clientX, t.clientY)) {
      e.stopImmediatePropagation();
      return;
    }
    if (insideArt(t.clientX, t.clientY)) {
      dragging = true;
      dragStart = t.clientX;
      dragTop = t.clientY;
      angleStart = angle;
    }
  },
  { passive: true }
);
canvas.addEventListener(
  'touchmove',
  (e) => {
    if (dragging) {
      const dx = e.touches[0].clientX - dragStart;
      const dy = e.touches[0].clientY - dragTop;
      if (Math.abs(dy) > Math.abs(dx) || !dx) return;
      angle = angleStart + dx / 70;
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
  pixelRatio: devicePixelRatio || 1,
  passiveWheel: true,
});
const app = new Muser([site]);
window.addEventListener(
  'keydown',
  () => {
    if (strip.reset()) paintViewport();
  },
  true
);
function hit(x: number, y: number) {
  const fixed = strip.header && header(y);
  const targets = fixed ? navigation : actions;
  if (!fixed) y = strip.localY(y);
  return [...targets].reverse().find((a) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h);
}
function insideArt(x: number, y: number) {
  const b = artBounds;
  y = strip.localY(y);
  return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
}
function header(y: number) {
  return y < (W() < (en ? 1030 : 920) ? 65 : 78) || mobileMenu;
}
canvas.addEventListener('mousemove', (e) => {
  const prev = hit(mouse.x, mouse.y);
  mouse = { x: e.clientX, y: e.clientY };
  const a = hit(mouse.x, mouse.y);
  if (route === 'home' && !opening && !lab.mode && !mobileMenu && !motionPreference.matches) {
    fanTarget = insideArt(mouse.x, mouse.y) ? ((mouse.x - artBounds.x) / artBounds.w) * 2 - 1 : 0;
  }
  if (a || insideArt(mouse.x, mouse.y) || prev)
    canvas.style.cursor = a ? a.cursor : insideArt(mouse.x, mouse.y) ? 'grab' : 'default';
  if (a !== prev) request();
});
canvas.addEventListener('mouseleave', () => {
  fanTarget = 0;
  mouse = { x: -1, y: -1 };
  canvas.style.cursor = 'default';
  request();
});
canvas.addEventListener(
  'mousedown',
  (e) => {
    focus = -1;
    if (header(e.clientY) || hit(e.clientX, e.clientY)) {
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
      a?.run(e.clientX, header(e.clientY) ? e.clientY : strip.localY(e.clientY));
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
window.addEventListener('pagehide', () => {
  finishOpening();
  sculptureLayer.clear();
  if (lab.mode) lab.close(true);
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) request();
});
window.addEventListener('hashchange', readRoute);
window.addEventListener(
  'scroll',
  () => {
    lastScroll = performance.now();
    focus = -1;
    dragging = false;
    schedule();
  },
  { passive: true }
);
window.addEventListener('resize', schedule);
// A monitor change or browser zoom can change DPR without changing CSS size.
function watchResolution() {
  matchMedia('(resolution: ' + (devicePixelRatio || 1) + 'dppx)').addEventListener(
    'change',
    () => {
      watchResolution();
      request();
    },
    { once: true }
  );
}
watchResolution();
try {
  const profile = JSON.parse(localStorage.getItem('muser-profile') ?? 'null');
  if (profile) {
    identity = profile.identity;
    const savedRoles = ['产品设计', '前端开发', '数据分析', '内容运营', '其他'];
    const roleIndex = Math.max(
      savedRoles.indexOf(profile.occupation),
      ['Design', 'Engineering', 'Analytics', 'Content', 'Other'].indexOf(profile.occupation)
    );
    occupation = choiceList()[roleIndex] ?? '';
    enabled = profile.enabled;
  }
} catch {}
history.scrollRestoration = 'manual';
readRoute();
opening = route === 'home' && !motionPreference.matches && !new URL(location.href).searchParams.has('lab');
for (const event of ['pointerdown', 'keydown', 'resize', 'wheel', 'scroll', 'hashchange']) {
  window.addEventListener(event, finishOpening, { capture: true, passive: true });
}
for (const event of ['pointerdown', 'keydown'])
  window.addEventListener(event, stopPreview, { capture: true, passive: true });
motionPreference.addEventListener('change', () => {
  stopPreview();
  finishOpening();
  if (motionPreference.matches) {
    playing = false;
    fanTarget = fan = 0;
    request();
  }
});
app.render({ version: 0 });
lab.fromURL();
let last = 0;
function loop(now: number) {
  if (now - last >= 40 && !scrolling()) {
    if (fan !== fanTarget) {
      fan += 0.21 * (fanTarget - fan);
      if (Math.abs(fan - fanTarget) < 0.002) fan = fanTarget;
      if (!sculptureLayer.advance({ fan })) request();
    }
    if (
      !opening &&
      lab.mode !== 'particles' &&
      playing &&
      !dragging &&
      artBounds.h &&
      artBounds.y + artBounds.h > strip.localY(0) &&
      artBounds.y < strip.localY(innerHeight)
    ) {
      angle += Math.min(65, now - last) * 0.00033;
      if (!sculptureLayer.advance({ angle, fan })) request();
    }
    last = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
