import { readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { compare } from './compare.mjs';

const args = process.argv.slice(2);
const update = args[0] === '--update';
if (update) args.shift();
const scenes = new URL('scenes/', import.meta.url);
const names = readdirSync(scenes)
  .filter((file) => file.endsWith('.ts'))
  .map((file) => file.slice(0, -3));
if (names.some((name) => !/^[a-z0-9][a-z0-9_-]*$/i.test(name))) {
  throw new Error('Scene names should use letters, digits, hyphens and underscores.');
}
if (!names.length || args.some((name) => !names.includes(name))) {
  throw new Error(`Choose a scene from: ${names.join(', ')}`);
}
if (update && !args.length)
  throw new Error('Specify which baseline to update, e.g. npm run test:visual:update -- bars');
if (update && process.env.CI) throw new Error('Baseline updates are disabled in CI.');

let browser;
before(async () => {
  browser = await chromium.launch({ args: ['--disable-gpu', '--force-color-profile=srgb'] });
});
after(async () => browser?.close());

for (const name of args.length ? new Set(args) : names) {
  test(name, { timeout: 10000 }, async (t) => {
    rmSync(new URL(`results/${name}/`, import.meta.url), { recursive: true, force: true });
    const bundle = await build({
      entryPoints: [fileURLToPath(new URL(`${name}.ts`, scenes))],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'scene',
      tsconfigRaw: { compilerOptions: { useDefineForClassFields: true } },
    });

    const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 800, height: 600 } });
    t.after(() => page.close());
    const errors = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      document.body.append(canvas);
      await scene.default(canvas);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    if (errors.length) throw errors[0];
    compare(name, Buffer.from(png, 'base64'), update);
  });
}
