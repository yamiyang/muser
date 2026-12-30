// Ink washes from the horizon to the foreground, in local time.
//          Sky        Haze       Far        Middle     Near       Water
const washes = [
  ['#ccdeef', '#fff0df', '#bacbd7', '#82a0b6', '#41657e', '#9dbed1'],
  ['#b5def8', '#eff9fc', '#adcedd', '#70a1b9', '#336482', '#75b9d4'],
  ['#a8d4f6', '#eaf4ff', '#9ebed7', '#6796bc', '#2b5678', '#82b4da'],
  ['#c1ceef', '#fff1e7', '#b6bfd9', '#8196bc', '#395778', '#90aed3'],
  ['#193663', '#8fa8c9', '#53739e', '#2c4a75', '#162d4c', '#22416a'],
];
const ink = '#132731',
  paper = '#fffffb',
  ash = '#b2c8d4';
export function skyColor(time) {
  return washes[time][0];
}

function wash(c, start, end, ...colors) {
  const g = c.createLinearGradient(0, start, 0, end);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function glow(c, x, y, w, h, color) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

const turn = Math.PI * 2;
function random(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function shape(c, color, d) {
  c.fillStyle = color;
  c.fill(typeof d === 'string' ? new Path2D(d) : d);
}
function disc(c, color, x, y, r) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, turn);
  c.fill();
}
function stroke(c, color, width, d) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(new Path2D(d));
}
function stamp(c, x, y, scale, draw) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  draw();
  c.restore();
}

// Fine brushwork varies only along the ridge, without
// moving a landmark or changing its outline as the hour changes.
function contour(points, roughness, rand) {
  const p = new Path2D();
  let [x, y] = points;
  p.moveTo(x, y);
  for (let i = 2; i < points.length; i += 2) {
    const u = points[i],
      v = points[i + 1];
    const n = Math.ceil(Math.hypot(u - x, v - y) / 2);
    for (let j = 1; j < n; j++)
      p.lineTo(
        x + ((u - x) * j) / n + (rand() - 0.5) * roughness,
        y + ((v - y) * j) / n + (rand() - 0.5) * roughness
      );
    p.lineTo(u, v);
    x = u;
    y = v;
  }
  p.closePath();
  return p;
}

function sky(c, city, time) {
  const night = time === 4;
  const [sky, mist, ridge, stone, near, river] = washes[time];
  const x = [
    [180, 164, 255, 237, 222],
    [163, 191, 228, 220, 205],
    [167, 152, 308, 304, 168],
  ][city][time];
  const y = [100, 61, 44, 76, 52][time];
  const r = [31, 23, 19, 37, 24][time];
  // Begin with a level strip matching the sky above the landscape.
  c.fillStyle = wash(c, 4, 167, sky, mist);
  c.fillRect(0, 0, 390, 300);
  if (night) {
    const rand = random(17);
    for (let i = 0; i < 39; i++) disc(c, '#e0f4ffae', rand() * 390, 5 + rand() * 122, 0.2 + rand() * 0.8);
  }
  glow(c, x, y, r * 1.6, r * 1.6, night ? '#d3e8ff55' : '#fff9e5ab');
  disc(c, paper, x, y, r);
  if (!night) {
    const [u, v] = [
      [132, 41],
      [156, 72],
      [86, 39],
    ][city];
    for (const [dx, dy, s] of [
      [-21, 11, 0.47],
      [0, 0, 0.8],
      [21, -7, 0.53],
      [35, -5, 0.3],
      [-11, 8, 0.3],
    ])
      stamp(c, u + dx, v + dy, s, () =>
        shape(c, '#304e6d', 'M-13 -3Q-6 -5 0 0Q4 -7 11 -7Q4 -4 1 2L-1 2Q-4 -2 -13 -3')
      );
    glow(c, 75, 81, 176, 8, '#fffbefa1');
    glow(c, 295, 105, 180, 13, '#fffaf8b8');
  }
  return { x, night, mist, ridge, stone, near, river, far: wash(c, 75, 161, ridge, mist) };
}

