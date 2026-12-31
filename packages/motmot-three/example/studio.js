import { Mot, Element } from 'motmot/core';
import { DirectionalLight, HemisphereLight, Vector3 } from 'three';
import { ThreeStage } from '../src/index.ts';
import { Sampler } from './studio-model.js';

const width = 900,
  height = 720;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const names = ['SINE', 'TRIANGLE', 'SAW', 'PULSE'];
const initial = { front: false, exploded: false, wave: 0, level: 74, step: 3, pitch: 37, decay: 62 };
const pose = { tilt: -0.5675, yaw: -0.417, roll: -0.512 };
const facing = { tilt: 0, yaw: 0, roll: 0 };
const exploded = { tilt: -0.87, yaw: -0.38, roll: -0.54 };

function sample(wave, x) {
  const u = x - Math.floor(x);
  if (wave === 0) return Math.sin(u * Math.PI * 2);
  if (wave === 1) return Math.abs(4 * u - 2) - 1;
  if (wave === 2) return 2 * u - 1;
  return u < 0.5 ? 1 : -1;
}

// Only signal changes invalidate the scope. The stage can move or separate
// while retaining this panel and its texture.
class Oscilloscope extends Element {
  render() {
    return ({ ctx: c }) => {
      const { wave, level, pitch, decay, step, phase } = this.props;
      const sky = c.createLinearGradient(0, 0, 138, 405);
      sky.addColorStop(0, '#212630');
      sky.addColorStop(0.68, '#0a101a');
      sky.addColorStop(1, '#070910');
      c.fillStyle = sky;
      c.fillRect(0, 0, 1050, 410);
      c.fillStyle = '#415367';
      for (let i = 0; i < 41; i++) for (let j = 0; j < 11; j++) c.fillRect(50 + i * 21.2, 108 + j * 21, 3, 3);
      c.fillStyle = '#536786';
      c.fillRect(50, 213, 849, 2);
      c.font = 'bold 46px monospace';
      c.fillStyle = '#ffffff';
      c.fillText(names[wave], 48, 65);
      c.font = 'bold 36px monospace';
      c.fillStyle = '#9baec5';
      c.fillText('STEP ' + String(step).padStart(2, '0'), 460, 64);
      c.fillStyle = '#b6efff';
      c.fillText('LEVEL ' + String(level).padStart(3, '0'), 799, 64);
      for (let i = 0; i < 16; i++) {
        c.fillStyle = i + 1 === step ? '#69eaff' : '#344258';
        c.fillRect(50 + i * 60, 355, 49, 11);
        c.fillStyle = 16 - i <= level * 0.16 ? '#96e3ff' : '#243142';
        c.fillRect(945, 105 + 14 * i, 47, 9);
      }
      c.lineJoin = 'round';
      for (let j = 6; j >= 0; j--) {
        c.beginPath();
        for (let i = 0; i <= 848; i += 2) {
          const u = i / 848;
          const gain = level * 1.3 * (1 - (u * (100 - decay)) / 125) * (1 - j * 0.042);
          const y = gain * sample(wave, (1.5 + pitch / 19) * u + phase + step * 0.175 - j * 0.022);
          c.lineTo(50 + i, 214 - y);
        }
        c.strokeStyle = j ? 'rgba(35,111,255,' + (7 - j) * 0.115 + ')' : '#bdffff';
        c.shadowColor = '#36a0ff';
        c.shadowBlur = j ? 0 : 12;
        c.lineWidth = j ? 5 : 8;
        c.stroke();
      }
      c.shadowBlur = 0;
      const reflection = c.createLinearGradient(0, 0, 1040, 350);
      reflection.addColorStop(0, '#a7cfff20');
      reflection.addColorStop(0.37, '#afceff09');
      reflection.addColorStop(0.371, '#a3d1ff00');
      reflection.addColorStop(0.88, '#adccff00');
      reflection.addColorStop(1, '#98b0fa12');
      c.fillStyle = reflection;
      c.fillRect(0, 0, 1050, 410);
    };
  }
}

