const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('esbuild');

test('Node import and require share the native entry points', async () => {
  for (const id of [
    'motmot',
    'motmot/core',
    'motmot/runtime',
    'motmot-ui/native',
    'motmot/jsx-runtime',
    'motmot/jsx-dev-runtime',
    'motmot-ui',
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

test('mixed browser modules share components, state, JSX and the core Element class', async () => {
  const output = await bundle(`
    import * as app from 'motmot';
    import { Element } from 'motmot/core';
    import { Button } from 'motmot-ui';
    import { jsx } from 'motmot/jsx-runtime';
    export { app, Element, Button, jsx };
    export const legacy = require('motmot');
    export const Base = require('motmot/core').Element;
    export const Control = require('motmot-ui').Button;
    export const dev = require('motmot/jsx-dev-runtime').jsxDEV;
  `);
  const entry = { exports: {} };
  new Function('module', 'exports', output.outputFiles[0].text)(entry, entry.exports);
  const { app, legacy, Element, Base, Button, Control, jsx, dev } = entry.exports;
  assert.deepEqual(Object.keys(app).sort(), Object.keys(require('motmot')).sort());
  for (const key of Object.keys(app)) {
    assert.equal(app[key], legacy[key], key);
    if (key !== 'Mot') assert.equal(app[key], app.Mot[key], key);
  }
  assert.equal(Element, Base);
  assert.equal(Button, Control);
  assert.ok(Button.prototype instanceof Element);
  assert.equal(jsx, dev);
});

test('a native canvas app omits unused UI modules and their eager formatters', async () => {
  const { metafile } = await bundle("export { createApp, mot, column, row } from 'motmot'");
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
  assert.ok(!files.some((file) => /motmot-ui\/dist\/.*(video|image|transfer|presentation|drawer)\.js$/.test(file)));
});

test('the runtime and JSX build without any UI library code; app exports reuse the public UI factories', async () => {
  const { metafile } = await bundle("export * from 'motmot/runtime'; export {jsx} from 'motmot/jsx-runtime'");
  assert.ok(!Object.keys(metafile.inputs).some((file) => file.replaceAll('\\', '/').includes('motmot-ui/')));
  const runtime = require('motmot/runtime'),
    app = require('motmot'),
    ui = require('motmot-ui/native');
  assert.equal(runtime.mot, app.mot);
  for (const [name, component] of Object.entries(ui)) {
    assert.equal(app[name], component, name);
    assert.equal(app.Mot[name], component, name);
    if (name !== 'Grid') assert.equal(runtime[name], undefined, name);
  }
  assert.equal(app.Grid, runtime.Grid);
  assert.notEqual(app.Button, require('motmot-ui').Button);
  const { RenderNode } = require('motmot/core');
  const controls = Object.entries(require('motmot-ui')).filter(
    ([name, C]) => C?.prototype instanceof RenderNode && !['Interactive', 'RangeControl'].includes(name)
  );
  assert.ok(controls.length >= 66);
  for (const [name] of controls) assert.equal(typeof ui[name], 'function', name);
});
