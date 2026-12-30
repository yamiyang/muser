import { ParticleField } from './particles';

type Dot = { x: number; y: number; dx: number; dy: number; end: number; size: number };
type Batch = { color: string; dots: Dot[] };
const unit = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => t * t * (3 - 2 * t);
const blue = '#163fff';

export class Entrance {
  static readonly duration = 1680;
  private batches: Batch[] = [];

  constructor(
    pixels: ImageData | undefined,
    private width: number,
    private height: number,
    private header: number
  ) {
    // The main thread can show exactly the same scattered dots while the
    // worker samples landing positions. No image readback for this preview.
    const area = width * (height - header);
    if (area <= 0) return;
    const count = Math.min(20000, Math.ceil(area / 57));
    const scale = Math.max(1, Math.sqrt(area / count) / 8);
    let seed = 812;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const dot = (x: number, y: number): Dot => ({
      x,
      y,
      dx: random() * width - x,
      dy: header + random() * (height - header) - y,
      end: 0.34 + 0.49 * random(),
      size: (1.05 + random() * 1.45) * scale,
    });
    if (!pixels) {
      this.batches.push({ color: blue, dots: Array.from({ length: count }, () => dot(0, 0)) });
      return;
    }

    const field = new ParticleField(pixels, width, height, pixels.data[0] < 128);
    let visible = 0;
    field.forEachInk((_, __, points) => {
      for (const p of points) if (p.y >= header) visible++;
    });
    if (!visible) return;
    // Distribute the budget over the sampled ink, including the small glyphs.
    // Use one residual across colours so rare colours aren't rounded away.
    let remaining = 0;
    field.forEachInk((color, _, points) => {
      const dots: Dot[] = [];
      for (const p of points) {
        if (p.y < header) continue;
        remaining += count;
        while (remaining >= visible) {
          dots.push(dot(p.x, p.y));
          remaining -= visible;
        }
      }
      if (dots.length) this.batches.push({ color, dots });
    });
  }

  static landing(elapsed: number) {
    return unit((elapsed - 1020) / 650);
  }

  paint(c: CanvasRenderingContext2D, background: string, elapsed: number) {
    const time = unit(elapsed / Entrance.duration);
    if (time === 1 || !this.batches.length) return false;
    const { width: w, height: h, header } = this;
    c.save();
    c.beginPath();
    c.rect(0, header, w, h - header);
    c.clip();
    // The whole page resolves in place. Only the particles move.
    c.globalAlpha = 1 - ease(unit((time - 0.2) / 0.41));
    c.fillStyle = background;
    c.fillRect(0, header, w, h - header);
    c.globalAlpha = 1;
    for (const ink of this.batches) {
      for (const landed of [false, true]) {
        c.fillStyle = landed ? ink.color : blue;
        for (const p of ink.dots) {
          const left = p.end - time;
          if (left <= -0.17 || (left < 0.075) !== landed) continue;
          const flight = 1 - ease(unit(time / p.end));
          const size = p.size * unit((left + 0.17) / 0.17);
          c.fillRect(p.x + p.dx * flight - size / 2, p.y + p.dy * flight - size / 2, size, size);
        }
      }
    }
    c.restore();
    return true;
  }
}
