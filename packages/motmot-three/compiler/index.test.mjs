import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Object3D } from 'three';
import { lower, motmotTransforms, transformPlugin } from './index.mjs';

// Observe the private compiler ABI without reaching into production WeakMaps.
const mock = `
  export const instructions = new WeakMap();
  export const renderTarget = (_, setup) => setup;
  export const mot = renderTarget;
  export function compiledTransform(original, signals, kernel, group, packed, loop) {
    instructions.set(original, { signals, kernel, group, packed, loop });
    return original;
  }`;
async function bundle(t, source, helper = '') {
  const dir = await mkdtemp(join(tmpdir(), 'motmot-source-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'component.ts');
  const common = join(dir, 'core.ts');
  await writeFile(file, source + "\nexport { instructions, renderTarget } from 'motmot/core';");
  await writeFile(common, mock);
  await writeFile(join(dir, 'foreign.ts'), helper);
  const buildResult = await build({
    entryPoints: [file],
    bundle: true,
    format: 'esm',
    write: false,
    alias: {
      'motmot/core': common,
      'motmot-three': common,
      motmot: common,
      three: fileURLToPath(import.meta.resolve('three')),
    },
    plugins: [transformPlugin()],
  });
  return import(
    'data:text/javascript;base64,' + Buffer.from(buildResult.outputFiles[0].contents).toString('base64')
  );
}
const signal = (value) => ({ value });

const primitive = `
  import { mot } from 'motmot-three';
  import { Mesh as Primitive, BoxGeometry, MeshBasicMaterial } from 'three';
  export { Primitive };
  export const shape = () => new BoxGeometry(), ink = () => new MeshBasicMaterial();
  export const Item = mot('three', ({group: part, signal, shared: take, expose,}) => {
    const angle = signal(0);
    expose({angle});
    part.add(new Primitive(take(shape), take(ink)));
    return () => { part.rotation.z = angle.value; };
  });`;

test('a shared mesh preserves order and the native receiver, deferring construction only with a host', async (t) => {
  const { Item, Primitive, shape, ink } = await bundle(t, primitive);
  const geometry = shape(),
    material = ink();
  t.after(() => {
    geometry.dispose();
    material.dispose();
  });
  for (const deferred of [false, true]) {
    const log = [];
    function add(mesh) {
      assert.equal(this, group);
      assert.ok(mesh instanceof Primitive);
      assert.equal(mesh.geometry, geometry);
      assert.equal(mesh.material, material);
      log.push('add');
    }
    const group = {
      rotation: {},
      get add() {
        log.push('receiver');
        return add;
      },
    };
    let state;
    const scope = {
      group,
      signal,
      expose(value) {
        state = value;
      },
      shared(factory) {
        log.push(factory);
        return factory === shape ? geometry : material;
      },
    };
    if (deferred)
      scope.__motAttach = (original, constructor, g, m) => {
        assert.equal(original, add);
        assert.equal(constructor, Primitive);
        assert.equal(g, geometry);
        assert.equal(m, material);
        log.push('defer');
      };
    const render = Item(scope);
    assert.deepEqual(log, ['receiver', shape, ink, deferred ? 'defer' : 'add']);
    state.angle.value = 1.25;
    render();
    assert.equal(group.rotation.z, 1.25);
  }
});

test('eligibility requires a standalone Three Mesh with only two shared factories and a private setup group', async () => {
  const mesh = 'part.add(new Primitive(take(shape), take(ink)));';
  for (const [from, replacement] of [
    ["from 'three'", "from 'my-three'"],
    ['Mesh as Primitive', 'Line as Primitive'],
    [mesh, 'const mesh = ' + mesh],
    [mesh, 'if (enabled) ' + mesh],
    [mesh, mesh + mesh],
    ['part.add(', 'part.parent.add('],
    ['take(shape)', 'shape()'],
    ['take(ink)', 'take(getMaterial())'],
    ['take(ink)', 'take(ink), extra'],
    ['take(ink)', 'take(part)'],
    ['take(ink)', 'take(...factories)'],
    ['expose({angle})', 'expose({angle, part})'],
    ['expose({angle})', 'expose({native:part})'],
    ['expose({angle})', 'expose({stop:()=>part.clear()})'],
    ['expose({angle})', 'take = anotherFactory'],
  ]) {
    const code = primitive.replace(from, replacement);
    assert.notEqual(code, primitive);
    const result = await lower('/tmp/test.js', code);
    assert.doesNotMatch(result.contents, /__motAttach/, replacement);
  }
  const file = fileURLToPath(new URL('../example/fleet.js', import.meta.url));
  const { contents } = await lower(file);
  assert.match(contents, /__motAttach\(group\.add, Mesh, shared\(wheelShape\), shared\(trim\)\)/);
  assert.equal(contents.match(/__motAttach\(/g).length, 1);
});

test('a literal instance declaration allows normal lowering without interpreting unknown options', async () => {
  for (const option of ['{ instance: true }', '{"instance": false}']) {
    const source = primitive.replace(/\}\);$/, '}, ' + option + ');');
    const { contents, programs } = await lower('/tmp/leaf.js', source);
    assert.deepEqual(programs, ['Item']);
    assert.ok(contents.includes(option));
    assert.match(contents, /__motAttach\(/);
  }
  for (const option of ['opts', '{instance}', '{instance:flag}', '{...opts}', '{instance:true,other:0}']) {
    const source = primitive.replace(/\}\);$/, '}, ' + option + ');');
    assert.deepEqual(await lower('/tmp/leaf.js', source), { contents: source, programs: [] });
  }
});

