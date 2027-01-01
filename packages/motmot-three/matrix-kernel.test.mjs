import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const {
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} = require('three');
const { Batches } = require('./dist/batches.js');
const { componentGroup } = require('./dist/groups.js');

function setup(t, direct = false) {
  const batches = new Batches();
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 5;
  const material = new MeshBasicMaterial();
  const geometry = new PlaneGeometry(0.08, 0.08).translate(0.5, 0, 0);
  const parent = direct ? scene : componentGroup();
  if (!direct) scene.add(parent);
  const groups = Array.from({ length: 40 }, (_, i) => {
    const group = componentGroup();
    group.position.set((i % 8) * 0.25 - 1, (i >> 3) * 0.25 - 0.5, 0);
    group.add(new Mesh(geometry, material));
    parent.add(group);
    return group;
  });
  const renderer = {
    info: { render: { calls: 0, triangles: 0 } },
    render(scene) {
      const [draw] = scene.children;
      assert.equal(scene.children.length, 1);
      assert(draw.isInstancedMesh);
      this.values = Array.from(draw.instanceMatrix.array.subarray(0, draw.count * 16));
      draw.instanceMatrix.clearUpdateRanges();
    },
  };
  function run(observe) {
    batches.render(renderer, scene, camera, true, groups);
    observe?.();
    const actual = renderer.values;
    const fresh = new Batches();
    try {
      fresh.render(renderer, scene, camera, true);
      assert.deepEqual(actual, renderer.values);
    } finally {
      fresh.dispose();
    }
    return batches.stats;
  }
  t.after(() => {
    batches.dispose();
    material.dispose();
    geometry.dispose();
  });
  run();
  run();
  assert.equal(run().compiledInstances, groups.length);
  return { scene, parent, groups, run, renderer };
}

test('compiled transforms recheck the parent after pivot, root, alias and manual edits', (t) => {
  const { scene, parent, groups, run } = setup(t);
  parent.pivot = new Vector3(0.3, 0.2, 0);
  parent.rotation.z = 0.17;
  assert.equal(run().incremental, false);
  run();
  assert.equal(run().compiledInstances, groups.length);
  parent.matrixWorld.elements[12] += 0.25;
  assert.equal(run().incremental, false);
  run();
  run();
  scene.position.y = 0.4;
  assert.equal(run().incremental, false);
  run();
  assert.equal(run().compiledInstances, groups.length);
  parent.matrixAutoUpdate = false;
  parent.matrix.makeTranslation(0, -0.15, 0);
  parent.matrixWorldNeedsUpdate = true;
  assert.equal(run().incremental, false);
  run();
  assert.equal(run().compiledInstances, groups.length);
});

test('compiled pairs retain matrix identities and match full precision Three products', (t) => {
  const { parent, groups, run } = setup(t);
  parent.rotation.set(0.13, -0.22, 0.11);
  parent.updateMatrix();
  parent.matrixAutoUpdate = false;
  parent.matrix.elements[3] = 0.021;
  parent.matrix.elements[7] = -0.017;
  parent.matrix.elements[11] = 0.04;
  assert.equal(run().incremental, false);
  const outputs = groups.map((g) => [g.matrixWorld.elements, g.children[0].matrixWorld.elements]);
  for (let step = 0; step < 4; step++) {
    for (const [i, g] of groups.entries()) {
      g.rotation.set(0.03 * i, 0.01 * step, 0.07 * (step + i), 'YXZ');
      g.scale.set(1 + i / 100, 0.8, 0.6 + step / 20);
      g.position.z = 0.02 * step;
      const mesh = g.children[0];
      mesh.matrix.makeTranslation(1, 1, 1);
      mesh.matrixWorld.elements.fill(-7);
      g.matrixWorld.elements.fill(-3);
    }
    const frame = run(() => {
      for (const [i, g] of groups.entries()) {
        const mesh = g.children[0];
        const local = new Matrix4().compose(g.position, g.quaternion, g.scale);
        const world = new Matrix4().multiplyMatrices(parent.matrixWorld, local);
        assert.equal(g.matrixWorld.elements, outputs[i][0]);
        assert.equal(mesh.matrixWorld.elements, outputs[i][1]);
        assert.deepEqual(g.matrix.elements, local.elements);
        assert.deepEqual(g.matrixWorld.elements, world.elements);
        assert.deepEqual(mesh.matrixWorld.elements, world.elements);
        assert.deepEqual(mesh.matrix.elements, new Matrix4().elements);
        assert.equal(g.matrixWorldNeedsUpdate, false);
        assert.equal(mesh.matrixWorldNeedsUpdate, false);
      }
    });
    assert.equal(frame.fusedInstances, groups.length);
  }
});

