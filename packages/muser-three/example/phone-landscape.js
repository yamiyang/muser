// A two-ink woodcut. Each skyline has its own ridgeline, snow and shoreline.
// The horizon only changes when the location changes.
const blue = '#163fff',
  black = '#101010',
  paper = '#f8f8f5';
const outlines = [
  [
    0, 0.78, 0.13, 0.692, 0.22, 0.597, 0.31, 0.47, 0.39, 0.307, 0.44, 0.16, 0.468, 0.145, 0.495, 0.151, 0.561,
    0.324, 0.64, 0.473, 0.75, 0.59, 0.85, 0.678, 1, 0.74,
  ],
  [
    0, 0.55, 0.108, 0.39, 0.2, 0.52, 0.304, 0.29, 0.325, 0.154, 0.376, 0.13, 0.413, 0.4, 0.508, 0.24, 0.548,
    0.085, 0.589, 0.127, 0.612, 0.301, 0.64, 0.25, 0.684, 0.374, 0.727, 0.243, 0.76, 0.46, 0.82, 0.566, 1,
    0.395,
  ],
  [
    0, 0.14, 0.066, 0.282, 0.1, 0.31, 0.2, 0.539, 0.244, 0.582, 0.317, 0.76, 0.446, 0.78, 0.473, 0.491, 0.492,
    0.548, 0.512, 0.378, 0.534, 0.345, 0.564, 0.465, 0.583, 0.429, 0.62, 0.782, 0.72, 0.78, 0.736, 0.585,
    0.765, 0.62, 0.78, 0.78, 1, 0.79,
  ],
];
function trace(c, outline, rough, rand) {
  const path = new Path2D();
  path.moveTo(-1, 306);
  // Midpoint subdivision keeps the same peaks at any device resolution.
  function edge(x, y, u, v, r) {
    if (u - x < 1.25) {
      path.lineTo(u, v);
      return;
    }
    const mid = (y + v) / 2 + (rand() - 0.5) * (u - x) * r;
    edge(x, y, (x + u) / 2, mid, r * 0.96);
    edge((x + u) / 2, mid, u, v, r * 0.96);
  }
  path.lineTo(-1, outline[1] * 300);
  for (let i = 2; i < outline.length; i += 2)
    edge(outline[i - 2] * 390, outline[i - 1] * 300, outline[i] * 390, outline[i + 1] * 300, rough);
  path.lineTo(391, 306);
  path.closePath();
  return path;
}
export function paintLandscape(c, city, time, x = 0, y = 275, w = 390, h = 303) {
  let seed = 7643 + city;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.save();
  c.translate(x, y);
  c.scale(w / 390, h / 300);
  c.beginPath();
  c.rect(0, 0, 390, 300);
  c.clip();
  const night = time === 4;
  const sunX = [66, 111, 250, 304, 297][time],
    sunY = [155, 82, 54, 133, 78][time];
  c.fillStyle = night ? black : time === 3 || time === 0 ? blue : paper;
  c.fillRect(0, 0, 390, 300);
  c.fillStyle = time === 1 || time === 2 ? blue : paper;
  c.beginPath();
  c.arc(sunX, sunY, [44, 35, 31, 51, 28][time], 0, Math.PI * 2);
  c.fill();
  if (night) {
    for (let i = 0; i < 96; i++) c.fillRect(rand() * 390, rand() * 210, 1.35, 1.35);
  }
  const outline = outlines[city];
  const ridge = trace(c, outline, city === 0 ? 0.075 : 0.3, rand);
  c.save();
  c.clip(ridge);
  c.fillStyle = night ? '#a5b3ff' : paper;
  c.fillRect(0, 0, 390, 300);
  // Broken parallel strokes spread from each summit to the foot of the ridge.
  const summit =
    city === 0 ? [181, 44] : city === 1 ? [140, 43, 217, 23, 285, 69] : [0, 22, 208, 91, 292, 181];
  const ink = night ? blue : black;
  for (let i = 0; i < summit.length; i += 2) {
    const u = summit[i],
      v = summit[i + 1];
    const side = time < 2 ? 1 : -1;
    c.fillStyle = ink;
    c.beginPath();
    c.moveTo(u, v);
    c.lineTo(u + side * 190, v + 205);
    c.lineTo(u + side * 38, v + 209);
    c.lineTo(u + side * 12, v + 99);
    c.lineTo(u + side * 16, v + 89);
    c.lineTo(u + side * 4, v + 48);
    c.lineTo(u + side * 6, v + 39);
    c.closePath();
    c.fill();
    for (let j = 0; j < 485; j++) {
      const f = rand() * 2 - 1;
      const t = rand() ** 1.65 * 174;
      const start = u + f * (city === 0 ? t * 0.95 + 8 : 32 + t * 0.24);
      const length = 6 + rand() * 110;
      c.fillStyle = rand() < 0.34 ? blue : rand() < (f * side > 0 ? 0.78 : 0.24) ? ink : paper;
      c.globalAlpha = 0.39 + rand() * 0.61;
      c.beginPath();
      c.moveTo(start, v + t);
      const d = f * length * (city === 0 ? 1.06 : 0.44);
      c.lineTo(start + d * 0.38 + rand() * 8 - 4, v + t + length * 0.46);
      c.lineTo(start + d + rand() * 13 - 5, v + t + length);
      c.lineTo(start + d * 0.4 - rand() * 3, v + t + length * 0.46);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  c.fillStyle = ink;
  c.fill(
    trace(
      c,
      city === 2
        ? [0, 0.36, 0.27, 0.728, 0.5, 0.52, 0.53, 0.48, 0.585, 0.62, 0.73, 0.78, 1, 0.57]
        : [0, 0.49, 0.31, 0.594, 0.4, 0.457, 0.46, 0.39, 0.5, 0.5, 0.54, 0.435, 0.66, 0.618, 1, 0.53],
      0.45,
      rand
    )
  );
  c.restore();
  if (city !== 2) {
    c.fillStyle = blue;
    c.fill(
      trace(c, [0, 0.58, 0.12, 0.7, 0.24, 0.726, 0.36, 0.674, 0.58, 0.764, 0.76, 0.646, 1, 0.53], 0.43, rand)
    );
    c.fillStyle = black;
    c.fill(trace(c, [0, 0.69, 0.29, 0.78, 0.62, 0.815, 0.9, 0.73, 1, 0.66], 0.25, rand));
  }
  c.fillStyle = night ? black : blue;
  c.fillRect(0, 239, 390, 61);
  for (let i = 0; i < 510; i++) {
    const x = i % 2 ? 390 * rand() : sunX + (rand() - 0.5) * 102;
    const y = 240 + rand() * 64;
    c.fillStyle = Math.abs(x - sunX) < rand() * 59 ? paper : night ? blue : black;
    c.fillRect(x, y, 1 + rand() * 14, 0.35 + rand() * 1.2);
  }
  c.restore();
}
