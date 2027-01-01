import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Each branch owns three columns. Both branches initially share one draw.
// Read both rows before WebGL discards the buffer so a stale slot, duplicate
// transform or wrong material is visible even when draw counts are correct.
const fixture = `
  import { Mot } from 'motmot/core';
  import { ThreeComponent, ThreeStage } from './src/index.ts';
  import { DataTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

  export const texture = () => new DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1);

  const quad = () => new PlaneGeometry(.6, .6);
  const colors = [0xff0000, 0x00ff00, 0x0000ff];
  const paints = colors.map(color => () => new MeshBasicMaterial({ color }));

  class Tile extends ThreeComponent {
    state = { shift: 0, paint: 0 };
    hooks = [];
    released = 0;
    created() { this.hooks.push('create'); }
    rendered() { this.hooks.push('mount'); }
    updated() { this.hooks.push('update'); }
    destroyed() { this.hooks.push('destroy'); }
    render({ group, shared, own }) {
      this.hooks.push('setup');
      own({ dispose: () => this.released++ });
      const palette = paints.map(factory => shared(factory));
      this.mesh = new Mesh(shared(quad), palette[0]);
      group.add(this.mesh);
      return () => {
        group.position.set(this.props.x, this.state.shift, 0);
        this.mesh.material = palette[this.state.paint];
        if (this.fail) throw Error('failed tile');
      };
    }
  }

  class Row extends ThreeComponent {
    state = { y: .5, visible: true, keys: ['a', 'b', 'c'] };
    render({ group }) {
      return () => {
        group.position.set(this.props.x, this.state.y, 0);
        group.visible = this.state.visible;
        this.state.keys.forEach((key, i) => this.child(Tile, key, { x: i - 1 }));
      };
    }
  }

  class Grid extends ThreeStage {
    render({ camera }) {
      camera.position.z = 1 / Math.tan(camera.fov * Math.PI / 360);
      return () => {
        this.child(Row, 'left', { x: -1.5 });
        this.child(Row, 'right', { x: 1.5 });
      };
    }
  }

  export function mount() {
    const canvas = document.createElement('canvas');
    const grid = new Grid({ canvas, width: 240, height: 80, pixelRatio: 1 });
    const app = new Mot([grid]);
    const frames = [];
    grid.rendered = grid.updated = () => {
      const gl = canvas.getContext('webgl2');
      const rgba = new Uint8Array(240 * 80 * 4);
      gl.readPixels(0, 0, 240, 80, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL read failed');
      const pixels = [60, 20].map(y => {
        let row = '';
        for (let x = 20; x < 240; x += 40) {
          const i = 4 * (240 * y + x);
          const rgb = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
          row += rgba[i+3] === 0 ? '-' : ('RGB'[colors.indexOf(rgb)] ?? '?');
        }
        return row;
      }).join('/');
      frames.push({ ...grid.stats, pixels });
    };
    app.render();
    return { grid, app, frames, ...grid.childMap };
  }
`;

let browser, script;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'gridTest',
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, check) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: script });
  return page.evaluate(check);
}

const initial = 'RRRRRR/------';
const mounted = ['create', 'setup', 'mount'];

test('a single transform visits only its group and mesh, including after slot compaction', async (t) => {
  const frames = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const target = right.childMap.b;
    await target.setState({ shift: -1 });
    await left.setState({ keys: ['b', 'c'] });
    await target.setState({ shift: 0 });
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => f.pixels),
    [initial, 'RRRR-R/----R-', 'RR-R-R/----R-', 'RR-RRR/------']
  );
  for (const frame of [frames[1], frames[3]]) {
    assert.equal(frame.incremental, true);
    assert.equal(frame.visitedNodes, 2);
    assert.equal(frame.updatedInstances, 1);
  }
});

test('a later rebatch in the same frame still uploads the first dirty transform', async (t) => {
  const frames = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const a = left.childMap.a;
    const c = right.childMap.c;
    await Promise.all([a.setState({ shift: -1 }), c.setState({ paint: 1 })]);
    await Promise.all([a.setState({ shift: 0 }), c.setState({ paint: 0 })]);
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => [f.calls, f.pixels]),
    [
      [1, initial],
      [2, '-RRRRG/R-----'],
      [1, initial],
    ]
  );
});

test('moving an ancestor updates every descendant, including previously culled and hidden slots', async (t) => {
  const { frames, hooks } = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const { a, b, c } = left.childMap;
    await left.setState({ y: -0.5 });
    await left.setState({ y: 10 });
    await a.setState({ paint: 1 });
    await right.childMap.c.setState({ shift: -1 });
    await left.setState({ y: 0.5 });
    await left.setState({ visible: false });
    await b.setState({ shift: -1 });
    await left.setState({ visible: true });
    app.destroy();
    return { frames, hooks: [a.hooks, b.hooks, c.hooks] };
  });
  assert.deepEqual(
    frames.map((f) => f.pixels),
    [
      initial,
      '---RRR/RRR---',
      '---RRR/------',
      '---RRR/------',
      '---RR-/-----R',
      'GRRRR-/-----R',
      '---RR-/-----R',
      '---RR-/-----R',
      'G-RRR-/-R---R',
    ]
  );
  assert.deepEqual(hooks, [
    [...mounted, 'update', 'destroy'],
    [...mounted, 'update', 'destroy'],
    [...mounted, 'destroy'],
  ]);
});

