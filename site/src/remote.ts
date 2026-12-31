import { WorkerBridge } from 'motmot/core';
import type { Sculpture } from './art';

declare const RENDER_WORKER: string;
export type EffectFrame = { time: number } & (
  | { kind: 'entrance' }
  | { kind: 'particles'; bg: string; x: number; y: number; pressed: boolean; reduced: boolean; release: number }
);
type Kind = 'sculpture' | 'entrance' | 'particles';
export type Setup = {
  width: number;
  height: number;
  pr: number;
  pixels?: ImageData;
  dark?: boolean;
  entranceTop?: number;
};
type Frame = Sculpture['props'] | EffectFrame;
type Reply = { bitmap: ImageBitmap; count: number };

const active = new Set<Kind>();
const optOut = new URL(location.href).searchParams.get('worker') === '0';
const supported =
  typeof Worker === 'function' &&
  typeof OffscreenCanvas === 'function' &&
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function' &&
  typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function';

// One outstanding frame per layer. New input stays with the page until the next composite.
export class RemoteLayer {
  private bridge?: WorkerBridge;
  private bitmap?: ImageBitmap;
  private timer = 0;
  private key = '';
  private last?: Frame;
  private disabled = false;
  get available() {
    return supported && !optOut && !this.disabled;
  }
  private w = 0;
  private h = 0;
  private pr = 0;
  count = 0;

  constructor(private kind: Kind, private canvas: HTMLCanvasElement, private request: () => void) {}

  private mark(on: boolean) {
    if (on === active.has(this.kind)) return;
    if (on) active.add(this.kind);
    else active.delete(this.kind);
    this.canvas.dataset.workers = [...active].join(' ');
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.key = '';
    this.last = undefined;
    this.bridge?.destroy();
    this.bridge = undefined;
    this.bitmap?.close();
    this.bitmap = undefined;
    this.mark(false);
    this.count = 0;
  }

  private fail = () => {
    this.disabled = true;
    this.clear();
    this.request();
  };

  private start(setup: Setup) {
    const url = URL.createObjectURL(new Blob([RENDER_WORKER], { type: 'text/javascript' }));
    try {
      const bridge = (this.bridge = new WorkerBridge(
        url,
        { layer: document.createElement('canvas') },
        { name: 'motmot-' + this.kind }
      ));
      this.w = setup.width;
      this.h = setup.height;
      this.pr = setup.pr;
      bridge.worker.onerror = (e) => {
        e.preventDefault();
        if (this.bridge === bridge) this.fail();
      };
      bridge.worker.onmessageerror = () => {
        if (this.bridge === bridge) this.fail();
      };
      bridge.on.frame = (payload) => {
        const { bitmap, count } = payload as Reply;
        if (this.bridge !== bridge) {
          bitmap.close();
          return;
        }
        clearTimeout(this.timer);
        this.timer = 0;
        this.bitmap?.close();
        this.bitmap = bitmap;
        this.count = count;
        this.mark(true);
        this.request();
      };
      bridge.emit('setup', setup, setup.pixels ? [setup.pixels.data.buffer] : []);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private submit(props: Frame) {
    if (this.timer || !this.bridge) return;
    const key = JSON.stringify(props);
    if (key === this.key) return;
    this.key = key;
    this.last = props;
    this.timer = window.setTimeout(this.fail, 4000);
    this.bridge.render(props);
  }

  // Animation ticks can submit work without repainting the page just to enqueue a frame.
  advance(patch: Partial<Frame>) {
    if (!this.bridge || !this.last) return false;
    try {
      this.submit({ ...this.last, ...patch } as Frame);
      return true;
    } catch {
      this.fail();
      return false;
    }
  }

  // A layer is initialized once per geometry. Only the initial sampling buffer crosses the bridge.
  paint(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    pr: number,
    props: Frame,
    sample?: () => Partial<Setup>
  ) {
    if (!this.available) return 'local';
    try {
      if (this.bridge && (w !== this.w || h !== this.h || pr !== this.pr)) this.clear();
      if (!this.bridge) this.start({ width: w, height: h, pr, ...sample?.() });
      this.submit(props);
      if (!this.bitmap) return 'loading';
      const left = Math.round(x),
        top = Math.round(y);
      if (Number.isInteger(pr)) ctx.drawImage(this.bitmap, left, top, w, h);
      else
        ctx.drawImage(
          this.bitmap,
          Math.round(left * pr) / pr,
          Math.round(top * pr) / pr,
          this.bitmap.width / pr,
          this.bitmap.height / pr
        );
      return 'worker';
    } catch {
      this.fail();
      return 'local';
    }
  }
}
