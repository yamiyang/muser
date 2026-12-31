import { Element, useElement } from 'motmot/core';

const ink = '#10151e';
const paper = '#fffef3';
const silver = '#b9bfca';
const blue = '#193ddf';
const labels = [
  ['你好，世界', 'Hello World'],
  ['漓江风帆', 'Li River'],
  ['银河漫游', 'Orbit'],
];
const rate = (level) => 2 ** ((level - 50) / 50);

function rect(c, x, y, w, h, color = ink) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

// One corner step per side, in the coordinate system of the current sprite.
function bevel(c, x, y, w, h, color, cut = 1) {
  rect(c, x + cut, y, w - cut * 2, h, color);
  rect(c, x, y + cut, w, h - cut * 2, color);
}

function label(c, text, x, y, size, align = 'left') {
  c.font = '700 ' + size + 'px "Helvetica Neue",Arial,"PingFang SC",sans-serif';
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.fillStyle = ink;
  c.fillText(text, x, y);
}

function star(c, x, y, r, color) {
  rect(c, x - r, y, r * 2 + 1, 1, color);
  rect(c, x, y - r, 1, r * 2 + 1, color);
  if (r >= 3) rect(c, x - 1, y - 1, 3, 3, color);
}

// Each cel uses a 100 x 40 pixel grid. No interpolated positions, even at
// fractional playback speeds. The curved glass handles projection separately.
function hello(c, frame) {
  const blink = frame % 43 === 24 || frame % 43 === 25;
  const bob = Math.round(Math.sin((frame * Math.PI) / 12));
  const wave = Math.round(3 * Math.sin((frame * Math.PI) / 7));
  for (const [x, y, r] of [
    [9, 21, 2],
    [19, 10, 3],
    [26, 16, 1],
    [87, 25, 3],
    [92, 11, 1],
  ]) {
    star(c, x, y, r - (frame % 12 === 4 ? 1 : 0), r === 3 ? blue : ink);
  }
  bevel(c, 26, 35, 46, 3, silver);
  // Feet and the two arms behind the case.
  for (const x of [36, 52]) {
    rect(c, x + 3, 30, 5, 4);
    bevel(c, x, 32, 12, 5, ink);
    rect(c, x + 2, 33, 5, 1, paper);
  }
  c.save();
  c.translate(0, bob);
  rect(c, 26, 20, 7, 4);
  rect(c, 25, 22, 4, 5);
  bevel(c, 23, 25, 8, 7, ink);
  bevel(c, 24, 26, 6, 5, paper);
  rect(c, 28, 27, 2, 1);
  rect(c, 66, 19, 10, 4);
  rect(c, 73, 17, 4, 5);
  rect(c, Math.min(73, 73 + wave), 15, 4 + Math.abs(wave), 4);
  // Raised glove and motion marks.
  c.save();
  c.translate(76 + wave, 5);
  bevel(c, -5, 2, 12, 10, ink, 2);
  bevel(c, -7, 5, 5, 5, ink);
  bevel(c, -6, 6, 5, 3, paper);
  for (const [x, y] of [
    [-4, -2],
    [0, -2],
    [4, -1],
  ]) {
    bevel(c, x - 1, y, 5, 7, ink);
    bevel(c, x, y + 1, 3, 6, paper);
  }
  bevel(c, -4, 4, 10, 7, paper, 2);
  rect(c, 8, -1, 2, 1);
  rect(c, 10, 0, 2, 2);
  rect(c, 12, 2, 1, 3);
  c.restore();
  // A compact little computer with its own blue display.
  bevel(c, 30, 3, 38, 30, ink, 2);
  bevel(c, 32, 5, 34, 26, silver);
  bevel(c, 32, 5, 31, 25, paper);
  bevel(c, 34, 7, 28, 19, ink, 2);
  bevel(c, 36, 9, 24, 15, blue);
  for (const x of [41, 52]) rect(c, x, blink ? 15 : 11, 3, blink ? 1 : 5, paper);
  rect(c, 42, 18, 2, 2, paper);
  rect(c, 52, 18, 2, 2, paper);
  rect(c, 44, 20, 8, 2, paper);
  rect(c, 35, 27, 3, 2, blue);
  rect(c, 51, 27, 10, 2);
  c.restore();
}

