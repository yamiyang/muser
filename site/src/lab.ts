import { RemoteLayer } from './remote';
import { Pen, mono, sans } from './design';
import { ParticleField } from './particles';
import { t } from './locale';

export type Region = { x: number; y: number; w: number; h: number; label: string };
type Mode = 'particles' | 'lens' | 'bounds';
const tools: Mode[] = ['particles', 'lens', 'bounds'];
const names = [t('粒子场', 'Particles'), t('像素镜', 'Lens'), t('绘制边界', 'Bounds')];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const contains = (r: Region, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function dotMark(g: Pen, x: number, y: number, ink: string) {
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) g.circle(x + i * 5, y + j * 5, 1.9 - 0.42 * (Math.abs(i) + Math.abs(j)), ink);
}

export class CanvasLab {
  mode?: Mode;
  private field?: ParticleField;
  private layer = new RemoteLayer('particles', this.canvas, this.request);
  private stamp = '';
  private buttons: Region[] = [];
  private pointer = { x: 0, y: 0 };
  private pressed = false;
  private held = false;
  private leaving = 0;
  private zoom = 0;
  private down = -1;
  private swallow = false;
  private start = { x: 0, y: 0 };
  private source = document.createElement('canvas');
  private nextFrame = 0;
  private lastPaint = 0;
  regions: Region[] = [];
  constructor(readonly canvas: HTMLCanvasElement, private request: () => void, private clearFocus: () => void) {
    // The inspector owns input while active. Never click through a tool into a control.
    const capture = { capture: true };
    for (const type of ['mousedown', 'mouseup', 'mousemove', 'click', 'touchstart', 'touchmove', 'touchend']) {
      canvas.addEventListener(
        type,
        (e) => {
          if (type === 'click' && this.swallow) {
            this.swallow = false;
            e.stopImmediatePropagation();
            return;
          }
          if (!this.mode) return;
          e.stopImmediatePropagation();
          if (type === 'mousedown') e.preventDefault();
        },
        type.startsWith('touch') ? { capture: true, passive: true } : capture
      );
    }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.swallow = !!this.mode;
        if (!this.mode || !e.isPrimary) return;
        e.preventDefault();
        this.start = { x: e.clientX, y: e.clientY };
        this.down = this.button(e.clientX, e.clientY);
        this.pressed = this.down < 0;
        if (this.pressed) this.pointer = this.start;
        canvas.setPointerCapture(e.pointerId);
        this.request();
      },
      capture
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!this.mode || !e.isPrimary) return;
        const over = this.button(e.clientX, e.clientY);
        if (over < 0 || this.pressed) this.pointer = { x: e.clientX, y: e.clientY };
        canvas.style.cursor = over >= 0 ? 'pointer' : this.mode === 'particles' ? 'grab' : 'crosshair';
        this.request();
      },
      capture
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (!this.mode || !e.isPrimary) return;
        this.pressed = false;
        const selected = this.button(e.clientX, e.clientY);
        if (selected >= 0 && selected === this.down) {
          if (tools[selected]) this.open(tools[selected]);
          else this.close();
        } else if (this.mode === 'lens' && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) < 6) {
          this.zoom = (this.zoom + 1) % 3;
        }
        this.down = -1;
        this.request();
      },
      capture
    );
    canvas.addEventListener('pointercancel', () => {
      this.down = -1;
      this.pressed = false;
    });
    // Let focused controls consume Space first.
    window.addEventListener('keydown', (e) => {
      if (
        !this.mode &&
        e.code === 'Space' &&
        !e.repeat &&
        !e.defaultPrevented &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        this.open('particles', true);
      }
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
        if (!this.mode) return;
        if (e.key === 'Escape') this.close();
        else if (['1', '2', '3'].includes(e.key)) this.open(tools[Number(e.key) - 1]);
        else if (e.key === '+' || e.key === '=') this.zoom = (this.zoom + 1) % 3;
        else if (e.key === '-') this.zoom = (this.zoom + 2) % 3;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          this.pointer.x = clamp(this.pointer.x + (e.key === 'ArrowLeft' ? -10 : 10), 0, innerWidth - 1);
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
          this.pointer.y = clamp(this.pointer.y + (e.key === 'ArrowUp' ? -10 : 10), 0, innerHeight - 1);
        else if (e.code !== 'Space' && e.key !== 'Tab' && e.key !== 'Enter') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.request();
      },
      capture
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.code === 'Space' && this.held) this.close();
      },
      capture
    );
    window.addEventListener('blur', () => {
      if (this.held) this.close(true);
      this.pressed = false;
    });
  }

  open(mode: Mode = 'particles', held = false) {
    if (!this.mode) {
      this.clearFocus();
      this.pointer = {
        x: innerWidth * (innerWidth > 990 ? 0.71 : 0.55),
        y: innerHeight * (innerWidth > 990 ? 0.39 : 0.48),
      };
    }
    this.layer.clear();
    this.stamp = '';
    this.mode = mode;
    this.field = undefined;
    this.leaving = 0;
    this.held = held;
    this.pressed = false;
    this.canvas.style.touchAction = 'none';
    this.request();
  }
  close(immediate = false) {
    this.held = false;
    if (
      !immediate &&
      this.mode === 'particles' &&
      (this.field || this.layer.count) &&
      !reduced.matches &&
      !this.leaving
    ) {
      this.leaving = performance.now();
    } else {
      this.mode = undefined;
      this.layer.clear();
      const url = new URL(location.href);
      if (url.searchParams.has('lab')) {
        url.searchParams.delete('lab');
        try {
          history.replaceState(null, '', url);
        } catch {
          /* The offline viewer may block this. */
        }
      }
      this.leaving = 0;
      this.buttons = [];
      this.field = undefined;
      this.source.width = 1;
      this.source.height = 1;
      this.canvas.style.touchAction = '';
      this.canvas.style.cursor = 'default';
      cancelAnimationFrame(this.nextFrame);
      this.nextFrame = 0;
    }
    this.request();
  }
  fromURL() {
    const mode = new URL(location.href).searchParams.get('lab');
    if (mode === 'particles' || mode === 'lens' || mode === 'bounds') this.open(mode);
  }
  private button(x: number, y: number) {
    return this.buttons.findIndex((b) => contains(b, x, y));
  }
  actions() {
    return this.buttons.map((button, i) => ({
      ...button,
      cursor: 'pointer',
      label: tools[i] ? button.label : t('关闭实验室', 'Close Canvas Lab'),
      run: () => (tools[i] ? this.open(tools[i]) : this.close()),
    }));
  }
  private tick = (time: number) => {
    this.nextFrame = 0;
    if (this.mode !== 'particles') return;
    if (this.leaving && time - this.leaving > 520) {
      this.close(true);
      return;
    }
    if (time - this.lastPaint >= 24) {
      this.lastPaint = time;
      if (!this.layer.advance({ time })) this.request();
    } else this.nextFrame = requestAnimationFrame(this.tick);
  };

  paint(g: Pen, w: number, h: number, pr: number, dark: boolean, bar: number) {
    const mode = this.mode;
    if (!mode) return;
    const now = performance.now();
    const { c, p } = g;
    const x = (this.pointer.x = clamp(this.pointer.x, 0, w - 1));
    const y = (this.pointer.y = clamp(this.pointer.y, 0, h - 1));
    const regions = [...this.regions, ...g.actions].filter(
      (r) => r.y < h && r.y + r.h > 0 && r.w > 1 && r.h > 1
    );
    g.record = undefined;
    const target = regions
      .filter((r) => contains(r, x, y) && (y >= bar || r.y + r.h <= bar + 2))
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    const info = target
      ? target.label + '  ·  ' + Math.floor(x - target.x) + ', ' + Math.floor(y - target.y)
      : 'Canvas  ·  ' + Math.floor(x) + ', ' + Math.floor(y);
    c.save();
    let hint = '';
    if (mode === 'particles') {
      const stamp = [scrollY, w, h, pr, dark].join('/');
      if (this.stamp !== stamp) {
        this.layer.clear();
        this.field = undefined;
        this.stamp = stamp;
        this.lastPaint = now;
      }
      const fade = this.leaving ? clamp((now - this.leaving - 260) / 260, 0, 1) : 0;
      c.globalAlpha = 1 - fade;
      const renderer = this.layer.paint(
        c,
        0,
        0,
        w,
        h,
        pr,
        {
          kind: 'particles',
          time: this.lastPaint,
          bg: p.bg,
          x,
          y,
          pressed: this.pressed,
          reduced: reduced.matches,
          release: this.leaving,
        },
        () => ({ pixels: ParticleField.sample(this.canvas, w, h), dark })
      );
      if (renderer === 'local') {
        this.field ??= new ParticleField(ParticleField.sample(this.canvas, w, h), w, h, dark);
        c.fillStyle = p.bg;
        c.fillRect(0, 0, w, h);
        this.field.paint(c, now, x, y, this.pressed, reduced.matches, this.leaving);
      }
      c.globalAlpha = 1;
      const count = this.field?.count ?? this.layer.count;
      hint =
        renderer === 'loading'
          ? t('正在采样画面', 'Sampling the canvas')
          : count.toLocaleString('en-US') + t(' 个粒子  ·  按住拖动', ' dots  ·  Drag to stir');
      if (!this.nextFrame && (!reduced.matches || this.leaving || this.pressed))
        this.nextFrame = requestAnimationFrame(this.tick);
    } else if (mode === 'lens') {
      this.lens(g, w, h, pr, info);
      hint = t('移动查看像素  ·  轻点切换倍率', 'Move to inspect  ·  Tap to zoom');
    } else {
      for (const box of regions) {
        if (box === target || (box.y + box.h <= bar && box.y < 0)) continue;
        g.box(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1, 0, '', p.accent + '88');
      }
      if (target) {
        const { x: tx, y: ty, w: tw, h: th } = target;
        c.setLineDash([3, 4]);
        g.line(0, ty, w, ty, p.accent);
        g.line(tx, 0, tx, h, p.accent);
        c.setLineDash([]);
        c.lineWidth = 2;
        g.box(tx, ty, tw, th, 1, p.accent + '19', p.accent);
        for (const xx of [tx, tx + tw])
          for (const yy of [ty, ty + th]) g.box(xx - 3, yy - 3, 6, 6, 1, p.surface, p.accent);
        const label = target.label + '  ·  ' + Math.round(tw) + ' × ' + Math.round(th);
        this.tag(g, label, tx + tw / 2, ty < 43 ? ty + th + 19 : ty - 19, w, h);
      }
      hint = info;
    }
    c.restore();
    if (!this.leaving) this.dock(g, w, h, hint);
  }

  private tag(g: Pen, text: string, x: number, y: number, w: number, h: number) {
    const tw = Math.min(w - 20, g.width(text, 12, 550, mono) + 24);
    const cx = clamp(x, tw / 2 + 8, w - tw / 2 - 8);
    const cy = clamp(y, 19, h - 18);
    g.box(cx - tw / 2, cy - 14, tw, 28, 7, '#21211f');
    g.text(text, cx, cy, 12, '#fff', 550, 'center', mono, tw - 14);
  }

  private lens(g: Pen, w: number, h: number, pr: number, info: string) {
    const { x, y } = this.pointer;
    const { c, p } = g;
    const zoom = [4, 10, 18][this.zoom];
    const radius = Math.floor(Math.min(120, w * 0.235, h * 0.2));
    const unit = zoom / pr,
      n = Math.ceil(radius / unit) + 1;
    const size = 2 * n + 1;
    const src = this.source;
    if (src.width !== size || src.height !== size) src.width = src.height = size;
    const s = src.getContext('2d', { willReadFrequently: true })!;
    s.fillStyle = p.bg;
    s.fillRect(0, 0, size, size);
    s.drawImage(this.canvas, Math.floor(x * pr) - n, Math.floor(y * pr) - n, size, size, 0, 0, size, size);
    const [red, green, blue] = s.getImageData(n, n, 1, 1).data;
    const hex =
      '#' +
      [red, green, blue]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    // Near an edge the lens shifts inward, keeping the source pixel visible at the crosshair.
    const cx = clamp(x, radius + 10, w - radius - 10);
    const cy = clamp(y, radius + 10, h - radius - 10);
    if (cx !== x || cy !== y) g.line(cx, cy, x, y, p.accent, 1.5);
    c.save();
    c.shadowColor = '#12090055';
    c.shadowBlur = 22 * pr;
    c.shadowOffsetY = 8 * pr;
    g.circle(cx, cy, radius + 6, p.surface);
    c.restore();
    c.save();
    c.beginPath();
    c.arc(cx, cy, radius, 0, 2 * Math.PI);
    c.clip();
    c.imageSmoothingEnabled = false;
    const span = size * unit;
    c.drawImage(src, cx - span / 2, cy - span / 2, span, span);
    if (zoom >= 10) {
      for (let i = 0; i <= size; i++) {
        const d = (i - size / 2) * unit;
        g.line(cx + d, cy - radius, cx + d, cy + radius, '#68686345', 0.7);
        g.line(cx - radius, cy + d, cx + radius, cy + d, '#68686345', 0.7);
      }
    }
    const ink = red * 0.3 + green * 0.59 + blue * 0.11 > 138 ? '#1a1a19' : '#fff';
    g.box(cx - unit / 2, cy - unit / 2, unit, unit, 0, '', ink);
    for (const dir of [1, -1]) {
      g.line(cx + dir * (unit / 2 + 3), cy, cx + dir * (unit / 2 + 12), cy, ink, 1.4);
      g.line(cx, cy + dir * (unit / 2 + 3), cx, cy + dir * (unit / 2 + 12), ink, 1.4);
    }
    c.restore();
    c.beginPath();
    c.arc(cx, cy, radius, 0, Math.PI * 2);
    c.strokeStyle = p.accent;
    c.lineWidth = 1.8;
    c.stroke();
    g.circle(x, y, 2.2, p.accent);
    const above = cy + radius + 72 > h - 100;
    const readout = above ? cy - radius - 24 : cy + radius + 24;
    this.tag(g, zoom + '×  ' + hex + '  ·  ' + info, cx, readout, w, h);
  }

  private dock(g: Pen, w: number, h: number, hint: string) {
    const compact = w < 480;
    const bw = Math.min(w - 20, compact ? 345 : 422);
    const bh = compact ? 48 : 52;
    const y = h - bh - (compact ? 18 : 26);
    const x = (w - bw) / 2;
    const col = (bw - 56) / 3;
    const bg = '#15171c';
    const c = g.c;
    this.tag(g, hint, w / 2, y - 23, w, h);
    c.save();
    c.shadowColor = '#10162a36';
    c.shadowBlur = 26;
    c.shadowOffsetY = 8;
    g.box(x, y, bw, bh, bh / 2, bg);
    c.restore();
    g.box(x + 0.5, y + 0.5, bw - 1, bh - 1, bh / 2, '', '#ffffff40');
    this.buttons = names.map((label, i) => {
      const bx = x + 6 + i * col;
      const active = this.mode === tools[i];
      if (active) g.box(bx, y + 6, col, bh - 12, (bh - 12) / 2, g.p.accent);
      const center = bx + col / 2;
      const cy = y + bh / 2;
      const iconX = center - g.width(label, compact ? 12 : 14, 550) / 2 - 7;
      if (i === 0) dotMark(g, iconX, cy, 'white');
      if (i === 1) {
        c.beginPath();
        c.arc(iconX - 1, cy - 1, 5, 0, Math.PI * 2);
        c.strokeStyle = 'white';
        c.lineWidth = 1.5;
        c.stroke();
        g.line(iconX + 3, cy + 3, iconX + 7, cy + 7, 'white', 1.5);
      }
      if (i === 2) g.box(iconX - 6, cy - 6, 12, 12, 1, '', 'white');
      g.text(label, center + 10, cy, compact ? 12 : 14, 'white', 550, 'center', sans, col - 26);
      return { x: bx, y, w: col, h: bh, label };
    });
    const cx = x + bw - 25,
      cy = y + bh / 2;
    g.line(cx - 5, cy - 5, cx + 5, cy + 5, 'white', 1.6);
    g.line(cx + 5, cy - 5, cx - 5, cy + 5, 'white', 1.6);
    this.buttons.push({ x: cx - 23, y, w: 46, h: bh, label: 'Esc' });
  }
}
