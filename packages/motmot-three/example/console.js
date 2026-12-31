import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  ThreeStage,
  ThreeComponent,
  Knob3D,
  Switch3D,
  Button3D,
  Label3D,
  BarSeries3D,
  Slider3D,
  Segmented3D,
  Pad3D,
  Indicator3D,
  Progress3D,
  bindControls,
} from '../src/index.ts';

// Everything on the instrument is part of the scene, including its lettering.
const blue = 0x173fff;
const ink = 0x232b3a;
const grooves = () => new RoundedBoxGeometry(0.068, 0.36, 0.035, 2, 0.017);
const dot = () => new CircleGeometry(0.05, 24);
const dark = () => new MeshStandardMaterial({ color: ink, roughness: 0.6 });
const silver = () => new MeshStandardMaterial({ color: 0xc5c7ca, metalness: 0.25, roughness: 0.35 });
const unit = () => new BoxGeometry();
const plane = () => new PlaneGeometry();

// Soft contact shadows sit on the instrument itself. No shadow pass, assets
// or continuous render loop are necessary when a control changes.
function shade(group, resources, x, y, z, w, h, radius, blur, opacity) {
  const { own, shared } = resources;
  const canvas = document.createElement('canvas');
  const k = 130;
  const spread = blur * 4;
  canvas.width = (w + spread) * k;
  canvas.height = (h + spread) * k;
  const c = canvas.getContext('2d');
  c.shadowBlur = blur * k;
  c.shadowColor = '#081532';
  c.shadowOffsetX = canvas.width;
  c.beginPath();
  c.roundRect((spread * k) / 2 - canvas.width, (spread * k) / 2, w * k, h * k, radius * k);
  c.fill();
  const material = own(
    new MeshBasicMaterial({
      map: own(new CanvasTexture(canvas)),
      transparent: true,
      opacity,
      depthWrite: false,
    })
  );
  const mesh = new Mesh(shared(plane), material);
  mesh.scale.set(w + spread, h + spread, 1);
  mesh.position.set(x, y, z);
  mesh.raycast = () => {};
  group.add(mesh);
}

function chassis({ group, own, shared }, touch = false) {
  function box(x, y, z, w, h, d, r, color) {
    const mesh = new Mesh(
      own(new RoundedBoxGeometry(w, h, d, 4, r)),
      own(new MeshStandardMaterial({ color, roughness: 0.52 }))
    );
    mesh.position.set(x, y, z);
    group.add(mesh);
  }
  const resources = { own, shared };
  shade(group, resources, 0.06, -0.14, -0.59, 6.19, 4.34, 0.33, 0.365, 0.34);
  shade(group, resources, 0, -0.035, -0.585, 6.25, 4.38, 0.32, 0.14, 0.22);
  box(0, 0, -0.385, 6.36, 4.57, 0.35, 0.16, 0xb5b8be);
  box(0, 0, -0.272, 6.37, 4.58, 0.11, 0.05, 0x50525b);
  box(0, 0, -0.125, 6.4, 4.6, 0.25, 0.125, 0xf0efe9);
  if (touch) {
    box(0, 1.49, 0.008, 5.85, 0.87, 0.085, 0.04, 0x151c2a);
    shade(group, resources, -1.58, -0.53, 0.003, 2.37, 2.37, 0.24, 0.11, 0.44);
    return;
  }
  // The inset and the front glass are separate parts of the display.
  box(-0.52, 0.935, 0.003, 4.75, 2.06, 0.087, 0.043, 0xa2a7ae);
  box(-0.52, 0.935, 0.05, 4.68, 1.99, 0.086, 0.043, 0x151c2a);
  box(-0.52, 0.935, 0.094, 4.46, 1.78, 0.028, 0.014, 0x101e36);
  const grid = own(new MeshBasicMaterial({ color: 0x273757 }));
  for (let i = 0; i < 5; i++) {
    const line = new Mesh(shared(unit), grid);
    line.scale.set(4.08, 0.008, 0.004);
    line.position.set(-0.52, 0.235 + 0.273 * i, 0.112);
    group.add(line);
  }
  for (let i = 0; i < 9; i++) {
    const slot = new Mesh(shared(grooves), shared(dark));
    slot.position.set(2.04 + i * 0.103, 0.17, 0);
    group.add(slot);
  }
  for (const x of [-2.95, 2.95])
    for (const y of [-2.06, 2.06]) {
      const pin = new Mesh(shared(dot), shared(silver));
      pin.position.set(x, y, 0.005);
      const cut = new Mesh(shared(unit), shared(dark));
      cut.position.set(x, y, 0.009);
      cut.scale.set(0.061, 0.009, 0.005);
      cut.rotation.z = 0.4;
      group.add(pin, cut);
    }
  const logo = own(new MeshBasicMaterial({ color: blue }));
  for (let i = 0; i < 3; i++) {
    const mark = new Mesh(shared(unit), logo);
    mark.scale.set(0.113, 0.357, 0.01);
    mark.position.set(2.245 + i * 0.166, 1.713, 0.007);
    mark.rotation.z = -0.32;
    group.add(mark);
  }
  shade(group, resources, -1.99, -1.055, 0.003, 1.39, 1.36, 0.68, 0.128, 0.48);
  shade(group, resources, 0.135, -1.1, 0.003, 1.53, 0.83, 0.41, 0.085, 0.39);
  shade(group, resources, 2.016, -1.085, 0.003, 1.19, 1.052, 0.18, 0.111, 0.43);
}

