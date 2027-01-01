import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';
import * as THREE from 'three';
import { lower } from './compiler/index.mjs';

// Replace only WebGLRenderer. Keep actual Three transforms, raycasting, scene
// membership and resource events. Observe the submitted draw list without
// traversing the source groups, which could itself materialize the leaves.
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
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    scene.traverseVisible((mesh) => {
      if (!mesh.isMesh) return;
      if (!mesh.isInstancedMesh) {
        matrices.push(Float32Array.from(mesh.matrixWorld.elements));
        return;
      }
      const attr = mesh.instanceMatrix;
      for (let i = 0; i < mesh.count; i++) matrices.push(attr.array.slice(i * 16, i * 16 + 16));
      attr.clearUpdateRanges();
    });
    // Physical slot order may change when a native mesh joins a batch.
    this.domElement.matrices = matrices.sort((a, b) => a[13] - b[13] || a[12] - b[12]);
  }
}

const source = `
  import { mot, ThreeComponent } from './src/index.ts';
  import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
  export { Mot } from 'motmot/core';
  export const released = [];
  const plane = () => {
    const geometry = new PlaneGeometry(0.15, 0.15);
    geometry.addEventListener('dispose', () => released.push('plane'));
    return geometry;
  };
  const ink = () => {
    const material = new MeshBasicMaterial();
    material.addEventListener('dispose', () => released.push('ink'));
    return material;
  };
  const Wheel = mot('three', ({ signal, group, shared, expose, onMount, onCleanup }) => {
    const angle = signal(0);
    const events = [];
    expose({ angle, events });
    onMount(() => {
      events.push('mount');
      return () => events.push('stop');
    });
    onCleanup(() => events.push('cleanup'));
    group.add(new Mesh(shared(plane), shared(ink)));
    return ({ offset }) => {
      group.position.set(offset, 0, 0);
      group.rotation.z = angle.value;
    };
  });
  const Custom = mot('three', ({ signal, group, shared, expose }) => {
    const angle = signal(0);
    const mesh = new Mesh(shared(plane), shared(ink));
    group.add(mesh);
    expose({ angle, mesh });
    return ({ offset }) => {
      group.position.set(offset, 0, 0);
      mesh.rotation.z = angle.value;
    };
  });
  class External extends ThreeComponent {
    initialChildren = this.group.children;
    render({ group, shared }) {
      group.add(new Mesh(shared(plane), shared(ink)));
      return () => {};
    }
  }
  const setup = ({ group, signal, child, expose }) => {
    const visits = [];
    if (initial === 'observe') {
      group.addEventListener('childadded', ({ child }) => {
        visits.push({ child, array: child.children, size: child.children.length });
      });
    }
    const keys = signal(Array.from({ length: 8 }, (_, i) => 'w' + i));
    const custom = signal(false);
    expose({ keys, custom, visits });
    return ({ y }) => {
      group.position.y = y;
      keys.value.forEach((key, i) => {
        const Type = custom.value && key === 'w2' ? Custom : Wheel;
        child(Type, key, { offset: (i - 3.5) / 3 });
      });
    };
  };
  const Car = mot('three', setup);
  const Prototype = mot('three', setup, { instance: true });
  let initial = 'child';
  export function choose(mode) { initial = mode; }
  export const Fleet = mot('scene', ({ child, expose, signal }) => {
    const mode = signal(initial);
    expose({ mode });
    return () => {
      for (let i = 0; i < 8; i++) {
        const key = 'c' + i, props = { y: (i - 3.5) / 3 };
        if (mode.value === 'external') child(External, key, props, { instance: true });
        else if (mode.value === 'child' || mode.value === 'observe') child(Car, key, props, { instance: true });
        else if (mode.value === 'disabled' || mode.value === 'abort') child(Prototype, key, props, { instance: false });
        else child(mode.value === 'definition' ? Prototype : Car, key, props);
      }
      if (mode.value === 'abort') throw Error('aborted mode switch');
    };
  });
`;

