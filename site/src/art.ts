import { t } from './locale';
import { Element, Brush } from 'motmot/core';

export const forms = [t('螺旋', 'Twist'), t('波浪', 'Wave'), t('轨道', 'Orbit')];
export class Sculpture extends Element<{
  angle: number;
  form: number;
  dark: boolean;
  hue: number;
  density: number;
  landing: number;
  fan: number;
}> {
  render() {
    return ({ ctx: c }: Brush) => {
      const { width: w, height: h } = this.config;
      const { angle, form, dark, hue, density, landing, fan } = this.props;
      const scale = Math.min(w / 550, h / 432);
      c.scale(this.PR, this.PR);
      c.translate(w / 2, h / 2);
      c.scale(scale, scale);
      // Sparse drafting grid, fading towards the edges.
      for (let i = -12; i <= 12; i++)
        for (let j = -9; j <= 9; j++) {
          const a = Math.min(1, (13 - Math.abs(i)) * 0.4, (10 - Math.abs(j)) * 0.4);
          c.fillStyle = dark ? 'rgba(255,255,255,' + 0.18 * a + ')' : 'rgba(58,47,37,' + 0.21 * a + ')';
          c.beginPath();
          c.arc(i * 22, j * 22, 0.85, 0, Math.PI * 2);
          c.fill();
        }
      for (const x of [-242, 242])
        for (const y of [-176, 176]) {
          c.fillStyle = dark ? '#74706c' : '#a6a29c';
          c.fillRect(x - 5, y - 0.5, 10, 1);
          c.fillRect(x - 0.5, y - 5, 1, 10);
        }
      c.save();
      c.translate(4, 161);
      c.scale(1, 0.21);
      const sh = c.createRadialGradient(0, 0, 0, 0, 0, 207);
      sh.addColorStop(0, dark ? '#000b' : '#65321a3b');
      sh.addColorStop(0.64, dark ? '#0004' : '#883a1116');
      sh.addColorStop(1, '#0000');
      c.fillStyle = sh;
      c.fillRect(-210, -210, 420, 420);
      c.restore();
      const color = (light: number, sat = 99, shift = 0) =>
        'hsl(' + (hue + shift) + ' ' + sat + '% ' + light + '%)';
      const n = density;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1),
          v = t - 0.5;
        let x = 26 * Math.sin(v * 4 + angle) * 0.64,
          y = -v * 218 - 6;
        let a = angle * 0.52 + t * 1.85 + 0.33;
        let w = 285,
          h = 202,
          r = 23;
        if (form === 1) {
          x = 72 * Math.sin(v * Math.PI * 2 + angle);
          w = 240;
          h = 157;
          a = angle * 0.24 + Math.sin(4 * t + angle) * 0.53;
          r = 46;
        } else if (form === 2) {
          x = 22 * Math.cos(t * 7 + angle);
          w = 322 - 122 * Math.cos(v * Math.PI * 2 + angle * 0.45);
          h = w * 0.77;
          r = h / 2;
          a = t * 3 + 0.4 + angle * 0.4;
          y = -v * 191;
        }
        // Transfer the final crest of the page reveal through the actual stack.
        const arrival = Math.min(1, Math.max(0, (landing - t * 0.38) / 0.62));
        const crest = Math.sin(Math.PI * arrival) ** 2;
        x += crest * 24 + fan * v * 64;
        y -= crest * 9;
        a += crest * 0.28 + fan * v * 0.74;
        const depth = 5.3 * (40 / n);
        const gloss = Math.cos(a * 3 - 0.4);
        for (let j = 1; j >= 0; j--) {
          c.save();
          c.translate(x, y + j * depth);
          c.scale(1, 0.48);
          const g = c.createLinearGradient(-162, -36, 160, 32);
          if (j) {
            g.addColorStop(0, color(46, 100, -5));
            g.addColorStop(0.24, color(52, 100, -4));
            g.addColorStop(0.57, color(33 + gloss * 6, 96, -8));
            g.addColorStop(0.88, color(39, 100, -6));
            g.addColorStop(1, color(51, 96));
          } else {
            const top = i === n - 1;
            g.addColorStop(0, color(70, 100, 5));
            g.addColorStop(0.23, color(62, 100, 4));
            g.addColorStop(0.5, color(top ? 61 : 53 + 6 * gloss, 100));
            g.addColorStop(0.8, color(top ? 55 : 48, 100, -4));
            g.addColorStop(1, color(59, 100, 2));
          }
          c.rotate(a);
          c.beginPath();
          c.roundRect(-w / 2, -h / 2, w, h, r);
          c.fillStyle = g;
          c.fill();
          if (!j) {
            c.strokeStyle = color(79, 100, 7);
            c.lineWidth = 1.25;
            c.stroke();
          }
          c.restore();
        }
      }
    };
  }
}
