import type { Pen } from './design';

const ink = '#10172f',
  lilac = '#bbabff',
  mint = '#80ebdd',
  paper = '#f0f3ff';

// Use one scale for both axes so a narrow card crops the patterns, not the artwork.
export function poster(g: Pen, index: number, x: number, y: number, w: number, h: number) {
  if (w <= 0 || h <= 0) return;
  const c = g.c;
  const scale = Math.min(h / 162, w / 360);
  const rx = w / (2 * scale),
    ry = h / (2 * scale);
  const colors = [
    ['#171e36', '#343d64'],
    ['#1e274b', '#363564'],
    ['#101830', '#222549'],
    ['#1b2848', '#32325c'],
  ][index];
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.scale(scale, scale);
  const bg = c.createLinearGradient(-rx, -ry, rx, ry);
  bg.addColorStop(0, colors[0]);
  bg.addColorStop(1, colors[1]);
  c.fillStyle = bg;
  c.fillRect(-rx, -ry, 2 * rx, 2 * ry);
  if (index === 0) fleet(g, rx, ry);
  if (index === 1) dashboards(g);
  if (index === 2) matrix(g, rx, ry);
  if (index === 3) sheets(g);
  c.restore();
}

function fleet(g: Pen, rx: number, ry: number) {
  const c = g.c;
  // Reuse the same projected body, windows and trim in every parking space.
  const body = new Path2D('M-41 -2 L13 -29 41 -15 41 -7  -13 20 -41 6Z');
  const side = new Path2D('M-13 12 L41 -15V-7L-13 20Z');
  const glass = new Path2D('M-29 -7L-18 -20 6 -32 28 -21 34 -13 -4 6Z');
  const roof = new Path2D('M-18 -20L6 -32 28 -21 4 -9Z');
  const trim = new Path2D('M-29 -7L-4 6 4 -9 -18 -20ZM-41 -2L-13 12V15L-41 1Z');
  const lamps = new Path2D('M-39 0L-33 3V6L-39 3ZM-21 9L-15 12V15L-21 12Z');
  const base = new Path2D('M-43 12L12 -17 45 -3 44 3 -12 31Z');
  const palette = [mint, lilac, '#6376cc', paper, '#8298cb', lilac, '#729fc8'];
  const fill = (p: Path2D, color: string) => {
    c.fillStyle = color;
    c.fill(p);
  };
  for (let row = -Math.ceil(ry / 24) - 2; row <= Math.ceil(ry / 24) + 2; row++) {
    for (let col = -Math.ceil(rx / 192) - 1; col <= Math.ceil(rx / 192) + 1; col++) {
      const x = 192 * col + (row % 4) * 48;
      if (Math.abs(x) > rx + 46) continue;
      const paint = palette[(row * row + col * 3 + row * col + 700) % 7];
      c.save();
      c.translate(x, row * 24 + 3);
      g.line(-63, -4, 18, -44, '#9bb9ff44', 1.5);
      fill(base, '#050d2070');
      fill(body, paint);
      fill(side, '#10173566');
      fill(glass, '#141d38');
      fill(trim, '#b3cef067');
      fill(roof, paint);
      g.line(15, -14, 15, -4, paint, 2);
      g.line(-31, 5, -23, 9, ink, 2);
      fill(lamps, '#c5fff9');
      for (const u of [-3, 30]) {
        g.circle(u, 14 - u / 2, 5.4, '#0a0f21');
        g.circle(u, 14 - u / 2, 2.5, '#94a4c7');
      }
      c.restore();
    }
  }
}

