import type { Pen } from './design';

const black = '#000000',
  white = '#ffffff',
  paper = '#efefed',
  blue = '#163fff';

// Keep the geometry at one uniform scale. The two repeating prints bleed
// past the edges, while the comparisons fit within a 468-unit safe width.
export function poster(g: Pen, index: number, x: number, y: number, w: number, h: number) {
  if (w <= 0 || h <= 0) return;
  const c = g.c;
  const scale = Math.min(h / 225, w / 468);
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.scale(scale, scale);
  const rx = w / (2 * scale),
    ry = h / (2 * scale);
  c.fillStyle = [paper, blue, black, paper][index];
  c.fillRect(-rx, -ry, 2 * rx, 2 * ry);
  if (index === 0) fleet(g, rx, ry);
  if (index === 1) dashboards(g);
  if (index === 2) matrix(g, rx, ry);
  if (index === 3) sheets(g);
  c.restore();
}

function fleet(g: Pen, rx: number, ry: number) {
  const c = g.c;
  // The diagonal colour break follows the lane between two rows.
  c.save();
  c.transform(1, -0.5, 0, 1, 0, 0);
  c.fillStyle = blue;
  c.fillRect(-rx, 39, 2 * rx, 2 * ry + rx);
  c.restore();
  const body = new Path2D('M-41 -2L13 -29 41 -15 41 -7 -13 20 -41 6Z');
  const glass = new Path2D('M-29 -7L-18 -20 6 -32 28 -21 34 -13 -4 6Z');
  const roof = new Path2D('M-18 -20L6 -32 28 -21 4 -9Z');
  const shadow = new Path2D('M-41 6L12 -20 48 -2 -6 25Z');
  const grille = new Path2D('M-41 0L-13 14V18L-41 4Z');
  const lamps = new Path2D('M-39 1L-33 4V7L-39 4ZM-21 10L-15 13V16L-21 13Z');
  function fill(shape: Path2D, color: string, outline = false) {
    c.fillStyle = color;
    c.fill(shape);
    if (outline) {
      c.strokeStyle = black;
      c.lineWidth = 1.35;
      c.stroke(shape);
    }
  }
  c.scale(1.25, 1.25);
  const rows = Math.ceil(ry / 30) + 2;
  const cols = Math.ceil(rx / 240) + 1;
  for (let row = -rows; row <= rows; row++) {
    for (let col = -cols; col <= cols; col++) {
      const x = 192 * col + (row % 4) * 48 + 14;
      if (Math.abs(x) > rx / 1.25 + 48) continue;
      const y = row * 24 + 1;
      const lane = (x - 14) / 96 + row / 2;
      const paint = lane === 0 ? blue : white;
      c.save();
      c.translate(x, y);
      fill(shadow, black);
      fill(body, paint, true);
      fill(glass, black);
      fill(roof, paint, true);
      fill(grille, black);
      fill(lamps, white);
      g.line(15, -14, 15, -4, paint, 1.6);
      g.line(-13, 12, 41, -15, black, 1);
      for (const u of [-3, 30]) {
        g.circle(u, 14 - u / 2, 5.5, black);
        g.circle(u, 14 - u / 2, 2.4, white);
      }
      c.restore();
    }
  }
}

function dashboards(g: Pen) {
  const c = g.c;
  const chart = new Path2D('M0 38L21 21 38 26 57 11 72 16 88 5 105 13 126 -5');
  const arrow = new Path2D('M0 -3H78L66 -15H74L89 0 74 15H66L78 3H0Z');
  // The same report in positive and negative. Keep the data marks identical.
  for (const side of [-1, 1]) {
    const fg = side < 0 ? white : black,
      bg = side < 0 ? black : white;
    c.save();
    c.translate(93 * side - 101, 24 * side - 68);
    c.fillStyle = bg;
    c.fillRect(0, 0, 202, 136);
    g.line(34, 0, 34, 136, fg);
    g.line(34, 32, 202, 32, fg);
    g.circle(17, 16, 7, fg);
    for (let j = 0; j < 4; j++) g.line(10, 47 + j * 15, 23, 47 + j * 15, fg, j === 0 ? 5 : 2);
    g.line(48, 16, 107, 16, fg, 7);
    g.circle(184, 16, 4, fg);
    for (let j = 0; j < 3; j++) {
      g.line(48, 47 + j * 17, 175, 47 + j * 17, fg, 0.55);
      const x = 48 + j * 46;
      g.line(x, 106, x + 20, 106, fg, 5);
      g.line(x, 117, x + 36, 117, fg, 2);
    }
    c.translate(48, 52);
    c.strokeStyle = blue;
    c.lineWidth = 5.5;
    c.stroke(chart);
    g.circle(126, -5, 5, blue);
    c.restore();
    c.save();
    c.translate(side * 70, -side * 67);
    c.scale(side, side);
    c.fillStyle = white;
    c.fill(arrow);
    c.restore();
  }
}

function matrix(g: Pen, rx: number, ry: number) {
  // Two intersecting signals, screened on the same regular dot lattice.
  const dots = [new Path2D(), new Path2D()];
  const cols = Math.ceil(rx / 13),
    rows = Math.ceil(ry / 13);
  for (let i = -cols; i <= cols; i++) {
    const a = 3.95 * Math.sin(i * 0.24 + 0.65) + 0.6;
    const b = 3.4 * Math.cos(i * 0.31 + 0.95) - 1.3;
    for (let j = -rows; j <= rows; j++) {
      const left = Math.abs(j - a),
        right = Math.abs(j - b);
      const r = 0.78 + 5.35 * Math.exp(-0.124 * Math.min(left * left, right * right));
      const path = dots[left < right ? 1 : 0];
      path.moveTo(i * 13 + r, j * 13);
      path.arc(i * 13, j * 13, r, 0, Math.PI * 2);
    }
  }
  dots.forEach((path, i) => {
    g.c.fillStyle = i ? blue : white;
    g.c.fill(path);
  });
}

function sheets(g: Pen) {
  const c = g.c;
  c.transform(0.95, -0.14, 0.41, 0.74, -9, -16);
  for (let layer = 2; layer >= 0; layer--) {
    c.save();
    c.translate(-121 - layer * 44, -76 + layer * 26);
    const line = layer ? white : black;
    c.fillStyle = [white, black, blue][layer];
    c.fillRect(0, 0, 330, 142);
    for (let i = 0; i <= 6; i++) g.line(i * 55, 0, i * 55, 142, line, 1.2);
    for (let i = 0; i < 7; i++) g.line(0, 22 + 20 * i, 330, 22 + 20 * i, line, 1.2);
    if (!layer) {
      c.fillStyle = black;
      c.fillRect(0, 0, 330, 22);
      c.fillStyle = blue;
      c.fillRect(-58, 62, 388, 20);
      for (let i = 0; i < 6; i++) {
        const x = 9 + i * 55;
        g.line(x, 11, x + 23, 11, white, 5);
        for (let j = 0; j < 6; j++) {
          const y = 32 + 20 * j;
          g.line(x, y, x + 10 + ((i * 17 + j * 7) % 25), y, j === 2 ? white : black, 4);
        }
      }
      g.circle(-28, 72, 5, white);
    }
    c.restore();
  }
}
