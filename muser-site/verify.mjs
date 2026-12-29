import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../muser/test/visual/compare.mjs';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const url = new URL('./index.html', import.meta.url).href;
const req = createRequire(import.meta.url);
const catalogCode = await build({
  entryPoints: ['src/catalog.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
  external: ['muser-ui'],
});
const library = {};
new Function('exports', 'module', 'require', catalogCode.outputFiles[0].text)(library, library, req);
const { demos, snippet } = library.exports;
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

async function open(t, route = '', width = 1360, height = 900, touch = false, geometryOnly = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: 'reduce',
  });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await p.close();
    assert.deepEqual(errors, []);
  });
  await p.addInitScript((omitGlyphs) => {
    window.painted = [];
    for (const ctx of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const text = ctx.prototype.fillText;
      ctx.prototype.fillText = function (s, ...args) {
        window.painted.push(String(s));
        if (!omitGlyphs) return text.call(this, s, ...args);
      };
    }
  }, geometryOnly);
  await p.goto(url + '#/' + route);
  await settle(p);
  return p;
}
const settle = async (p) =>
  p.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))
  );
async function click(p, x, y) {
  await p.mouse.click(x, y);
  await settle(p);
}
async function painted(p, text) {
  await p.waitForFunction((s) => window.painted.includes(s), text);
}
async function route(p, key) {
  await p.evaluate((k) => {
    window.painted = [];
    location.hash = '/' + k;
  }, key);
  await settle(p);
}
test('all published TypeScript snippets typecheck against the actual package declarations', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const files = new Map(demos.map((d) => [path.join(dir, 'snippet-' + d.key + '.ts'), snippet(d)]));
  assert.equal(files.size, 32);
  const config = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    strict: true,
    skipLibCheck: true,
    types: [],
    noEmit: true,
  };
  const host = ts.createCompilerHost(config);
  const read = host.readFile.bind(host);
  host.readFile = (file) => files.get(file) ?? read(file);
  const program = ts.createProgram([...files.keys()], config, host);
  const problems = ts
    .getPreEmitDiagnostics(program)
    .map((d) => d.file?.fileName + ' ' + ts.flattenDiagnosticMessageText(d.messageText, ' '));
  assert.deepEqual(problems, []);
});
test('a canvas-only homepage, theme, live sculpture controls and routing', async (t) => {
  const p = await open(t);
  assert.deepEqual(
    await p.evaluate(() => [...document.body.children].filter((e) => e.offsetWidth).map((e) => e.tagName)),
    ['CANVAS']
  );
  await painted(p, '全部 32 个组件');
  const pixel = () =>
    p.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(0, 0, 1, 1).data[0]);
  const color = await pixel();
  await click(p, 1127, 38);
  assert.notEqual(await pixel(), color);
  await click(p, 1199, 580);
  await painted(p, '波浪');
  await click(p, 170, 510);
  await painted(p, '安装与首次绘制');
  await click(p, 160, 230);
  await painted(p, '在父组件中使用子组件');
  await click(p, 725, 40);
  await painted(p, '输入框');
  await click(p, 200, 316);
  await painted(p, '返回组件库');
  assert.ok(p.url().endsWith('/components/Input'));
});
test('each of the 32 live component pages renders its preview and code', async (t) => {
  const p = await open(t);
  for (const d of demos) {
    await route(p, 'components/' + d.key);
    await painted(p, '复制');
    assert.ok(await p.evaluate((key) => window.painted.includes(key), d.key), d.key);
  }
});
test('composition, selection, keyboard select, switch and persistent form values', async (t) => {
  const p = await open(t, 'examples');
  await click(p, 505, 416);
  const editor = p.locator('textarea');
  assert.equal(await editor.count(), 1);
  assert.equal(await editor.evaluate((e) => getComputedStyle(e).opacity), '0');
  const session = await p.context().newCDPSession(p);
  await session.send('Input.imeSetComposition', { text: 'zhong', selectionStart: 5, selectionEnd: 5 });
  await session.send('Input.insertText', { text: '中文' });
  await painted(p, '中文');
  await p.keyboard.press('Shift+ArrowLeft');
  await p.keyboard.insertText('国');
  await painted(p, '中国');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Enter');
  await p.waitForSelector('canvas:nth-of-type(2)');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await settle(p);
  assert.equal(await p.locator('canvas').count(), 1);
  await click(p, 872, 574);
  await click(p, 633, 640);
  await painted(p, '资料已保存到本机');
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('muser-profile'))), {
    identity: '中国',
    occupation: '前端开发',
    enabled: false,
  });
  await p.reload();
  await painted(p, '中国');
});
test('filter, multi-select menu, Escape and multiline editing', async (t) => {
  const p = await open(t, 'components');
  await click(p, 1120, 150);
  await p.keyboard.insertText('Select');
  await settle(p);
  await click(p, 650, 395);
  const menu = p.locator('canvas').nth(1);
  assert.equal(await menu.count(), 1);
  await click(p, 650, 395);
  assert.equal(await menu.count(), 0);
  await click(p, 650, 395);
  await menu.click({ position: { x: 54, y: 59 } });
  await painted(p, '产品设计、前端开发');
  await p.keyboard.press('Escape');
  assert.equal(await menu.count(), 0);
  await route(p, 'components/Textarea');
  await click(p, 615, 350);
  await p.keyboard.insertText('第一行');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('Second');
  assert.equal(await p.locator('textarea').inputValue(), '第一行\nSecond');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('textarea').count(), 0);
});
test('date picker, modal and keyboard cancel', async (t) => {
  const p = await open(t, 'components/DatePicker');
  await click(p, 680, 363);
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await settle(p);
  assert.ok(await p.evaluate(() => window.painted.some((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))));
  await route(p, 'components/Dialog');
  await click(p, 680, 363);
  await painted(p, '保存更改');
  await click(p, 725, 40);
  assert.ok(p.url().endsWith('/components/Dialog'));
  assert.equal(await p.locator('canvas').count(), 1);
  await click(p, 680, 363);
  await p.keyboard.press('Enter');
  await painted(p, '已确认');
  await click(p, 680, 363);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('canvas').count(), 1);
});
test('table pagination and live geometry controls', async (t) => {
  const p = await open(t, 'examples');
  await click(p, 230, 245);
  await painted(p, '第 1 / 12,500 页');
  await click(p, 196, 728);
  await painted(p, '第 2 / 12,500 页');
  await click(p, 322, 245);
  await painted(p, '图层数量');
  await click(p, 1160, 485);
  await settle(p);
  assert.ok(await p.evaluate(() => window.painted.some((v) => Number(v) >= 49 && Number(v) <= 62)));
});
test('touch navigation and responsive form on a narrow screen', async (t) => {
  const p = await open(t, 'home', 375, 820, true);
  await p.touchscreen.tap(340, 31);
  await painted(p, '组件库');
  await p.touchscreen.tap(48, 190);
  await painted(p, '输入框');
  await p.touchscreen.tap(121, 476);
  await p.keyboard.insertText('小屏');
  await painted(p, '小屏');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth));
});

// Rasterize the real site without system-dependent glyphs for geometry checks.
// The interaction suite above exercises text drawing and editing with glyphs enabled.
const visualRoot = new URL('./visual/', import.meta.url);
for (const [name, x, y, width, height, point] of [
  ['input-hover', 130, 362, 302, 60, [234, 390]],
  ['select-open', 530, 362, 300, 257, [650, 392]],
  ['slider', 935, 368, 285, 48],
]) {
  test('PNG regression / ' + name, async (t) => {
    const p = await open(t, 'components', 1360, 900, false, true);
    if (name === 'input-hover') await p.mouse.move(...point);
    else if (point) await click(p, ...point);
    await settle(p);
    const actual = await p.screenshot({ clip: { x, y, width, height } });
    rmSync(new URL('results/' + name + '/', visualRoot), { recursive: true, force: true });
    compare(name, actual, process.argv.includes('--update-images'), visualRoot);
  });
}
