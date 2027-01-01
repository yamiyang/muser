const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium, fixture } = require('./browser.cjs');

test('CSS owns native canvas size and pointer hit testing follows the physical content box', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page, close } = await fixture(browser, `
    Object.assign(canvas.style, {
      width: '240px', height: '80px', border: '4px solid black', padding: '3px',
    });
    const app = M.createApp(canvas, { autoResize: true });
    const events = [];
    app.render(<M.Button testId="save" width={60} height={36} onClick={() => events.push('save')}>Save</M.Button>);
    Object.assign(window, { app, events });
  `, false, 1.75);
  t.after(close);
  assert.deepEqual(await page.evaluate(() => [canvas.width, canvas.height, canvas.style.width]), [420, 140, '240px']);
  await page.mouse.click(3, 14);
  await page.mouse.click(9, 14);
  assert.deepEqual(await page.evaluate(() => events), ['save']);
  await page.evaluate(() => { canvas.style.width = '280px'; });
  await page.waitForFunction(() => canvas.width === 490);
  assert.equal(await page.evaluate(() => canvas.style.width), '280px');
  await page.mouse.click(9, 14);
  assert.deepEqual(await page.evaluate(() => events), ['save', 'save']);
  const width = await page.evaluate(() => {
    app.unmount();
    canvas.style.width = '320px';
    return canvas.width;
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => canvas.width), width);
});
