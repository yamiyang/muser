import { Brush, Element } from 'motmot/core';

const sunX = [0.147, 0.235, 0.68, 0.824, 0.823];
const sunY = [0.42, 0.24, 0.132, 0.221, 0.155];
const horizon = [0.42, 0.31, 0.66];
const amplitude = [1, 1.65, 0.74];

function sample(values: number[], position: number) {
  const i = Math.floor(position);
  const t = position - i;
  return t ? values[i] + (values[i + 1] - values[i]) * t : values[i];
}

const paper = '#f6f6f3';
const blue = '#163fff';
function ramp(day: string, night: string) {
  const channels = [1, 3, 5].map((i) => {
    const a = parseInt(day.slice(i, i + 2), 16);
    const delta = parseInt(night.slice(i, i + 2), 16) - a;
    return (t: number) => Math.round(a + delta * t);
  });
  return (t: number) => {
    if (t === 0) return day;
    if (t === 1) return night;
    return `rgb(${channels[0](t)},${channels[1](t)},${channels[2](t)})`;
  };
}
const sky = ramp(blue, '#101010');
const ink = ramp(paper, blue);

// All contours share a phase shift. Precompute the two bases so a moving
// horizon takes just one sine and cosine per frame.
const contours = Array.from({ length: 63 }, (_, i) => ({
  cos: Math.cos(i * 0.043),
  sin: Math.sin(i * 0.043),
  bow: 0.207 * Math.sin(i * 0.071 + 1.35) + 0.057,
}));

// The phone supplies continuous positions, independent of its camera transform.
export class Panorama extends Element<{ city: number; time: number }> {
  render() {
    return ({ ctx: c }: Brush) => {
      const city = Math.min(2, Math.max(0, this.props.city));
      const time = Math.min(4, Math.max(0, this.props.time));
      const { width: w, height: h } = this.config;
      const dusk = Math.max(0, time - 3);
      const night = dusk * dusk * (3 - 2 * dusk);
      c.scale(this.PR, this.PR);
      c.fillStyle = sky(night);
      c.fillRect(0, 0, w, h);
      const r = Math.min(w, h) * 0.106 * (1 - 0.48 * night);
      c.fillStyle = paper;
      c.beginPath();
      c.arc(w * sample(sunX, time), h * sample(sunY, time), r, 0, Math.PI * 2);
      c.fill();

      const base = h * sample(horizon, city);
      const f = sample(amplitude, city);
      const phase = city * 1.42 + 0.35 * (time - 3);
      const cos = Math.cos(phase);
      const sin = Math.sin(phase);
      const line = h * 0.018;
      const path = new Path2D();
      for (let i = 0; i < contours.length; i++) {
        const row = contours[i];
        const y = base + line * i;
        const a = h * (0.215 * (row.cos * cos - row.sin * sin) + 0.04) * f;
        const b = h * row.bow * f;
        path.moveTo(-1, y - 0.48 * a);
        path.bezierCurveTo(0.415 * w, y + 0.6 * h - a, 0.58 * w, y - 0.14 * h - b, w + 1, y + b * 0.49);
      }
      c.strokeStyle = ink(night);
      c.lineWidth = Math.max(1, line * 0.15);
      c.stroke(path);
    };
  }
}

// A static perspective grid anchors the cabinet. Reuse this layer while
// the user rotates the model or plays an animation on its display.
export class StudioFloor extends Element {
  render() {
    return ({ ctx: c }: Brush) => {
      const { width: w, height: h } = this.config;
      c.scale(this.PR, this.PR);
      c.fillStyle = blue;
      c.fillRect(0, 0, w, h);
      const horizon = h * 0.62;
      const floor = h - horizon;
      const grid = c.createLinearGradient(0, horizon, 0, h);
      grid.addColorStop(0, '#ffffff00');
      grid.addColorStop(0.42, '#ffffff54');
      grid.addColorStop(1, '#ffffff96');
      c.strokeStyle = grid;
      c.lineWidth = Math.max(0.9, Math.min(w, h) / 710);
      c.beginPath();
      for (let i = -16; i <= 16; i++) {
        c.moveTo(w * (0.5 + i * 0.034), horizon);
        c.lineTo(w * (0.5 + i * 0.154), h);
      }
      for (let i = 0; i < 13; i++) {
        const y = horizon + floor * ((1 / (1 + i * 0.27) - 0.22) / 0.78);
        c.moveTo(0, y);
        c.lineTo(w, y);
      }
      c.stroke();
    };
  }
}
