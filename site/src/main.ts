import { docsDirectory } from './docs-directory';
import { codeFill, codeSpans } from './code-syntax';
import { gridComparison } from './comparison';
import { benchmarkCharts } from './benchmark-charts';
import { canvasIntro } from './canvas-intro';
import { poster } from './gallery';
import { Panorama, StudioFloor } from './panorama';
import { Studio, experiments } from './spatial';
import { Showcase } from './showcase';
import { NativeGuide, nativeChapters, exampleLink } from './native-guide';
import { ReactPreview } from './react';
import { typography } from './typography';
import { ParticleField } from './particles';
import { RemoteLayer } from './remote';
import { PageSemantics } from './semantics';
import { ScrollWindow } from './scroll';
import { Tutorial, guideText } from './tutorial';
import { Entrance } from './entrance';
import { CanvasLab, dotMark } from './lab';
import { t, en, locale, switchLanguage } from './locale';
import { VERSION, Element as Node, Brush, Mot, useRenderNode, type RenderNode, ElementConfig, pickAt } from 'motmot/core';
import * as UI from 'motmot-ui/layers';
import { TableElement, TableHeader, Row, Sort, sortRows, Columns } from 'motmot-table';
import { Pen, Action, Reading, mono, palettes, canvasPalettes, tokens, sans, wordmark } from './design';
import { Sculpture, forms } from './art';
import { companionLinks, directory } from './directory';
import {
  catalog,
  categories,
  colors,
  ctor,
  demos,
  Example,
  Group,
  groups,
  groupPath,
  homeDemos,
  matches,
  sections,
  snippet,
} from './catalog';

const canvas = document.querySelector<HTMLCanvasElement>('#site')!;
document.documentElement.lang = locale;
canvas.setAttribute(
  'aria-label',
  t('Kinyo 官网，按 Tab 切换控件，回车确认', 'Kinyo. Press Tab to move between controls and Enter to select.')
);
const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')!;
const homeHeadline = t('现代组件式 WebGL 框架', 'A component-based WebGL framework');
const homeSummary = t(
  '用同一套组件模型，构建 Canvas 界面与 3D 场景。',
  'One component model for Canvas UI and 3D scenes.'
);
const siteDescription = en
  ? 'Kinyo is a component-based WebGL framework. Build high-performance Canvas UI and 3D scenes in TypeScript. A semantic DOM lets screen readers and AI agents read text and operate controls.'
  : description.content;
const repo = 'https://github.com/yamiyang/kinyo';
const samples = ['profile', 'table', 'studio'];
const routes = ['home', '2d', '3d', 'docs', 'components', 'examples', 'experiments'];
const labels = [t('首页', 'Home'), 'Kinyo 2D', 'Kinyo 3D', t('文档', 'Docs'), t('组件库', 'Components'), t('示例', 'Examples'), t('实验', 'Labs')];
const W = () => document.documentElement.clientWidth;
let route = 'home',
  detail = '',
  mode = 0,
  mobileMenu = false,
  query = '',
  group: Group | '' = '';
let pressed: Action | undefined;
let mouse = { x: -1, y: -1 },
  actions: Action[] = [],
  focus = -1,
  notice = '',
  timeout = 0;
let lastScroll = -Infinity;
function scrolling() {
  return performance.now() - lastScroll < 120;
}
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
// Each live stack keeps its own controls across navigation.
const stack = (angle = 0.18) => ({ angle, form: 0, playing: !motionPreference.matches });
const displays = { home: stack(), canvas: stack(3.23), studio: stack() };
let display = displays.home;
let density = 38, hue = 18;
let dragging = false,
  dragStart = 0,
  dragTop = 0,
  angleStart = 0;
