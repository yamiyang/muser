import { Brush, Element } from 'muser';

// A cropped two-colour print. The sun follows the selected hour. Each place
// has its own horizon. Both are independent of the phone's camera transform.
export class Panorama extends Element<{ city: number; time: number }> {
  render() {
    return ({ ctx: c }: Brush) => {
      const { city, time } = this.props;
      const { width: w, height: h } = this.config;
      const paper = '#f6f6f3',
        blue = '#163fff',
        black = '#101010';
      c.scale(this.PR, this.PR);
      c.fillStyle = time === 4 ? black : blue;
      c.fillRect(0, 0, w, h);
      const r = Math.min(w, h) * 0.106;
      const sunX = w * [0.147, 0.235, 0.68, 0.824, 0.823][time];
      const sunY = h * [0.42, 0.24, 0.132, 0.221, 0.155][time];
      c.fillStyle = paper;
      c.beginPath();
      c.arc(sunX, sunY, r * (time === 4 ? 0.52 : 1), 0, Math.PI * 2);
      c.fill();
      const horizon = [0.42, 0.31, 0.66][city];
      const f = [1, 1.65, 0.74][city];
      const line = h * 0.018;
      const path = new Path2D();
      for (let i = 0; i < 63; i++) {
        const y = h * horizon + line * i;
        const phase = city * 1.42 + 0.35 * (time - 3);
        const a = h * (0.215 * Math.cos(i * 0.043 + phase) + 0.04) * f;
        const b = h * (0.207 * Math.sin(i * 0.071 + 1.35) + 0.057) * f;
        path.moveTo(-1, y - 0.48 * a);
        path.bezierCurveTo(0.415 * w, y + 0.6 * h - a, 0.58 * w, y - 0.14 * h - b, w + 1, y + b * 0.49);
      }
      c.strokeStyle = time === 4 ? blue : paper;
      c.lineWidth = Math.max(1, line * 0.15);
      c.stroke(path);
    };
  }
}