test('compiled output bindings revalidate aliases, pivots, overrides and manual matrices', (t) => {
  const { groups, run } = setup(t);
  const g = groups.at(-1);
  const mesh = g.children[0];
  const old = mesh.matrixWorld.elements;
  const copy = old.slice();
  const check = (expected) => {
    const frame = run();
    assert.equal(frame.compiledInstances, groups.length);
    assert.equal(frame.fusedInstances, expected);
  };
  const partial = groups.length - 1;
  mesh.matrixWorld.elements = old.slice();
  g.rotation.z = 0.4;
  check(partial);
  assert.deepEqual(old, copy);
  check(groups.length);
  mesh.matrixWorld.elements = g.matrixWorld.elements;
  check(partial);
  check(partial);
  mesh.matrixWorld.elements = old;
  check(partial);
  check(groups.length);
  g.pivot = new Vector3(0.2, 0, 0);
  check(partial);
  g.pivot = null;
  mesh.scale.y = 0.9;
  check(partial);
  mesh.scale.y = 1;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeTranslation(0.05, 0.05, 0);
  check(partial);
  mesh.matrixAutoUpdate = true;
  g.matrixAutoUpdate = false;
  g.matrix.makeTranslation(0.04, 0, 0);
  check(partial);
  g.matrixAutoUpdate = true;
  let calls = 0;
  g.matrixWorld.multiplyMatrices = function (a, b) {
    calls++;
    Matrix4.prototype.multiplyMatrices.call(this, a, b);
    this.elements[12] -= 0.05;
    return this;
  };
  check(partial);
  assert.equal(calls, 2);
  delete g.matrixWorld.multiplyMatrices;
  check(groups.length);
});

test('a previously identity mesh respects matrix method overrides while the run is active', (t) => {
  const { groups, run } = setup(t);
  const mesh = groups.at(-1).children[0];
  mesh.matrix.compose = function () {
    return this.makeTranslation(0.1, -0.1, 0);
  };
  assert.equal(run().updatedInstances, 1);
  assert.equal(mesh.matrix.elements[12], 0.1);
  delete mesh.matrix.compose;
  mesh.matrixWorld.multiplyMatrices = function (a, b) {
    Matrix4.prototype.multiplyMatrices.call(this, a, b);
    this.elements[12] -= 0.1;
    return this;
  };
  assert.equal(run().updatedInstances, 1);
  assert.equal(mesh.matrixWorld.elements[12], groups.at(-1).position.x - 0.1);
  delete mesh.matrixWorld.multiplyMatrices;
  assert.equal(run().updatedInstances, 1);
  assert.equal(mesh.matrixWorld.elements[12], groups.at(-1).position.x);
});

test('covered center bounds still apply the homogeneous divide to off-origin geometry', (t) => {
  const { groups, run, renderer } = setup(t);
  const mesh = groups.at(-1).children[0];
  mesh.matrixWorldAutoUpdate = false;
  // Without the divide the center stays in the old box. Its projected
  // x coordinate now exceeds the right clipping plane.
  mesh.matrixWorld.elements[15] = 0.1;
  assert.equal(run().incremental, false);
  assert.equal(renderer.values.length, (groups.length - 1) * 16);
  mesh.matrixWorldAutoUpdate = true;
  run();
  assert.equal(renderer.values.length, groups.length * 16);
});