const values = new Map(demos.map((d) => [d.key, d.initial]));
let version = 0,
  frame = 0;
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
let previewEntrance: ImageData | undefined;
let started: number | undefined;
let fan = 0;
let fanTarget = 0;
let opening = false;
function finishOpening() {
  if (!opening) return;
  opening = false;
  entrance = previewEntrance = undefined;
  introLayer.clear();
  request();
}
const strip = new ScrollWindow(canvas);
const semantics = new PageSemantics(canvas, new URLSearchParams(location.search).get('ai') === 'api');
const touchScreen = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
let pageLength = 0;
let jumpToBenchmark = false;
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
      !(document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement)
    ) {
      if (strip.follow(W(), devicePixelRatio || 1, pageLength) && !update) {
        semantics.follow(strip.localY(0));
        return;
      }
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
  semantics.clear();
  strip.reset();
  showcase.destroy();
  studio.destroy();
  // Route changes can bypass the overlay (for example, browser Back).
  // Retained inactive demos otherwise keep owning modal focus.
  const drawer = site.childMap['demo-Drawer'];
  if (drawer) {
    drawer.destroy();
    delete site.childMap['demo-Drawer'];
  }
  mediaPreview?.player.pause();
  pageLength = 0;
  sculptureLayer.clear();
  localPreview = false;
  reactPreview?.destroy();
  reactPreview = undefined;
  nativeGuide.destroy();
  contentsOpen = false;
  tutorial?.destroy();
  tutorial = undefined;
  stopPreview();
  finishOpening();
  fanTarget = fan = 0;
  if (lab.mode) lab.close(true);
  if (/^#\/?experiments\/benchmarks$/.test(location.hash)) {
    history.replaceState(history.state, '', '#/home/performance');
  }
  const [key, sub] = location.hash.replace(/^#\/?/, '').split('/');
  route = routes.includes(key) ? key : 'home';
  detail = sub ?? '';
  jumpToBenchmark = route === 'home' && detail === 'performance';
  dragging = false;
  display = route === '2d' ? displays.canvas : route === 'home' ? displays.home : displays.studio;
  if (route === 'components') {
    group = groups.find((id) => id === detail) ?? '';
    if (group === 'canvas' && !new URL(location.href).searchParams.has('lab')) playPreview();
    query = '';
  }
  if (route === 'examples') sample = Math.max(0, samples.indexOf(detail));
  UI.blurUI(canvas);
  mobileMenu = false;
  focus = -1;
  scrollTo(0, 0);
  description.content = route === '3d'
    ? t('用 Kinyo 组件构建交互式三维场景。拆开合成器，试试旋钮、按键和 Canvas 波形屏。','Build interactive 3D scenes with Kinyo components. Explore a sampler with working knobs, keys and a Canvas display.')
    : route === '2d'
    ? t('用 TypeScript 和 Kinyo 的 Canvas 2D 组件搭建表单、数据表格和可视化应用。',
        'Build forms, virtual tables and visualizations with reusable Canvas 2D components in TypeScript.')
    : siteDescription;
  document.title =
    route === 'home'
      ? 'Kinyo · ' + homeHeadline
      : route === '2d'
      ? t('Kinyo 2D · 用 Canvas 构建交互式界面', 'Kinyo 2D · Build Canvas UIs in TypeScript')
      : route === '3d'
      ? t('Kinyo 3D · 用组件构建三维场景', 'Kinyo 3D · Compose interactive scenes')
      : labels[routes.indexOf(route)] + ' · Kinyo';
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
  component: new (config: ElementConfig) => RenderNode<T>,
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
  const child = useRenderNode(component, { width: w, height: h, key, alpha: true });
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
    const element = child(props).paste({ x: left, y: top }).element;
    semantics.control(key, element, { x: left, y: top, width: w, height: h });
    return element;
  } finally {
    ctx.restore();
  }
}
// Keep the edge clear of the left column when the content grid hits its maximum width.
function coverEdge() {
  return Math.round(Math.max(W() * 0.46, W() / 2 - 64));
}
const navPainter = new UI.NavigationBarPainter();
const navOptions = routes.map((value, i) => ({ value, label: labels[i] }));
const navWidths = en ? [70, 100, 100, 62, 118, 94, 66] : [64, 100, 100, 62, 80, 62, 62];
const navSpan = navWidths.reduce((sum, width) => sum + width);
function navigate(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const poster = route === 'home' && w >= 690;
  const symbol = route === 'home' || (!mobile && w < (en ? 1118 : 1000));
  const cover = poster && scrollY <= 2;
  const languageX = x + w - (mobile ? 109 : 191);
  const labX =
    x + (symbol ? (mobile ? 54 : Math.round((w + 24) / 12)) : mobile ? (w < 301 ? 114 : 126) : 139);
  const iconOnly = mobile ? !symbol || w < 337 : w < (en ? 1020 : 950);
  const labW = iconOnly ? 29 : 119;
  // Let the capsule expand over the poster. The side actions are painted
  // last and never move with the highlight or the outer edge.
  g.box(0, 0, (mobile ? cover : poster) ? coverEdge() : W(), y * 2, 0, p.bg);
  let lightIcon = cover;
  if (mobile) {
    if (scrollY > 0) g.line(0, y * 2 - 0.5, W(), y * 2 - 0.5, p.line);
  } else {
    const min = labX + labW + 15;
    const max = languageX - 38;
    const span = Math.min(navSpan, max - min);
    const left = Math.max(min, Math.min((W() - span) / 2, max - span));
    const nav = navPainter.paint(g.c, W(), y * 2, {
      value: route, options: navOptions, onChange: go, expanded: !cover,
      itemWidths: span === navSpan ? navWidths : navWidths.map((v) => v * span / navSpan),
      center: left + span / 2,
      background: p.bg,
      theme: { ...tokens(p), font: '560 15px ' + sans, muted: p.body, border: p.line },
    }, g.mouse);
    if (nav.moving) request();
    lightIcon = poster && nav.expanded < 0.79;
    for (const item of nav.items) {
      g.action(item.x, item.y, item.w, item.h, item.label, () => go(item.value));
      g.record?.({ x: item.x, y: item.y, w: item.w, h: item.h, label: item.label });
    }
  }
  if (!symbol) g.logo(x, y);
  else {
    for (let i = 0; i < 3; i++) {
      const start = x + 12 * i;
      const c = g.c;
      c.beginPath();
      c.moveTo(start, y + 13);
      c.lineTo(start + 8, y - 13);
      c.lineTo(start + 17, y - 13);
      c.lineTo(start + 9, y + 13);
      c.fillStyle = p.ink;
      c.fill();
    }
  }
  g.action(x, y - 22, symbol ? 48 : 123, 44, 'Kinyo', () => go('home'));
  const labHot = g.action(labX, y - 17, labW, 34, 'Canvas Lab', () => lab.open());

  g.box(
    labX,
    y - 16,
    labW,
    32,
    9,
    g.down('Canvas Lab') ? p.pale : labHot ? p.surface : p.soft,
    labHot ? p.line : ''
  );
  dotMark(g, labX + (iconOnly ? 14.5 : 17), y, labHot ? p.accent : p.ink);
  if (!iconOnly) g.text('Canvas Lab', labX + 32, y + 0.5, 13, labHot ? p.accent : p.ink, 610);
  const toggle = (cx: number, name: string, tip: string, run: () => void) => {
    const hot = g.action(cx - 18, y - 18, 36, 36, tip, run);
    if (hot) g.box(cx - 17, y - 17, 34, 34, 9, g.down(tip) ? p.pale : p.soft);
    g.icon(name, cx, y, lightIcon && !hot ? '#fff' : p.ink, 20);
  };
  const dark = () => {
    mode = 1 - mode;
    request();
  };
  const language = t('EN', '中文');
  const languageHot = g.action(languageX - 21, y - 18, 42, 36, language, switchLanguage);

  g.face(languageX - 19, y - 15, 38, 30, language, languageHot);
  g.text(language, languageX, y + 0.5, 12, languageHot ? p.accent : p.ink, 600, 'center');
  toggle(x + w - (mobile ? 62 : 143), mode ? 'sun' : 'moon', t('切换主题', 'Toggle theme'), dark);
  if (mobile) {
    toggle(x + w - 16, mobileMenu ? 'close' : 'menu', t('菜单', 'Menu'), () => {
      mobileMenu = !mobileMenu;
      request();
    });
    if (mobileMenu) {
      // All destinations stay in reach in short landscape viewports.
      const columns = innerHeight < 2 * y + 9 + (labels.length + 1) * 49 ? 2 : 1;
      const rows = Math.ceil((labels.length + 1) / columns);
      const width = w / columns;
      const step = Math.max(32, Math.min(49, (innerHeight - 2 * y - 9) / rows));
      g.surface(8, 2 * y, W() - 16, 9 + rows * step, 16, p.surface, p.line, 3);
      [...labels, 'GitHub ↗'].forEach((l, i) => {
        const left = x + (i % columns) * width;
        const top = y * 2 + 4 + Math.floor(i / columns) * step;
        if (g.hot(left, top, width, step) || routes[i] === route)
          g.box(left, top + 3, width - 4, step - 6, 9, routes[i] === route ? p.pale : p.soft);
        g.text(l, left + 12, top + step / 2, 16, routes[i] === route ? p.accent : p.ink, 550);
        g.action(left, top, width, step, l, () => (i === routes.length ? external() : go(routes[i])));
      });
    }
  } else {
    const hot = g.action(x + w - 104, y - 21, 105, 42, 'GitHub', () => external());
    const ink = g.face(x + w - 105, y - 18, 105, 36, 'GitHub', hot, 'ink');
    g.text('GitHub', x + w - 88, y + 1, 15, ink, 600, 'left', 'Arial');
    g.arrow(x + w - 19, y, -Math.PI / 4, ink, 7);
  }
}
let localPreview = false;
let artBounds = { x: 0, y: 0, w: 0, h: 0 };
function scene(g: Pen, x: number, y: number, w: number, h: number) {
  artBounds = { x, y, w, h: h - 43 };
  if (y + h < 0 || y > strip.height) return;
  const landing = opening && started !== undefined ? Entrance.landing(performance.now() - started) : 0;
  const { angle, form, playing } = display;
  const props = {
    angle, form, dark: !!mode, density: route === '2d' ? 38 : density,
    hue: route === 'home' ? 230 : route === '2d' ? 18 : hue, fan, landing,
  };
  const renderer = localPreview ? 'local' : sculptureLayer.paint(g.c, x, y, w, h - 43, site.PR, props);
  // First paint must be complete before sampling the page for the opening particles.
  if (renderer !== 'worker') draw(Sculpture, 'sculpture', props, x, y, w, h - 43);
  else if (lab.mode) lab.regions.push({ ...artBounds, label: 'sculpture' });
  const { p } = g;
  const by = y + h - 22;
  const start = x + w * 0.1;
  g.text('0' + (form + 1) + ' / 03', start, by, 12, p.muted, 500, 'left', mono);
  if (w >= 340) g.line(start + 67, by, start + 94, by, p.line);
  g.text(forms[form], start + (w >= 340 ? 106 : 67), by, 13, p.body, 500);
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
        if (i === 1) display.playing = !display.playing;
        else display.form = (display.form + (i === 0 ? 2 : 1)) % 3;
        request();
      }
    );
    g.circle(cx, by, 16.7, p.line);
    g.circle(cx, by, 15.7, hot ? p.soft : p.bg);
    g.icon(icon, cx, by, hot ? p.accent : p.ink, 18);
  });
  return renderer;
}
const showcase = new Showcase(
  canvas,
  request,
  (y) => strip.localY(y),
  (y) => route !== 'home' || !!lab.mode || header(y)
);
function syncPlayback() {
  showcase.syncPlayback(!opening && !lab.mode);
}
const studio = new Studio(
  canvas, request, (y) => strip.localY(y),
  (y) => route !== '3d' || !!lab.mode || header(y)
);
function intro(g: Pen, x: number, y: number, w: number, mobile: boolean, compare: () => void) {
  const { p, c } = g;
  const narrow = w < 690;
  const gap = narrow ? 14 : 24;
  const unit = (w + gap) / 12;
  const span = narrow ? w : unit * 5 - gap;
  const right = narrow ? 0 : coverEdge();
  const artW = W() - right;
  const viewport = Math.max(narrow ? 580 : 530, innerHeight);
  const height = narrow ? Math.min(124, w * 0.288, viewport * 0.105) : Math.min(142, span * 0.274);
  const markWidth = narrow ? Math.min(span, height * 3.5) : span - unit * 0.18;
  const fs = narrow ? Math.min(30, Math.max(22, span / 19)) : Math.min(43, span / 10.8);
  const body = narrow ? Math.min(16, Math.max(14, span / 35)) : Math.min(18, span / 22);
  const summary = g.width(homeSummary, body) <= span
    ? homeSummary
    : t('用组件构建 Canvas 界面与 3D 场景。', 'Compose Canvas UI and 3D scenes.');
  const actions = t('让 AI 读懂画布上的文字，直接操作控件。', 'AI agents can read the canvas and use its controls.');
  const copy = g.layout(summary + '\n' + actions, span, body * 1.44, body, 400);
  // Centre the complete text and action group, even when a translation wraps.
  const bh = narrow ? 40 : 51;
  const headline = height + (narrow ? 18 : fs) + fs / 2;
  const paragraph = headline + fs * 0.85 + body * 0.65;
  const buttons = paragraph + copy.height - copy.lineHeight / 2 + (narrow ? 18 : fs);
  const group = buttons + bh;
  const origin = y - (mobile ? 65 : 78);
  const centered = origin + Math.round((viewport - group) / 2);
  const top = narrow ? y + 17 : centered;
  const by = top + buttons;
  const posterTop = narrow ? by + bh + 18 : origin;
  // The poster ends at the fold, including all device controls. Keep enough
  // space for touch targets in unusually short landscape windows.
  const area = Math.round(Math.max(315, viewport - (posterTop - origin)));
  const end = posterTop + area + (narrow ? 16 : 33);
  if (!g.visible(y, end - y)) {
    showcase.hide();
    return end;
  }
  const weather = showcase.prepare(site.PR * (narrow ? 1 : 1.45));
  if (g.visible(top, (narrow ? by + bh : posterTop + area) - top)) {
    // Fit the ink bounds, not the em box. The outside stems align with the columns.
    c.save();
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.font = 'italic 200px ' + wordmark;
    const tracked = c as CanvasRenderingContext2D & { letterSpacing: string };
    tracked.letterSpacing = '-3px';
    const measure = c.measureText('Kinyo');
    const ink = measure.actualBoundingBoxRight + measure.actualBoundingBoxLeft;
    const cap = measure.actualBoundingBoxAscent;
    c.translate(x, top);
    c.scale(markWidth / ink, height / cap);
    c.fillStyle = p.ink;
    c.fillText('Kinyo', measure.actualBoundingBoxLeft, cap);
    c.restore();
    g.record?.({ x, y: top, w: markWidth, h: height, label: 'Kinyo' });
    g.heading(homeHeadline, x, top + headline, span, fs);
    copy.lines.forEach((line) =>
      g.text(line.text, x, top + paragraph + line.y, body, p.body, 400)
    );
    const first = t('互动教程', span < 330 ? 'Tutorial' : 'Start building'),
      second = t('浏览组件', span < 304 ? 'Controls' : 'Components');
    const scale = narrow || span < 355 ? 14 : 16;
    const bw = narrow ? Math.min(148, span * 0.476) : Math.min(span * 0.49, en ? 195 : 171);
    const hot = g.action(x, by, bw, bh, first, () => go('docs/start'));
    const fg = g.face(x, by, bw, bh, first, hot, 'primary');
    g.text(first, x + bw / 2 - 13, by + bh * 0.5, scale, fg, 570, 'center');
    g.arrow(x + bw - 22, by + bh * 0.5, 0, fg, 7);
    const sx = x + bw + 12;
    const secondary = Math.min(bw, x + span - sx);
    const over = g.action(sx, by, secondary, bh, second, () => go('components'));
    const ink2 = g.face(sx, by, secondary, bh, second, over);
    g.text(second, sx + secondary / 2 - 12, by + bh * 0.5, scale, ink2, 540, 'center');
    g.icon('grid', sx + secondary - 22, by + bh * 0.5, ink2, 16);
    if (!narrow) {
      const footer = origin + viewport - (viewport < 740 ? 39 : 54);
      const label = t('按住空格，让页面散成粒子', 'Hold Space for particles');
      const active = g.action(x, footer - 20, 244, 40, label, () => lab.open());
      const shade = active ? p.accent : p.body;

      g.surface(x, footer - 11, 31, 22, 5, p.surface, p.line);
      g.line(x + 6, footer, x + 6, footer + 3, shade);
      g.line(x + 6, footer + 3, x + 23, footer + 3, shade);
      g.line(x + 23, footer + 3, x + 23, footer, shade);
      g.text(label, x + 39, footer, 13, shade, 450);
      if (span > 380) {
        const link = t('性能对比', 'Benchmarks');
        const hover = g.action(x + span - 128, footer - 21, 128, 42, link, compare);
        const color = hover ? p.accent : p.body;
        g.text(link, x + span - 24, footer, 14, color, 560, 'right');
        g.arrow(x + span - 8, footer, Math.PI / 2, color, 6);
      }
    }
  }
  if (weather) draw(Panorama, 'panorama', weather, right, posterTop, artW, area);
  else draw(StudioFloor, 'studio-floor', {}, right, posterTop, artW, area);
  showcase.paint(g, right, posterTop, artW, area, narrow);
  syncPlayback();
  return end;
}

function stageLink(path: string) {
  const base = location.protocol === 'file:' ? 'https://yamiyang.github.io/kinyo/' : location.href;
  const url = new URL(path, base);
  url.searchParams.set('lang', en ? 'en' : 'zh');
  external(url.href);
}