function fog(c, y, color) {
  c.fillStyle = wash(c, y - 32, y + 4, color + '00', color);
  c.fillRect(0, y - 32, 390, 332 - y);
  glow(c, 119, y - 14, 181, 8, color + 'c9');
  glow(c, 304, y - 22, 134, 9, color + 'dc');
}

// Build up translucent ink on the lit and shaded sides of the rock.
function crags(c, outline, faces, color, highlight, seed) {
  const rand = random(seed);
  const ridge = contour(outline, 2.7, rand);
  shape(c, color, ridge);
  c.save();
  c.clip(ridge);
  const cuts = new Path2D();
  const shade = new Path2D();
  for (const [x, y, span, slope] of faces) {
    glow(c, x + 40 * slope, y + 43, Math.abs(span) * 1.7, 106, highlight + '57');
    for (let j = 0; j < 106; j++) {
      const t = rand(),
        offset = (t * 2 - 0.71) * span;
      const h = rand() ** 1.55 * 116;
      const u = x + offset + h * slope,
        v = y + h + Math.abs(offset) * 0.7;
      const len = 4 + rand() ** 2 * 52,
        w = (0.3 + rand() * 2.25) * (0.16 + t);
      const m = u + slope * len * 0.6 + rand() * 5 - 2;
      const brush = t > 0.37 ? cuts : shade;
      brush.moveTo(u, v);
      brush.lineTo(m, v + len * 0.56);
      brush.lineTo(u + slope * len, v + len);
      brush.lineTo(m + Math.sign(span) * w, v + len * 0.43);
      brush.closePath();
    }
  }
  shape(c, '#14345321', shade);
  shape(c, highlight + '3a', cuts);
  for (let i = 0; i < 208; i++) {
    const f = faces[i % faces.length];
    const y = rand() * 132;
    const u = f[0] + y * f[3] + (rand() - 0.77) * f[2] * 2.5;
    c.beginPath();
    c.ellipse(u, f[1] + y, 1 + rand() * 4, 3 + rand() * 13, -f[3], 0, turn);
    c.fillStyle = '#24476810';
    c.fill();
  }
  c.restore();
}

function bank(c, points, color, seed) {
  const rand = random(seed);
  const land = contour(points, 3, rand);
  for (let i = 2; i < points.length - 2; i += 2) {
    const x = points[i - 2],
      y = points[i - 1],
      width = points[i] - x;
    for (let j = 0; j < width; j += 2) {
      const r = 0.6 + rand() ** 2 * 2.6;
      land.moveTo(x + j + r, y + ((points[i + 1] - y) * j) / width);
      land.arc(x + j, y + ((points[i + 1] - y) * j) / width, r, 0, turn);
    }
  }
  shape(c, color, land);
}

// Reflect the shoreline in layered washes, broken by fine ripples.
function water(c, light, top, banks, seed) {
  const { x, night, mist, river, near } = light;
  const rand = random(seed);
  c.fillStyle = wash(c, top, 295, mist, river);
  c.fillRect(0, top, 390, 300 - top);
  c.save();
  c.beginPath();
  c.rect(0, top, 390, 300 - top);
  c.clip();
  for (const [u, span, depth] of banks) {
    glow(c, u, top, span / 2, depth, near + 'c3');
    c.fillStyle = wash(c, top, top + depth, near + '55', near + '00');
    for (let j = 0; j < depth; j += 1.8) {
      const w = span * (1 - j / depth) * (0.58 + rand() * 0.33);
      const left = u - w / 2 + (rand() - 0.5) * (8 + j * 0.2);
      c.fillRect(left, top + j, w, 0.3 + rand() * 0.91);
    }
  }
  glow(c, x, top, 64, 124, night ? '#d5efff7d' : '#fff9eeeb');
  for (let i = 0; i < 176; i++) {
    const u = rand() * 390,
      v = rand() ** 1.5 * (298 - top);
    c.fillStyle = i % 3 ? '#f5ffff7c' : near + '45';
    c.fillRect(u, top + v, 1 + rand() ** 2 * (6 + 0.24 * v), 0.2 + rand() * 0.75);
  }
  c.fillStyle = '#fffffada';
  for (let i = 0; i < 88; i++) {
    const v = rand() * (298 - top);
    c.fillRect(x + (rand() - 0.5) * (19 + v * 0.48), top + v, 1 + rand() ** 2 * 13, 0.4 + rand() * 0.88);
  }
  c.restore();
}