const retained = `
  import { mot } from 'motmot-three';
  import { Mesh, BoxGeometry, MeshBasicMaterial } from 'three';
  const shape = () => new BoxGeometry(), ink = () => new MeshBasicMaterial();
  export const Tile = mot<{}>('three', ({ group, shared, }: Scope) => {
    group.add(new Mesh(shared(shape), shared(ink),));
    return ({ x, }: Props) => { group.position.x = x; };
  }, { instance: true, });`;

test('signal-free leaves retain the original props update and require no compiler import', async (t) => {
  const file = '/app/static.tsx';
  for (const update of ['({ x, }: Props) => { group.position.x = x; }', '() => {}']) {
    const input = retained.replace('({ x, }: Props) => { group.position.x = x; }', update);
    const { contents, programs } = await lower(file, input);
    assert.deepEqual(programs, ['Tile']);
    assert.match(contents, /__motAttach\(group\.add, Mesh, shared\(shape\), shared\(ink\)\)/);
    assert.doesNotMatch(contents, /motmot\/core|compiledTransform|__motKernel/);
    assert.ok(contents.includes(update));
    assert.deepEqual(await lower(file, contents), { contents, programs: [] });
    const jsx = await motmotTransforms().transform(input + '\nexport const label = <div />;', file);
    assert.ok(jsx.code.includes('<div />'));
    assert.ok(jsx.code.includes('__motAttach'));
  }
  const { Tile } = await bundle(t, retained);
  for (const defer of [false, true]) {
    const group = new Object3D();
    const resources = [];
    const setup = {
      group,
      shared(factory) {
        const value = factory();
        resources.push(value);
        return value;
      },
    };
    let attached;
    if (defer) setup.__motAttach = (...args) => (attached = args);
    const render = Tile(setup);
    assert.equal(group.children.length, defer ? 0 : 1);
    if (defer) {
      assert.equal(attached[0], group.add);
      assert.deepEqual(attached.slice(2), resources);
    } else {
      assert.equal(group.children[0].geometry, resources[0]);
      assert.equal(group.children[0].material, resources[1]);
    }
    for (const x of [0, -1, 1.25]) {
      render({ x });
      assert.equal(group.position.x, x);
    }
    for (const resource of resources) resource.dispose();
  }
});

