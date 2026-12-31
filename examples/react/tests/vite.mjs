import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

async function start(t, { dev = false, offline = false, width = 1000 } = {}) {
  const remote = process.env.MOTMOT_REACT_URL;
  const server = remote
    ? null
    : dev
    ? await createServer({ optimizeDeps: { force: true }, server: { port: 0, host: '127.0.0.1' } })
    : await preview({ preview: { port: 0, host: '127.0.0.1' } });
  if (dev && server) await server.listen();
  const browser = await chromium.launch();
  const p = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 870 } });
  p.setDefaultTimeout(9000);
  const errors = [];
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('404')) errors.push(msg.text());
  });
  t.after(async () => {
    await browser.close();
    await server?.close();
    assert.deepEqual(errors, []);
  });
  if (offline)
    await p.addInitScript(() => Object.defineProperty(window, 'OffscreenCanvas', { value: undefined }));
  await p.goto((remote ?? server.resolvedUrls.local[0]) + '?lang=zh');
  await p.waitForSelector('output[data-thread]');
  return p;
}
const stats = (p) =>
  p.evaluate(() =>
    ['layers', 'painted', 'reused'].map((id) => Number(document.getElementById(id).textContent))
  );
const pixels = (p) => p.locator('canvas').evaluate((c) => c.toDataURL());
const mixed = (p) => p.waitForFunction(() => Number(document.getElementById('reused').textContent) > 0);

test('Production Vite plugin uses the dedicated worker, preserves hooks and matches main pixels', async (t) => {
  const p = await start(t);
  assert.equal(await p.locator('canvas').count(), 1);
  assert.equal(await p.locator('output').getAttribute('data-thread'), 'worker');
  assert.ok(p.workers().some((w) => w.url().includes('/assets/worker')));
  const before = await pixels(p);
  const c = p.locator('canvas');
  await c.click({ position: { x: 36, y: 106 } });
  await mixed(p);
  const [nodes, painted, reused] = await stats(p);
  assert.ok(nodes > 140 && painted > 0 && painted < 10);
  assert.equal(painted + reused, nodes);
  const after = await pixels(p);
  assert.notEqual(after, before);
  await p.locator('nav button').last().click();
  await p.waitForSelector('output[data-thread="main"]');
  assert.equal(await pixels(p), after);
  await p.getByText('图层缓存').click();
  await p.waitForSelector('nav button:first-child[aria-pressed=false]');
  await c.click({ position: { x: 716, y: 231 } });
  await p.waitForFunction((last) => document.querySelector('canvas').toDataURL() !== last, after);
  assert.deepEqual(await stats(p), [nodes, nodes, 0]);
  await p.getByText('图层缓存').click();
  await p.locator('nav button').last().click();
  await p.waitForSelector('output[data-thread=worker]');
  await c.click({ position: { x: 716, y: 231 } });
  await mixed(p);
  await p.setViewportSize({ width: 375, height: 812 });
  await p.waitForFunction(() => document.querySelector('canvas').width === 335);
  await c.click({ position: { x: 275, y: 238 } });
  await mixed(p);
});
test('No OffscreenCanvas falls back to regular Canvas and retains updates', async (t) => {
  const p = await start(t, { offline: true, width: 375 });
  assert.equal(await p.locator('output').getAttribute('data-thread'), 'main');
  await p.locator('canvas').click({ position: { x: 22, y: 93 } });
  await mixed(p);
});
test(
  'Vite dev transform loads the React peer and worker under StrictMode',
  { skip: !!process.env.MOTMOT_REACT_URL },
  async (t) => {
    const p = await start(t, { dev: true });
    assert.equal(await p.locator('output').getAttribute('data-thread'), 'worker');
    await p.locator('canvas').click({ position: { x: 36, y: 106 } });
    await mixed(p);
    await p.locator('a.compare').click();
    await p.waitForSelector('#race-step:enabled');
    await p.locator('#race-step').click();
    await p.waitForFunction(() => document.querySelector('#race-count').textContent === '1');
    assert.equal(await p.locator('#race-pure-painted').textContent(), '1');
  }
);