function raft(c, night) {
  const rand = random(67);
  c.fillStyle = '#1c3e604f';
  for (let i = 0; i < 32; i++)
    c.fillRect(-57 + rand() * 101, 4 + rand() ** 2 * 19, 3 + rand() * 16, 1 + rand());
  shape(c, ink, 'M-74 -8Q-57 -4 -49 -5L56 -5L72 -10Q70 -3 54 2H-47Q-63 1 -74 -8');
  stroke(c, paper, 0.8, 'M-60 -3Q-54 -1 -45 -1L56 -2');
  // Wicker basket, cormorant and the boatman leaning on his pole.
  shape(
    c,
    ink,
    'M-44 -4V-11Q-41 -20 -29 -15L-24 -11V-4ZM39 -4L40 -10L36 -12Q35 -23 40 -22L44 -20L40 -20Q37 -15 42 -14L53 -10L48 -10L43 -8L42 -4Z'
  );
  stroke(c, paper, 1, 'M-39 -13L-37 -6M-35 -14L-33 -6M-31 -13L-29 -6');
  shape(
    c,
    ink,
    'M-12 -4L-7 -21L-9 -30L-4 -35L-5 -40L2 -40L1 -34L5 -29L13 -26L18 -29L19 -26L13 -22L3 -24L5 -19L2 -18L9 -4H4L-3 -16L-8 -4ZM-15 -38L0 -46L11 -37Z'
  );
  stroke(c, paper, 1, 'M-5 -38L4 -38M-6 -29L1 -24');
  stroke(c, ink, 1.8, 'M-16 -52L54 4');
  if (night) {
    stroke(c, ink, 1.5, 'M-51 0V-25H-42V-21');
    disc(c, paper, -42, -19, 4);
  }
}
function guilin(c, light) {
  const { far, night, mist, near } = light;
  const stone = wash(c, 73, 178, light.stone, light.ridge, mist);
  const close = wash(c, 20, 195, near, near, light.stone);
  const middle = wash(c, 170, 206, light.stone, light.ridge);
  shape(
    c,
    far,
    contour(
      [
        -2, 82, 85, 111, 142, 128, 151, 99, 158, 91, 163, 103, 167, 118, 173, 114, 181, 112, 186, 118, 194,
        145, 201, 151, 212, 114, 223, 104, 229, 108, 237, 132, 244, 136, 247, 152, 249, 138, 254, 126, 259,
        105, 272, 92, 281, 102, 302, 116, 393, 107, 393, 210, -2, 210,
      ],
      2.5,
      random(88)
    )
  );
  fog(c, 148, mist);
  crags(
    c,
    [
      -2, 116, 67, 135, 88, 117, 98, 84, 110, 68, 119, 67, 128, 74, 135, 91, 144, 125, 152, 139, 157, 141,
      163, 132, 170, 130, 181, 139, 188, 164, 213, 184, -2, 186,
    ],
    [
      [111, 67, 18, 0.22],
      [171, 130, 12, 0.14],
    ],
    stone,
    mist,
    17
  );
  crags(
    c,
    [
      201, 186, 222, 172, 235, 151, 245, 147, 255, 156, 265, 137, 278, 101, 286, 91, 292, 75, 299, 70, 304,
      71, 312, 83, 320, 110, 333, 132, 392, 91, 392, 191,
    ],
    [
      [299, 68, -15, -0.25],
      [245, 146, -8, -0.22],
    ],
    stone,
    mist,
    72
  );
  fog(c, 171, mist);
  crags(
    c,
    [
      -4, 68, 13, 49, 23, 22, 32, 15, 44, 18, 53, 32, 60, 61, 67, 70, 71, 97, 76, 104, 84, 102, 93, 111, 104,
      144, 122, 159, 131, 181, 170, 200, -4, 202,
    ],
    [
      [36, 12, 21, 0.23],
      [73, 101, 18, 0.32],
    ],
    close,
    mist,
    26
  );
  crags(
    c,
    [
      248, 198, 282, 180, 290, 157, 305, 146, 316, 124, 322, 105, 331, 97, 341, 108, 350, 92, 361, 53, 372,
      39, 381, 38, 393, 47, 393, 205,
    ],
    [
      [373, 35, -18, -0.19],
      [329, 96, -11, -0.25],
    ],
    close,
    mist,
    346
  );
  fog(c, 195, mist);
  bank(
    c,
    [
      -2, 193, 48, 197, 102, 191, 140, 195, 163, 190, 198, 202, 238, 193, 278, 190, 326, 187, 392, 169, 392,
      210, -2, 210,
    ],
    middle,
    432
  );
  glow(c, 201, 202, 118, 10, mist);
  const trees = wash(c, 182, 205, near, ink);
  bank(c, [-2, 180, 32, 190, 56, 189, 77, 196, 124, 203, 170, 209, -2, 218], trees, 44);
  bank(c, [237, 210, 291, 202, 324, 192, 347, 194, 391, 176, 391, 218, 237, 218], trees, 89);
  water(
    c,
    light,
    210,
    [
      [27, 245, 117],
      [96, 106, 53],
      [327, 156, 66],
      [391, 175, 125],
    ],
    45
  );
  stamp(c, 205, 247, 0.76, () => raft(c, night));
}

