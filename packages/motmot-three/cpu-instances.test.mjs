import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';
import * as THREE from 'three';
import { lower } from './compiler/index.mjs';

// The CPU path ends at WebGLRenderer.render. Capture exactly what the renderer
// receives, before the temporary draw list is restored or a later update runs.
class Capture {
  info = { render: { calls: 0, triangles: 0 } };
  constructor({ canvas }) {
    this.domElement = canvas;
  }
  getContext() {
    return { isContextLost: () => false };
  }
  getDrawingBufferSize(size) {
    return size.set(this.domElement.width, this.domElement.height);
  }
  setViewport() {}
  dispose() {}
  render(scene) {
    const matrices = [];
    for (const object of scene.children) {
      assert.ok(object.isInstancedMesh);
      const attr = object.instanceMatrix;
      for (let i = 0; i < object.count; i++) matrices.push(attr.array.slice(i * 16, i * 16 + 16));
      attr.clearUpdateRanges();
    }
    this.domElement.matrices = matrices;
  }
}

let load;
before(async () => {
  const resolveDir = fileURLToPath(new URL('.', import.meta.url));
  const { contents, programs } = await lower(
    resolveDir + 'tiles.js',
    `
    import { mot } from './src/index.ts';
    import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
    export { Mot } from 'motmot/core';
    const plane = () => new PlaneGeometry(0.1, 0.1);
    const ink = () => new MeshBasicMaterial();
    const Tile = mot('three', ({ signal, group, shared, expose, onMount, onCleanup }) => {
      const angle = signal(0);
      const tilt = signal(0);
      const events = [];
      expose({ angle, tilt, events });
      onMount(() => {
        events.push('mount');
        return () => events.push('stop');
      });
      onCleanup(() => events.push('cleanup'));
      group.add(new Mesh(shared(plane), shared(ink)));
      return ({ offset, sign }) => {
        group.position.set(offset, 0, 0);
        group.rotation.set(0, tilt.value, sign * angle.value, 'YXZ');
      };
    });
    const Row = mot('three', ({ child, signal, group, expose }) => {
      const keys = signal(Array.from({ length: 8 }, (_, i) => 'k' + i));
      expose({ keys });
      return ({ index }) => {
        group.position.y = (index - 3.5) / 3;
        keys.value.forEach((key, i) => child(Tile, key, { offset: (i - 3.5) / 3, sign: i % 2 ? -1 : 1 }));
      };
    });
    export const Board = mot('scene', ({ child }) => () => {
      for (let index = 0; index < 8; index++) child(Row, 'r' + index, { index });
    });
    const Gauge = mot('three', ({ signal, group, shared, expose }) => {
      const angle = signal(0);
      expose({ angle });
      group.add(new Mesh(shared(plane), shared(ink)));
      return ({ offset }) => {
        group.position.set(offset, -0.5, 0);
        group.rotation.set(angle.value / 2, 0, 0, 'XYZ');
      };
    });
    const Custom = mot('three', ({ signal, group, shared, expose }) => {
      const angle = signal(0);
      const seen = [];
      expose({ angle, seen });
      group.add(new Mesh(shared(plane), shared(ink)));
      return () => {
        seen.push(angle.value);
        group.rotation.y = -angle.value;
      };
    });
    const Variable = mot('three', ({ signal, group, expose, shared }) => {
      const angle = signal(0);
      expose({ angle });
      group.add(new Mesh(shared(plane), shared(ink)));
      return ({ __offsetForInstanceTest: x, data: point }) => {
        group.position.set(x, point.y, 0);
        group.rotation.z = angle.value;
      };
    });
    export const Optional = mot('scene', ({ child, expose }) => {
      let reads = 0;
      const data = { get y() { reads++; return 0.2; } };
      expose({ reads: () => reads });
      return () => {
        for (let i = 0; i < 64; i++) child(Variable, 'v' + i,
          i === 12 ? { data } : { data, __offsetForInstanceTest: i === 3 ? -0 : 0.1 });
      };
    });
    export const Mixed = mot('scene', ({ child }) => () => {
      for (let i = 0; i < 40; i++) {
        const offset = (i - 19.5) / 16;
        child(Tile, 't' + i, { offset, sign: -1 });
        if (i === 19) child(Custom, 'custom', {});
        child(Gauge, 'g' + i, { offset });
      }
    });
  `
  );
  assert.deepEqual(programs, ['Tile', 'Gauge', 'Variable']);
  const { outputFiles } = await build({
    stdin: { contents, resolveDir },
    external: ['three'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  });
  load = compileFunction(outputFiles[0].text, [
    'module',
    'require',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'reportError',
  ]);
});

function open(t, name) {
  const module = {};
  const errors = [];
  const three = { ...THREE, WebGLRenderer: Capture };
  load(
    module,
    (id) => {
      assert.equal(id, 'three');
      return three;
    },
    setImmediate,
    clearImmediate,
    (error) => errors.push(error)
  );
  const { Mot, [name]: Scene } = module.exports;
  const canvas = Object.assign(new EventTarget(), { width: 128, height: 128 });
  const stage = Scene({ canvas, width: 128, height: 128, pixelRatio: 1 });
  const app = new Mot([stage]);
  t.after(() => {
    app.destroy();
    assert.deepEqual(errors, []);
  });
  app.render();
  return { app, stage, canvas, errors };
}

function mount(t) {
  const { app, stage, canvas, errors } = open(t, 'Board');
  const rows = Object.values(stage.childMap);
  const tiles = () => rows.flatMap((row) => row.api.keys.value.map((key) => row.childMap[key]));
  function write(t) {
    tiles().forEach(({ api }, i) => (api.angle.value = t + i / 128));
  }
  function step(t) {
    write(t);
    app.flush();
  }
  step(1);
  step(2);
  step(3);
  return { stage, app, canvas, rows, tiles, write, step, errors };
}

test('repeated child definitions use the same CPU template across distinct parents', (t) => {
  const { stage, canvas } = mount(t);
  assert.equal(stage.stats.cpuInstances, 64);
  assert.equal(canvas.matrices.length, 64);
});

test('reordered keys retain local state and lifecycle across repeated parents and recycled slots', async (t) => {
  const { app, rows, step, stage, tiles } = mount(t);
  const original = tiles();
  assert.equal(new Set(original.map(({ api }) => api.angle)).size, 64);
  const { keys } = rows[2].api;
  const victim = rows[2].childMap.k1;
  const peer = rows[3].childMap.k1;
  victim.api.tilt.value = 0.5;
  keys.value = [...keys.value].reverse();
  app.flush();
  assert.equal(rows[2].childMap.k1, victim);
  assert.equal(victim.group.rotation.z, 3 + 17 / 128);
  assert.equal(victim.group.rotation.y, 0.5);
  assert.equal(peer.group.rotation.y, 0);
  for (const tile of original) assert.deepEqual(tile.api.events, ['mount']);
  step(4);
  assert.equal(victim.group.rotation.z, 4 + 22 / 128);
  victim.api.angle.value = 9;
  keys.value = keys.value.filter((key) => key !== 'k1');
  app.flush();
  assert.ok(victim.disposed && !victim.group.parent);
  assert.deepEqual(victim.api.events, ['mount', 'stop', 'cleanup']);
  step(5);
  keys.value = [...keys.value, 'k1'];
  app.flush();
  const fresh = rows[2].childMap.k1;
  assert.notEqual(fresh, victim);
  assert.equal(fresh.api.tilt.value, 0);
  assert.equal(fresh.api.angle.value, 0);
  assert.deepEqual(fresh.api.events, ['mount']);
  const frames = stage.framesRendered;
  victim.api.angle.value = 11;
  app.flush();
  assert.equal(stage.framesRendered, frames);
  step(6);
  assert.equal(fresh.group.rotation.z, -(6 + 23 / 128));
  assert.equal(peer.group.rotation.z, -(6 + 25 / 128));
  fresh.api.angle.value = 42;
  const pending = stage.whenRendered();
  app.destroy();
  app.destroy();
  await pending;
  assert.equal(stage.framesRendered, frames + 1);
  for (const tile of [...original, fresh]) assert.deepEqual(tile.api.events, ['mount', 'stop', 'cleanup']);
});

test('interleaved templates preserve first notification order across a custom row and duplicate writes', (t) => {
  const { app, stage } = open(t, 'Mixed');
  const entries = Object.entries(stage.childMap);
  const seen = [];
  for (const [key, { group }] of entries) {
    const rotation = group.rotation;
    const change = rotation._onChangeCallback;
    rotation._onChange(() => {
      seen.push(key);
      change.call(rotation);
    });
  }
  const custom = stage.childMap.custom;
  const expected = [0];
  function step(base, order) {
    seen.length = 0;
    order.forEach(([, { api }], i) => (api.angle.value = base + i / 128));
    custom.api.angle.value = base + 1;
    order[2][1].api.angle.value = base + 2;
    expected.push(base + 1);
    app.flush();
    assert.deepEqual(
      seen,
      order.map(([key]) => key)
    );
    assert.deepEqual(custom.api.seen, expected);
    assert.equal(custom.group.rotation.y, -(base + 1));
    order.forEach(([key, { group }], i) => {
      const angle = i === 2 ? base + 2 : base + i / 128;
      if (key[0] === 't') assert.equal(group.rotation.z, -angle);
      if (key[0] === 'g') assert.equal(group.rotation.x, angle / 2);
    });
  }
  step(1, entries);
  step(2, entries);
  step(3, entries);
  const forward = stage.stats.cpuInstances;
  const reversed = [...entries].reverse();
  step(4, reversed);
  step(5, reversed);
  step(6, reversed);
  assert.equal(forward, 80);
  assert.equal(stage.stats.cpuInstances, 80);
  const untouched = entries[0][1];
  const prior = untouched.group.matrixWorld.clone();
  const revision = untouched.view.revision;
  step(7, entries.slice(20, 61));
  assert.equal(untouched.view.revision, revision);
  assert.ok(untouched.group.matrixWorld.equals(prior));
  step(8, entries);
  assert.equal(stage.stats.cpuInstances, 80);
});

test('a late native exception aborts submission, then a nonidentity mesh rejoins with current matrices', async (t) => {
  const { stage, app, tiles, canvas, write, step, errors } = mount(t);
  const last = tiles().at(-1);
  const group = last.group;
  const mesh = group.children[0];
  const { rotation, quaternion, matrix, matrixWorld } = group;
  const world = mesh.matrixWorld.elements;
  const change = rotation._onChangeCallback;
  const fault = Error('last instance');
  const before = canvas.matrices;
  let count = 0;
  rotation._onChange(() => {
    change.call(rotation);
    count++;
    throw fault;
  });
  write(4);
  const completion = stage.whenRendered();
  assert.throws(
    () => app.flush(),
    (error) => error === fault
  );
  await assert.rejects(completion, (error) => error === fault);
  assert.equal(count, 1);
  assert.equal(canvas.matrices, before);
  assert.deepEqual(errors.splice(0), [fault]);
  rotation._onChange(change);
  const retry = stage.invalidate();
  app.flush();
  await retry;
  function verify(t, y) {
    const source = new THREE.Object3D();
    source.position.set(3.5 / 3, 0, 0);
    source.rotation.set(0, 0, -(t + 63 / 128), 'YXZ');
    source.updateMatrix();
    const expected = new THREE.Matrix4().makeTranslation(0, 3.5 / 3, 0).multiply(source.matrix);
    assert.equal(group.rotation, rotation);
    assert.equal(group.quaternion, quaternion);
    assert.equal(group.matrix, matrix);
    assert.equal(group.matrixWorld, matrixWorld);
    assert.equal(mesh.matrixWorld.elements, world);
    assert.ok(rotation.equals(source.rotation) && quaternion.equals(source.quaternion));
    assert.ok(matrix.equals(source.matrix) && matrixWorld.equals(expected));
    expected.multiply(new THREE.Matrix4().makeTranslation(0, y, 0));
    assert.deepEqual(world, expected.elements);
    assert.deepEqual(canvas.matrices.at(-1), Float32Array.from(world));
  }
  verify(4, 0);
  step(5);
  step(6);
  mesh.position.y = 0.125;
  step(7);
  verify(7, 0.125);
  mesh.position.y = 0;
  step(8);
  step(9);
  verify(9, 0);
});

test('one absent prop falls back in place and nested accessors remain live', (t) => {
  let x = 0.25;
  let reads = 0;
  Object.defineProperty(Object.prototype, '__offsetForInstanceTest', {
    configurable: true,
    get() {
      reads++;
      return x;
    },
  });
  try {
    const { stage, app } = open(t, 'Optional');
    const nodes = Object.values(stage.childMap);
    for (let k = 1; k <= 3; k++) {
      x = k / 8;
      for (const node of nodes) node.api.angle.value = k;
      app.flush();
      assert.equal(stage.stats.cpuInstances, 63);
      assert.equal(nodes[12].group.position.x, x);
      assert.equal(nodes[3].group.position.x, -0);
      assert.equal(stage.api.reads(), (k + 1) * 64);
      assert.equal(reads, k + 1);
    }
  } finally {
    delete Object.prototype.__offsetForInstanceTest;
  }
});