let load;
before(async () => {
  const resolveDir = fileURLToPath(new URL('.', import.meta.url));
  const { contents, programs } = await lower(resolveDir + 'explicit.js', source);
  assert.ok(programs.includes('Wheel'));
  const { outputFiles } = await build({
    stdin: { contents, resolveDir },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['three'],
  });
  load = compileFunction(outputFiles[0].text, [
    'module',
    'require',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'reportError',
  ]);
});

function mount(t, mode = 'child') {
  const module = {};
  const errors = [];
  load(
    module,
    (id) => {
      assert.equal(id, 'three');
      return { ...THREE, WebGLRenderer: Capture };
    },
    setImmediate,
    clearImmediate,
    (error) => errors.push(error)
  );
  const { Mot, Fleet, released, choose } = module.exports;
  choose(mode);
  const canvas = Object.assign(new EventTarget(), { width: 128, height: 128 });
  const stage = Fleet({ canvas, width: 128, height: 128, pixelRatio: 1 });
  const app = new Mot([stage]);
  t.after(() => {
    app.destroy();
    assert.deepEqual(errors, []);
  });
  app.render();
  const cars = Object.values(stage.childMap);
  const wheels = () => cars.flatMap((car) => car.api.keys.value.map((key) => car.childMap[key]));
  function write(time) {
    wheels().forEach(({ api }, i) => (api.angle.value = time + i / 128));
  }
  function step(time) {
    write(time);
    app.flush();
  }
  if (mode !== 'external') {
    step(1);
    step(2);
  }
  return { app, stage, cars, wheels, canvas, write, step, released, errors };
}

function expected(i, angle) {
  const source = new THREE.Object3D();
  source.position.x = ((i % 8) - 3.5) / 3;
  source.rotation.z = angle;
  source.updateMatrix();
  return new THREE.Matrix4().makeTranslation(0, (Math.floor(i / 8) - 3.5) / 3, 0).multiply(source.matrix);
}

for (const mode of ['child', 'definition', 'ordinary']) {
  test(mode + ' declaration preserves nested owner transforms for dense and sparse updates', (t) => {
    const { app, stage, canvas, wheels } = mount(t, mode);
    assert.equal(canvas.matrices.length, 64);
    assert.equal(stage.stats.virtualInstances, mode === 'ordinary' ? 0 : 64);
    const before = canvas.matrices;
    for (let i = 0; i < 64; i++)
      assert.deepEqual(before[i], Float32Array.from(expected(i, 2 + i / 128).elements));
    wheels()[17].api.angle.value = 0.625;
    app.flush();
    const after = before.slice();
    after[17] = Float32Array.from(expected(17, 0.625).elements);
    assert.deepEqual(canvas.matrices, after);
  });
}

test('disabling a definition materializes descendants in place and preserves all keyed owners', (t) => {
  const { app, stage, canvas, step, wheels } = mount(t, 'definition');
  const before = wheels();
  assert.equal(stage.stats.virtualInstances, 64);
  stage.api.mode.value = 'disabled';
  app.flush();
  assert.equal(stage.stats.virtualInstances, 0);
  const mesh = before[3].group.children[0];
  stage.api.mode.value = 'definition';
  app.flush();
  step(3);
  for (const [i, node] of wheels().entries()) {
    assert.equal(node, before[i]);
    assert.deepEqual(node.api.events, ['mount']);
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 3 + i / 128).elements));
  }
  assert.equal(mesh, before[3].group.children[0]);
});

