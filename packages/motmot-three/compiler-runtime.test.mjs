import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { transformPlugin } from './compiler/index.mjs';

let browser;
const scripts = [];
before(async () => {
  // Both builds consume the public example unchanged. No runtime source rewrites.
  for (const plugins of [[], [transformPlugin()]]) {
    const result = await build({
      stdin: {
        resolveDir: fileURLToPath(new URL('.', import.meta.url)),
        contents: `
          export { Wheel } from './example/fleet.js';
          export { poseWheel, wheelShape, trim } from './example/fleet-model.js';
          export { mot } from './src/index.ts';
          export { Mot, signal } from 'motmot/core';
          export { getCurrentRenderElement as owner } from '../../dist/esm/store/global.js';
          export { Object3D, Vector3, Scene, InstancedMesh, WebGLRenderer, PerspectiveCamera } from 'three';
        `,
      },
      plugins,
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'runtime',
      target: 'es2022',
      minify: true,
    });
    scripts.push(result.outputFiles[0].text);
  }
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(() => browser?.close());

// A grid keeps every spoke visible and every wheel independently pickable.
// Separate row parents exercise world-space composition across component keys.
function mount(compiled) {
  const { mot, Mot, Wheel } = runtime;
  const check = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  const side = (i) => (i % 2 ? -1 : 1);
  const axle = (i) => (i % 8) - 3.5;
  const fault = Error('rejected replacement');
  const Row = mot('three', ({ child, group, signal, expose }) => {
    const head = signal('0'),
      shift = signal(0);
    expose({ head, shift });
    return ({ index }) => {
      group.position.set(shift.value, (index - 3.5) * 1.4 - 0.39, 0);
      for (let i = 0; i < 8; i++) {
        const key = i ? String(i) : head.value;
        if (key !== null) child(Wheel, key, { side: side(i), axle: axle(i) });
      }
      if (head.value === 'reject') throw fault;
    };
  });
  const Grid = mot('scene', ({ scene, camera, signal, expose, child }) => {
    const pan = signal(0);
    expose({ scene, camera, pan });
    return () => {
      camera.position.set(pan.value, 0, 16);
      for (let index = 0; index < 8; index++) child(Row, String(index), { index });
    };
  });
  const canvas = document.createElement('canvas');
  const stage = Grid({ canvas, width: 256, height: 256, pixelRatio: 1 });
  const app = new Mot([stage]);
  app.render();
  const rows = Object.values(stage.childMap);
  const wheels = rows.flatMap((row) => Object.values(row.childMap));
  const write = (t) =>
    wheels.forEach(({ api }, i) => {
      api.angle.value = t + i / 128;
    });
  const all = (t) => {
    write(t);
    app.flush();
  };
  const checkProgram = () => {
    const stats = stage.stats;
    check(stats.programInstances === 64, 'missing dense program: ' + stats.programInstances);
    check(
      stats.transformInstances === (compiled ? 64 : 0),
      'wrong transform count: ' + stats.transformInstances
    );
    check(stats.loopInstances === (compiled ? 64 : 0), 'wrong loop count: ' + stats.loopInstances);
    check(stats.packedInstances === (compiled ? 64 : 0), 'wrong packed count: ' + stats.packedInstances);
  };
  Object.assign(window, {
    Grid,
    app,
    stage,
    rows,
    wheels,
    canvas,
    fault,
    all,
    write,
    check,
    checkProgram,
    side,
    axle,
  });
}

async function run(t, exercise, compiled = true) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: scripts[Number(compiled)] });
  await page.evaluate(mount, compiled);
  await page.evaluate(exercise);
}

