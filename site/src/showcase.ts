import type { Sampler } from './spatial';
import { Pen, sans } from './design';
import { en, t } from './locale';

type Pose = { yaw: number; pitch: number; roll: number; split: number };
type State = Pose & { city?: number; time?: number; track?: number; playing?: boolean; level?: number };
type Hit = { x: number; y: number; dispatch(event: Event): void };
type Accessory = {
  props: { value?: number; onChange?(value: number): void; onPress?(): void };
  press?(down: boolean): void;
};
type Device = {
  accessory?(x: number, y: number): Accessory | undefined;
  frame: HTMLCanvasElement;
  spatial: boolean;
  panel: {
    position?: { city: number; time: number };
    controlAt?(x: number, y: number): number;
    finish(): void;
    setActive?(active: boolean): void;
  };
  state: State;
  change(patch: Partial<State>): void;
  pick(x: number, y: number): Hit | undefined;
  destroy(): void;
};
type Factory = (en: boolean, ratio: number, notify: () => void) => Device;
declare function loadDevices(): {
  createPhone: Factory;
  createClassic(en: boolean, ratio: number, notify: () => void, playing: boolean): Device;
  createDesktop: Factory;
  createStudio(en: boolean, ratio: number, notify: () => void): Sampler | undefined;
};
let api: ReturnType<typeof loadDevices> | undefined;
export const devices = () => (api ??= loadDevices());
const preferPhone = new URL(location.href).searchParams.get('demo') === 'phone';
const classicFront = { split: 0, yaw: -0.39, pitch: 0.2, roll: 0 };
const classicBack = { ...classicFront, yaw: Math.PI - 0.39 };
const phoneFront = { split: 0, yaw: -0.29, pitch: 0.055, roll: -0.105 };
const phoneBack = { split: 0, yaw: Math.PI - 0.28, pitch: -0.06, roll: 0.085 };
const tau = Math.PI * 2;
const clamp = (v: number, l: number, h: number) => Math.max(l, Math.min(h, v));
type Rect = { x: number; y: number; w: number; h: number };
type Drag = Pose & {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  start?: Hit;
  moving: boolean;
  adjust: boolean;
  control?: number;
  hardware?: Accessory;
  speed?: number;
};
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

