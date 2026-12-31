import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Sample the middle of each wheel during frame submission, before the browser
// discards the back buffer. Each letter is one actual pixel, in car order.
const fixture = `
  import { ThreeStage, ThreeComponent, ThreeElement } from './src/index.ts';
  import { Element, Mot, useElement } from 'motmot/core';
  import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

  const resources = [];
  function resource(value) {
    const record = { disposals: 0 };
    resources.push(record);
    value.addEventListener('dispose', () => record.disposals++);
    return value;
  }
  const geometry = () => resource(new PlaneGeometry(0.5, 0.5));
  const colors = [0xff0000, 0x00ff00, 0x0000ff];
  const materials = colors.map(color => () => resource(new MeshBasicMaterial({ color })));

  class Part extends ThreeComponent {
    hooks = [];
    releases = 0;

    created() { this.hooks.push('create'); }
    beforeRender() { this.hooks.push('before'); }
    rendered() { this.hooks.push('mount'); }
    updated() { this.hooks.push('update'); }
    destroyed() {
      this.hooks.push('destroy');
      if (this.breakCleanup) throw Error('cleanup failed');
    }

    track(own) {
      own({ dispose: () => this.releases++ });
    }
  }

  class Wheel extends Part {
    state = { color: 0 };
    render({ group, own, shared }) {
      this.track(own);
      const palette = materials.map(factory => shared(factory));
      this.mesh = new Mesh(shared(geometry), palette[0]);
      group.add(this.mesh);
      return () => {
        const color = this.props.forced ?? this.props.mirror?.state.color ?? this.state.color;
        if (this.fail) throw Error('wheel update failed');
        this.mesh.material = palette[color];
      };
    }
    rendered() {
      super.rendered();
      if (this.props.wake) this.followUp = this.setState({ color: 1 });
    }
  }

  class Spare extends Wheel {
    state = { color: 2 };
  }

  class Car extends Part {
    state = { forced: null, spare: false, duplicate: false, linked: false };
    render({ own }) {
      this.track(own);
      return () => {
        // Omit optional props entirely when the corresponding source is absent.
        const props = { wake: this.props.wake };
        if (this.state.forced !== null) props.forced = this.state.forced;
        const front = this.child(this.state.spare ? Spare : Wheel, 'front', props);
        if (this.state.spare) this.lastSpare = front;
        front.group.position.y = 0.5;
        const rear = this.child(Wheel, this.state.duplicate ? 'front' : 'rear',
          this.state.linked ? { mirror: front } : {});
        rear.group.position.y = -0.5;
      };
    }
  }

  class Fleet extends ThreeStage {
    state = { ids: ['a', 'b'] };
    samples = [];
    render({ scene, camera }) {
      this.scene = scene;
      camera.position.z = 1 / Math.tan(camera.fov * Math.PI / 360);
      return () => {
        this.state.ids.forEach((id, i) => {
          const car = this.child(Car, id, { wake: id === 'wake' });
          car.group.position.x = 2 * i - 1;
        });
      };
    }
    rendered() { this.sample(); }
    updated() { this.sample(); }
    sample() {
      const gl = this.canvas.getContext('webgl2');
      const pixel = new Uint8Array(4);
      let frame = '';
      for (const x of [50, 150]) {
        for (const y of [75, 25]) {
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const rgb = (pixel[0] << 16) | (pixel[1] << 8) | pixel[2];
          frame += rgb === 0 ? '-' : ('RGB'[colors.indexOf(rgb)] ?? '?');
        }
      }
      this.samples.push(frame);
    }
  }

  let last;
  const allocate = () => (last = resource(new PlaneGeometry()));
  const alias = () => last;
  class SharedPair extends ThreeComponent {
    render({ shared }) {
      this.first = shared(allocate);
      this.second = shared(alias);
      return () => {};
    }
  }

  class AliasStage extends ThreeStage {
    state = { show: true };
    render() {
      return () => {
        if (this.state.show) this.child(SharedPair, 'pair', {});
      };
    }
  }

  export function renderAPI(legacy) {
    const log = [];
    class Part extends ThreeComponent {
      state = { angle: 0 };
      createObject({ group, own }) {
        log.push('part setup');
        own({ dispose: () => log.push('part release') });
        return () => { group.rotation.y = this.state.angle; };
      }
    }
    class Stage extends ThreeStage {
      createScene({ scene, camera, own }) {
        log.push('stage setup');
        own({ dispose: () => log.push('stage release') });
        return () => {
          const part = this.child(Part, 'part', {});
          if (part.group.parent !== scene || !camera.isPerspectiveCamera) throw Error('wrong context');
        };
      }
    }
    if (!legacy) {
      // New and legacy names can coexist during a migration.
      Part.prototype.render = Part.prototype.createObject;
      Stage.prototype.render = Stage.prototype.createScene;
      Part.prototype.createObject = Stage.prototype.createScene = () => { throw Error('extra setup'); };
    }
    const { app, stage } = mount([], Stage);
    return { app, stage, log };
  }

  export async function interruptReplacement(phase) {
    const hooks = [], releases = [], parts = [];
    const asset = () => ({ dispose: () => releases.push('shared') });
    class Original extends ThreeComponent {
      created() { parts.push(this); }
      render({ shared, own }) {
        this.asset = shared(asset);
        const key = this instanceof Replacement ? 'new' : 'old';
        own({ dispose: () => releases.push(key) });
        return () => {};
      }
      destroyed() {
        hooks.push(this instanceof Replacement ? 'new' : 'old');
        if (phase === 'retire' && this === parts[0]) app.destroy();
      }
    }
    class Replacement extends Original {
      created() {
        super.created();
        if (phase === 'created') app.destroy();
      }
      render(context) {
        const draw = super.render(context);
        if (phase === 'render') app.destroy();
        if (phase === 'factory') context.shared(() => {
          app.destroy();
          return { dispose: () => releases.push('late') };
        });
        if (phase === 'own' || phase === 'alias') {
          app.destroy();
          context.own(phase === 'alias' ? this.asset : { dispose: () => releases.push('late') });
        }
        return draw;
      }
      rendered() { if (phase === 'rendered') app.destroy(); }
    }
    class Holder extends ThreeComponent {
      state = { swap: false };
      render() {
        return () => {
          const Child = this.state.swap ? Replacement : Original;
          this.child(Child, 'item', {});
          if (phase === 'retire') this.child(Child, 'other', {});
        };
      }
      destroyed() { hooks.push('holder'); }
    }
    class Stage extends ThreeStage {
      render() { return () => this.child(Holder, 'holder', {}); }
      destroyed() { hooks.push('stage'); }
    }
    const { app, stage } = mount([], Stage);
    const holder = stage.childMap.holder;
    const [result] = await Promise.allSettled([holder.setState({ swap: true })]);
    app.destroy();
    const closed = [...parts, holder].every(node => node.disposed && !node.group.parent)
      && !Object.keys(holder.childMap).length && !Object.keys(stage.childMap).length;
    return { hooks, releases: releases.sort(), closed, error: result.reason?.message ?? null };
  }

  class Preview extends ThreeElement {
    render({ camera }) {
      camera.position.z = 1 / Math.tan(camera.fov * Math.PI / 360);
      return () => this.child(Car, 'car', {});
    }
  }

  class Board extends Element {
    state = { hidden: false };
    render() {
      const preview = useElement(Preview, { key: 'model', width: 200, height: 100 });
      return () => preview({}).paste({ x: this.state.hidden ? 200 : 0 });
    }
  }

  export function mount(ids = ['a', 'b'], Component = Fleet) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const stage = new Component({ canvas, width: 200, height: 100, pixelRatio: 1 });
    if (stage instanceof Fleet) stage.state.ids = ids;
    const app = new Mot([stage]);
    app.render();
    return { app, stage, samples: stage.samples, releases: () => resources.map(r => r.disposals) };
  }
  export { AliasStage, Board };
`;