test('static declarations with possible target escapes and dynamic option expressions stay unchanged', async () => {
  for (const [from, to] of [
    ['group.add(', 'observe(group); group.add('],
    ['group.add(', 'const captured = () => group; group.add('],
    ['group.position.x = x', 'observe(group, x)'],
    ['group.position.x = x', 'return group'],
    ['group.position.x = x', 'group.children.pop()'],
    ['return ({ x, }', 'return async ({ x, }'],
    ['return ({ x, }: Props) =>', 'return function({ x, }: Props)'],
    ['{ instance: true, }', '{...dynamic}'],
    ['{ instance: true, }', '{instance:enabled}'],
    ['shared(ink)', 'ink()'],
    ["from 'three'", "from 'fake-three'"],
  ]) {
    const source = retained.replace(from, to);
    assert.notEqual(source, retained);
    assert.deepEqual(await lower('/app/maybe.ts', source), { contents: source, programs: [] }, to);
  }
});

test('existing declarations use live helper calls, one hoisted kernel and one import', async () => {
  for (const [path, label, call] of [
    [
      '../example/fleet.js',
      'Wheel',
      'poseWheel(group, side, axle, __motSignals[1].value, __motSignals[0].value)',
    ],
    ['../bench/motion.js', 'Particle', 'pose(group, path, __motSignals[0].value)'],
    ['../bench/churn.js', 'Cell', 'pose(group, slot, angle + __motSignals[0].value)'],
  ]) {
    const file = fileURLToPath(new URL(path, import.meta.url));
    const { contents, programs } = await lower(file);
    assert.deepEqual(programs, [label]);
    assert.equal(contents.match(/compiledTransform as __motProgram/g)?.length, 1);
    assert.ok(contents.includes(call));
    assert.ok(contents.includes('],__motKernel0,group'));
    assert.ok(contents.includes('function __motLoop0('));
    assert.deepEqual(await lower(file, contents), { contents, programs: [] });
  }
});

test('esbuild shares code, preserves full-precision transforms and reads live inputs on every invocation', async (t) => {
  const { Item, instructions } = await bundle(
    t,
    `
    import {mot as component} from 'motmot-three';
    export const Item = component<{ point: { x: number } }>('three', ({group: object,signal: value}) => {
      const spin = value(0), shift = value(1);
      return (props: {point: {x:number}}) => {
        const x = props.point.x + shift.value;
        object.position.set(x, -x, Math.sin(spin.value));
        object.scale.setScalar(2);
        object.rotation.z = spin.value;
      };
    });
  `
  );
  const props = { point: { x: 0.123456 } };
  let previous;
  for (let i = 0; i < 3; i++) {
    const group = new Object3D();
    const render = Item({ group, signal });
    const meta = instructions.get(render);
    assert.equal(meta.group, group);
    if (previous) {
      assert.equal(meta.kernel, previous.kernel);
      assert.notEqual(meta.signals[0], previous.signals[0]);
    }
    previous = meta;
    for (const angle of [-0, Math.PI, NaN, -4.294]) {
      props.point.x += 0.833;
      meta.signals[0].value = angle;
      meta.signals[1].value = i;
      const expected = render(props);
      group.updateMatrix();
      const original = group.matrix.elements.slice();
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      const result = meta.kernel(group, props, meta.signals);
      assert.equal(result, expected);
      group.updateMatrix();
      assert.deepEqual(group.matrix.elements, original);
    }
  }
});