for (const compiled of [false, true]) {
  test((compiled ? 'build' : 'runtime') + ' program keeps aliases, picks and pixels current', (t) =>
    run(
      t,
      () => {
        const {
          Vector3,
          Object3D,
          Scene,
          InstancedMesh,
          WebGLRenderer,
          PerspectiveCamera,
          wheelShape,
          trim,
          poseWheel,
        } = runtime;
        const { scene, camera, pan } = stage.api;
        const early = scene.children[0].children[0];
        const { rotation, quaternion, matrix, matrixWorld } = early;
        const mesh = early.children[0],
          childWorld = mesh.matrixWorld;
        const renderer = new WebGLRenderer({ alpha: true, antialias: true });
        renderer.setSize(256, 256, false);
        const world = new Scene(),
          view = new PerspectiveCamera(45, 1, 0.1, 1000);
        const batch = new InstancedMesh(wheelShape(), trim(), 64);
        batch.frustumCulled = false;
        world.add(batch);
        function read(gl) {
          const out = new Uint8Array(256 * 256 * 4);
          gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, out);
          check(gl.getError() === gl.NO_ERROR, 'failed readback');
          return out;
        }
        // Rebuild the reference matrices directly from independent signals.
        // Read the source matrices before picking or traversing the live scene.
        function verify() {
          const parent = new Object3D(),
            part = new Object3D();
          parent.add(part);
          for (let i = 0; i < 64; i++) {
            const row = i >> 3,
              { group, api } = wheels[i];
            parent.position.set(rows[row].api.shift.value, (row - 3.5) * 1.4 - 0.39, 0);
            poseWheel(part, side(i), axle(i), api.steer.value, api.angle.value);
            parent.updateMatrixWorld(true);
            check(
              group.rotation.equals(part.rotation) && group.quaternion.equals(part.quaternion),
              'pose ' + i
            );
            check(
              group.matrix.equals(part.matrix) && group.matrixWorld.equals(part.matrixWorld),
              'matrix ' + i
            );
            check(group.children[0].matrixWorld.equals(part.matrixWorld), 'mesh ' + i);
            batch.setMatrixAt(i, part.matrixWorld);
          }
          batch.instanceMatrix.needsUpdate = true;
          view.position.set(pan.value, 0, 16);
          renderer.render(world, view);
          const actual = read(canvas.getContext('webgl2')),
            expected = read(renderer.getContext());
          check(actual.some(Boolean) && actual.every((v, i) => v === expected[i]), 'RGBA differs from Three');
          const p = new Vector3().setFromMatrixPosition(childWorld).project(camera);
          const hit = stage.pickObject((1 + p.x) * 128, (1 - p.y) * 128);
          check(hit?.mesh === mesh && hit.component === wheels[0], 'stale pickup');
          return actual;
        }
        all(1);
        all(2);
        checkProgram();
        const first = verify();
        const late = wheels[63].group;
        all(3);
        checkProgram();
        const next = verify();
        check(
          first.some((v, i) => v !== next[i]),
          'frozen spokes'
        );
        check(
          early === wheels[0].group && rotation === early.rotation && quaternion === early.quaternion,
          'pose aliases'
        );
        check(
          matrix === early.matrix && matrixWorld === early.matrixWorld && childWorld === mesh.matrixWorld,
          'matrix aliases'
        );
        check(late === wheels[63].group && late.rotation.z === -(3 + 63 / 128), 'late alias');
        wheels[0].api.steer.value = 0.25;
        wheels[0].api.angle.value = -0.4;
        app.flush();
        check(
          stage.stats.programInstances < 64 && wheels[1].api.angle.value === 3 + 1 / 128,
          'sparse update'
        );
        verify();
        rows[0].api.shift.value = 0.2;
        pan.value = -0.3;
        app.flush();
        verify();
        all(4);
        all(5);
        checkProgram();
        verify();
        app.destroy();
        batch.geometry.dispose();
        batch.material.dispose();
        batch.dispose();
        renderer.dispose();
      },
      compiled
    )
  );
}

test('a late hook sees exactly one update and the last row cannot consume earlier dirty revisions', (t) =>
  run(t, () => {
    const first = wheels[0],
      last = wheels[63];
    first.api.angle.value = -1;
    app.flush();
    const a = first.view.revision,
      b = last.view.revision;
    all(1);
    all(2);
    checkProgram();
    const seen = [];
    last.beforeRender = () => seen.push(last.group.rotation.z);
    last.updated = () => seen.push(last.group.rotation.z);
    all(3);
    check(seen.length === 2 && seen[0] === -(2 + 63 / 128) && seen[1] === -(3 + 63 / 128), 'hook order');
    check(first.view.revision === a + 3 && last.view.revision === b + 3, 'revision drift');
    check(
      wheels.every((w, i) => w.group.rotation.z === side(i) * (3 + i / 128)),
      'lost update'
    );
    app.destroy();
  }));

