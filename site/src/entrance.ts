import { ParticleField } from './particles';

type Dot = {
  x: number;
  y: number;
  u: number;
  lane: number;
  depth: number;
  phase: number;
  end: number;
  size: number;
};
type Batch = { color: string; dots: Dot[] };
const unit = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => t * t * (3 - 2 * t);

// The same ruled surface drives the fine strands and the flying pixels.
// As the wave retreats, each pixel settles onto its source in the first paint.
function ribbon(u: number, v: number, time: number) {
  const turn = u * 8.9 - time * 5.8;
  return (
    0.51 +
    0.155 * Math.sin(turn - 0.7) +
    0.055 * Math.sin(u * 4 + time * 5) +
    v * 0.18 * Math.sin(turn * 1.15 + 0.35 + v * 0.9) +
    0.032 * Math.cos(turn * 1.7 + v * 4.5)
  );
}

export class Entrance {
  static readonly duration = 1680;
  private batches: Batch[] = [];
  private readonly portrait: boolean;
  private readonly scale: number;
  constructor(
    pixels: ImageData | undefined,
    private width: number,
    private height: number,
    private header: number
  ) {
    this.portrait = width < height;
    this.scale = Math.min(width, height, 960);
    if (!pixels) return;
    const field = new ParticleField(pixels, width, height, pixels.data[0] < 128);
    let seed = 812;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    field.forEachInk((color, size, points) => {
      const dots: Dot[] = [];
      for (const p of points) {
        const { x, y } = p;
        if (y < header) continue;
        const tx = x / width,
          ty = y / height;
        const u = this.portrait ? random() : tx * 1.16 - 0.08 + (random() - 0.5) * 0.39;
        const depth = random();
        const lane = depth * 2 - 1;
        const phase = random() * Math.PI * 2;
        const end = 0.145 + 0.64 * (this.portrait ? ty : tx) + random() * 0.125;
        dots.push({ x, y, u, depth, lane, phase, end, size: size * (0.52 + 0.53 * depth) });
      }
      this.batches.push({ color, dots });
    });
  }

  static landing(elapsed: number) {
    // Start the stack's final turn when the leading pixels reach the artwork.
    return unit((elapsed - 1020) / 650);
  }

  paint(c: CanvasRenderingContext2D, background: string, elapsed: number) {
    const time = unit(elapsed / Entrance.duration);
    if (time === 1) return false;
    const { width: w, height: h, portrait, scale, header } = this;
    c.save();
    // Keep the live header available while the first frame takes shape.
    c.beginPath();
    c.rect(0, header, w, h - header);
    c.clip();
    const front = (time - 0.19) * 1.55;
    const mask = portrait
      ? c.createLinearGradient(0, (front - 0.13) * h, 0, (front + 0.065) * h)
      : c.createLinearGradient((front - 0.13) * w, 0, (front + 0.065) * w, 0);
    mask.addColorStop(0, background + '00');
    mask.addColorStop(1, background);
    c.fillStyle = mask;
    c.fillRect(0, header, w, h - header);
    const reach = portrait ? 0.9 : 1;
    const ribbonY = (u: number, v: number) =>
      header + (h - header) * (0.5 + reach * (ribbon(u, v, time) - 0.5));
    const fade = unit(1 - time / 0.66);
    if (fade > 0) {
      const ink = c.createLinearGradient(0, 0, w, 0);
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const alpha = fade * (portrait ? 1 : ease(unit((u - front) * 3)));
        ink.addColorStop(
          u,
          'rgba(' +
            Math.round(171 + 20 * Math.sin(u * 9 - time * 7)) +
            ',' +
            Math.round(186 - 18 * Math.sin(u * 9 - time * 7)) +
            ',255,' +
            alpha +
            ')'
        );
      }
      c.lineWidth = portrait ? 0.68 : 0.9;
      c.strokeStyle = ink;
      for (let k = 0; k < 96; k++) {
        const v = (2 * k) / 95 - 1;
        c.globalAlpha = (0.39 + 0.31 * Math.cos(v * 2.5)) * (k % 6 === 0 ? 1 : 0.72);
        c.beginPath();
        for (let i = 0; i <= 150; i++) {
          const u = i / 150;
          c.lineTo(u * w, ribbonY(u, v));
        }
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    const drift = scale * 0.065;
    const ember = '#bfa8ff';
    for (const ink of this.batches) {
      // Group in-flight dots by tint to avoid changing fill state for each pixel.
      for (const landed of [false, true]) {
        c.fillStyle = landed ? ink.color : ember;
        for (const p of ink.dots) {
          const inPlace = time > p.end - 0.103;
          if (time > p.end + 0.105 || inPlace !== landed) continue;
          const { u, depth, phase } = p;
          const t = unit(1 + (time - p.end) / Math.min(0.36, p.end + 0.01));
          const settle = ease(t);
          const flight = 1 - settle;
          let px = p.x,
            py = p.y;
          if (flight > 0) {
            const sx = w * u;
            const sy = ribbonY(u, p.lane) + drift * Math.cos(phase) * (depth > 0.82 ? 1.65 : 0.16);
            const arc = 4 * flight * settle;
            px += (sx - p.x) * flight + arc * drift * Math.sin(phase + 3 * time);
            py += (sy - p.y) * flight + arc * drift * Math.cos(phase + 3 * time);
          }
          const size = p.size * unit((p.end + 0.105 - time) / 0.14) * (0.65 + 0.35 * settle);
          c.fillRect(px - size * 0.5, py - size * 0.5, size, size);
        }
      }
    }
    c.restore();
    return true;
  }
}