function studioFeature(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const { p } = g;
  const gap = mobile ? 22 : 54;
  const right = mobile ? x : x + w * 0.51;
  const sw = mobile ? w : w * 0.49;
  const sh = mobile ? Math.min(376, w * 0.98) : Math.min(439, w * 0.37);
  const top = y + gap;
  const textTop = mobile ? top + 14 : top + sh * 0.5 - 94;
  const artTop = mobile ? textTop + 205 : top;
  const end = artTop + sh + gap;
  if (g.visible(y, end - y)) {
    g.line(x, y, x + w, y);
    g.text('CANVAS LAB', x, textTop, 13, p.accent, 600, 'left', mono);
    g.heading(
      t('整页都是画布。', 'The whole page is a canvas.'),
      x,
      textTop + (mobile ? 41 : 59),
      mobile ? w : w * 0.5,
      mobile ? 30 : 43
    );
    g.text(
      t('旋转图形，或让整页散成指尖的粒子。', 'Turn the sculpture or stir the page into particles.'),
      x,
      textTop + (mobile ? 83 : 111),
      mobile ? 14 : 17,
      p.body,
      420,
      'left',
      sans,
      mobile ? w : w * 0.49
    );
    g.button(x, textTop + (mobile ? 117 : 152), 174, t('打开实验室', 'Open the lab'), () => lab.open());
    scene(g, right, artTop, sw, sh);
  }
  return end;
}

declare const SITE_MEDIA: Record<string, string>;
const fitOptions = [
  { value: 'cover', label: t('裁切', 'Cover') },
  { value: 'contain', label: t('适应', 'Fit') },
  { value: 'fill', label: t('拉伸', 'Fill') },
  { value: 'none', label: t('原图', '1:1') },
];
const rateOptions = [0.5, 1, 1.5, 2].map((n) => ({ value: String(n), label: n + '×' }));
let imageFit = 'cover', videoSpeed = '1';
let mediaPreview: { player: UI.Video; y: number; h: number } | undefined;
function pauseHiddenMedia() {
  if (!mediaPreview) return;
  const { player, y, h } = mediaPreview;
  const top = strip.localY(0);
  if (document.hidden || y + h <= top + (strip.header ? 65 : 0) || y >= top + innerHeight)
    player.pause();
}

// The detail page and the media gallery use the same live component and props.
function mediaPanel(g: Pen, d: Example, x: number, y: number, w: number, withTitle: boolean) {
  const image = d.key === 'Image';
  const props = { ...d.props, ...(image ? { fit: imageFit } : { playbackRate: Number(videoSpeed) }) };
  const width = Math.min(736, Math.floor(w - 40));
  const height = Math.round(width / 2.3);
  const head = withTitle ? 56 : 20;
  const size = head + height + 72;
  const left = x + (w - width) / 2;
  const top = y + head;
  const example = { ...d, props, w: width, h: height };
  if (g.visible(y, size)) {
    const { p } = g;
    const hot = withTitle && g.action(x + 14, y + 5, w - 28, 46, d.label + t('文档', 'Docs'), () =>
      go('components/' + d.key)
    );
    g.surface(x, y, w, size, 16, p.surface, hot ? p.accent : p.line, hot ? 2 : 0.75);
    if (withTitle) {
      const len = g.text(d.label, x + 21, y + 29, 17, hot ? p.accent : p.ink, 610);
      if (!en) g.text(d.key, x + 31 + len, y + 30, 13, p.muted, 450, 'left', mono);
      g.arrow(x + w - 29, y + 29, -Math.PI / 4, hot ? p.accent : p.muted, 6);
    }
    renderExample(g, example, left, top + height / 2, width);
    const controls = Math.min(324, width);
    const row = top + height + 16;
    if (width > controls + 115)
      g.text(image ? t('适配方式', 'Image fit') : t('播放速度', 'Speed'), left, row + 18, 14, p.body, 530);
    draw(UI.Segmented, 'media-' + d.key, {
      theme: tokens(p), options: image ? fitOptions : rateOptions,
      value: image ? imageFit : videoSpeed,
      onChange: (value: string) => {
        if (image) imageFit = value;
        else videoSpeed = value;
        request();
      },
    }, left + (width > controls + 115 ? width - controls : (width - controls) / 2), row, controls, 36);
  }
  return { bottom: y + size, example };
}

function renderExample(g: Pen, d: Example, x: number, y: number, w: number) {
  const { p } = g;
  const id = d.key,
    val = preview?.get(id) ?? values.get(id);
  const change = (v: unknown) => {
    values.set(id, v);
    request();
  };
  const props: Record<string, unknown> = { ...d.props, theme: tokens(p), onChange: change };
  if (d.initial !== null) props.value = val;
  if (id === 'NavigationBar') props.expanded = val !== d.initial;
  if (id === 'Button') {
    props.text = val ? (en ? 'Clicks · ' + val : '已点击 ' + val + ' 次') : t('点击试用', 'Click me');
    props.action = () => change(val + 1);
  }
  if (id === 'Collapse') props.open = val;
  if (en) props.locale = locale;
  if (id === 'Dropdown') props.onSelect = toast;
  if (id === 'ButtonGroup') props.onAction = toast;
  if (id === 'Dialog' || id === 'Popconfirm') props.onConfirm = () => toast(t('已确认', 'Confirmed'));
  const width = Math.min(d.w, w);
  const dx = x + (w - width) / 2;
  if (id === 'Container') {
    props.background = p.pale;
    props.renderContent = ({ x, y, width, height }: UI.Cell) => {
      useRenderNode(UI.Button, { key: 'action', width, height })({
        text: t('居中按钮', 'Centered button'),
        theme: tokens(p),
        action: () => toast(t('已点击子组件', 'Child button clicked')),
      }).paste({ x, y });
    };
  }
  if (id === 'Message') {
    draw(
      UI.Button,
      'demo-Message',
      {
        text: t('显示消息', 'Show message'),
        theme: tokens(p),
        action: () => UI.Message.show({ ...d.props, text: String(d.props.text), theme: tokens(p) }),
      },
      dx,
      y - d.h / 2,
      width,
      d.h
    );
    return;
  }
  if (d.group === 'media') {
    for (const name of ['src', 'poster']) {
      const path = props[name];
      if (typeof path === 'string') props[name] = SITE_MEDIA[path] ?? path;
    }
  }
  if (id === 'Image') props.background = p.soft;
  const node = draw(ctor(d), 'demo-' + id, props, dx, y - d.h / 2, width, d.h);
  if (node instanceof UI.Video) mediaPreview = { player: node, y: y - d.h / 2, h: d.h };
}
function item(g: Pen, d: Example, x: number, y: number, w: number, expanded = false, h = 177) {
  const { p } = g;
  if (!g.visible(y, h)) return;
  const hot = g.action(x + 14, y + 10, w - 28, 44, d.label + t('文档', 'Docs'), () =>
    go('components/' + d.key)
  );
  g.surface(x, y, w, h, 16, p.surface, hot ? p.accent : p.line, hot ? 2 : 0.75);
  const ink = hot ? p.accent : p.ink;
  const l = g.text(d.label, x + 23, y + 31, 16, ink, 610);
  if (!en) g.text(d.key, x + l + 33, y + 32, 12, p.muted, 450, 'left', mono);
  g.arrow(x + w - 30, y + 31, -Math.PI / 4, hot ? p.accent : p.muted, 6);
  renderExample(g, d, x + 21, y + (expanded ? 119 : 106 + (h - 177) / 2), w - 42);
  if (expanded && d.hint) g.text(d.hint, x + w / 2, y + 200, 13, p.muted, 450, 'center', sans, w - 30);
  if (d.key === 'Slider')
    g.text(String(values.get('Slider')) + '%', x + w - 28, y + 149, 12, p.muted, 500, 'right', mono);
}
function compareAdmin() {
  const base = location.protocol === 'file:' ? 'https://yamiyang.github.io/kinyo/' : location.href;
  const href = new URL('react/admin/', base);
  href.searchParams.set('lang', en ? 'en' : 'zh');
  external(href.href);
}
function compareReact() {
  const base = location.protocol === 'file:' ? 'https://yamiyang.github.io/kinyo/' : location.href;
  const href = new URL('react/', base);
  href.searchParams.set('compare', '1');
  href.searchParams.set('lang', en ? 'en' : 'zh');
  external(href.href);
}

class Cover extends Node<{ idx: number }> {
  render() {
    return ({ ctx: c }: Brush) => {
      const { width, height } = this.config;
      c.scale(this.PR, this.PR);
      poster(new Pen(c, palettes[1], { x: -1, y: -1 }, height), this.props.idx, 0, 0, width, height);
    };
  }
}
function spatialIntro(g: Pen, x: number, y: number, w: number) {
  const end = studio.paint(g, x, y, w, site.PR, stageLink, external);
  g.button(x, end + 12, 215, t('2D / 3D 性能对比', '2D / 3D benchmarks'), openBenchmarks, false);
  return end + 74;
}

function openBenchmarks() {
  go('home/performance');
}

function experimentIndex(g: Pen, x: number, y: number, w: number) {
  return experiments(g, x, y, w, () => lab.open(), [
    () => stageLink('three/fleet/'),
    () => stageLink('react/trends/'),
    compareAdmin,
    compareReact,
    openBenchmarks,
    () => {
      const path = location.protocol === 'file:' && !location.pathname.endsWith('/dist/index.html')
        ? 'dist/docs-preview/' : 'docs-preview/';
      location.assign(new URL(path + 'index.html?lang=' + (en ? 'en' : 'zh'), location.href));
    },
    () => stageLink('three/wind-town/'),
  ]);
}