test('partial and permuted queues update only their own signal columns and revisions', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const expected = wheels.map(({ api }) => api.angle.value);
    const revisions = wheels.map((wheel) => wheel.view.revision);
    function step(indices, base) {
      for (const i of indices) {
        wheels[i].api.angle.value = expected[i] = base + i / 128;
        revisions[i]++;
      }
      app.flush();
      check(stage.stats.loopInstances === (indices.length >= 32 ? indices.length : 0), 'wrong subset length');
      for (let i = 0; i < wheels.length; i++) {
        const wheel = wheels[i];
        check(wheel.view.revision === revisions[i], 'incorrect revision at ' + i);
        check(wheel.group.rotation.z === side(i) * expected[i], 'incorrect pose at ' + i);
        check(wheel.group.matrixWorld.equals(wheel.group.children[0].matrixWorld), 'stale mesh at ' + i);
      }
    }
    const order = wheels.map((_, i) => i);
    const shuffle = order.map((i) => (i * 13) % 64);
    step([62, 9, 0, 33], 3);
    step(shuffle.slice(0, 32), 4);
    step(shuffle, 5);
    step(order, 6);
    step(order, 7);
    checkProgram();
    app.destroy();
  }));

test('a nested dense flush restores the outer owner, read-only guard and live dependency collector', (t) =>
  run(t, () => {
    const { Mot, owner, signal } = runtime;
    const other = Grid({ canvas: document.createElement('canvas'), width: 256, height: 256, pixelRatio: 1 });
    const nested = new Mot([other]);
    nested.render();
    const inside = Object.values(other.childMap).flatMap((row) => Object.values(row.childMap));
    const prepare = (t) => inside.forEach(({ api }, i) => (api.angle.value = t + i / 128));
    all(1);
    prepare(10);
    nested.flush();
    const outer = wheels[7],
      inner = inside[21];
    const a = signal(1),
      b = signal(2);
    let outerCalls = 0,
      innerCalls = 0;
    function readOnly(wheel) {
      check(owner() === wheel, 'wrong active owner');
      let error;
      try {
        wheel.api.steer.value = 9;
      } catch (e) {
        error = e;
      }
      check(/Cannot write state/.test(error?.message), 'lost render write protection');
    }
    const innerRotation = inner.group.rotation,
      innerChanged = innerRotation._onChangeCallback;
    innerRotation._onChange(() => {
      innerChanged.call(innerRotation);
      readOnly(inner);
      inner.group.position.y = b.value;
      innerCalls++;
    });
    const outerRotation = outer.group.rotation,
      outerChanged = outerRotation._onChangeCallback;
    outerRotation._onChange(() => {
      outerChanged.call(outerRotation);
      readOnly(outer);
      if (!outerCalls) nested.flush();
      readOnly(outer);
      outer.group.position.y = a.value;
      outerCalls++;
    });
    prepare(11);
    all(2);
    checkProgram();
    check(other.stats.packedInstances === 64 && owner() === null, 'nested plan or owner escaped');
    check(outerCalls === 1 && innerCalls === 1, 'nested transform replayed');
    check(inside[63].group.rotation.z === -(11 + 63 / 128), 'inner tail lost');
    check(wheels[63].group.rotation.z === -(2 + 63 / 128), 'outer tail lost');
    b.value = 3;
    nested.flush();
    app.flush();
    check(innerCalls === 2 && inner.group.position.y === 3 && outerCalls === 1, 'nested read leaked');
    nested.destroy();
    a.value = 4;
    b.value = 5;
    app.flush();
    check(
      outerCalls === 2 && outer.group.position.y === 4 && innerCalls === 2,
      'wrong subscription lifetime'
    );
    check(owner() === null && outer.api.steer.value === 0 && inner.api.steer.value === 0, 'guard leaked');
    app.destroy();
    a.dispose();
    b.dispose();
  }));

