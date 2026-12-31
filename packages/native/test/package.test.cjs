const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('esbuild');

test('Node import and require share the native entry points', async () => {
  for (const id of ['motmot', 'motmot/core', 'motmot/jsx-runtime', 'motmot/jsx-dev-runtime', 'motmot-ui']) {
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