test('import binding, arguments, destructured getters, thrown errors and return values remain observable', async (t) => {
  const api = await bundle(
    t,
    `
    import {mot} from 'motmot';
    import {helper as move} from './foreign';
    export {calls, replace} from './foreign';
    export const Piece = mot('three', ({group, signal}) => {
      const value = signal(0);
      return ({item: a, item: b}) => move(
        group, a.x, value /* keep receiver */ .value, b.x, value.value
      );
    });`,
    `export const calls = [];
    export let helper = function (...args) {
      calls.push([this,...args]);
      return args[4];
    };
    export function replace(other){ helper=other; }`
  );
  const group = {};
  let log = [],
    tick = 0;
  const local = {
    get value() {
      assert.equal(this, local);
      log.push('signal');
      return ++tick;
    },
  };
  const props = {
    get item() {
      log.push('item');
      return {
        get x() {
          log.push('x');
          return ++tick;
        },
      };
    },
  };
  const original = api.Piece({ group, signal: () => local });
  const { kernel, signals } = api.instructions.get(original);
  for (const run of [() => original(props), () => kernel(group, props, signals)]) {
    log = [];
    tick = 0;
    assert.equal(run(), 4);
    assert.deepEqual(log, ['item', 'item', 'x', 'signal', 'x', 'signal']);
    assert.deepEqual(api.calls.pop(), [undefined, group, 1, 2, 3, 4]);
  }
  let total = 0;
  const thenable = { then() {} };
  api.replace(() => {
    total++;
    return thenable;
  });
  assert.equal(kernel(group, props, signals), thenable);
  assert.equal(total, 1);
  api.replace(() => {
    throw Error('late failure');
  });
  assert.throws(() => kernel(group, props, signals), /late failure/);
  assert.throws(() => kernel(group, undefined, signals), TypeError);
});

test('same-named outer helpers, locals and parameters keep their own lexical scope', async (t) => {
  const api = await bundle(
    t,
    `
    import {mot} from 'motmot-three';
    function move(){ throw Error('wrong scope'); }
    export function create(outer) {
      function move(group, x, y) { return outer + x + y; }
      const Item = mot('three', ({group,signal}) => {
        const out = signal(4);
        return ({signals}) => move(group,out.value,signals);
      });
      return Item;
    }
    export const Next=mot('three',({group, signal})=>{
      const out = signal(2);
      return () => { group.rotation.x = out.value; };
    });
  `
  );
  for (const n of [12, -9]) {
    const original = api.create(n)({ group: {}, signal });
    const { group, signals, kernel } = api.instructions.get(original);
    assert.equal(kernel(group, { signals: 8 }, signals), n + 12);
  }
  const result = api.Next({ group: { rotation: {} }, signal });
  const { group, signals, kernel } = api.instructions.get(result);
  assert.equal(kernel(group, undefined, signals), undefined);
  assert.equal(group.rotation.x, 2);
});

test('injected adapters check runtime identity before annotating a callback', async (t) => {
  const api = await bundle(
    t,
    `
    export function make(runtime) {
      const {Mot, THREE, mot} = runtime;
      const Item = mot('three',({group,signal})=>{
        const x = signal(2);
        return ()=>group.rotation.x = x.value;
      });
      mot('scene',()=>{});
      return Item;
    }
  `
  );
  const target = { rotation: {} };
  for (const mot of [api.renderTarget, (_, setup) => setup]) {
    const original = api.make({ mot })({ group: target, signal });
    assert.equal(api.instructions.has(original), mot === api.renderTarget);
    assert.equal(original(), 2);
  }
});

const simple = `
import {mot} from 'motmot-three';
export const Item = mot('three', ({group,signal})=>{
  const x = signal(0);
  return (props)=>group.rotation.z = props.rate * x.value;
});`;
test('unsafe scopes and unsupported expressions remain byte-identical', async () => {
  for (const [from, to] of [
    ["'motmot-three'", "'other-package'"],
    ["'motmot-three'", "'./src/index.ts'"],
    ["'three'", "'canvas'"],
    ['{mot}', '{factory as mot}'],
    ['const x', 'let x'],
    ['const x', 'group = replacement; const x'],
    ['const x', 'setTimeout(()=>{group = other;});const x'],
    ['const x', '({group}=other);const x'],
    ['const x', 'eval(code);const x'],
    ['const x', 'const __motKernel0=0; const x'],
    ['const x', 'const alter=()=>group; const x'],
    ['const x', 'const rate=1;const x'],
    ['(props)=>group', 'async (props)=>group'],
    ['(props)=>group', '(group)=>group'],
    ['(props)=>group', '(props = {})=>group'],
    ['props.rate * x.value', 'this.x * x.value'],
    ['props.rate * x.value', 'arguments[0] * x.value'],
    ['props.rate * x.value', 'x.value++'],
    ['props.rate * x.value', 'x.value = 0'],
    ['props.rate * x.value', 'props.rate'],
    ['group.rotation.z', 'group.visible'],
    [
      'return (props)=>group.rotation.z = props.rate * x.value;',
      'function move(){} return () => move(group,x.value);',
    ],
    ['return (props)=>group.rotation.z = props.rate * x.value;', 'return (x)=>group.rotation.z = x.value;'],
    [
      'return (props)=>group.rotation.z = props.rate * x.value;',
      'return (props)=>{ group.rotation.z = x.value; notify(); };',
    ],
    ['return (props)=>group.rotation.z = props.rate * x.value;', 'return (props)=>missing(group, x.value);'],
    ['return (props)=>group.rotation.z = props.rate * x.value;', 'return ;;; ('],
  ]) {
    let source = simple.replace(from, to);
    if (to.includes('rate=1')) source = source.replace('props.rate', 'rate');
    assert.notEqual(source, simple);
    const result = await lower('/tmp/app.ts', source);
    assert.deepEqual(result, { contents: source, programs: [] }, to);
  }
});

