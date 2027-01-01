import { Pen, mono, palettes, sans, wordmark } from './design';
import { en, t } from './locale';
import { devices } from './showcase';

type StudioAction = 'view' | 'reset' | 'explode' | 'wave';
type Link = (path: string) => void;
type Box = { x: number; y: number; w: number; h: number };
export type Sampler = {
  frame: HTMLCanvasElement;
  state: { front: boolean; exploded: boolean; wave: number; step: number; level: number };
  pointer(type: 'down' | 'move' | 'up' | 'cancel', u: number, v: number): string;
  action(name: StudioAction): void;
  destroy(): void;
};
const waves = [t('正弦波', 'Sine'), t('三角波', 'Triangle'), t('锯齿波', 'Saw'), t('脉冲波', 'Pulse')];
const source = 'https://github.com/yamiyang/kinyo/blob/main/packages/motmot-three/example/studio.js';

function signature(g: Pen, x: number, top: number, width: number) {
  const { c, p } = g;
  c.save();
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const height = width * 0.197;
  function print(value: string, font: string, left: number, span: number, ink: string) {
    c.save();
    c.font = font;
    const m = c.measureText(value);
    c.fillStyle = ink;
    c.translate(left, top);
    c.scale(span / (m.actualBoundingBoxRight + m.actualBoundingBoxLeft), height / m.actualBoundingBoxAscent);
    c.fillText(value, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
    c.restore();
  }
  print('Kinyo', 'italic 160px ' + wordmark, x, width * 0.675, p.ink);
  print('3D', '730 160px ' + sans, x + width * 0.713, width * 0.287, p.accent);
  c.restore();
  return height;
}

function copy(g: Pen, text: string, x: number, y: number, w: number, size: number) {
  const paragraph = g.layout(text, w, size * 1.66, size);
  for (const line of g.visibleLines(paragraph, y)) g.text(line.text, x, y + line.y, size, g.p.body);
  return y + paragraph.height;
}

const sections = [
  [
    '01',
    t('交互控件', 'Input controls'),
    [
      ['Knob3D', t('旋钮', 'Knob')],
      ['Slider3D', t('滑杆', 'Slider')],
      ['Pad3D', t('二维触控板', 'XY pad')],
    ],
  ],
  [
    '02',
    t('选择与操作', 'Selection and actions'),
    [
      ['Button3D', t('按键', 'Button')],
      ['Switch3D', t('开关', 'Switch')],
      ['Segmented3D', t('分段选择', 'Segments')],
    ],
  ],
  [
    '03',
    t('信息显示', 'Data display'),
    [
      ['Label3D', t('标签', 'Label')],
      ['Indicator3D', t('指示灯', 'Light')],
      ['Progress3D', t('进度条', 'Meter')],
      ['BarSeries3D', t('柱状图', 'Bars')],
    ],
  ],
] as const;

function directory(g: Pen, x: number, y: number, w: number, link: Link) {
  const { p } = g;
  const narrow = w < 870;
  const col = narrow ? w : (w - 80) / 3;
  const row = narrow ? 46 : 54;
  const start = y;
  for (const [i, [num, title, items]] of sections.entries()) {
    const left = x + (narrow ? 0 : (col + 40) * i);
    const top = narrow ? y : start;
    g.line(left, top, left + col, top);
    g.text(num, left, top + 37, 14, p.accent, 570, 'left', mono);
    g.heading(title, left + 36, top + 36, col - 36, narrow ? 21 : 24);
    items.forEach(([key, label], index) => {
      const cy = top + 66 + row * (index + 0.5);
      const hot = g.action(left, cy - row / 2, col, row, key, () => link('three/components/#' + key));
      if (hot) g.box(left - 7, cy - row / 2 + 2, col + 14, row - 4, 9, p.surface);
      g.text(key, left, cy, 16, hot ? p.accent : p.ink, 580);
      g.text(label, left + col - 26, cy, 14, p.muted, 450, 'right');
      g.arrow(left + col - 7, cy, -Math.PI / 4, hot ? p.accent : p.muted, 5);
    });
    y = Math.max(y, top + 66 + items.length * row + 27);
  }
  g.line(x, y, x + w, y);
  const cards = [
    [
      t('一千辆车，四千个车轮', '1,000 cars, 4,000 wheels'),
      t('查看独立状态更新与自动合批', 'Inspect per-wheel updates and batching'),
      'three/fleet/',
    ],
    [
      t('在场景中操作 Canvas', 'Canvas in a 3D scene'),
      t('追踪面板重绘和纹理上传次数', 'Track panel redraws and texture uploads'),
      'three/',
    ],
  ];
  const width = narrow ? w : (w - 20) / 2;
  cards.forEach(([title, line, path], i) => {
    const left = x + (narrow ? 0 : i * (width + 20));
    const top = y + 32 + (narrow ? i * 120 : 0);
    const hot = g.action(left, top, width, 106, title, () => link(path));
    g.surface(left, top, width, 106, 16, p.surface, hot ? p.accent : p.line);
    g.text(
      title,
      left + 22,
      top + 35,
      narrow ? 17 : 21,
      hot ? p.accent : p.ink,
      620,
      'left',
      sans,
      width - 66
    );
    g.text(line, left + 22, top + 70, narrow ? 13 : 15, p.body, 430, 'left', sans, width - 32);
    g.arrow(left + width - 26, top + 35, -Math.PI / 4, hot ? p.accent : p.ink);
  });
  return y + (narrow ? 295 : 180);
}

// The site's CSS pixels, its scrolling canvas strip and the WebGL framebuffer
// have independent origins and resolutions. Project only after checking overlays.
export class Studio {
  private model?: Sampler;
  private ratio?: number;
  private bounds?: Box;
  private pointerId?: number;
  private hover = '';
  private toolbar = 0;
  constructor(
    private canvas: HTMLCanvasElement,
    private render: () => void,
    private localY: (y: number) => number,
    private blocked: (y: number) => boolean
  ) {
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.model || e.button || !e.isPrimary || this.pointerId !== undefined) return;
      const point = this.at(e.clientX, e.clientY);
      if (!point) return;
      this.pointerId = e.pointerId;
      this.hover = this.model.pointer('down', point.u, point.v);
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!e.isPrimary || !this.model) return;
      const active = e.pointerId === this.pointerId;
      const point = this.at(e.clientX, e.clientY, active);
      if (!point) {
        if (active) this.cancel();
        this.hover = '';
        return;
      }
      this.hover = this.model.pointer('move', point.u, point.v);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.pointerId) return;
      const point = this.at(e.clientX, e.clientY, true);
      if (!point) return this.cancel();
      this.pointerId = undefined;
      this.hover = this.model?.pointer('up', point.u, point.v) ?? '';
    });
    const abort = (e: PointerEvent) => {
      if (e.pointerId === this.pointerId) this.cancel();
    };
    canvas.addEventListener('pointercancel', abort);
    canvas.addEventListener('lostpointercapture', abort);
    window.addEventListener('blur', () => this.cancel());
  }
  private at(x: number, y: number, captured = false) {
    const b = this.bounds;
    if (!b || this.blocked(y)) return;
    const u = (x - b.x) / b.w,
      v = (this.localY(y) - b.y) / b.h;
    if (captured || (u >= 0 && v >= 0 && u < 1 && v < 1 && this.localY(y) < this.toolbar))
      return { u, v };
  }
  cursor(x: number, y: number) {
    if (this.model && this.at(x, y)) return this.hover || 'grab';
  }
  cancel() {
    const id = this.pointerId;
    if (id === undefined) return;
    this.pointerId = undefined;
    this.model?.pointer('cancel', 0, 0);
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }
  destroy() {
    this.cancel();
    this.model?.destroy();
    this.bounds = this.model = this.ratio = undefined;
    this.hover = '';
  }
  private stage(g: Pen, x: number, y: number, w: number, h: number, dpr: number) {
    const { c, p } = g;
    if (!g.visible(y, h)) {
      this.cancel();
      this.bounds = undefined;
      return;
    }
    if (dpr !== this.ratio) {
      this.destroy();
      this.ratio = dpr;
      this.model = devices().createStudio(en, dpr, this.render);
    }
    const model = this.model;
    const dark = p === palettes[1];
    const compact = w < 470;
    const pad = compact ? 16 : 26;
    const backdrop = c.createLinearGradient(x, y, x + w * 0.7, y + h);
    backdrop.addColorStop(0, dark ? '#2d3343' : '#edf1fa');
    backdrop.addColorStop(1, dark ? '#171c27' : '#ccd9f1');
    g.box(x, y, w, h, compact ? 20 : 28, backdrop);
    if (!model) {
      g.text(
        t('预览合成器需要 WebGL 2', 'WebGL 2 is required for this demo'),
        x + w / 2,
        y + h / 2,
        16,
        p.body,
        550,
        'center',
        sans,
        w - 20
      );
      return;
    }
    const { wave, level, step, front, exploded } = model.state;
    const width = Math.min(w * 1.03, (h - (compact ? 62 : 91)) * 1.25);
    const height = width * 0.8;
    const b = (this.bounds = {
      x: x + (w - width) / 2,
      y: y + (h - height) / 2 - (compact ? 4 : 6),
      w: width,
      h: height,
    });
    c.drawImage(model.frame, b.x, b.y, width, height);
    g.record?.({ ...b, label: 'ThreeStage / MS–16' });
    const color = dark ? '#e1e8ff' : '#34425c';
    const cy = y + (compact ? 24 : 35);
    g.text('MS–16', x + pad, cy, compact ? 13 : 15, color, 650, 'left', mono);
    const readout = waves[wave] + '   /   ' + Math.round(level) + '%   /   ' + String(step).padStart(2, '0');
    g.text(readout, x + w - pad, cy, compact ? 12 : 14, color, 540, 'right', mono);
    const choices: [StudioAction, string][] = [
      ['wave', t('换波形', 'Wave')],
      ['view', front ? t('透视', 'Angle') : t('正视', 'Front')],
      ['explode', exploded ? t('组装', 'Assemble') : t('拆解', 'Explode')],
      ['reset', t('复位', 'Reset')],
    ];
    const bw = Math.min((w - 20) / 4, en ? 94 : 83);
    const left = x + w / 2 - bw * 2;
    const row = y + h - (compact ? 32 : 44);
    this.toolbar = row - 22;
    g.surface(left - 4, row - 22, bw * 4 + 8, 44, 22, p.surface, p.line, 2);
    choices.forEach(([action, label], i) => {
      const bx = left + i * bw;
      const hot = g.action(bx, row - 21, bw, 42, label, () => model.action(action));
      const on = (action === 'explode' && exploded) || (action === 'view' && front);
      if (on || hot) g.box(bx, row - 18, bw, 36, 18, on || g.down(label) ? p.pale : p.soft);
      g.text(label, bx + bw / 2, row, compact ? 12 : 14, on ? p.accent : p.ink, 570, 'center', sans, bw - 6);
    });
  }
  paint(g: Pen, x: number, y: number, w: number, dpr: number, link: Link, external: Link) {
    const { p } = g;
    const stack = w < 785;
    const span = stack ? w : w * 0.395;
    const side = stack ? w : w * 0.57;
    const height = stack ? Math.min(580, side * 0.8 + 76) : Math.min(705, Math.max(485, side * 0.82 + 82));
    const top = y + (stack ? 20 : 33);
    const fs = stack ? Math.min(32, w * 0.078) : Math.min(39, span * 0.092);
    const width = Math.min(span, stack ? 365 : 458);
    const origin = stack ? top : top + (height - (width * 0.197 + fs + 211)) / 2;
    const cap = signature(g, x, origin, width);
    const heading = origin + cap + fs * 0.5 + (stack ? 19 : 35);
    g.heading(t('用组件构建三维场景', 'Compose a 3D scene'), x, heading, span, fs);
    const text = t(
      '16 枚按键复用同一个 3D 组件，各自响应按压。拖动旋钮，实时改变 Canvas 屏幕上的波形。',
      'One 3D component, 16 independent keys. Press a key or turn a dial to change the waveform on the Canvas display.'
    );
    const body = copy(
      g,
      text,
      x,
      heading + fs * 0.65 + (stack ? 16 : 23),
      span,
      stack ? 15 : Math.min(18, span / 21)
    );
    const row = body + (stack ? 8 : 22);
    const first = Math.min(en ? 177 : 160, (span - 10) * 0.53);
    g.button(x, row, first, t('3D 组件库', span < 300 ? '3D Kit' : '3D controls'), () => link('three/components/'), true, 'grid');
    g.button(
      x + first + 10,
      row,
      Math.min(148, span - first - 10),
      t('查看源码', 'Source'),
      () => external(source),
      false,
      'code'
    );
    const sy = stack ? row + 70 : top;
    const sx = x + w - side;
    this.stage(g, sx, sy, side, height, dpr);
    const end = sy + height;
    if (this.model)
      g.text(
        t('拖动机身旋转视角，点击屏幕切换波形', 'Drag to rotate. Tap the screen to change waves.'),
        sx + side / 2,
        end + 25,
        stack ? 12 : 14,
        p.muted,
        440,
        'center',
        sans,
        side
      );
    return directory(g, x, end + (stack ? 54 : 78), w, link);
  }
}

