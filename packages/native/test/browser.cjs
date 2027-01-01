const { build } = require('esbuild');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
async function bundle(contents, react = false) {
  const result = await build({
    stdin: { contents, loader: 'tsx', resolveDir: root },
    bundle: true,
    write: false,
    minify: true,
    metafile: true,
    jsx: 'automatic',
    jsxImportSource: react ? 'react' : 'motmot',
    define: { 'process.env.NODE_ENV': '"production"' },
    // Symlinked source packages must use a single copy of React.
    alias: { '@kinyo/ui': 'motmot', 'motmot-react/host': require.resolve('motmot-react/host'), react: path.dirname(require.resolve('react/package.json')) },
  });
  const inputs = Object.keys(result.metafile.inputs);
  if (!react)
    assert.ok(!inputs.some((input) => /\/(react|react-reconciler)\//.test(input)), 'React in native bundle');
  return result.outputFiles[0].text;
}
async function fixture(browser, code = '', react = false, dpr = 1) {
  const page = await browser.newPage({ deviceScaleFactor: dpr, viewport: { width: 800, height: 600 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setContent(
    '<style>body{margin:0}canvas{width:400px;height:320px;display:block}</style><canvas width="400" height="320"></canvas>'
  );
  const content = await bundle(
    `
    import * as M from 'motmot';
    import {Element} from 'motmot/core';
    const canvas=document.querySelector('canvas');
    Object.assign(window,{M,canvas,Base:Element});
    ${code}
  `,
    react
  );
  await page.addScriptTag({ content });
  return {
    page,
    errors,
    close: async () => {
      await page.close();
      assert.deepEqual(errors, []);
    },
  };
}
module.exports = { fixture, chromium, bundle };
