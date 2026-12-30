import { Pen, sans } from './design';
import { en, t } from './locale';

type Pose = { yaw: number; pitch: number; roll: number; split: number };
type State = Pose & { city: number; time: number };
type Hit = { x: number; y: number; dispatch(event: Event): void };
type Phone = {
  frame: HTMLCanvasElement;
  spatial: boolean;
  state: State;
  change(patch: Partial<State>): void;
  pick(x: number, y: number): Hit | undefined;
  destroy(): void;
};
declare function loadPhone(): { createPhone(en: boolean, ratio: number, notify: () => void): Phone };
let api: ReturnType<typeof loadPhone> | undefined;
const home = { split: 0, yaw: -0.39, pitch: 0.1, roll: -0.115 };
const tau = Math.PI * 2;
const clamp = (v: number, l: number, h: number) => Math.max(l, Math.min(h, v));
type Rect = { x: number; y: number; w: number; h: number };
type Drag = Pose & { id: number; x: number; y: number; start?: Hit; moving: boolean; adjust: boolean };
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

export class PhoneDemo {
  private phone?: Phone;
  private ratio = 0;
  private bounds?: Rect;
  private drag?: Drag;
  private raf = 0;
  private previous?: State;
  private destination?: Pose;
  private suppressClick = false;
  constructor(
    private canvas: HTMLCanvasElement,
    private render: () => void,
    private localY: (y: number) => number,
    private blocked: (y: number) => boolean
  ) {
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('lostpointercapture', this.cancel);
    // A drag may end over a navigation link or a device action.
    canvas.addEventListener(
      'click',
      (e) => {
        if (this.suppressClick && e.detail) {
          e.stopImmediatePropagation();
          this.suppressClick = false;
        }
      },
      true
    );
  }
  hide() {
    this.bounds = undefined;
    this.cancel();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  destroy() {
    this.hide();
    if (this.phone) {
      this.previous = { ...this.phone.state, ...this.destination };
      this.destination = undefined;
      this.phone.destroy();
      this.phone = undefined;
    }
  }
  private sample(x: number, y: number) {
    const b = this.bounds;
    if (!b || this.blocked(y)) return;
    y = this.localY(y);
    if (x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h) return;
    return { hit: this.phone?.pick((x - b.x) / b.w, (y - b.y) / b.h) };
  }
  cursor(x: number, y: number) {
    const point = this.sample(x, y);
    if (!point) return;
    return this.drag?.moving && !this.drag.adjust
      ? 'grabbing'
      : point.hit
      ? 'pointer'
      : this.phone?.spatial && !this.phone.state.split
      ? 'grab'
      : 'default';
  }
  private down = (e: PointerEvent) => {
    this.suppressClick = false;
    if (!this.phone || e.button !== 0 || !e.isPrimary) return;
    const point = this.sample(e.clientX, e.clientY);
    if (!point) return;
    if (this.raf) return;
    const { yaw, pitch, roll, split } = this.phone.state;
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      yaw,
      pitch,
      roll,
      split,
      start: point.hit,
      moving: false,
      adjust: !!point.hit && point.hit.y >= 595 && point.hit.y < 715,
    };
    this.canvas.setPointerCapture(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    const d = this.drag,
      b = this.bounds,
      p = this.phone;
    if (!d || !p || !b || e.pointerId !== d.id) return;
    if (this.blocked(e.clientY)) {
      this.cancel();
      return;
    }
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moving && Math.hypot(dx, dy) < 5) return;
    if (!d.moving && e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) return;
    d.moving = this.suppressClick = true;
    if (d.adjust) {
      const hit = this.sample(e.clientX, e.clientY)?.hit;
      if (hit && hit.y >= 595 && hit.y < 715) hit.dispatch(new MouseEvent('click'));
    } else if (p.spatial && !d.split) {
      p.change({
        yaw: d.yaw + (dx * 5.6) / b.w,
        pitch: clamp(d.pitch + (dy * 2.8) / b.h, -0.9, 0.9),
        roll: d.roll * 0.75,
      });
    }
  };
  private up = (e: PointerEvent) => {
    const d = this.drag,
      p = this.phone;
    if (!d || !p || e.pointerId !== d.id) return;
    this.cancel();
    if (this.blocked(e.clientY)) return;
    if (!d.moving) {
      const hit = this.sample(e.clientX, e.clientY)?.hit;
      if (hit && d.start) {
        if (hit.y < 580) p.change({ time: (p.state.time + 1) % 5 });
        else hit.dispatch(new MouseEvent('click'));
      } else if (Math.cos(p.state.yaw) < 0) this.turn(home);
    } else if (!d.split && !d.adjust && Math.abs(Math.cos(p.state.yaw)) < 0.32) {
      this.turn(
        Math.cos(p.state.yaw) < 0 ? { split: 0, yaw: Math.PI - 0.28, pitch: -0.06, roll: 0.085 } : home
      );
    }
  };
  private cancel = (e?: PointerEvent) => {
    if (e && e.pointerId !== this.drag?.id) return;
    const d = this.drag;
    this.drag = undefined;
    if (d && this.canvas.hasPointerCapture(d.id)) this.canvas.releasePointerCapture(d.id);
  };
  private turn(to: Pose) {
    const p = this.phone;
    if (!p || !p.spatial) return;
    cancelAnimationFrame(this.raf);
    this.destination = to;
    const start = performance.now();
    const { yaw, pitch, roll, split } = p.state;
    const delta = to.yaw - yaw - tau * Math.round((to.yaw - yaw) / tau);
    const frame = (now: number) => {
      if (this.phone !== p) return;
      const f = reduce.matches ? 1 : clamp((now - start) / 570, 0, 1);
      const k = f * f * (3 - 2 * f);
      p.change({
        split: split + (to.split - split) * k,
        yaw: f === 1 ? to.yaw : yaw + delta * k,
        pitch: pitch + (to.pitch - pitch) * k,
        roll: roll + (to.roll - roll) * k,
      });
      if (f === 1) this.destination = undefined;
      this.raf = f < 1 ? requestAnimationFrame(frame) : 0;
    };
    frame(start);
  }
  prepare(dpr: number) {
    if (this.phone && dpr !== this.ratio) this.destroy();
    if (!this.phone) {
      api ??= loadPhone();
      this.ratio = dpr;
      this.phone = api.createPhone(en, dpr, this.render);
      if (this.previous) this.phone.change(this.previous);
    }
    // Complete interrupted turns on re-entry. Invisible phones never tick.
    if (this.destination && !this.raf) {
      this.phone.change(this.destination);
      this.destination = undefined;
    }
    return this.phone.state;
  }
  paint(g: Pen, x: number, y: number, w: number, h: number) {
    const p = this.phone!;
    const cx = x + w * 0.5,
      cy = y + (h - 53) * 0.5;
    const height = Math.min(h - 61, w * 1.28);
    const width = (height * 490) / 620;
    const b = (this.bounds = { x: cx - width / 2, y: cy - height / 2, w: width, h: height });

    g.c.save();
    g.c.beginPath();
    g.c.roundRect(x, y, w, h - 53, 15);
    g.c.clip();
    g.c.shadowColor = '#00000040';
    g.c.shadowOffsetX = height * 0.028 * g.c.getTransform().a;
    g.c.shadowOffsetY = height * 0.033 * g.c.getTransform().a;
    g.c.shadowBlur = height * 0.024 * g.c.getTransform().a;
    g.c.drawImage(p.frame, b.x, b.y, b.w, b.h);
    g.c.restore();
    g.record?.({ ...b, label: 'ThreeStage / WeatherApp' });
    const row = y + h - 22;
    if (!p.spatial) {
      g.text(
        t('轻触屏幕，切换地点与时段', 'Tap the screen to explore the forecast'),
        cx,
        row,
        13,
        g.p.body,
        500,
        'center',
        sans,
        w
      );
      return;
    }
    const back = Math.cos(p.state.yaw) < 0,
      split = p.state.split > 0.5;
    const button = (x: number, label: string, detach: boolean, run: () => void) => {
      const bw = en ? (detach ? 112 : 92) : 110;
      const hot = g.action(x - bw / 2, row - 21, bw, 42, label, run);
      const ink = g.face(x - bw / 2, row - 17, bw, 34, label, hot);
      if (detach) g.icon('layers', x - bw / 2 + 20, row, ink, 16);
      else {
        const c = g.c;
        c.save();
        c.translate(x - bw / 2 + 21, row);
        c.lineWidth = 1.4;
        c.lineCap = 'round';
        c.strokeStyle = ink;
        c.beginPath();
        c.ellipse(0, 0, 8, 4, 0, 0.28, 5.72);
        c.stroke();
        c.beginPath();
        c.moveTo(3, -1);
        c.lineTo(7, -2);
        c.lineTo(5, -5.6);
        c.stroke();
        c.restore();
      }
      g.text(label, x + 11, row, 13, ink, 540, 'center');
    };
    const note = split
      ? t('点击左侧屏幕切换时段', 'Tap the display to change time')
      : back
      ? t('拖动旋转，点击回正', 'Drag to turn or tap to reset')
      : t('点击屏幕，拖动旋转', 'Tap the screen or drag to rotate');
    const wide = w > 454;
    if (wide) g.text(note, x, row, 13, g.p.body, 460);
    const center = wide ? x + w - (en ? 106 : 115) : cx;
    if (split) {
      button(wide ? x + w - 56 : cx, t('装回屏幕', 'Reattach'), true, () => this.turn(home));
      const labelY = cy + height * 0.427;
      for (const dx of [-1, 1]) g.box(cx + dx * width * 0.242 - 41, labelY - 11, 82, 22, 0, '#101010');
      g.text('Canvas 2D', cx - width * 0.242, labelY, 12, '#fff', 580, 'center');
      g.text('Three.js', cx + width * 0.242, labelY, 12, '#fff', 580, 'center');
    } else if (back) {
      button(wide ? x + w - 56 : cx, t('回到正面', 'Front'), false, () => this.turn(home));
    } else {
      button(center - 60, t('分离屏幕', 'Detach'), true, () => this.turn({ ...home, split: 1 }));
      button(center + 60, t('翻转手机', 'Flip'), false, () =>
        this.turn({ split: 0, yaw: Math.PI - 0.28, pitch: -0.06, roll: 0.085 })
      );
    }
  }
}