const names = ['DELTA', 'LUMEN', 'ORBIT'];
const signals = names.map((_, i) =>
  Array.from({ length: 32 }, (_, j) => {
    const a = j / 31;
    const pulse = (x, falloff) => Math.exp(-((a - x) ** 2) * falloff);
    return (
      0.1 +
      0.08 * Math.cos(j * 2.6) +
      [
        0.55 * pulse(0.2, 155) + 0.99 * pulse(0.54, 98) + 0.71 * pulse(0.81, 95),
        0.92 * pulse(0.17, 70) + 0.64 * pulse(0.44, 137) + 0.39 * pulse(0.83, 127),
        0.31 * pulse(0.19, 80) + 0.75 * pulse(0.45, 84) + 0.96 * pulse(0.88, 90),
      ][i]
    );
  })
);

export const initial = { gain: 0.72, power: true, preset: 0, sample: 17, chinese: false };
export const pose = { yaw: -0.285, pitch: -0.405, roll: -0.105 };

class Instrument extends ThreeComponent {
  render(context) {
    chassis(context);
    const label = (key, text, x, y, height, color = '#182238', z = 0.012) =>
      this.child(Label3D, key, { text, height, color, weight: 700 }).group.position.set(x, y, z);
    const place = (component, x, y, size) => {
      component.group.position.set(x, y, 0.012);
      component.group.scale.setScalar(size);
    };
    let values,
      previous = '';
    return () => {
      const { gain, power, preset, sample, chinese, change } = this.props;
      const signature = [gain, power, preset].join('/');
      if (previous !== signature) {
        values = signals[preset].map((v) => (power ? Math.min(1, v * gain * 1.12) : 0));
        previous = signature;
      }
      const series = this.child(BarSeries3D, 'spectrum', {
        values,
        width: 4.08,
        height: 1.09,
        depth: 0.113,
        gap: 0.27,
        color: 0x65a8ff,
        highlight: sample,
        highlightColor: 0xfcfffc,
      });
      series.group.position.set(-0.52, 0.235, 0.177);
      place(this.child(Knob3D, 'gain', { value: gain, onChange: change.gain }), -2.015, -1.015, 1.455);
      place(this.child(Switch3D, 'power', { checked: power, onChange: change.power }), 0.11, -1.038, 1.36);
      place(
        this.child(Button3D, 'next', { color: ink, label: '▶︎▶︎', onPress: change.next }),
        1.985,
        -1.025,
        1.385
      );
      label('model', 'MX–05', 2.405, 1.25, 0.21);
      label('brand', 'MOTMOT', 2.405, 0.951, 0.135, '#5e6776');
      label('gainLabel', chinese ? '增益' : 'GAIN', -2.015, -1.938, 0.149);
      label('powerLabel', chinese ? '电源' : 'POWER', 0.11, -1.938, 0.149);
      label('keyLabel', chinese ? '切换' : 'NEXT', 1.985, -1.938, 0.149);
      label(
        'signal',
        power ? '0' + (preset + 1) + '  /  ' + names[preset] : 'STANDBY',
        -2.0,
        1.555,
        0.16,
        '#c1daff',
        0.116
      );
      label('value', power ? Math.round(gain * 100) + '%' : 'OFF', 1.275, 1.555, 0.21, '#ffffff', 0.116);
      label(
        'sample',
        power ? 'CH ' + String(sample + 1).padStart(2, '0') : '',
        0.02,
        1.555,
        0.15,
        '#a5caff',
        0.116
      );
    };
  }
}

