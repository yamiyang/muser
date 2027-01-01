import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { compile } from '../build.mjs';

// Check the actual arena entry point, not just the compiler's emitted text.
test('the runtime-only control shares the same dense program but runs no generated transforms', async (t) => {
  const runtime = await compile('motmot', false, undefined, { runtimeOnly: true });
  const compiled = await compile('motmot');
  assert.ok(runtime !== compiled, 'missing compiler transform');
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  t.after(() => browser.close());
  for (const script of [runtime, compiled]) {
    const page = await browser.newPage();
    await page.addScriptTag({ content: script });
    for (const [scene, phase, count] of [
      ['fleet', 'variedWheels', 4000],
      ['motion', 'motion', 4096],
    ]) {
      const actual = await page.evaluate(
        async ({ scene, phase }) => {
          const app = await arena.mount(document.createElement('canvas'), scene);
          try {
            app.step(phase, 1);
            const { programInstances, transformInstances, packedInstances, loopInstances } = app.stats;
            return [programInstances, transformInstances, packedInstances, loopInstances];
          } finally {
            app.destroy();
          }
        },
        { scene, phase }
      );
      const expected = script === compiled ? count : 0;
      assert.deepEqual(actual, [count, expected, expected, expected], scene);
    }
    await page.close();
  }
});