test('native access materializes a single mesh and keeps its aliases live across later updates', (t) => {
  const { stage, step, canvas, wheels } = mount(t);
  const wheel = wheels()[12];
  const group = wheel.group;
  const mesh = group.children[0];
  assert.ok(group.isGroup && mesh.isMesh && mesh.parent === group);
  assert.ok(mesh.matrixWorld.equals(expected(12, 2 + 12 / 128)));
  const rotation = group.rotation;
  const world = mesh.matrixWorld.elements;
  step(3);
  assert.equal(stage.stats.virtualInstances, 63);
  assert.equal(group, wheel.group);
  assert.equal(mesh, group.children[0]);
  assert.equal(group.rotation, rotation);
  assert.equal(rotation.z, 3 + 12 / 128);
  assert.equal(mesh.matrixWorld.elements, world);
  assert.deepEqual(world, expected(12, rotation.z).elements);
  mesh.position.z = 0.125;
  step(4);
  assert.deepEqual(
    world,
    expected(12, rotation.z).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.125)).elements
  );
  assert.deepEqual(canvas.matrices[12], Float32Array.from(world));
  assert.deepEqual(wheel.api.events, ['mount']);
});

test('shared material transparency exits batching and restores opaque rendering without duplicate owners', (t) => {
  const { stage, wheels, canvas, step } = mount(t);
  const nodes = wheels();
  const mesh = nodes[11].group.children[0];
  mesh.material.transparent = true;
  step(4);
  assert.equal(stage.stats.instances, 0);
  assert.equal(stage.stats.virtualInstances, 0);
  assert.equal(canvas.matrices.length, nodes.length);
  for (let i = 0; i < nodes.length; i++)
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 4 + i / 128).elements));
  mesh.material.transparent = false;
  step(5);
  assert.equal(stage.stats.instances, nodes.length);
  assert.equal(mesh, nodes[11].group.children[0]);
  assert.equal(canvas.matrices.length, nodes.length);
  for (const [i, node] of wheels().entries()) {
    assert.equal(node, nodes[i]);
    assert.deepEqual(node.api.events, ['mount']);
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 5 + i / 128).elements));
  }
});

test('a class child keeps constructor-time aliases when its parent requests instances', (t) => {
  const { app, cars } = mount(t, 'external');
  const first = cars[0];
  assert.equal(first.initialChildren.length, 1);
  assert.equal(first.initialChildren, first.group.children);
  app.destroy();
  assert.equal(first.initialChildren.length, 0);
});

test('a group retained by its parent delivers childremoved on disposal without an earlier leaf read', (t) => {
  const { app, cars } = mount(t);
  const group = cars[1].group.children[0];
  const removed = [];
  group.addEventListener('childremoved', ({ child }) => removed.push(child));
  app.destroy();
  assert.equal(removed.length, 1);
  assert.ok(removed[0].isMesh);
  assert.equal(removed[0].parent, null);
});

test('an early childadded observer retains the real children array through setup and cleanup', (t) => {
  const { app, cars, stage, step } = mount(t, 'observe');
  const { visits } = cars[0].api;
  assert.equal(visits.length, 8);
  const { child, array, size } = visits[2];
  assert.equal(size, 0);
  assert.equal(stage.stats.virtualInstances, 0);
  assert.equal(child.children, array);
  const mesh = array[0];
  assert.ok(mesh.isMesh && mesh.parent === child);
  step(3);
  assert.ok(mesh.matrixWorld.equals(expected(2, 3 + 2 / 128)));
  app.destroy();
  assert.equal(array.length, 0);
  assert.equal(mesh.parent, null);
});

test('native parent traversal neither replays childadded nor duplicates meshes on ordinary rendering', (t) => {
  const { app, stage, cars, canvas, step } = mount(t);
  const group = cars[5].group.children[2];
  let events = 0;
  group.addEventListener('childadded', () => events++);
  const array = group.children;
  assert.equal(array.length, 1);
  const mesh = array[0];
  assert.ok(mesh.isMesh && mesh.parent === group);
  assert.ok(mesh.matrixWorld.equals(expected(42, 2 + 42 / 128)));
  assert.equal(events, 0);
  stage.batching = false;
  step(3);
  assert.equal(canvas.matrices.length, 64);
  for (let i = 0; i < 64; i++)
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 3 + i / 128).elements));
  stage.batching = true;
  step(4);
  assert.equal(canvas.matrices.length, 64);
  assert.equal(group.children, array);
  assert.equal(array[0], mesh);
  assert.equal(events, 0);
  app.destroy();
  assert.equal(mesh.parent, null);
});