export class Showcase {
  private device?: Device;
  private ratio = 0;
  private bounds?: Rect & { clipLeft: number; clipBottom: number };
  private drag?: Drag;
  private raf = 0;
  private previous: Partial<Record<'desktop' | 'home', State>> = {};
  private preview = false;
  private get scene() {
    return this.preview ? 'desktop' : 'home';
  }
  private get classic() {
    return this.preview || !preferPhone;
  }
  private get home() {
    return this.classic ? classicFront : phoneFront;
  }
  private get rear() {
    return this.classic ? classicBack : phoneBack;
  }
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
    window.addEventListener('blur', () => this.cancel());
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
  syncPlayback(visible: boolean) {
    const b = this.bounds;
    const device = this.device;
    if (!b || !device?.panel.setActive) return;
    device.panel.setActive(
      visible && !document.hidden && b.y + b.h > this.localY(0) && b.y < this.localY(innerHeight) &&
      (device.state.split > 0 || Math.cos(device.state.yaw) > 0)
    );
  }
  reduceMotion() {
    if (this.device?.state.playing) this.device.change({ playing: false });
    if (this.previous.home) this.previous.home.playing = false;
  }
  hide() {
    this.bounds = undefined;
    this.cancel();
    this.device?.panel.finish();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  destroy() {
    this.hide();
    if (this.device) {
      const state = { ...this.device.state, ...this.destination };
      if (this.preview) state.playing = false;
      this.previous[this.scene] = state;
      this.destination = undefined;
      this.device.destroy();
      this.device = undefined;
    }
  }
  private sample(x: number, y: number) {
    const b = this.bounds;
    if (!b || this.blocked(y)) return;
    y = this.localY(y);
    if (x < b.clipLeft || x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h || y >= b.clipBottom) return;
    const u = (x - b.x) / b.w,
      v = (y - b.y) / b.h;
    const hardware = this.device?.accessory?.(u, v);
    const hit = hardware ? undefined : this.device?.pick(u, v);
    const control = hit && this.device?.panel.controlAt?.(hit.x, hit.y);
    return { hit, control, hardware };
  }
  cursor(x: number, y: number) {
    const point = this.sample(x, y);
    if (!point) return;
    if (point.hardware) return point.hardware.press ? 'pointer' : 'ew-resize';
    return this.drag?.moving && !this.drag.adjust
      ? 'grabbing'
      : point.hit && point.control !== -1
      ? 'pointer'
      : this.device?.spatial && !this.device.state.split
      ? 'grab'
      : 'default';
  }
  private down = (e: PointerEvent) => {
    this.suppressClick = false;
    if (!this.device || !this.bounds || e.button !== 0 || !e.isPrimary) return;
    const point = this.sample(e.clientX, e.clientY);
    if (!point) return;
    if (this.raf) return;
    const { yaw, pitch, roll, split } = this.device.state;
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      w: this.bounds.w,
      h: this.bounds.h,
      yaw,
      pitch,
      roll,
      split,
      start: point.hit,
      moving: false,
      control: point.control,
      hardware: point.hardware,
      speed: point.hardware?.props.value,
      adjust: this.classic ? point.control === 4 : !!point.hit && point.hit.y >= 595 && point.hit.y < 715,
    };
    point.hardware?.press?.(true);
    if (point.hit && (this.classic || point.hit.y >= 591)) point.hit.dispatch(new MouseEvent('mousedown'));
    this.canvas.setPointerCapture(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    const d = this.drag,
      p = this.device;
    if (!d || !p || !this.bounds || e.pointerId !== d.id) return;
    if (this.blocked(e.clientY)) {
      this.cancel();
      return;
    }
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moving && Math.hypot(dx, dy) < 5) return;
    if (!d.moving && e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) return;
    if (d.hardware) {
      d.moving = this.suppressClick = true;
      if (d.speed !== undefined)
        d.hardware.props.onChange?.(clamp(d.speed + (dx - dy) / Math.min(180, d.w * 0.36), 0, 1));
      return;
    }
    if (!d.moving && d.start && (this.classic ? !d.adjust : d.start.y >= 591)) {
      d.start.dispatch(new MouseEvent('mouseup'));
    }
    d.moving = this.suppressClick = true;
    if (d.adjust) {
      const hit = this.sample(e.clientX, e.clientY)?.hit;
      if (hit && this.classic) hit.dispatch(new MouseEvent('mousemove'));
      else if (hit && hit.y >= 595 && hit.y < 715) hit.dispatch(new MouseEvent('click'));
    } else if (p.spatial && !d.split) {
      p.change({
        yaw: d.yaw + (dx * 5.6) / d.w,
        pitch: clamp(d.pitch + (dy * 2.8) / d.h, -0.9, 0.9),
        roll: d.roll * 0.75,
      });
    }
  };
  private up = (e: PointerEvent) => {
    const d = this.drag,
      p = this.device;
    if (!d || !p || e.pointerId !== d.id) return;
    this.cancel();
    if (this.blocked(e.clientY)) return;
    if (d.hardware) {
      if (!d.moving && this.sample(e.clientX, e.clientY)?.hardware === d.hardware)
        d.hardware.props.onPress?.();
      return;
    }
    if (!d.moving) {
      const point = this.sample(e.clientX, e.clientY);
      const hit = point?.hit;
      if (hit && d.start && point?.control === d.control) {
        hit.dispatch(new MouseEvent('click'));
      } else if (Math.cos(p.state.yaw) < 0) this.turn(this.home);
    } else if (!d.split && !d.adjust && Math.abs(Math.cos(p.state.yaw)) < 0.32) {
      this.turn(Math.cos(p.state.yaw) < 0 ? this.rear : this.home);
    }
  };
  private cancel = (e?: PointerEvent) => {
    if (e && e.pointerId !== this.drag?.id) return;
    const d = this.drag;
    this.drag = undefined;
    d?.hardware?.press?.(false);
    if (d?.start && (this.classic ? !d.moving || d.adjust : !d.moving && d.start.y >= 591))
      d.start.dispatch(new MouseEvent('mouseup'));
    if (d && this.canvas.hasPointerCapture(d.id)) this.canvas.releasePointerCapture(d.id);
  };
  private turn(to: Pose) {
    const p = this.device;
    if (!p || (!p.spatial && !this.classic)) return;
    cancelAnimationFrame(this.raf);
    this.destination = to;
    const start = performance.now();
    const { yaw, pitch, roll, split } = p.state;
    const delta = to.yaw - yaw - tau * Math.round((to.yaw - yaw) / tau);
    const frame = (now: number) => {
      if (this.device !== p) return;
      const duration = split === to.split ? 395 : 450;
      const f = reduce.matches ? 1 : clamp((now - start) / duration, 0, 1);
      const k = 1 - (1 - f) ** 3 * (1 + 2 * f);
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
  prepare(dpr: number, preview: boolean) {
    this.preview = preview;
    if (this.device && dpr !== this.ratio) this.destroy();
    if (!this.device) {
      const factory = devices();
      this.ratio = dpr;
      const previous = this.previous[this.scene];
      this.device = preview
        ? factory.createDesktop(en, dpr, this.render)
        : this.classic
        ? factory.createClassic(en, dpr, this.render, previous?.playing ?? !reduce.matches)
        : factory.createPhone(en, dpr, this.render);
      if (previous) this.device.change(previous);
    }
    // Complete interrupted turns on re-entry. Hidden scenes never tick.
    if (this.destination && !this.raf) {
      this.device.change(this.destination);
      this.destination = undefined;
    }
    return this.device.panel.position;
  }
  paint(g: Pen, x: number, y: number, w: number, h: number, stacked: boolean) {
    const p = this.device!;
    const cx = x + w / 2;
    const row = y + h - (stacked ? 36 : h < 740 ? 39 : 54);
    // The navigation and the two actions have fixed touch targets. Fit the
    // device in the remaining space, accounting for its transparent 3D frame.
    const top = y + (stacked ? 10 : 79);
    const bottom = row - (this.preview ? 59 : 33);
    const cy = (top + bottom) / 2;
    const full = this.classic
      ? Math.min((bottom - top) / 0.87, w * 1.155)
      : Math.min((bottom - top) / 0.91, w * 1.74);
    const pair = this.classic ? Math.min((bottom - top) / 0.72, w * 1.02) : Math.min(full, w * 1.22);
    const height = full + (pair - full) * p.state.split;
    const width = this.classic ? height : (height * 490) / 620;
    const face = this.classic && p.spatial ? 1 - p.state.split : 0;
    const b = (this.bounds = {
      clipLeft: x,
      clipBottom: row - 22,
      x: cx - width / 2 + width * 0.014 * face,
      y: cy - height / 2 - height * 0.024 * face,
      w: width,
      h: height,
    });

    g.c.save();
    g.c.beginPath();
    g.c.rect(x, y, w, h);
    g.c.clip();
    if (this.classic && p.state.split < 1) {
      const c = g.c;
      c.save();
      c.globalAlpha = 1 - p.state.split;
      c.translate(cx, cy + height * 0.345);
      c.scale(width * 0.435, height * 0.095);
      const shade = c.createRadialGradient(0, 0, 0.3, 0, 0, 1);
      shade.addColorStop(0, '#040c66ac');
      shade.addColorStop(1, '#040c6600');
      c.fillStyle = shade;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
    g.c.shadowColor = this.classic ? '#04105066' : '#06143b31';
    g.c.shadowOffsetX = height * 0.013 * g.c.getTransform().a;
    g.c.shadowOffsetY = height * 0.022 * g.c.getTransform().a;
    g.c.shadowBlur = height * 0.03 * g.c.getTransform().a;
    g.c.drawImage(p.frame, b.x, b.y, b.w, b.h);
    g.c.restore();
    g.record?.({ ...b, label: this.classic ? 'ThreeStage / ClassicApp' : 'ThreeStage / WeatherApp' });
    if (!p.spatial && !this.classic) {
      const hint = t('轻触屏幕，切换地点与时段', 'Tap the screen to explore the forecast');
      const size = Math.min(w - 16, g.width(hint, 13, 500) + 32);
      g.surface(cx - size / 2, row - 18, size, 36, 18, g.p.surface, g.p.line);
      g.text(hint, cx, row, 13, g.p.body, 500, 'center', sans, size - 20);
      return;
    }
    const back = Math.cos(p.state.yaw) < 0,
      split = p.state.split > 0.5;
    if (this.preview && p.spatial && !split && !back) {
      const tip = t('按键切换场景，拖动旋钮调速', 'Press a key or drag the speed dial');
      const py = row - 39;
      g.text(tip, cx, py, 13, '#ffffff', 530, 'center', sans, w - 12);
    }
    const button = (x: number, label: string, detach: boolean, run: () => void) => {
      const bw = 114;
      const hot = g.action(x - bw / 2, row - 21, bw, 42, label, run);
      const ink = hot ? g.p.accent : g.p.ink;
      const fill = g.down(label) ? g.p.pale : hot ? g.p.soft : g.p.surface;
      g.surface(x - bw / 2, row - 19, bw, 38, 19, fill, g.p.line, g.down(label) ? 0 : 2);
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
    if (split) {
      button(cx, t('装回屏幕', 'Reattach'), true, () => this.turn(this.home));
      if (this.classic) return;
      const labelY = cy + height * 0.427;
      for (const dx of [-1, 1]) g.box(cx + dx * width * 0.242 - 41, labelY - 11, 82, 22, 0, '#101010');
      g.text('Canvas 2D', cx - width * 0.242, labelY, 12, '#fff', 580, 'center');
      g.text('Three.js', cx + width * 0.242, labelY, 12, '#fff', 580, 'center');
    } else if (back) {
      button(cx, t('回到正面', 'Front'), false, () => this.turn(this.home));
    } else {
      button(
        cx - (p.spatial ? 62 : 0),
        this.classic ? t('展开屏幕', 'Expand') : t('分离屏幕', 'Detach'),
        true,
        () => this.turn({ ...this.home, split: 1 })
      );
      if (p.spatial)
        button(cx + 62, this.classic ? t('查看背面', 'Rotate') : t('翻转手机', 'Flip'), false, () =>
          this.turn(this.rear)
        );
    }
  }
}