function home(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const canvasOnly = route === '2d';
  if (canvasOnly) {
    y = canvasIntro(g, x, y, w, mobile, go, () => lab.open(), scene);
    g.line(x, y, x + w, y);
  } else y = intro(g, x, y, w, mobile, () => scrollTo(0, tableTop));

  const tableY = y + (mobile ? 24 : 36);
  const tableTop = tableY + strip.top - (mobile ? 65 : 78);
  if (jumpToBenchmark) {
    jumpToBenchmark = false;
    requestAnimationFrame(() => {
      if (route === 'home' && detail === 'performance') scrollTo(0, tableTop);
    });
  }
  const benchmarkEnd = canvasOnly
    ? gridComparison(g, x, tableY, w, () => stageLink('react/trends/'))
    : benchmarkCharts(g, x, tableY, w);
  if (canvasOnly) {
    g.button(x, benchmarkEnd, 215, t('2D / 3D 性能对比', '2D / 3D benchmarks'), openBenchmarks, false);
  }

  const { p } = g;
  const ty = benchmarkEnd + (canvasOnly ? 104 : 56);
  const motionLabel = t('组件交互', mobile && w < 305 ? 'Controls' : 'Try the controls');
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
    mobile ? w - 157 : 310
  );
  g.arrow(x + labelWidth + 14, ty, 0, p.accent, 6);
  const link = en ? 'All ' + demos.length + ' controls' : '全部 ' + demos.length + ' 个组件';
  const hot = g.action(x + w - 145, ty - 19, 145, 38, link, () => go('components'));
  if (hot) g.box(x + w - 145, ty - 19, 145, 38, 8, p.soft);
  g.text(link, x + w - 26, ty, 14, hot ? p.accent : p.body, 520, 'right', sans, Math.min(140, w - 158));
  g.arrow(x + w - 8, ty, 0, hot ? p.accent : p.body, 6);
  const top = ty + 42,
    gap = 18,
    cols = mobile ? 1 : 3,
    width = (w - gap * (cols - 1)) / cols;
  homeDemos.forEach((d, i) =>
    item(g, d, x + (i % cols) * (width + gap), top + Math.floor(i / cols) * 195, width)
  );
  const afterControls = top + 195 * Math.ceil(homeDemos.length / cols) + 30;
  const start = canvasOnly ? afterControls : nativeGuide.home(g, x, studioFeature(g, x, afterControls, w, mobile), w);
  g.line(x, start, x + w, start);
  g.heading(t('真实场景', 'In practice'), x, start + 53, w, mobile ? 23 : 30);
  const examples = [
    [
      t('用组件搭建千车场景', '1,000 cars from components'),
      t('4,000 个车轮独立转向，Kinyo 自动合批绘制。', '4,000 wheels steer independently. Kinyo batches the draws.'),
      t('进入车场', 'Explore 3D'),
      () => stageLink('three/fleet/'),
    ],
    [
      t('同一个管理端，两种渲染', 'One store, two renderers'),
      t('对比首屏和交互，React DOM 和纯 Kinyo 均已优化。', 'Compare optimized React DOM and Kinyo apps.'),
      t('管理端对比', 'Compare apps'),
      compareAdmin,
    ],
    [
      t('同一张网格，三种渲染', 'One grid, three renderers'),
      t('React DOM、React + Kinyo、纯 Kinyo。', 'React DOM, React + Kinyo and pure Kinyo.'),
      t('同屏对比', 'Compare live'),
      compareReact,
    ],
    [
      t('一张画布，十万行数据', '100,000 rows. One canvas.'),
      t('连续滚动，看看画布实际绘制了几行。', 'Scroll to see how many rows get painted.'),
      t('打开示例', 'Try the table'),
      () => go('examples/table'),
    ],
  ] as const;
  const columns = mobile ? 1 : canvasOnly ? 3 : 2;
  const span = (w - gap * (columns - 1)) / columns;
  const thumb = mobile ? 168 : 225;
  const height = thumb + (mobile ? 151 : 137);
  const leftPad = mobile ? 17 : 22;
  const featured = canvasOnly ? examples.slice(1) : examples;
  featured.forEach(([title, sub, label, run], idx) => {
    const posterId = canvasOnly ? idx + 1 : idx;
    const cx = x + (idx % columns) * (span + gap);
    const y = start + 96 + Math.floor(idx / columns) * (height + gap);
    if (!g.visible(y, height)) return;
    const hot = g.action(cx, y, span, height, label, run);
    g.c.save();
    g.surface(cx, y, span, height, 16, p.surface, hot ? p.accent : p.line, hot ? 2 : 1);
    g.box(cx + 0.5, y + 0.5, span - 1, height - 1, 16, '');
    g.c.clip();
    draw(Cover, 'scene-cover-' + posterId, { idx: posterId }, cx, y, Math.round(span), thumb);
    g.c.restore();

    const left = cx + leftPad,
      cap = y + thumb;
    g.heading(title, left, cap + 32, span - leftPad * 2, mobile ? 18 : 21);
    const lines = g.layout(sub, span - leftPad * 2, 21, mobile ? 13 : 15);
    lines.lines.forEach((line, j) => g.text(line.text, left, cap + 64 + 21 * j, mobile ? 13 : 15, p.body));
    const size = g.text(label, left, y + height - 28, 14, hot ? p.ink : p.accent, 590);
    g.arrow(left + size + 17, y + height - 28, -Math.PI / 4, hot ? p.ink : p.accent, 6);
  });
  return start + 96 + Math.ceil(featured.length / columns) * (height + gap) + (mobile ? 12 : 22);
}
function title(
  g: Pen,
  x: number,
  y: number,
  w: number,
  name: string,
  sub: string,
  mobile: boolean,
  reserve = 0
) {
  const size = mobile ? 33 : 44;
  const scale = reserve ? Math.min(1, (w - reserve) / g.width(name, size, 690)) : 1;
  g.text(name, x, y + 60, Math.floor(size * scale), g.p.ink, 690);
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
  choose: (n: number) => void,
  compact = false
) {
  const { p } = g;
  let dx = x;
  list.forEach((label, i) => {
    const w = g.width(label, 14, 530) + (compact ? 19 : 30);
    if (dx + w > x + width + 1) {
      dx = x;
      y += 44;
    }
    if (g.visible(y, 35)) {
      const hot = g.action(dx, y, w, 35, label, () => choose(i));
      g.face(dx, y, w, 35, label, hot, active === i ? 'ink' : 'secondary');
      g.text(label, dx + w / 2, y + 17.5, 14, active === i ? p.bg : p.body, 510, 'center');
    }
    dx += w + (compact ? 7 : 10);
  });
  return y + 56;
}
const snippetModes = ['tsx', 'ts', 'element'] as const;
let snippetIndex = 0;
function controlSource(g: Pen, x: number, y: number, w: number, example: Example) {
  const mode = snippetModes[snippetIndex];
  const top = chips(
    g,
    x,
    y,
    w,
    ['JSX', t('纯 TS', 'Plain TS'), 'Layer'],
    snippetIndex,
    (i) => {
      snippetIndex = i;
      request();
    },
    true
  );
  const file = mode === 'element' ? 'Layer · main.ts' : 'main.' + mode;
  return code(g, x, top - 6, w, snippet(example, mode, 'npm'), file) + 32;
}

function components(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const example = demos.find((d) => d.key === detail);
  const { p } = g;
  if (example) {
    let back = y + 44;
    const hot = g.action(x, back - 17, 130, 34, t('返回组件库', 'All controls'), () =>
      go(groupPath(example.group))
    );
    g.arrow(x + 8, back, Math.PI, hot ? p.accent : p.body);
    g.text(t('返回组件库', 'All controls'), x + 27, back, 14, hot ? p.accent : p.body);
    const index = t('分类索引', 'Directory');
    const indexHot = g.action(x + w - 100, back - 18, 100, 36, index, () => go('components/overview'));
    g.text(index, x + w - 21, back, 14, indexHot ? p.ink : p.accent, 570, 'right');
    g.arrow(x + w - 6, back, -Math.PI / 4, indexHot ? p.ink : p.accent, 5);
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
    if (example.group === 'media') {
      const demo = mediaPanel(g, example, x, back + 155, w, false);
      return controlSource(g, x, demo.bottom + 24, w, demo.example);
    }
    const extra = Math.max(0, example.h - 125);
    g.box(x, back + 155, w, 175 + extra, 15, p.surface, p.line);
    renderExample(g, example, x + 21, back + 242 + extra / 2, w - 42);
    return controlSource(g, x, back + 362 + extra, w, example);
  }
  const overview = detail === 'overview';
  const all = group ? catalog.find((section) => section.group === group)!.items : demos;
  const term = query.trim();
  const list = term ? all.filter((d) => matches(d, term)) : all;
  const yy = title(
    g,
    x,
    y,
    w,
    overview
      ? t('分类索引', 'Directory')
      : group === 'media'
      ? t('媒体组件', 'Media')
      : group
      ? sections[group]
      : t('组件库', 'Components'),
    overview
      ? t(
          groups.length + ' 个分类，' + demos.length + ' 个组件。点击名称查看用法。',
          demos.length + ' components in ' + groups.length + ' groups.'
        )
      : w < 400 && en
      ? 'Pick a title for sample code.'
      : group === 'media'
      ? t('切换图片适配方式，或点击画面播放视频。', 'Change image fit or play a video.')
      : group === 'canvas'
      ? t(
          '在画布上直接拖动、旋转或点按。点击名称查看源码示例。',
          'Drag, turn or tap a control. Open its title for code.'
        )
      : en
      ? 'Try ' + all.length + ' controls. Open a title for code.'
      : '试用 ' + all.length + ' 个组件，点击名称查看代码。',
    mobile,
    mobile ? 116 : 535
  );
  const toggle = overview ? t('交互预览', 'Previews') : t('分类索引', 'Directory');
  const tx = x + w - (mobile ? 103 : 391),
    ty = y + (mobile ? 40 : 48);
  const tw = mobile ? 103 : 117;
  if (g.visible(ty, 42)) {
    const hot = g.action(tx, ty, tw, 42, toggle, () => go(overview ? 'components' : 'components/overview'));
    g.face(tx, ty, tw, 42, toggle, hot, 'secondary');
    const ink = hot ? p.accent : p.ink;
    for (let i = 0; i < 3; i++) {
      const u = tx + (mobile ? 13 : 19),
        v = ty + 16 + i * 5;
      g.circle(u, v, 1.3, ink);
      g.line(u + 4, v, u + 14, v, ink, 1.45);
    }
    g.text(toggle, tx + tw / 2 + 11, ty + 21, 14, ink, 560, 'center');
  }
  const sy = mobile ? yy - 18 : y + 48,
    threeWidth = mobile ? 93 : 113,
    sw = mobile ? w - threeWidth - 10 : 260,
    threeX = mobile ? x + w - threeWidth : tx - threeWidth - 14;
  if (g.visible(sy, 43)) {
    const label = t('3D 组件', '3D Kit');
    const hot = g.action(threeX, sy, threeWidth, 42, label, () => stageLink('three/components/'));
    const color = g.face(threeX, sy, threeWidth, 42, label, hot, 'primary');
    g.text(label, threeX + threeWidth / 2 - 10, sy + 21, 14, color, 580, 'center');
    g.arrow(threeX + threeWidth - (mobile ? 16 : 22), sy + 21, -Math.PI / 4, color, 5);
  }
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
      mobile ? x : x + w - sw,
      sy,
      sw,
      43
    );
  const top = mobile ? sy + 60 : yy - 10;
  const start = overview
    ? top
    : chips(
        g,
        x,
        top,
        w,
        categories,
        group ? groups.indexOf(group) + 1 : 0,
        (i) => go(groupPath(groups[i - 1] ?? '')),
        mobile || w < 1040
      );
  if (group === 'canvas' && !motionPreference.matches && !mobile) {
    const replay = t('重播动效', 'Replay motion');
    const hot = g.action(x + w - 155, start - 56, 155, 35, replay, playPreview);
    g.text('↻  ' + replay, x + w - 4, start - 38, 14, hot ? p.accent : p.body, 550, 'right');
  }
  const follow = (path: string) => path === 'three/components/' ? stageLink(path) : go(path);
  if (overview && list.length) {
    const bottom = directory(g, x, start, w, list, go);
    return companionLinks(g, x, bottom + 12, w, follow, query) + 36;
  }
  if (!list.length && term) {
    const bottom = companionLinks(g, x, start, w, follow, query);
    if (bottom > start) return bottom + 36;
  }
  if (!list.length) {
    g.text(t('没有匹配的组件', 'No matching components'), x + w / 2, start + 80, 17, p.muted, 500, 'center');
    g.button(
      x + w / 2 - 70,
      start + 120,
      140,
      t('重置筛选', 'Reset filters'),
      () => go(overview ? 'components/overview' : 'components'),
      false
    );
    return start + 258;
  }
  let bottom = start;
  if (!group && !term) {
    for (const section of catalog) {
      if (bottom > start) bottom += 14;
      const heading = sections[section.group];
      if (g.visible(bottom, 48)) {
        const len = g.text(heading, x, bottom + 19, mobile ? 19 : 22, p.ink, 650);
        g.text(
          String(section.items.length).padStart(2, '0'),
          x + len + 12,
          bottom + 20,
          14,
          p.accent,
          520,
          'left',
          mono
        );
      }
      bottom = gallery(g, x, bottom + 52, w, section.group, section.items);
    }
  } else {
    // Search stays compact even when several groups each have only one match.
    bottom = gallery(g, x, bottom, w, group, list);
    if (!group && term) bottom = companionLinks(g, x, bottom, w, follow, term);
  }
  return bottom + 35;
}