let browser;
let bundle;
before(async () => {
  const buildResult = await build({
    stdin: { contents: fixture, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'nesting',
  });
  bundle = buildResult.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => browser?.close());

async function run(t, check) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addScriptTag({ content: bundle });
  return page.evaluate(check);
}

const mounted = ['create', 'before', 'mount'];
const unmounted = [...mounted, 'destroy'];

test('destroy during a keyed replacement releases both generations before their parent', async (t) => {
  const runs = await run(t, async () => {
    const results = {};
    for (const phase of ['created', 'render', 'rendered', 'factory', 'own', 'alias', 'retire'])
      results[phase] = await nesting.interruptReplacement(phase);
    return results;
  });
  for (const [phase, result] of Object.entries(runs)) {
    assert.equal(result.closed, true, phase);
    const children = phase === 'retire' ? ['new', 'new', 'old', 'old'] : ['new', 'old'];
    assert.deepEqual(result.hooks.slice(0, -2).sort(), children, phase);
    assert.deepEqual(result.hooks.slice(-2), ['holder', 'stage'], phase);
    const expected = ['old', 'shared'];
    if (phase !== 'created') expected.push('new');
    if (phase === 'retire') expected.push('old', 'new');
    if (phase === 'factory' || phase === 'own') expected.push('late');
    assert.deepEqual(result.releases, expected.sort(), phase);
    const late = ['factory', 'own', 'alias'].includes(phase);
    assert.equal(result.error, late ? 'Cannot acquire resources after destroy' : null, phase);
  }
});

test('render and legacy setup names initialize once and dispose exactly once', async (t) => {
  const result = await run(t, async () => {
    const runs = [];
    for (const legacy of [false, true]) {
      const { app, stage, log } = nesting.renderAPI(legacy);
      const part = stage.childMap.part;
      await part.setState({ angle: 0.75 });
      await stage.invalidate();
      runs.push([log, stage.childMap.part === part, part.group.rotation.y]);
      app.destroy();
      app.destroy();
    }
    return runs;
  });
  const expected = [['stage setup', 'part setup', 'part release', 'stage release'], true, 0.75];
  assert.deepEqual(result, [expected, expected]);
});

test('equal keys in different parents have independent state, groups, hooks and pixel output', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount();
    const { a, b } = stage.childMap;
    const left = a.childMap.front;
    const right = b.childMap.front;
    const related = [
      left !== right,
      left.group !== right.group,
      left.state !== right.state,
      left.view.parent === a && right.view.parent === b,
      left.mesh.geometry === right.mesh.geometry,
      left.mesh.material === right.mesh.material,
    ];
    await Promise.all([
      left.setState({ color: 1 }),
      left.setState({ color: 2 }),
      right.setState({ color: 1 }),
    ]);
    await right.setState({ color: 1, unused: true });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const hooks = [left, right, b.childMap.rear].map((wheel) => wheel.hooks.slice());
    const pending = [left.setState({ color: 1 }), b.childMap.rear.setState({ color: 2 })];
    app.flush();
    await Promise.all(pending);
    app.destroy();
    return { related, hooks, samples };
  });
  assert.deepEqual(result.related, Array(6).fill(true));
  const updated = [...mounted, 'before', 'update'];
  assert.deepEqual(result.hooks, [updated, updated, mounted]);
  assert.deepEqual(result.samples, ['RRRR', 'BRGR', 'GRGB']);
});

