const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('esbuild');

test('Node import and require share the native entry points', async () => {
  for (const id of [
    'motmot',
    'motmot/core',
    'motmot/runtime',
    'motmot-ui',
    'motmot/jsx-runtime',
    'motmot/jsx-dev-runtime',
    'motmot-ui/layers',
  ]) {
    const esm = await import(id);
    const cjs = require(id);
    assert.equal(esm.default, cjs, id);
    for (const key of Object.keys(cjs)) assert.equal(esm[key], cjs[key], id + '.' + key);
  }
});

function bundle(contents) {
  return build({
    stdin: { contents, resolveDir: __dirname },
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    write: false,
    metafile: true,
  });
}

test('mixed browser modules share components, JSX and the physical renderer without Element subclasses', async () => {
  const output = await bundle(`
    import * as app from 'motmot';
    import { Element, RenderNode } from 'motmot/core';
    import { Button } from 'motmot-ui/layers';
    import { jsx } from 'motmot/jsx-runtime';
    export { app, Element, RenderNode, Button, jsx };
    export const legacy = require('motmot');
    export const Base = require('motmot/core').Element;
    export const Control = require('motmot-ui/layers').Button;
    export const dev = require('motmot/jsx-dev-runtime').jsxDEV;
  `);
  const entry = { exports: {} };
  new Function('module', 'exports', output.outputFiles[0].text)(entry, entry.exports);
  const { app, legacy, Element, Base, Button, Control, jsx, dev } = entry.exports;
  assert.deepEqual(Object.keys(app).sort(), Object.keys(require('motmot')).sort());
  for (const key of Object.keys(app)) {
    assert.equal(app[key], legacy[key], key);
    if (key !== 'Kinyo') assert.equal(app[key], app.Kinyo[key], key);
  }
  assert.equal(Element, Base);
  assert.equal(Button, Control);
  assert.ok(!(Button.prototype instanceof Element));
  assert.ok(Button.prototype instanceof entry.exports.RenderNode);
  assert.equal(jsx, dev);
});

test('a native canvas app omits unused UI modules and their eager formatters', async () => {
  const { metafile } = await bundle("export { createApp, component, column, row } from 'motmot'");
  const files = Object.keys(Object.values(metafile.outputs)[0].inputs).map((file) =>
    file.replaceAll('\\', '/')
  );
  assert.ok(files.some((file) => file.endsWith('dist/esm/app/app.js')));
  assert.ok(!files.some((file) => /motmot-ui\/dist\/.*(presentation|transfer)\.js$/.test(file)));
});

test('a single native slider leaves unrelated controls out of the browser bundle', async () => {
  const { metafile } = await bundle("export { Slider } from 'motmot'");
  const files = Object.keys(Object.values(metafile.outputs)[0].inputs).map((file) =>
    file.replaceAll('\\', '/')
  );
  assert.ok(files.some((file) => file.endsWith('motmot-ui/dist/esm/values.js')));
  assert.ok(
    !files.some((file) => /motmot-ui\/dist\/.*(video|image|transfer|presentation|drawer)\.js$/.test(file))
  );
});

test('the runtime and JSX build without any UI library code; app exports reuse the public UI factories', async () => {
  const { metafile } = await bundle(
    "export * from 'motmot/runtime'; export {jsx} from 'motmot/jsx-runtime'"
  );
  assert.ok(
    !Object.keys(metafile.inputs).some((file) => file.replaceAll('\\', '/').includes('motmot-ui/'))
  );
  const runtime = require('motmot/runtime'),
    app = require('motmot'),
    ui = require('motmot-ui');
  assert.equal(runtime.component, app.component);
  assert.equal('mot' in runtime, false);
  for (const [name, component] of Object.entries(ui)) {
    assert.equal(app[name], component, name);
    assert.equal(app.Kinyo[name], component, name);
    if (name !== 'Grid') assert.equal(runtime[name], undefined, name);
  }
  assert.equal(app.Grid, runtime.Grid);
  assert.equal(app.Button, require('motmot-ui').Button);
  const { RenderNode } = require('motmot/core');
  const controls = Object.entries(require('motmot-ui/layers')).filter(
    ([name, C]) => C?.prototype instanceof RenderNode && !['Interactive', 'RangeControl'].includes(name)
  );
  const { Element } = require('motmot/core');
  assert.equal(controls.length, 66);
  for (const [name, Surface] of controls) {
    assert.equal(typeof ui[name], 'function', name);
    assert.equal(Surface.prototype instanceof Element, false, name);
  }
});
