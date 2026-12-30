import { Brush, Element } from 'muser';

// One cached layer behind the whole hero. No camera input here. Rotating the
// handset reuses the landscape, changing the forecast redraws it.
export class Panorama extends Element<{ city: number; time: number; dark: boolean; narrow: boolean }> {
  render() {
    return ({ ctx: c }: Brush) => {
      const { city, time, dark, narrow } = this.props;
      const { width: w, height: h } = this.config;
      const bg = dark ? '#090b18' : '#f6f7fc';
      const [zenith, sky, haze, glow, light] = [
        ['#19214e', '#556abc', '#cf86ad', '#ffada6', '#ffe6bd'],
        ['#173364', '#2469ac', '#65babf', '#f9cdaf', '#fff9e1'],
        ['#182e5f', '#4169be', '#6ebde5', '#b3deff', '#fcfff5'],
        ['#151842', '#443884', '#a967a0', '#fd948c', '#ffddab'],
        ['#081430', '#112754', '#2c5b8c', '#4db7c4', '#ddfff9'],
      ][time];
      let seed = 13571 + city * 97;
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const base = narrow ? 0.754 : 0.699;
      const sea = h * base;
      const sx = w * (narrow ? 0.84 : time === 0 ? 0.57 : 0.878);
      const sy = sea - h * (time === 4 ? 0.292 : time === 3 ? (narrow ? 0.134 : 0.124) : 0.21);
      const r = Math.min(w, h) * (time === 4 ? 0.037 : 0.071);
      const skyX = w * (narrow ? 0.61 : 0.79);
      const rect = (fill: string | CanvasGradient, x = 0, y = 0, width = w, height = h) => {
        c.fillStyle = fill;
        c.fillRect(x, y, width, height);
      };
      const dot = (x: number, y: number, r: number, color: string) => {
        c.beginPath();
        c.arc(x, y, r, 0, 2 * Math.PI);
        c.fillStyle = color;
        c.fill();
      };
      const star = (x: number, y: number, a: number) => {
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const b = (i * Math.PI) / 4;
          const radius = i % 2 ? 0.16 : 1;
          c.lineTo(x + Math.cos(b) * a * radius, y + Math.sin(b) * a * radius * 1.35);
        }
        c.fillStyle = '#f2e9ff';
        c.fill();
      };
      const glowAt = (x: number, y: number, r: number, col: string) => {
        const grad = c.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, col);
        grad.addColorStop(1, col.slice(0, 7) + '00');
        rect(grad, x - r, y - r, 2 * r, 2 * r);
      };
      c.scale(this.PR, this.PR);
      const air = c.createLinearGradient(0, 0, 0, sea);
      air.addColorStop(0, bg);
      air.addColorStop(0.28, dark ? zenith : '#b7c5ef');
      air.addColorStop(0.6, dark ? sky : '#b5baee');
      air.addColorStop(0.79, haze);
      air.addColorStop(0.96, glow);
      air.addColorStop(1, light);
      rect(air);
      glowAt(skyX, sea, h * 0.8, glow + '75');
      glowAt(sx, sy, r * 3.8, light + '92');
      if (city === 2 && time === 4) {
        for (let x = 0; x < w; x += 2) {
          const u = x / w;
          const y = sea * (0.57 + 0.08 * Math.cos(u * 13) + 0.072 * Math.cos(u * 6 - 0.9));
          const size = h * (0.2 + 0.04 * Math.sin(u * 22));
          const beam = c.createLinearGradient(x, y - size, x, y + 9);
          beam.addColorStop(0, '#38c9ff00');
          beam.addColorStop(0.8, '#50ebc1');
          beam.addColorStop(1, '#4de6c500');
          c.globalAlpha = 0.13 + 0.12 * rand() + 0.07 * Math.cos(u * 97);
          rect(beam, x, y - size, 2, size + 9);
        }
        c.globalAlpha = 1;
      }
      glowAt(sx, sy, r * 1.85, light + 'b0');
      dot(sx, sy, r, light);
      for (let i = 0; i < Math.floor(w * 0.5); i++) {
        const x = w * rand(),
          y = rand() * sea * 0.82;
        c.globalAlpha = (0.18 + 0.7 * rand()) * (1 - y / sea);
        if (i % 52 === 0) star(x, y, rand() * 3 + 1.7);
        else dot(x, y, 0.22 + Math.pow(rand(), 5) * 1.15, '#f1eaff');
      }
      c.globalAlpha = 1;
      for (let i = 0; i < 45; i++) {
        const x = rand() * w,
          y = sea * (0.56 + rand() * 0.35),
          width = w * (0.013 + 0.21 * rand());
        const line = c.createLinearGradient(x - width, y, x + width, y);
        line.addColorStop(0, light + '00');
        line.addColorStop(0.46, light + '31');
        line.addColorStop(1, light + '00');
        rect(line, x - width, y, width * 2, 0.3 + rand() * 1.3);
      }
      const ridge = (color: string, level: number, rough: number, peak: (t: number) => number) => {
        c.beginPath();
        c.moveTo(-1, sea + 1);
        const f = rand() * 14;
        for (let i = 0; i <= w + 1; i += 1) {
          const t = i / w;
          const grain =
            Math.sin(t * 24 + f) * 0.45 +
            Math.sin(t * 81 + f) * 0.17 +
            Math.sin(t * 158) * 0.07 +
            Math.sin(t * 307) * 0.04 +
            rand() * 0.07;
          c.lineTo(i, sea - (level + rough * grain * (narrow ? 0.54 : 1) + peak(t)) * h);
        }
        c.lineTo(w + 1, sea + 1);
        c.fillStyle = color;
        c.fill();
      };
      ridge(sky + '66', 0.074, 0.087, (t) => 0.02 * Math.sin(t * 16));
      ridge(sky + 'b3', 0.046, 0.059, (t) => 0.012 * Math.sin(t * 24));
      const mx = w * (narrow ? 0.16 : 0.526);
      if (city === 0) {
        const size = Math.min(h * 0.215, w * 0.248);
        const y = sea - size;
        c.save();
        c.translate(mx, y);
        c.scale(size / 100, size / 100);
        c.beginPath();
        c.moveTo(-178, 101);
        c.bezierCurveTo(-80, 69, -59, 51, -10, 1);
        c.lineTo(-5, -0.2);
        c.lineTo(2, 0.4);
        c.lineTo(6, -0.1);
        c.lineTo(12, 1.1);
        c.bezierCurveTo(62, 58, 107, 78, 184, 101);
        c.closePath();
        c.clip();
        const rock = c.createLinearGradient(0, 0, 0, 101);
        rock.addColorStop(0, '#55407e');
        rock.addColorStop(0.54, sky);
        rock.addColorStop(1, haze);
        rect(rock, -200, -2, 400, 104);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(117, 11);
        c.lineTo(179, 100);
        c.lineTo(83, 82);
        c.lineTo(51, 55);
        c.lineTo(53, 68);
        c.lineTo(14, 34);
        c.lineTo(16, 43);
        c.fillStyle = haze;
        c.fill();
        for (let i = 0; i < 60; i++) {
          const x = (rand() - 0.5) * 295;
          c.beginPath();
          c.moveTo(x * 0.063, -1);
          const d = rand() * 37 + 32;
          c.lineTo(x * d * 0.0065 + rand() * 17 - 6, d);
          c.lineTo(x, 101);
          c.lineTo(x * d * 0.0065, d + 6);
          c.fillStyle = x > 0 ? light + '41' : '#10153e51';
          c.fill();
        }
        for (let i = 0; i < 2; i++) {
          c.beginPath();
          c.moveTo(-57, -3);
          c.lineTo(61, -3);
          for (let j = 26; j >= -26; j--) {
            const x = j * 1.5,
              depth = rand() * 28 + 7 + Math.abs(x) * 0.3;
            c.lineTo(x * (0.81 + depth / 50), depth * (1 - i * 0.29));
          }
          c.fillStyle = i ? light + 'eb' : '#d3c5ffbb';
          c.fill();
        }
        c.restore();
      } else if (city === 1) {
        ridge(
          '#423679',
          0.032,
          0.098,
          (t) => 0.125 * Math.abs(Math.sin(t * 16)) + 0.062 * Math.sin(116 * t) + 0.026 * Math.sin(211 * t)
        );
        ridge('#352859', 0.017, 0.048, (t) => 0.072 * Math.abs(Math.sin(t * 18)) + 0.045 * Math.cos(98 * t));
      } else {
        ridge('#222b53', 0.02, 0.04, (t) =>
          Math.max(
            ...(narrow ? [0.09, 0.17, 0.83, 0.96] : [0.48, 0.53, 0.545, 0.918]).map(
              (x, k) =>
                Math.pow(Math.max(0, 1 - Math.abs(x - t) / (k === 2 ? 0.005 : 0.013)), 0.31) *
                (0.15 - k * 0.021)
            )
          )
        );
      }
      ridge(
        '#282451ba',
        0.024,
        0.045,
        (t) => 0.07 * Math.pow(Math.abs(t - 0.58) * 1.8, 4) + 0.076 * Math.max(0, (t - 0.9) * 10)
      );
      ridge(
        '#141637',
        0.002,
        0.021,
        (t) => 0.084 * Math.max(0, 1 - t * 1.8) + 0.062 * Math.max(0, (t - 0.83) * 6)
      );
      for (let i = 0; i < w * 0.28; i++) {
        const x = rand() * w;
        if (x > sx - r * 1.8 && x < sx + r * 1.8) continue;
        const y = sea - 2 - rand() * h * 0.014;
        c.globalAlpha = rand() * 0.92;
        rect(i % 3 ? light : '#b8cbff', x, y, 0.7 + rand() * 2, 1.25);
        if (i % 6 === 0) glowAt(x, y, 5, light + '70');
      }
      c.globalAlpha = 1;
      const water = c.createLinearGradient(0, sea, 0, h);
      water.addColorStop(0, haze);
      water.addColorStop(0.18, sky);
      water.addColorStop(0.73, zenith);
      water.addColorStop(1, bg);
      rect(water, 0, sea, w, h - sea);
      for (let i = 0; i < w * 1.5; i++) {
        const d = rand() ** 1.5;
        const x = i % 4 ? w * rand() : sx + (rand() - 0.5) * r * (1.5 + d * 6);
        const lit = Math.abs(x - sx) < r * (0.6 + rand() * d * 4);
        c.globalAlpha = rand() * (lit ? 0.94 : 0.38) * (1 - d);
        rect(
          lit ? light : i % 2 ? '#18142e' : '#c8beff',
          x,
          sea + d * (h - sea),
          rand() * (6 + d * 29),
          0.45 + d * 1.9
        );
      }
      c.globalAlpha = 1;
      const shade = c.createLinearGradient(0, 0, narrow ? 0 : w, narrow ? sea : 0);
      shade.addColorStop(0, bg + 'fb');
      shade.addColorStop(narrow ? 0.5 : 0.268, bg + (dark ? 'd8' : 'ed'));
      shade.addColorStop(narrow ? 0.73 : 0.537, bg + '2b');
      shade.addColorStop(1, bg + '0d');
      rect(shade);
      const feather = c.createLinearGradient(0, 0, 0, h);
      feather.addColorStop(0, bg);
      feather.addColorStop(0.25, bg + '00');
      feather.addColorStop(base - 0.012, bg + '00');
      feather.addColorStop(0.902, bg + 'ce');
      feather.addColorStop(1, bg);
      rect(feather);
    };
  }
}