// Compare the exact bytes sent to each GPU draw, not just the number of
// dirty leaves. The fake GPU retains its buffer across frames, including
// when a late guard rejects the edits staged for an earlier batch.
function directFixture(t, mixed) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 12;
  const geometry = new PlaneGeometry(0.1, 0.1);
  const materials = Array.from({ length: mixed ? 2 : 1 }, () => new MeshBasicMaterial());
  const parents = Array.from({ length: 8 }, () => componentGroup());
  scene.add(...parents);
  const groups = Array.from({ length: 256 }, (_, i) => {
    const group = componentGroup();
    const mesh = new Mesh(geometry, materials[i % materials.length]);
    group.add(mesh);
    group.position.set((i % 16) * 0.3 - 2.25, (i >> 4) * 0.3 - 2.25, 0);
    parents[i >> 5].add(group);
    return group;
  });
  const batches = new Batches();
  const gpu = new WeakMap();
  const renderer = {
    info: { render: { calls: 0, triangles: 0 } },
    render(scene) {
      this.ranges = [];
      this.draws = scene.children.map((mesh) => {
        const a = mesh.instanceMatrix;
        const old = gpu.get(a);
        const bytes = old ?? a.array.slice();
        if (old)
          for (const { start, count } of a.updateRanges)
            bytes.set(a.array.subarray(start, start + count), start);
        gpu.set(a, bytes);
        this.ranges.push(a.updateRanges.map(({ start, count }) => [start / 16, count / 16]));
        a.clearUpdateRanges();
        return [mesh.material.id, bytes.slice(0, mesh.count * 16)];
      });
    },
  };
  function draw(changes) {
    batches.render(renderer, scene, camera, true, changes);
    const { draws, ranges } = renderer;
    const reference = new Batches();
    try {
      reference.render(renderer, scene, camera, true);
      assert.deepEqual(draws, renderer.draws);
    } finally {
      reference.dispose();
    }
    return { ...batches.stats, ranges };
  }
  t.after(() => {
    batches.dispose();
    geometry.dispose();
    for (const m of materials) m.dispose();
  });
  draw();
  return { groups, draw, materials };
}

test('first dense update, reverse and scattered queues write fixed instance addresses', (t) => {
  const { groups, draw } = directFixture(t, false);
  for (const [i, g] of groups.entries()) g.rotation.z = 0.0001 * (i + 1);
  const first = draw(groups);
  assert.equal(first.compiledInstances, groups.length);
  assert.equal(first.fusedInstances, groups.length);
  assert.equal(first.directInstances, groups.length);
  assert.deepEqual(first.ranges, [[[0, 256]]]);
  for (const list of [groups.slice().reverse(), groups.map((_, i) => groups[(i * 71) % groups.length])]) {
    for (const g of list) g.rotation.z += 0.1;
    const frame = draw(list);
    assert.equal(frame.incremental, true);
    assert.equal(frame.directInstances, list.length);
    assert.equal(frame.compiledInstances, 0);
    assert.equal(frame.fusedInstances, 0);
    assert.deepEqual(frame.ranges, [[[0, 256]]]);
  }
  const firstOnly = groups[0];
  firstOnly.rotation.z = 0;
  const sparse = draw([firstOnly]);
  assert.equal(sparse.directInstances, 1);
  assert.deepEqual(sparse.ranges, [[[0, 1]]]);
  assert.deepEqual(draw(groups).ranges, [[]]);
});

test('independent addresses survive mixed batches and abandon all partial writes after a late edit', (t) => {
  const { groups, draw, materials } = directFixture(t, true);
  const permutation = groups.map((_, i) => (i * 71) % groups.length);
  const chosen = permutation.filter((i) => (i >= 8 && i < 76) || (i >= 134 && i < 218));
  const changes = chosen.map((i) => groups[i]);
  for (const g of changes) g.position.z += 0.15;
  const frame = draw(changes);
  assert.equal(frame.incremental, true);
  assert.equal(frame.directInstances, changes.length);
  assert.equal(frame.compiledInstances, 0);
  assert.equal(frame.updatedInstances, changes.length);
  assert.deepEqual(frame.ranges, [
    [
      [4, 34],
      [67, 42],
    ],
    [
      [4, 34],
      [67, 42],
    ],
  ]);
  for (const g of changes) g.rotation.z += 0.2;
  const last = changes.at(-1).children[0];
  const original = last.material;
  last.material = materials.find((m) => m !== original);
  const rebound = draw(changes);
  assert.equal(rebound.incremental, false);
  assert.equal(rebound.compiledInstances, 0);
  assert.equal(rebound.directInstances, 0);
  last.material = original;
  assert.equal(draw([changes.at(-1)]).incremental, false);
  assert.equal(draw(changes).updatedInstances, 0);
  for (const g of changes) g.rotation.z += 0.01;
  assert.equal(draw(changes).directInstances, changes.length);
});

