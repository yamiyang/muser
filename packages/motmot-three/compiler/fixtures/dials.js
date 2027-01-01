import { mot } from 'motmot-three';
import { Mot } from 'motmot/core';
import { BoxGeometry, MeshBasicMaterial, Mesh } from 'three';
const shape = () => new BoxGeometry(0.3, 0.3, 0.3);
const material = () => new MeshBasicMaterial();
function pose(group, x, angle) {
  group.position.x = x;
  group.rotation.z = angle;
}
const Dial = mot('three', ({ group, signal, expose, shared }) => {
  const angle = signal(0);
  group.add(new Mesh(shared(shape), shared(material)));
  expose({ angle, group });
  return ({ x }) => pose(group, x, angle.value);
});
const Dials = mot('scene', ({ child, camera }) => {
  camera.position.z = 8;
  return () => {
    for (let i = 0; i < 48; i++) child(Dial, String(i), { x: (i - 24) * 0.14 });
  };
});
const root = Dials({ canvas: document.createElement('canvas'), width: 300, height: 150, pixelRatio: 1 });
const app = new Mot([root]);
app.render();
const parts = Object.values(root.childMap).map((node) => node.api);
for (const [i, part] of parts.entries()) part.angle.value = 0.1 + i;
app.flush();
window.packed = {
  ...root.stats,
  synchronized: parts.every(
    ({ group, angle }, i) => group.rotation.z === 0.1 + i && angle.value === group.rotation.z
  ),
};
app.destroy();
