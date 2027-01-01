import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: `
        export { mot, ThreeStage } from './src/index.ts';
        export { Element, Mot, signal } from 'motmot/core';
        export { Fleet } from './example/fleet.js';
        export { wheels, poseWheel, poseCar } from './example/fleet-model.js';
        export { Mesh, MeshBasicMaterial, PlaneGeometry, Matrix4, Object3D } from 'three';
        export function check(value, reason) { if (!value) throw Error(reason); }
        export function config() {
          return { canvas: document.createElement('canvas'), width: 128, height: 128, pixelRatio: 1 };
        }
        export function point(mot) {
          return mot('three', ({signal, expose, group}) => {
            const x = signal(0);
            expose({ x });
            return () => { group.position.x = x.value; };
          });
        }`,
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'scenes',
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, exercise) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: bundle });
  return page.evaluate(exercise);
}

test('signal scopes follow their keys across prop changes, reorder, retirement and reuse', async (t) => {
  const result = await run(t, async () => {
    const { mot, Mot, config, check } = scenes;
    const log = [];
    let setups = 0;
    const Part = mot('three', ({ signal, onMount, onCleanup, expose, group }) => {
      const id = ++setups;
      const offset = signal(0);
      expose({ offset });
      onCleanup(() => log.push('cleanup ' + id));
      onMount(() => {
        log.push('mount ' + id);
        return () => log.push('release ' + id);
      });
      return ({ side, extra = 0 }) => {
        group.position.x = side + offset.value + extra;
      };
    });
    const Fleet = mot('scene', ({ signal, child, expose, onMount, onCleanup }) => {
      const layout = signal([
        ['a', { side: 1, extra: 2 }],
        ['b', { side: -1 }],
      ]);
      expose({ layout });
      onMount(() => log.push('mounted'));
      onCleanup(() => log.push('destroyed'));
      return () => {
        for (const [key, props] of layout.value) child(Part, key, props);
      };
    });
    const stage = Fleet(config());
    const app = new Mot([stage]);
    app.render();
    const { a, b } = stage.childMap;
    const layout = stage.api.layout;
    const old = a.api.offset;
    check(a.group.position.x === 3, 'initial props');
    old.value = 4;
    const first = stage.whenRendered();
    layout.value = [
      ['b', { side: 2 }],
      ['a', { side: 3 }],
    ];
    check(first === stage.whenRendered(), 'separate frames for siblings');
    app.flush();
    await first;
    check(stage.childMap.a === a && stage.childMap.b === b && setups === 2, 'keys remounted');
    check(a.group.position.x === 7 && b.group.position.x === 2, 'stale props or shared state');
    old.value = 9;
    layout.value = [['b', { side: 2 }]];
    app.flush();
    check(a.disposed && !a.group.parent && !stage.childMap.a, 'retired key still attached');
    layout.value = [
      ['b', { side: 2 }],
      ['a', { side: 3 }],
    ];
    app.flush();
    const fresh = stage.childMap.a;
    check(fresh !== a && fresh.api.offset.value === 0 && setups === 3, 'state leaked across lifetimes');
    const frames = stage.framesRendered;
    old.value = 77;
    app.flush();
    check(stage.framesRendered === frames && fresh.group.position.x === 3, 'detached signal drew');
    fresh.api.offset.value = 12;
    const canceled = stage.whenRendered();
    app.destroy();
    app.destroy();
    await canceled;
    check(stage.framesRendered === frames && fresh.disposed && b.disposed, 'pending draw on destroy');
    return log;
  });
  // Parent mount callbacks may rely on mounted children.
  assert.deepEqual(result.slice(0, 2).sort(), ['mount 1', 'mount 2']);
  assert.deepEqual(result.slice(2), [
    'mounted',
    'release 1',
    'cleanup 1',
    'mount 3',
    'release 2',
    'cleanup 2',
    'release 3',
    'cleanup 3',
    'destroyed',
  ]);
});