test('a late matrix callback cannot publish a partial fused run', (t) => {
  const { groups, draw } = directFixture(t, false);
  assert.equal(draw(groups).fusedInstances, groups.length);
  const last = groups.at(-1).children[0];
  for (const g of groups) g.rotation.y = 0.4;
  last.matrixWorld.copy = function () {
    throw new Error('last identity mesh');
  };
  assert.throws(() => draw(groups), /last identity mesh/);
  delete last.matrixWorld.copy;
  for (const g of groups) g.rotation.y = 0;
  const recovered = draw(groups);
  assert.equal(recovered.incremental, false);
  assert.equal(recovered.fusedInstances, 0);
  assert.equal(recovered.updatedInstances, 0);
  assert.deepEqual(recovered.ranges, [[]]);
  assert.equal(draw(groups).fusedInstances, groups.length);
});

test('direct scene children match native products for signed zero, rotation and an edited scene', (t) => {
  const { scene, groups, run } = setup(t, true);
  for (const [index, group] of groups.entries()) {
    group.position.z = -0;
    group.rotation.set(-0, index * 0.015, -index * 0.008, 'YXZ');
    group.scale.setScalar(0.6);
  }
  function compare() {
    for (const group of groups) {
      const expected = new Matrix4().multiplyMatrices(scene.matrixWorld, group.matrix);
      assert.deepEqual(group.matrixWorld.elements, expected.elements);
      assert.deepEqual(group.children[0].matrixWorld.elements, expected.elements);
    }
  }
  assert.equal(run(compare).fusedInstances, groups.length);
  scene.position.x = 0.2;
  run(compare);
  assert.equal(run(compare).fusedInstances, groups.length);
  scene.position.x = -0;
  run(compare);
  run(compare);
  scene.position.x = 0;
  run(compare);
});

test('an ordered subrange closes only changed spans and drops them if a later guard rejects', (t) => {
  const { groups, draw } = directFixture(t, false);
  const range = groups.slice(32, 224);
  const intervals = [
    [32, 1],
    [35, 2],
    [39, 1],
    [44, 53],
    [100, 66],
    [181, 1],
    [201, 23],
  ];
  for (const [start, length] of intervals) {
    for (let i = start; i < start + length; i++) groups[i].position.z = 0.25;
  }
  const initial = draw(range);
  assert.equal(initial.compiledInstances, range.length);
  assert.deepEqual(initial.ranges, [intervals]);
  assert.equal(
    initial.updatedInstances,
    intervals.reduce((total, [, n]) => total + n, 0)
  );
  assert.deepEqual(draw(range).ranges, [[]]);

  // Close many disjoint intervals before a native callback rejects the last row.
  for (let i = 0; i < range.length; i += 2) range[i].rotation.x = 0.5;
  const end = range.at(-1).children[0];
  end.matrixWorld.copy = () => {
    throw Error('rejected after staged spans');
  };
  assert.throws(() => draw(range), /rejected after staged spans/);
  delete end.matrixWorld.copy;
  for (let i = 0; i < range.length; i += 2) range[i].rotation.x = 0;
  assert.deepEqual(draw(range).ranges, [[]]);
  assert.equal(draw(range).compiledInstances, range.length);
  for (let i = 0; i < range.length; i += 2) range[i].rotation.x = 0.5;
  const fragmented = draw(range);
  assert.equal(fragmented.updatedInstances, range.length / 2);
  assert.deepEqual(fragmented.ranges, [Array.from({ length: range.length / 2 }, (_, i) => [32 + 2 * i, 1])]);
});
