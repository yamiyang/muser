// The phone is itself a retained Muser scene. The website samples its last
// completed frame, even after WebGL discards the drawing buffer.
import { Muser, pickAt } from 'muser';
import { ThreeStage } from '../src/index.ts';
import { buildPhone } from './phone-model.js';
import { WeatherApp } from './phone-app.js';

const width = 490,
  height = 620;
const size = { width: 390, height: 844, pixelRatio: 2, alpha: false };
const initial = { city: 0, time: 3, split: 0, yaw: -0.29, pitch: 0.055, roll: -0.105 };
export function createPhone(en, ratio, notify) {
  const target = document.createElement('canvas');
  const frame = document.createElement('canvas');
  const ctx = frame.getContext('2d');
  const dpr = Math.min(3, Math.max(1.5, Math.ceil(ratio * 10) / 10));
  // Initialize the viewport before probing WebGL. A context opened on a
  // default canvas would keep its 300 x 150 viewport after a resize.
  target.width = frame.width = Math.round(width * dpr);
  target.height = frame.height = Math.round(height * dpr);
  const gl = target.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) return flat(frame, ctx, en, notify);
  let live = true;
  class Device extends ThreeStage {
    state = { ...initial };
    render({ scene, camera, own }) {
      camera.position.z = 19;
      camera.fov = 29.6;
      const act = change;
      const texture = this.panel(WeatherApp, { ...size, key: 'weather' }, () => {
        const { city, time } = this.state;
        return { city, time, en, act };
      });
      texture.anisotropy = 8;
      const { group, screen } = buildPhone(texture, own);
      // The display can leave its housing. The live Muser panel and its
      // picking target stay attached to the same mesh throughout the move.
      scene.add(screen);
      // Lighting on the machined rim and glass is computed in their shaders.
      scene.add(group);
      return () => {
        const { yaw, pitch, roll, split } = this.state;
        group.rotation.set(pitch, yaw - 2.49 * split, roll, 'ZXY');
        group.position.set(1.91 * split, 0, -1.2 * split);
        group.scale.setScalar(1 - 0.18 * split);
        screen.position.set(-1.87 * split, 0, 1.8 * Math.sin(split * Math.PI));
        screen.scale.setScalar(1 - 0.11 * split);
        screen.rotation.set(pitch * (1 - split), yaw * (1 - split), roll * (1 - split), 'ZXY');
      };
    }
    rendered() {
      ctx.clearRect(0, 0, frame.width, frame.height);
      ctx.drawImage(target, 0, 0, frame.width, frame.height);
    }
    updated() {
      this.rendered();
      if (live) notify();
    }
  }
  const device = new Device({ canvas: target, width, height, pixelRatio: dpr, alpha: true });
  const app = new Muser([device]);
  try {
    app.render();
  } catch (error) {
    live = false;
    app.destroy();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    console.warn('Using the 2D weather view', error);
    return flat(frame, ctx, en, notify);
  }
  function change(patch) {
    if (live && !gl.isContextLost()) {
      void device.setState(patch).catch((error) => {
        if (live && !gl.isContextLost()) console.error(error);
      });
    }
  }
  return {
    frame,
    spatial: true,
    weather: device.childMap.weather,
    get state() {
      return device.state;
    },
    change,
    pick(x, y) {
      return device.pickPanel(x * width, y * height);
    },
    destroy() {
      live = false;
      app.destroy();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      frame.width = target.width = 0;
    },
  };
}

// Keep the same interactive app, input mapping and high-resolution artwork
// on browsers where WebGL is unavailable.
function flat(frame, ctx, en, notify) {
  const screen = document.createElement('canvas');
  const weather = new WeatherApp({ ...size, canvas: screen });
  const app = new Muser([weather]);
  const state = { ...initial };
  const props = { en, act: change };
  function change(patch) {
    Object.assign(state, patch);
    app.render({ ...props, city: state.city, time: state.time });
  }
  // Retained panel updates also reach the 2D view between user inputs.
  weather.rendered = weather.updated = () => {
    ctx.setTransform(frame.width / width, 0, 0, frame.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(118.25, 35.7);
    ctx.scale(0.65, 0.65);
    ctx.beginPath();
    ctx.roundRect(-7, -7, 404, 858, 56);
    ctx.fillStyle = '#16171a';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(0, 0, 390, 844, 49);
    ctx.clip();
    ctx.drawImage(screen, 0, 0, 390, 844);
    ctx.fillStyle = '#060609';
    ctx.beginPath();
    ctx.roundRect(156, 16, 78, 22, 11);
    ctx.fill();
    ctx.restore();
    notify();
  };
  change({});
  return {
    frame,
    spatial: false,
    weather,
    state,
    change,
    pick(x, y) {
      return pickAt(weather, (x * width - 118.25) / 0.65, (y * height - 35.7) / 0.65);
    },
    destroy() {
      app.destroy();
      frame.width = screen.width = 0;
    },
  };
}
