import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Element, Mot, useElement } from 'motmot/core';
import { ThreeStage } from '../src/index.ts';

const stage = document.getElementById('stage');
const $ = (id) => document.getElementById(id);
const W = 960,
  H = 560,
  scale = 2;
const orange = '#ff6125',
  ink = '#20211f',
  paper = '#f5f3ec',
  muted = '#a1a39a';
const sans = '-apple-system,BlinkMacSystemFont,Arial,sans-serif';
const mono = 'Menlo,Consolas,monospace';
function label(c, t, x, y, size, fill = paper, face = sans, bold = 500, align = 'left') {
  c.fillStyle = fill;
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.font = bold + ' ' + size + 'px ' + face;
  c.fillText(t, x, y);
}
function rect(c, x, y, w, h, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
function line(c, x, y, u, v, color, width = 1) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.stroke();
}
const controls = [
  { action: 'decrease', x: 659, y: 292, w: 121, h: 82 },
  { action: 'increase', x: 794, y: 292, w: 121, h: 82 },
  { action: 'power', x: 659, y: 401, w: 256, h: 96 },
];
let paints = 0,
  uploads = 0;
// The textured panel contains ordinary Motmot controls. Their events use normal hit testing.
class Control extends Element {
  created() {
    this.addEventListener('click', () => act(this.props.action));
  }
  render() {
    return (b) => {
      const { w, h, action, on, disabled } = this.props;
      const c = b.ctx;
      c.scale(this.PR, this.PR);
      const power = action === 'power',
        active = power && on;
      rect(c, 0, 0, w, h, 15, power ? (active ? orange : paper) : disabled ? '#282a28' : '#393b38');
      if (power) {
        const clr = active ? '#201e1a' : ink;
        c.strokeStyle = clr;
        c.lineWidth = 4;
        c.lineCap = 'round';
        c.beginPath();
        c.arc(49, 49, 14, -0.98, Math.PI + 0.98);
        c.stroke();
        line(c, 49, 30, 49, 46, clr, 4);
        label(c, on ? 'Power off' : 'Power on', 81, h / 2, 28, clr, sans, 600);
      } else {
        const col = disabled ? '#666860' : paper;
        c.lineCap = 'round';
        line(c, w / 2 - 13, h / 2, w / 2 + 13, h / 2, col, 4);
        if (action === 'increase') line(c, w / 2, h / 2 - 13, w / 2, h / 2 + 13, col, 4);
      }
    };
  }
}
class Deck extends Element {
  rendered() {
    paints++;
    $('status').textContent = (this.props.on ? '已开启' : '已关闭') + '，' + this.props.hz + ' 赫兹';
  }
  updated() {
    this.rendered();
  }
  render() {
    return (b) => {
      const { hz, on } = this.props;
      const c = b.ctx;
      c.save();
      c.scale(this.PR, this.PR);
      c.fillStyle = ink;
      c.fillRect(0, 0, W, H);
      for (let i = 0; i < 3; i++) {
        c.fillStyle = on ? orange : muted;
        const x = 43 + i * 14;
        c.beginPath();
        c.moveTo(x, 73);
        c.lineTo(x + 9, 42);
        c.lineTo(x + 19, 42);
        c.lineTo(x + 10, 73);
        c.fill();
      }
      label(c, 'Motmot', 107, 58, 36, paper, sans, 630);
      line(c, 251, 40, 251, 74, '#4c4d47', 2);
      label(c, 'Signal Deck', 279, 59, 27, '#bfbbb1');
      const status = on ? 'ONLINE' : 'STANDBY';
      label(c, status, 915, 58, 21, on ? '#ff8658' : muted, mono, 500, 'right');
      rect(c, on ? 808 : 794, 51, 13, 13, 7, on ? orange : muted);
      line(c, 43, 111, 915, 111, '#444642', 1.5);
      label(c, '01  /  WAVEFORM', 44, 157, 20, muted, mono);
      label(c, 'FREQUENCY', 658, 157, 20, muted, mono);
      label(c, String(hz).padStart(2, '0'), 653, 235, 103, on ? paper : '#83847e', mono, 500);
      label(c, 'Hz', hz >= 100 ? 852 : 795, 255, 37, on ? paper : '#83847e', mono, 400);
      line(c, 619, 145, 619, 497, '#444642', 1.5);
      const x0 = 44,
        x1 = 576,
        y0 = 204,
        y1 = 464;
      rect(c, x0 - 3, y0 - 4, x1 - x0 + 6, y1 - y0 + 8, 8, '#1a1b19');
      for (let x = 0; x <= 20; x++)
        for (let y = 0; y <= 10; y++)
          rect(c, x0 + ((x1 - x0) * x) / 20 - 1, y0 + ((y1 - y0) * y) / 10 - 1, 2, 2, 1, '#52534d');
      for (let i = 0; i <= 4; i++)
        label(
          c,
          i === 4 ? '32 ms' : String(i * 8),
          x0 + ((x1 - x0) * i) / 4,
          494,
          16,
          '#93958c',
          mono,
          400,
          i === 0 ? 'left' : i === 4 ? 'right' : 'center'
        );
      if (on) {
        const freq = hz * 0.032;
        c.lineJoin = 'round';
        for (let k = 0; k < 46; k++) {
          const h = k / 45;
          c.beginPath();
          for (let j = 0; j <= 300; j++) {
            const t = j / 300,
              x = x0 + (x1 - x0) * t;
            const envelope = Math.sin(Math.PI * t) ** 1.7;
            const wave =
              Math.sin(2 * Math.PI * (t * freq - 0.34 * h)) * 0.76 +
              Math.cos(2 * Math.PI * (t * freq * 2 + 0.57 * h)) * 0.24;
            const y = 337 + (h - 0.5) * 34 - 114 * envelope * wave;
            if (!j) c.moveTo(x, y);
            else c.lineTo(x, y);
          }
          c.strokeStyle =
            'hsla(' + (12 + h * 16) + ',100%,' + (44 + 22 * h) + '%,' + (k % 9 === 0 ? 0.98 : 0.68) + ')';
          c.lineWidth = k % 9 === 0 ? 2.4 : 1.2;
          c.stroke();
        }
      } else line(c, x0, 337, x1, 337, '#737770', 2);
      c.restore();
      for (const meta of controls) {
        const { action, x, y, w, h } = meta;
        const disabled = action === 'decrease' ? hz <= 12 : action === 'increase' ? hz >= 120 : false;
        useElement(Control, { key: action, width: w, height: h, alpha: true })({
          action,
          w,
          h,
          on,
          disabled,
        }).paste({ x, y });
      }
    };
  }
}