test('hooks installed during a transform see the right owner and native state in the same batch', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const first = wheels[6],
      later = wheels[60];
    const current = first.group.rotation,
      next = later.group.rotation;
    const original = current._onChangeCallback;
    const events = [];
    const written = runtime.signal(0);
    function observe(wheel, rotation) {
      check(runtime.owner() === wheel, 'wrong lifecycle owner');
      events.push(rotation.z);
      written.value = events.length; // Lifecycle hooks run outside the read-only render.
    }
    current._onChange(() => {
      original.call(current);
      current._onChange(original);
      first.updated = () => observe(first, current);
      later.beforeRender = () => observe(later, next);
      later.updated = () => observe(later, next);
    });
    all(3);
    check(events.length === 3 && written.value === 3, 'hook dropped or replayed');
    check(
      events[0] === 3 + 6 / 128 && events[1] === 2 + 60 / 128 && events[2] === 3 + 60 / 128,
      'hook timing'
    );
    delete first.updated;
    delete later.beforeRender;
    delete later.updated;
    later.api.angle.value = 0.5;
    app.flush();
    check(next.z === 0.5 && current.z === events[0], 'isolated update affected peer');
    all(4);
    checkProgram();
    check(events.length === 3 && next.z === 4 + 60 / 128, 'retired hook remained in plan');
    written.dispose();
    app.destroy();
  }));

test('a replaced getter can drop a local mask bit, bind a foreign source, then reclaim the local bit', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const wheel = wheels[42],
      steer = wheel.api.steer;
    const descriptor = Object.getOwnPropertyDescriptor(steer, 'value');
    const foreign = runtime.signal(0.25);
    Object.defineProperty(steer, 'value', { ...descriptor, get: () => foreign.value });
    all(3);
    const frame = stage.framesRendered;
    check(wheel.group.rotation.y === 0.25, 'skipped replacement getter');
    steer.value = 0.5;
    app.flush();
    check(stage.framesRendered === frame, 'discarded local read still scheduled a frame');
    foreign.value = 0.75;
    app.flush();
    check(wheel.group.rotation.y === 0.75 && stage.framesRendered === frame + 1, 'missed foreign read');
    Object.defineProperty(steer, 'value', descriptor);
    all(4);
    check(wheel.group.rotation.y === 0.5, 'lost write to dormant local signal');
    foreign.value = 1;
    app.flush();
    check(stage.framesRendered === frame + 2, 'foreign read survived the switch back');
    steer.value = 0.125;
    app.flush();
    check(wheel.group.rotation.y === 0.125 && stage.framesRendered === frame + 3, 'local read not restored');
    app.destroy();
    foreign.dispose();
  }));

test('a live column preserves nonnumeric values without early coercion', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    let reads = 0;
    const value = {
      valueOf() {
        reads++;
        return 0.625;
      },
    };
    const wheel = wheels[62];
    write(3);
    wheel.api.angle.value = value;
    check(!reads && wheel.api.angle.value === value, 'eager numeric conversion');
    app.flush();
    check(reads === 1 && wheel.group.rotation.z === 0.625, 'lost custom conversion');
    checkProgram();
    all(4);
    check(wheel.group.rotation.z === 4 + 62 / 128 && reads === 1, 'stale nonnumeric input');
    app.destroy();
  }));

test('a getter installed on an unchanged signal is read once per transform, even after rebinding', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const wheel = wheels[62],
      signal = wheel.api.steer;
    const original = Object.getOwnPropertyDescriptor(signal, 'value');
    let reads = 0;
    // The descriptor can change even after dispatch has started.
    const early = wheels[0].group.rotation,
      onChange = early._onChangeCallback;
    early._onChange(() => {
      onChange.call(early);
      early._onChange(onChange);
      Object.defineProperty(signal, 'value', {
        ...original,
        get() {
          reads++;
          return original.get.call(this) + 0.25;
        },
      });
    });
    all(3); // Only angle is written. The steer column must still notice the new accessor.
    check(reads === 1 && wheel.group.rotation.y === 0.25, 'getter bypassed on retained program');
    checkProgram();
    for (let i = wheels.length - 1; i >= 0; i--) wheels[i].api.angle.value = 4 + i / 128;
    app.flush();
    check(reads === 2 && wheel.group.rotation.y === 0.25, 'getter bypassed on new program');
    Object.defineProperty(signal, 'value', original);
    all(5);
    check(reads === 2 && wheel.group.rotation.y === 0, 'restored accessor was ignored');
    app.destroy();
  }));