test('Vite skips dependencies and query loaders, transforms in-memory source and preserves other components', async () => {
  const plugin = motmotTransforms();
  assert.equal(plugin.enforce, 'pre');
  for (const id of ['/app/node_modules/x/index.js', '/src/thing.ts?raw', '/app/ambient.d.ts', '\0other.js']) {
    assert.equal(await plugin.transform(simple, id), undefined);
  }
  const other =
    "export function wrap(mot){ const Item=mot('three',({group,signal})=>{const x=signal(1);return ()=>group.position.x=x.value;});return Item;}";
  const source = simple + '\n' + other;
  const { code } = await plugin.transform(source, '/app/source.tsx');
  assert.ok(code.includes(other));
  assert.equal(code.match(/__motProgram\(/g)?.length, 1);
  assert.equal(await plugin.transform(code, '/app/source.tsx'), undefined);
});

test('live columns preserve the positions and multiplicity of helper arguments', async (t) => {
  const api = await bundle(
    t,
    `
    import {mot} from 'motmot-three';
    export let calls=0;
    function pose(group, u, v, w) {
      calls++;
      group.values=[u,v,w];
      return group;
    }
    export const Packed=mot('three',({group,signal})=>{
      const a=signal(1), b=signal(2);
      return ({other, width: w}) => pose(group, b /* receiver */ .value, w, a.value);
    });
    export const Scalar=mot('three',({group,signal})=>{
      const a=signal(1);
      return point=>{pose(group, point, a.value, a.value);};
    });
    export const Single=mot('three',({group,signal})=>{
      const v=signal(1);
      return ()=>pose(group, v.value);
    });
  `
  );
  const original = api.Packed({ group: {}, signal });
  const { group, packed } = api.instructions.get(original);
  const columns = [
    [1, 0.123, -0],
    [0, 4, 17.456],
  ].map((column) => column.map(signal));
  assert.equal(packed(group, { width: 32 }, columns, 2), group);
  assert.equal(api.calls, 1);
  assert.deepEqual(group.values, [17.456, 32, -0]);
  const scalar = api.instructions.get(api.Scalar({ group: {}, signal }));
  const point = { x: 9 };
  assert.equal(scalar.packed(scalar.group, point, columns, 1), undefined);
  assert.equal(api.calls, 2);
  assert.deepEqual(scalar.group.values, [point, 0.123, 0.123]);
  assert.equal(scalar.group.values[0], point);
  const single = api.instructions.get(api.Single({ group: {}, signal }));
  single.packed(single.group, undefined, columns, 1);
  assert.deepEqual(single.group.values, [0.123, undefined, undefined]);
});

test('conditional reads, nested properties, arithmetic and setters always use live signals', async () => {
  for (const update of [
    'apply(group, props.flag ? x.value : 0)',
    'apply(group, props.flag && x.value)',
    'apply(group, x.value || props.x)',
    'apply(group, props.x, x.value)',
    'apply(group, props.rate * x.value)',
    'apply(group, Math.cos(x.value))',
    'group.rotation.z = x.value',
    '{ group.rotation.x = x.value; group.scale.setScalar(x.value); }',
    '{ apply(group,x.value); apply(group,x.value); }',
    '{ const rate = props.rate; apply(group,rate,x.value); }',
  ]) {
    const source = simple
      .replace('export const Item', 'function apply(){} export const Item')
      .replace('group.rotation.z = props.rate * x.value', update);
    const { programs, contents } = await lower('/src/any-app.js', source);
    assert.deepEqual(programs, ['Item'], update);
    assert.match(contents, /__motValues\[0\]\[__motIndex\]\.value/);
    assert.match(contents, /__motSignals\[0\]\.value/);
  }
});

test('esbuild honors JSX and asset loaders configured by the host', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'motmot-loader-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'component.js');
  const source = simple + '\nexport const label = <span>live</span>;';
  await writeFile(file, source);
  for (const loader of ['jsx', 'text']) {
    const result = await build({
      entryPoints: [file],
      bundle: true,
      write: false,
      format: 'esm',
      external: ['motmot-three', 'motmot/core'],
      loader: { '.js': loader },
      plugins: [transformPlugin()],
    });
    const code = result.outputFiles[0].text;
    assert.equal(code.includes('__motKernel0'), loader === 'jsx');
    assert.equal(code.includes('<span>live</span>'), loader === 'text');
  }
});

