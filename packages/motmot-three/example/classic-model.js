import * as T from 'three';

// Sweep rounded contours from the back towards the viewer, then into the
// monitor recess. All the moulded surfaces share one indexed geometry.
const front = (x, y, z) => [x, y, z];
const rear = (x, y, z) => [-x, y, -z];
const left = (x, y, z) => [-z, y, x];
const right = (x, y, z) => [z, y, -x];
const top = (x, y, z) => [x, z, -y];

class Shell {
  positions = [];
  normals = [];
  colors = [];
  indices = [];
  color = new T.Color();

  vertex(face, x, y, z, nx, ny, nz, color) {
    this.positions.push(...face(x, y, z));
    this.normals.push(...face(nx, ny, nz));
    this.color.setHex(color);
    this.colors.push(this.color.r, this.color.g, this.color.b);
  }

  // Each station describes width, height, corner radius, depth, normal
  // angle, albedo, and optional vertical displacement. An open station
  // leaves the straight side walls to be filled with perforated panels.
  sweep(face, x, y, stations, steps = 6, cap = true) {
    const count = (steps + 1) * 4;
    let last;
    for (const [w, h, r, z, degrees, tint, cy = 0, open = false] of stations) {
      const start = this.positions.length / 3;
      const angle = (degrees * Math.PI) / 180;
      const radial = Math.cos(angle);
      for (let q = 0; q < 4; q++) {
        const ox = x + (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r);
        const oy = y + cy + (q < 2 ? 1 : -1) * (h / 2 - r);
        for (let i = 0; i <= steps; i++) {
          const a = ((q + i / steps) * Math.PI) / 2;
          const u = Math.cos(a),
            v = Math.sin(a);
          this.vertex(face, ox + r * u, oy + r * v, z, radial * u, radial * v, Math.sin(angle), tint);
        }
      }
      if (last !== undefined) {
        for (let i = 0; i < count; i++) {
          const j = (i + 1) % count;
          if (open && (j === 0 || j === count / 2)) continue;
          this.indices.push(last + i, last + j, start + i, start + i, last + j, start + j);
        }
      }
      last = start;
    }
    if (cap) {
      const [, , , z, , tint, cy = 0] = stations.at(-1);
      const center = this.positions.length / 3;
      this.vertex(face, x, y + cy, z, 0, 0, 1, tint);
      for (let i = 0; i < count; i++) this.indices.push(center, last + i, last + ((i + 1) % count));
    }
  }

  plate(face, x, y, w, h, r, z, tint, steps = 3) {
    this.sweep(face, x, y, [[w, h, r, z, 90, tint]], steps);
  }

  disc(face, x, y, r, z, tint) {
    this.plate(face, x, y, r * 2, r * 2, r, z, tint, 6);
  }

  mesh(own) {
    const geometry = own(new T.BufferGeometry());
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    const mesh = new T.Mesh(geometry, own(plastic()));
    mesh.name = 'Classic / ABS shell';
    return mesh;
  }
}