function leifeng(c, night) {
  const lit = night ? '#fff5cf' : ash;
  stroke(c, ink, 2, 'M0 -108V-89');
  shape(c, ink, 'M-4 -91L-1 -103H1L4 -91Z');
  for (let i = 0; i < 5; i++) {
    const span = 14 + i * 2;
    const y = -81 + i * 16;
    c.fillStyle = ink;
    c.fillRect(-span, y, span * 2, 16);
    c.fillRect(-span - 5, y + 11, 2 * span + 10, 2.5);
    c.fillStyle = lit;
    for (let j = -2; j <= 2; j++) c.fillRect(j * span * 0.36 - 1.4, y + 4, 2.8, 6);
    stamp(c, 0, y, (span + 12) / 30, () => {
      shape(c, ink, 'M-32 -4Q-19 0 -5 -10L0 -13L5 -10Q19 0 32 -4L27 2L0 4L-27 2Z');
      stroke(c, paper, 0.85, 'M-28 0L0 2L28 0');
    });
  }
  shape(c, ink, 'M-36 -4H36V2H-36Z');
}

function willow(c) {
  const rand = random(1624);
  shape(c, ink, 'M-2 81Q32 41 53 29L80 24Q106 23 136 -5Q111 9 87 12L55 17L25 35L47 7Q25 10 -2 34Z');
  for (const [u, v, count] of [
    [30, 13, 5],
    [49, 24, 4],
    [92, 12, 6],
    [127, 1, 4],
  ]) {
    for (let i = 0; i < count; i++) {
      let x = u,
        y = v;
      const n = Math.ceil(7 + rand() * 10 - u * 0.03);
      for (let j = 0; j < n; j++) {
        const dx = ((i - count / 2) * 3.1) / (j + 1) + Math.sin(j * 0.35);
        const dy = j === 0 ? rand() * 3 : 5.5;
        stroke(c, '#234b62', 0.85, `M${x} ${y}l${dx} ${dy}`);
        x += dx;
        y += dy;
        if (j === 0) continue;
        const side = j % 2 ? -1 : 1;
        const length = 10 + rand() * 11;
        shape(c, '#183e54df', `M${x} ${y}q${side * 8} 5 ${side * 5} ${length}Z`);
      }
    }
  }
}