function gallery(g: Pen, x: number, y: number, w: number, category: Group | '', list: Example[]) {
  const gap = 18;
  if (category === 'media') {
    const sideBySide = w >= 720 && list.length > 1;
    const span = sideBySide ? (w - gap) / 2 : w;
    let next = y;
    for (const [i, d] of list.entries()) {
      const cx = sideBySide ? x + i * (span + gap) : x;
      next = mediaPanel(g, d, cx, sideBySide ? y : next, span, true).bottom + gap;
    }
    return next;
  }
  // Row heights depend only on the catalog. Do not mount controls outside the visible strip.
  const cols = w > 970 ? 3 : w > 600 ? 2 : 1;
  const expanded = category === 'canvas';
  for (let i = 0; i < list.length; ) {
    const remaining = list.length - i;
    // Finish four cards as two pairs instead of leaving one card on a row by itself.
    const count = category && cols === 3 && remaining === 4 ? 2 : Math.min(remaining, cols);
    const span = category ? count : cols;
    const width = (w - (span - 1) * gap) / span;
    let height = expanded ? 226 : 177;
    for (let j = i; j < i + count; j++) {
      if (list[j].h > 120) height = Math.max(height, list[j].h + 78);
    }
    if (g.visible(y, height)) {
      for (let j = 0; j < count; j++) item(g, list[i + j], x + j * (width + gap), y, width, expanded, height);
    }
    y += height + gap;
    i += count;
  }
  return y;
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
    g.icon('copy', x + w - 72, y + 26, hot ? '#9cb0ff' : '#f5f4ec', 16);
    g.text(t('复制', 'Copy'), x + w - 52, y + 26, 13, hot ? '#9cb0ff' : '#f5f4ec');
    g.line(x, y + 52, x + w, y + 52, '#3e403b');
  }
  const spans = codeSpans(source, language);
  const left = x + 21;
  for (const line of g.visibleLines(block, y + 78)) {
    const color = codeFill(g.c, line, left, spans);
    g.text(line.text, left, y + 78 + line.y, size, color, 420, 'left', mono, w - 40, 'code');
  }
  return y + h;
}
declare const REACT_SOURCE: string;
declare const TEXT_SOURCE: string;
declare const TABLE_SOURCE: string;
declare const MOTMOT_VERSION: string;
declare const LESSON_SOURCE: Record<string, string>;
const nativeGuide = new NativeGuide(request, go, code);
let contentsOpen = false;
const chapters = [
  ...nativeChapters,
  [
    t("入门配置", "Project setup"),
    "setup",
    t("运行第一个组件", "Run your first component"),
    t("在 Vite 的 TypeScript 项目中安装 @kinyo/ui，或使用官网起步包。", "Install @kinyo/ui in a TypeScript Vite project or download the starter."),
    t("在 tsconfig 设置 jsx 为 react-jsx，jsxImportSource 为 @kinyo/ui。HTML 只需加载入口脚本，createApp() 会创建并挂载全屏画布，自动同步视口和像素比。嵌入现有页面时，可以传入自己的 canvas。", "Set jsx to react-jsx and jsxImportSource to @kinyo/ui in tsconfig. Load your entry script from HTML. createApp() mounts a fullscreen canvas and tracks viewport size and pixel density. Pass an existing canvas to embed Kinyo in a page."),
    LESSON_SOURCE["greeting.tsx"],
    "greeting.tsx",
  ],
  [
    t("响应式状态", "Reactive state"),
    "state",
    t("一份状态，多个读者", "One signal, multiple readers"),
    t("setup 每个组件实例执行一次，返回的函数在依赖变化时更新。", "Setup runs once per instance. The returned function updates when its dependencies change."),
    t("用 signal 保存可变状态，用 computed 派生数据。只有读取信号的组件或画笔会订阅它。可以在事件里合并多次写入。列表稳定的 key 会让状态跟随对应项。", "Store mutable state in a signal and derive values with computed. Components and painters subscribe when they read signals. Writes from an event can share a frame. Use stable keys to keep state with the right item."),
    LESSON_SOURCE["settings.tsx"],
    "settings.tsx",
  ],
  [
    t("布局和样式", "Layout and styles"),
    "styles",
    t("用布局组件组织界面", "Compose layouts"),
    t("用 Row、Column 和 Grid 确定排列方向，再用 width、height、gap、flex 设置尺寸和间距。", "Choose Row, Column or Grid. Size and space children with width, height, gap and flex."),
    t("className 使用 Kinyo 的类 Tailwind 工具类，无需 CSS 或 Tailwind 构建步骤。例如 p-4 表示 16 个逻辑像素的内边距，hover: 调整支持的视觉样式，md: 按应用宽度生效。style() 可将工具类解析成独立的样式对象。", "Kinyo resolves Tailwind-style className utilities without CSS or a Tailwind build step. For example, p-4 adds 16 logical pixels of padding. Use hover: for supported visual changes, md: for app-width breakpoints and style() to resolve a standalone style object."),
    LESSON_SOURCE["settings.tsx"],
    "settings.tsx",
  ],
  [
    t("事件与焦点", "Events and focus"),
    "events",
    t("让输入设备共享一套操作", "Share actions across input devices"),
    t("Button 的 onClick 支持点击及键盘激活。复杂内容可以放在 Pressable 中，并提供 label。", "Button onClick handles clicks and keyboard activation. Use a labelled Pressable for richer content."),
    t("将 onHoverChange 放在包含工具栏的父 View 上，跨子节点移动时保持显示。可在 View 的 onClick 读取 pointerType 处理触屏。用 stopPropagation 停止冒泡。编辑器使用 onChange 回填受控值，输入法由组件处理。", "Set onHoverChange on the parent View to keep actions visible across descendants. Read pointerType in a View onClick for touch. Use stopPropagation to stop bubbling. Feed editor onChange values back to the component. Kinyo handles IME."),
    LESSON_SOURCE["settings.tsx"],
    "settings.tsx",
  ],
  [
    t("独立图层", "Custom layers"),
    "layers",
    t("给自绘控件独立状态", "Give a drawing its own state"),
    t("用 component(setup) 组合界面，用 component('canvas', setup) 绘制图表和插画。", "Use component(setup) to compose UI and component('canvas', setup) to draw charts or graphics."),
    t("用 component('layer', setup, options) 定义带独立缓存与交互的控件。在绘制函数内读信号。onMount 申请资源，beforePaint 同步外部资源，onCleanup 释放资源。屏外裁剪可保留已挂载状态。", "Use component('layer', setup, options) for an independently cached, interactive control. Read signals in the painter. Acquire resources in onMount, sync them in beforePaint and release them in onCleanup. Clipping can retain mounted state."),
    LESSON_SOURCE["swatch.tsx"],
    "swatch.tsx",
  ],
  [
    t('首屏缓存', 'First-frame cache'),
    'frames',
    t('让目标页先出图，再接管交互', 'Show the destination while its controls commit'),
    t('在 createApp 中传入 frameCache 和专用叠层 canvas。先调用 prepare 生成静态首屏，再调用 render 挂载目标组件。', 'Enable frameCache with a dedicated overlay canvas in createApp. Call prepare for the static first frame and render to mount the destination components.'),
    t('预览用普通函数组合 View、Column、Text 或 RichText。真实组件只在 render 时挂载。先在空闲时准备，滚动或离开链接时用 AbortSignal 取消。实验中出图更早，真实交互仍有提交成本。', 'Compose the preview with plain helpers and View, Column, Text, or RichText. Mount live components through render. Prepare during idle time and cancel with an AbortSignal on scroll or link exit. The first frame can appear sooner while the interactive commit still has its cost.'),
    LESSON_SOURCE['frame-cache.tsx'],
    'frame-cache.tsx',
  ],
  [
    t("与 AI 协作", "Work with AI"),
    "skill",
    t("用 Kinyo Skill 写应用", "Build with the Kinyo Skill"),
    t("起步包里自带 $kinyo。已有项目可把 Skill 解压到项目根目录的 .agents/skills。", "The starter bundles $kinyo. For an existing project, extract the skill into .agents/skills at the project root."),
    t("让 AI 用公开 API 加两个独立计数器。请求它在点击、键盘激活和卸载时分别验证行为。用 await app.flush() 等待待绘制帧后再截取画布。", "Ask your agent to add two independent counters using the public API. Verify click, keyboard activation and unmount. Await app.flush() before capturing canvas pixels."),
    LESSON_SOURCE["settings.tsx"],
    "settings.tsx",
  ],
  [
    t("迁移指南", "Migration"),
    "migration",
    t("切换到 @kinyo/ui", "Switch to @kinyo/ui"),
    t("升级安装包与 JSX 运行时，然后把组件工厂换成 component。", "Update the package and JSX runtime, then switch the component factory to component."),
    t("默认从 @kinyo/ui 导入组件和 createApp。手动绘制使用 @kinyo/ui/core，自绘图层构造器在 @kinyo/ui/layers。@kinyo/ui/layout、@kinyo/ui/text 和 @kinyo/ui/table 提供算法与表格入口。", "Import components and createApp from @kinyo/ui. Use @kinyo/ui/core for manual drawing and @kinyo/ui/layers for surface constructors. Use the layout, text and table subpaths for those facilities."),
    LESSON_SOURCE["greeting.tsx"],
    "greeting.tsx",
  ],
  [t('积木缓存实验', 'Block caching'), 'blocks'],
  [
    t('组件嵌套', 'Compose components'),
    'compose',
    t('两份独立的绘制图层', 'Two independent drawing layers'),
    t('把自绘图层和普通 UI 放进同一棵树。', 'Place drawing layers and regular UI in one tree.'),
    t(
      '这个 Row 包含两个 Dot。它们各自接收当前颜色并拥有独立的图层。为同级子组件提供稳定的 key，重排时仍可复用原来的图层。',
      'The Row holds two Dot components. Each receives its own color and owns an independent layer. Give siblings stable keys so their layers can survive a reorder.'
    ),
    LESSON_SOURCE['compose.tsx'],
    'compose.tsx',
  ],
  [
    t('组件动画', 'Animate components'),
    'motion',
    t('让画笔按帧更新', 'Animate a painter'),
    t('让画笔读取动画信号。', 'Read the animation signal from the painter.'),
    t(
      '在 onMount 启动动画，把停止函数交给 Kinyo。画笔读取 radius，改值只触发绘制。在启用减少动态效果的设备上保持固定半径。',
      'Start the animation in onMount and return its cancellation callback. The painter reads radius and updates without rerunning component layout. Keep the radius constant when reduced motion is active.'
    ),
    LESSON_SOURCE['motion.tsx'],
    'motion.tsx',
  ],
  [
    t('安装生态包', 'Install packages'),
    'ecosystem',
    t('安装 @kinyo/ui', 'Install @kinyo/ui'),
    t('从 npm 安装框架，使用 TypeScript 或原生 JSX。', 'Install the framework from npm and use TypeScript or native JSX.'),
    t(
      '从 npm 安装原生框架、控件、排版、布局和表格。要直接运行示例，可以下载互动教程的入门项目。',
      'The npm package includes the native framework, controls, typography, layout and the virtual grid. Download the tutorial starter to run an example.'
    ),
    `npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${MOTMOT_VERSION}.tgz`,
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
      '点击文字，再切换栏宽。Kinyo Text 用同一份排版结果绘制文字、查找点击的字符和定位光标。运行示例前，在页面里添加一个 canvas 元素。',
      'Click a character and change the line width. Kinyo Text uses the same lines for drawing, hit testing and caret placement. Add a canvas element to try the code below.'
    ),
    TEXT_SOURCE.trim(),
  ],
  [
    t('表单交互', 'Forms'),
    'form',
    t('受控输入框', 'Controlled input'),
    t('用 onChange 将编辑结果写回 value。', 'Write edits back to value in onChange.'),
    t(
      '把这段代码放进入门项目的 main.tsx，用 npm run dev 启动。输入后，第二行同步显示可选择的文字。ref 负责聚焦，透明输入通道负责输入法和粘贴，Kinyo 在画布上绘制文字和光标。',
      'Replace main.tsx in the starter and run npm run dev. A second line echoes selectable text. The ref focuses the input. A transparent textarea handles composition and paste while Kinyo draws the text and caret.'
    ),
    LESSON_SOURCE['editor.tsx'],
    'main.tsx',
  ],
  [
    t('语义与操作', 'Semantics'),
    'semantics',
    t('让 AI 读懂并操作画布', 'Read and operate a Canvas UI'),
    t(
      '试试不看截图，从这里打开互动教程。',
      'Open the tutorial from this page without a screenshot.'
    ),
    t(
      '读屏器和浏览器自动化工具可以按角色与名称找到按钮。也可以在本页顶部打开浏览器控制台，运行下面的代码。它读取当前视口，列出可用操作，再按 ID 激活「互动教程」。',
      'Screen readers and browser automation can locate controls by role and name. At the top of this page, run the snippet in the browser console to list available actions and open Tutorial by ID.'
    ),
    `const canvas = document.querySelector('canvas[data-motmot-semantics]')
const api = canvas.motmotSemantics
const view = api.snapshot()
console.table(view.items.filter(item => item.actions.length))
const target = view.items.find(item =>
  item.role === 'button' && item.name === '${t('互动教程', 'Tutorial')}' &&
  item.actions.includes('press')
)
if (target) {
  console.log(api.perform({
    version: view.version, id: target.id, action: 'press'
  }))
}`,
    'Console',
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
      'The homepage stack, entrance and particle field use WorkerBridge for offscreen layers. The main thread handles input and composition. Pause the stack to compare the same frame.'
    ),
    `import { WorkerBridge } from '@kinyo/ui/core';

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
      '在 motmot 根目录运行下列命令。尺寸变化或任一 RGBA 通道变化都会导致失败。查看 test/visual/results 下的差异图后，再决定是否更新指定基准。',
      'Run the commands below in motmot. A change to dimensions or any RGBA channel fails the test. Review the expected, actual and diff images under test/visual/results before updating a baseline.'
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
    VERSION,
    t('当前为 npm 开发预览版。', 'Development preview. Install from npm with the next tag.'),
    t(
      '从 @kinyo/ui 导入 component 和 signal。用 component(setup) 组合界面，用 component("canvas", setup) 绘图。原生 JSX 和纯 TypeScript 可在同一棵树里混用。需要独立缓存和交互的自绘组件，用 component("layer", setup, options)。',
      'Import component and signal from @kinyo/ui. Compose nodes with component(setup) and draw with component("canvas", setup). Native JSX and plain TypeScript share one tree. Use component("layer", setup, options) for interactive graphics with their own cache.'
    ),
    LESSON_SOURCE['main.ts'],
    'main.ts',
  ],
];
const guideGroups = docsDirectory.map(({ title, entries }) => [title, entries.map(({ path }) => path)] as const);
const guides = guideGroups.flatMap(([, paths]) =>
  paths.map((path) => chapters.find((row) => row[1] === path)!)
);

function docs(g: Pen, x: number, y: number, w: number, mobile: boolean) {
  const i = Math.max(
    0,
    guides.findIndex((v) => v[1] === detail)
  );
  const section = guides[i],
    p = g.p;
  let top = y + 56;
  let menuEnd = top;
  if (mobile) {
    const label = contentsOpen ? t('收起目录', 'Close menu') : t('章节目录', 'Contents');
    const link = guides[0][0];
    g.action(x, y + 12, 102, 42, link, () => go('docs/start'));
    g.text(link, x, y + 33, 15, p.accent, 570);
    if (i && w > 350)
      g.text(
        ' /  ' + section[0],
        x + g.width(link, 15, 570) + 4,
        y + 33,
        14,
        p.muted,
        450,
        'left',
        sans,
        w - 205
      );
    const hot = g.action(x + w - 112, y + 12, 112, 42, label, () => {
      contentsOpen = !contentsOpen;
      request();
    });
    g.text(label, x + w - 24, y + 33, 14, hot ? p.accent : p.ink, 560, 'right');
    g.icon(contentsOpen ? 'close' : 'menu', x + w - 8, y + 33, p.ink, 16);
    g.line(x, y + 62, x + w, y + 62);
    top = y + 91;
    if (contentsOpen) {
      for (const [name, paths] of guideGroups) {
        g.text(name, x, top, 13, p.muted, 560);
        top =
          chips(
            g,
            x,
            top + 20,
            w,
            paths.map((path) => chapters.find((c) => c[1] === path)![0]),
            paths.findIndex((path) => path === section[1]),
            (n) => go('docs/' + paths[n]),
            true
          ) + 12;
      }
    }
  } else {
    let sy = top - 4;
    for (const [group, paths] of guideGroups) {
      g.text(group, x + 14, sy, 13, p.muted, 600);
      sy += 20;
      for (const target of paths) {
        const name = chapters.find((c) => c[1] === target)![0];
        const active = target === section[1];
        if (g.visible(sy, 38)) {
          const hot = g.action(x, sy, 190, 38, name, () => go('docs/' + target));
          if (active || hot) g.box(x, sy, 190, 38, 9, active ? p.pale : p.soft);
          g.text(name, x + 14, sy + 19, 15, active ? p.accent : p.body, active ? 610 : 450);
        }
        sy += 40;
      }
      sy += 29;
    }
    menuEnd = sy;
    x += 236;
    w -= 236;
  }
  let end: number;
  if (nativeChapters.some((ch) => ch[1] === section[1])) {
    end = nativeGuide.paint(g, x, top + 8, w, section[1]);
  } else if (section[1] === 'blocks') {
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
      ['Codex Skill', repo + '/tree/master/.agents/skills/kinyo'],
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
    if (section[1] === 'frames') {
      end = guideText(
        g,
        t(
          '把两个 canvas 叠放在同一个容器里。预算以字节计，默认 24 MiB。超预算会优先回收最久未用的位图，设为 0 时走正常渲染。宽高、DPR 和字体变化会使缓存失效。内容或主题版本改变时换 key，或调用 clear()。',
          'Stack the canvases in one container. The budget is in bytes and defaults to 24 MiB. The cache evicts least-recently-used frames. Use zero for normal rendering. Size, DPR, and font changes invalidate the cache. Change the key or call clear() after a content or theme revision.'
        ),
        x,
        end + 24,
        w
      );
      end = code(g, x, end + 20, w, `<button id="prepare">Prepare the guide</button>
