import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

test('4,000 wheel transforms reach WebGL with independent state and synchronous hooks', async (t) => {
  const bundle = await build({
    stdin: {
      contents: `export { Fleet, Wheel } from './bench/compare/legacy-fleet.js';
        export { Mot } from 'motmot/core';
        export { Object3D, Matrix4 } from 'three';`,
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'bulk',
  });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(exercise);
  assert.deepEqual(errors, []);
});

async function exercise() {
  const { Fleet, Wheel, Mot, Object3D, Matrix4 } = bulk;
  const count = 4000;
  const check = (ok, reason) => {
    if (!ok) throw Error(reason);
  };

  // Inspect the actual vertex buffer used by the wheel draw. A correct CPU
  // array alone would miss partial uploads lost during range coalescing.
  const matrices = new Float32Array(count * 16);
  const proto = WebGL2RenderingContext.prototype;
  let draws = 0;
  for (const name of ['drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = proto[name];
    proto[name] = function (...args) {
      if (args.at(-1) === count) {
        const slot = this.getAttribLocation(this.getParameter(this.CURRENT_PROGRAM), 'instanceMatrix');
        const buffer = this.getVertexAttrib(slot, this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
        const offset = this.getVertexAttribOffset(slot, this.VERTEX_ATTRIB_ARRAY_POINTER);
        const previous = this.getParameter(this.COPY_READ_BUFFER_BINDING);
        this.bindBuffer(this.COPY_READ_BUFFER, buffer);
        this.getBufferSubData(this.COPY_READ_BUFFER, offset, matrices);
        this.bindBuffer(this.COPY_READ_BUFFER, previous);
        check(this.getError() === this.NO_ERROR, 'Could not read wheel buffer');
        draws++;
      }
      return draw.apply(this, args);
    };
  }

  const fault = Error('interrupted wheel');
  let failing;
  Object.assign(Wheel.prototype, {
    created() {
      this.log = 'C';
    },
    beforeRender() {
      this.log += 'B';
      if (this === failing) throw fault;
    },
    rendered() {
      this.log += 'M';
    },
    updated() {
      this.log += 'U';
    },
    destroyed() {
      this.log += 'D';
    },
  });
  const stage = new Fleet({
    canvas: document.createElement('canvas'),
    width: 320,
    height: 200,
    pixelRatio: 1,
  });
  const app = new Mot([stage]);
  app.render();
  const keys = ['FL', 'FR', 'RL', 'RR'];
  const wheels = Array.from({ length: count }, (_, i) => stage.wheel(i >> 2, keys[i % 4]));
  const angles = new Float64Array(count);
  const front = 520 * 4;
  const retry = 2000;
  const car = new Object3D(),
    wheel = new Object3D(),
    world = new Matrix4();
  car.rotation.y = 0.46;

  // Only the interrupted wheel runs beforeRender twice for the last commit.
  function hooks(frame, i) {
    const prefix = 'CBM' + 'BU'.repeat(Math.min(frame, 3));
    if (frame < 4) return prefix;
    return prefix + (i === retry ? 'BBU' : 'BU');
  }

  // Identify slots by the stationary wheel centres, independently of draw order.
  function verify(frame) {
    check(draws === frame + 1 && stage.framesRendered === draws, 'Unexpected draws at ' + frame);
    const slots = new Map();
    for (let i = 0; i < matrices.length; i += 16) slots.set(matrices[i + 12] + '/' + matrices[i + 14], i);
    for (let i = 0; i < count; i++) {
      const node = wheels[i],
        side = i % 2 ? -1 : 1;
      const steer = frame && i === front ? 0.37 : 0;
      check(node.log === hooks(frame, i), 'Frame ' + frame + ' wheel ' + i + ' hooks ' + node.log);
      check(node.state.angle === angles[i] && node.state.steer === steer, 'State mismatch on ' + i);
      car.position.copy(stage.positionOf(i >> 2));
      car.updateMatrix();
      wheel.position.set(i % 4 < 2 ? -1.39 : 1.39, 0.39, side * 0.805);
      wheel.rotation.set(0, steer + (side < 0 ? Math.PI : 0), side * angles[i], 'YXZ');
      wheel.updateMatrix();
      const m = world.multiplyMatrices(car.matrix, wheel.matrix).elements;
      const offset = slots.get(Math.fround(m[12]) + '/' + Math.fround(m[14]));
      check(offset !== undefined, 'Missing wheel ' + i);
      for (let j = 0; j < 16; j++) {
        if (matrices[offset + j] !== Math.fround(m[j]))
          throw Error('Frame ' + frame + ' wheel ' + i + ' element ' + j);
      }
    }
  }
  verify(0);

  // Reverse order with a shared patch, then a permutation with repeated writes.
  const shared = { angle: 0.32 };
  angles.fill(shared.angle);
  const descending = wheels
    .slice()
    .reverse()
    .map((w) => w.setState(shared));
  descending.push(wheels[front].setState({ steer: 0.37 }));
  app.flush();
  verify(1);
  await Promise.all(descending);

  const shuffled = [];
  for (let k = 0; k < count; k++) {
    const i = (1543 * k + 137) % count;
    if (i % 97 === 0) shuffled.push(wheels[i].setState({ angle: -8 }));
    angles[i] = 0.5 + i / count;
    shuffled.push(wheels[i].setState({ angle: angles[i] }));
  }
  app.flush();
  verify(2);
  await Promise.all(shuffled);

  let parentUpdates = 0;
  stage.car(520).updated = () => parentUpdates++;
  const mixed = [];
  for (let i = 0; i < count; i++) {
    angles[i] += 1;
    mixed.push(wheels[i].setState({ angle: angles[i] }));
    if (i === front) mixed.push(stage.car(520).setState({ paint: 1 }));
  }
  app.flush();
  verify(3);
  check(parentUpdates === 1 && stage.car(520).state.paint === 1, 'Interleaved parent update');
  await Promise.all(mixed);

  failing = wheels[retry];
  angles.fill(3);
  const failures = Promise.allSettled(wheels.map((w) => w.setState({ angle: 3 })));
  let thrown;
  try {
    app.flush();
  } catch (e) {
    thrown = e;
  }
  check(thrown === fault && draws === 4, 'Failed frame submitted or did not throw');
  check(
    (await failures).every((r) => r.status === 'rejected' && r.reason === fault),
    'Lost rejection'
  );
  failing = undefined;
  const resumed = wheels[retry].setState({ angle: 3 });
  app.flush();
  verify(4);
  await resumed;

  const pending = wheels.map((w) => w.setState({ angle: 4 }));
  app.destroy();
  app.destroy();
  await Promise.all(pending);
  check(draws === 5, 'Submitted after destroy');
  wheels.forEach((w, i) =>
    check(w.disposed && !w.group.parent && w.log === hooks(4, i) + 'D', 'Bad cleanup on ' + i)
  );
}

test('swapping shared geometry while culled keeps its bounds live for sibling visibility', async () => {
  // Match the compiled renderer's Three.js constructors for identity checks.
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } = require('three');
  const { Batches } = require('./dist/batches.js');
  const { componentGroup } = require('./dist/groups.js');
  const batches = new Batches();
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 2;
  const material = new MeshBasicMaterial();
  const initial = new PlaneGeometry(0.5, 0.5).translate(20, 0, 0);
  const replacement = initial.clone();
  const a = componentGroup();
  const b = componentGroup();
  a.position.x = 10;
  const first = new Mesh(initial, material);
  const second = new Mesh(initial, material);
  a.add(first);
  b.add(second);
  scene.add(a, b);
  const frames = [];
  const renderer = {
    info: { render: { calls: 0, triangles: 0 } },
    render(drawList) {
      frames.push(drawList.children.map((node) => node.id));
    },
  };
  batches.render(renderer, scene, camera, true);
  first.geometry = second.geometry = replacement;
  batches.render(renderer, scene, camera, true, [a, b]);
  // Only A updates the shared geometry. A stays outside, but B must now draw.
  replacement.translate(-20, 0, 0);
  batches.render(renderer, scene, camera, true, [a]);
  batches.render(renderer, scene, camera, true);
  batches.dispose();
  assert.deepEqual(frames, [[], [], [second.id], [second.id]]);
});
