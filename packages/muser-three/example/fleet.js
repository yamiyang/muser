// One scene for both sides of the comparison. There are no instance buffers,
// batching toggles, special camera layers or benchmark branches in this file.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { ThreeComponent, ThreeStage } from '../src/index.ts';

export const COUNT = 1000;
export const COLORS = [0xff6024, 0x2676cc, 0xfff9ed, 0x258d86, 0x434655];
const paints = COLORS.map((color) => () => new MeshBasicMaterial({ color, vertexColors: true }));
const trim = () => new MeshBasicMaterial({ vertexColors: true });

// Low-poly parts have baked face colours. Body, trim and each wheel use
// one ordinary single-material mesh, including the lights and wheel hubs.
function shape(draw) {
  const positions = [];
  const colors = [];
  const rgb = new Color();
  function face(points, color, normal) {
    rgb.setHex(color);
    const [a, b, c] = points;
    const cross = new Vector3()
      .fromArray(b)
      .sub(new Vector3().fromArray(a))
      .cross(new Vector3().fromArray(c).sub(new Vector3().fromArray(a)));
    if (cross.dot(new Vector3().fromArray(normal)) < 0) points.reverse();
    for (let i = 2; i < points.length; i++) {
      positions.push(...points[0], ...points[i - 1], ...points[i]);
      for (let v = 0; v < 3; v++) colors.push(rgb.r, rgb.g, rgb.b);
    }
  }
  draw(face);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

const up = [0, 1, 0];
const front = [-1, 0, 0];
const rear = [1, 0, 0];
const across = (x, y, w) => [
  [x, y, -w],
  [x, y, w],
];

function body() {
  return shape((face) => {
    // Side sills follow the wheel arches, with a slight taper at each end.
    const sections = [
      [-2.16, 0.37, 0.81, 0.78],
      [-1.85, 0.3, 0.93, 0.9],
      [-1.76, 0.64, 0.94, 0.9],
      [-1.57, 0.81, 0.96, 0.9],
      [-1.21, 0.81, 0.985, 0.9],
      [-1.01, 0.64, 1, 0.9],
      [-0.93, 0.29, 1, 0.9],
      [0.93, 0.29, 1, 0.9],
      [1.01, 0.64, 1, 0.9],
      [1.21, 0.81, 1, 0.9],
      [1.57, 0.81, 1, 0.9],
      [1.76, 0.64, 1, 0.9],
      [1.85, 0.3, 0.99, 0.9],
      [2.12, 0.37, 0.94, 0.8],
    ];
    for (let i = 1; i < sections.length; i++) {
      const [x, bottom, top, w] = sections[i - 1];
      const [X, B, T, W] = sections[i];
      for (const sign of [-1, 1]) {
        face(
          [
            [x, bottom, sign * w],
            [X, B, sign * W],
            [X, T, sign * W],
            [x, top, sign * w],
          ],
          w === W ? 0xd3d3d3 : 0xbebebe,
          [0, 0, sign]
        );
      }
      face([...across(x, top, w), ...across(X, T, W).reverse()], 0xf9f9f9, up);
    }
    for (const [x, bottom, top, w] of [sections[0], sections.at(-1)])
      face([...across(x, bottom, w), ...across(x, top, w).reverse()], 0xbcbcbc, [x, 0, 0]);
    // Roof and painted pillars.
    face([...across(-0.55, 1.56, 0.69), ...across(1.05, 1.56, 0.69).reverse()], 0xffffff, up);
    for (const s of [-1, 1]) {
      face(
        [
          [-1.19, 0.98, s * 0.84],
          [-1.06, 0.98, s * 0.84],
          [-0.45, 1.56, s * 0.69],
          [-0.55, 1.56, s * 0.69],
        ],
        0xf0f0f0,
        [0, 0, s]
      );
      face(
        [
          [0.91, 1.56, s * 0.69],
          [1.05, 1.56, s * 0.69],
          [1.74, 0.99, s * 0.84],
          [1.46, 0.99, s * 0.84],
        ],
        0xe0e0e0,
        [0, 0, s]
      );
      face(
        [
          [-0.55, 1.56, s * 0.69],
          [1.05, 1.56, s * 0.69],
          [1.05, 1.5, s * 0.71],
          [-0.58, 1.5, s * 0.71],
        ],
        0xd4d4d4,
        [0, 0, s]
      );
    }
  });
}

function details() {
  return shape((face) => {
    // Opaque ground contact, with no separate shadow pass.
    for (const [w, h, y, color] of [
      [2.36, 1.13, 0, 0xdedcd6],
      [2.18, 0.96, 0.01, 0xc6c3bc],
    ]) {
      face(
        [
          [-w + 0.25, y, -h],
          [w - 0.25, y, -h],
          [w, y, -h + 0.3],
          [w, y, h - 0.3],
          [w - 0.25, y, h],
          [-w + 0.25, y, h],
          [-w, y, h - 0.3],
          [-w, y, -h + 0.3],
        ],
        color,
        up
      );
    }
    face([...across(-1.19, 0.98, 0.84), ...across(-0.55, 1.56, 0.69).reverse()], 0x344458, up);
    face([...across(1.05, 1.56, 0.69), ...across(1.74, 0.99, 0.84).reverse()], 0x273849, up);
    face([...across(-2.17, 0.49, 0.78), ...across(-2.17, 0.695, 0.78).reverse()], 0x222932, front);
    face([...across(2.13, 0.405, 0.8), ...across(2.13, 0.54, 0.8).reverse()], 0x282e36, rear);
    face([...across(-2.175, 0.535, 0.22), ...across(-2.175, 0.65, 0.22).reverse()], 0xe4e0d0, front);
    for (const s of [-1, 1]) {
      const a = 0.84 * s,
        b = 0.69 * s;
      face(
        [
          [-1.06, 0.98, a],
          [0.19, 0.98, a],
          [0.19, 1.56, b],
          [-0.45, 1.56, b],
        ],
        0x243141,
        [0, 0, s]
      );
      face(
        [
          [0.19, 0.98, a],
          [0.27, 0.98, a],
          [0.27, 1.56, b],
          [0.19, 1.56, b],
        ],
        0x121a24,
        [0, 0, s]
      );
      face(
        [
          [0.27, 0.98, a],
          [1.46, 0.99, a],
          [0.91, 1.56, b],
          [0.27, 1.56, b],
        ],
        0x36475b,
        [0, 0, s]
      );
      face(
        [
          [-2.182, 0.6, 0.395 * s],
          [-2.182, 0.6, 0.739 * s],
          [-2.182, 0.763, 0.739 * s],
          [-2.182, 0.763, 0.395 * s],
        ],
        0xfff6c7,
        front
      );
      face(
        [
          [2.13, 0.61, 0.4 * s],
          [2.13, 0.61, 0.75 * s],
          [2.13, 0.825, 0.75 * s],
          [2.13, 0.825, 0.4 * s],
        ],
        0xd43b24,
        rear
      );
      // Wheel wells behind both axles. Each front wheel can steer independently.
      const inside = 0.52 * s;
      face(
        [
          [-1.91, 0.31, inside],
          [1.91, 0.31, inside],
          [1.83, 0.83, inside],
          [-1.83, 0.83, inside],
        ],
        0x242a32,
        [0, 0, s]
      );
      const z = 0.905 * s;
      face(
        [
          [-0.91, 0.29, z],
          [0.91, 0.29, z],
          [0.91, 0.365, z],
          [-0.91, 0.365, z],
        ],
        0x30353d,
        [0, 0, s]
      );
      face(
        [
          [-0.12, 0.835, z],
          [0.09, 0.835, z],
          [0.09, 0.88, z],
          [-0.12, 0.88, z],
        ],
        0x393d40,
        [0, 0, s]
      );
    }
  });
}

function wheelShape() {
  return shape((face) => {
    const circle = (radius, z) =>
      Array.from({ length: 12 }, (_, i) => [
        Math.cos((i * Math.PI) / 6) * radius,
        Math.sin((i * Math.PI) / 6) * radius,
        z,
      ]);
    const inside = circle(0.38, -0.16),
      outside = circle(0.38, 0.16);
    for (let i = 0; i < 12; i++) {
      const next = (i + 1) % 12;
      face([inside[i], outside[i], outside[next], inside[next]], i < 6 ? 0x34383c : 0x171b20, inside[i]);
    }
    face(inside, 0x23272d, [0, 0, -1]);
    face(outside, 0x1c2025, [0, 0, 1]);
    face(circle(0.238, 0.17), 0xb5bfca, [0, 0, 1]);
    face(circle(0.174, 0.18), 0x394451, [0, 0, 1]);
    // An asymmetric spoke makes the individual component's rotation visible.
    face(
      [
        [-0.035, -0.085, 0.19],
        [0.035, -0.085, 0.19],
        [0.035, 0.21, 0.19],
        [-0.035, 0.21, 0.19],
      ],
      0xfaf8ee,
      [0, 0, 1]
    );
  });
}

export class Wheel extends ThreeComponent {
  state = { steer: 0, angle: 0 };
  createObject({ group, shared }) {
    group.add(new Mesh(shared(wheelShape), shared(trim)));
    return () => {
      const { side, axle } = this.props;
      group.position.set(axle * 1.39, 0.39, side * 0.805);
      group.rotation.set(0, this.state.steer + (side === 1 ? 0 : Math.PI), side * this.state.angle, 'YXZ');
    };
  }
}

export class Car extends ThreeComponent {
  state = { paint: null };
  createObject({ group, shared }) {
    const shell = new Mesh(shared(body), shared(paints[0]));
    group.add(shell, new Mesh(shared(details), shared(trim)));
    return () => {
      const { x, z, paint } = this.props;
      group.position.set(x, 0, z);
      group.rotation.y = 0.46;
      shell.material = shared(paints[this.state.paint ?? paint]);
      this.child(Wheel, 'FL', { side: 1, axle: -1 });
      this.child(Wheel, 'FR', { side: -1, axle: -1 });
      this.child(Wheel, 'RL', { side: 1, axle: 1 });
      this.child(Wheel, 'RR', { side: -1, axle: 1 });
    };
  }
}

const dx = 5.45,
  dz = 4.55;
const halfHeight = 0.87;
function cameraDistance(camera, yaw, pitch, halfX, halfZ, halfY) {
  let distance = 0;
  const sy = Math.sin(yaw),
    cy = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch);
  const tangent = Math.tan((camera.fov * Math.PI) / 360);
  for (const x of [-halfX, halfX])
    for (const z of [-halfZ, halfZ])
      for (const y of [-halfY, halfY]) {
        const along = x * sy + z * cy;
        const depth = along * cp + y * sp;
        distance = Math.max(
          distance,
          depth + Math.max(Math.abs(x * cy - z * sy) / camera.aspect, Math.abs(y * cp - along * sp)) / tangent
        );
      }
  return distance;
}

