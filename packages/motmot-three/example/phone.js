import { mountDevice } from './device.js';
import { buildPhone } from './phone-model.js';
import { WeatherApp } from './phone-app.js';

const phone = {
  width: 490,
  height: 620,
  size: { width: 390, height: 844, pixelRatio: 2, alpha: false },
  initial: { city: 0, time: 3, split: 0, yaw: -0.29, pitch: 0.055, roll: -0.105 },
  Panel: WeatherApp,
  props: ({ city, time }, en, act) => ({ city, time, en, act }),
  build({ scene, camera, own }, texture) {
    camera.position.z = 19;
    camera.fov = 29.6;
    const { group, screen } = buildPhone(texture, own);
    scene.add(screen, group);
    return ({ yaw, pitch, roll, split }) => {
      group.rotation.set(pitch, yaw - 2.49 * split, roll, 'ZXY');
      group.position.set(1.91 * split, 0, -1.2 * split);
      group.scale.setScalar(1 - 0.18 * split);
      screen.position.set(-1.87 * split, 0, 1.8 * Math.sin(split * Math.PI));
      screen.scale.setScalar(1 - 0.11 * split);
      screen.rotation.set(pitch * (1 - split), yaw * (1 - split), roll * (1 - split), 'ZXY');
    };
  },
  paintFlat(ctx, screen) {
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
    return { x: 118.25, y: 35.7, w: 253.5, h: 548.6 };
  },
};
export function createPhone(en, ratio, notify) {
  const device = mountDevice(phone, en, ratio, notify);
  device.weather = device.panel;
  return device;
}