// A broad key, cool fill and narrow rim in camera space. The tiny variation
// in roughness is procedural, keeping the case free of image dependencies.
function plastic() {
  return new T.ShaderMaterial({
    vertexColors: true,
    toneMapped: false,
    vertexShader: `
      varying vec3 paint, n, eye, local;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        eye = -p.xyz;
        paint = color;
        local = position;
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec3 paint, n, eye, local;
      void main() {
        vec3 N = normalize(n);
        vec3 V = normalize(eye);
        vec3 L = normalize(vec3(-0.49, 0.72, 0.68));
        vec3 H = normalize(L + V);
        float height = clamp(0.5 - eye.y * 0.16, 0., 1.);
        float key = max(dot(N, L), 0.);
        float rim = pow(max(dot(N, normalize(vec3(0.94, 0.4, -0.74))), 0.), 6.);
        float shine = pow(max(dot(N, H), 0.), 28.);
        float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
        vec3 sky = vec3(0.409, 0.427, 0.482) * (1. + N.y * 0.34);
        vec3 light = sky + vec3(0.80, 0.785, 0.76) * key + vec3(0.44, 0.5, 0.68) * rim;
        // Softbox falloff and the shadow under the projection of the front mask.
        float hood = smoothstep(0.70, 1.08, local.z) * (1. - smoothstep(1.12, 1.18, local.z));
        float inset = 1. - smoothstep(1.37,1.53,local.z);
        float foot = smoothstep(-2.79,-2.50,local.y) * (1. - smoothstep(-2.49, -2.45,local.y)) * inset;
        float side = smoothstep(-2.65, 2.65, eye.x);
        light *= (0.815 + 0.229 * height + 0.1 * side + 0.093 * grain);
        light *= (1. - 0.41 * hood) * (1. - 0.75 * foot);
        light += vec3(0.006,0.017,0.072) * (1. - height);
        float edge = pow(1. - clamp(dot(N, V), 0., 1.), 3.);
        vec3 c = paint * light + vec3(0.21 * shine + 0.063 * edge) * min(1., paint.r * 4.);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

const biscuit = 0xe9e3d3;
const caseColor = 0xe2ddcd;
const shadow = 0x888479;
const black = 0x1d1c1b;

// The front mask, mould parting line and bevel around the glass are a
// continuous surface. The central cap sits behind the detachable CRT.
function housing(s) {
  s.sweep(
    front,
    0,
    0,
    [
      [4.64, 4.91, 0.12, -1.61, -90, caseColor, 0.19],
      [4.84, 5.11, 0.16, -1.59, -63, caseColor, 0.19],
      [4.97, 5.24, 0.19, -1.53, -38, caseColor, 0.19],
      [5.04, 5.31, 0.22, -1.45, -15, caseColor, 0.19],
      [5.06, 5.33, 0.23, -1.37, 0, caseColor, 0.19],
      [5.06, 5.33, 0.23, 1.03, 0, caseColor, 0.19, true],
      [5.055, 5.325, 0.23, 1.05, 18, 0xc0b9aa, 0.19],
      [5.01, 5.28, 0.22, 1.07, 60, shadow, 0.19],
      [4.99, 5.26, 0.21, 1.07, 85, 0x48433c, 0.19],
      [4.99, 5.26, 0.21, 1.1, 0, 0x4f4b43, 0.19],
      [5.12, 5.39, 0.22, 1.1, -90, 0x857f72, 0.19],
      [5.17, 5.44, 0.24, 1.11, -44, 0xd2c9b7, 0.19],
      [5.2, 5.47, 0.25, 1.14, 0, biscuit, 0.19],
      [5.2, 5.47, 0.25, 1.55, 0, biscuit, 0.19],
      [5.18, 5.45, 0.24, 1.618, 20, biscuit, 0.19],
      [5.13, 5.4, 0.215, 1.67, 38, biscuit, 0.19],
      [5.04, 5.31, 0.18, 1.714, 60, biscuit, 0.19],
      [4.91, 5.18, 0.15, 1.738, 81, biscuit, 0.19],
      [4.83, 5.1, 0.14, 1.74, 90, biscuit, 0.19],
      [4.71, 3.69, 0.39, 1.74, 90, biscuit, 0.55],
      [4.65, 3.63, 0.36, 1.735, 107, biscuit, 0.55],
      [4.6, 3.58, 0.338, 1.72, 121, 0xe4decf, 0.55],
      [4.43, 3.41, 0.267, 1.615, 144, 0xafa99b, 0.55],
      [4.395, 3.375, 0.255, 1.6, 120, 0x928e81, 0.55],
      [4.375, 3.355, 0.248, 1.59, 103, 0x373632, 0.55],
      [4.35, 3.33, 0.238, 1.59, 90, 0x464744, 0.55],
      [4.31, 3.29, 0.229, 1.6, 62, 0x626460, 0.55],
      [4.26, 3.24, 0.213, 1.603, 90, 0x353935, 0.55],
      [4.21, 3.19, 0.2, 1.59, 138, 0x222420, 0.55],
      [4.185, 3.145, 0.18, 1.53, 180, 0x121516, 0.55],
      [4.16, 3.12, 0.17, 1.5, 115, 0x111316, 0.55],
    ],
    14
  );
  s.plate(rear, 0, 0.19, 4.64, 4.91, 0.12, 1.61, caseColor, 14);
}

// The vents replace the side walls rather than covering them. Rotating the
// device exposes the wall thickness, the inner lip and the dark cavity.
function cooling(s, face) {
  const x = face === right ? 0.17 : -0.17;
  const z = 2.53;
  let cursor = -2.245;
  const band = (end) => {
    s.plate(face, x, (cursor + end) / 2, 2.4, end - cursor, 0, z, caseColor, 1);
    cursor = end;
  };
  const vents = (start, end, height, count) => {
    band(start);
    const pitch = 2.4 / count;
    for (let i = 0; i < count; i++) {
      const u = x - 1.2 + (i + 0.5) * pitch;
      if (i === 0 || i === count - 1) {
        s.plate(face, u, (start + end) / 2, pitch, end - start, 0, z, caseColor, 1);
        continue;
      }
      const w = pitch * 0.59;
      s.sweep(
        face,
        u,
        (start + end) / 2,
        [
          [pitch, end - start, 0, z, 90, caseColor],
          [w + 0.014, height + 0.014, 0.023, z, 90, caseColor],
          [w, height, 0.017, z - 0.007, 154, 0x747169],
          [w, height, 0.017, z - 0.027, 180, 0x25221d],
          [w, height, 0.017, z - 0.103, 180, 0x221f1d],
        ],
        2
      );
    }
    cursor = end;
  };
  vents(-2.18, -1.69, 0.29, 18);
  vents(1.17, 2.525, 1.09, 18);
  band(2.625);
}

function stand(s) {
  s.sweep(front, 0, -2.688, [
    [4.28, 0.31, 0.04, -1.34, -90, 0x8e887b],
    [4.48, 0.44, 0.09, -1.24, 0, shadow],
    [4.48, 0.44, 0.09, 1.28, 0, 0xaba699],
    [4.44, 0.4, 0.07, 1.36, 47, 0xd3cdbf],
    [4.35, 0.31, 0.035, 1.38, 90, 0xb1aa9b],
  ]);
  s.plate(rear, 0, -2.688, 4.28, 0.31, 0.04, 1.34, shadow);
  for (let i = 0; i < 3; i++) {
    s.plate(front, 0, -2.61 - i * 0.078, 4.18, 0.04, 0.008, 1.381, 0x383531);
    s.plate(front, 0, -2.637 - i * 0.078, 4.18, 0.01, 0.004, 1.383, 0xd8d0c0);
  }
  for (const x of [-1.84, 1.84]) {
    s.sweep(front, x, -2.885, [
      [0.46, 0.08, 0.026, -1.18, 0, 0x2a2825],
      [0.46, 0.08, 0.026, 1.24, 0, 0x2a2825],
    ]);
  }
}

function faceplate(s) {
  s.sweep(front, -1.938, -1.83, [
    [0.555, 0.555, 0.088, 1.741, 90, 0xd4cebd],
    [0.532, 0.532, 0.081, 1.744, 146, 0x8e877a],
    [0.51, 0.51, 0.074, 1.746, 90, 0x9e988b],
    [0.497, 0.497, 0.069, 1.764, 20, 0xf8f5e8],
    [0.467, 0.467, 0.057, 1.773, 90, 0xfffcf1],
  ]);
  // A floppy slot with a recessed shutter, latch and manual release.
  s.sweep(front, 1.025, -1.75, [
    [2.395, 0.196, 0.061, 1.741, 90, 0xe3ddcd],
    [2.348, 0.149, 0.045, 1.742, 146, 0x9e9684],
    [2.305, 0.118, 0.031, 1.743, 170, 0x5a5349],
    [2.28, 0.104, 0.024, 1.744, 92, black],
  ]);
  s.plate(front, 1.025, -1.726, 2.21, 0.027, 0.01, 1.747, 0x060607);
  s.disc(front, 2.096, -1.979, 0.038, 1.741, shadow);
  s.disc(front, 2.096, -1.979, 0.023, 1.743, black);
  s.plate(front, -0.072, -1.974, 0.19, 0.071, 0.035, 1.743, 0x514d42);
  s.plate(front, -0.072, -1.974, 0.157, 0.043, 0.021, 1.746, 0x64d657);
  s.plate(front, -0.072, -1.968, 0.123, 0.017, 0.008, 1.749, 0xe3ffa0);
}

function backplate(s) {
  for (const x of [-2.03, 2.03]) {
    for (const y of [2.34, -1.95]) {
      s.disc(rear, x, y, 0.102, 1.612, shadow);
      s.disc(rear, x, y, 0.082, 1.614, 0x333432);
      s.disc(rear, x, y, 0.057, 1.616, 0x747168);
      s.plate(rear, x, y, 0.078, 0.02, 0.007, 1.619, black);
      s.plate(rear, x, y, 0.02, 0.078, 0.007, 1.619, black);
    }
  }
  for (let i = 0; i < 29; i++) {
    const x = (i - 14) * 0.121;
    s.plate(rear, x, 2, 0.082, 0.84, 0.025, 1.612, 0xa39c8e);
    s.plate(rear, x, 2.022, 0.056, 0.776, 0.018, 1.615, 0x3e3b31);
    s.plate(top, x, 0.87, 0.064, 0.68, 0.02, 2.858, 0x827e74);
    s.plate(top, x, 0.87, 0.043, 0.65, 0.01, 2.862, 0x383632);
  }
  s.sweep(rear, 0, -1.24, [
    [4.31, 0.996, 0.12, 1.611, 90, 0xd3ccba],
    [4.16, 0.84, 0.06, 1.615, 148, shadow],
    [4.14, 0.82, 0.05, 1.616, 90, 0xb9b4a5],
  ]);
  const jack = (x, y, w, h) => {
    s.plate(rear, x, y, w + 0.048, h + 0.048, 0.036, 1.62, 0x8b887f);
    s.plate(rear, x, y, w, h, 0.025, 1.627, black);
  };
  jack(-1.5, -1.24, 0.65, 0.52);
  for (let i = 0; i < 3; i++)
    s.plate(rear, -1.5 + ((i - 1) * 0.31) / 2, i === 1 ? -1.16 : -1.31, 0.05, 0.107, 0.01, 1.63, 0xc7c4b7);
  jack(-0.879, -1.24, 0.326, 0.51);
  s.plate(rear, -0.879, -1.128, 0.247, 0.213, 0.011, 1.63, 0x434340);
  s.plate(rear, -0.879, -1.13, 0.022, 0.106, 0.006, 1.632, 0xffffff);
  for (const x of [-0.21, 0.287]) {
    s.disc(rear, x, -1.24, 0.171, 1.624, 0x77766e);
    s.disc(rear, x, -1.24, 0.144, 1.628, black);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      s.disc(rear, x + 0.086 * Math.cos(a), -1.24 + 0.086 * Math.sin(a), 0.015, 1.633, 0xb5b4af);
    }
  }
  jack(1.21, -1.24, 1.018, 0.34);
  for (const sign of [-1, 1]) {
    s.disc(rear, 1.21 + sign * 0.605, -1.24, 0.052, 1.631, 0x6b675d);
    for (let i = 0; i < 11; i++)
      s.disc(rear, 1.21 + (i - 5) * 0.082, -1.24 + 0.054 * sign, 0.016, 1.632, 0xc8bf9c);
  }
}

// Ink lives on thin decals. The live monitor is a separate opaque mesh.
function lettering(group, own) {
  const decal = (name, x, y, z, w, h, draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * 320);
    canvas.height = Math.round(h * 320);
    draw(canvas.getContext('2d'));
    const map = own(new T.CanvasTexture(canvas));
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new T.Mesh(
      own(new T.PlaneGeometry(w, h)),
      own(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    if (z < 0) mesh.rotation.y = Math.PI;
    group.add(mesh);
  };
  const mark = (c) => {
    c.fillStyle = '#143bec';
    for (let i = 0; i < 3; i++) c.fillRect(1 + i * 31, 0, 23, 69);
  };
  decal('Motmot / stamp', -1.938, -1.83, 1.774, 0.45, 0.4, (c) => {
    c.setTransform(1.04, 0, -0.32, 1.04, 38, 28);
    mark(c);
  });
  decal('Motmot / model', -0.955, -1.839, 1.743, 1.218, 0.3, (c) => {
    c.fillStyle = '#39372e';
    c.font = 'bold italic 56px Georgia, serif';
    c.fillText('Motmot', 0, 65, 167);
    c.font = '48px Arial, sans-serif';
    c.fillText('Classic', 177, 65);
  });
  decal('Motmot / identification', 0, 0.3, -1.621, 2.68, 1.245, (c) => {
    c.fillStyle = '#f1efe4';
    c.fillRect(0, 0, 860, 400);
    c.save();
    c.setTransform(1, 0, -0.3, 1, 54, 39);
    mark(c);
    c.restore();
    c.fillStyle = '#39372e';
    c.font = 'bold 55px Arial, sans-serif';
    c.fillText('Motmot Classic', 169, 94);
    c.font = '29px monospace';
    c.fillText('MODEL MC-01    CANVAS 2D + WEBGL', 39, 171);
    c.fillText('100–240V ~     50/60 Hz     0.8A', 39, 218);
    c.fillRect(39, 248, 773, 3);
    c.fillText('S/N MC01000001', 39, 336);
    for (let i = 0; i < 46; i++) c.fillRect(371 + 9.55 * i, 282, 2 + ((i * 17) % 7), 76);
  });
}

function display(texture, own) {
  const vertices = [],
    uvs = [],
    indices = [];
  const columns = 40,
    rows = 44;
  const rx = 2.09,
    ry = 1.5675,
    r = 0.18;
  // More rows at the top and bottom resolve the rounded corners. Use the
  // same undistorted UVs for the texture and the stage's ray intersection.
  for (let j = 0; j <= rows; j++) {
    const y = -ry * Math.cos((j * Math.PI) / rows);
    const t = Math.max(0, Math.abs(y) - (ry - r));
    const half = rx - r + Math.sqrt(Math.max(0, r * r - t * t));
    for (let i = 0; i <= columns; i++) {
      const x = half * ((2 * i) / columns - 1);
      const z = 1.68 - 0.075 * (x / rx) ** 2 - 0.055 * (y / ry) ** 2;
      vertices.push(x, y + 0.55, z);
      uvs.push(x / (2 * rx) + 0.5, y / (2 * ry) + 0.5);
      if (!i || !j) continue;
      const n = j * (columns + 1) + i;
      indices.push(n - columns - 2, n - columns - 1, n, n - columns - 2, n, n - 1);
    }
  }
  const geometry = own(new T.BufferGeometry());
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = own(new T.MeshBasicMaterial({ map: texture, toneMapped: false, fog: false }));
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 eyeShift;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      vec3 sight = -normalize(mvPosition.xyz);
      eyeShift = vec2(dot(normalize(modelViewMatrix[0].xyz), sight),
                      dot(normalize(modelViewMatrix[1].xyz), sight));
    `
      );
    shader.fragmentShader =
      'varying vec2 eyeShift;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec2 p = vMapUv * 2.0 - 1.0;
      float edge = pow(abs(p.x), 12.0) + pow(abs(p.y), 12.0);
      vec2 q = p - 0.68 * eyeShift;
      float glint = 1. - smoothstep(0.38, 1.53, length((q - vec2(-0.88,1.19))*vec2(1.,1.55)));
      float stripe = (1. - smoothstep(0.024, 0.058, abs(q.y - 0.84 + 0.21 * (q.x+0.70)*(q.x+0.70))))
                     * (1. - smoothstep(0.03,0.60,abs(q.x+0.82)));
      float falloff = smoothstep(0.7, 1.0, abs(p.x));
      outgoingLight *= 1. - min(0.55, 0.40 * edge);
      outgoingLight += vec3(0.062 * glint + 0.072 * stripe + 0.018 * falloff);
      #include <opaque_fragment>
    `
      );
  };
  const screen = new T.Mesh(geometry, material);
  screen.name = 'Classic / CRT';
  return screen;
}

export function buildClassic(texture, own) {
  const group = new T.Group();
  group.name = 'Motmot Classic';
  const s = new Shell();
  housing(s);
  cooling(s, left);
  cooling(s, right);
  stand(s);
  faceplate(s);
  backplate(s);
  group.add(s.mesh(own));
  lettering(group, own);
  return { group, screen: display(texture, own), lights: [] };
}
