// Each particle owns a disjoint rectangle of the first frame. Its patch
// expands from the highest-contrast pixel so thin strokes stay visible.
type Grain = {
  x: number;
  y: number;
  w: number;
  h: number;
  u: number;
  v: number;
  size: number;
  dx: number;
  dy: number;
  ax: number;
  ay: number;
  end: number;
};

export class Entrance {
  static readonly duration = 1680;
  private readonly grains: Grain[] = [];
  private readonly source: Uint32Array;
  private readonly output: Uint32Array;
  private readonly image: ImageData;

  constructor(pixels: ImageData, ratio: number, private top: number) {
    const { width, height } = pixels;
    this.image = new ImageData(width, height);
    this.output = new Uint32Array(this.image.data.buffer);
    this.source = new Uint32Array(pixels.data.buffer);
    const rgba = pixels.data;
    // Work in backing pixels, including the last partial row and column.
    const side = Math.ceil(Math.max(ratio * 5, Math.sqrt((width * height) / 40000)));
    const arc = Math.min(width, height) * 0.14;
    let seed = 812;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const portrait = width < height;
    for (let y = 0; y < height; y += side) {
      const h = Math.min(side, height - y);
      for (let x = 0; x < width; x += side) {
        const w = Math.min(side, width - x);
        let best = 0,
          u = 0,
          v = 0;
        for (let j = 0; j < h; j++) {
          let offset = (y + j) * width + x;
          for (let i = 0; i < w; i++, offset++) {
            if (this.source[offset] === this.source[0]) continue;
            const k = offset * 4;
            const contrast =
              Math.abs(rgba[k] - rgba[0]) + Math.abs(rgba[k + 1] - rgba[1]) + Math.abs(rgba[k + 2] - rgba[2]);
            if (contrast > best) {
              best = contrast;
              u = i;
              v = j;
            }
          }
        }
        if (!best) continue;
        // Lead with the wordmark. Adjacent pieces settle independently, with
        // overlapping arrival times across the text, device and backdrop.
        const location = portrait ? y / height : x / width;
        this.grains.push({
          x,
          y,
          w,
          h,
          u,
          v,
          size: Math.max(1, Math.round((0.23 + random() * 0.18) * side)),
          dx: random() * (width - w) - x,
          dy: random() * (height - h) - y,
          ax: (random() - 0.5) * arc * 2,
          ay: (random() - 0.5) * arc * 2,
          end: 520 + 560 * location + 450 * random(),
        });
      }
    }
  }

  static landing(elapsed: number) {
    return Math.max(0, Math.min(1, (elapsed - 1020) / 650));
  }

  frame(elapsed: number) {
    const { width, height } = this.image;
    const out = this.output;
    const source = this.source;
    // The top left pixel below the navigation is the empty paper. The frame
    // is opaque throughout, so even an undocked fragment has no UI behind it.
    const paper = source[0];
    out.fill(paper);
    for (const g of this.grains) {
      let x = g.x,
        y = g.y,
        w = g.w,
        h = g.h;
      let dx = 0,
        dy = 0;
      if (elapsed < g.end) {
        const t = elapsed / g.end;
        const k = 1 - t;
        const flight = k * k * k * (1 + 3 * t);
        const bend = 16 * t * t * k * k;
        dx = Math.round(g.dx * flight + g.ax * bend);
        dy = Math.round(g.dy * flight + g.ay * bend);
        const a = Math.max(0, (t - 0.48) / 0.52);
        const open = a * a * (3 - 2 * a);
        w = Math.min(w, Math.round(g.size + (w - g.size) * open));
        h = Math.min(h, Math.round(g.size + (h - g.size) * open));
        x += Math.max(0, Math.min(g.w - w, g.u - (w >> 1)));
        y += Math.max(0, Math.min(g.h - h, g.v - (h >> 1)));
      }
      // Integer translations preserve every antialiased edge. No resampling,
      // opacity ramp, or final replacement image is needed to finish the UI.
      const left = Math.max(x, -dx),
        right = Math.min(x + w, width - dx);
      const bottom = Math.min(y + h, height - dy);
      const offset = dy * width + dx;
      for (let row = Math.max(y, -dy); row < bottom; row++) {
        const end = row * width + right;
        for (let i = row * width + left; i < end; i++) {
          if (source[i] !== paper) out[i + offset] = source[i];
        }
      }
    }
    return this.image;
  }

  paint(c: CanvasRenderingContext2D, elapsed: number) {
    c.putImageData(this.frame(elapsed), 0, this.top);
  }
}