test('picking before native access resolves the correct key and rejects a retired mesh', (t) => {
  const { app, stage, cars, wheels } = mount(t);
  const center = expected(19, 0).elements;
  const factor = 64 / (5 * Math.tan(Math.PI / 8));
  const x = 64 + center[12] * factor,
    y = 64 - center[13] * factor;
  const hit = stage.pickObject(x, y);
  assert.ok(hit);
  assert.equal(hit.component, wheels()[19]);
  assert.equal(hit.mesh, hit.component.group.children[0]);
  wheels()[19].api.angle.value = 1;
  app.flush();
  assert.equal(stage.stats.virtualInstances, 63);
  cars[2].api.keys.value = ['w0', 'w1', 'w2'];
  app.flush();
  assert.equal(stage.pickObject(x, y, hit.mesh), undefined);
  assert.equal(stage.pickObject(x, y), undefined);
});

test('keys retain independent state on reorder and release shared resources exactly once', async (t) => {
  const { app, stage, cars, wheels, canvas, step, released } = mount(t);
  const original = wheels();
  const retiring = original[10];
  const peer = original[18];
  assert.equal(new Set(original.map((node) => node.api.angle)).size, 64);
  const { keys } = cars[1].api;
  retiring.api.angle.value = 0.625;
  keys.value = [...keys.value].reverse();
  app.flush();
  assert.equal(wheels()[13], retiring);
  assert.equal(retiring.api.angle.value, 0.625);
  assert.deepEqual(canvas.matrices[13], Float32Array.from(expected(13, 0.625).elements));
  assert.equal(peer.api.angle.value, 2 + 18 / 128);
  retiring.api.angle.value = 10;
  keys.value = keys.value.filter((key) => key !== 'w2');
  app.flush();
  assert.equal(retiring.disposed, true);
  assert.deepEqual(retiring.api.events, ['mount', 'stop', 'cleanup']);
  assert.deepEqual(peer.api.events, ['mount']);
  assert.deepEqual(released, []);
  keys.value = [...keys.value, 'w2'];
  app.flush();
  const fresh = cars[1].childMap.w2;
  assert.notEqual(fresh, retiring);
  assert.equal(fresh.api.angle.value, 0);
  const count = stage.framesRendered;
  retiring.api.angle.value = 5;
  app.flush();
  assert.equal(stage.framesRendered, count);
  step(4);
  fresh.api.angle.value = 123;
  const pending = stage.whenRendered();
  app.destroy();
  app.destroy();
  await pending;
  for (const node of [...original, fresh]) assert.deepEqual(node.api.events, ['mount', 'stop', 'cleanup']);
  assert.deepEqual(released.sort(), ['ink', 'plane']);
});

test('an incompatible replacement gets its own native mesh without disturbing siblings', (t) => {
  const { app, cars, canvas, wheels, step } = mount(t);
  const old = wheels()[26],
    peer = wheels()[27];
  cars[3].api.custom.value = true;
  app.flush();
  const custom = wheels()[26];
  assert.notEqual(old, custom);
  assert.ok(old.disposed && custom.api.mesh.isMesh);
  assert.equal(wheels()[27], peer);
  step(5);
  assert.equal(custom.api.mesh.rotation.z, 5 + 26 / 128);
  assert.deepEqual(canvas.matrices[26], Float32Array.from(expected(26, 5 + 26 / 128).elements));
  cars[3].api.custom.value = false;
  app.flush();
  assert.ok(custom.disposed && !custom.api.mesh.parent);
  assert.equal(wheels()[26].api.angle.value, 0);
  assert.equal(wheels()[27], peer);
  assert.deepEqual(peer.api.events, ['mount']);
});