// Draw the particle field as a still. Only opening Canvas Lab starts a simulation.
function particleWave(g: Pen, x: number, y: number, w: number, h: number) {
  const { c } = g;
  const columns = Math.ceil(w / 13);
  const rows = h < 100 ? 7 : 12;
  for (let j = 0; j < rows; j++) {
    const depth = j / (rows - 1);
    c.beginPath();
    for (let i = 0; i <= columns; i++) {
      const u = i / columns;
      const wave = Math.sin(7 * u - 0.8 * depth);
      const cx = x + u * w;
      const cy = y + h * (0.23 + 0.54 * depth + 0.21 * wave);
      const r = (h / rows) * (0.07 + 0.12 * depth) * Math.min(1, 4 * u);
      c.moveTo(cx + r, cy);
      c.arc(cx, cy, r, 0, Math.PI * 2);
    }
    c.globalAlpha = 0.25 + 0.75 * depth;
    c.fillStyle = '#fff';
    c.fill();
  }
}

export function experiments(g: Pen, x: number, y: number, w: number, openLab: () => void, runs: (() => void)[]) {
  const { p, c } = g;
  const small = w < 698;
  g.heading(t('实验', 'Experiments'), x, y + (small ? 37 : 62), w, small ? 38 : 58);
  const top = y + (small ? 87 : 125);
  const height = small ? 252 : 230;
  const cta = t('打开实验台', 'Open Canvas Lab');
  const hot = g.action(x, top, w, height, cta, openLab);
  const inset = small ? 21 : Math.min(52, w / 18);
  const radius = small ? 20 : 26;
  g.box(x, top, w, height, radius, hot ? '#1237e4' : '#163fff');
  c.save();
  c.beginPath();
  c.roundRect(x, top, w, height, radius);
  c.clip();
  if (small) particleWave(g, x - 20, top + 174, w + 40, 74);
  else particleWave(g, x + w * 0.5, top + 16, w * 0.54, height - 32);
  c.restore();
  const left = x + inset;
  g.text('Canvas Lab', left, top + (small ? 35 : 50), small ? 26 : 39, '#fff', 655);
  const note = t(
    '拨动粒子，放大像素，查看组件的绘制边界。',
    'Stir particles, magnify pixels and inspect component bounds.'
  );
  const size = small ? 14 : 17;
  const paragraph = g.layout(note, small ? w - 2 * inset : w * 0.42, small ? 21 : 24, size, 450);
  for (const line of paragraph.lines)
    g.text(line.text, left, top + (small ? 71 : 97) + line.y, size, '#f3f6ff', 450);
  const row = top + (small ? 139 : 176);
  const width = g.width(cta, 15, 600) + 64;
  g.surface(left, row - 22, width, 44, 10, g.down(cta) ? '#dde6ff' : '#fff', '', 1);
  g.text(cta, left + 20, row, 15, '#101010', 600);
  g.arrow(left + width - 22, row, 0, '#101010', 6);
  const items = [
    [
      t('千车试验场', 'Fleet test'),
      t('用一千辆车验证嵌套复用与合批。', 'Explore batching and reuse across 1,000 cars.'),
    ],
    [
      t('性能趋势', 'Performance history'),
      t('追踪每次提交的更新耗时与 React DOM 基线。', 'Track updates per commit against React DOM.'),
    ],
    [
      t('管理端对比', 'Admin benchmark'),
      t('在同一套业务流程中对比两种渲染器。', 'Compare two renderers running the same workflows.'),
    ],
    [
      t('网格竞技场', 'Grid benchmark'),
      t('比较网格首屏与连续更新的速度。', 'Measure the first frame and sustained updates.'),
    ],
    [
      t('2D / 3D 性能对比', '2D / 3D benchmarks'),
      t('查看 Kinyo、React DOM、UIKit 和 Three.js 的对比指标。', 'See comparison metrics for Kinyo, React DOM, UIKit and Three.js.'),
    ],
    [
      t('新版 Kinyo 文档预览', 'Native docs preview'),
      t('体验用新版组件实现的文档目录与互动教程。', 'Try the documentation directory and tutorial rebuilt with native components.'),
    ],
    [
      t('风电小镇', 'Wind Farm Town'),
      t('在同一场景中观察风机、船只与静态建筑。', 'Watch independently animated turbines and boats among static buildings.'),
    ],
  ];
  let sy = top + height + (small ? 24 : 40);
  items.forEach(([name, summary], i) => {
    const font = small ? 13 : 16;
    const text = g.layout(summary, small ? w - 4 : w * 0.62 - 54, small ? 19 : 23, font, 430);
    const rh = small ? 71 + text.height : 86;
    if (g.visible(sy, rh)) {
      const hover = g.action(x, sy, w, rh, name, runs[i]);
      const ink = hover ? p.accent : p.ink;
      const cy = sy + (small ? 29 : rh / 2);
      g.line(x, sy, x + w, sy);
      g.text(name, x + 2, cy, small ? 19 : 23, ink, 625);
      const ty = small ? sy + 60 : cy - (text.height - text.lineHeight) / 2;
      for (const line of text.lines)
        g.text(line.text, x + (small ? 2 : w * 0.38), ty + line.y, font, p.body, 430);
      g.arrow(x + w - 12, cy, -Math.PI / 4, ink, 8);
    }
    sy += rh;
  });
  return sy + 24;
}