test('a native rotation callback may add and release a dependency during a packed update', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const external = runtime.signal(0.25);
    const { group } = wheels[12],
      rotation = group.rotation;
    const original = rotation._onChangeCallback;
    let calls = 0;
    rotation._onChange(() => {
      original.call(rotation);
      group.position.y += external.value;
      calls++;
    });
    all(3);
    check(calls === 1 && group.position.y === 0.39 + 0.25, 'missed initial read');
    const peer = wheels[13].view.revision;
    external.value = 0.5;
    app.flush();
    check(calls === 2 && group.position.y === 0.39 + 0.5, 'foreign signal did not invalidate owner');
    check(wheels[13].view.revision === peer, 'foreign edge leaked to sibling');
    rotation._onChange(original);
    external.value = 0.75;
    app.flush();
    check(group.position.y === 0.39 && calls === 2, 'old read not replaced');
    const frames = stage.framesRendered;
    external.value = 1;
    app.flush();
    check(stage.framesRendered === frames, 'stale callback subscription');
    all(4);
    check(group.rotation.z === 4 + 12 / 128, 'local dependency lost');
    app.destroy();
    external.dispose();
  }));

test('a throwing native callback at the end of a dense update leaves the frame retryable', (t) =>
  run(t, async () => {
    all(1);
    all(2);
    checkProgram();
    const reason = Error('late update');
    const errors = [];
    window.reportError = (error) => errors.push(error);
    const last = wheels[63],
      frame = stage.framesRendered;
    const rotation = last.group.rotation,
      original = rotation._onChangeCallback;
    const abandoned = runtime.signal(0);
    let calls = 0;
    rotation._onChange(() => {
      original.call(rotation);
      void abandoned.value;
      calls++;
      throw reason;
    });
    write(3);
    const pending = stage.whenRendered().catch((error) => error);
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === reason && (await pending) === reason && calls === 1, 'lost or repeated callback');
    check(stage.framesRendered === frame, 'submitted a partial frame');
    rotation._onChange(original);
    const retry = stage.invalidate();
    app.flush();
    await retry;
    check(stage.framesRendered === frame + 1, 'retry count');
    check(
      wheels.every((w, i) => w.group.rotation.z === side(i) * (3 + i / 128)),
      'retry missed a lane'
    );
    abandoned.value++;
    app.flush();
    check(stage.framesRendered === frame + 1, 'failed read subscribed or retry left a queued frame');
    abandoned.dispose();
    all(4);
    all(5);
    checkProgram();
    check(stage.framesRendered === frame + 3 && calls === 1, 'pending work leaked across retry');
    check(
      errors.every((e) => e === reason),
      'unexpected asynchronous error'
    );
    app.destroy();
  }));

test('a failed rekey rolls back, retry retires only the old key and pending disposal cancels the frame', (t) =>
  run(t, async () => {
    const row = rows[0],
      first = wheels[0],
      neighbor = wheels[1];
    const mesh = first.group.children[0];
    const errors = [];
    window.reportError = (e) => errors.push(e);
    let stops = 0,
      releases = 0;
    first.destroyed = () => {
      stops++;
    };
    mesh.geometry.addEventListener('dispose', () => releases++);
    mesh.material.addEventListener('dispose', () => releases++);
    all(1);
    all(2);
    checkProgram();
    const frame = stage.framesRendered;
    row.api.head.value = 'reject';
    const completion = stage.whenRendered().catch((error) => error);
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === fault && (await completion) === fault, 'rejection not propagated');
    check(
      stage.framesRendered === frame && row.childMap[0] === first && !first.disposed,
      'failed key escaped'
    );
    check(
      !row.childMap.reject && stops === 0 && releases === 0,
      'failed replacement released live resources'
    );
    row.api.head.value = 'new';
    const retry = stage.invalidate();
    app.flush();
    await retry;
    const fresh = row.childMap.new;
    check(
      fresh !== first && fresh.api.angle.value === 0 && first.disposed && !first.group.parent,
      'replacement'
    );
    check(!stage.pickObject(128, 128, mesh) && row.childMap[1] === neighbor && stops === 1, 'stale owner');
    const current = stage.framesRendered;
    first.api.angle.value = 99;
    app.flush();
    check(stage.framesRendered === current && first.api.angle.value === 2, 'dead signal scheduled work');
    fresh.api.angle.value = 7;
    app.flush();
    check(
      fresh.group.rotation.z === 7 && neighbor.group.rotation.z === -(2 + 1 / 128),
      'slot reused stale data'
    );
    row.api.head.value = null;
    app.flush();
    check(
      fresh.disposed && !row.childMap.new && releases === 0,
      'removed key retained or shared resource lost'
    );
    const final = stage.framesRendered;
    neighbor.api.angle.value = 10;
    const pending = stage.whenRendered();
    app.destroy();
    app.destroy();
    await pending;
    check(
      neighbor.disposed && stage.framesRendered === final && releases === 2 && stops === 1,
      'release count'
    );
    check(
      errors.every((e) => e === fault),
      'unexpected asynchronous error'
    );
  }));