test('a parent override switches the child dependency without losing private state', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount();
    const { a } = stage.childMap;
    const wheel = a.childMap.front;
    await a.setState({ forced: 1 });
    await wheel.setState({ color: 2 });
    const hiddenState = wheel.state.color;
    await a.setState({ forced: null });
    wheel.state.color = 0;
    app.flush();
    app.destroy();
    return { hiddenState, samples };
  });
  assert.equal(result.hiddenState, 2);
  assert.deepEqual(result.samples, ['RRRR', 'GRRR', 'BRRR', 'RRRR']);
});

test('reordering, removing a dirty subtree and reinserting its key never transfer state', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples, releases } = nesting.mount();
    const { a, b } = stage.childMap;
    const wheel = a.childMap.front;
    const old = [a, wheel, a.childMap.rear];
    await Promise.all([wheel.setState({ color: 2 }), stage.setState({ ids: ['b', 'a'] })]);
    const same = stage.childMap.a === a && stage.childMap.b === b && a.childMap.front === wheel;
    await Promise.all([wheel.setState({ color: 1 }), stage.setState({ ids: ['b'] })]);
    const gone = !stage.childMap.a && !a.group.parent && old.every((part) => part.disposed);
    const during = releases();
    await stage.setState({ ids: ['a', 'b'] });
    const fresh = stage.childMap.a !== a && stage.childMap.a.childMap.front !== wheel;
    await wheel.setState({ color: 2 });
    await b.childMap.rear.setState({ color: 1 });
    app.destroy();
    app.destroy();
    return {
      same,
      gone,
      fresh,
      samples,
      during,
      after: releases(),
      disposed: old.map((part) => [part.releases, part.hooks.filter((h) => h === 'destroy').length]),
    };
  });
  assert.equal(result.same, true);
  assert.equal(result.gone, true);
  assert.equal(result.fresh, true);
  assert.deepEqual(result.samples, ['RRRR', 'RRBR', 'RR--', 'RRRR', 'RRRG']);
  assert.deepEqual(result.disposed, [
    [1, 1],
    [1, 1],
    [1, 1],
  ]);
  assert.deepEqual(result.during, [0, 0, 0, 0]);
  assert.deepEqual(result.after, [1, 1, 1, 1]);
});

