import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { transformPlugin } from '../../../compiler/index.mjs';

let browser, script;
before(async () => {
  const fixture = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../../../', import.meta.url)),
      contents: `
        import { Fleet } from './example/fleet.js';
        import { wheels } from './example/fleet-model.js';
        import { Mot } from 'motmot/core';
        export function setup() {
          const root=Fleet({canvas:document.createElement('canvas'),width:1280,height:900,pixelRatio:1});
          const app=new Mot([root]);
          app.render();
          const parts=[];
          for(let i=0;i<1000;i++) for(const {key} of wheels) parts.push(root.api.wheel(i,key));
          const all=t=>{
            for(let i=0;i<parts.length;i++) parts[i].angle.value=t+i*0.0001;
            app.flush();
            return root.stats.programInstances;
          };
          return {app,root,parts,all,front:root.api.car(0).childMap.FL};
        }
      `,
    },
    bundle: true,
    plugins: [transformPlugin()],
    write: false,
    format: 'iife',
    globalName: 'testing',
    minify: true,
    target: 'es2022',
  });
  script = fixture.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(() => browser?.close());

async function run(t, fn) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: script });
  return page.evaluate(fn);
}

test('reading a public group keeps updates compiled and the retained reference current', async (t) => {
  assert.deepEqual(
    await run(t, () => {
      const { app, all, front } = testing.setup();
      const counts = [all(1), all(2)];
      const group = front.group,
        angle = group.rotation.z;
      counts.push(all(3), all(4));
      const result = [counts, angle, group.rotation.z, group === front.group];
      app.destroy();
      return result;
    }),
    [[4000, 4000, 4000, 4000], 2, 4, true]
  );
});

test('an early alias keeps dense frames live', async (t) => {
  assert.deepEqual(
    await run(t, () => {
      const { app, all, front } = testing.setup();
      const group = front.group;
      const result = [all(1), all(2), group.rotation.z];
      app.destroy();
      return result;
    }),
    [4000, 4000, 2]
  );
});

test('sparse writes, a camera pass, hooks and disposal observe the current independent state', async (t) => {
  const result = await run(t, () => {
    const { root, app, all, parts, front } = testing.setup();
    const frames = [all(1), all(2)];
    parts[7].angle.value = -2;
    app.flush();
    frames.push(root.stats.programInstances);
    const sparse = [parts[0].angle.value, parts[7].angle.value];
    frames.push(all(3), all(4));
    root.api.move({ yaw: 0.11 });
    app.flush();
    frames.push(root.stats.programInstances, all(5), all(6));
    let updates = 0,
      stops = 0,
      final;
    front.updated = () => updates++;
    front.destroyed = () => {
      stops++;
      final = front.group.rotation.z;
    };
    frames.push(all(7));
    app.destroy();
    parts[0].angle.value = 99;
    return { frames, sparse, updates, stops, final, retired: parts[0].angle.value };
  });
  assert.deepEqual(result, {
    frames: [4000, 4000, 0, 4000, 4000, 0, 4000, 4000, 3999],
    sparse: [2, -2],
    updates: 1,
    stops: 1,
    final: 7,
    retired: 7,
  });
});

test('late hook rejection preserves every earlier dirty row and each independent revision', async (t) => {
  const sample = await run(t, () => {
    const { root, app, parts, all, front } = testing.setup();
    const last = root.api.car(999).childMap.RR;
    parts[0].angle.value = -1;
    app.flush();
    const revisions = () => [front.view.revision, last.view.revision];
    const before = revisions();
    const frames = [all(1), all(2), all(3)];
    const packed = revisions();
    let hits = 0;
    last.updated = () => hits++;
    frames.push(all(4));
    const after = revisions();
    const angle = front.group.rotation.z;
    app.destroy();
    return { before, packed, after, frames, hits, angle };
  });
  assert.deepEqual(sample, {
    before: [2, 1],
    packed: [5, 4],
    after: [6, 5],
    frames: [4000, 4000, 4000, 3999],
    hits: 1,
    angle: 4,
  });
});

test('destroying a still-packed tree publishes the committed pose before cleanup and releases signals', async (t) => {
  const events = await run(t, () => {
    const { app, front, all } = testing.setup();
    const observed = [];
    front.destroyed = () => {
      observed.push([front.group.rotation.z, front.api.angle.value]);
    };
    all(1);
    all(2);
    observed.push(all(3));
    app.destroy();
    front.api.angle.value = 9;
    observed.push(front.api.angle.value);
    return observed;
  });
  assert.deepEqual(events, [4000, [3, 3], 3]);
});

test('a disposed signal cannot leave a pending slot driving later dense writes', async (t) => {
  const result = await run(t, () => {
    const { app, parts, all, front } = testing.setup();
    all(1);
    const dense = all(2);
    parts[0].angle.dispose();
    const after = all(3);
    const states = [dense, after, front.group.rotation.z, parts[0].angle.value, parts[1].angle.value];
    app.destroy();
    return states;
  });
  assert.deepEqual(result, [4000, 3999, 2, 2, 3.0001]);
});
