import { Element, Mot } from 'motmot/core';
import {
  Knob3D,
  Switch3D,
  Button3D,
  BarSeries3D,
  Slider3D,
  Segmented3D,
  Pad3D,
  Indicator3D,
  Progress3D,
} from '../src/index.ts';
import { ConsoleStage, pose, modes } from './console.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const params = new URL(location.href).searchParams;
const en = (params.get('lang') ?? navigator.language).startsWith('en');
const t = (zh, english) => (en ? english : zh);
document.documentElement.lang = t('zh', 'en');
document.title = t('3D 组件库', '3D Kit') + ' · Motmot';
const home = new URL(
  location.protocol === 'file:' ? 'https://yamiyang.github.io/motmot/' : '../../',
  location.href
);
home.searchParams.set('lang', t('zh', 'en'));
const alternate = new URL(location.href);
alternate.searchParams.set('lang', t('en', 'zh'));
const source = 'https://github.com/yamiyang/motmot/blob/master/packages/motmot-three/';
const entries = [
  ['gain', t('旋钮', 'Knob'), 'Knob3D', 'controls'],
  ['power', t('开关', 'Switch'), 'Switch3D', 'controls'],
  ['next', t('按键', 'Button'), 'Button3D', 'controls'],
  ['spectrum', t('柱状图', 'Bars'), 'BarSeries3D', 'bar-series'],
  ['gainLabel', t('标签', 'Label'), 'Label3D', 'label'],
  ['pad', t('触控板', 'Pad'), 'Pad3D', 'instruments'],
  ['mode', t('分段', 'Tabs'), 'Segmented3D', 'instruments'],
  ['amount', t('滑杆', 'Slider'), 'Slider3D', 'instruments'],
  ['led', t('指示灯', 'Light'), 'Indicator3D', 'instruments'],
  ['mix', t('进度条', 'Meter'), 'Progress3D', 'instruments'],
];
function selection() {
  return entries.find(([, , name]) => name === location.hash.slice(1))?.[0] ?? 'gain';
}
let selected = selection();
const bank = (key) => entries.findIndex(([k]) => k === key) >= 5;
const clamp = (v, a, b) => Math.max(a, Math.min(v, b));

// Canvas paints all visible UI. Transparent native hit targets keep links,
// keyboard navigation, focus and accessible names available to the browser.
function position(el, x, y, w, h) {
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}
function target(id, label, action, x, y, w, h, pressed) {
  let el = $(id);
  if (!el) {
    el = document.createElement(typeof action === 'string' ? 'a' : 'button');
    el.id = id;
    $('links').appendChild(el);
  }
  if (typeof action === 'string') el.href = action;
  else el.onclick = action;
  el.setAttribute('aria-label', label);
  if (pressed !== undefined) el.setAttribute('aria-pressed', String(pressed));
  position(el, x, y, w, h);
}
function layout() {
  const width = document.documentElement.clientWidth;
  const small = width < 930;
  const margin = small ? 16 : Math.max(34, (width - 1440) / 2);
  const w = width - 2 * margin;
  const gap = clamp(width * 0.046, 34, 78);
  const side = small ? w : clamp(w * 0.345, 354, 468);
  const fieldWidth = small ? w : w - side - gap;
  const top = small ? 76 : 110;
  const fieldHeight = small ? clamp(w * 0.86 + 42, 306, 480) : clamp(innerHeight - 156, 552, 870);
  const header = small ? 34 : 42;
  const stageWidth = Math.round(fieldWidth);
  const stageHeight = Math.round(fieldHeight - header * 2);
  const height = Math.max(innerHeight, top + fieldHeight + (small ? 529 : 44));
  return {
    width,
    height,
    small,
    margin,
    w,
    side,
    fieldWidth,
    fieldHeight,
    top,
    header,
    stageWidth,
    stageHeight,
  };
}
let l = layout();
function sceneSize() {
  const { margin, top, header, stageWidth: width, stageHeight: height } = l;
  position(canvas, margin, top + header, width, height);
  const ratio = Math.max(1.5, devicePixelRatio);
  return { width, height, pixelRatio: Math.min(ratio, 3, Math.sqrt(4e6 / (width * height))) };
}
const stage = new ConsoleStage({ canvas, ...sceneSize() });
stage.state.touch = bank(selected);
const sans = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const mono = '"SFMono-Regular", Menlo, Consolas, monospace';
const blue = '#173fff',
  ink = '#14151a',
  muted = '#626979';