function lantern(c, x, y, scale, night) {
  stamp(c, x, y, scale, () => {
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(0, i * 2, 24 + i * 10, 2 + i * 3, 0, 0, turn);
      c.strokeStyle = '#22486d57';
      c.lineWidth = 1;
      c.stroke();
    }
    shape(c, ink, 'M-17 0L-15 -5H-8L-6 -10H6L8 -5H15L17 0ZM-16 -31Q-7 -29 -3 -38H3Q7 -29 16 -31L10 -26H-10Z');
    disc(c, ink, 0, -19, 12);
    disc(c, ink, 0, -39, 4);
    disc(c, ink, 0, -44, 2.5);
    for (const u of [-8, 0, 8]) disc(c, night ? paper : u ? ash : paper, u, -19, u ? 2.3 : 3.5);
    for (let i = 0; i < 5; i++) {
      c.fillStyle = '#16355150';
      c.fillRect(-12 + i, 4 + i * 4, 22 - 2 * i, 2);
    }
  });
}

function westLake(c, light) {
  const { far, night } = light;
  shape(
    c,
    far,
    contour(
      [
        -2, 133, 32, 128, 54, 133, 80, 126, 91, 128, 108, 115, 132, 119, 159, 113, 199, 133, 221, 136, 254,
        150, 302, 141, 335, 107, 361, 110, 395, 89, 395, 200, -2, 200,
      ],
      3,
      random(938)
    )
  );
  fog(c, 157, light.mist);
  const hill = wash(c, 132, 185, light.stone, light.ridge);
  bank(
    c,
    [
      -2, 140, 50, 154, 104, 148, 178, 169, 210, 161, 239, 166, 268, 146, 349, 146, 379, 135, 394, 135, 394,
      199, -2, 199,
    ],
    hill,
    261
  );
  stamp(c, 285, 159, 0.91, () => leifeng(c, night));
  bank(
    c,
    [
      -2, 172, 69, 179, 104, 183, 154, 175, 187, 173, 220, 157, 250, 161, 273, 154, 310, 156, 346, 171, 395,
      149, 395, 201, -2, 201,
    ],
    wash(c, 158, 196, light.near, light.stone),
    243
  );
  glow(c, 89, 189, 241, 11, light.mist + 'bb');
  water(
    c,
    light,
    196,
    [
      [24, 146, 53],
      [190, 378, 25],
      [315, 210, 41],
      [285, 46, 123],
      [391, 135, 97],
    ],
    182
  );
  lantern(c, 166, 218, 0.46, night);
  lantern(c, 81, 237, 0.69, night);
  lantern(c, 211, 253, 0.93, night);
  stamp(c, -10, 25, 0.84, () => willow(c));
}

// A pine bough fans into flattened, overlapping tufts of needles.
function pine(c) {
  shape(
    c,
    ink,
    'M-26 6Q-6 -6 -10 -22Q-21 -55 -12 -78L-24 -102Q-12 -121 4 -126L16 -120L2 -119Q-9 -113 -14 -102L0 -86Q-7 -64 -4 -51L6 -20Q7 -5 26 4Z'
  );
  shape(c, ash, 'M-7 -49L3 -14L-5 -30ZM-10 -67L-6 -85L-8 -68Z');
  shape(
    c,
    ink,
    'M-5 -45Q7 -61 24 -59Q37 -58 53 -72Q83 -65 109 -79L102 -73Q78 -58 55 -65Q37 -50 19 -53Q12 -54 -4 -34ZM-9 -76L9 -93Q40 -86 54 -101L66 -99Q39 -83 14 -86L-7 -68ZM-7 -57Q-35 -72 -34 -90L-65 -92L-68 -98L-29 -94Q-26 -70 -10 -70Z'
  );
  stroke(
    c,
    ink,
    3.1,
    'M56 -67L62 -82L76 -86M37 -53L35 -69M84 -68L96 -86M20 -90L17 -104M-12 -108L-35 -115L-50 -109M-26 -73L-48 -75L-63 -80M-11 -35L-23 -48L-40 -49'
  );
  const rand = random(708);
  for (const [x, y, w] of [
    [2, -124, 31],
    [-40, -112, 25],
    [19, -104, 20],
    [-51, -94, 27],
    [59, -100, 30],
    [-63, -81, 28],
    [97, -84, 25],
    [69, -81, 17],
    [33, -69, 22],
    [111, -79, 20],
    [-44, -49, 27],
  ]) {
    const foliage = new Path2D();
    for (let i = -w; i <= w; i += 1.55) {
      const depth = 1 - Math.abs(i) / w;
      const a = x + i,
        b = y - depth * 7 - rand() * 4;
      foliage.moveTo(a, b);
      foliage.lineTo(a + i * 0.16 + rand() * 4 - 2, b - rand() * 7);
      foliage.lineTo(a + 2, y + rand() * 2);
      foliage.lineTo(a - 2, y + rand() * 2);
      foliage.closePath();
      foliage.moveTo(a + 3, b + 2);
      foliage.arc(a, b + 2, 3, 0, turn);
    }
    shape(c, '#173843', foliage);
  }
}

