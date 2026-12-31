import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fixture = `
  import { Mot } from 'motmot/core';
  import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
  import { ThreeStage, ThreeComponent } from './src/index.ts';

  const plane = () => new PlaneGeometry(0.6, 0.6);
  const ink = () => new MeshBasicMaterial();

  class Tile extends ThreeComponent {
    state = { y: 0 };
    render({ shared, group }) {
      this.mesh = new Mesh(shared(plane), shared(ink));
      group.add(new Group().add(this.mesh));
      return () => group.position.set(this.props.x, this.state.y, 0);
    }
  }
  class Replacement extends Tile {}

  class Row extends ThreeComponent {
    state = { replace: false };
    render() {
      return () => {
        this.left = this.child(this.state.replace ? Replacement : Tile, 'left', { x: -1 });
        this.right = this.child(Tile, 'right', { x: 1 });
      };
    }
  }

  class Instances extends ThreeComponent {
    render({ group, own, shared }) {
      this.mesh = own(new InstancedMesh(shared(plane), shared(ink), 2));
      this.mesh.setMatrixAt(0, new Matrix4().makeTranslation(-1, 0, 0));
      this.mesh.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, 0));
      group.add(this.mesh);
      return () => {};
    }
  }

  class Stage extends ThreeStage {
    render({ scene, camera, own }) {
      // One world unit at z=0 projects to 25 logical pixels.
      camera.position.z = 2;
      camera.fov = 90;
      camera.near = 0.1;
      camera.far = 4;
      this.cover = new Mesh(own(plane()), own(ink()));
      this.cover.position.set(-0.5, 0, 1);
      return () => {
        this.row = this.child(this.props.instances ? Instances : Row, 'row', {});
        if (this.props.cover) scene.add(this.cover);
      };
    }
  }

  export function mount(props = {}) {
    const canvas = document.createElement('canvas');
    const stage = new Stage({ canvas, width: 100, height: 100, pixelRatio: 2 });
    const app = new Mot([stage]);
    app.render(props);
    return { stage, row: stage.row, app };
  }
`;

let browser;
let bundle;
before(async () => {
  const result = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'fixture',
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, check) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addScriptTag({ content: bundle });
  return page.evaluate(check);
}

test('logical picks follow the innermost component across batching, incremental moves and key replacement', async (t) => {
  const result = await run(t, async () => {
    const { stage, row, app } = fixture.mount();
    const first = row.left;
    const matches = (x, y, tile) => {
      const pick = stage.pickObject(x, y);
      return pick?.component === tile && pick.mesh === tile.mesh && pick.hit.object === pick.mesh;
    };
    const initial = [stage.stats.instances, matches(25, 50, first), matches(75, 50, row.right)];
    await first.setState({ y: 1 });
    const moved = [stage.stats.incremental, !stage.pickObject(25, 50), matches(25, 25, first)];
    await row.setState({ replace: true });
    const replaced = [row.left !== first, !stage.pickObject(25, 25, first.mesh), matches(25, 50, row.left)];
    stage.batching = false;
    await stage.invalidate();
    const plain = [stage.stats.instances, matches(25, 50, row.left)];
    app.destroy();
    return { initial, moved, replaced, plain, destroyed: !stage.pickObject(25, 50) };
  });
  assert.deepEqual(result, {
    initial: [2, true, true],
    moved: [true, true, true],
    replaced: [true, true, true],
    plain: [0, true],
    destroyed: true,
  });
});

test('bare meshes occlude components unless excluded by scope, visibility, camera layers or near/far clipping', async (t) => {
  const result = await run(t, async () => {
    const { stage, row, app } = fixture.mount({ cover: true });
    const { cover } = stage;
    const target = (scope) => {
      const pick = stage.pickObject(25, 50, scope);
      if (!pick) return 'none';
      if (pick.component === row.left) return 'left';
      if (pick.component === undefined && pick.mesh === cover) return 'cover';
      return 'unexpected';
    };
    const picks = [target(), target(row.group)];
    cover.material.visible = false;
    picks.push(target());
    cover.material.visible = true;
    cover.layers.set(1);
    picks.push(target());
    cover.layers.set(0);
    cover.position.set(-0.025, 0, 1.95);
    await stage.invalidate();
    picks.push(target());
    row.group.visible = false;
    cover.position.set(-2.5, 0, -3);
    await stage.invalidate();
    picks.push(target(), target(row.left.mesh));
    app.destroy();
    return picks;
  });
  assert.deepEqual(result, ['cover', 'left', 'left', 'left', 'left', 'none', 'none']);
});

test('user InstancedMesh returns the original instanceId and owning component', async (t) => {
  const result = await run(t, () => {
    const { stage, row, app } = fixture.mount({ instances: true });
    const picks = [25, 75].map((x) => {
      const { hit, component, mesh } = stage.pickObject(x, 50);
      return [hit.instanceId, mesh === row.mesh, component === row];
    });
    app.destroy();
    return picks;
  });
  assert.deepEqual(result, [
    [0, true, true],
    [1, true, true],
  ]);
});
