import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, webkit } from 'playwright';
import { serveSite } from './test-support/server.mjs';

const previewPath = 'docs-preview/index.html?measure=1&lang=zh';
let browser, server;
before(async () => {
  server = await serveSite();
  const engine = process.env.KINYO_DOCS_BROWSER === 'webkit' ? webkit : chromium;
  browser = await engine.launch();
});
after(async () => {
  await browser.close();
  await server.close();
});

async function open(t, mobile, path = previewPath) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 },
    deviceScaleFactor: mobile ? 3 : 1.5,
    hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.goto(server.url + path);
  return page;
}

async function tapSemantic(page, name, mobile) {
  const selector = page.getByRole('button', { name, exact: true }).first();
  await selector.waitFor();
  const b = await selector.boundingBox();
  assert.ok(b && b.y >= 0, name);
  if (mobile) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

test('Labs opens the separate preview, while the approved tutorial keeps its original canvas', async (t) => {
  const page = await open(t, false, '?lang=zh#/experiments');
  const button = page.getByRole('button', { name: '新版 Kinyo 文档预览', exact: true });
  for (let i = 0; i < 5 && !(await button.count()); i++) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(90);
  }
  await button.click();
  await page.waitForURL('**/docs-preview/index.html?lang=zh');
  await page.goto(server.url + '?lang=zh#/docs/quickstart');
  assert.equal(await page.locator('#site').count(), 1);
  assert.equal(await page.locator('#docs-preview').count(), 0);
});

test('the native desktop tutorial has a real directory, bookmark, keyboard action and downloads', async (t) => {
  const page = await open(t, false);
  await page.getByRole('heading', { name: '做一个收藏按钮', exact: true }).waitFor();
  await page.getByRole('button', { name: '第一个组件', exact: true }).waitFor();
  await tapSemantic(page, '收藏', false);
  await page.getByRole('button', { name: '已收藏', exact: true }).waitFor();
  // The canvas press focuses the same control, so Space reverses it.
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: '收藏', exact: true }).waitFor();
  const download = page.waitForEvent('download');
  await tapSemantic(page, '下载入门项目', false);
  assert.equal((await download).suggestedFilename(), 'kinyo-starter.zip');
  assert.equal(await page.locator('canvas').count(), 2);
});

test('highlights rendered code, copies its exact source and supports native mobile scroll', async (t) => {
  const page = await open(t, true);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await tapSemantic(page, '复制代码', true);
  await page.getByRole('button', { name: '已复制', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'npm install\nnpm run dev:first');
  await tapSemantic(page, '章节目录', true);
  await page.getByRole('button', { name: '互动教程', exact: true }).first().waitFor();
  await page.getByRole('button', { name: '第一个组件', exact: true }).waitFor();
  await tapSemantic(page, '收起目录', true);
  await page.getByRole('button', { name: '章节目录', exact: true }).waitFor();

  const cdp = await page.context().newCDPSession(page);
  // Start in the canvas gutter so this exercises page scrolling even where
  // the article's text and controls can capture a touch for selection.
  const x = page.viewportSize().width - 10;
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: y === undefined ? [] : [{ x, y, id: 1 }],
  });
  await touch('touchStart', 740);
  for (let y = 700; y >= 140; y -= 40) await touch('touchMove', y);
  await page.waitForFunction(() => window.scrollY >= 300);
  await touch('touchCancel');
  await cdp.detach();
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#docs-preview');
    return canvas.motmotSemantics.snapshot().items.some(item => item.role === 'code' && item.name.startsWith('import'));
  });
  const colors = await page.evaluate(() => {
    const canvas = document.querySelector('#docs-preview');
    const rows = canvas.motmotSemantics.snapshot().items.filter(item =>
      item.role === 'code' && (item.name.startsWith('import') || item.name.includes("'@kinyo/ui'")));
    const scale = canvas.width / canvas.clientWidth;
    const ctx = canvas.getContext('2d');
    const counts = [0, 0];
    for (const { bounds: b } of rows) {
      const data = ctx.getImageData(Math.floor(b.x * scale), Math.floor(b.y * scale),
        Math.floor(b.width * scale), Math.floor(b.height * scale)).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 2] > 239 && Math.abs(data[i] - 188) < 13 && Math.abs(data[i + 1] - 185) < 13) counts[0]++;
        if (Math.abs(data[i] - 177) < 12 && data[i + 1] > 208 && Math.abs(data[i + 2] - 168) < 12) counts[1]++;
      }
    }
    return counts;
  });
  assert.ok(colors.every(count => count >= 5), colors.join(', '));
  assert.ok(await page.evaluate(() => window.scrollY >= 300));
});

test('mobile directory exits the preview for chapters still on the approved site', async (t) => {
  const page = await open(t, true);
  await tapSemantic(page, '章节目录', true);
  await tapSemantic(page, '入门配置', true);
  await page.waitForURL('**/?lang=zh#/docs/setup');
  assert.equal(await page.locator('#site').count(), 1);
});

test('jumping the mobile canvas window preserves the tutorial state and maps taps after scrolling', async (t) => {
  const page = await open(t, true);
  await tapSemantic(page, '收藏', true);
  await page.getByRole('button', { name: '已收藏', exact: true }).waitFor();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForFunction(() => parseFloat(document.querySelector('#docs-window').style.top) > 0);
  await tapSemantic(page, '回到顶部', true);
  await page.waitForFunction(() => window.scrollY === 0 && document.querySelector('#docs-window').style.top === '0px');

  await tapSemantic(page, '已收藏', true);
  await page.getByRole('button', { name: '收藏', exact: true }).waitFor();
});