test('parent and child writes coalesce and a material switch moves only the intended tiles', async (t) => {
  const { frames, hooks } = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const { a, b, c } = left.childMap;
    const d = right.childMap.a;
    const pending = [
      a.setState({ shift: -1 }),
      a.setState({ shift: 1 }),
      left.setState({ y: -0.5 }),
      b.setState({ paint: 1 }),
      d.setState({ paint: 1 }),
    ];
    app.flush();
    await Promise.all(pending);
    await b.setState({ shift: 1 });
    await d.setState({ paint: 0 });
    await b.setState({ paint: 0 });
    await d.setState({ shift: -1 });
    app.destroy();
    return { frames, hooks: [a, b, c, d].map((tile) => tile.hooks) };
  });
  assert.deepEqual(
    frames.map((f) => [f.calls, f.pixels]),
    [
      [1, initial],
      [2, 'R--GRR/-GR---'],
      [2, 'RG-GRR/--R---'],
      [2, 'RG-RRR/--R---'],
      [1, 'RR-RRR/--R---'],
      [1, 'RR--RR/--RR--'],
    ]
  );
  assert.deepEqual(
    hooks,
    [1, 3, 0, 3].map((n) => [...mounted, ...Array(n).fill('update'), 'destroy'])
  );
});

test('reordering and retiring a dirty tile never transfer queued state to its replacement', async (t) => {
  const { frames, same, hooks, releases } = await run(t, async () => {
    const { app, left, frames } = gridTest.mount();
    const { a, b, c } = left.childMap;
    await b.setState({ shift: -1 });
    await Promise.all([b.setState({ shift: 0 }), left.setState({ keys: ['c', 'new', 'a'] })]);
    const fresh = left.childMap.new;
    const same = a === left.childMap.a && c === left.childMap.c && b.disposed && !b.group.parent;
    await Promise.all([fresh.setState({ shift: -1 }), b.setState({ paint: 2 })]);
    await left.setState({ keys: ['b', 'a', 'c'] });
    const next = left.childMap.b;
    await next.setState({ shift: -1 });
    const pending = next.setState({ paint: 1 });
    app.destroy();
    app.destroy();
    await pending;
    const tiles = [b, fresh, next];
    return {
      frames,
      same: same && next !== b,
      hooks: tiles.map((t) => t.hooks),
      releases: tiles.map((t) => t.released),
    };
  });
  assert.equal(same, true);
  assert.deepEqual(
    frames.map((f) => f.pixels),
    [initial, 'R-RRRR/-R----', initial, 'R-RRRR/-R----', initial, '-RRRRR/R-----']
  );
  assert.deepEqual(hooks, Array(3).fill([...mounted, 'update', 'destroy']));
  assert.deepEqual(releases, [1, 1, 1]);
});

test('a failed multi-branch frame retries the first edit and leaves later incremental writes usable', async (t) => {
  const { frames, errors, hooks } = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const a = left.childMap.a;
    const b = right.childMap.b;
    b.fail = true;
    const waiters = await Promise.allSettled([a.setState({ shift: -1 }), b.setState({ paint: 2 })]);
    b.fail = false;
    await b.setState({ paint: 2 });
    await a.setState({ shift: 0 });
    await b.setState({ shift: -1 });
    app.destroy();
    return { frames, errors: waiters.map((r) => r.reason?.message), hooks: b.hooks };
  });
  assert.deepEqual(errors, ['failed tile', 'failed tile']);
  assert.deepEqual(hooks, [...mounted, 'update', 'update', 'destroy']);
  assert.deepEqual(
    frames.map((f) => f.pixels),
    [initial, '-RRRBR/R-----', 'RRRRBR/------', 'RRRR-R/----B-']
  );
});

test('explicit invalidation picks up external edits and changing the draw path never revives stale slots', async (t) => {
  const frames = await run(t, async () => {
    const { app, grid, left, right, frames } = gridTest.mount();
    const a = left.childMap.a;
    const b = right.childMap.b;
    await a.setState({ shift: -1 });
    b.mesh.position.y = -1;
    await grid.invalidate();
    grid.batching = false;
    await a.setState({ shift: 0 });
    b.mesh.position.y = 0;
    grid.batching = true;
    await grid.invalidate();
    b.mesh.material.transparent = true;
    await grid.invalidate();
    b.mesh.material.transparent = false;
    await grid.invalidate();
    await b.setState({ shift: -1 });
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => [f.calls, f.pixels]),
    [
      [1, initial],
      [1, '-RRRRR/R-----'],
      [1, '-RRR-R/R---R-'],
      [6, 'RRRR-R/----R-'],
      [1, initial],
      [6, initial],
      [1, initial],
      [1, 'RRRR-R/----R-'],
    ]
  );
});