function river(c, frame) {
  const shift = frame % 100;
  // Limestone peaks, the sun and a boat on the Li River.
  for (let y = -5; y <= 5; y++) {
    const w = Math.round(Math.sqrt(30 - y * y));
    rect(c, 69 - w, 8 + y, w * 2, 1, blue);
  }
  for (const [x, h, w] of [
    [0, 14, 18],
    [21, 18, 13],
    [35, 8, 12],
    [84, 23, 10],
    [95, 16, 11],
  ]) {
    for (let y = 0; y < h; y++) {
      const span = Math.round(w * Math.sqrt(y / h) * (0.86 + Math.sin(y * 2.4) * 0.06));
      rect(c, x - span, 26 - h + y, 2 * span + 1, 1, silver);
      rect(c, x - span, 26 - h + y, span + 1, 1);
    }
  }
  rect(c, 0, 26, 100, 1, silver);
  for (let n = 0; n < 17; n++) rect(c, (n * 17 + 100 - shift) % 100, 28 + (n % 11), 7, 1, blue);
  c.save();
  c.translate(49 + Math.round(7 * Math.sin(frame / 14)), Math.round(Math.sin(frame / 4)));
  rect(c, -1, 4, 2, 25);
  for (let y = 0; y < 19; y++) {
    const w = Math.round((1 - (y / 19 - 1) ** 2) * 15);
    rect(c, 2, 7 + y, w, 1, blue);
    if (y % 5 === 2) rect(c, 2, 7 + y, w, 1);
    rect(c, -3 - (y >> 1), 7 + y, 1 + (y >> 1), 1);
  }
  for (let y = 0; y < 5; y++) rect(c, y - 18, 28 + y, 38 - y * 2, 1);
  c.restore();
}

function orbit(c, frame) {
  rect(c, 0, 0, 100, 40, blue);
  for (let i = 0; i < 20; i++)
    star(c, (i * 37 + 100 - (frame % 100)) % 100, (i * 17 + frame + 3) % 40, i % 4 ? 0 : 2, paper);
  c.save();
  c.translate(50 + Math.round(2 * Math.sin(frame / 8)), 2);
  const flame = [6, 4, 8, 5][frame % 4];
  for (let y = 0; y < flame; y++) {
    const w = Math.ceil((flame - y) * 0.7);
    rect(c, -w, 29 + y, w * 2, 1, '#ffc751');
  }
  for (let y = 0; y < 30; y++) {
    const w = Math.min(9, 1 + y, 35 - y);
    const fin = y > 15 ? Math.min(15, y - 7) : 0;
    if (fin) rect(c, -fin, y, 2 * fin, 1);
    rect(c, -w - 1, y, w * 2 + 2, 1);
    if (y > 1 && y < 28) rect(c, -w + 1, y, w * 2 - 2, 1, y < 8 ? '#f45b47' : paper);
  }
  bevel(c, -5, 11, 10, 10, ink, 2);
  bevel(c, -3, 13, 6, 6, blue);
  rect(c, -2, 14, 2, 2, paper);
  c.restore();
}

const scenes = [hello, river, orbit];

function desktop(c) {
  rect(c, 0, 0, 480, 360, silver);
  for (let y = 0; y < 360; y += 4) {
    for (let x = y % 8; x < 480; x += 8)
      if (x < 30 || x > 450 || y < 20 || y > 334) rect(c, x, y, 3, 3, blue);
  }
  rect(c, 31, 24, 425, 318);
  rect(c, 24, 17, 425, 318);
  rect(c, 27, 20, 419, 312, paper);
  for (let y = 28; y <= 48; y += 5) {
    rect(c, 36, y, 115, 2);
    rect(c, 329, y, 111, 2);
  }
  label(c, 'Pixel Studio', 240, 39, 25, 'center');
  rect(c, 27, 56, 419, 3);
  rect(c, 27, 220, 419, 3);
  rect(c, 27, 294, 419, 3);
}

// Reuse the frame and the controls until their own state changes.
class Desktop extends Element {
  render() {
    return ({ ctx: c }) => {
      c.scale(this.PR, this.PR);
      desktop(c);
      const { track, playing, level, en, pressed } = this.props;
      controls(c, track, playing, level, en, pressed);
    };
  }
}

