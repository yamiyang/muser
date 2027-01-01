import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PerspectiveCamera, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, Matrix4 } = require('three');
const { Batches } = require('./dist/batches.js');
const { componentGroup } = require('./dist/groups.js');

// The reference has no previous draw list. Compare every matrix, including
// the order, number and material of surviving meshes, not just draw counts.
function fixture(t) {
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 10;
  const scene = new Scene(),
    group = componentGroup(),
    batches = new Batches();
  const geometry = new PlaneGeometry(0.5, 0.5),
    paint = new MeshBasicMaterial(),
    other = paint.clone();
  scene.add(group);
  const leaves = Array.from({ length: 36 }, (_, i) => {
    const owner = componentGroup(),
      mesh = new Mesh(geometry, paint);
    owner.position.x = (i - 18) * 0.58;
    group.add(owner);
    owner.add(mesh);
    return mesh;
  });
  const renderer = {
    info: { render: { calls: 0, triangles: 0 } },
    render(scene) {
      const draws = [];
      function append(node) {
        if (!node.visible) return;
        if (node.isMesh) {
          if (node.isInstancedMesh) {
            const m = new Matrix4();
            for (let i = 0; i < node.count; i++) {
              node.getMatrixAt(i, m);
              draws.push([node.material.id, ...m.elements]);
            }
            node.instanceMatrix.clearUpdateRanges();
          } else draws.push([node.material.id, ...node.matrixWorld.elements.map(Math.fround)]);
        } else node.children.forEach(append);
      }
      append(scene);
      this.draws = draws;
    },
  };
  function compare(changes) {
    const children = scene.children;
    batches.render(renderer, scene, camera, true, changes);
    const actual = renderer.draws;
    assert.equal(scene.children, children);
    const fresh = new Batches();
    try {
      fresh.render(renderer, scene, camera, true);
      assert.deepEqual(actual, renderer.draws);
    } finally {
      fresh.dispose();
    }
    return batches.stats;
  }
  t.after(() => {
    batches.dispose();
    geometry.dispose();
    paint.dispose();
    other.dispose();
  });
  return { group, camera, leaves, compare, other, geometry, batches, renderer };
}

test('a clipped camera pass repacks in source order and keeps sparse edits addressable', (t) => {
  const { camera, leaves, compare } = fixture(t);
  compare();
  camera.position.x = 0.41;
  compare();
  for (const x of [1.12, -1.57, 2.51, -2.04, 0.09]) {
    camera.position.x = x;
    const frame = compare();
    assert.equal(frame.incremental, true);
    assert.ok(frame.instances >= 13 && frame.instances <= 16);
  }
  const owner = leaves[17].parent;
  owner.position.y = 1;
  assert.equal(compare([owner]).updatedInstances, 1);
  camera.position.x = 10;
  compare();
  camera.position.x = 15;
  assert.equal(compare().instances, 0);
  camera.position.x = 0;
  compare();
});

test('retained camera invalidates on raw edits, bounds, topology and manual matrices', (t) => {
  const { camera, leaves, compare, group, other, geometry } = fixture(t);
  const target = leaves[16];
  compare();
  function move() {
    camera.position.x += 0.007;
    return compare();
  }
  for (const edit of [
    () => group.position.set(0.2, 0.1, 0),
    () => (target.position.y = 2),
    () => (target.rotation.x = 0.2),
    () => (target.material = other),
    () => (target.material = leaves[0].material),
    () => (leaves[0].frustumCulled = false),
    () => leaves[1].layers.set(1),
    () => (target.visible = false),
    () => (target.visible = true),
    () => (geometry.boundingSphere.center.x = 1),
    () => (geometry.boundingSphere.center.x = 0),
    () => group.add(group.children[5]),
    () => {
      target.matrixAutoUpdate = false;
      target.matrix.makeTranslation(0, 1, 0);
    },
    () => {
      target.matrixAutoUpdate = true;
      target.matrixWorldAutoUpdate = false;
      target.matrixWorld.makeTranslation(0, -1, 0);
    },
    () => {
      target.matrixWorldAutoUpdate = true;
      target.position.y = 0;
    },
  ]) {
    move();
    move();
    edit();
    move();
  }
});

test('a failed camera submission invalidates the cached draw list before the retry', (t) => {
  const { batches, renderer, camera, compare, leaves } = fixture(t);
  compare();
  camera.position.x = 0.08;
  compare();
  const render = renderer.render;
  renderer.render = () => {
    throw Error('interrupted camera');
  };
  camera.position.x = 0.14;
  assert.throws(() => compare(), /interrupted camera/);
  renderer.render = render;
  leaves[14].position.x += 0.26;
  assert.equal(compare().incremental, false);
  batches.dispose();
  batches.dispose();
  assert.equal(compare().incremental, false);
});