test('changing one keyed component type destroys only that instance', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount();
    const { a } = stage.childMap;
    const { front, rear } = a.childMap;
    await a.setState({ spare: true });
    const spare = a.childMap.front;
    await spare.setState({ color: 1 });
    await a.setState({ spare: false });
    const stable = a.childMap.rear === rear && !rear.disposed;
    const stale = [front, spare].map((part) => [part.disposed, part.releases, !part.group.parent]);
    const fresh = a.childMap.front !== front && a.childMap.front !== spare;
    app.destroy();
    return { samples, stale, stable, fresh, original: front.hooks, rear: rear.hooks };
  });
  assert.equal(result.stable && result.fresh, true);
  assert.deepEqual(result.original, unmounted);
  assert.deepEqual(result.rear, unmounted);
  assert.deepEqual(result.stale, [
    [true, 1, true],
    [true, 1, true],
  ]);
  assert.deepEqual(result.samples, ['RRRR', 'BRRR', 'GRRR', 'RRRR']);
});

test('duplicate keys reject the frame without removing a previously committed sibling', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount();
    const { a, b } = stage.childMap;
    const { front, rear } = a.childMap;
    await rear.setState({ color: 2 });
    const errors = [];
    for (const [host, bad, good] of [
      [stage, { ids: ['a', 'a'] }, { ids: ['a', 'b'] }],
      [a, { duplicate: true, spare: true }, { duplicate: false, spare: false }],
    ]) {
      try {
        await host.setState(bad);
      } catch (e) {
        errors.push(e.message);
      }
      await host.setState(good);
    }
    const stable =
      stage.childMap.b === b &&
      a.childMap.rear === rear &&
      a.childMap.front === front &&
      !front.disposed &&
      !rear.disposed;
    app.destroy();
    return { errors, stable, samples };
  });
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0], /duplicate/i);
  assert.match(result.errors[1], /duplicate/i);
  assert.equal(result.stable, true);
  assert.deepEqual(result.samples, ['RRRR', 'RBRR', 'RBRR', 'RBRR']);
});

test('failed nested updates reject all frame waiters and retry the same state', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount();
    const left = stage.childMap.a.childMap.front;
    const right = stage.childMap.b.childMap.front;
    right.fail = true;
    const waiters = await Promise.allSettled([left.setState({ color: 1 }), right.setState({ color: 2 })]);
    right.fail = false;
    await right.setState({ color: 2 });
    const same = stage.childMap.b.childMap.front === right;
    app.destroy();
    return { failures: waiters.map((r) => r.reason?.message), same, samples, hooks: right.hooks };
  });
  assert.deepEqual(result.failures, ['wheel update failed', 'wheel update failed']);
  assert.equal(result.same, true);
  assert.deepEqual(result.samples, ['RRRR', 'GRBR']);
  assert.deepEqual(result.hooks, [...mounted, 'before', 'before', 'update', 'destroy']);
});

test('mount-time state schedules another frame and destroying a pending update settles it once', async (t) => {
  const result = await run(t, async () => {
    const { stage, app, samples } = nesting.mount(['wake', 'b']);
    const left = stage.childMap.wake.childMap.front;
    await left.followUp;
    const pending = left.setState({ color: 2 });
    app.destroy();
    app.destroy();
    await pending;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { samples, hooks: left.hooks, releases: left.releases };
  });
  assert.deepEqual(result.samples, ['RRRR', 'GRRR']);
  assert.deepEqual(result.hooks, [...mounted, 'before', 'update', 'destroy']);
  assert.equal(result.releases, 1);
});