<button id="open">Open the guide</button>
<div style="position: relative; width:480px; height:220px">
  <canvas id="reading" style="display:block"></canvas>
  <canvas id="preview" hidden
    style="position:absolute; inset:0; width:100%; height:100%"></canvas>
</div>`, 'HTML');
    }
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
          '先暂停，选 2,400 格，每步只改 1 格。关闭纯 Kinyo 的直绘，单步一次，需要贴回所在行的 60 个格子，再合成 40 行。打开直绘再试一次。Kinyo 确认这个格子在各级父层都没被挡住，就直接贴到根画布。中间缓存等下一次读取或合成时再刷新。',
          'Pause, choose 2,400 tiles and step one tile at a time. With Direct off, Pure Kinyo copies 60 tiles into a row and 40 rows onto the stage. Turn Direct on and step again. Kinyo checks for occlusion at every level and copies the exposed tile straight to the root. Intermediate caches refresh on the next read or composition.'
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
      g.heading(t('1   运行源码示例', '1   Run the source example'), x, end + 44, w, 20);
      end = guideText(
        g,
        t(
          '这个 Vite 插件示例使用仓库中的 React 19.3 和本地生态包。用 Node.js 22.12 或更高的 22.x 版本，在递归克隆的仓库中运行以下命令。',
          'This Vite plugin example uses the checkout’s React 19.3 and local ecosystem packages. Use Node 22.12 or later in the 22.x series and run these commands in a recursive checkout.'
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
        'npm run setup\nnpm run dev --prefix examples/react',
        'Shell'
      );
      g.heading(t('2   启用转换插件', '2   Enable JSX conversion'), x, end + 44, w, 20);
      end = guideText(
        g,
        t(
          '把 kinyoPlugin() 放在 react() 前面。链接本地包时，让 React 和 React DOM 解析到同一份依赖。',
          'Place kinyoPlugin() before react(). Deduplicate React and React DOM when linking local packages.'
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
import kinyoPlugin from 'vite-plugin-motmot';

export default defineConfig({
  plugins: [kinyoPlugin(), react()],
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
      end = code(g, x, end + 26, w, '/// <reference types="vite-plugin-motmot/client" />', 'vite-env.d.ts');
    }
    if (section[1] === 'text') end = typography(g, x, end + 30, w, request);
    end = code(g, x, end + 36, w, section[5], section[6]);
    if (section[1] === 'setup') {
      end = code(
        g, x, end + 24, w,
        `npm create vite@latest kinyo-app -- --template vanilla-ts\ncd kinyo-app\nnpm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${MOTMOT_VERSION}.tgz\nnpm run dev`,
        'Terminal'
      );
      end = code(g, x, end + 24, w, JSON.stringify({
        compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@kinyo/ui' },
      }, null, 2), 'tsconfig.json');
      g.button(x, end + 20, 190, t('下载起步项目', 'Download starter'), () => external('kinyo-starter.zip'));
      end += 74;
    }
    if (section[1] === 'skill' || section[1] === 'migration') {
      const skill = section[1] === 'skill';
      const href = skill ? 'kinyo-skill.zip' : 'https://github.com/yamiyang/kinyo-ui/blob/master/docs/migration.zh.md';
      const label = skill ? t('下载 Kinyo Skill', 'Download Kinyo Skill') : t('查看迁移对照表', 'Read migration table');
      g.button(x, end + 20, 220, label, () => external(href));
      end += 74;
    }
    const note = (heading: string, text: string) => {
      g.heading(heading, x, end + 45, w, 19);
      end = guideText(g, text, x, end + 82, w);
    };
    if (section[1] === 'setup') {
      note(
        t('挂载到指定画布', 'Mount into a specific canvas'),
        t(
          '在 HTML 中添加一个有 ID 的 canvas，再把元素传入 createApp(canvas, options)。width 和 height 是布局用的逻辑像素。pixelRatio 可以指定绘制密度，省略时使用设备的 DPR。例如 640 × 360 在 DPR 2 下会使用 1,280 × 720 的绘图缓冲区。',
          'Add a canvas with an ID, then pass that element to createApp(canvas, options). Width and height are logical layout pixels. Set pixelRatio to override the device DPR. A 640 × 360 canvas uses a 1,280 × 720 backing buffer at DPR 2.'
        )
      );
      end = code(g, x, end + 24, w, '<canvas id="preview"></canvas>', 'HTML');
      end = code(g, x, end + 24, w, LESSON_SOURCE['embedded-canvas.tsx'], 'main.tsx');
      note(
        t('让画布跟随容器', 'Follow the container'),
        t(
          '在 CSS 中给 canvas 设置宽和高，再开启 autoResize。Kinyo 会跟踪实际尺寸和 DPR，容器变化后重新布局。固定尺寸模式中，可用 app.resize(800, 450) 手动改尺寸。app.unmount() 会释放应用，但保留你提供的 canvas。',
          'Set both canvas dimensions in CSS and enable autoResize. Kinyo follows the laid-out size and DPR. With fixed sizing, call app.resize(800, 450) to resize by hand. app.unmount() disposes the app and leaves your canvas in place.'
        )
      );
      end = code(g, x, end + 24, w, '<canvas id="preview" style="display:block;width:100%;height:320px"></canvas>', 'HTML');
      end = code(g, x, end + 24, w, LESSON_SOURCE['responsive-canvas.tsx'], 'main.tsx');
    }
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
        `import { Element, Mot, type Brush } from '@kinyo/ui/core';