function controls(c, track, playing, level, en, pressed) {
  for (const [i, x] of [83, 157, 231].entries()) {
    const down = pressed === i;
    bevel(c, x - 31, 235, 63, 51, ink, 4);
    const y = 258 + (down ? 3 : 0);
    bevel(c, x - 31, y - 25, 63, 49, ink, 4);
    bevel(c, x - 28, y - 22, 57, 43, i === 1 ? blue : down ? silver : paper, 3);
    c.save();
    c.translate(x, y);
    if (i === 0) c.scale(-1, 1);
    if (i === 1 && playing) {
      rect(c, -12, -13, 8, 26, paper);
      rect(c, 4, -13, 8, 26, paper);
    } else {
      const main = i === 1;
      for (let j = 0; j < 7; j++) {
        const h = 14 - j * 2;
        rect(c, main ? j * 4 - 10 : j * 3 - 13, -h, main ? 4 : 3, h * 2, main ? paper : ink);
      }
      if (!main) rect(c, 9, -14, 5, 28);
    }
    c.restore();
  }
  // Tap the speedometer to return to normal speed.
  c.save();
  c.translate(293, 260);
  c.scale(2, 2);
  bevel(c, -8, -7, 16, 13, ink, 3);
  bevel(c, -6, -5, 12, 9, paper, 2);
  rect(c, -2, 0, 4, 4);
  const slope = Math.round((level - 50) / 15);
  for (let y = 0; y <= 4; y++) rect(c, Math.round((y * slope) / 4) - 1, -y, 2, 1);
  c.restore();
  rect(c, 322, 255, 99, 6);
  for (let i = 0; i < 5; i++) rect(c, 321 + Math.round(24.5 * i), 266, 2, i === 2 ? 8 : 5);
  const thumb = Math.round(322 + level * 0.98);
  bevel(c, thumb - 10, 240, 21, 36, ink, 2);
  rect(c, thumb - 7, 243, 15, 30, pressed === 4 ? blue : paper);
  rect(c, thumb - 1, 249, 3, 18);
  label(c, '0' + (track + 1) + '   ' + labels[track][+en], 52, 314, 19);
  label(c, (en ? 'Speed ' : '速度 ') + Number(rate(level).toFixed(2)) + '×', 424, 314, 18, 'right');
}

function hit(x, y) {
  if (x > 25 && x < 450 && y > 58 && y < 221) return 1;
  if (y < 225 || y > 292 || x < 43 || x > 436) return -1;
  return x < 120 ? 0 : x < 194 ? 1 : x < 269 ? 2 : x < 308 ? 3 : 4;
}

const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
export class ClassicApp extends Element {
  state = { frame: 0, pressed: -1 };

  controlAt(x, y) {
    return hit(x, y);
  }

  created() {
    this.addEventListener('mousedown', ({ x, y }) => {
      this.held = hit(x, y);
      void this.setState({ pressed: this.held });
      if (this.held === 4) this.seek(x);
    });
    this.addEventListener('mousemove', ({ x }) => {
      if (this.held === 4) this.seek(x);
    });
    this.addEventListener('mouseup', () => this.release());
    this.addEventListener('mouseleave', () => this.release());
    this.addEventListener('click', ({ x, y }) => {
      const control = hit(x, y);
      const { track, playing, act } = this.props;
      if (control === 0 || control === 2) {
        const direction = control === 0 ? -1 : 1;
        act({ track: (track + direction + scenes.length) % scenes.length });
      } else if (control === 1) act({ playing: !playing });
      else if (control === 3) act({ level: 50 });
      else if (control === 4) this.seek(x);
    });
  }

  seek(x) {
    const level = Math.max(0, Math.min(100, Math.round((x - 322) / 0.98)));
    if (level !== this.props.level) this.props.act({ level });
  }

  release() {
    this.held = -1;
    if (this.state.pressed !== -1) void this.setState({ pressed: -1 });
  }

  // Visibility controls the clock. Only a playback command changes the
  // button, so scrolling cannot restart a scene the visitor has paused.
  active = true;
  setActive(active) {
    if (active === this.active) return;
    this.active = active;
    this.scheduleFrame();
  }

  finish() {
    this.setActive(false);
    this.release();
  }

  scheduleFrame() {
    clearTimeout(this.timer);
    if (!this.active || !this.props.playing) return;
    const interval = 1000 / ((reduce.matches ? 6 : 15) * rate(this.props.level));
    const due = performance.now() + interval;
    const advance = () => {
      if (this.disposed || !this.active || !this.props.playing) return;
      const remaining = due - performance.now();
      if (remaining > 0) this.timer = setTimeout(advance, Math.ceil(remaining));
      else void this.setState({ frame: this.state.frame + 1 });
    };
    this.timer = setTimeout(advance, Math.ceil(interval));
  }

  destroyed() {
    clearTimeout(this.timer);
  }

  render() {
    const background = useElement(Desktop, { key: 'desktop', width: 480, height: 360 });
    return ({ ctx: c }) => {
      const { track, playing, level, en } = this.props;
      const { frame, pressed } = this.state;
      background({ track, playing, level, en, pressed }).paste({ x: 0, y: 0 });
      c.scale(this.PR, this.PR);
      c.save();
      c.translate(40, 60);
      c.scale(4, 4);
      c.beginPath();
      c.rect(0, 0, 100, 40);
      c.clip();
      scenes[track](c, frame);
      c.restore();
      this.scheduleFrame();
    };
  }
}