export const modes = ['X', 'Y', 'XY'];
const mix = ({ point, mode, amount }) => amount * [point.x, point.y, (point.x + point.y) / 2][mode];

class TouchPanel extends ThreeComponent {
  render(context) {
    chassis(context, true);
    function place(node, x, y, scale = 1, z = 0.02) {
      node.group.position.set(x, y, z);
      node.group.scale.setScalar(scale);
    }
    const label = (key, text, x, y, color = '#182238', size = 0.16, z = 0.01) =>
      place(this.child(Label3D, key, { text, height: size, color, weight: 700 }), x, y, 1, z);
    return () => {
      const { point, mode, amount, enabled, change } = this.props;
      const value = enabled ? mix(this.props) : 0;
      place(this.child(Pad3D, 'pad', { value: point, onChange: change.point }), -1.58, -0.53, 1.33);
      place(
        this.child(Segmented3D, 'mode', { options: modes, value: mode, onChange: change.mode }),
        1.34,
        0.14,
        1.2
      );
      place(this.child(Slider3D, 'amount', { value: amount, onChange: change.amount }), 1.34, -1.23, 1.2);
      place(this.child(Indicator3D, 'led', { active: enabled, color: 0x55e6aa }), -2.55, 1.49, 1.4, 0.06);
      place(this.child(Progress3D, 'mix', { value, color: 0x62afff }), 0.37, 1.49, 1.31, 0.06);
      label('status', enabled ? 'LIVE' : 'OFF', -1.88, 1.49, '#ebf5ff', 0.22, 0.06);
      label('meter', Math.round(value * 100) + '%', 2.42, 1.49, '#ebf5ff', 0.22, 0.06);
      label('axes', 'AXIS', 1.34, 0.73);
      label('depth', 'DEPTH   /   ' + Math.round(amount * 100) + '%', 1.34, -0.68);
      label('coords', 'X  ' + point.x.toFixed(2) + '     Y  ' + point.y.toFixed(2), -1.58, -1.99);
    };
  }
}

export class ConsoleStage extends ThreeStage {
  state = {
    ...initial,
    ...pose,
    touch: false,
    point: { x: 0.65, y: 0.82 },
    mode: 2,
    amount: 0.8,
    enabled: true,
  };
  get output() {
    return this.state.enabled ? mix(this.state) : 0;
  }
  change = {
    point: (point) => this.update({ point }, 'pad'),
    mode: (mode) => this.update({ mode }, 'mode'),
    amount: (amount) => this.update({ amount }, 'amount'),
    gain: (value) => this.update({ gain: Math.round(value * 100) / 100 }, 'gain'),
    power: (power) => this.update({ power }, 'power'),
    next: () => this.update({ preset: (this.state.preset + 1) % names.length }, 'next'),
    sample: (sample) => this.update({ sample }, 'spectrum'),
  };
  update(patch, active) {
    void this.setState(patch);
    this.notify?.(active);
  }
  render({ scene, camera, own }) {
    const key = new DirectionalLight(0xfffaf1, 2.3);
    key.position.set(-6, 2, 6);
    const fill = new DirectionalLight(0xe5eeff, 1.65);
    fill.position.set(5, 2, 1);
    scene.add(new HemisphereLight(0xffffff, 0xaabbd6, 1.48), key, fill);
    camera.fov = 26;
    own(bindControls(this, this.canvas));
    return () => {
      const { yaw, pitch, roll, gain, power, preset, sample, chinese } = this.state;
      camera.position.z = Math.max(6.48, 8.12 / camera.aspect) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      const { touch, point, mode, amount, enabled } = this.state;
      const machine = touch
        ? this.child(TouchPanel, 'touch', { point, mode, amount, enabled, change: this.change })
        : this.child(Instrument, 'instrument', {
            gain,
            power,
            preset,
            sample,
            chinese,
            change: this.change,
          });
      machine.group.rotation.set(pitch, yaw, roll, 'YXZ');
      machine.group.position.y = 0.205;
    };
  }
}
