// End-to-end synchronous application calls, including layout and Canvas command submission.
// No raster/GPU fence. Use a fresh browser context for each mount, no font warmup.
const { chromium, fixture } = require('./browser.cjs');
const assert = require('node:assert/strict');
const quantile = (a, p) => a.slice().sort((a, b) => a - b)[Math.ceil(p * a.length) - 1];
const summary = (values) => ({
  n: values.length,
  p50: +quantile(values, 0.5).toFixed(3),
  p95: +quantile(values, 0.95).toFixed(3),
});
(async () => {
  const browser = await chromium.launch();
  try {
    const results = { browser: browser.version(), node: process.version, unit: 'ms' };
    for (const fixed of [true, false]) {
      const samples = { mount: [], scroll: [], edit: [], prepend: [] };
      let first, delta;
      for (let i = 0; i < 7; i++) {
        const { page, close } = await fixture(browser);
        const run = await page.evaluate((fixed) => {
          const measure = (fn, n = 1) => {
            const t = performance.now();
            for (let j = 0; j < n; j++) fn(j);
            return (performance.now() - t) / n;
          };
          let app, log;
          const state = { ids: [], draft: '' };
          const row = (key) =>
            M.text(
              '消息 ' +
                key +
                ' · This is paragraph ' +
                key +
                (fixed ? '' : ' with variable height. '.repeat(Math.abs(key % 4))),
              {
                key,
                selectable: true,
                style: fixed ? { height: 24, lineHeight: 24 } : { lineHeight: 24 },
              }
            );
          const draw = () =>
            app.render(
              M.column(
                { style: { flex: 1 } },
                M.scrollView(
                  { testId: 'list', style: { flex: 1 }, maintainVisibleContentPosition: true },
                  ...state.ids.map(row)
                ),
                M.textarea({ style: { height: 80 }, value: state.draft, onChange() {} })
              )
            );
          const mount = measure(() => {
            app = M.createApp(canvas);
            state.ids = Array.from({ length: 2400 }, (_, i) => i);
            draw();
            log = app.find('list');
          });
          const first = app.stats();
          const scroll = Array.from({ length: 24 }, (_, j) =>
            measure((k) => log.scrollTo(24 * (j * 10 + k + 1)), 10)
          );
          const after = app.stats();
          const edit = Array.from({ length: 20 }, (_, j) =>
            measure(() => {
              state.draft += '字';
              draw();
            })
          );
          const prepend = Array.from({ length: 4 }, (_, j) =>
            measure(() => {
              state.ids.unshift(-1 - j);
              draw();
            })
          );
          const delta = {
            layouts: after.layouts - first.layouts,
            measures: after.measured - first.measured,
            paintedText: after.paintedText - first.paintedText,
          };
          app.unmount();
          return { mount, scroll, edit, prepend, first, delta };
        }, fixed);
        assert.equal(run.delta.layouts, 0);
        assert.ok(run.delta.paintedText <= 240 * 11);
        for (const name in samples) samples[name].push(...[run[name]].flat());
        first = run.first;
        delta = run.delta;
        await close();
      }
      results[fixed ? 'fixed' : 'variable'] = {
        ...Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, summary(v)])),
        first,
        scroll240: delta,
      };
    }
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