test('a disposed member cannot update a stale slot and raw mesh edits survive dense updates', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const mesh = wheels[0].group.children[0];
    mesh.position.y = 0.25;
    all(3);
    const expected = wheels[0].group.matrixWorld.clone().multiply(mesh.matrix);
    check(mesh.matrix.elements[13] === 0.25 && mesh.matrixWorld.equals(expected), 'raw child mutation lost');
    wheels[0].api.angle.dispose();
    all(4);
    check(wheels[0].group.rotation.z === 3 && wheels[1].api.angle.value === 4 + 1 / 128, 'disposed lane');
    app.destroy();
  }));

test('the published browser entry shares the core, exposes native groups and compiles without a process shim', async (t) => {
  const directory = fileURLToPath(new URL('.', import.meta.url));
  const result = await build({
    entryPoints: [fileURLToPath(new URL('./compiler/fixtures/dials.js', import.meta.url))],
    alias: { 'motmot-three': directory },
    plugins: [transformPlugin()],
    bundle: true,
    platform: 'browser',
    write: false,
    target: 'es2022',
    minify: true,
  });
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const stats = await page.evaluate(() => window.packed);
  assert.deepEqual(errors, []);
  assert.equal(stats.synchronized, true);
  assert.equal(stats.packedInstances, 48);
  assert.equal(stats.transformInstances, 48);
  assert.equal(stats.updatedInstances, 48);
});

test('column moves preserve signed zero, NaN, reentrant update and last value after destruction', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const target = wheels[1],
      input = target.api.angle;
    input.value = -0;
    check(Object.is(input.value, -0), 'lost signed zero');
    input.update((n) => {
      check(Object.is(n, -0), 'wrong update argument');
      return NaN;
    });
    check(Number.isNaN(input.value), 'lost NaN');
    input.update((n) => {
      check(Number.isNaN(n), 'wrong NaN argument');
      return 1.25;
    });
    app.flush();
    check(target.group.rotation.z === -1.25, 'bad render after recovery');
    all(3);
    input.update((n) => {
      rows[7].api.head.value = 'fresh';
      app.flush();
      return n + 1;
    });
    app.flush();
    check(input.value === 4 + 1 / 128 && target.group.rotation.z === -input.value, 'lost value across rekey');
    app.destroy();
    input.value = 0;
    check(input.value === 4 + 1 / 128, 'lost value after destruction');
  }));

test('the first write fixes publication order even with a repeated prefix, divergent tail and peer writes', (t) =>
  run(t, () => {
    all(1);
    all(2);
    checkProgram();
    const order = [];
    for (const [i, w] of wheels.entries()) {
      const e = w.group.rotation,
        change = e._onChangeCallback;
      e._onChange(() => {
        order.push(i);
        change.call(e);
      });
    }
    const keys = [...Array.from({ length: 40 }, (_, i) => i), 3, 1, 39, 55, 41, 45, 41, 56, 50, 57, 43];
    for (const [offset, i] of keys.entries()) wheels[i].api.angle.value = 10 + offset;
    app.flush();
    check(order.join() === [...new Set(keys)].join(), 'write order changed or row executed twice');
    check(stage.stats.loopInstances === new Set(keys).size, 'unexpected fallback');
    order.length = 0;
    for (let i = 0; i < 16; i++) wheels[i].api.angle.value = 100 + i;
    rows[0].api.shift.value = 0.5;
    app.flush();
    check(order.length === 16 && new Set(order).size === 16, 'parent promotion consumed untouched rows');
    app.destroy();
  }));