function huangshan(c, light) {
  const { mist, near } = light;
  const close = wash(c, 68, 223, near, light.stone, light.ridge);
  shape(
    c,
    light.far,
    contour(
      [
        -2, 83, 31, 103, 41, 93, 56, 141, 90, 122, 135, 161, 177, 124, 191, 130, 206, 87, 225, 106, 252, 125,
        275, 116, 298, 64, 310, 89, 315, 113, 323, 123, 334, 112, 364, 131, 393, 73, 393, 280, -2, 280,
      ],
      4,
      random(750)
    )
  );
  fog(c, 150, mist);
  crags(
    c,
    [
      166, 219, 190, 156, 202, 147, 207, 117, 213, 103, 219, 101, 225, 59, 233, 44, 241, 41, 245, 23, 256, 19,
      264, 28, 272, 91, 280, 97, 288, 118, 293, 169, 304, 154, 311, 137, 319, 140, 342, 187, 391, 180, 395,
      234,
    ],
    [
      [251, 11, 15, 0.12],
      [236, 32, -6, -0.12],
      [218, 103, -8, -0.09],
      [281, 100, 6, 0.15],
    ],
    wash(c, 17, 184, light.stone, light.stone, mist),
    mist,
    821
  );
  fog(c, 188, mist);
  crags(
    c,
    [
      265, 245, 291, 211, 307, 175, 310, 151, 321, 125, 332, 121, 337, 81, 347, 67, 357, 68, 363, 84, 371,
      138, 381, 130, 393, 91, 395, 267,
    ],
    [
      [345, 64, -12, -0.19],
      [327, 122, -6, -0.29],
      [354, 74, 6, 0.08],
    ],
    close,
    mist,
    234
  );
  stamp(c, 345, 71, 0.22, () => pine(c));
  stamp(c, 322, 131, 0.14, () => pine(c));
  fog(c, 232, mist);
  glow(c, 312, 207, 160, 17, mist);
  glow(c, 181, 276, 226, 70, light.ridge);
  glow(c, 315, 245, 134, 21, mist);
  crags(
    c,
    [-2, 177, 24, 198, 58, 208, 96, 202, 116, 212, 120, 231, 133, 245, 136, 277, 156, 304, -2, 305],
    [
      [109, 210, 12, 0.28],
      [60, 202, -19, -0.28],
      [31, 199, -10, -0.22],
    ],
    wash(c, 200, 300, ink, near),
    light.stone,
    217
  );
  stamp(c, 83, 209, 1.03, () => pine(c));
  crags(
    c,
    [
      243, 305, 269, 278, 302, 272, 311, 264, 304, 251, 317, 237, 339, 231, 357, 243, 359, 264, 394, 249, 395,
      304,
    ],
    [
      [326, 232, -18, -0.37],
      [311, 276, -14, -0.37],
    ],
    wash(c, 200, 300, ink, near),
    light.stone,
    433
  );
}

// Frame the print independently of the phone's device pixel ratio.
export function paintLandscape(c, city, time, x = 0, y = 275, w = 390, h = 303) {
  c.save();
  c.translate(x, y);
  c.scale(w / 390, h / 300);
  c.beginPath();
  c.rect(0, 0, 390, 300);
  c.clip();
  const light = sky(c, city, time);
  if (city === 0) guilin(c, light);
  else if (city === 1) westLake(c, light);
  else huangshan(c, light);
  c.restore();
}
