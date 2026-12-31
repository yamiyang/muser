import { mountDevice } from './device.js';
import { buildClassic } from './classic-model.js';
import { ClassicApp } from './classic-app.js';

export const classic = {
  width: 720,
  height: 720,
  size: { width: 480, height: 360, pixelRatio: 2, alpha: false },
  initial: { track: 0, playing: false, level: 50, split: 0, yaw: -0.39, pitch: 0.2, roll: 0 },
  Panel: ClassicApp,
  props: ({ track, playing, level }, en, act) => ({ track, playing, level, en, act }),
  build({ scene, camera, own }, texture) {
    camera.position.z = 21;
    camera.fov = 23;
    const { group, screen, lights } = buildClassic(texture, own);
    scene.add(group, screen, ...lights);
    return ({ yaw, pitch, roll, split }) => {
      // Keep the curved mesh and its UVs intact as the glass lifts out.
      const scale = 1 + 0.635 * split;
      const rest = 1 - split;
      group.visible = split < 1;
      group.rotation.set(pitch, yaw, roll, 'ZXY');
      group.position.z = -2.6 * split;
      group.scale.setScalar(1 - 0.56 * split);
      screen.rotation.set(pitch * rest, yaw * rest, roll * rest, 'ZXY');
      screen.scale.setScalar(scale);
      screen.position.set(0, -0.55 * scale * split, 1.68 * (1 - scale) + 0.4 * split + 1.5 * split * rest);
    };
  },
  paintFlat(c, screen, { split }) {
    const box = (x, y, w, h, r, color) => {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x, y, w, h, r);
      c.fill();
    };
    if (split < 1) {
      const plastic = c.createLinearGradient(90, 65, 190, 672);
      plastic.addColorStop(0, '#f6f0dd');
      plastic.addColorStop(0.7, '#e0dccc');
      plastic.addColorStop(1, '#ccc7b5');
      box(114, 599, 492, 70, 13, '#9a9486');
      box(90, 53, 540, 578, 32, '#aaa597');
      box(93, 53, 534, 568, 29, plastic);
      box(119, 87, 482, 370, 34, '#928d80');
      box(121, 92, 478, 363, 32, '#fffaed');
      box(124, 93, 472, 359, 30, '#252628');
      box(364, 529, 197, 12, 6, '#29292a');
      box(574, 533, 5, 5, 3, '#55524d');
      for (let i = 0; i < 3; i++) {
        c.save();
        c.transform(1, 0, -0.29, 1, 149 + i * 12, 534);
        c.fillStyle = '#163fff';
        c.fillRect(0, 0, 9, 26);
        c.restore();
      }
      c.fillStyle = '#47443e';
      c.font = '600 17px sans-serif';
      c.fillText('Motmot Classic', 197, 555);
      box(548, 567, 11, 6, 3, '#32a362');
    }
    const x = 134 - 94 * split,
      y = 103 + 17 * split,
      w = 452 + 188 * split,
      h = w * 0.75;
    c.beginPath();
    c.roundRect(x, y, w, h, 23);
    c.clip();
    c.drawImage(screen, x, y, w, h);
    return { x, y, w, h };
  },
};
export function createClassic(en, ratio, notify, playing = false) {
  const initial = { ...classic.initial, playing };
  return mountDevice({ ...classic, initial }, en, ratio, notify);
}