test('a compiled signal batch preserves pixels and switches dependencies without redrawing siblings', (t) =>
  run(t, () => {
    const { mot, Mot, signal, config, check, Mesh, MeshBasicMaterial, PlaneGeometry } = scenes;
    const external = signal(0);
    const shape = () => new PlaneGeometry(0.32, 0.32);
    const red = () => new MeshBasicMaterial({ color: 0xff0000 });
    const runs = Array(64).fill(0);
    const Part = mot('three', ({ signal, computed, shared, group, expose }) => {
      const x = signal(0),
        other = signal(false),
        delta = signal(0);
      const alternate = computed(() => external.value + delta.value);
      expose({ x, other, delta });
      group.add(new Mesh(shared(shape), shared(red)));
      return ({ i }) => {
        runs[i]++;
        const v = other.value ? alternate.value : x.value;
        group.position.set((i % 8) - 3.5 + (v % 2 ? 0.25 : -0.25), (i >> 3) - 3.5, 0);
      };
    });
    const Row = mot('three', ({ child }) => () => {
      for (let i = 0; i < 64; i++) child(Part, String(i), { i });
    });
    const Stage = mot('scene', ({ camera, child }) => {
      camera.position.z = 4 / Math.tan((camera.fov * Math.PI) / 360);
      return () => {
        child(Row, 'row', {});
      };
    });
    const options = config();
    const stage = Stage(options);
    const app = new Mot([stage]);
    app.render();
    const parts = Object.values(stage.childMap.row.childMap).map((part) => part.api);
    const gl = options.canvas.getContext('webgl2');
    const rgba = new Uint8Array(128 * 128 * 4);
    const selected = 16;
    function verify(phase, alternate) {
      gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      check(gl.getError() === gl.NO_ERROR, 'readback');
      for (let i = 0; i < 64; i++) {
        const v = i === selected && alternate !== undefined ? alternate : phase + i;
        const x = (i % 8) * 16 + (v % 2 ? 12 : 4);
        const y = (i >> 3) * 16 + 8;
        check(rgba[4 * (128 * y + x)] === 255, 'missing instance ' + i);
        check(rgba[4 * (128 * y + (x ^ 8)) + 3] === 0, 'stale instance ' + i);
      }
    }
    for (let frame = 1; frame <= 6; frame++) {
      parts.forEach((part, i) => {
        part.x.value = -1;
        part.x.value = frame + i;
      });
      app.flush();
      verify(frame);
    }
    check(runs.every((n) => n === 7) && stage.framesRendered === 7, 'duplicate or missing render');
    check(
      stage.stats.directInstances === 64 && stage.stats.compiledInstances === 64,
      'expected a retained batch'
    );
    const part = parts[selected];
    part.other.value = true;
    external.value = 1;
    app.flush();
    verify(6, 1);
    part.x.value = 26;
    app.flush();
    check(runs[selected] === 8 && stage.framesRendered === 8, 'stale direct subscription');
    external.value = 2;
    app.flush();
    verify(6, 2);
    part.delta.value = 3;
    app.flush();
    verify(6, 5);
    part.other.value = false;
    app.flush();
    verify(6, 26);
    external.value = 3;
    app.flush();
    check(
      stage.framesRendered === 11 && runs.every((n, i) => n === (i === selected ? 11 : 7)),
      'stale computed dependency or sibling redraw'
    );
    app.destroy();
    external.dispose();
  }));

