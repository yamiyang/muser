import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Match the CommonJS renderer's constructors and inspect the matrices just
// before submission. The browser scene tests also compare the full RGBA frame.
const require = createRequire(import.meta.url);
const { BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture } = require('three');
const { Batches } = require('./dist/batches.js');
const { componentGroup } = require('./dist/groups.js');

function fixture(t) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 200);
  camera.position.z = 4 / Math.tan(Math.PI / 8);
  const geometry = new BoxGeometry(0.4, 0.5, 0.3);
  const material = new MeshStandardMaterial();
  const batches = new Batches();
  function append(position, angle) {
    const group = componentGroup();
    group.position.set((position % 8) - 3.5, Math.floor(position / 8) - 3.5, 0);
    group.rotation.z = angle;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    scene.add(group);
    return group;
  }
  const owners = Array.from({ length: 64 }, (_, i) => append(i, 0));
  const renderer = {
    getCurrentViewport: (target) => target.set(0, 0, 800, 600),
    info: { render: { calls: 1, triangles: 64 * 12 } },
    render(visible) {
      assert.equal(visible.children.length, 1);
      const batch = visible.children[0];
      const attr = batch.instanceMatrix;
      this.matrices = Array.from({ length: batch.count }, (_, i) =>
        Array.from(attr.array.slice(16 * i, 16 * (i + 1)))
      );
      this.ranges = attr.updateRanges.slice();
      attr.clearUpdateRanges();
    },
  };
  function draw(changed) {
    const children = scene.children.slice();
    batches.render(renderer, scene, camera, true, changed);
    assert.deepEqual(
      scene.children.map((node) => node.id),
      children.map((node) => node.id)
    );
    return batches.stats.updatedInstances;
  }
  function matches(physical) {
    assert.deepEqual(
      renderer.matrices,
      physical.map((node) => node.children[0].matrixWorld.elements.map(Math.fround))
    );
  }
  function replace(i, angle) {
    const old = owners[i];
    scene.remove(old);
    owners[i] = append(i, angle);
    assert.equal(old.parent, null);
    return owners[i];
  }
  t.after(() => {
    batches.dispose();
    material.dispose();
    geometry.dispose();
  });
  draw();
  return { scene, owners, geometry, material, camera, renderer, replace, draw, matches };
}

test('scattered replacements preserve stationary GPU slots and later independent updates', (t) => {
  const { owners, renderer, replace, draw, matches } = fixture(t);
  const first = replace(2, 0.2);
  replace(24, 0.6);
  replace(3, 0.8);
  assert.equal(draw(), 3);
  assert.deepEqual(renderer.ranges, [
    { start: 32, count: 32 },
    { start: 24 * 16, count: 16 },
  ]);
  matches(owners);
  for (let i = 4; i < 9; i++) replace(i, i * 0.1);
  assert.equal(draw(), 5);
  assert.deepEqual(renderer.ranges, [{ start: 64, count: 80 }]);
  matches(owners);
  first.rotation.x = 0.13;
  assert.equal(draw([first]), 1);
  assert.deepEqual(renderer.ranges, [{ start: 32, count: 16 }]);
  matches(owners);
});

test('a permutation can span multiple runs without uploading unchanged matrices', (t) => {
  const { owners, renderer, scene, draw, matches } = fixture(t);
  // Consecutive runs can wrap at the last slot, or start after a gap.
  scene.children.splice(
    0,
    64,
    ...owners.slice(40),
    ...owners.slice(0, 20),
    ...owners.slice(20, 40).reverse()
  );
  assert.equal(draw(), 0);
  assert.deepEqual(renderer.ranges, []);
  matches(owners);
  // The proof checks every column, including a change in the last one only.
  owners[19].scale.z = 1.01;
  owners[20].scale.y = 1.01;
  owners[63].scale.x = 1.01;
  assert.equal(draw(), 3);
  assert.deepEqual(renderer.ranges, [
    { start: 19 * 16, count: 32 },
    { start: 63 * 16, count: 16 },
  ]);
  matches(owners);
  assert.equal(draw(), 0);
  assert.deepEqual(renderer.ranges, []);
});

test('a duplicate at the end of a run invalidates prior clean and dirty hints', (t) => {
  const { owners, renderer, scene, replace, draw, matches } = fixture(t);
  const moved = replace(0, 0.13);
  assert.equal(draw(), 1);
  matches(owners);
  owners[1].rotation.x = 0.25;
  moved.position.copy(owners[62].position);
  assert.equal(draw(), 64);
  assert.deepEqual(renderer.ranges, [{ start: 0, count: 64 * 16 }]);
  matches(scene.children);
  assert.equal(draw(), 0);
  assert.deepEqual(renderer.ranges, []);
  matches(scene.children);
});

test('revalidate order when projected separation or safe vertex bounds no longer hold', (t) => {
  const cases = [
    ({ owners }) => owners[2].position.copy(owners[3].position),
    ({ owners }) => owners[0].scale.setScalar(4),
    ({ geometry }) => geometry.scale(4, 4, 4),
    ({ material }) => (material.wireframe = true),
    ({ material }) => (material.displacementMap = new Texture()),
    ({ renderer }) => (renderer.getCurrentViewport = (target) => target.set(0, 0, 32, 64)),
    ({ camera }) => camera.setViewOffset(1024, 1024, 20, 10, 256, 256),
    ({ camera }) => {
      camera.fov = 0.0001;
      camera.updateProjectionMatrix();
    },
    ({ camera }) => {
      camera.position.set(9, 0, 0);
      camera.lookAt(0, 0, 0);
    },
    ({ camera }) => {
      camera.near = 9.6;
      camera.updateProjectionMatrix();
    },
  ];
  for (const invalidate of cases) {
    const f = fixture(t);
    const first = f.replace(0, 0.7);
    assert.equal(f.draw(), 1);
    f.matches(f.owners);
    invalidate(f);
    f.draw([first]);
    f.matches(f.scene.children);
  }
});