test('a late getter failure cannot submit a partial virtual frame or poison a retry', async (t) => {
  const { stage, app, wheels, canvas, write, step, errors } = mount(t);
  const last = wheels().at(-1).api.angle;
  const original = Object.getOwnPropertyDescriptor(last, 'value');
  const failure = Error('last row');
  const prior = canvas.matrices;
  write(6);
  Object.defineProperty(last, 'value', {
    ...original,
    get() {
      throw failure;
    },
  });
  const pending = stage.whenRendered();
  assert.throws(
    () => app.flush(),
    (error) => error === failure
  );
  await assert.rejects(pending, (error) => error === failure);
  assert.deepEqual(errors.splice(0), [failure]);
  assert.equal(canvas.matrices, prior);
  Object.defineProperty(last, 'value', original);
  const retry = stage.invalidate();
  app.flush();
  await retry;
  for (let i = 0; i < 64; i++)
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 6 + i / 128).elements));
  step(7);
  assert.deepEqual(canvas.matrices[63], Float32Array.from(expected(63, 7 + 63 / 128).elements));
});

test('a failed opt-out leaves the entire previous instance policy intact', async (t) => {
  const { app, stage, wheels, step, errors } = mount(t, 'definition');
  const before = wheels();
  stage.api.mode.value = 'abort';
  const pending = stage.whenRendered();
  assert.throws(() => app.flush(), /aborted mode switch/);
  await assert.rejects(pending, /aborted mode switch/);
  assert.equal(errors.splice(0).length, 1);
  stage.api.mode.value = 'definition';
  app.flush();
  step(2);
  assert.equal(stage.stats.virtualInstances, 64);
  for (const [i, node] of wheels().entries()) {
    assert.equal(node, before[i]);
    assert.deepEqual(node.api.events, ['mount']);
  }
});

test('a native mesh hook installed after mount invalidates the retained virtual batch', (t) => {
  const { stage, canvas, step, wheels } = mount(t);
  const owners = wheels();
  assert.equal(stage.stats.virtualInstances, 64);
  const proto = THREE.Mesh.prototype;
  const old = Object.getOwnPropertyDescriptor(proto, 'onBeforeRender');
  try {
    const hook = () => {};
    Object.defineProperty(proto, 'onBeforeRender', { value: hook, configurable: true });
    step(3);
    assert.equal(stage.stats.virtualInstances, 0);
    assert.equal(stage.stats.instances, 0);
    assert.equal(canvas.matrices.length, 64);
    assert.equal(owners[30].group.children[0].onBeforeRender, hook);
  } finally {
    if (old) Object.defineProperty(proto, 'onBeforeRender', old);
    else delete proto.onBeforeRender;
  }
  step(4);
  for (const [i, node] of wheels().entries()) {
    assert.equal(node, owners[i]);
    assert.deepEqual(node.api.events, ['mount']);
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 4 + i / 128).elements));
  }
});

test('a moved ancestor clips only its own subtree and restores the latest hidden poses on return', (t) => {
  const { cars, stage, canvas, step, wheels } = mount(t);
  const owners = wheels();
  const parent = cars[3].group;
  parent.position.x = 1000;
  step(3);
  assert.equal(canvas.matrices.length, 56);
  assert.equal(stage.stats.virtualInstances, 64);
  step(4);
  assert.equal(canvas.matrices.length, 56);
  parent.position.x = 0;
  step(5);
  assert.equal(stage.stats.virtualInstances, 64);
  assert.equal(canvas.matrices.length, 64);
  for (const [i, node] of wheels().entries()) {
    assert.equal(node, owners[i]);
    assert.deepEqual(node.api.events, ['mount']);
    assert.deepEqual(canvas.matrices[i], Float32Array.from(expected(i, 5 + i / 128).elements));
  }
});
