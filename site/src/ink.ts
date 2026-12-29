// Sample only the title under the moving pointer. The live text stays intact
// outside the brush and is painted normally again when the ink settles.
export class InkBrush {
  private sample = document.createElement('canvas');
  private ctx = this.sample.getContext('2d', { willReadFrequently: true })!;
  private last = -Infinity;
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  constructor() {
    this.sample.width = this.sample.height = 48;
  }
  move(x: number, y: number) {
    const now = performance.now();
    const dt = Math.max(8, now - this.last);
    this.vx = Math.tanh((x - this.x) / dt);
    this.vy = Math.tanh((y - this.y) / dt);
    this.x = x;
    this.y = y;
    this.last = now;
  }
  clear() {
    this.last = -Infinity;
  }
  paint(c: CanvasRenderingContext2D, scale: number, bg: string, x: number, y: number, w: number, h: number) {
    const age = (performance.now() - this.last) / 510;
    if (age >= 1 || this.x < x || this.y < y || this.x > x + w || this.y > y + h || this.y < 100) return false;
    const r = Math.min(56, h * 0.33);
    const strength = (1 - age) ** 2;
    const size = r / 24;
    const left = this.x - r,
      top = this.y - r;
    const s = this.ctx;
    s.fillStyle = bg;
    s.fillRect(0, 0, 48, 48);
    s.drawImage(c.canvas, left * scale, top * scale, 2 * r * scale, 2 * r * scale, 0, 0, 48, 48);
    const pixels = s.getImageData(0, 0, 48, 48).data;
    const mask = c.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
    mask.addColorStop(0, bg);
    mask.addColorStop(0.42, bg + 'e0');
    mask.addColorStop(1, bg + '00');
    c.save();
    c.globalAlpha = Math.min(1, strength * 2.2);
    c.fillStyle = mask;
    c.fillRect(left, top, 2 * r, 2 * r);
    const light = bg === '#fcfbf8';
    for (let j = 0; j < 48; j++)
      for (let i = 0; i < 48; i++) {
        const k = (j * 48 + i) * 4;
        const red = pixels[k],
          green = pixels[k + 1],
          blue = pixels[k + 2];
        if (light ? green > 228 : red < 48) continue;
        const dx = i - 23.5,
          dy = j - 23.5,
          dist = Math.hypot(dx, dy);
        if (dist >= 24) continue;
        const weight = 1 - dist / 24;
        const force = weight * strength;
        const spin = force * (1.5 + Math.sin(k * 3.43) * 2.2);
        const a = force * r * (0.28 + (0.82 * ((k * 31) % 103)) / 103);
        const tx = this.x + size * (dx * Math.cos(spin) - dy * Math.sin(spin)) * (1 + force) + this.vx * a;
        const ty = this.y + size * (dy * Math.cos(spin) + dx * Math.sin(spin)) * (1 + force) + this.vy * a;
        c.globalAlpha = Math.min(1, weight * strength * 4);
        c.fillStyle = 'rgb(' + red + ',' + green + ',' + blue + ')';
        c.fillRect(tx - size * 0.4, ty - size * 0.4, size * 0.8, size * 0.8);
      }
    c.restore();
    return true;
  }
}