function detail() {
  const { gain, power, sample, preset, chinese, point, mode, amount, enabled } = stage.state;
  const { change } = stage;
  const label = chinese ? '增益' : 'GAIN';
  const next = () => change.sample((sample + 1) % 32);
  return {
    pad: [
      point.x.toFixed(2) + ' / ' + point.y.toFixed(2),
      t('拖动圆点，用两个坐标控制输出。', 'Drag the dot to set two axes at once.'),
      [
        "this.child(Pad3D, 'pad', {",
        '  value: this.state.point,',
        '  onChange: point => this.setState({ point })',
        '})',
      ],
      t('回到中心', 'Center pad'),
      () => change.point({ x: 0.5, y: 0.5 }),
    ],
    mode: [
      modes[mode],
      t('选择横轴、纵轴或两轴的平均值。', 'Use X, Y or the mean of both axes.'),
      [
        "this.child(Segmented3D, 'mode', {",
        "  options: ['X', 'Y', 'XY'],",
        '  value: this.state.mode,',
        '  onChange: mode => this.setState({ mode })',
        '})',
      ],
      t('切换通道', 'Next axis'),
      () => change.mode((mode + 1) % 3),
    ],
    amount: [
      Math.round(amount * 100) + '%',
      t('拖动滑杆，改变触控板对输出的影响。', 'Drag to scale the output of the pad.'),
      [
        "this.child(Slider3D, 'amount', {",
        '  value: this.state.amount,',
        '  onChange: amount =>',
        '    this.setState({ amount })',
        '})',
      ],
      amount >= 1 ? t('归零', 'Zero depth') : t('深度 +10%', 'Depth +10%'),
      () => change.amount(amount >= 1 ? 0 : Math.min(1, Math.round(amount * 100 + 10) / 100)),
    ],
    led: [
      enabled ? 'LIVE' : 'OFF',
      t('切换输出，观察指示灯和电平变化。', 'Toggle output to change the light and meter.'),
      ["this.child(Indicator3D, 'led', {", '  active: this.state.enabled,', '  color: 0x55e6aa', '})'],
      enabled ? t('关闭输出', 'Mute output') : t('开启输出', 'Enable output'),
      () => stage.update({ enabled: !enabled }, 'led'),
    ],
    mix: [
      Math.round(stage.output * 100) + '%',
      t('电平由触控板、通道和深度共同决定。', 'The meter follows the pad, axis and depth.'),
      ["this.child(Progress3D, 'mix', {", '  value: this.output,', '  color: 0x62afff', '})'],
      t('切换电平', 'Change level'),
      () =>
        stage.update(
          { enabled: true, amount: 1, point: stage.output > 0.7 ? { x: 0.25, y: 0.25 } : { x: 1, y: 1 } },
          'mix'
        ),
    ],
    gain: [
      Math.round(gain * 100) + '%',
      t('上下拖动蓝色旋钮，调节信号增益。', 'Drag the blue knob vertically to set the gain.'),
      [
        "this.child(Knob3D, 'gain', {",
        '  value: this.state.gain,',
        '  onChange: gain => this.setState({ gain })',
        '})',
      ],
      gain >= 1 ? t('增益归零', 'Zero gain') : t('增益 +10%', 'Gain +10%'),
      () => change.gain(gain >= 1 ? 0 : Math.min(1, gain + 0.1)),
    ],
    power: [
      power ? 'ON' : 'OFF',
      t('拨动开关，关闭或恢复仪表显示。', 'Toggle the switch to turn the display on or off.'),
      [
        "this.child(Switch3D, 'power', {",
        '  checked: this.state.on,',
        '  onChange: on => this.setState({ on })',
        '})',
      ],
      power ? t('关闭电源', 'Power off') : t('打开电源', 'Power on'),
      () => change.power(!power),
    ],
    next: [
      '0' + (preset + 1) + ' / 03',
      t('按下黑色按键并松开，切换信号预设。', 'Press and release the black key to cycle presets.'),
      [
        "this.child(Button3D, 'next', {",
        "  label: '▶︎▶︎',",
        '  color: 0x232b3a,',
        '  onPress: this.nextPreset',
        '})',
      ],
      t('下一个预设', 'Next preset'),
      change.next,
    ],
    spectrum: [
      'CH ' + String(sample + 1).padStart(2, '0'),
      t('点选一根柱子，查看对应的通道。', 'Select a bar on the display to inspect its channel.'),
      [
        "this.child(BarSeries3D, 'spectrum', {",
        '  values,',
        '  highlight: ' + sample + ',',
        '  highlightColor: 0xfcfffc',
        '})',
      ],
      t('下一个通道', 'Next channel'),
      next,
    ],
    gainLabel: [
      label,
      t('切换设备上的中英文标注。', 'Change the language printed on the console.'),
      ["this.child(Label3D, 'gainLabel', {", "  text: '" + label + "',", '  height: 0.149', '})'],
      chinese ? t('英文标注', 'English labels') : t('中文标注', 'Chinese labels'),
      () => stage.update({ chinese: !chinese }, 'gainLabel'),
    ],
  }[selected];
}
class Guide extends Element {
  render() {
    return ({ ctx: c }) => {
      const { width, height, small, margin: m, side, fieldWidth: fw, fieldHeight: fh, top } = l;
      c.save();
      c.scale(this.PR, this.PR);
      function box(x, y, w, h, r, color) {
        c.fillStyle = color;
        c.beginPath();
        c.roundRect(x, y, w, h, r);
        c.fill();
      }
      function text(str, x, y, size, color = ink, weight = 500, align = 'left', font = sans, max = width) {
        c.fillStyle = color;
        c.font = weight + ' ' + size + 'px ' + font;
        c.textAlign = align;
        c.textBaseline = 'middle';
        c.fillText(str, x, y, max);
      }
      const cy = small ? 32 : 44;
      box(0, 0, width, height, 0, '#f7f7f5');
      c.save();
      c.translate(m + 5, cy - 12);
      c.transform(1, 0, -0.3, 1, 0, 0);
      for (let i = 0; i < 3; i++) box(0.5 + 11 * i, 0, 8, 24, 0, blue);
      c.restore();
      c.font = 'italic bold 27px Georgia, serif';
      c.textBaseline = 'middle';
      c.fillStyle = ink;
      c.fillText('Motmot', m + 44, cy + 1);
      target('home', 'Motmot', home.href, m - 2, cy - 22, 125, 44);
      if (!small) {
        text('/', m + 144, cy, 21, '#adb2be', 400);
        text('Three.js', m + 166, cy, 17, ink, 610);
      }
      const back = t('组件库', width < 355 ? '2D Kit' : 'Components');
      text('←  ' + back, width - m - 56, cy, small ? 13 : 15, ink, 560, 'right');
      target(
        'catalog',
        back,
        home.href + '#/components',
        width - m - 56 - (en && width >= 355 ? 109 : 85),
        cy - 20,
        en && width >= 355 ? 109 : 85,
        40
      );
      const language = t('EN', '中');
      box(width - m - 40, cy - 17, 40, 34, 9, '#e9eaed');
      text(language, width - m - 20, cy, 14, ink, 640, 'center');
      alternate.hash = entries.find(([key]) => key === selected)[2];
      target('lang', language, alternate.href, width - m - 40, cy - 17, 40, 34);
      const bg = c.createLinearGradient(m, top, m + fw * 0.5, top + fh);
      bg.addColorStop(0, '#eef2fb');
      bg.addColorStop(1, '#d5deee');
      box(m, top, fw, fh, small ? 18 : 26, bg);
      const inset = small ? 16 : 26;
      const my = top + (small ? 23 : 32);
      text(
        bank(selected) ? 'MX–05  /  XY' : 'MX–05',
        m + inset,
        my,
        small ? 12 : 14,
        '#35425b',
        650,
        'left',
        mono
      );
      const reset = t('重置视角', 'Reset view');
      text('↺  ' + reset, m + fw - inset, my, small ? 12 : 14, '#35425b', 560, 'right');
      target('reset', reset, () => stage.setState(pose), m + fw - inset - 100, my - 17, 107, 34);
      text(
        t('拖动机身旋转视角', 'Drag the case to rotate'),
        m + fw / 2,
        top + fh - (small ? 20 : 32),
        small ? 12 : 14,
        '#45526c',
        500,
        'center'
      );

      const x = width - m - side,
        y = small ? top + fh + 36 : top + fh / 2 - 242;
      text(t('3D 组件库', '3D Kit'), x, y, small ? 27 : 40, ink, 690);
      const repo = t('示例源码', 'Demo source');
      text(repo + ' ↗', x + side, y + 2, 14, blue, 580, 'right');
      target('repo', repo, source + 'example/console.js', x + side - 116, y - 18, 116, 40);
      const barY = y + (small ? 30 : 48);
      box(x, barY, side, 90, 12, '#e8e9ec');
      entries.forEach(([key, label, name], i) => {
        const slot = (side - 8) / 5,
          left = x + 4 + (i % 5) * slot,
          tabY = barY + Math.floor(i / 5) * 44;
        if (key === selected) {
          c.shadowColor = '#16183528';
          c.shadowBlur = 4 * this.PR;
          c.shadowOffsetY = 1 * this.PR;
          box(left, tabY + 4, slot, 38, 9, 'white');
          c.shadowColor = 'transparent';
        }
        text(
          label,
          left + slot / 2,
          tabY + 23,
          side < 325 ? 12 : 14,
          key === selected ? blue : muted,
          610,
          'center',
          sans,
          slot - 4
        );
        target(key, name, () => select(key), left, tabY + 4, slot, 38, key === selected);
      });
      const [, , name, file] = entries.find(([key]) => key === selected);
      const [value, help, lines, action, run] = detail();
      const rowY = barY + (small ? 125 : 136);
      text(name, x, rowY, small ? 23 : 27, ink, 650);
      text(value, x + side, rowY, 18, blue, 580, 'right', mono);
      text(help, x, rowY + 36, 15, muted, 440, 'left', sans, side);
      const codeY = rowY + 68;
      box(x, codeY, side, 148, 15, '#171c29');
      const size = clamp((side - 36) / 25.8, 9, 14);
      lines.forEach((line, i) => {
        const parts = line.split(/('[^']*'|0x[\da-f]+|\b\d+(?:\.\d+)?\b|true|false|\bthis\b|\w+3D)/g);
        let dx = x + Math.min(20, side * 0.044);
        for (const [j, part] of parts.entries()) {
          const color =
            j % 2 === 0
              ? '#eff2fc'
              : part.startsWith("'")
              ? '#a1e5c1'
              : part === 'this'
              ? '#d7b7fc'
              : '#8bb6ff';
          text(part, dx, codeY + 74 + (i - (lines.length - 1) / 2) * 23, size, color, 490, 'left', mono);
          dx += c.measureText(part).width;
        }
      });
      const by = codeY + 172;
      box(x, by, 145, 44, 10, blue);
      text(action, x + 72.5, by + 22, 14, '#fff', 600, 'center');
      target('try', action, run, x, by, 145, 44);
      const api = t('组件源码', 'View source');
      text(api + ' ↗', x + side, by + 22, 14, ink, 560, 'right');
      target('api', api, source + 'src/' + file + '.ts', x + side - 116, by, 116, 44);
      canvas.setAttribute('aria-label', name + ' · ' + value + '. ' + help);
      c.restore();
    };
  }
}
const guide = new Guide({
  canvas: $('page'),
  width: l.width,
  height: l.height,
  pixelRatio: Math.min(devicePixelRatio, 3),
});
const app = new Mot([guide, stage]);
function select(key) {
  if (bank(selected) !== bank(key) && !canvas.hidden) void stage.setState({ touch: bank(key) });
  if (selected !== key && location.protocol !== 'file:') {
    const hash = '#' + entries.find(([id]) => id === key)[2];
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
  }
  selected = key;
  void guide.view.requestPaint();
}
window.addEventListener('hashchange', () => select(selection()));
stage.notify = select;
function pick(e) {
  const rect = canvas.getBoundingClientRect();
  return stage.pickObject(e.clientX - rect.left, e.clientY - rect.top);
}
const kinds = new Map([
  [Knob3D, 'gain'],
  [Switch3D, 'power'],
  [Button3D, 'next'],
  [BarSeries3D, 'spectrum'],
  [Pad3D, 'pad'],
  [Segmented3D, 'mode'],
  [Slider3D, 'amount'],
  [Progress3D, 'mix'],
  [Indicator3D, 'led'],
]);
let drag;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.isPrimary) return;
  const picked = pick(e);
  const key = kinds.get(picked?.component?.constructor);
  if (key) {
    select(key);
    if (key === 'spectrum') stage.change.sample(picked.hit.instanceId);
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, yaw: stage.state.yaw, pitch: stage.state.pitch };
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) {
    if (e.pointerType === 'mouse' && !e.buttons) {
      const type = pick(e)?.component?.constructor;
      canvas.style.cursor = type === Knob3D ? 'ns-resize' : kinds.has(type) ? 'pointer' : 'grab';
    }
    return;
  }
  if (e.pointerId === drag.pointer) {
    void stage.setState({
      yaw: clamp(drag.yaw + (e.clientX - drag.x) * 0.008, -0.94, 0.94),
      pitch: clamp(drag.pitch + (e.clientY - drag.y) * 0.008, -0.95, 0.58),
    });
  }
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(name, (e) => {
    if (e.pointerId === drag?.pointer) {
      drag = undefined;
      canvas.style.cursor = 'grab';
    }
  });
}
canvas.addEventListener('keydown', (e) => {
  if (e.key === 'Home') void stage.setState(pose);
  else if (bank(selected) && e.key.startsWith('Arrow')) {
    const delta = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.05 : -0.05;
    if (selected === 'mode') stage.change.mode((stage.state.mode + (delta > 0 ? 1 : 2)) % 3);
    else if (selected === 'pad') {
      const axis = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 'x' : 'y';
      const point = stage.state.point;
      stage.change.point({ ...point, [axis]: clamp(point[axis] + delta, 0, 1) });
    } else stage.change.amount(clamp(stage.state.amount + delta, 0, 1));
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
    stage.change.gain(clamp(stage.state.gain + (e.key === 'ArrowUp' ? 0.05 : -0.05), 0, 1));
  else if (e.key === 'Enter' || e.key === ' ') detail()[4]();
  else return;
  e.preventDefault();
});
function resize() {
  l = layout();
  const { width, height, pixelRatio } = sceneSize();
  guide.resize(l.width, l.height, Math.min(devicePixelRatio, 3));
  stage.resize(width, height, pixelRatio);
}
const message = $('message');
function notice(text) {
  message.textContent = text;
  message.hidden = !text;
}
canvas.addEventListener('webglcontextlost', () => notice(t('图形上下文恢复中…', 'Restoring WebGL…')));
canvas.addEventListener('webglcontextrestored', () => notice(''));
try {
  app.render();
  window.addEventListener('resize', resize);
} catch (error) {
  if (canvas.getContext('webgl2')) throw error;
  canvas.hidden = true;
  canvas.style.display = 'none';
  $('reset').disabled = $('try').disabled = true;
  notice(
    t(
      '3D 预览需要 WebGL 2，可直接查看组件源码。',
      'The 3D preview requires WebGL 2. Source links remain available.'
    )
  );
}
window.addEventListener('pagehide', (e) => {
  if (e.persisted) return;
  window.removeEventListener('resize', resize);
  app.destroy();
});
