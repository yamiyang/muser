import * as T from 'three';

// Local positive Z points out of each face. The display's coordinate system
// is 100 logical panel points per model unit, with the origin at its centre.
const front = (x, y, z) => [x, y, z];
const rear = (x, y, z) => [-x, y, -z];
const left = (x, y, z) => [-z, y, x];
const right = (x, y, z) => [z, y, -x];
const top = (x, y, z) => [x, z, -y];
const bottom = (x, y, z) => [x, -z, y];

// Assemble indexed surfaces by material. Every bevel has explicit normals,
// including the transition from a straight rail to a rounded corner.
class Surface {
  position = [];
  normal = [];
  color = [];
  uv = [];
  index = [];
  tint = new T.Color();

  point(face, x, y, z, nx, ny, nz, color, u, v) {
    const i = this.position.length / 3;
    this.position.push(...face(x, y, z));
    this.normal.push(...face(nx, ny, nz));
    this.tint.setHex(color);
    this.color.push(this.tint.r, this.tint.g, this.tint.b);
    this.uv.push(u, v);
    return i;
  }

  // Each profile station supplies inset, height, normal elevation and colour.
  profile(face, x, y, w, h, r, stations, steps = 9, cap = true) {
    const dx = w / 2 - r;
    const dy = h / 2 - r;
    // A capsule has only two straight runs. Share the coincident ends of
    // neighbouring arcs to keep zero-area triangles out of the bevel.
    const count = 4 * steps + (dx ? 2 : 0) + (dy ? 2 : 0);
    let previous;
    for (const [inset, z, angle, tint] of stations) {
      const a = (angle * Math.PI) / 180;
      const radial = Math.cos(a);
      const start = this.position.length / 3;
      for (let q = 0; q < 4; q++) {
        const ox = q === 0 || q === 3 ? dx : -dx;
        const oy = q < 2 ? dy : -dy;
        const n = steps + ((q % 2 ? dy : dx) ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const theta = ((q + i / steps) * Math.PI) / 2;
          const c = Math.cos(theta);
          const s = Math.sin(theta);
          const px = ox + (r - inset) * c;
          const py = oy + (r - inset) * s;
          this.point(
            face,
            x + px,
            y + py,
            z,
            radial * c,
            radial * s,
            Math.sin(a),
            tint,
            px / w + 0.5,
            py / h + 0.5
          );
        }
      }
      if (previous !== undefined) {
        for (let i = 0; i < count; i++) {
          const j = (i + 1) % count;
          this.index.push(previous + i, previous + j, start + i, start + i, previous + j, start + j);
        }
      }
      previous = start;
    }
    if (cap) {
      const [, z, , tint] = stations.at(-1);
      const middle = this.point(face, x, y, z, 0, 0, 1, tint, 0.5, 0.5);
      for (let i = 0; i < count; i++) this.index.push(middle, previous + i, previous + ((i + 1) % count));
    }
  }

  plate(face, x, y, w, h, r, z, tint, steps = 8) {
    this.profile(face, x, y, w, h, r, [[0, z, 90, tint]], steps);
  }

  disc(face, x, y, r, z, tint, steps = 8) {
    this.plate(face, x, y, 2 * r, 2 * r, r, z, tint, steps);
  }

  mesh(name, material, own) {
    const geometry = own(new T.BufferGeometry());
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    if (material.vertexColors) geometry.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    if (!material.isMeshBasicMaterial)
      geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
    if (material.map || material.isShaderMaterial)
      geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    const mesh = new T.Mesh(geometry, own(material));
    mesh.name = name;
    return mesh;
  }
}