test('exposing an alias of the native target keeps its identity, rebinding the parameter cancels compilation', async () => {
  const entry = simple.replace('{group,signal}', '{group,signal,expose:share}');
  for (const argument of ['{group}', '{native:group}', '{group: group}']) {
    const source = entry.replace('const x', 'share(' + argument + ');const x');
    assert.deepEqual((await lower('/app/expose.ts', source)).programs, ['Item']);
  }
  for (const assignment of ['({group}=other)', '({raw:group}=other)', 'share(({group}=other))']) {
    const source = entry.replace('const x', assignment + ';const x');
    assert.deepEqual((await lower('/app/replace.ts', source)).programs, []);
  }
});

test('a generated loop preserves lazy reads, native receivers, expression values and a remapped subset', async (t) => {
  const api = await bundle(
    t,
    `
    import {mot} from 'motmot-three'
    export const Item=mot('three',({group,signal})=>{
      const x=signal(0), other=signal(2);
      return props=>group.rotation.z = props.on ? x.value * x.value : other.value;
    });
  `
  );
  const { loop } = api.instructions.get(api.Item({ signal, group: { rotation: {} } }));
  const targets = Array.from({ length: 4 }, () => new Object3D());
  const reads = [],
    commits = [];
  const signals = [0, 1].map((c) =>
    targets.map((_, i) => ({
      get value() {
        reads.push([c, i]);
        return c * 10 + i;
      },
    }))
  );
  loop({
    targets,
    signals,
    inputs: targets.map((_, i) => ({ on: i === 2 })),
    order: new Uint32Array([2, 3, 1, 0]),
    length: 3,
    enter: (i) => i !== 3,
    leave: (value) => commits.push(value),
  });
  assert.deepEqual(reads, [
    [0, 2],
    [0, 2],
    [1, 1],
  ]);
  assert.deepEqual(commits, [4, 11]);
  assert.deepEqual(
    targets.map((x) => x.rotation.z),
    [0, 11, 4, 0]
  );
});

test('Kinyo component imports support aliases and use the same core as the application', async () => {
  for (const entry of ['@kinyo/ui', 'motmot-three']) {
    const source = `
      import { component as buildPart } from '${entry}';
      export const Dial = buildPart('three', ({group,signal})=>{
        const angle = signal(0);
        return () => { group.rotation.z = angle.value; };
      }, {instance:true});
    `;
    const { contents, programs } = await lower('dial.ts', source);
    assert.deepEqual(programs, ['Dial']);
    assert.ok(contents.includes(entry === '@kinyo/ui' ? "from '@kinyo/ui/core'" : "from 'motmot/core'"));
    const foreign = source.replace(entry, 'unrelated');
    assert.equal((await lower('dial.ts', foreign)).contents, foreign);
  }
});