function act(action) {
  const { on, hz } = device.state;
  const patch =
    action === 'power'
      ? { on: !on }
      : {
          hz: Math.max(12, Math.min(120, hz + (action === 'increase' ? 12 : -12))),
        };
  void device.setState(patch);
}

const initialYaw = () => (stage.clientWidth < 600 ? 0.29 : 0.52);
// The stage writes directly to the visible WebGL canvas. Its one state update
// drives both the perspective camera and the offscreen Motmot controls.
class Device extends ThreeStage {
  state = { yaw: initialYaw(), pitch: 0.235, hz: 72, on: true };
  render({ scene, camera, own }) {
    this.viewer = camera;
    camera.fov = 30;
    camera.near = 0.1;
    camera.far = 180;
    scene.background = new T.Color(0xf5f3ee);
    scene.fog = new T.Fog(0xf5f3ee, 18, 39);
    // Register this child once. Only changes to its inputs require a new texture.
    const texture = this.panel(
      Deck,
      { key: 'display', width: W, height: H, pixelRatio: scale, alpha: false },
      () => ({ hz: this.state.hz, on: this.state.on })
    );
    texture.anisotropy = 8;
    texture.onUpdate = () => uploads++;
    this.screen = buildDevice(scene, texture, own);
    return () => {
      const { yaw, pitch } = this.state;
      const distance = Math.max(17.45, 21.5 / camera.aspect);
      scene.fog.near = distance + 3;
      scene.fog.far = distance + 29;
      const d = distance + Math.max(0, Math.abs(yaw) + pitch - 0.77) * 4.4;
      camera.position.set(
        d * Math.sin(yaw) * Math.cos(pitch),
        d * Math.sin(pitch),
        d * Math.cos(yaw) * Math.cos(pitch) - 0.55
      );
      camera.lookAt(0, -0.43, -0.55);
    };
  }
  rendered() {
    this.report();
  }
  updated() {
    this.report();
  }
  report() {
    $('frames').textContent = this.framesRendered;
    $('paints').textContent = paints;
    $('uploads').textContent = uploads;
  }
}