test('coplanar overlapping candidates keep draw order, even with stale user bounds', (t) => {
  const { scene, geometry, replace, draw, matches } = fixture(t);
  geometry.computeBoundingSphere();
  const bounds = geometry.boundingSphere.clone();
  geometry.scale(5, 5, 1);
  geometry.boundingSphere.copy(bounds);
  replace(0, 0.6);
  draw();
  matches(scene.children);
});

test('a compiled sequence abandons staged writes if the last mesh changes its identity', (t) => {
  const { owners, draw, matches, renderer, geometry, material } = fixture(t);
  const turn = (tick) => owners.forEach((node, i) => (node.rotation.x = ((i + 1) * tick) / 1000));
  turn(1);
  draw(owners);
  turn(2);
  draw(owners);
  matches(owners);
  const end = owners.at(-1);
  end.remove(end.children[0]);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.position.x = -0.04;
  end.add(mesh);
  turn(3);
  assert.equal(draw(owners), 64);
  matches(owners);
  assert.deepEqual(renderer.ranges, [{ start: 0, count: 1024 }]);
  draw(owners);
  // The same endpoints do not prove that all intermediate items match.
  const shuffled = owners.slice();
  [shuffled[2], shuffled[40]] = [shuffled[40], shuffled[2]];
  turn(4);
  assert.equal(draw(shuffled), 64);
  matches(owners);
  assert.equal(draw(owners), 0);
  matches(owners);
});

test('transparent sources keep their order and fall back on a callback or a shared material edit', (t) => {
  const { owners, draw, renderer, material } = fixture(t);
  material.transparent = true;
  material.depthWrite = false;
  const original = renderer.render;
  renderer.render = (scene) => {
    assert.deepEqual(
      scene.children.map((mesh) => mesh.id),
      owners.map((group) => group.children[0].id)
    );
  };
  draw();
  draw([owners[0]]);
  const last = owners.at(-1);
  last.position.z = 0.5;
  draw([last]);
  assert.equal(last.children[0].matrixWorld.elements[14], 0.5);
  last.children[0].onBeforeRender = () => {};
  draw([last]);
  delete last.children[0].onBeforeRender;
  material.transparent = false;
  material.depthWrite = true;
  renderer.render = original;
  draw([owners[0]]);
  assert.equal(renderer.matrices.at(-1)[14], 0.5);
});

test('changing a Three prototype after compilation invalidates the identity shortcut', (t) => {
  const { owners, draw } = fixture(t);
  draw(owners);
  draw(owners);
  const original = Mesh.prototype.updateMatrixWorld;
  const saved = Object.getOwnPropertyDescriptor(Mesh.prototype, 'updateMatrixWorld');
  const visits = new Set();
  try {
    Mesh.prototype.updateMatrixWorld = function (force) {
      visits.add(this);
      return original.call(this, force);
    };
    draw(owners);
    assert.equal(visits.size, owners.length);
    for (const owner of owners) assert(visits.has(owner.children[0]));
  } finally {
    if (saved) Object.defineProperty(Mesh.prototype, 'updateMatrixWorld', saved);
    else delete Mesh.prototype.updateMatrixWorld;
  }
});

test('prefix removal preserves the hierarchy at each hook, native events and custom removal', () => {
  const { ThreeComponent } = require('./dist/components.js');
  const parent = new Scene();
  const events = [];
  class Item extends ThreeComponent {
    destroyed() {
      assert.equal(this.group.parent, parent);
      assert.equal(parent.children[0], this.group);
      events.push('hook ' + parent.children.length);
    }
  }
  const items = Array.from({ length: 64 }, () => new Item());
  const children = parent.children;
  for (const part of items) parent.add(part.group);
  for (let i = 0; i < 12; i++) {
    items[i].destroy();
    assert.equal(items[i].group.parent, null);
    assert.equal(parent.children, children);
    assert.equal(children[0], items[i + 1].group);
  }
  assert.deepEqual(
    events,
    Array.from({ length: 12 }, (_, i) => 'hook ' + (64 - i))
  );
  events.length = 0;
  items[12].group.addEventListener('removed', function () {
    assert.equal(this.parent, null);
    events.push('removed');
  });
  items[12].destroy();
  const remove = parent.remove;
  parent.remove = function (obj) {
    events.push('custom');
    return remove.call(this, obj);
  };
  items[13].destroy();
  delete parent.remove;
  parent.addEventListener('childremoved', ({ child }) => {
    assert.equal(child.parent, null);
    events.push('childremoved ' + children.length);
  });
  items[14].destroy();
  assert.deepEqual(events, ['hook 52', 'removed', 'hook 51', 'custom', 'hook 50', 'childremoved 49']);
  for (const item of items.slice(15)) item.destroy();
  assert.equal(parent.children.length, 0);
});