// Bound three silhouettes (base, lid, raised controls) against the frustum.
// A diagonal drag can otherwise hide the corners, particularly when split.
function fit(group, camera, spread) {
  const sy = Math.tan((camera.fov * Math.PI) / 360) * 0.96;
  const sx = camera.aspect * sy;
  const distance = camera.position.z;
  const corner = new Vector3();
  let scale = 1 - 0.08 * spread;
  function layer(w, h, depth) {
    for (let i = 0; i < 4; i++) {
      const { x, y, z } = corner.set(i & 1 ? w : -w, i & 2 ? h : -h, depth).applyQuaternion(group.quaternion);
      scale = Math.min(
        scale,
        (distance * sx) / Math.max(1, Math.abs(x) + sx * z),
        (distance * sy - Math.sign(y) * group.position.y) / Math.max(1, Math.abs(y) + sy * z)
      );
    }
  }
  layer(5.4, 3.3, -0.55 - 1.1 * spread);
  layer(5.4, 3.3, 0.404 + 0.51 * spread);
  layer(4.95, 2.77, 1.35 + 1.3 * spread);
  group.scale.setScalar(scale);
}

export function createStudio(en, ratio, notify = () => {}) {
  const target = document.createElement('canvas');
  const frame = document.createElement('canvas');
  const ctx = frame.getContext('2d');
  const dpr = clamp(ratio || 1, 1.25, 2);
  target.width = frame.width = Math.round(width * dpr);
  target.height = frame.height = Math.round(height * dpr);
  const gl = target.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) return;
  frame.setAttribute('aria-label', en ? 'MS–16 wave sampler' : 'MS–16 波形采样器');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let live = true;
  class Studio extends ThreeStage {
    render({ scene, camera }) {
      camera.position.z = 33;
      camera.fov = 18.45;
      const display = this.panel(
        Oscilloscope,
        { key: 'scope', width: 1050, height: 410, pixelRatio: 1 },
        () => {
          const { wave, level, pitch, decay, step, phase } = this.props;
          return { wave, level, pitch, decay, step, phase };
        }
      );
      display.anisotropy = 8;
      const light = (x, y, z, color, intensity) => {
        const source = new DirectionalLight(color, intensity);
        source.position.set(x, y, z);
        scene.add(source);
      };
      scene.add(new HemisphereLight(0xfffdf8, 0xc5d2ef, 1.245));
      light(-5, 6, 7, 0xfffbf6, 2.57);
      light(4, 3, -2, 0xf2f7ff, 1.79);
      light(0, -3, 4, 0xe1e9ff, 0.305);
      return () => {
        const { tilt, yaw, roll, spread, level, pitch, decay, step, pressed, pressure } = this.props;
        const machine = this.child(Sampler, 'sampler', {
          display,
          spread,
          level,
          pitch,
          decay,
          step,
          pressed,
          pressure,
        });
        machine.group.rotation.set(tilt, yaw, roll, 'ZXY');
        machine.group.position.y = 0.29;
        fit(machine.group, camera, spread);
      };
    }
    rendered() {
      ctx.clearRect(0, 0, frame.width, frame.height);
      ctx.drawImage(target, 0, 0);
    }
    updated() {
      this.rendered();
      if (live) notify();
    }
  }
  const device = new Studio({ canvas: target, width, height, pixelRatio: dpr, alpha: true });
  const app = new Mot([device]);
  const state = { ...initial };
  const view = { ...pose, spread: 0 };
  const goal = { ...view };
  let gesture,
    request,
    lastTime,
    struck = -Infinity,
    released = -Infinity,
    pressed = 0;

  function schedule() {
    if (live && request === undefined) request = requestAnimationFrame(animate);
  }
  function animate(time) {
    request = undefined;
    if (!live || gl.isContextLost()) return;
    const stepMs = lastTime ? Math.min(time - lastTime, 44) : 16;
    lastTime = time;
    const alpha = reduced ? 1 : 1 - Math.exp(-stepMs / (gesture ? 29 : 75));
    for (const key of Object.keys(goal)) {
      view[key] += (goal[key] - view[key]) * alpha;
      if (Math.abs(goal[key] - view[key]) < 0.0008) view[key] = goal[key];
      else schedule();
    }
    const elapsed = Math.max(0, time - struck);
    const travel = reduced ? 0 : Math.max(0, 1 - elapsed / 540);
    const held = typeof gesture?.control === 'number';
    const release = reduced || !pressed ? 0 : clamp(1 - (time - released) / 150, 0, 1);
    const pressure = held ? 1 : release * release;
    if (travel || (!held && pressure)) schedule();
    app.render({ ...state, ...view, pressed, pressure, phase: -travel * travel });
    if (request === undefined) lastTime = undefined;
  }
  function releaseGesture() {
    if (typeof gesture?.control === 'number') released = performance.now();
    gesture = undefined;
  }
  function action(name) {
    if (!live) return;
    releaseGesture();
    if (name === 'reset') {
      Object.assign(state, initial);
      Object.assign(goal, pose, { spread: 0 });
      pressed = 0;
      struck = -Infinity;
    } else if (name === 'view') {
      state.front = !state.front;
      state.exploded = false;
      Object.assign(goal, state.front ? facing : pose, { spread: 0 });
    } else if (name === 'explode') {
      state.exploded = !state.exploded;
      state.front = false;
      Object.assign(goal, state.exploded ? exploded : pose, { spread: Number(state.exploded) });
    } else if (name === 'wave') {
      state.wave = (state.wave + 1) % names.length;
      struck = performance.now();
      pressed = 0;
    } else return;
    schedule();
  }
  function pick(x, y) {
    let mesh = device.pickObject(x * width, y * height)?.mesh;
    while (mesh) {
      if (mesh.userData.control) return mesh.userData.control;
      mesh = mesh.parent;
    }
    return 'orbit';
  }
  function pointer(type, x, y) {
    if (!live) return '';
    if (type === 'cancel') {
      releaseGesture();
      schedule();
      return '';
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return '';
    if (type === 'down') releaseGesture();
    const control = gesture?.control ?? pick(x, y);
    if (type === 'down') {
      gesture = { control, x, y, ...goal, value: state[control] };
      if (typeof control === 'number') {
        state.step = pressed = control;
        struck = performance.now();
        schedule();
      }
    } else if (type === 'move' && gesture) {
      if (control === 'orbit') {
        goal.yaw = clamp(gesture.yaw + (x - gesture.x) * 3, -1.05, 1.05);
        goal.tilt = clamp(gesture.tilt - (y - gesture.y) * 2.4, -1.18, 0.58);
        state.front = false;
        schedule();
      } else if (typeof control === 'string' && control !== 'wave') {
        // Horizontal drags work on touchscreens that reserve vertical pans for scrolling.
        const delta = x - gesture.x + gesture.y - y;
        state[control] = clamp(Math.round(gesture.value + delta * 220), 0, 100);
        schedule();
      }
    } else if (type === 'up' && gesture) {
      releaseGesture();
      if (control === 'wave' && pick(x, y) === 'wave') action('wave');
      schedule();
    }
    if (control === 'orbit') return gesture ? 'grabbing' : 'grab';
    if (typeof control === 'number' || control === 'wave') return 'pointer';
    return 'ns-resize';
  }
  function destroy() {
    if (!live) return;
    live = false;
    if (request !== undefined) cancelAnimationFrame(request);
    target.removeEventListener('webglcontextrestored', schedule);
    app.destroy();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    frame.width = target.width = 0;
  }
  try {
    app.render({ ...state, ...view, pressed: 0, pressure: 0, phase: 0 });
  } catch (error) {
    destroy();
    console.warn('MS–16 could not initialize WebGL', error);
    return;
  }
  target.addEventListener('webglcontextrestored', schedule);
  return {
    frame,
    pointer,
    action,
    destroy,
    get state() {
      return { ...state };
    },
  };
}
