import * as T from 'three';
import { Indicator3D, Knob3D, ThreeComponent } from '../src/index.ts';

const width = 10.8;
const height = 6.6;
const holes = [0.9, 2.1, 3.3, 4.5];
const blue = 0x072dff;
const graphite = 0x22252a;
const knobs = [
  ['pitch', 1.35, 2.1, 1.04],
  ['decay', 1.35, 0.71, 1.04],
  ['level', 3.55, 1.41, 2.32],
];
const keyX = (i) => ((i % 8) - 3.5) * 1.233;
const keyY = (i) => (i < 8 ? -0.969 : -2.19);
const digits = (i) => String(i).padStart(2, '0');

// The same rounded profile is used for the injection-moulded halves,
// switches and glass. Planar UVs let printed legends follow the bevel.
function mould(w, h, depth, radius, bevel) {
  const geometry = new T.BufferGeometry();
  const points = [],
    normals = [],
    uv = [],
    indices = [];
  const count = 44;
  for (let j = -4; j <= 5; j++) {
    const a = ((j > 0 ? j - 1 : j) * Math.PI) / 8;
    const r = radius - bevel + bevel * Math.cos(a);
    const z = (j > 0 ? depth - bevel : bevel) + Math.sin(a) * bevel;
    const start = points.length / 3;
    for (let i = 0; i < count; i++) {
      const q = Math.floor(i / 11);
      const t = ((q + (i % 11) / 10) * Math.PI) / 2;
      const u = Math.cos(t),
        v = Math.sin(t);
      const x = (q === 0 || q === 3 ? 1 : -1) * (w / 2 - radius) + u * r;
      const y = (q < 2 ? 1 : -1) * (h / 2 - radius) + v * r;
      points.push(x, y, z);
      normals.push(u * Math.cos(a), v * Math.cos(a), Math.sin(a));
      uv.push(0.5 + x / w, 0.5 + y / h);
      const p = start + i,
        n = start + ((i + 1) % count);
      if (start) indices.push(p - count, n - count, p, p, n - count, n);
      if (i && i < count - 1) {
        if (j === -4) indices.push(start, n, p);
        if (j === 5) indices.push(start, p, n);
      }
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function texture(own, w, h, density, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * density);
  canvas.height = Math.round(h * density);
  const c = canvas.getContext('2d');
  c.translate(canvas.width / 2, canvas.height / 2);
  c.scale(density, density);
  paint(c, density);
  const map = own(new T.CanvasTexture(canvas));
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
function rect(c, x, y, w, h, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x - w / 2, -y - h / 2, w, h, r);
  c.fill();
}
function print(c, label, x, y, size, color = '#252a31', align = 'center') {
  c.fillStyle = color;
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.font = 'bold ' + size + 'px Arial, sans-serif';
  c.fillText(label, x, -y);
}
function face(c, d) {
  const ivory = c.createLinearGradient(-4, -3.3, 4.8, 2);
  ivory.addColorStop(0, '#edece6');
  ivory.addColorStop(0.4, '#e0dfd8');
  ivory.addColorStop(1, '#c6c7c5');
  rect(c, 0, 0, 11, 7, 0, ivory);
  // Static occlusion and ink live in the same map as the warm ABS.
  function contact(x, y, w, h, r, blur, offset) {
    c.save();
    c.shadowColor = '#0e1221b0';
    c.shadowBlur = d * blur;
    c.shadowOffsetX = d * offset;
    c.shadowOffsetY = d * offset * 1.35;
    rect(c, x, y, w, h, r, '#212429');
    c.restore();
  }
  contact(-2.21, 1.37, 5.39, 2.19, 0.18, 0.085, 0.016);
  for (const [name, x, y, scale] of knobs) {
    const radius = 0.435 * scale;
    contact(x, y, radius * 2, radius * 2, radius, 0.118 * scale, 0.064 * scale);
    print(c, name.toUpperCase(), x, y - radius - (name === 'level' ? 0.205 : 0.147), 0.146);
  }
  for (let i = 0; i < 16; i++) contact(keyX(i), keyY(i), 1.14, 1.132, 0.157, 0.135, 0.052);
  for (let i = 0; i < 3; i++) {
    c.save();
    c.translate(-4.76 + i * 0.142, -2.78);
    c.transform(1, 0, -0.32, 1, 0, 0);
    rect(c, 0, 0, 0.108, 0.282, 0, '#153dff');
    c.restore();
  }
  print(c, 'MOTMOT', -4.235, 2.76, 0.355, '#15191f', 'left');
  print(c, 'MS–16', -2.74, 2.765, 0.252, '#153dff', 'left');
  print(c, 'WAVE SAMPLER', 0.45, 2.76, 0.176, '#33363a', 'right');
  for (let i = 0; i < 33; i++) {
    for (let j = 0; j < 2; j++) {
      const x = 0.796 + 0.122 * i,
        y = 2.952 - j * 0.117;
      rect(c, x, y - 0.011, 0.072, 0.071, 0.036, '#ffffff');
      rect(c, x, y, 0.065, 0.064, 0.032, '#292923');
    }
  }
  rect(c, 0, 0.037, 9.82, 0.014, 0, '#928f85');
  for (let i = 0; i < 8; i++) {
    const x = keyX(i);
    rect(c, x - 0.37, -0.127, 0.324, 0.015, 0, '#85827b');
    rect(c, x + 0.37, -0.127, 0.324, 0.015, 0, '#85827b');
  }
  for (const x of [-5.055, 5.055]) {
    for (const y of [-2.945, 2.945]) {
      rect(c, x, y - 0.014, 0.175, 0.175, 0.09, '#fff');
      rect(c, x, y, 0.17, 0.17, 0.09, '#999b93');
      rect(c, x, y, 0.13, 0.13, 0.07, '#cfcec6');
      rect(c, x, y, 0.04, 0.097, 0, '#414445');
      rect(c, x, y, 0.097, 0.04, 0, '#414445');
    }
  }
  for (let i = 0; i < 8; i++)
    print(c, digits(i + 1) + '  /  ' + digits(i + 9), keyX(i), -2.951, 0.135, '#525354');
}

const legend = () => new T.PlaneGeometry(0.85, 0.82);
const pad = () => mould(1.04, 1.03, 0.289, 0.148, 0.087);
const socket = () => mould(1.14, 1.13, 0.081, 0.159, 0.028);
const switchStem = () => mould(0.4, 0.4, 0.154, 0.055, 0.024);
const plastic = (color, map) => new T.MeshStandardMaterial({ color, map: map ?? null, roughness: 0.55 });
const dark = () => plastic(0x14161c);
const white = () => plastic(0xf3f1e9);
const cobalt = () => plastic(blue);
const gray = () => plastic(0x2a2d32);
function place(parent, geometry, material, x, y, z) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

class StepKey extends ThreeComponent {
  render({ group, own, shared }) {
    const { number } = this.props;
    const light = (number - 1) % 8 < 6;
    const base = shared(light ? white : gray),
      selected = shared(cobalt);
    place(group, shared(socket), shared(dark), 0, 0, -0.04);
    place(group, shared(switchStem), shared(gray), 0, 0, -0.03);
    const key = place(group, shared(pad), base, 0, 0, 0);
    const map = texture(own, 0.85, 0.82, 140, (c) => {
      print(c, digits(number), -0.308, 0.211, 0.22, '#fff', 'left');
      for (let j = 0; j < 8; j++) {
        const h = 0.035 + Math.abs(Math.sin((j + 2) * number * 0.31)) * 0.144;
        rect(c, -0.27 + 0.078 * j, -0.169, 0.04, h, 0.01, '#fff');
      }
    });
    const ink = own(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    const legendMesh = place(group, shared(legend), ink, 0, 0, 0.294);
    return () => {
      const { active, press, spread } = this.props;
      key.material = active ? selected : base;
      ink.color.set(active || !light ? 0xf7f8fa : graphite);
      key.position.z = 0.026 - press * 0.124 + spread * 0.8;
      legendMesh.position.z = key.position.z + 0.293;
    };
  }
}

// Shadow is a separate, non-pickable surface underneath the sampler.
// It follows the base even when the top plate lifts off it.
function shadow(own, group) {
  const map = texture(own, 16, 12, 50, (c, density) => {
    for (const [blur, shift, opacity] of [
      [0.89, 0.42, 0.29],
      [0.33, 0.2, 0.44],
      [0.14, 0.05, 0.42],
    ]) {
      c.shadowColor = 'rgba(18,26,55,' + opacity + ')';
      c.shadowBlur = density * blur;
      c.shadowOffsetX = shift * density;
      c.shadowOffsetY = shift * density * 1.6;
      rect(c, 0, 0, 10.43, 6.22, 0.52, '#1f2638');
    }
  });
  const material = own(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  const plane = place(group, own(new T.PlaneGeometry(16, 12)), material, 0, 0, -0.59);
  plane.raycast = () => {};
}

function board(c) {
  const mask = c.createLinearGradient(0, -2, 0, 3);
  mask.addColorStop(0, '#061125');
  mask.addColorStop(1, '#204073');
  rect(c, 0, 0, 11, 7, 0, mask);
  for (let i = 0; i < 42; i++) {
    const x = i * 0.223 - 4.6;
    rect(c, x, 0, 0.018, 5.4, 0, '#3d6799');
    rect(c, x + 0.082, 0, 0.024, 5.4, 0, '#426288');
    for (const y of [-2.6, 2.6]) rect(c, x, y, 0.12, 0.22, 0.025, '#edbf66');
  }
  for (let i = 0; i < 16; i++) {
    const x = keyX(i),
      y = keyY(i) + 0.21;
    rect(c, x, y, 0.985, 0.885, 0.029, '#dce5eb');
    rect(c, x, y, 0.946, 0.84, 0.024, '#102044');
    for (let j = 0; j < 8; j++) {
      rect(c, x - 0.32 + 0.091 * j, y, 0.054, 0.759, 0.009, '#c2cacc');
    }
    print(c, 'U' + digits(i + 1), x + 0.51, y - 0.258, 0.094, '#fff', 'left');
    rect(c, x + 0.569, y, 0.063, 0.063, 0.032, '#c4ad81');
  }
}

export class Sampler extends ThreeComponent {
  render({ group, own, shared }) {
    const base = new T.Group(),
      lid = new T.Group();
    group.add(base, lid);
    shadow(own, base);
    const block = (parent, w, h, z, depth, r, bevel, mat) =>
      place(parent, own(mould(w, h, depth, r, bevel)), mat, 0, 0, z);
    block(base, width - 0.03, height - 0.03, -0.55, 0.524, 0.47, 0.122, own(plastic(0xcbc9c3)));
    block(base, width - 0.103, height - 0.103, -0.089, 0.101, 0.42, 0.04, shared(dark));
    block(
      lid,
      width,
      height,
      0,
      0.404,
      0.465,
      0.104,
      own(plastic(0xffffff, texture(own, width, height, 184, face)))
    );
    block(
      base,
      10.05,
      5.97,
      -0.02,
      0.046,
      0.31,
      0.02,
      own(plastic(0xffffff, texture(own, 10.05, 5.97, 76, board)))
    );
    const chip = own(mould(0.839, 0.55, 0.147, 0.045, 0.021));
    for (let i = 0; i < 16; i++) place(base, chip, shared(dark), keyX(i), keyY(i) + 0.21, 0.027);
    const spindle = own(new T.CylinderGeometry(0.105, 0.126, 0.352, 32).rotateX(Math.PI / 2));
    const silver = own(plastic(0xb2b5b9));
    for (const [, x, y] of knobs) place(lid, spindle, silver, x, y, 0.568);
    const port = own(new T.CylinderGeometry(0.133, 0.133, 0.078, 32));
    const opening = own(new T.CylinderGeometry(0.091, 0.091, 0.088, 32));
    const tip = own(new T.TorusGeometry(0.106, 0.013, 6, 32).rotateX(Math.PI / 2));
    const black = own(plastic(0x030508));
    for (const x of holes) {
      place(base, port, shared(gray), x, -3.283, -0.285);
      place(base, opening, black, x, -3.283, -0.285);
      place(base, tip, silver, x, -3.318, -0.285);
    }
    const vent = own(mould(0.069, 0.24, 0.046, 0.034, 0.012));
    for (let i = 0; i < 32; i++) {
      const slot = place(base, vent, shared(dark), -4.57 + i * 0.131, -3.258, -0.285);
      slot.rotation.x = Math.PI / 2;
    }
    const screen = new T.Group();
    lid.add(screen);
    screen.userData.control = 'wave';
    block(screen, 5.39, 2.19, 0, 0.095, 0.179, 0.047, shared(dark));
    const glass = own(new T.MeshBasicMaterial());
    block(screen, 5.25, 2.055, 0.086, 0.025, 0.117, 0.011, glass);
    return () => {
      const { spread, display, step, pressed, pressure } = this.props;
      glass.map = display;
      base.position.z = -spread * 1.1;
      lid.position.z = spread * 0.51;
      screen.position.set(-2.21, 1.37, 0.394 + spread * 0.81);
      const top = lid.position.z + 0.404;
      for (const [name, x, y, scale] of knobs) {
        const knob = this.child(Knob3D, name, {
          value: this.props[name] / 100,
          color: name === 'level' ? blue : graphite,
        });
        knob.group.position.set(x, y, top + spread * 0.79);
        knob.group.scale.setScalar(scale);
        knob.group.userData.control = name;
      }
      for (let i = 0; i < 16; i++) {
        const key = this.child(StepKey, 'key' + i, {
          number: i + 1,
          active: i + 1 === step,
          press: i + 1 === pressed ? pressure : 0,
          spread,
        });
        key.group.position.set(keyX(i), keyY(i), top);
        key.group.userData.control = i + 1;
      }
      for (let i = 0; i < 8; i++) {
        const lamp = this.child(Indicator3D, 'lamp' + i, { active: i === (step - 1) % 8, color: blue });
        lamp.group.position.set(keyX(i), -0.127, top);
        lamp.group.scale.setScalar(0.535);
      }
    };
  }
}