export class Fleet extends ThreeStage {
  state = { yaw: 0, pitch: 0.9, zoom: 1, focus: 520 };

  positionOf(index) {
    const middle = Math.floor(this.rows / 2) * this.columns + Math.floor(this.columns / 2);
    const slot = index === 520 ? middle : index === middle ? 520 : index;
    const x = ((slot % this.columns) - (this.columns - 1) / 2) * dx;
    const z = (Math.floor(slot / this.columns) - (this.rows - 1) / 2) * dz;
    return new Vector3(x, 0, z);
  }

  car(index) {
    return this.childMap['car-' + index];
  }
  wheel(index, key = 'FL') {
    return this.car(index).childMap[key];
  }

  createScene({ scene, camera }) {
    this.camera = camera;
    scene.background = new Color(0xeae8e2);
    this.columns = this.config.width / this.config.height < 1.56 ? 25 : 40;
    this.rows = COUNT / this.columns;
    const vehicles = Array.from({ length: COUNT }, (_, i) => {
      const { x, z } = this.positionOf(i);
      const paint = i === 520 ? 0 : ((i * 73 + Math.floor(i / this.columns) * 17) % 23) % 5;
      return { key: 'car-' + i, props: { x, z, paint } };
    });
    return () => {
      for (const { key, props } of vehicles) this.child(Car, key, props);
      const { yaw, pitch, zoom, focus } = this.state;
      const t = Math.log(Math.min(45, Math.max(1, zoom))) / Math.log(45);
      camera.fov = 11 + 18 * t;
      const all =
        cameraDistance(camera, yaw, pitch, (this.columns * dx) / 2, (this.rows * dz) / 2, halfHeight) * 1.02;
      const single = cameraDistance(camera, yaw, pitch, 2.46, 1.98, halfHeight) * 1.06;
      const distance = all * Math.pow(single / all, t);
      // Keep the depth range tight enough to resolve the bumper at fleet scale.
      camera.near = distance * 0.1;
      camera.far = distance + 500;
      camera.updateProjectionMatrix();
      const target = this.positionOf(focus)
        .multiplyScalar(1 - (1 - t) ** 4)
        .setY(0.7);
      camera.position
        .set(
          distance * Math.cos(pitch) * Math.sin(yaw),
          distance * Math.sin(pitch),
          distance * Math.cos(pitch) * Math.cos(yaw)
        )
        .add(target);
      camera.lookAt(target);
    };
  }
}
