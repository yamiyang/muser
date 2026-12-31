// Same production build and viewport, new browser page per arm. The geometry
// read includes pending browser layout. No AX snapshots or screenshots in timing.
const { chromium, fixture } = require('./browser.cjs');
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { cpus } = require('node:os');
const { parseArgs } = require('node:util');
const { values } = parseArgs({
  options: { out: { type: 'string' }, rounds: { type: 'string', default: '8' }, angle: { type: 'string' } },
});
const rounds = Number(values.rounds);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 60);
async function trial(enabled) {
  const size = 2400;
  const { M, canvas } = window;
  const start = performance.now();
  const app = M.createApp(canvas, { semantics: enabled });
  app.render(
    M.scrollView(
      { testId: 'log', style: { height: 288 } },
      ...Array.from({ length: size }, (_, i) =>
        M.text('Message ' + i, { key: i, style: { height: 24, lineHeight: 24 } })
      )
    )
  );
  const layout = () => document.body.getBoundingClientRect().height;
  layout();
  const mount = performance.now() - start;
  const log = app.find('log');
  const steps = [];
  for (let i = 1; i <= 70; i++) {
    await new Promise(requestAnimationFrame);
    const t = performance.now();
    if (!log.scrollTo(i * 24)) throw Error('scroll failed');
    layout();
    if (i > 10) steps.push(performance.now() - t);
  }
  const names = Array.from(document.querySelectorAll('[data-motmot-role=text]'), (el) => el.textContent);
  const count = document.querySelectorAll('[data-motmot-id]').length;
  app.unmount();
  if (document.querySelector('[data-motmot-mirror]')) throw Error('mirror still mounted');
  return { enabled, mount, steps, names, count };
}
const median = (list) => {
  const a = [...list].sort((a, b) => a - b);
  return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
};
async function run() {
  const args = values.angle ? ['--enable-gpu', '--use-angle=' + values.angle] : [];
  const browser = await chromium.launch({ args });
  try {
    const trials = [];
    for (let i = 0; i < rounds; i++) {
      for (const enabled of i % 2 ? [true, false] : [false, true]) {
        const { page, close } = await fixture(browser);
        const data = await page.evaluate(trial, enabled);
        await close();
        assert.deepEqual(
          data.names,
          enabled ? Array.from({ length: 12 }, (_, j) => 'Message ' + (70 + j)) : []
        );
        assert.equal(data.count, enabled ? 13 : 0);
        trials.push(data);
      }
    }
    const summary = [false, true].map((enabled) => {
      const rows = trials.filter((r) => r.enabled === enabled);
      const middle = (map) => +median(rows.map(map)).toFixed(3);
      return {
        enabled,
        mount: middle((r) => r.mount),
        scroll: middle((r) => median(r.steps)),
        p95: middle((r) => [...r.steps].sort((a, b) => a - b)[56]),
        count: rows[0].count,
      };
    });
    console.table(summary);
    if (values.out)
      writeFileSync(
        values.out,
        JSON.stringify(
          { browser: browser.version(), cpu: cpus()[0].model, args, rounds, unit: 'ms', summary, trials },
          null,
          2
        ) + '\n'
      );
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