test('signal changes propagate to a sibling and a failed replacement can be retried', (t) =>
  run(t, async () => {
    const { mot, Mot, config, check } = scenes;
    const fault = Error('later sibling');
    const errors = [];
    window.reportError = (error) => errors.push(error);
    let fail = false;
    const retired = [],
      mounted = [];
    function source(id) {
      return mot('three', ({ signal, expose, onCleanup, onMount, group }) => {
        const amount = signal(id);
        onMount(() => mounted.push(id));
        onCleanup(() => retired.push(id));
        expose({ amount });
        return () => {
          group.position.x = amount.value;
        };
      });
    }
    const Initial = source(1),
      Replacement = source(2);
    const Mirror = mot('three', ({ group }) => ({ input }) => {
      if (fail) throw fault;
      group.position.y = input.value;
    });
    const Stage = mot('scene', ({ signal, expose, child }) => {
      const replace = signal(false);
      expose({ replace });
      return () => {
        const part = child(replace.value ? Replacement : Initial, 'part', {});
        child(Mirror, 'mirror', { input: part.api.amount });
      };
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    const { part, mirror } = stage.childMap;
    part.api.amount.value = 5;
    app.flush();
    check(part.group.position.x === 5 && mirror.group.position.y === 5, 'sibling not notified');
    fail = true;
    stage.api.replace.value = true;
    const completion = stage.whenRendered().catch((error) => error);
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === fault && stage.framesRendered === 2, 'failed frame reached WebGL');
    check((await completion) === fault && mounted.join() === '1', 'failed frame mounted or lost its error');
    check(stage.childMap.part === part && !part.disposed && retired.join() === '2', 'key rollback');
    fail = false;
    const pending = stage.invalidate();
    app.flush();
    await pending;
    check(
      stage.childMap.part !== part && part.disposed && stage.childMap.mirror === mirror,
      'retry identity'
    );
    check(mirror.group.position.y === 2 && retired.join() === '2,1', 'retry lost signal binding');
    stage.childMap.part.api.amount.value = 7;
    app.flush();
    check(mirror.group.position.y === 7 && stage.framesRendered === 4, 'stale sibling after retry');
    app.destroy();
    check(mounted.join() === '1,2' && retired.join() === '2,1,2', 'duplicate cleanup or mount');
    check(errors.every((e) => e === fault) && errors.length <= 1, 'unexpected asynchronous error');
  }));

test('writes in render are rejected and abandoned setup resources are released', (t) =>
  run(t, () => {
    const { mot, Mot, config, check } = scenes;
    let cleanups = 0,
      mounts = 0,
      disposed = 0;
    const Part = mot('three', ({ signal, onMount, onCleanup, own }) => {
      const count = signal(0);
      own({ dispose: () => disposed++ });
      onMount(() => {
        mounts++;
      });
      onCleanup(() => cleanups++);
      return () => {
        count.value++;
      };
    });
    const Stage = mot('scene', ({ child }) => () => {
      child(Part, 'part', {});
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    let thrown;
    try {
      app.render();
    } catch (error) {
      thrown = error;
    }
    check(/write/i.test(thrown?.message), 'render write accepted');
    app.destroy();
    check(mounts === 0 && cleanups === 1 && disposed === 1, 'abandoned scope leaked');
  }));

test('a late failure cannot leave a clean mirror bound to a discarded replacement', (t) =>
  run(t, async () => {
    const { mot, Mot, check, config } = scenes;
    let id = 0,
      fail = false;
    const fault = Error('after mirror');
    const errors = [],
      mounts = [],
      cleanups = [];
    window.reportError = (e) => errors.push(e);
    const source = () =>
      mot('three', ({ signal, expose, onMount, onCleanup }) => {
        const token = ++id;
        expose({ amount: signal(token) });
        onMount(() => {
          mounts.push(token);
        });
        onCleanup(() => cleanups.push(token));
        return () => {};
      });
    const First = source(),
      Next = source();
    const Mirror = mot('three', ({ group }) => ({ current, alternate }) => {
      group.position.x = current(alternate).value;
    });
    const Stage = mot('scene', ({ signal, expose, child, find }) => {
      const replace = signal(false);
      expose({ replace });
      // Stable function identity and unchanged props on retry. The lookup
      // has to run again to subscribe to the newly constructed signal.
      const current = (alternate) => find(alternate ? Next : First, 'source').api.amount;
      return () => {
        child(replace.value ? Next : First, 'source', {});
        child(Mirror, 'mirror', { current, alternate: replace.value });
        if (fail) throw fault;
      };
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    const { source: original, mirror } = stage.childMap;
    check(mirror.group.position.x === 1, 'initial source');
    fail = true;
    stage.api.replace.value = true;
    for (let i = 0; i < 2; i++) {
      const rejected = (i ? stage.invalidate() : stage.whenRendered()).catch((e) => e);
      let thrown;
      try {
        app.flush();
      } catch (error) {
        thrown = error;
      }
      check(thrown === fault && (await rejected) === fault, 'lost failure');
      check(stage.childMap.source === original && stage.framesRendered === 1, 'replacement escaped');
    }
    check(mounts.join() === '1' && cleanups.join() === '2,3', 'abandoned mount or cleanup');
    fail = false;
    const retry = stage.invalidate();
    app.flush();
    await retry;
    check(stage.childMap.mirror === mirror && mirror.group.position.x === 4, 'stale mirror on retry');
    stage.childMap.source.api.amount.value = 99;
    app.flush();
    check(mirror.group.position.x === 99 && stage.framesRendered === 3, 'retry lost subscription');
    app.destroy();
    check(mounts.join() === '1,4' && cleanups.join() === '2,3,1,4', 'unbalanced replacement lifecycle');
    check(
      errors.every((e) => e === fault),
      'unexpected asynchronous error'
    );
  }));

test('a transient frame registration error allows another write to the same signal', (t) =>
  run(t, async () => {
    const { mot, Mot, check, config, point } = scenes;
    const Point = point(mot);
    const Stage = mot('scene', ({ child }) => () => {
      child(Point, 'p', {});
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    const p = stage.childMap.p;
    const fault = Error('registration failed');
    const errors = [];
    window.reportError = (error) => errors.push(error);
    const request = window.requestAnimationFrame;
    try {
      window.requestAnimationFrame = () => {
        throw fault;
      };
      p.api.x.value = 1;
    } finally {
      window.requestAnimationFrame = request;
    }
    p.api.x.value = 2;
    const pending = stage.whenRendered();
    app.flush();
    await pending;
    check(errors.length === 1 && errors[0] === fault, 'registration failure not reported once');
    check(p.group.position.x === 2 && stage.framesRendered === 2, 'queued write stranded');
    app.destroy();
  }));

test('an ancestor hook can retire a queued signal leaf before it draws', (t) =>
  run(t, () => {
    const { mot, Mot, check, config, point } = scenes;
    const Point = point(mot);
    let visible = true;
    const Row = mot('three', ({ child }) => () => {
      if (visible) child(Point, 'p', {});
    });
    const Stage = mot('scene', ({ child }) => () => {
      child(Row, 'row', {});
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    const row = stage.childMap.row;
    const p = row.childMap.p;
    row.beforeRender = () => {
      visible = false;
    };
    p.api.x.value = 1;
    app.flush();
    check(!visible && p.disposed && !row.childMap.p, 'ancestor hook bypassed');
    check(p.group.position.x === 0 && !p.group.parent, 'retired leaf updated');
    app.destroy();
  }));

test('a signal leaf in a scene with a projected panel preserves the panel pass', (t) =>
  run(t, () => {
    const { mot, Mot, Element, check, config, point } = scenes;
    const Point = point(mot);
    let panels = 0;
    class Screen extends Element {
      render() {
        return () => {};
      }
    }
    const Stage = mot('scene', ({ child }) => {
      stage.panel(Screen, { key: 'screen', width: 8, height: 8 }, () => ({ tick: ++panels }));
      return () => {
        child(Point, 'p', {});
      };
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    stage.childMap.p.api.x.value = 3;
    app.flush();
    check(panels === 2 && stage.childMap.p.group.position.x === 3, 'missing texture or object update');
    app.destroy();
  }));

test('a cleanup writing to a live sibling cannot reschedule a destroyed scene', (t) =>
  run(t, async () => {
    const { mot, Mot, check, config, point } = scenes;
    const Point = point(mot);
    let sibling,
      requests = 0,
      cleanups = 0;
    const Writer = mot('three', ({ onCleanup }) => {
      onCleanup(() => {
        cleanups++;
        sibling.api.x.value = 2;
      });
      return () => {};
    });
    const Stage = mot('scene', ({ child }) => () => {
      child(Writer, 'first', {});
      sibling = child(Point, 'second', {});
    });
    const stage = Stage(config());
    const app = new Mot([stage]);
    app.render();
    sibling.api.x.value = 1;
    const pending = stage.whenRendered();
    const request = window.requestAnimationFrame;
    try {
      window.requestAnimationFrame = (callback) => {
        requests++;
        return request(callback);
      };
      app.destroy();
      app.destroy();
    } finally {
      window.requestAnimationFrame = request;
    }
    await pending;
    check(cleanups === 1 && sibling.disposed, 'sibling cleanup');
    check(requests === 0 && stage.framesRendered === 1, 'frame scheduled during disposal');
  }));

test('4,000 wheel signals reach the GPU, then one wheel uploads exactly its own matrix', (t) =>
  run(t, async () => {
    const { Fleet, Mot, wheels, poseCar, poseWheel, Matrix4, Object3D, check, config } = scenes;
    const options = { ...config(), width: 320, height: 200 };
    const stage = Fleet(options);
    const app = new Mot([stage]);
    const gl = options.canvas.getContext('webgl2');
    const n = 4000;
    const gpu = new Float32Array(n * 16),
      angles = new Float64Array(n);
    const ranges = [];
    let buffer,
      draws = 0;
    // Read the actual bound vertex buffer so a stale partial upload cannot
    // hide behind a correct CPU-side matrix or an occluded wheel.
    for (const name of ['drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = gl[name];
      gl[name] = function (...args) {
        if (args.at(-1) === n) {
          const attr = gl.getAttribLocation(gl.getParameter(gl.CURRENT_PROGRAM), 'instanceMatrix');
          buffer = gl.getVertexAttrib(attr, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
          const previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
          gl.bindBuffer(gl.COPY_READ_BUFFER, buffer);
          gl.getBufferSubData(
            gl.COPY_READ_BUFFER,
            gl.getVertexAttribOffset(attr, gl.VERTEX_ATTRIB_ARRAY_POINTER),
            gpu
          );
          gl.bindBuffer(gl.COPY_READ_BUFFER, previous);
          draws++;
        }
        return draw.apply(gl, args);
      };
    }
    const upload = gl.bufferSubData;
    gl.bufferSubData = function (target, offset, src, start = 0, length = 0) {
      if (target === gl.ARRAY_BUFFER && buffer && gl.getParameter(gl.ARRAY_BUFFER_BINDING) === buffer)
        ranges.push([offset, (length || src.length - start) * src.BYTES_PER_ELEMENT]);
      return upload.apply(gl, arguments);
    };
    app.render();
    const parts = Array.from({ length: n }, (_, i) => stage.api.wheel(i >> 2, wheels[i % 4].key));
    const car = new Object3D(),
      wheel = new Object3D(),
      world = new Matrix4();
    const selected = 1739;
    // Resolve physical slots from fixed wheel centres, independent of key order.
    const slots = new Map();
    for (let j = 0; j < gpu.length; j += 16) slots.set(gpu[j + 12] + '/' + gpu[j + 14], j);
    check(draws === 1 && slots.size === n, 'wheel buffer not located');
    function verify(frame, steer = 0) {
      check(
        draws === frame && stage.framesRendered === frame && gl.getError() === gl.NO_ERROR,
        'missed draw'
      );
      let dirtyOffset;
      for (let i = 0; i < n; i++) {
        const { side, axle } = wheels[i % 4];
        const turn = i === selected ? steer : 0;
        check(parts[i].angle.value === angles[i] && parts[i].steer.value === turn, 'signal mismatch ' + i);
        const { x, z } = stage.api.positionOf(i >> 2);
        poseCar(car, x, z);
        poseWheel(wheel, side, axle, turn, angles[i]);
        car.updateMatrix();
        wheel.updateMatrix();
        const m = world.multiplyMatrices(car.matrix, wheel.matrix).elements;
        const offset = slots.get(Math.fround(m[12]) + '/' + Math.fround(m[14]));
        if (i === selected) dirtyOffset = offset * gpu.BYTES_PER_ELEMENT;
        for (let j = 0; j < 16; j++)
          if (gpu[offset + j] !== Math.fround(m[j])) throw Error('wheel ' + i + ', matrix element ' + j);
      }
      check(
        ranges.length === 1 &&
          ranges[0][0] === (steer ? dirtyOffset : 0) &&
          ranges[0][1] === (steer ? 64 : gpu.byteLength),
        'wrong upload ranges ' + ranges
      );
      ranges.length = 0;
    }
    for (let frame = 2; frame <= 4; frame++) {
      parts.forEach((part, i) => {
        part.angle.value = angles[i] = frame + i / n;
      });
      app.flush();
      verify(frame);
      check(stage.stats.directInstances === n && stage.stats.compiledInstances === n, 'dense batch ' + frame);
    }
    // A permutation must never be mistaken for a consecutive run. Inspect
    // the actual GPU buffer, including all wheels outside the screenshot.
    for (let i = 0; i < n; i++) {
      const slot = (i * 1543) % n;
      parts[slot].angle.value = angles[slot] = 3 + slot / n;
    }
    app.flush();
    verify(5);
    check(stage.stats.directInstances === n && !stage.stats.compiledInstances, 'permuted direct slots');
    parts[selected].steer.value = 0.31;
    parts[selected].angle.value = angles[selected] = -0.9;
    app.flush();
    verify(6, 0.31);
    check(
      stage.stats.directInstances === 1 && stage.stats.updatedInstances === 1,
      'single wheel dirtied other instances'
    );
    parts.forEach((part) => (part.angle.value = 7));
    const pending = stage.whenRendered();
    app.destroy();
    await pending;
    check(
      draws === 6 && !ranges.length && !gl.isBuffer(buffer),
      'pending update or GPU buffer survived disposal'
    );
  }));

test('a retained leaf can declare and retire keyed children during an independent update', (t) =>
  run(t, () => {
    const { mot, Mot, config, check } = scenes;
    let mounted = 0,
      retired = 0;
    const Detail = mot('three', ({ onMount, onCleanup }) => {
      onMount(() => {
        mounted++;
      });
      onCleanup(() => {
        retired++;
      });
      return () => {};
    });
    const Part = mot('three', ({ signal, child, expose }) => {
      const visible = signal(false);
      expose({ visible });
      return () => {
        if (visible.value) child(Detail, 'detail', {});
      };
    });
    const World = mot('scene', ({ child }) => () => {
      child(Part, 'part', {});
    });
    const world = World(config());
    const app = new Mot([world]);
    app.render();
    const part = world.childMap.part;
    for (const visible of [true, false, true]) {
      part.api.visible.value = visible;
      app.flush();
      check(!!part.childMap.detail === visible, 'stale declaration');
    }
    app.destroy();
    check(mounted === 2 && retired === 2, 'unbalanced lifetime');
  }));

test('destroying the only queued leaf still submits the removal without re-creating its key', (t) =>
  run(t, async () => {
    const { mot, Mot, config, check, Mesh, MeshBasicMaterial, PlaneGeometry } = scenes;
    let created = 0,
      draws = 0,
      retired = 0;
    const Leaf = mot('three', ({ signal, expose, group, own, onCleanup }) => {
      const x = signal(0);
      created++;
      expose({ x });
      onCleanup(() => retired++);
      group.add(new Mesh(own(new PlaneGeometry(1, 1)), own(new MeshBasicMaterial({ color: 0xff0000 }))));
      return () => {
        draws++;
        group.position.x = x.value;
      };
    });
    const Root = mot('scene', ({ child, camera }) => {
      camera.position.z = 3;
      return () => {
        child(Leaf, 'part', {});
      };
    });
    const options = config();
    const stage = Root(options);
    const app = new Mot([stage]);
    app.render();
    const gl = options.canvas.getContext('webgl2');
    const pixel = new Uint8Array(4);
    const red = () => {
      gl.readPixels(64, 64, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[0] > 240 && pixel[1] < 10;
    };
    check(red(), 'initial mesh missing');
    const leaf = stage.childMap.part;
    leaf.api.x.value = 1;
    const frame = stage.whenRendered();
    leaf.destroy();
    app.flush();
    await frame;
    check(stage.framesRendered === 2 && !red(), 'removed mesh still visible');
    app.destroy();
    check(created === 1 && retired === 1 && draws === 1, 'retired component ran again');
  }));

test('a direct leaf can destroy itself after declaring a new child in the same update', (t) =>
  run(t, async () => {
    const { mot, Mot, config, check } = scenes;
    const log = [];
    const Child = mot('three', ({ onMount, onCleanup }) => {
      onMount(() => {
        log.push('mount');
      });
      onCleanup(() => log.push('child'));
      return () => {};
    });
    const Leaf = mot('three', ({ signal, expose, child, onCleanup }) => {
      const retire = signal(false);
      expose({ retire });
      onCleanup(() => log.push('leaf'));
      return () => {
        if (!retire.value) return;
        child(Child, 'detail', {});
        leaf.destroy();
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      child(Leaf, 'leaf', {});
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    const leaf = stage.childMap.leaf;
    leaf.updated = () => log.push('updated');
    leaf.api.retire.value = true;
    const frame = stage.whenRendered();
    app.flush();
    await frame;
    check(leaf.disposed && !leaf.group.parent, 'destroyed leaf stayed attached');
    app.destroy();
    check(log.join() === 'child,leaf', 'unexpected mount, update or duplicate cleanup');
  }));

test('a direct leaf retry delivers updated after a failed render sampled the root canvas', (t) =>
  run(t, async () => {
    const { mot, Mot, config, check } = scenes;
    const fault = Error('failure after sampling');
    const errors = [];
    window.reportError = (error) => errors.push(error);
    const Leaf = mot('three', ({ signal, expose, group }) => {
      const x = signal(0);
      expose({ x });
      return () => {
        if (x.value === 1) {
          void stage.canvas;
          throw fault;
        }
        if (x.value === 3) void stage.canvas.width;
        group.position.x = x.value;
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      child(Leaf, 'leaf', {});
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    const leaf = stage.childMap.leaf;
    const updates = [];
    leaf.updated = () => updates.push(leaf.group.position.x);
    leaf.api.x.value = 1;
    const failed = stage.whenRendered().catch((error) => error);
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === fault && (await failed) === fault, 'lost the original error');
    check(!updates.length && stage.framesRendered === 1, 'published a failed update');
    for (const x of [2, 3]) {
      leaf.api.x.value = x;
      const frame = stage.whenRendered();
      app.flush();
      await frame;
      check(leaf.group.position.x === x && updates.length === x - 1, 'lost a successful update');
    }
    check(updates.join() === '2,3' && stage.framesRendered === 3, 'stale or duplicated retry');
    check(errors.length === 1 && errors[0] === fault, 'unexpected asynchronous error');
    app.destroy();
  }));

test('queued direct leaves retain callback order, reentrant writes and rollback after a late failure', (t) =>
  run(t, async () => {
    const { mot, Mot, config, check, signal } = scenes;
    const log = [];
    const source = signal(0);
    const fault = Error('rejected sibling');
    let reject = false,
      releases = 0;
    const errors = [];
    window.reportError = (error) => errors.push(error);
    const Leaf = mot('three', ({ signal, expose, group, onCleanup }) => {
      const local = signal(0);
      const foreign = signal(false);
      expose({ local, foreign });
      onCleanup(() => releases++);
      return ({ id }) => {
        log.push(id);
        group.position.x = foreign.value ? source.value : local.value;
        if (reject && id === 47) throw fault;
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      for (let i = 0; i < 96; i++) child(Leaf, String(i), { id: i });
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    const parts = Object.values(stage.childMap);
    const first = parts[0],
      last = parts[95];
    log.length = 0;
    let follow;
    first.updated = () => {
      first.updated = undefined;
      last.api.local.value = 21;
      follow = stage.whenRendered();
    };
    first.api.local.value = 2;
    const batch = stage.whenRendered();
    first.api.local.value = 3;
    app.flush();
    await batch;
    check(log.join() === '0' && follow && follow !== batch, 'reentrant write lost');
    app.flush();
    await follow;
    check(log.join() === '0,95' && last.group.position.x === 21, 'stale next frame');
    log.length = 0;
    for (const part of parts) part.api.foreign.value = true;
    const fail = stage.whenRendered().catch((error) => error);
    reject = true;
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === fault && (await fail) === fault && stage.framesRendered === 3, 'late fault escaped');
    check(log.length === 48 && releases === 0, 'retired an active key');
    reject = false;
    log.length = 0;
    source.value = 42;
    first.api.local.value = 8;
    app.flush();
    check(log.length === parts.length && parts.every((p) => p.group.position.x === 42), 'retry lost inputs');
    log.length = 0;
    for (const p of parts) p.api.local.value = 13;
    app.flush();
    check(log.length === 0, 'old local edges remained after commit');
    source.value = 43;
    app.flush();
    check(log.length === parts.length && parts.every((p) => p.group.position.x === 43), 'foreign route');
    app.destroy();
    source.value = 44;
    check(releases === 96 && errors.every((error) => error === fault), 'unexpected callback or cleanup');
    source.dispose();
  }));

test('stable local reads may reorder, repeat or disappear independently of queued write order', (t) =>
  run(t, () => {
    const { mot, Mot, config, check, Mesh, PlaneGeometry, MeshBasicMaterial } = scenes;
    const order = [];
    const shape = () => new PlaneGeometry(0.1, 0.1);
    const material = () => new MeshBasicMaterial();
    const Leaf = mot('three', ({ signal, expose, shared, group }) => {
      const tick = signal(0);
      const a = signal(1);
      const b = signal(2);
      const c = signal(3);
      expose({ tick, a, b, c });
      group.add(new Mesh(shared(shape), shared(material)));
      return ({ id }) => {
        order.push(id);
        const n = tick.value;
        if (n === -1) group.position.set(b.value, a.value, n);
        else if (n === -2) group.position.set(a.value, a.value, n);
        else if (n === -3) group.position.set(c.value, 0, n);
        else if (n === -4) group.position.set(0, 0, n);
        else group.position.set(a.value, b.value, n);
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      for (let id = 0; id < 96; id++) child(Leaf, String(id), { id });
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    const leaves = Object.values(stage.childMap);
    const ids = leaves.map((_, i) => i);
    function flush(expected) {
      const before = stage.framesRendered;
      app.flush();
      check(order.join() === expected.join(), 'unexpected order or duplicate updates: ' + order);
      check(stage.framesRendered === before + Number(expected.length > 0), 'wrong number of submissions');
      order.length = 0;
    }
    order.length = 0;
    for (let frame = 1; frame <= 16; frame++) {
      for (const leaf of leaves) leaf.api.tick.value = frame;
      flush(ids);
    }
    const { tick, a, b, c } = leaves[37].api;
    function position(x, y, z) {
      const p = leaves[37].group.position;
      check(p.x === x && p.y === y && p.z === z, 'wrong local read order: ' + p.toArray());
    }
    // First write fixes the queue slot. Subsequent writes replace values in place.
    leaves[89].api.tick.value = 17;
    b.value = 5;
    leaves[4].api.tick.value = 17;
    tick.value = -1;
    leaves[89].api.tick.value = 18;
    a.value = 7;
    flush([89, 37, 4]);
    position(5, 7, -1);
    tick.value = -2;
    flush([37]);
    position(7, 7, -2);
    b.value = 11;
    flush([]);
    a.value = 13;
    flush([37]);
    position(13, 13, -2);
    tick.value = -3;
    flush([37]);
    position(3, 0, -3);
    a.value = 17;
    flush([]);
    c.value = 19;
    flush([37]);
    position(19, 0, -3);
    tick.value = -4;
    flush([37]);
    position(0, 0, -4);
    c.value = 23;
    flush([]);
    tick.value = 20;
    flush([37]);
    position(17, 11, 20);
    b.value = 29;
    flush([37]);
    position(17, 29, 20);
    app.destroy();
  }));

test('a stable leaf rolls back a failed expansion before adopting an external source and a child', (t) =>
  run(t, async () => {
    const { mot, Mot, signal, config, check } = scenes;
    const external = signal(30);
    const fault = Error('rejected expansion');
    const errors = [];
    window.reportError = (error) => errors.push(error);
    const lifetime = [];
    let created = 0;
    const Detail = mot('three', ({ signal, expose, group, onMount, onCleanup }) => {
      const id = ++created;
      const delta = signal(0);
      expose({ delta });
      onMount(() => {
        lifetime.push('mount ' + id);
        return () => lifetime.push('release ' + id);
      });
      onCleanup(() => lifetime.push('cleanup ' + id));
      return ({ offset }) => {
        group.position.y = offset + delta.value;
      };
    });
    const Leaf = mot('three', ({ signal, expose, group, child, onCleanup }) => {
      const x = signal(0);
      const local = signal(1);
      expose({ x, local });
      onCleanup(() => lifetime.push('leaf'));
      return () => {
        const n = x.value;
        if (n >= 0) {
          group.position.x = n + local.value;
          return;
        }
        const offset = external.value;
        child(Detail, 'detail', { offset });
        if (n === -1) throw fault;
        group.position.x = offset;
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      child(Leaf, 'leaf', {});
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    const leaf = stage.childMap.leaf;
    const { x, local } = leaf.api;
    for (let frame = 1; frame <= 16; frame++) {
      x.value = frame;
      app.flush();
    }
    const stable = stage.framesRendered;
    check(stable === 17 && leaf.group.position.x === 17, 'missed steady updates');
    x.value = -1;
    const failed = stage.whenRendered().catch((error) => error);
    let thrown;
    try {
      app.flush();
    } catch (error) {
      thrown = error;
    }
    check(thrown === fault && (await failed) === fault, 'lost the expansion error');
    check(!leaf.childMap.detail && lifetime.join() === 'cleanup 1', 'published tentative child');
    external.value = 31;
    app.flush();
    check(stage.framesRendered === stable && created === 1, 'published tentative dependency');
    x.value = -2;
    app.flush();
    const detail = leaf.childMap.detail;
    check(lifetime.join() === 'cleanup 1,mount 2', 'retry failed to mount a fresh child');
    check(detail.group.position.y === 31 && leaf.group.position.x === 31, 'stale retry');
    local.value = 5;
    app.flush();
    check(stage.framesRendered === stable + 1, 'obsolete local subscription');
    external.value = 32;
    app.flush();
    check(leaf.childMap.detail === detail && detail.group.position.y === 32, 'stale child props');
    // A queued descendant is withdrawn by its parent before the next commit.
    detail.api.delta.value = 8;
    x.value = 20;
    app.flush();
    check(detail.disposed && !leaf.childMap.detail && !detail.group.parent, 'retired child survived');
    check(detail.group.position.y === 32 && leaf.group.position.x === 25, 'retired child ran');
    external.value = 33;
    detail.api.delta.value = 10;
    app.flush();
    check(stage.framesRendered === stable + 3, 'retired subscription requested a frame');
    x.value = 21;
    const pending = stage.whenRendered();
    app.destroy();
    await pending;
    check(leaf.group.position.x === 25 && leaf.disposed, 'destroyed leaf ran');
    check(lifetime.join() === 'cleanup 1,mount 2,release 2,cleanup 2,leaf', 'unbalanced lifetime');
    check(errors.length === 1 && errors[0] === fault, 'unexpected asynchronous error');
    external.dispose();
  }));

test('a steady read slot can change owner or move beyond the local signal mask', (t) =>
  run(t, () => {
    const { mot, Mot, config, check } = scenes;
    let peer;
    const Leaf = mot('three', ({ signal, expose, group }) => {
      const mode = signal(0);
      const own = signal(1);
      for (let i = 2; i < 31; i++) signal(i);
      const overflow = signal(32);
      expose({ mode, own, overflow });
      return () => {
        const n = mode.value;
        // All branches perform two reads. A sibling's own signal even has
        // the same local bit as this one, but needs a separate subscription.
        const source = n === -1 ? peer.api.own : n === -2 ? overflow : own;
        group.position.x = source.value;
      };
    });
    const Root = mot('scene', ({ child }) => () => {
      child(Leaf, 'peer', {});
      child(Leaf, 'reader', {});
    });
    const stage = Root(config());
    const app = new Mot([stage]);
    app.render();
    peer = stage.childMap.peer;
    const reader = stage.childMap.reader;
    const { mode, own, overflow } = reader.api;
    for (let i = 1; i <= 16; i++) {
      peer.api.mode.value = mode.value = i;
      app.flush();
    }
    const updates = [];
    reader.updated = () => updates.push(reader.group.position.x);
    mode.value = -1;
    app.flush();
    own.value = 10;
    app.flush();
    peer.api.own.value = 7;
    app.flush();
    check(peer.group.position.x === 7 && updates.join() === '1,7', 'owner collision');
    mode.value = -2;
    app.flush();
    peer.api.own.value = 8;
    app.flush();
    overflow.value = 40;
    app.flush();
    check(updates.join() === '1,7,32,40', 'stale sibling edge or lost overflow subscription');
    mode.value = 17;
    app.flush();
    overflow.value = 41;
    app.flush();
    own.value = 11;
    app.flush();
    check(updates.join() === '1,7,32,40,10,11', 'failed to restore local reads');
    app.destroy();
  }));

test('wrapping a generated renderer keeps the wrapper and its lifecycle on every direct update', async (t) => {
  await run(t, () => {
    const { mot, Mot, config, check, point } = scenes;
    let executions = 0;
    class Decorated extends point(mot) {
      render(context) {
        const draw = super.render(context);
        return () => {
          draw();
          context.group.position.x += 10;
          executions++;
        };
      }
    }
    const Stage = mot('scene', ({ child }) => () => {
      child(Decorated, 'part', {});
    });
    const root = Stage(config());
    const app = new Mot([root]);
    app.render();
    const part = root.childMap.part;
    for (let i = 1; i <= 40; i++) {
      part.api.x.value = i;
      app.flush();
      check(part.group.position.x === i + 10 && executions === i + 1, 'wrapper lost or replayed');
    }
    app.destroy();
    part.api.x.value = 99;
    check(part.api.x.value === 40 && executions === 41, 'retired renderer ran');
  });
});

test('initial signal props preserve own keys and read each getter once across later signal updates', async (t) => {
  await run(t, () => {
    const { mot, Mot, config, check } = scenes;
    let reads = 0;
    let snapshot;
    const Leaf = mot('three', ({ group, signal, expose }) => {
      const step = signal(0);
      expose({ step });
      return (props) => {
        check(
          Object.isFrozen(props) && Object.getPrototypeOf(props) === Object.prototype,
          'snapshot changed'
        );
        check(props.__proto__ === 11 && props.constructor === 5, 'shadowed fields lost');
        check(!snapshot || props === snapshot, 'snapshot replaced');
        snapshot = props;
        group.position.x = props.__proto__ + props.constructor + step.value;
      };
    });
    const Stage = mot('scene', ({ child }) => () => {
      child(Leaf, 'part', {
        get ['__proto__']() {
          reads++;
          return 11;
        },
        constructor: 5,
      });
    });
    const root = Stage(config());
    const app = new Mot([root]);
    app.render();
    const part = root.childMap.part;
    part.api.step.value = 7;
    app.flush();
    check(reads === 1 && part.group.position.x === 23, 're-read props or missed local signal');
    app.destroy();
  });
});

test('reentrant frame registration cannot recursively enqueue the same scene effect', (t) =>
  run(t, async () => {
    const { mot, Mot, check, config } = scenes;
    const Scene = mot('scene', ({ signal, expose, camera }) => {
      const x = signal(0);
      expose({ x });
      return () => {
        camera.position.x = x.value;
      };
    });
    const root = Scene(config());
    const app = new Mot([root]);
    app.render();
    const { x } = root.api;
    const errors = [];
    const request = window.requestAnimationFrame;
    let calls = 0;
    window.reportError = (error) => errors.push(error);
    try {
      window.requestAnimationFrame = () => {
        if (++calls > 1) throw Error('recursive frame request');
        x.value++;
        return 0;
      };
      x.value = 1;
      await Promise.resolve();
      check(
        calls === 1 && errors.length === 1 && errors[0].message === 'Cyclic reactive invalidation',
        'recursive registration was not intercepted'
      );
    } finally {
      window.requestAnimationFrame = request;
    }
    x.value = 3;
    const done = root.whenRendered();
    app.flush();
    await done;
    check(root.framesRendered === 2 && x.value === 3, 'next frame was lost');
    app.destroy();
  }));

test('a class parent changing an initially read input before commit schedules the newly mounted leaf', (t) =>
  run(t, () => {
    const { mot, Mot, ThreeStage, config, check } = scenes;
    let mounts = 0;
    const Leaf = mot('three', ({ signal, onMount, expose, group }) => {
      const x = signal(0);
      expose({ x });
      onMount(() => {
        mounts++;
      });
      return () => {
        group.position.x = x.value;
      };
    });
    class Parent extends ThreeStage {
      render() {
        return () => {
          const part = this.child(Leaf, 'item', {});
          part.api.x.value = 7;
        };
      }
    }
    const stage = new Parent(config());
    const app = new Mot([stage]);
    app.render();
    const part = stage.childMap.item;
    check(mounts === 1 && part.group.position.x === 0, 'unexpected initial pose');
    app.flush();
    check(mounts === 1 && part.group.position.x === 7 && stage.framesRendered === 2, 'missed first write');
    app.destroy();
  }));
