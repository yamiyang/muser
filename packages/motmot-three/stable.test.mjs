import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: `module.exports = {
        ...require('./dist/index.js'), ...require('motmot/core'), THREE: require('three')
      };`,
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    // The CommonJS package and app must share the browser's Three.js constructors.
    alias: { three: fileURLToPath(import.meta.resolve('three')) },
    write: false,
    format: 'iife',
    globalName: 'stable',
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, scenario) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(exercise, scenario);
}

test('a repeated batch rechecks dependencies, local transforms, materials and new children', (t) =>
  run(t, 'edit'));
test('a repeated batch handles a manual matrix and a custom draw hook', (t) => run(t, 'matrix'));
test('a failed batch can hide, restore and remove its last sibling without stale pixels', (t) =>
  run(t, 'tail'));
test('a repeated batch handles interruption, late hooks, parent replacement and disposal', (t) =>
  run(t, 'retry'));

async function exercise(scenario) {
  const { ThreeComponent, ThreeStage, Mot, THREE } = stable;
  const check = (value, reason) => {
    if (!value) throw Error(reason);
  };
  const n = 256;
  const plane = () => new THREE.PlaneGeometry(0.32, 0.32);
  const red = () => new THREE.MeshBasicMaterial({ color: 0xff0000 });
  const green = () => new THREE.MeshBasicMaterial({ color: 0x00ff00 });
  const fault = Error('interrupted');
  let failing;
  class Mark extends ThreeComponent {
    render({ group, shared }) {
      group.add(new THREE.Mesh(shared(plane), shared(green)));
      return () => group.position.set(0, 0.35, 0);
    }
  }
  class Cell extends ThreeComponent {
    state = { value: 0, alternate: 0, switched: false };
    runs = 0;
    released = 0;
    retired = 0;
    destroyed() {
      this.retired++;
    }
    render({ group, shared, own }) {
      const mesh = (this.mesh = new THREE.Mesh(shared(plane), shared(red)));
      group.add(mesh);
      own({ dispose: () => this.released++ });
      return () => {
        this.runs++;
        const i = this.props.i;
        const v = this.state.switched ? this.state.alternate : this.state.value;
        group.position.set((i % 16) - 7.5 + (v % 2 ? 0.25 : -0.25), (i >> 4) - 7.5, 0);
        group.rotation.z = v / 1000;
        if (this === failing) throw fault;
        if (this.change) this.change(mesh, shared);
        if (this.mark) this.child(Mark, 'mark', {});
      };
    }
  }
  class Row extends ThreeComponent {
    state = { count: n };
    render() {
      return () => {
        for (let i = 0; i < this.state.count; i++) this.child(Cell, String(i), { i });
      };
    }
  }
  class Grid extends ThreeStage {
    state = { key: 'a' };
    render({ camera }) {
      camera.position.z = 8 / Math.tan((camera.fov * Math.PI) / 360);
      return () => this.child(Row, this.state.key, {});
    }
  }

  const canvas = document.createElement('canvas');
  const stage = new Grid({ canvas, width: 256, height: 256, pixelRatio: 1 });
  const app = new Mot([stage]);
  app.render();
  const row = stage.childMap.a;
  const cells = Object.values(row.childMap);
  const gl = canvas.getContext('webgl2');
  const data = new Uint8Array(256 * 256 * 4);
  const middle = n >> 1;
  const values = (frame, i) => frame * 3 + i;
  const queue = (frame) => cells.map((cell, i) => cell.setState({ value: values(frame, i) }));
  // Read before yielding control to Chromium. Inspect the actual WebGL
  // output as well as both public matrices on every sibling.
  function verify(frame, { alternate, edited = false, hidden = false } = {}) {
    gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, data);
    check(gl.getError() === gl.NO_ERROR, 'readback failed');
    for (let i = 0; i < n; i++) {
      const cell = cells[i];
      const value = values(frame, i);
      const v = i === middle ? alternate ?? value : value;
      check(cell.state.value === value, 'lost state ' + i);
      const x = (i % 16) * 16 + (v % 2 ? 12 : 4);
      const y = (i >> 4) * 16 + 8;
      if (hidden && i === n - 1) {
        for (let col = x & ~15; col < (x & ~15) + 16; col++)
          check(data[4 * (256 * y + col) + 3] === 0, 'stale last sibling');
        continue;
      }
      const expected = new THREE.Matrix4().makeRotationZ(v / 1000).setPosition(x / 16 - 8, y / 16 - 8, 0);
      const matches = (obj) =>
        obj.matrixWorld.elements.every((e, j) => Math.abs(e - expected.elements[j]) < 1e-10);
      check(matches(cell.group), 'group matrix ' + i);
      const moved = edited && i === middle + 1;
      if (moved) expected.multiply(new THREE.Matrix4().makeTranslation(0, 0.25, 0));
      check(matches(cell.mesh), 'mesh matrix ' + i);
      const at = (y, channel) => data[4 * (256 * y + x) + channel];
      const greenMesh = moved && scenario === 'edit';
      check(at(y + (moved ? 4 : 0), greenMesh ? 1 : 0) === 255, 'missing draw ' + i);
      check(
        at(y + 5, 1) === (greenMesh || (edited && scenario === 'edit' && i === 0) ? 255 : 0),
        'wrong extra draw ' + i
      );
      check(data[4 * (256 * y + (x ^ 8)) + 3] === 0, 'stale draw ' + i);
    }
  }
  async function step(frame, options) {
    const pending = queue(frame);
    app.flush();
    verify(frame, options);
    await Promise.all(pending);
  }
  for (let frame = 1; frame <= 10; frame++) await step(frame);
  check(stage.stats.instances === n && cells.every((c) => c.runs === 11), 'unstable fixture');
  check(stage.stats.compiledInstances === n, 'expected compiled run');
  const cell = cells[middle];
  if (scenario === 'edit') {
    cells[0].mark = true;
    cells[middle + 1].change = (mesh, shared) => {
      mesh.position.y = 0.25;
      mesh.material = shared(green);
    };
    const pending = queue(11);
    pending.push(cell.setState({ switched: true, alternate: 8 }));
    app.flush();
    verify(11, { alternate: 8, edited: true });
    await Promise.all(pending);
    const mark = cells[0].childMap.mark;
    const runs = cell.runs;
    await step(12, { alternate: 8, edited: true });
    check(cell.runs === runs, 'stale dependency');
    const next = cell.setState({ alternate: 9 });
    app.flush();
    verify(12, { alternate: 9, edited: true });
    await next;
    check(cell.runs === runs + 1, 'new dependency missed');
    cells[0].mark = false;
    cells[middle + 1].change = (mesh, shared) => {
      mesh.position.y = 0;
      mesh.material = shared(red);
    };
    await step(13, { alternate: 9 });
    check(mark.disposed && !mark.group.parent, 'nested child leaked');
  } else if (scenario === 'matrix') {
    const target = cells[middle + 1];
    target.change = (mesh) => {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeTranslation(0, 0.25, 0);
      mesh.matrixWorldNeedsUpdate = true;
    };
    await step(11, { edited: true });
    let draws = 0;
    target.change = (mesh) => {
      mesh.matrixAutoUpdate = true;
      mesh.onBeforeRender = () => draws++;
    };
    await step(12);
    check(draws === 1, 'custom draw hook skipped');
  } else {
    let hooks = '';
    const last = cells[n - 1];
    if (scenario === 'tail') {
      last.change = (mesh) => (mesh.visible = false);
    } else {
      cell.beforeRender = () => (hooks += 'B');
      cell.updated = () => (hooks += 'U');
    }
    const count = stage.framesRendered;
    failing = cell;
    const results = Promise.allSettled(queue(11));
    let thrown;
    try {
      app.flush();
    } catch (e) {
      thrown = e;
    }
    check(thrown === fault && stage.framesRendered === count, 'failed frame submitted');
    check(
      (await results).every((r) => r.status === 'rejected' && r.reason === fault),
      'bad rejection'
    );
    failing = undefined;
    const retry = cell.setState({ value: values(11, middle) });
    app.flush();
    verify(11, { hidden: scenario === 'tail' });
    await retry;
    if (scenario === 'tail') {
      last.change = (mesh) => (mesh.visible = true);
      for (let frame = 12; frame <= 22; frame++) await step(frame);
      // Only the final mesh invalidates this frame. All prior changes
      // must still reach WebGL if the batch falls back to a full pass.
      last.change = (mesh) => (mesh.visible = false);
      await step(23, { hidden: true });
      last.change = (mesh) => (mesh.visible = true);
      for (let frame = 24; frame <= 34; frame++) await step(frame);
      const runs = cells.map((c) => c.runs);
      const pending = queue(35);
      pending.push(row.setState({ count: n - 1 }));
      app.flush();
      verify(35, { hidden: true });
      await Promise.all(pending);
      check(last.disposed && last.runs === runs[n - 1] && last.released === 1, 'last sibling not retired');
      check(
        cells.slice(0, -1).every((c, i) => c.runs === runs[i] + 1),
        'unexpected redraw'
      );
    } else {
      check(hooks === 'BBU', 'late hooks ' + hooks);
      const pending = queue(12);
      pending.push(stage.setState({ key: 'b' }));
      app.flush();
      await Promise.all(pending);
      check(row.disposed && hooks === 'BBU', 'retired child updated');
      const replacements = Object.values(stage.childMap.b.childMap);
      check(replacements.length === n && replacements.every((c) => c.state.value === 0), 'state leaked');
      const canceled = replacements.map((c) => c.setState({ value: 1 }));
      app.destroy();
      await Promise.all(canceled);
      check(
        replacements.every((c) => c.runs === 1 && c.released === 1 && c.retired === 1),
        'late update'
      );
    }
  }
  app.destroy();
  app.destroy();
  check(
    cells.every((c) => c.disposed && !c.group.parent && c.released === 1 && c.retired === 1),
    'cleanup'
  );
}
