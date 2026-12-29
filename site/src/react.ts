import { Pen, mono } from './design';
import { en, t } from './locale';

interface Frame {
  nodes: number;
  paints: number;
  reused: number;
  thread: 'main' | 'worker';
}
interface Demo {
  render(width: number, ratio: number, worker: boolean, cache: boolean): void;
  destroy(): void;
}
declare function loadReactDemo(): {
  mount(canvas: HTMLCanvasElement, english: boolean, onFrame: (frame: Frame) => void): Demo;
};

const optOut = new URL(location.href).searchParams.get('worker') === '0';

export class ReactPreview {
  private canvas = document.createElement('canvas');
  private worker = !optOut;
  private cache = true;
  private frame?: Frame;
  private key = '';
  private demo: Demo;
  constructor(private request: () => void) {
    this.demo = loadReactDemo().mount(this.canvas, en, (frame) => {
      this.frame = frame;
      this.request();
    });
  }
  destroy() {
    this.demo.destroy();
  }
  paint(g: Pen, x: number, y: number, w: number) {
    const { p } = g;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const key = [w, ratio, this.worker, this.cache].join('/');
    if (key !== this.key) {
      this.key = key;
      this.demo.render(w, ratio, this.worker, this.cache);
    }
    const controls = [
      {
        label: t('图层缓存', 'Layer cache'),
        value: this.cache,
        run: () => {
          this.cache = !this.cache;
        },
      },
      {
        label: 'Worker',
        value: this.worker,
        run: () => {
          this.worker = !this.worker;
        },
      },
    ];
    let dx = x;
    for (const { label, value, run } of controls) {
      const span = g.width(label, 13, 600) + 30;
      const hot = g.action(dx, y, span, 34, label, () => {
        run();
        this.request();
      });
      g.box(dx, y, span, 34, 17, value ? p.ink : hot ? p.pale : p.surface, value ? '' : p.line);
      g.text(label, dx + span / 2, y + 17, 13, value ? p.bg : p.body, 600, 'center');
      dx += span + 8;
    }
    const status = !this.frame
      ? t('准备中', 'Starting')
      : this.frame.thread === 'worker'
      ? t('离屏绘制', 'Offscreen')
      : t('主线程', 'Main');
    g.text(status, x + w, y + 17, 13, p.muted, 500, 'right', mono, w + x - dx);
    const top = y + 49;
    g.box(x, top, w, 272, 16, '#212220');
    if (this.frame) g.c.drawImage(this.canvas, x, top, w, 272);
    // Replay logical site coordinates against the detached React surface.
    g.action(x, top, w, 272, t('调整图层', 'Update layers'), (px, py) => {
      this.canvas.dispatchEvent(
        new MouseEvent('click', {
          clientX: px === undefined ? w - 66 : px - x,
          clientY: py === undefined ? 235 : py - top,
        })
      );
    });
    const items: [[string, number?], [string, number?], [string, number?]] = [
      [t('图层总数', 'Layers'), this.frame?.nodes],
      [t('本次重绘', 'Repainted'), this.frame?.paints],
      [t('缓存复用', 'Reused'), this.frame?.reused],
    ];
    items.forEach(([label, count], i) => {
      const left = x + (i * w) / 3;
      g.text(label, left, top + 302, 13, p.body, 490);
      g.text(count === undefined ? '–' : String(count), left, top + 334, 27, i === 1 ? p.accent : p.ink, 680);
    });
    g.line(x, top + 364, x + w, top + 364);
    return top + 364;
  }
}