test('distinct stages own separate caches and cleanup continues past a throwing hook', async (t) => {
  const result = await run(t, async () => {
    const first = nesting.mount();
    const second = nesting.mount();
    const { a, b } = first.stage.childMap;
    const all = [a, b, ...Object.values(a.childMap), ...Object.values(b.childMap)];
    a.childMap.front.breakCleanup = true;
    let error;
    try {
      first.app.destroy();
    } catch (e) {
      error = e.message;
    }
    first.app.destroy();
    const during = first.releases();
    await second.stage.childMap.a.childMap.rear.setState({ color: 2 });
    second.app.destroy();
    return {
      error,
      during,
      final: second.releases(),
      samples: second.samples,
      hooks: all.map((part) => part.hooks),
      releases: all.map((part) => part.releases),
    };
  });
  assert.equal(result.error, 'cleanup failed');
  assert.deepEqual(result.during, [1, 1, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(result.final, Array(8).fill(1));
  assert.deepEqual(result.hooks, Array(6).fill(unmounted));
  assert.deepEqual(result.releases, Array(6).fill(1));
  assert.deepEqual(result.samples, ['RRRR', 'RBRR']);
});

test('a sibling state subscription follows the current keyed instance and is removed with its prop', async (t) => {
  const samples = await run(t, async () => {
    const { app, stage, samples } = nesting.mount();
    const { a } = stage.childMap;
    const { front, rear } = a.childMap;
    await a.setState({ linked: true });
    await front.setState({ color: 1 });
    await a.setState({ spare: true });
    await rear.setState({ color: 1 });
    await a.setState({ linked: false });
    await a.childMap.front.setState({ color: 0 });
    app.destroy();
    return samples;
  });
  assert.deepEqual(samples, ['RRRR', 'RRRR', 'GGRR', 'BBRR', 'BGRR', 'RGRR']);
});

test('a resource cached through two factories is disposed once and cannot be resurrected', async (t) => {
  const result = await run(t, async () => {
    const { app, stage, releases } = nesting.mount([], nesting.AliasStage);
    const original = stage.childMap.pair;
    await stage.setState({ show: false });
    const during = releases();
    await stage.setState({ show: true });
    const next = stage.childMap.pair;
    app.destroy();
    return {
      same: original.first === original.second && next.first === next.second,
      fresh: original.first !== next.first,
      during,
      after: releases(),
    };
  });
  assert.deepEqual(result, { same: true, fresh: true, during: [1], after: [1, 1] });
});

test('a nested wheel inside a 2D board stays reactive and retains state across clipping', async (t) => {
  const result = await run(t, async () => {
    const { app, stage } = nesting.mount([], nesting.Board);
    const model = stage.childMap.model;
    const wheel = model.childMap.car.childMap.front;
    const pixel = () => Array.from(stage.canvas.getContext('2d').getImageData(100, 25, 1, 1).data);
    const samples = [pixel()];
    await wheel.setState({ color: 1 });
    samples.push(pixel());
    await stage.setState({ hidden: true });
    await wheel.setState({ color: 2 });
    await stage.setState({ hidden: false });
    samples.push(pixel());
    app.destroy();
    return { samples, hooks: wheel.hooks };
  });
  assert.deepEqual(result.samples, [
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 255, 255],
  ]);
  assert.deepEqual(result.hooks, [...mounted, 'before', 'update', 'before', 'update', 'destroy']);
});

test('a failed ancestor declaration rolls back an already mounted replacement in a descendant', async (t) => {
  const result = await run(t, async () => {
    const { app, stage, samples } = nesting.mount();
    const { a, b } = stage.childMap;
    const old = a.childMap.front;
    await old.setState({ color: 1 });
    // The first car successfully declares a spare before its parent rejects the second key.
    const failed = await Promise.allSettled([
      a.setState({ spare: true }),
      stage.setState({ ids: ['a', 'a'] }),
    ]);
    const spare = a.lastSpare;
    const restored = old === a.childMap.front && !old.disposed && old.group.parent === a.group;
    const rolledBack = spare.disposed && !spare.group.parent && spare.releases === 1;
    await Promise.all([a.setState({ spare: false }), stage.setState({ ids: ['a', 'b'] })]);
    const stable = old === a.childMap.front && stage.childMap.b === b;
    await old.setState({ color: 2 });
    app.destroy();
    return {
      failed: failed.map((value) => value.status),
      samples,
      restored,
      rolledBack,
      stable,
      hooks: spare.hooks,
      releases: [old.releases, spare.releases],
    };
  });
  assert.deepEqual(result.failed, ['rejected', 'rejected']);
  assert.equal(result.restored, true);
  assert.equal(result.rolledBack, true);
  assert.equal(result.stable, true);
  assert.deepEqual(result.hooks, unmounted);
  assert.deepEqual(result.releases, [1, 1]);
  assert.deepEqual(result.samples, ['RRRR', 'GRRR', 'GRRR', 'BRRR']);
});

test('a failing removal hook still retires the entire subtree and allows a same-state retry', async (t) => {
  const result = await run(t, async () => {
    const { app, stage, samples } = nesting.mount();
    const { a, b } = stage.childMap;
    const removed = [a, a.childMap.front, a.childMap.rear];
    a.childMap.front.breakCleanup = true;
    const ids = ['b'];
    const error = await stage.setState({ ids }).catch((e) => e.message);
    const retired = !stage.childMap.a && removed.every((item) => item.disposed && !item.group.parent);
    await stage.setState({ ids });
    await b.childMap.front.setState({ color: 2 });
    app.destroy();
    return {
      error,
      retired,
      samples,
      hooks: removed.map((part) => part.hooks),
      releases: removed.map((part) => part.releases),
    };
  });
  assert.equal(result.error, 'cleanup failed');
  assert.equal(result.retired, true);
  assert.deepEqual(result.samples, ['RRRR', 'RR--', 'BR--']);
  assert.deepEqual(result.hooks, Array(3).fill(unmounted));
  assert.deepEqual(result.releases, [1, 1, 1]);
});

test('fixing only an ancestor key replays unchanged descendant inputs against the restored tree', async (t) => {
  const result = await run(t, async () => {
    const { app, stage, samples } = nesting.mount();
    const { a } = stage.childMap;
    const original = a.childMap.front;
    const failed = await Promise.allSettled([
      a.setState({ spare: true, linked: true }),
      stage.setState({ ids: ['a', 'a'] }),
    ]);
    const abandoned = a.lastSpare;
    const restored = original === a.childMap.front && !original.disposed && abandoned.disposed;
    // The root alone is patched here. The child still wants the spare and a linked rear wheel.
    await stage.setState({ ids: ['a', 'b'] });
    const latest = a.childMap.front;
    const replaced = latest !== original && latest !== abandoned && original.disposed;
    await latest.setState({ color: 1 });
    app.destroy();
    return {
      failed: failed.map((r) => r.status),
      restored,
      replaced,
      samples,
      releases: [original, abandoned, latest].map((wheel) => wheel.releases),
    };
  });
  assert.deepEqual(result.failed, ['rejected', 'rejected']);
  assert.equal(result.restored, true);
  assert.equal(result.replaced, true);
  assert.deepEqual(result.samples, ['RRRR', 'BBRR', 'GGRR']);
  assert.deepEqual(result.releases, [1, 1, 1]);
});

test('logical 3D components allocate no DOM canvases when OffscreenCanvas is absent', async (t) => {
  const result = await run(t, async () => {
    Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: undefined });
    const create = document.createElement.bind(document);
    let canvases = 0;
    document.createElement = (tag, ...args) => {
      if (tag === 'canvas') canvases++;
      return create(tag, ...args);
    };
    const { app, stage, samples } = nesting.mount();
    await stage.childMap.a.childMap.front.setState({ color: 1 });
    await stage.setState({ ids: ['b'] });
    await stage.setState({ ids: ['a', 'b'] });
    app.destroy();
    return { canvases, samples };
  });
  assert.equal(result.canvases, 1);
  assert.deepEqual(result.samples, ['RRRR', 'GRRR', 'RR--', 'RRRR']);
});