function dashboards(g: Pen) {
  const c = g.c;
  const chart = new Path2D('M0 31L14 22 25 25 41 10 55 17 65 15 80 19 94 6 104 10 119 0');
  const area = new Path2D(chart);
  area.lineTo(119, 36);
  area.lineTo(0, 36);
  c.strokeStyle = '#9bb6ea33';
  c.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.ellipse(0, 0, 211 + i * 26, 72 + i * 16, -0.15, 0, Math.PI * 2);
    c.stroke();
  }
  for (const sign of [-1, 1]) {
    const color = sign < 0 ? mint : lilac;
    c.save();
    c.translate(sign * 92, 0);
    c.rotate(sign * 0.068);
    g.box(-87, -53, 178, 122, 11, '#07082366');
    g.box(-89, -60, 178, 122, 10, '#252f50', '#7884b7');
    g.box(-82, -53, 25, 108, 5, ink);
    g.circle(-69, -42, 5, color);
    for (let k = 0; k < 5; k++) g.box(-76, k * 13 - 27, 13, k ? 2.4 : 6, 2, k ? '#8995bf' : color);
    g.box(-47, -46, 44, 6, 3, paper);
    g.box(-47, -34, 25, 3, 1.5, '#96a1ca');
    g.circle(72, -43, 6, color);
    for (let j = 0; j < 3; j++) {
      g.line(-47, j * 13 - 18, 73, j * 13 - 18, '#404b72');
      g.box(-47 + j * 42, 26, 36, 22, 4, '#18203c');
      g.box(-42 + j * 42, 31, 15, 3, 1.5, paper);
      g.box(-42 + j * 42, 38, 24, 3, 1.5, color);
    }
    c.translate(-47, -21);
    c.fillStyle = color + '23';
    c.fill(area);
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.lineJoin = 'round';
    c.stroke(chart);
    g.circle(119, 0, 3, color);
    c.restore();
  }
  g.circle(0, 0, 18, '#58628c');
  g.circle(0, 0, 15, ink);
  g.arrow(0, -4, 0, mint, 7);
  g.arrow(0, 4, Math.PI, lilac, 7);
}

function matrix(g: Pen, rx: number, ry: number) {
  const tones = ['#2a355a', '#414d85', '#656ab6', '#a198eb', '#c1acff', '#a1d8f9', mint];
  const cells = tones.map(() => new Path2D());
  for (let i = -Math.ceil(rx / 11); i <= Math.ceil(rx / 11); i++) {
    const line = 3.1 * Math.sin(i * 0.27) + 1.35 * Math.sin(i * 0.49 + 1.8);
    for (let j = -Math.ceil(ry / 11); j <= Math.ceil(ry / 11); j++) {
      const d = Math.abs(j - line);
      const tone = Math.max(0, Math.round(6.2 - d * 1.52));
      const size = tone > 2 ? 8.5 : 6.5;
      cells[tone].roundRect(i * 11 - size / 2, j * 11 - size / 2, size, size, 1.6);
    }
  }
  cells.forEach((p, i) => {
    g.c.fillStyle = tones[i];
    g.c.fill(p);
  });
}

function sheets(g: Pen) {
  const c = g.c;
  c.transform(0.96, -0.068, 0.36, 0.73, -10, -10);
  for (let layer = 2; layer >= 0; layer--) {
    c.save();
    c.translate(layer * -32, layer * 19);
    g.box(-127, -59, 316, 115, 8, '#06091e68');
    g.box(-127, -64, 316, 115, 8, ['#222d4e', '#8275cc', '#66cbc7'][layer], '#bbcbff80');
    const rule = layer ? '#ffffff44' : '#3d486e';
    if (!layer) {
      g.box(-121, -58, 304, 16, 4, ink);
      g.box(-121, -10, 304, 15, 2, '#48447b');
      g.box(-121, -10, 4, 15, 2, lilac);
    }
    for (let i = 1; i <= 5; i++) g.line(-121, -40 + 15 * i, 183, -40 + 15 * i, rule);
    for (let col = 0; col < 6; col++) {
      const left = -111 + col * 50;
      if (col) g.line(left - 8, -40, left - 8, 45, rule);
      if (layer) continue;
      g.box(left, -52, 22 + (col % 3) * 4, 4, 2, '#dee2ff');
      for (let r = 0; r < 6; r++) {
        const color = r === 2 ? lilac : col === 0 ? paper : col === 4 ? mint : '#8f9dc7';
        g.box(left, -35 + 15 * r, 12 + ((r * 17 + col * 7) % 21), 4, 2, color);
      }
    }
    c.restore();
  }
}