function titanium() {
  const metal = new T.MeshPhongMaterial({
    vertexColors: true,
    specular: 0x383d45,
    shininess: 54,
    fog: false,
  });
  // Add broad studio reflections to the scene's lights. The reflected view
  // direction moves the bands along the rails as the phone turns.
  metal.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 eye = normalize(vViewPosition);
      vec3 reflected = reflect(-eye, normal);
      float edge = 1.0 - clamp(dot(eye, normal), 0.0, 1.0);
      float p = reflected.y * 0.81 + reflected.x * 0.34 - 0.14 * vViewPosition.y;
      float broad = 1.0 - smoothstep(0.0, 1.14, abs(p - 0.19));
      float strip = 1.0 - smoothstep(0.01, 0.22, abs(p + 0.58));
      float rim = smoothstep(0.46, 0.99, edge);
      // A satin back scatters the studio lights. The machined edge catches
      // a narrower highlight as the handset turns through a grazing angle.
      float satin = 0.85 + 0.12 * broad;
      float rail = 0.56 + 0.36 * broad + 0.52 * strip;
      vec3 silver = vec3(0.945, 0.978, 1.0) * mix(satin, rail, rim);
      outgoingLight = diffuseColor.rgb * silver + 0.24 * min(outgoingLight, vec3(1.6)) + 0.035 * rim;
      #include <opaque_fragment>
      `
    );
  };
  return metal;
}

// Front and rear lenses share one optical surface.
// Off-axis reflections shift relative to the aperture with the viewing angle.
function lensGlass() {
  return new T.ShaderMaterial({
    toneMapped: false,
    vertexShader: `
      varying vec2 disc;
      varying vec2 shift;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 view = normalize(-mv.xyz);
        shift = vec2(dot(normalize(modelViewMatrix[0].xyz), view),
                     dot(normalize(modelViewMatrix[1].xyz), view));
        disc = 2.0 * uv - 1.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 disc;
      varying vec2 shift;
      float band(float x, float centre, float width) {
        return 1.0 - smoothstep(0.0, width, abs(x - centre));
      }
      float spot(vec2 p, vec2 radii) {
        vec2 q = p / radii;
        return exp(-dot(q,q));
      }
      void main() {
        vec2 p = disc + shift * 0.14;
        float r = length(p);
        float outer = length(disc);
        vec3 c = vec3(0.034,0.042,0.058);
        c += vec3(0.047,0.065,0.084) * smoothstep(0.34,0.74,r);
        c += vec3(0.054,0.068,0.1) * band(r,0.62,0.036);
        c *= 1.0 - 0.63 * smoothstep(0.71,0.79,outer);
        c += vec3(0.18,0.19,0.23) * band(outer,0.92,0.024);
        c += vec3(0.07,0.11,0.21) * band(r,0.31,0.07);
        c += vec3(0.13,0.26,0.36) * spot(p - vec2(0.16,-0.19),vec2(0.19,0.12));
        c += vec3(0.12,0.1,0.31) * spot(p + vec2(0.02,0.12),vec2(0.085));
        vec2 glint = disc - shift * 0.37;
        float line = glint.y - 0.45 * glint.x;
        c += vec3(0.39,0.47,0.59) * band(line,0.77,0.22) * smoothstep(0.44,0.9,outer);
        c += vec3(0.14,0.23,0.28) * band(line,-0.85,0.1);
        c += vec3(0.48,0.66,0.95) * spot(glint - vec2(-0.2,0.21),vec2(0.098,0.047));
        gl_FragColor = vec4(pow(c, vec3(2.2)),1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// The rim and the display are concentric offsets of the same rounded
// rectangle. This keeps the black border even around all four corners.
const screenZ = 0.19;
const bezel = 0.074;
const halfWidth = 1.95 + bezel;
const halfHeight = 4.22 + bezel;
const sensorX = 0.272;
const sensorY = 3.95;
function chassis(metal, dark) {
  const outline = [0, 0, 2 * halfWidth, 2 * halfHeight, 0.49 + bezel];
  metal.profile(
    front,
    ...outline,
    [
      [0.039, -0.175, -86, 0xc0c6ce],
      [0.023, -0.172, -67, 0xfafcff],
      [0.006, -0.157, -36, 0xd4d9df],
      [0, -0.135, -4, 0x9ba2ac],
      [0, -0.122, 0, 0xd0d5dd],
      [0, 0.122, 0, 0xc5cbd3],
      [0, 0.135, 5, 0x989fa8],
      [0.006, 0.157, 35, 0xe4e9f1],
      [0.023, 0.172, 66, 0xffffff],
      [0.039, 0.175, 90, 0x969eab],
    ],
    18,
    false
  );
  dark.profile(
    front,
    ...outline,
    [
      [0.033, 0.173, 0, 0x363c45],
      [0.036, 0.18, 32, 0x545a66],
      [0.041, 0.184, 54, 0x242933],
      [0.047, 0.186, 90, 0x07090c],
    ],
    18
  );
  metal.profile(
    rear,
    ...outline,
    [
      [0.037, 0.174, 0, 0x919aa4],
      [0.046, 0.179, 56, 0xd5dbe3],
      [0.058, 0.182, 90, 0xeff2f7],
      [0.09, 0.183, 90, 0xf1f4f8],
    ],
    18
  );
  // Thin antenna breaks extend across the flat part of each metal rail.
  for (const side of [left, right])
    for (const y of [3.19, -3.2]) dark.plate(side, 0, y, 0.26, 0.028, 0.005, halfWidth + 0.001, 0xa6adb6, 2);
  for (const end of [top, bottom])
    for (const x of [-1.27, 1.27]) dark.plate(end, x, 0, 0.028, 0.26, 0.005, halfHeight + 0.001, 0xa6adb6, 2);

  function button(side, y, length, width) {
    dark.plate(side, 0, y, width + 0.022, length + 0.022, width / 2 + 0.011, halfWidth + 0.002, 0x59606b);
    metal.profile(
      side,
      0,
      y,
      width,
      length,
      width / 2,
      [
        [0, halfWidth + 0.001, 0, 0x949da7],
        [0, halfWidth + 0.025, 5, 0xe0e5eb],
        [0.005, halfWidth + 0.033, 46, 0xffffff],
        [0.014, halfWidth + 0.036, 90, 0xc8cfd8],
      ],
      6
    );
  }
  button(left, 2.48, 0.36, 0.112);
  button(left, 1.6, 0.696, 0.122);
  button(left, 0.6, 0.696, 0.122);
  button(right, 1.1, 1.034, 0.127);

  // USB-C port, recessed grille and two fasteners.
  dark.plate(bottom, 0, 0, 0.575, 0.179, 0.0895, halfHeight + 0.002, 0x666f77);
  dark.plate(bottom, 0, 0, 0.538, 0.148, 0.074, halfHeight + 0.004, 0x0b0c10);
  dark.plate(bottom, 0, 0, 0.399, 0.03, 0.015, halfHeight + 0.006, 0x949ba6);
  for (const sign of [-1, 1]) {
    dark.disc(bottom, sign * 0.413, 0, 0.036, halfHeight + 0.002, 0x66696e, 4);
    dark.disc(bottom, sign * 0.413, 0, 0.015, halfHeight + 0.004, 0x15191d, 2);
    for (let i = 0; i < 5; i++) {
      const x = sign * (0.59 + i * 0.123);
      dark.disc(bottom, x, 0, 0.037, halfHeight + 0.002, 0x646871, 4);
      dark.disc(bottom, x, 0, 0.029, halfHeight + 0.004, 0x101218, 4);
    }
  }
  // The capsule covers rows 16–38. It moves with the housing, not the panel.
  dark.plate(front, 0, 4.24, 0.58, 0.012, 0.006, screenZ - 0.002, 0x2b3038);
  dark.plate(front, 0, sensorY, 0.78, 0.22, 0.11, screenZ + 0.004, 0x030406, 11);
  dark.disc(front, sensorX, sensorY, 0.076, screenZ + 0.006, 0x15181f);
  dark.disc(front, sensorX, sensorY, 0.064, screenZ + 0.008, 0x010204);
}

function cameras(metal, dark, glass) {
  // A shallow milled shelf and three independent, inset optical rings.
  const bump = [-0.913, 3.13, 1.82, 1.9, 0.48];
  metal.profile(
    rear,
    ...bump,
    [
      [0, 0.182, 85, 0xdee3ea],
      [0.034, 0.185, 44, 0xbcc4ce],
      [0.055, 0.198, 20, 0xe8edf6],
      [0.063, 0.211, 18, 0xd8dce4],
      [0.075, 0.221, 48, 0xffffff],
      [0.092, 0.225, 90, 0xdfe5ec],
    ],
    12
  );

  function camera(x, y) {
    const radius = 0.375;
    const rim = [x, y, radius * 2, radius * 2, radius];
    metal.profile(
      rear,
      ...rim,
      [
        [0, 0.224, 82, 0x888c92],
        [0.009, 0.23, 22, 0x535962],
        [0.012, 0.239, 0, 0xd1d4d8],
        [0.012, 0.285, 0, 0xb8c1cc],
        [0.016, 0.294, 24, 0xf7f9ff],
        [0.025, 0.3, 70, 0xffffff],
        [0.038, 0.3, 90, 0xacaeaf],
        [0.045, 0.295, 126, 0x55565d],
      ],
      14,
      false
    );
    dark.profile(
      rear,
      ...rim,
      [
        [0.044, 0.296, 90, 0x181a20],
        [0.051, 0.297, 90, 0x050608],
        [0.06, 0.297, 90, 0x252934],
        [0.065, 0.297, 90, 0x06080e],
      ],
      14
    );
    glass.disc(rear, x, y, 0.298, 0.299, 0xffffff, 14);
  }
  camera(-1.31, 3.556);
  camera(-1.31, 2.704);
  camera(-0.572, 3.13);

  // Diffuser with concentric Fresnel ridges and a separate depth sensor.
  dark.profile(rear, -0.572, 3.743, 0.319, 0.319, 0.1595, [
    [0, 0.227, 90, 0x9ea2a8],
    [0.012, 0.23, 90, 0xfffcf9],
    [0.025, 0.231, 90, 0xe2e2dc],
    [0.032, 0.232, 90, 0xfffdf3],
    [0.057, 0.233, 90, 0xe9e6dd],
    [0.064, 0.234, 90, 0xfff6dc],
    [0.112, 0.235, 90, 0xffedc9],
    [0.119, 0.236, 90, 0xffffff],
  ]);
  dark.disc(rear, -0.572, 2.517, 0.144, 0.227, 0xb8c0c8);
  dark.disc(rear, -0.572, 2.517, 0.131, 0.231, 0x151922);
  dark.disc(rear, -0.572, 2.517, 0.099, 0.234, 0x252831);
  dark.disc(rear, -0.288, 2.704, 0.031, 0.227, 0x555b64, 4);
  dark.disc(rear, -0.288, 2.704, 0.023, 0.231, 0x111216, 4);
}

function brand(surface) {
  for (const x of [-0.201, 0, 0.201]) {
    const first = surface.position.length / 3;
    for (const [dx, dy] of [
      [-0.128, -0.204],
      [0.008, -0.204],
      [0.128, 0.204],
      [-0.008, 0.204],
    ])
      surface.point(rear, x + dx, dy, 0.185, 0, 0, 1, 0x163fff, 0, 0);
    surface.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
}

/** Build a portrait handset around a panel texture owned by the calling stage. */
export function buildPhone(texture, own) {
  const group = new T.Group();
  group.name = 'Motmot Phone';
  const metal = new Surface();
  const dark = new Surface();
  const glass = new Surface();
  const display = new Surface();
  chassis(metal, dark);
  cameras(metal, dark, glass);
  brand(dark);
  glass.disc(front, sensorX, sensorY, 0.055, screenZ + 0.01, 0xffffff, 8);
  display.plate(front, 0, 0, 3.9, 8.44, 0.49, screenZ, 0xffffff, 20);
  const screen = display.mesh(
    'Display',
    new T.MeshBasicMaterial({ map: texture, fog: false, toneMapped: false }),
    own
  );
  group.add(
    screen,
    metal.mesh('Titanium', titanium(), own),
    dark.mesh('Trim', new T.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }), own),
    glass.mesh('Optics', lensGlass(), own)
  );
  return { group, screen };
}
