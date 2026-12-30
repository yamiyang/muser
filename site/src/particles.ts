// Sample the composited frame once per viewport. Home positions stay immutable;
// displacements and velocities are integrated separately so the page can reform.
type Point = { x: number; y: number; dx: number; dy: number; vx: number; vy: number; depth: number };
type Ink = { color: string; size: number; points: Point[] };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

const spacing = (width: number, height: number) =>
  Math.max(width < 640 ? 2.05 : 2.65, Math.sqrt((width * height) / 175000));

export class ParticleField {
  private inks: Ink[] = [];
  private last = 0;
  private started = 0;
  private radius = 0;
  count = 0;
  static sample(source: HTMLCanvasElement, width: number, height: number) {
    const step = spacing(width, height);
    const nx = Math.ceil(width / step),
      ny = Math.ceil(height / step);
    const sample = document.createElement('canvas');
    sample.width = nx;
    sample.height = ny;
    const c = sample.getContext('2d', { willReadFrequently: true })!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(
      source,
      0,
      0,
      source.width,
      Math.min(source.height, Math.round(height * devicePixelRatio)),
      0,
      0,
      nx,
      ny
    );
    return c.getImageData(0, 0, nx, ny);
  }

  constructor(pixels: ImageData, width: number, height: number, dark: boolean) {
    const step = spacing(width, height);
    const { width: nx, height: ny, data } = pixels;
    const inks = new Map<number, Ink>();
    const bg = dark ? [22, 22, 21] : [252, 251, 248];
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const k = (y * nx + x) * 4;
        const r = data[k],
          g = data[k + 1],
          b = data[k + 2];
        const contrast = Math.max(Math.abs(bg[0] - r), Math.abs(bg[1] - g), Math.abs(bg[2] - b));
        if (contrast < 13) continue;
        const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
        let ink = inks.get(key);
        if (!ink) {
          // Bring back some contrast lost when sampling small type.
          const tint = (v: number, i: number) =>
            Math.round(Math.max(0, Math.min(255, bg[i] + (v - bg[i]) * 1.2)));
          ink = {
            color: 'rgb(' + tint(r, 0) + ',' + tint(g, 1) + ',' + tint(b, 2) + ')',
            size: step * (contrast > 115 ? 0.86 : 0.75),
            points: [],
          };
          inks.set(key, ink);
        }
        const depth = ((Math.imul(k + 11, 1597334677) >>> 0) % 1024) / 1024;
        ink.points.push({
          x: ((x + 0.5) * width) / nx,
          y: ((y + 0.5) * height) / ny,
          depth,
          dx: 0,
          dy: 0,
          vx: 0,
          vy: 0,
        });
        this.count++;
      }
    this.inks = [...inks.values()];
    this.radius = Math.min(205, Math.max(92, width * 0.16));
  }

  forEachInk(visit: (color: string, size: number, points: readonly Point[]) => void) {
    for (const ink of this.inks) visit(ink.color, ink.size, ink.points);
  }

  paint(
    c: CanvasRenderingContext2D,
    time: number,
    x: number,
    y: number,
    pressed: boolean,
    reduced: boolean,
    release: number
  ) {
    if (!this.started) this.started = time;
    const dt = Math.min(2, Math.max(0.25, (time - this.last) / 16.67));
    this.last = time;
    const age = time - this.started;
    const r = this.radius * (pressed ? 1.55 : 1);
    const damping = Math.pow(release ? 0.76 : 0.865, dt);
    const settle = release ? 1 - clamp((time - release) / 520) : 1;
    const wave = reduced || release ? 0 : Math.sin(Math.PI * clamp(age / 1450));
    for (const ink of this.inks) {
      c.fillStyle = ink.color;
      for (const p of ink.points) {
        const ax = p.x + p.dx - x,
          ay = p.y + p.dy - y;
        const d2 = ax * ax + ay * ay;
        const factor = 0.35 + p.depth;
        if (!release && d2 < r * r) {
          const d = Math.sqrt(d2) + 0.1;
          const impulse = ((1 - d / r) ** 2 * factor * (pressed ? 15 : 7) * dt) / d;
          const swirl = pressed ? 2.1 : 0.48;
          p.vx += (ax - ay * swirl) * impulse;
          p.vy += (ay + ax * swirl) * impulse;
        }
        const spring = (release ? 0.14 : 0.043) * dt;
        p.vx = (p.vx - p.dx * spring) * damping;
        p.vy = (p.vy - p.dy * spring) * damping;
        p.dx += p.vx * dt;
        p.dy += p.vy * dt;
        const a = wave * (p.depth - 0.48) * this.radius * 0.48;
        const drift = a ? Math.sin(p.x * 0.007 + p.y * 0.012 - age * 0.004) * a : 0;
        const px = p.x + (p.dx + drift) * settle;
        const py = p.y + (p.dy + a * 0.64) * settle;
        const size = ink.size * (0.83 + 0.32 * p.depth);
        c.fillRect(px - size / 2, py - size / 2, size, size);
      }
    }
  }
}
