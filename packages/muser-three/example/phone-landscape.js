// The artwork is drawn in the phone's logical coordinate space. The caller
// owns the backing resolution and composites the weather controls separately.
export function paintLandscape(ctx, city, time) {
  const width = 390;
  const height = 844;
  const night = time === 4;
  const twilight = time === 0 || time === 3;
  const [zenith, upper, middle, low, rim, horizon, light] = [
    ['#1b2a53', '#415381', '#936f91', '#e89293', '#ffa480', '#ffe5ae', '#fff3cb'],
    ['#123856', '#246191', '#3888b1', '#63b9d5', '#a0d9e2', '#fbe9cb', '#fffbe5'],
    ['#163568', '#285b9e', '#4585c6', '#65b0df', '#a2cfe6', '#fff0cf', '#fff9ce'],
    ['#172446', '#393967', '#825376', '#dc6d79', '#ff8e67', '#ffcc8a', '#fff1b0'],
    ['#080e26', '#101e42', '#1b3157', '#294a73', '#4a6990', '#858db0', '#e1f3ff'],
  ][time];
  const [snow, ice, face, shadow, mist, far, forest, dark] = [
    ['#fff0dd', '#a4b6da', '#5c73a5', '#334d81', '#c599af', '#887c9d', '#2b4164', '#112641'],
    ['#fffcf1', '#b0d5ed', '#4977a4', '#2b517e', '#9dc4d3', '#6596ad', '#1b535a', '#0c2a3c'],
    ['#fff9e7', '#abc9ed', '#4867ad', '#233f7c', '#98b9d6', '#6385af', '#205473', '#0a243b'],
    ['#ffe5c4', '#c19dc0', '#635689', '#30346d', '#ce8493', '#a56283', '#353160', '#101d3b'],
    ['#a3c4da', '#6485ad', '#223969', '#14264c', '#56658c', '#374a73', '#142344', '#080f27'],
  ][time];
  const [shallows, blue, deep] = [
    ['#d58d99', '#596e9e', '#182b50'],
    ['#86cad7', '#217fa2', '#0b374f'],
    ['#69b5d9', '#326eab', '#102e59'],
    ['#e97979', '#645587', '#192952'],
    ['#547899', '#1a365b', '#0a152e'],
  ][time];

  let seed = 3619 + city * 311;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const range = (a, b) => a + (b - a) * random();
  function gradient(top, bottom, ...colors) {
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  function rect(x, y, w, h, color, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function path(points) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let j = 2; j < points.length; j += 2) ctx.lineTo(points[j], points[j + 1]);
    ctx.closePath();
  }
  function polygon(points, color, alpha = 1) {
    path(points);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
  }
  function disk(x, y, r, color, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function glimmer(x, y, w, h, color, alpha) {
    polygon([x - w, y, x, y - h, x + w, y, x + w * 0.32, y + h], color, alpha);
  }

  const sx = [65, 92, 301, 287, 300][time] + (city === 1 ? 14 : 0);
  const sy = [332, 290, 279, 349, 295][time] - (city === 1 ? 21 : 0);
  const radius = [44, 31, 36, 60, 28][time] * (city === 0 ? 1 : 0.85);

  function sky() {
    const field = ctx.createLinearGradient(0, 0, 0, 449);
    [zenith, upper, middle, low, rim, horizon].forEach((c, i) =>
      field.addColorStop([0, 0.24, 0.48, 0.65, 0.78, 1][i], c)
    );
    rect(0, 0, width, height, field);
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 205);
    glow.addColorStop(0, light);
    glow.addColorStop(1, night ? 'rgba(125,185,248,0)' : 'rgba(255,203,123,0)');
    rect(0, 0, width, 450, glow, night ? 0.22 : twilight ? 0.54 : 0.23);

    if (night) {
      for (let i = 0; i < 155; i++)
        disk(random() * width, random() * 350, range(0.23, 1), light, range(0.25, 0.85));
      if (city === 2) {
        for (let x = 0; x < width; x += 2) {
          const y = 249 + 24 * Math.cos(x * 0.033) + 32 * Math.cos(x * 0.016);
          const length = 85 + 38 * Math.sin(x * 0.058);
          const aurora = ctx.createLinearGradient(0, y - length, 0, y + 17);
          aurora.addColorStop(0, 'rgba(38,175,195,0)');
          aurora.addColorStop(0.8, '#62dfba');
          aurora.addColorStop(1, 'rgba(42,202,176,0)');
          rect(x, y - length, 2, length + 17, aurora, range(0.14, 0.31));
        }
      }
    }

    // Long horizontal cloud banks, with the light catching their lower edges.
    function cloud(x, y, length, h, color, alpha) {
      const points = [x - length * 0.6, y];
      for (let j = 0; j <= 16; j++) {
        const t = j / 16;
        points.push(x + length * (t - 0.5), y - h * Math.sin(Math.PI * t) * range(0.34, 1));
      }
      points.push(x + length * 0.62, y - 0.2, x + length * 0.12, y + h * 0.19);
      polygon(points, color, alpha);
      glimmer(x + length * 0.1, y + h * 0.2, length * 0.34, 0.65, light, alpha * 0.66);
    }
    for (let i = 0; i < 19; i++) {
      const y = range(208, 382);
      cloud(
        range(-40, 430),
        y,
        range(48, 180),
        range(1, 5),
        i % 4 ? light : shadow,
        night ? 0.055 : range(0.09, 0.26)
      );
    }
    disk(sx, sy, radius + 3.5, light, 0.14);
    disk(sx, sy, radius, gradient(sy - radius, sy + radius, light, twilight ? '#ffcd68' : light));
    if (night) {
      disk(sx - 7, sy + 3, 4, far, 0.18);
      disk(sx + 8, sy - 10, 6, far, 0.14);
      disk(sx + 10, sy + 11, 2.8, far, 0.19);
    }
    cloud(23, 306, 168, 11, twilight ? rim : snow, 0.48);
    cloud(382, 324, 162, 8, twilight ? rim : snow, 0.62);
    cloud(sx - 41, sy + radius * 0.57, 161, 4, twilight ? low : snow, night ? 0.1 : 0.47);
    cloud(sx + 63, sy + radius * 0.7, 122, 6, twilight ? rim : snow, night ? 0.08 : 0.62);
    if (city === 2 && time === 1) {
      cloud(109, 313, 364, 35, snow, 0.91);
      cloud(328, 330, 316, 53, ice, 0.84);
      cloud(121, 342, 401, 19, snow, 0.84);
    } else if (
      (city === 0 && time === 1) ||
      (city === 1 && time >= 2 && time <= 3) ||
      (city === 2 && time === 2)
    ) {
      cloud(sx + 27, sy + 12, 184, 19, snow, 0.79);
      cloud(sx - 49, sy + 21, 128, 12, light, 0.74);
    }
    if (!night) {
      const birds = city === 2 ? 7 : 4;
      for (let i = 0; i < birds; i++) {
        const x = (time < 2 ? 299 : city === 2 ? 101 : 44) + i * 10,
          y = 302 + Math.sin(i * 0.83) * 6 - i * 2,
          w = range(2.3, 5);
        polygon(
          [x - w, y - 1, x - 1, y - 0.6, x, y, x + w * 0.66, y - 2, x + w, y - 1.6, x, y + 1.5],
          shadow,
          0.8
        );
      }
    }
  }

  // Small, staggered silhouettes avoid identical, regularly spaced branches.
  function pine(x, base, h, tone) {
    const w = h * range(0.155, 0.23);
    const lean = range(-0.035, 0.035) * h;
    const tiers = h > 40 ? 9 : 5;
    const points = [x + lean, base - h];
    for (const side of [-1, 1]) {
      for (let j = 0; j < tiers; j++) {
        const k = side === -1 ? j : tiers - j - 1;
        const t = (k + 1) / tiers;
        const span = side * w * (0.11 + 0.89 * t) * range(0.8, 1.1);
        const mid = x + lean * (1 - t);
        const y = base - h * (0.9 - 0.8 * t) + range(-0.018, 0.018) * h;
        const tip = [mid + span, y],
          notch = [mid + span * 0.46, y - h * 0.028];
        if (side === -1) points.push(...tip, ...notch);
        else points.push(...notch, ...tip);
      }
      if (side === -1)
        points.push(
          x - w * 0.1,
          base - h * 0.12,
          x - w * 0.085,
          base,
          x + w * 0.085,
          base,
          x + w * 0.1,
          base - h * 0.12
        );
    }
    polygon(points, tone);
  }
  function ridge(profile, bottom, color, trees = 0) {
    const points = [];
    for (let j = 2; j < profile.length; j += 2) {
      const x0 = profile[j - 2],
        y0 = profile[j - 1],
        x1 = profile[j],
        y1 = profile[j + 1];
      for (let x = x0; x < x1; x += 3) {
        const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) + range(-1.4, 1.4);
        points.push(x, y);
        if (trees && random() < 0.7) pine(x, y + 2, range(trees * 0.35, trees), color);
      }
    }
    points.push(profile.at(-2), profile.at(-1), profile.at(-2), bottom, profile[0], bottom);
    polygon(points, color);
  }

  function fuji() {
    ridge([-3, 371, 31, 391, 108, 415, 220, 406, 318, 391, 368, 373, 394, 363], 451, far);
    const outline = [
      -6, 421, 13, 411, 39, 397, 60, 382, 77, 369, 96, 351, 110, 334, 121, 318, 132, 299, 136, 292, 142, 292,
      145, 290, 150, 292, 157, 291, 162, 294, 165, 301, 174, 316, 182, 330, 194, 345, 211, 361, 234, 378, 259,
      394, 290, 410, 324, 421, 390, 437, 390, 455, -6, 455,
    ];
    ctx.save();
    path(outline);
    ctx.clip();
    rect(0, 286, width, 172, gradient(290, 449, face, shadow, face, mist));
    polygon(
      [147, 292, 170, 306, 314, 409, 380, 436, 300, 424, 213, 392, 248, 413, 187, 390, 168, 352, 163, 372],
      mist
    );
    polygon([154, 292, 174, 308, 243, 363, 309, 414, 242, 390, 213, 367, 226, 384, 188, 356], rim, 0.78);
    polygon([125, 315, 127, 349, 102, 384, 77, 400, 109, 369, 48, 412, 3, 427, 6, 383], shadow, 0.64);
    polygon([147, 323, 164, 357, 181, 400, 228, 430, 165, 400, 143, 366, 135, 375], shadow, 0.95);
    polygon([122, 327, 120, 364, 94, 399, 123, 382, 84, 423, 149, 392, 140, 372, 155, 342], shadow, 0.5);
    // Fine tapered runnels flow from the crater to the foot of the cone.
    for (let i = 0; i < 66; i++) {
      const s = range(-1.1, 1.24);
      const y = range(308, 362),
        x = 148 + s * (y - 282);
      const len = range(20, 74),
        dx = s * len;
      polygon(
        [
          x,
          y,
          x + dx * 0.47,
          y + len * 0.62,
          x + dx * 1.39,
          y + len,
          x + dx * 0.46 + range(0.8, 5),
          y + len * 0.6,
        ],
        i % 3 ? shadow : ice,
        range(0.14, 0.45)
      );
    }
    const cap = [
      -5, 278, 276, 278, 268, 380, 220, 363, 198, 348, 207, 363, 182, 342, 187, 353, 168, 334, 174, 354, 162,
      342, 158, 349, 151, 330, 146, 339, 139, 331, 128, 355, 127, 341, 110, 368, 114, 346, 92, 363, 100, 349,
      57, 384, -5, 381,
    ];
    polygon(cap, ice);
    polygon(
      [
        87, 344, 152, 276, 174, 301, 185, 325, 163, 311, 163, 320, 151, 307, 143, 318, 145, 305, 134, 316,
        134, 309, 119, 325,
      ],
      snow
    );
    polygon(
      [151, 294, 157, 300, 162, 313, 174, 333, 168, 318, 201, 349, 181, 323, 248, 377, 271, 341, 172, 281],
      light
    );
    polygon([150, 307, 160, 315, 182, 346, 162, 326, 165, 336, 154, 325, 154, 317, 148, 326], snow);
    polygon([132, 308, 126, 326, 99, 353, 118, 329, 113, 330], snow, 0.87);
    polygon([141, 319, 135, 333, 125, 345, 138, 322, 143, 312, 144, 319], face);
    polygon([145, 331, 140, 349, 126, 373, 135, 350], ice, 0.72);
    polygon([119, 329, 101, 359, 77, 375, 105, 350], ice, 0.86);
    polygon([160, 327, 184, 368, 177, 361, 170, 347], snow, 0.86);
    polygon([174, 328, 194, 351, 231, 381, 211, 371, 197, 357], snow, 0.83);
    polygon([99, 353, 79, 375, 55, 391, 82, 369], ice);
    for (let i = 0; i < 19; i++) {
      const x = range(20, 330),
        y = range(388, 429);
      glimmer(x, y, range(10, 46), range(0.3, 1.7), ice, 0.18);
    }
    ctx.restore();
    ridge(
      [-4, 400, 50, 417, 108, 433, 162, 427, 203, 434, 255, 421, 298, 425, 352, 406, 394, 394],
      452,
      gradient(394, 452, shadow, far)
    );
    ridge([-4, 410, 51, 428, 117, 441, 197, 445, 261, 438, 320, 432, 394, 415], 455, forest, 6);
    for (let i = 0; i < 102; i++) {
      const x = range(40, 352),
        y = range(446, 453);
      rect(x, y, range(1.1, 4.3), range(0.65, 2.1), i % 3 ? light : dark, range(0.43, 0.97));
    }
  }

  function water(y, ocean) {
    const end = 650;
    rect(0, y, width, height - y, gradient(y, end, ocean ? mist : horizon, shallows, blue, deep, dark));
    if (!ocean) {
      polygon(
        [
          0,
          y,
          359,
          y,
          308,
          y + 16,
          242,
          y + 42,
          210,
          y + 59,
          174,
          y + 91,
          159,
          y + 114,
          132,
          y + 115,
          118,
          y + 96,
          64,
          y + 49,
          0,
          y + 26,
        ],
        gradient(y, 570, shadow, blue, face),
        0.62
      );
      polygon(
        [
          106, 546, 121, 552, 125, 546, 132, 553, 141, 549, 147, 555, 152, 543, 156, 549, 166, 537, 170, 539,
          180, 529, 158, 570, 134, 570,
        ],
        ice,
        0.24
      );
      for (let i = 0; i < 108; i++) {
        const t = random();
        const x = i % 2 ? 142 - t * 139 : 150 + t * 150;
        glimmer(
          x,
          570 - 94 * t + range(-4, 4),
          range(3, 21),
          range(0.25, 1.6),
          i % 3 ? blue : mist,
          range(0.27, 0.82)
        );
      }
    }
    for (let i = 0; i < 525; i++) {
      const d = random() ** 1.33,
        top = y + (end - y) * d;
      glimmer(
        random() * width,
        top,
        range(1, 15) * (0.36 + d),
        range(0.22, 1.14),
        i % 3 ? deep : snow,
        range(0.12, 0.54) * (1 - d * 0.65)
      );
    }
    if (twilight || night) {
      const hue = night ? snow : '#ffd185';
      for (let j = 0; j < 125; j++) {
        const t = random(),
          spread = (night ? 4 : 8) + 19 * t;
        const x = sx + (random() + random() - 1) * spread * 2.3;
        glimmer(
          x,
          y + t * 137,
          range(1, 13) * (t + 0.6),
          range(0.45, 1.53),
          j % 3 ? hue : light,
          range(0.46, 1) * (1 - t * 0.48)
        );
      }
    }
  }

  function banks() {
    const coast = [-3, 421, 41, 445, 60, 464, 93, 470, 131, 474, 142, 479, -4, 479];
    polygon(coast, dark);
    for (let i = 0; i < 29; i++) {
      const x = random() * 110;
      pine(x, 473, range(0.35, 1) * (110 - x) * 0.52 + 6, dark);
    }
    for (const [x, h] of [
      [8, 102],
      [31, 72],
      [52, 45],
      [352, 36],
      [375, 64],
      [389, 96],
    ])
      pine(x, 474, h, dark);
    polygon([307, 468, 332, 461, 347, 458, 382, 437, 390, 433, 390, 474, 321, 471], dark);
    for (let i = 0; i < 24; i++) {
      const x = range(308, 393);
      pine(x, 470, range(0.16, 0.44) * (x - 307) + 3, dark);
    }
    for (let i = 0; i < 57; i++) {
      const x = i % 3 ? range(0, 110) : range(329, 390);
      glimmer(x, range(477, 501), range(1.5, 13), range(0.32, 1.1), dark, 0.72);
    }
    // A single boat gives the mountain and the lake a sense of scale.
    polygon([197, 527, 226, 527, 222, 531, 203, 531], dark);
    rect(211, 501, 0.9, 26, dark);
    polygon([210, 503, 210, 525, 198, 525], snow);
    polygon([213, 510, 224, 525, 213, 525], rim);
    glimmer(212, 535, 16, 0.95, dark, 0.75);
    glimmer(212, 538, 9, 0.6, light, 0.65);
    glimmer(208, 541, 5, 0.5, snow, 0.59);
  }

  function alps() {
    ridge([-5, 351, 30, 326, 60, 378, 145, 396, 295, 381, 370, 346, 392, 363], 465, far);
    function tower(x, y, w, h) {
      const points = [
        -1, 1, -0.7, 0.69, -0.53, 0.61, -0.5, 0.48, -0.32, 0.42, -0.27, 0.1, -0.18, 0.12, -0.14, 0.04, 0,
        0.05, 0.05, 0, 0.19, 0.02, 0.24, 0.12, 0.35, 0.12, 0.41, 0.42, 0.5, 0.5, 0.53, 0.63, 0.85, 0.78, 1.12,
        1,
      ];
      const line = points.map((v, i) => (i % 2 ? y + h * v : x + w * v));
      ctx.save();
      path(line);
      ctx.clip();
      rect(x - w, y, 2.2 * w, h, gradient(y, y + h, ice, face, shadow, far));
      polygon(
        [
          x,
          y,
          x + w,
          y,
          x + w,
          y + h,
          x + w * 0.39,
          y + h,
          x - w * 0.04,
          y + h * 0.57,
          x + w * 0.08,
          y + h * 0.43,
        ],
        gradient(y, y + h, snow, twilight ? rim : ice, far),
        0.96
      );
      polygon(
        [
          x - w,
          y,
          x - w * 0.1,
          y,
          x - w * 0.24,
          y + h * 0.46,
          x - w * 0.11,
          y + h * 0.4,
          x - w * 0.39,
          y + h * 0.78,
          x - w,
          y + h,
        ],
        shadow,
        0.76
      );
      for (let j = 0; j < 53; j++) {
        const a = x + range(-0.47, 0.57) * w,
          b = y + range(0, 0.67) * h;
        const len = range(0.08, 0.47) * h;
        polygon(
          [a, b, a + range(0.3, 5), b - 4, a + range(-2, 6), b + len],
          j % 3 ? shadow : snow,
          range(0.12, 0.46)
        );
      }
      for (let i = 0; i < 14; i++) {
        const a = x + range(-0.55, 0.55) * w,
          b = y + range(0.08, 0.92) * h;
        polygon([a, b, a + w * 0.2, b - 4, a + 3, b + 2], ice, 0.76);
      }
      ctx.restore();
    }
    tower(45, 326, 83, 121);
    tower(244, 316, 85, 147);
    tower(102, 298, 82, 150);
    tower(173, 291, 96, 168);
    ridge([-3, 402, 58, 413, 133, 438, 218, 449, 284, 431, 339, 399, 393, 383], 481, shadow, 8);
    const meadow = night ? '#344c62' : twilight ? '#bc8156' : '#8fa859';
    const grass = night ? '#17344a' : twilight ? '#526247' : '#4d8459';
    ridge([-5, 401, 73, 451, 158, 473, 207, 483, 305, 462, 395, 437], 530, forest, 21);
    ridge(
      [-4, 483, 67, 493, 140, 484, 210, 472, 283, 455, 338, 451, 396, 455],
      590,
      gradient(443, 569, meadow, grass, forest)
    );
    polygon(
      [0, 463, 70, 479, 148, 507, 266, 535, 390, 558, 390, 656, 0, 656],
      gradient(468, 631, grass, forest, dark)
    );
    polygon(
      [
        197, 475, 157, 489, 155, 494, 223, 511, 227, 516, 149, 538, 139, 548, 223, 584, 249, 583, 155, 548,
        159, 543, 236, 518, 230, 510, 160, 492,
      ],
      twilight ? rim : ice,
      0.84
    );
    for (let i = 0; i < 120; i++) {
      const x = range(5, 386),
        y = range(512, 580);
      glimmer(x, y, range(0.7, 6), 0.55, i % 4 ? dark : light, 0.33);
    }
    for (const [x, y, h] of [
      [48, 514, 57],
      [62, 517, 32],
      [86, 499, 43],
      [123, 503, 21],
      [254, 482, 19],
      [319, 475, 56],
      [305, 480, 29],
      [353, 493, 43],
    ])
      pine(x, y, h, forest);
    polygon([261, 483, 261, 470, 272, 462, 283, 469, 283, 483], snow);
    polygon([283, 469, 300, 469, 300, 482, 283, 483], shadow);
    rect(289, 459, 4, 9, shadow);
    polygon([257, 472, 271, 460, 290, 460, 304, 471, 282, 471, 271, 464], night ? face : '#a6402b');
    rect(269, 475, 4, 8, dark);
    rect(275, 474, 3, 4, night ? light : forest);
    rect(288, 473, 3, 4, light);
  }

  function iceland() {
    ridge([-2, 344, 31, 350, 53, 370, 83, 372, 111, 399, 151, 403, 182, 417, 394, 421], 427, far);
    water(423, true);
    function basalt(x, base, w, h) {
      const points = [];
      for (let j = 0; j < 14; j++) {
        const t = j / 13;
        const y = base - h * (0.22 + 0.78 * Math.sin(Math.PI * t) ** 0.7) * range(0.83, 1.08);
        const a = x + w * (t - 0.5);
        points.push(a, y);
        polygon([a, base, a, y, a + w / 13 + 1, y - 1, a + w / 13 + 4, base], j % 3 ? forest : shadow);
        polygon([a, y, a + w / 13, y - 1, a + 1, base], ice, j > 8 ? 0.38 : 0.12);
      }
      polygon([x - w * 0.84, base, ...points, x + w * 0.78, base], dark, 0.38);
      glimmer(x, base, w * 0.81, 1.36, snow, 0.87);
      for (let i = 0; i < 31; i++)
        glimmer(x + range(-w * 0.44, w * 0.44), base + range(1, 26), range(1, 8), 0.8, dark, 0.56);
    }
    basalt(206, 440, 16, 60);
    basalt(161, 447, 34, 88);
    basalt(137, 449, 11, 46);
    polygon([0, 293, 34, 306, 51, 345, 62, 346, 73, 390, 98, 411, 120, 453, 0, 476], forest);
    for (let i = 0; i < 15; i++) {
      const x = i * 7;
      const y = 301 + 132 * (x / 104) ** 1.4 + range(-9, 6);
      polygon([x, y, x + 7, y - 3, x + 17, 461, x + 2, 467], i % 3 ? dark : shadow);
      polygon([x, y, x + 6, y - 3, x + 6, 449], ice, 0.14);
    }
    polygon(
      [0, 451, 78, 458, 159, 500, 285, 534, 390, 550, 390, 678, 0, 678],
      gradient(450, 613, shadow, dark, zenith)
    );
    // Successive breakers curl toward a sweeping black sand beach.
    for (let k = 0; k < 4; k++) {
      const pts = [],
        edge = [];
      for (let x = 56; x <= 396; x += 4) {
        const u = (x - 56) / 340;
        const y = 458 + 97 * u ** 0.62 - k * (6 + 11 * u) + Math.sin(x * 0.06 + k * 1.6) * 3;
        pts.push(x, y + range(-1.8, 1.8));
        edge.unshift(x, y + range(1.8, 7));
        if (random() < 0.57) disk(x + 2, y - range(0.3, 6), range(0.36, 1.34), snow, 0.8);
      }
      polygon([...pts, ...edge], snow, 0.84 - k * 0.13);
    }
    for (let i = 0; i < 68; i++) {
      const x = range(5, 385),
        y = range(507 + x * 0.18, 640);
      glimmer(x, y, range(0.8, 5), range(0.6, 2.2), night ? forest : ice, 0.34);
    }
  }

  ctx.save();
  try {
    sky();
    seed = 1852 + city * 39;
    if (city === 1) alps();
    else if (city === 2) iceland();
    else {
      fuji();
      water(455, false);
      banks();
    }
    if ((city !== 0 && time === 0) || (city === 2 && night)) {
      const haze = gradient(293, 503, 'rgba(175,202,221,0)', snow, 'rgba(197,212,225,0)');
      rect(0, 293, width, 210, haze, night ? 0.26 : 0.48);
      for (let i = 0; i < 43; i++)
        glimmer(random() * width, range(360, 445), range(30, 126), range(0.45, 4.5), snow, range(0.06, 0.32));
    }
    if (city !== 2) {
      ridge(
        [
          -3, 540, 29, 547, 37, 554, 66, 562, 81, 574, 115, 578, 183, 612, 242, 616, 325, 580, 354, 569, 373,
          548, 395, 537,
        ],
        844,
        gradient(550, 844, dark, zenith)
      );
      for (let i = 0; i < 48; i++) {
        const x = i % 2 ? random() * 128 : 390 - random() * 107;
        const base = 551 + Math.min(x, 390 - x) * 0.49;
        pine(x, base + 4, range(18, 57) * (1 - Math.min(x, 390 - x) / 145), dark);
      }
    }
    rect(0, 558, width, 286, gradient(558, 691, 'rgba(10,21,45,0)', dark));
    // Subtle speckling ties the flat inks together without bitmap assets.
    ctx.globalAlpha = 0.13;
    for (const pigment of [dark, light]) {
      ctx.fillStyle = pigment;
      for (let i = 0; i < 770; i++)
        ctx.fillRect(random() * width, random() * height, range(0.45, 1.35), range(0.32, 0.75));
    }
  } finally {
    ctx.restore();
  }
}
