// Run from the repository root with node test/visual/cross.mjs [chromium firefox webkit].
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';

const engines = new Map(Object.entries({ chromium, firefox, webkit }));
const requested = process.argv.slice(2);
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('cross/scene.ts', import.meta.url))],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'crossBrowser',
  tsconfigRaw: { compilerOptions: { useDefineForClassFields: true } },
});

for (const name of requested.length ? new Set(requested) : engines.keys()) {
  const engine = engines.get(name);
  if (!engine) throw Error('Expected chromium, firefox or webkit, received ' + name);
  test(name, { timeout: 90000 }, async (t) => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const stats = await page.evaluate(() => crossBrowser.run());
    if (errors.length) throw errors[0];
    t.diagnostic(browser.version() + ' ' + JSON.stringify(stats));
  });
}