function buildDevice(scene, texture, own) {
  const mesh = (geometry, material, x, y, z) => {
    const m = new T.Mesh(own(geometry), material);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  const mat = (color, metalness = 0.25, roughness = 0.42) =>
    own(new T.MeshStandardMaterial({ color, metalness, roughness }));
  function box(w, h, d, r, x, y, z, material) {
    return mesh(new RoundedBoxGeometry(w, h, d, 4, r), material, x, y, z);
  }
  const shell = mat(0xbdb9af, 0.38, 0.48),
    black = mat(0x282826, 0.4, 0.4);
  box(10.42, 6.42, 0.86, 0.29, 0, 0, -0.53, shell);
  box(10.34, 6.34, 0.8, 0.21, 0, 0, -1.17, black);
  box(10.3, 6.3, 0.84, 0.2, 0, 0, -1.83, mat(0xd9511e, 0.24, 0.46));
  box(9.96, 5.96, 0.17, 0.085, 0, 0, -0.085, black);
  const screen = mesh(
    new T.PlaneGeometry(9.6, 5.6),
    own(new T.MeshBasicMaterial({ map: texture, toneMapped: false })),
    0,
    0,
    0.006
  );
  for (const sign of [-1, 1]) {
    for (const y of [-2.74, 2.74]) {
      const screw = mesh(new T.CylinderGeometry(0.048, 0.048, 0.01, 16), shell, sign * 4.881, y, 0.002);
      screw.rotation.x = Math.PI / 2;
      box(0.059, 0.012, 0.005, 0.002, sign * 4.881, y, 0.007, black).rotation.z = sign * 0.57;
    }
    for (let i = 0; i < 12; i++) box(0.055, 0.075, 0.37, 0.027, sign * 5.198, 0.63 + i * 0.137, -0.5, black);
    box(0.92, 0.38, 0.8, 0.085, sign * 3.85, -3.28, -0.66, black);
  }
  scene.add(new T.HemisphereLight(0xfffdf8, 0xd8d6cf, 2.2));
  const light = new T.DirectionalLight(0xfff9ed, 2.7);
  light.position.set(-5, 9, 8);
  scene.add(light);
  const edge = new T.DirectionalLight(0xfff7ed, 0.7);
  edge.position.set(7, 2, -2);
  scene.add(edge);
  const grid = new T.GridHelper(160, 128, 0xc8c4ba, 0xc8c4ba);
  grid.position.y = -3.47;
  grid.material.transparent = true;
  grid.material.opacity = 0.44;
  scene.add(own(grid));
  function shadow(w, h, x, z, opacity) {
    const plane = mesh(
      new T.PlaneGeometry(w, h),
      own(
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: { opacity: { value: opacity } },
          vertexShader: `varying vec2 p;
            void main() {
              p = uv * 2. - 1.;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
          fragmentShader: `varying vec2 p;
            uniform float opacity;
            void main() {
              float d = pow(abs(p.x), 4.) + p.y * p.y;
              gl_FragColor = vec4(.15, .12, .08, opacity * exp(-4.*d) * (1.-smoothstep(.72, 1., d)));
            }`,
        })
      ),
      x,
      -3.464,
      z
    );
    plane.rotation.x = -Math.PI / 2;
  }
  shadow(18, 6.9, 0, -0.94, 0.28);
  shadow(14, 3, 0, -0.68, 0.23);
  for (const x of [-3.85, 3.85]) shadow(2.85, 2.5, x, -0.66, 0.47);

  return screen;
}

const output = stage.appendChild(document.createElement('canvas'));
const size = () => ({
  width: stage.clientWidth,
  height: stage.clientHeight,
  pixelRatio: Math.min(2.5, window.devicePixelRatio || 1),
});
const device = new Device({ canvas: output, ...size() });
const app = new Mot([device]);
try {
  app.render();
} catch (error) {
  $('problem').hidden = false;
  throw error;
}
function resize() {
  const { width, height, pixelRatio } = size();
  if (width && height) device.resize(width, height, pixelRatio);
}
function reset() {
  void device.setState({ yaw: initialYaw(), pitch: 0.235 });
}
$('home').onclick = reset;
const observer = new ResizeObserver(resize);
observer.observe(stage);
window.addEventListener('resize', resize);
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  observer.disconnect();
  window.removeEventListener('resize', resize);
  app.destroy();
});
function pick(e) {
  const r = output.getBoundingClientRect();
  const hit = device.pickPanel(
    ((e.clientX - r.left) * device.config.width) / r.width,
    ((e.clientY - r.top) * device.config.height) / r.height,
    device.screen
  );
  return hit?.target instanceof Control ? hit : undefined;
}
let drag;
stage.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  stage.setPointerCapture(e.pointerId);
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    yaw: device.state.yaw,
    elev: device.state.pitch,
    target: pick(e)?.target,
    moving: false,
  };
});
function rotate(x, y) {
  void device.setState({
    yaw: T.MathUtils.clamp(x, -0.94, 0.94),
    pitch: T.MathUtils.clamp(y, 0.035, 0.55),
  });
}
stage.addEventListener('pointermove', (e) => {
  if (!drag) {
    stage.style.cursor = pick(e) ? 'pointer' : 'grab';
    return;
  }
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 4) drag.moving = true;
  if (drag.moving) {
    stage.style.cursor = 'grabbing';
    rotate(drag.yaw - dx * 0.005, drag.elev + dy * 0.004);
  }
});
stage.addEventListener('pointerup', (e) => {
  if (drag?.id !== e.pointerId) return;
  const hit = pick(e);
  if (!drag.moving && hit && hit.target === drag.target) hit.dispatch(new MouseEvent('click'));
  drag = undefined;
  stage.style.cursor = hit ? 'pointer' : 'grab';
});
stage.addEventListener('lostpointercapture', (e) => {
  if (drag?.id === e.pointerId) {
    drag = undefined;
    stage.style.cursor = 'grab';
  }
});
stage.addEventListener('keydown', (e) => {
  const { yaw, pitch: elev } = device.state;
  const actions = {
    ' ': () => act('power'),
    '+': () => act('increase'),
    '=': () => act('increase'),
    '-': () => act('decrease'),
    ArrowLeft: () => rotate(yaw - 0.1, elev),
    ArrowRight: () => rotate(yaw + 0.1, elev),
    ArrowDown: () => rotate(yaw, elev - 0.06),
    ArrowUp: () => rotate(yaw, elev + 0.06),
    Home: reset,
  };
  if (Object.hasOwn(actions, e.key)) {
    e.preventDefault();
    actions[e.key]();
  }
});
if (location.search === '?test') {
  window.probe = () => ({
    frames: device.framesRendered,
    paints,
    uploads,
    yaw: device.state.yaw,
    elev: device.state.pitch,
    hz: device.state.hz,
    on: device.state.on,
    version: device.screen.material.map.version,
    connected: device.childMap.display?.view.parent === device,
    controls: controls.map(({ action, x, y, w, h }) => {
      const v = new T.Vector3(
        (x + w / 2 - W / 2) / 100,
        (H / 2 - y - h / 2) / 100,
        device.screen.position.z
      ).project(device.viewer);
      const r = output.getBoundingClientRect();
      return {
        action,
        x: r.left + ((v.x + 1) * r.width) / 2,
        y: r.top + ((1 - v.y) * r.height) / 2,
      };
    }),
  });
}