test('a shared resource can change eligibility or clipping outside the updated subtree', async (t) => {
  const frames = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const a = left.childMap.a;
    const b = right.childMap.b;
    const { material, geometry } = b.mesh;
    material.transparent = true;
    await a.setState({ shift: -1 });
    material.transparent = false;
    await a.setState({ shift: 0 });
    const bounds = geometry.boundingSphere.clone();
    geometry.boundingSphere.center.x = 20;
    await a.setState({ shift: -1 });
    geometry.boundingSphere.copy(bounds);
    await a.setState({ shift: 0 });
    await b.setState({ shift: -1 });
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => [f.calls, f.pixels, f.incremental]),
    [
      [1, initial, false],
      [6, '-RRRRR/R-----', false],
      [1, initial, false],
      [0, '------/------', false],
      [1, initial, false],
      [1, 'RRRR-R/----R-', true],
    ]
  );
});

test('manual matrices and reverse-order sparse edits take effect in the same frame', async (t) => {
  const frames = await run(t, async () => {
    const { app, left, right, frames } = gridTest.mount();
    const a = left.childMap.a;
    const b = right.childMap.c;
    const c = left.childMap.b;
    for (const tile of [a, b, c]) {
      tile.mesh.matrixAutoUpdate = false;
      tile.mesh.matrix.makeTranslation(0, -1, 0);
    }
    await Promise.all([
      b.setState({ paint: 0 }),
      b.setState({ shift: 0.01 }),
      c.setState({ shift: 0.01 }),
      a.setState({ shift: 0.01 }),
    ]);
    for (const tile of [a, b, c]) tile.mesh.matrix.identity();
    await Promise.all([b.setState({ shift: 0 }), a.setState({ shift: 0 }), c.setState({ shift: 0 })]);
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => [f.pixels, f.updatedInstances, f.incremental]),
    [
      [initial, 6, false],
      ['--RRR-/RR---R', 3, true],
      [initial, 3, true],
    ]
  );
});

test('a retained camera pass still sees external transforms, clipping and material swaps', async (t) => {
  const frames = await run(t, async () => {
    const { app, grid, left, right, frames } = gridTest.mount();
    const { camera } = grid.projection;
    const a = left.childMap.a.mesh;
    const b = right.childMap.c.mesh;
    const material = b.material;
    async function move() {
      camera.position.x += 0.005;
      await grid.invalidate();
    }
    await move();
    a.position.y = -1;
    await move();
    // A return to identity must overwrite both public Three.js matrices.
    a.position.y = 0;
    b.position.x = 30;
    await move();
    b.position.x = 0;
    await move();
    b.material = material.clone();
    b.material.color.setHex(0x00ff00);
    await move();
    b.material.dispose();
    b.material = material;
    app.destroy();
    return frames;
  });
  assert.deepEqual(
    frames.map((f) => f.pixels),
    [initial, initial, '-RRRRR/R-----', 'RRRRR-/------', initial, 'RRRRRG/------']
  );
  assert.deepEqual(
    frames.map((f) => f.incremental),
    [false, true, true, false, false, false]
  );
  assert.equal(frames[1].updatedInstances, 0);
  assert.equal(frames[2].updatedInstances, 1);
});

test('root color and texture invalidations reuse a validated list without uploading transforms', async (t) => {
  const { frames, hooks } = await run(t, async () => {
    const { app, grid, left, right, frames } = gridTest.mount();
    const { material } = left.childMap.a.mesh;
    material.color.setHex(0x00ff00);
    await grid.invalidate();
    material.color.setHex(0xffffff);
    const texture = gridTest.texture();
    texture.needsUpdate = true;
    material.map = texture;
    material.needsUpdate = true;
    await grid.invalidate();
    texture.image.data.set([255, 0, 0, 255]);
    texture.needsUpdate = true;
    await grid.invalidate();
    right.childMap.b.mesh.position.y = -1;
    await grid.invalidate();
    texture.dispose();
    const hooks = left.childMap.a.hooks;
    app.destroy();
    return { frames, hooks };
  });
  assert.deepEqual(
    frames.map((f) => [f.pixels, f.incremental, f.updatedInstances]),
    [
      [initial, false, 6],
      ['GGGGGG/------', true, 0],
      ['BBBBBB/------', true, 0],
      [initial, true, 0],
      ['RRRR-R/----R-', true, 1],
    ]
  );
  assert.deepEqual(hooks, [...mounted, 'destroy']);
});