class Tile extends Element<{ color: string }> {
  render() {
    return ({ circleRect }: Brush) => {
      circleRect([8, 8, 48, 48, 8], { fillStyle: this.props.color });
    };
  }
}

new Mot([new Tile({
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
          '在已有 React 应用中，从 @kinyo/ui/react 导入 createRoot、View、Text、Button 或 Input，直接渲染到 canvas。上面的 Worker 和 Context 示例来自仓库里的 Vite 插件示例。',
          'In a React app, import createRoot, View, Text, Button or Input from @kinyo/ui/react and render into a canvas. The worker and context examples above belong to the Vite plugin demo in the repository.'
        )
      );
      note(
        t('迁移已有 JSX', 'Migrating existing JSX'),
        t(
          '插件只处理开头带 /* @motmot */ 的文件。有 Canvas 时，只转换其内部的 div、span、p、button 和受控文本输入框。没有 Canvas 时，整个标记文件被视作画布子组件。支持内联样式、单行 Flex 容器和嵌套布局。依赖外部 CSS、DOM 引用或原生事件的部分请留在画布外。',
          'Only files marked /* @motmot */ opt in. Within Canvas, the plugin maps div, span, p, button and controlled text inputs. A marked file with no Canvas is a dedicated Canvas component. Use inline styles and nested single-line flex boxes. Keep DOM refs, browser events and stylesheet-driven content outside.'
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
          '同屏页显示响应时间。先固定每步更新 24 格，在 240 格和 2,400 格之间切换。再把大网格改成每步更新 240 格，对比相同的 10% 更新比例。要看主线程耗时，在 motmot 根目录运行下方命令。每种模式使用独立页面，主线程计时不含 Worker 开销。',
          'The live view measures response time. Change 24 tiles per step and switch between 240 and 2,400 tiles. Then change 240 tiles on the larger grid to compare both at 10%. Run the command below from the motmot root to measure main-thread work on separate pages. These times exclude worker work.'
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
        t('接入已有项目', 'Add Kinyo to your app'),
        t(
          '在应用目录中执行下面的命令。预览包已包含虚拟表格。',
          'Run the command below from your application directory. The preview includes the virtual grid.'
        )
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        `npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${MOTMOT_VERSION}.tgz`,
        'Shell'
      );
      note(
        t('从一个入口使用控件、布局和排版', 'Controls, layout and typography in one import'),
        t(
          '@kinyo/ui/controls 同时导出画布控件、布局和排版。也可以从 @kinyo/ui/layout 或 @kinyo/ui/text 分别导入。',
          '@kinyo/ui/controls exports Canvas controls, layout and typography. Use @kinyo/ui/layout or @kinyo/ui/text for individual entry points.'
        )
      );
      end = code(g, x, end + 28, w,
        "import { Button, layout, layoutText, type LayoutNode, type TextLine } from '@kinyo/ui/controls'",
        'TypeScript'
      );
      note(
        t('配置原生 JSX', 'Configure native JSX'),
        t(
          '在 tsconfig.json 合并下面的选项。只在个别 TSX 文件中启用时，可在文件顶部指定 /** @jsxImportSource @kinyo/ui */。纯 TS 不需要 JSX 配置。加载互动教程的入口脚本即可，createApp() 会创建画布。',
          'Merge these options into tsconfig.json. For a single TSX file, set /** @jsxImportSource @kinyo/ui */ at the top. Plain TypeScript needs no JSX configuration. Load the tutorial entry script and let createApp() mount the canvas.'
        )
      );
      end = code(
        g,
        x,
        end + 28,
        w,
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2020',
              module: 'ESNext',
              moduleResolution: 'bundler',
              jsx: 'react-jsx',
              jsxImportSource: '@kinyo/ui',
              strict: true,
            },
          },
          null,
          2
        ),
        'tsconfig.json'
      );
      note(
        t('添加虚拟表格', 'Add the virtual grid'),
        t('从同一个 npm 包的 table 入口导入虚拟表格。', 'Import the virtual grid from the same npm package.')
      );
      end = code(g, x, end + 28, w, "import { TableElement } from '@kinyo/ui/table'", 'TypeScript');
      note(
        t('联调与验证', 'Verify changes'),
        t(
          '打开 site/index.html 浏览官网，或用 lab/index.html 试用库存表格。修改组件后运行 npm run build --prefix packages/motmot-ui，表格则替换为 packages/motmot-table。再运行 npm run verify 检查交互与像素。',
          'Open site/index.html for the site or lab/index.html for inventory. Rebuild an edited package with npm run build --prefix packages/motmot-ui or substitute packages/motmot-table. Run npm run verify to check interactions and pixels.'
        )
      );
    } else if (section[1] === 'semantics') {
      note(
        t('每一步都验证结果', 'Check the result after each step'),
        t(
          '等待教程标题出现，再读取新快照，找到「纯 TS」并执行 press。看到 plain.ts 后再点「复制代码」。ok 只说明动作已分发。遇到 stale 时重新读取并核对目标。按钮重名时按 ID 区分。',
          'Wait for the tutorial heading, read a fresh snapshot and press Plain TS. Look for plain.ts before pressing Copy code. An ok result confirms dispatch only. If the version is stale, read again and verify the target. Use IDs to distinguish duplicate names.'
        )
      );
      note(
        t('可用操作', 'Available actions'),
        t(
          '只使用目标 actions 列出的操作。press 激活控件，focus 聚焦输入框后可使用浏览器的键盘输入。scroll 附带 deltaY，按逻辑像素滚动。屏幕外的内容进入视口后再读取。',
          'Use only actions listed by the target. Use press to activate a control, focus before typing with the browser keyboard, or scroll with a deltaY in logical pixels. Read newly visible content after scrolling.'
        )
      );
      note(
        t('为自己的应用提供语义', 'Describe your own app'),
        t(
          'Kinyo 自动识别普通文字、按钮和输入框。给自定义画笔设置 semantics，指定 role、name 和 onPress。用 semantics={{ private: true }} 排除整棵敏感子树。输入框的值不会自动公开，但如果把用户输入显示在普通文字里，也要标记这段文字。',
          'Kinyo recognizes text, buttons and inputs. Give a custom painter a semantics prop with role, name and onPress. Use semantics={{ private: true }} to omit a sensitive subtree. Input values are omitted automatically. Protect any separate text that echoes private input, too.'
        )
      );
    } else if (section[1] === 'form') {
      note(
        t('使用官网样式', 'Match the site controls'),
        t(
          "在组件属性中加入 theme: { appearance: 'web' }，即可使用官网的焦点环、下拉菜单投影和按压反馈。省略 appearance 时沿用默认样式。",
          "Pass theme: { appearance: 'web' } to use the site's focus rings, menu shadows and press feedback. Omit appearance to keep the default style."
        )
      );
      note(
        t('焦点与输入', 'Focus and input'),
        t(
          'Tab 切换画布内的控件，方向键选择，回车确认，Esc 关闭浮层。原生应用卸载时调用 app.unmount()。普通输入框自动公开名称和聚焦动作。密码框不进入语义树。',
          'Tab moves focus, arrows select, Enter confirms and Escape closes overlays. Call app.unmount() when disposing the native application. Inputs expose their name and focus action. Password fields are omitted from the semantic tree.'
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
  return Math.max(menuEnd, end + 120);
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
            localStorage.setItem('motmot-profile', JSON.stringify({ identity, occupation, enabled }));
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
    const base = sy + 464;
    g.heading(t('原生应用示例', 'Native examples'), x, base, w, 22);
    const stack = w < 460;
    const size = stack ? w : Math.min(240, (w - 14) / 2);
    g.button(x, base + 30, size, t('曲线编辑器 · JSX', 'Curve editor · JSX'), () => exampleLink('curves'));
    g.button(
      stack ? x : x + size + 14,
      base + (stack ? 92 : 30),
      size,
      t('会话界面 · TS', 'Chat · TypeScript'),
      () => exampleLink('chat'),
      false
    );
    return base + (stack ? 185 : 122);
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
    for (let i = start; i < end; i++) {
      const row = data[i];
      const label = Object.keys(cols).map((key) => cols[key].label + ' ' + row[key]).join(' · ');
      const y = bodyY + i * rowHeight - offset;
      const visible = Math.max(y, bodyY);
      g.readings?.push({
        x, y: visible, w, h: y + rowHeight - visible, label, role: 'listitem', order: g.order,
      });
    }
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
      value: forms[display.form],
      onChange: (v) => {
        displays.studio.form = forms.indexOf(v);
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
      const p = (route === '2d' ? canvasPalettes : palettes)[mode],
        g = new Pen(c, p, strip.header ? { x: mouse.x, y: strip.localY(mouse.y) } : mouse, h, pressed);
      semantics.begin(g);
      const readings: Reading[] = [];
      g.readings = readings;
      lab.regions = [];
      if (lab.mode === 'bounds') g.record = (region) => lab.regions.push(region);
      // Cover the entire backing store, including the last physical pixel
      // when browser zoom rounds a fractional viewport edge up.
      c.fillStyle = p.bg;
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      c.scale(this.PR, this.PR);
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
          : route === '3d'
          ? spatialIntro
          : route === 'experiments'
          ? experimentIndex
          : home;
      const footer = route === 'examples' && sample === 1 ? 0 : 85;
      const previousMedia = mediaPreview;
      mediaPreview = undefined;
      const end = Math.max(innerHeight - footer - top, pageFn(g, x, y, tw, mobile)),
        len = Math.ceil(end + top + footer);
      if (previousMedia && !mediaPreview) previousMedia.player.pause();
      pauseHiddenMedia();
      if (len !== pageLength) {
        pageLength = len;
        document.body.style.height = len + 'px';
        if (touchScreen && mobile && route !== 'examples') schedule();
      }
      if (pageBackground !== p.bg) document.body.style.background = pageBackground = p.bg;
      if (footer && g.visible(end, footer)) {
        g.line(x, end, x + tw, end);
        g.text(route === '2d' ? 'Kinyo  /  Canvas 2D' : route === '3d' ? 'Kinyo  /  WebGL' : 'Kinyo  /  Canvas + WebGL', x, end + 40, 12, p.muted, 480, 'left', mono);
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
      // Keep partially visible actions clickable without letting clicks
      // pass through the fixed navigation to the content underneath.
      g.actions = g.actions.filter((a) => a.y + a.h > bar && a.y < h);
      for (const a of g.actions) {
        if (a.y < bar) {
          a.h -= bar - a.y;
          a.y = bar;
        }
      }
      if (mobileMenu) g.actions = [];
      if (lab.mode) lab.regions = lab.regions.filter((r) => r.y + r.h > bar);
      g.readings = undefined;
      const bodyActions = g.actions.slice();
      const header = strip.header?.getContext('2d');
      if (header) {
        header.setTransform(this.PR, 0, 0, this.PR, 0, 0);
        header.clearRect(0, 0, w, bar);
        const nav = new Pen(header, p, mouse, bar, pressed);
        navigate(nav, x, bar / 2, tw, mobile);
        navigation = nav.actions;
      } else navigate(g, x, bar / 2, tw, mobile);
      if (notice) {
        const ww = Math.min(w - 18, g.width(notice, 14) + 68);
        draw(
          UI.Message,
          'notice',
          { text: notice, theme: { ...tokens(p), surface: p.ink, text: p.bg, border: p.ink } },
          (w - ww) / 2,
          h - 79,
          ww,
          46
        );
      }
      if (opening) {
        // The entrance covers the visible screen, never the extra scroll area.
        const viewport = innerHeight;
        const now = performance.now();
        started ??= now;
        const time = now - started;
        const top = Math.round(bar * this.PR);
        const height = Math.min(canvas.height, Math.round(viewport * this.PR)) - top;
        if (time >= Entrance.duration || height <= 0) finishOpening();
        else {
          const capture = () => c.getImageData(0, top, canvas.width, height);
          const renderer = introLayer.paint(
            c,
            0,
            0,
            w,
            viewport,
            this.PR,
            { kind: 'entrance', time },
            () => {
              const pixels = capture();
              // Keep only the first assembled frame while ownership of the
              // full-resolution source passes to the worker.
              previewEntrance = new Entrance(pixels, this.PR, top).frame(0);
              return { pixels, entranceTop: top };
            }
          );
          if (renderer === 'loading') {
            c.putImageData(previewEntrance!, 0, top);
          } else {
            previewEntrance = undefined;
            if (renderer === 'local') {
              entrance ??= new Entrance(capture(), this.PR, top);
              entrance.paint(c, time);
            }
          }
          request();
        }
      }
      if (lab.mode) lab.paint(g, w, h, this.PR, !!mode, bar);
      actions = g.actions;
      const overlay = mobileMenu || lab.mode;
      semantics.commit({
        page: route + '/' + detail,
        top, width: w, bar,
        header: lab.mode ? lab.actions() : header ? navigation : actions.slice(bodyActions.length),
        actions: overlay ? [] : bodyActions,
        readings: overlay ? [] : readings,
        controls: overlay ? [] : semantics.controls,
        canScroll: !overlay && pageLength > innerHeight,
      }, strip.localY(0));
      const a = actions[focus];
      if (a) {
        g.box(a.x - 3, a.y - 3, a.w + 6, a.h + 6, 12, '', p.accent);
        g.box(a.x - 4, a.y - 4, a.w + 8, a.h + 8, 13, '', p.accent + '72');
      }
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
      angleStart = display.angle;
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
      display.angle = angleStart + dx / 70;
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
const app = new Mot([site]);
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
// Pointer feedback for painted controls. A release over a different
// action must not activate it, even though both targets share one canvas.
let origin: Action | null | undefined;
canvas.addEventListener(
  'pointerdown',
  (e) => {
    if (e.button !== 0 || !e.isPrimary || lab.mode) return;
    pressed = hit(e.clientX, e.clientY);
    origin = pressed ?? null;
    if (pressed) {
      mouse = { x: e.clientX, y: e.clientY };
      request();
    }
  },
  true
);
function releasePress() {
  if (pressed) {
    pressed = undefined;
    request();
  }
}
window.addEventListener('pointerup', releasePress, true);
window.addEventListener(
  'pointercancel',
  () => {
    origin = undefined;
    releasePress();
  },
  true
);
window.addEventListener('blur', () => {
  origin = undefined;
  releasePress();
});
canvas.addEventListener('mousemove', (e) => {
  const prev = hit(mouse.x, mouse.y);
  mouse = { x: e.clientX, y: e.clientY };
  const a = hit(mouse.x, mouse.y);
  if ((route === 'home' || route === '2d') && !opening && !lab.mode && !mobileMenu && !motionPreference.matches) {
    fanTarget = insideArt(mouse.x, mouse.y) ? ((mouse.x - artBounds.x) / artBounds.w) * 2 - 1 : 0;
  }
  const surface = a?.cursor ?? studio.cursor(mouse.x, mouse.y) ?? showcase.cursor(mouse.x, mouse.y);
  const target = surface ? undefined : pickAt(site, mouse.x, strip.localY(mouse.y))?.target;
  canvas.style.cursor =
    surface ??
    (UI.isInteractive(target)
      ? target.props.disabled
        ? 'not-allowed'
        : target.cursor
      : insideArt(mouse.x, mouse.y)
      ? 'grab'
      : 'default');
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
      angleStart = display.angle;
      canvas.style.cursor = 'grabbing';
    }
  },
  true
);
window.addEventListener('mousemove', (e) => {
  if (dragging) {
    display.angle = angleStart + (e.clientX - dragStart) / 70;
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
    const start = origin;
    origin = undefined;
    if (e.detail && start !== undefined && start?.label !== a?.label) {
      e.stopImmediatePropagation();
      return;
    }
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
// The painted page actions and the mounted motmot-ui controls share one
// focusable canvas. Give each Tab to exactly one of those two owners.
canvas.addEventListener(
  'keydown',
  (e) => {
    if (focus < 0 || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Tab') {
      const next = focus + (e.shiftKey ? -1 : 1);
      focus = next >= 0 && next < actions.length ? next : -1;
      request();
      if (focus < 0) return; // Continue into the mounted controls, then out of the canvas.
    } else if (e.key === 'Enter' || e.key === ' ') {
      const current = actions[focus];
      if (!e.repeat && current) {
        focus = -1;
        current.run();
        request();
      }
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true
);
canvas.addEventListener('blur', () => {
  if (focus >= 0) {
    focus = -1;
    request();
  }
});
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
  if (route === 'components' && (!detail || group || detail === 'overview') &&
      !lab.mode && !mobileMenu && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    focus = -1;
    scrollTo(0, 0);
    request();
    requestAnimationFrame(() => {
      const search = site.childMap.search;
      if (search instanceof UI.Input && site.view.placements.some((p) => p.child === search)) search.focus();
    });
    return;
  }
  if (e.key === 'Escape') {
    mobileMenu = false;
    focus = -1;
    request();
  }
  if (e.key === 'Tab' && document.activeElement !== canvas && actions.length) {
    canvas.focus({ preventScroll: true });
    e.preventDefault();
    focus = e.shiftKey ? actions.length - 1 : 0;
    request();
  }
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    nativeGuide.destroy();
    semantics.destroy();
  }
  finishOpening();
  mediaPreview?.player.pause();
  showcase.destroy();
  studio.destroy();
  sculptureLayer.clear();
  if (lab.mode) lab.close(true);
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) request();
});
document.addEventListener('visibilitychange', () => {
  pauseHiddenMedia();
  syncPlayback();
  if (document.hidden) studio.cancel();
});
window.addEventListener('hashchange', readRoute);
window.addEventListener(
  'scroll',
  () => {
    if (strip.header) {
      pauseHiddenMedia();
      syncPlayback();
    }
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
  const profile = JSON.parse(localStorage.getItem('motmot-profile') ?? 'null');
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
opening = route === 'home' && detail !== 'performance' && !motionPreference.matches && !new URL(location.href).searchParams.has('lab');
for (const event of ['pointerdown', 'keydown', 'resize', 'wheel', 'scroll', 'hashchange']) {
  window.addEventListener(event, finishOpening, { capture: true, passive: true });
}
for (const event of ['pointerdown', 'keydown'])
  window.addEventListener(event, stopPreview, { capture: true, passive: true });
motionPreference.addEventListener('change', () => {
  stopPreview();
  finishOpening();
  if (motionPreference.matches) {
    showcase.reduceMotion();
    for (const item of Object.values(displays)) item.playing = false;
    fanTarget = fan = 0;
    request();
  }
});
// Capture the first frame at the same backing size as the live touch page.
// Changing canvas height mid-entrance can alter WebKit's edge rasterization.
if (opening && touchScreen && W() < 920) {
  strip.follow(W(), site.PR, Infinity);
  site.resize(W(), strip.height);
}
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
      display.playing &&
      !dragging &&
      artBounds.h &&
      artBounds.y + artBounds.h > strip.localY(0) &&
      artBounds.y < strip.localY(innerHeight)
    ) {
      display.angle += Math.min(65, now - last) * 0.00033;
      if (!sculptureLayer.advance({ angle: display.angle, fan })) request();
    }
    last = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
