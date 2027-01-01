import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { publicExample } from './starter.mjs';

const base = process.env.MOTMOT_SITE_URL ?? new URL('./index.html', import.meta.url).href;
let browser;
before(async () => {
  browser = await chromium.launch({
    args: ['--disable-accelerated-2d-canvas', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(() => browser?.close());

async function open(t, path = '', { mobile = false, motion = false, api = false } = {}) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 375, height: 824 } : { width: 1360, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
    reducedMotion: motion ? 'no-preference' : 'reduce',
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addInitScript((probe) => {
    // Keep CI clipboard-independent, and never modify the host clipboard.
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.copied = value;
        },
      },
    });
    if (!probe) return;
    window.paints = 0;
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.id === 'site') window.paints++;
      return fillText.apply(this, args);
    };
  }, motion);
  const url = new URL(base);
  url.searchParams.set('lang', mobile ? 'en' : 'zh');
  if (api) url.searchParams.set('ai', 'api');
  url.hash = path;
  await page.goto(url.href);
  await page.locator(api ? '#kinyo-api-guide' : '[data-motmot-mirror]').waitFor();
  return page;
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const mirror = (page) => page.locator('[data-motmot-mirror]');
const canvas = (page) => page.locator('canvas[data-motmot-semantics]');
const snapshot = (page) => canvas(page).evaluate((c) => c.motmotSemantics.snapshot());
const perform = (page, request) =>
  canvas(page).evaluate((c, request) => c.motmotSemantics.perform(request), request);

test('Use Chromium accessibility names to open the tutorial, switch to TS and copy the actual file', async (t) => {
  const page = await open(t);
  assert.equal(
    await page.locator('meta[name=motmot-semantics]').getAttribute('content'),
    'canvas[data-motmot-semantics]'
  );
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  assert.ok(nodes.some((n) => n.role?.value === 'heading' && n.name?.value === '现代组件式 WebGL 框架'));
  assert.ok(nodes.some((n) => n.role?.value === 'button' && n.name?.value === '互动教程'));
  const home = await snapshot(page);
  assert.equal(home.schema, 'motmot/1');
  await button(page, '互动教程').click();
  await page.waitForURL(/#\/docs\/start$/);
  await button(page, '纯 TS').waitFor();
  assert.match(await mirror(page).ariaSnapshot(), /heading "画一条会变化的曲线"/);
  assert.deepEqual(await perform(page, { version: home.version, name: '互动教程', action: 'press' }), {
    ok: false,
    reason: 'stale',
  });
  await button(page, '纯 TS').click();
  await mirror(page).getByText('plain.ts', { exact: true }).waitFor();
  assert.ok((await snapshot(page)).items.some((i) => i.role === 'code' && i.name.includes('Column')));
  await button(page, '复制代码').click();
  await page.waitForFunction(() => window.copied !== undefined);
  assert.equal(
    (await page.evaluate(() => window.copied)).trim(),
    publicExample(await readFile(new URL('./src/lesson/plain.ts', import.meta.url), 'utf8')).trim()
  );
  const view = await snapshot(page);
  const target = view.items.find((item) => item.name === '原生 JSX' && item.actions.includes('press'));
  assert.deepEqual(await perform(page, { version: view.version, id: target.id, action: 'press' }), {
    ok: true,
  });
  await mirror(page).getByText('demo.tsx', { exact: true }).waitFor();
  assert.deepEqual(await perform(page, { version: view.version, name: '复制代码', action: 'press' }), {
    ok: false,
    reason: 'stale',
  });

  // Drag the selectable prose, then navigate via a native AT-style .click().
  const r = await mirror(page).locator('p').filter({ hasText: '用 component(setup)' }).boundingBox();
  await page.mouse.move(r.x + 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + 190, r.y + r.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.match(await page.evaluate(() => getSelection().toString()), /component\(setup\)/);
  await button(page, '语义与操作').evaluate((el) => el.click());
  await page.getByRole('heading', { name: '让 AI 读懂并操作画布' }).waitFor();
});

test('English touch navigation and semantic scrolling use the viewport rather than the prepainted strip', async (t) => {
  const page = await open(t, '/docs/start', { mobile: true });
  await button(page, 'Contents').tap();
  await button(page, 'Painters').tap();
  await page.getByRole('heading', { name: 'Turn a drawing into a component' }).waitFor();
  const view = await snapshot(page);
  const target = view.items.find((i) => i.actions.includes('scroll'));
  assert.equal(target.name, 'Page');
  assert.deepEqual(
    await perform(page, { version: view.version, id: target.id, action: 'scroll', deltaY: 220 }),
    { ok: true }
  );
  await page.waitForFunction(
    (version) =>
      window.scrollY > 0 && document.querySelector('#site').motmotSemantics.snapshot().version !== version,
    view.version
  );
  const after = await snapshot(page);
  assert.ok(after.items.every(({ bounds: b }) => !b || (b.y >= 0 && b.y + b.height <= 824)));
  assert.ok(!after.items.some((i) => i.name === 'Turn a drawing into a component'));
  await button(page, 'Menu').tap();
  await button(page, 'Home').waitFor();
  assert.equal(
    (await snapshot(page)).items.some((i) => i.role === 'code'),
    false
  );
  await button(page, 'Home').tap();
  await page.getByRole('heading', { name: 'A component-based WebGL framework' }).waitFor();
});

test('First component changes pixels and name, copies the example and downloads the skill', async (t) => {
  const page = await open(t, '/docs/start');
  await button(page, '第一个组件').click();
  await page.waitForURL(/#\/docs\/quickstart$/);
  // The first click adds a focus tint. Compare states with focus held throughout.
  const clip = await button(page, '收藏').boundingBox();
  await button(page, '收藏').click();
  await button(page, '已收藏').waitFor();
  const saved = await page.screenshot({ clip });
  await button(page, '已收藏').click();
  await button(page, '收藏').waitFor();
  assert.ok(!saved.equals(await page.screenshot({ clip })));
  await button(page, '收藏').click();
  await button(page, '已收藏').waitFor();
  assert.ok(saved.equals(await page.screenshot({ clip })));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, '单独下载 Skill').click(),
  ]);
  assert.equal(download.suggestedFilename(), 'kinyo-skill.zip');
  assert.equal(await download.failure(), null);
  await page.evaluate(() => window.scrollBy(0, 610));
  await mirror(page).getByText('bookmark.tsx', { exact: true }).waitFor();
  await button(page, '复制代码').first().click();
  await page.waitForFunction(() => window.copied !== undefined);
  assert.equal(
    await page.evaluate(() => window.copied),
    publicExample(await readFile(new URL('./src/lesson/bookmark.tsx', import.meta.url), 'utf8')).trim()
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await button(page, '组件与布局').click();
  await button(page, 'A · 0').waitFor();
  await button(page, '第一个组件').click();
  await button(page, '收藏').waitFor();
});

test('First component supports touch through the English chapter menu', async (t) => {
  const page = await open(t, '/docs/start', { mobile: true });
  await button(page, 'Contents').tap();
  await button(page, 'First component').tap();
  await button(page, 'Save').tap();
  await button(page, 'Saved').tap();
  await button(page, 'Save').waitFor();
  await button(page, 'Download Skill').waitFor();
});

test('The detached counter demo exposes actual state and keyed identity without changing page pixels', async (t) => {
  const page = await open(t, '/docs/component');
  await button(page, 'A · 0').waitFor();
  const before = await page.screenshot();
  const hidden = await page.screenshot({ style: '[data-motmot-mirror] {visibility:hidden !important}' });
  assert.ok(before.equals(hidden), 'The transparent semantic layer must not change a pixel');
  await button(page, 'A · 0').click();
  const left = await button(page, 'A · 1').boundingBox();
  await button(page, '交换位置').click();
  await page.waitForFunction(
    (x) =>
      document
        .querySelector('#site')
        .motmotSemantics.snapshot()
        .items.some((item) => item.name === 'A · 1' && item.bounds.x > x),
    left.x
  );
  await button(page, 'A · 1').click();
  await button(page, 'A · 2').waitFor();
  await button(page, 'B · 0').waitFor();
});

test('Focus routes to the real editor while the mirror and public snapshot omit typed values', async (t) => {
  const page = await open(t, '/components');
  const field = page.getByRole('textbox', { name: '搜索组件名称…' });
  assert.match(await field.getAttribute('aria-keyshortcuts'), /Control\+k/);
  const { version } = await snapshot(page);
  assert.deepEqual(await perform(page, { version, name: '搜索组件名称…', action: 'focus' }), { ok: true });
  await page.waitForFunction(() => document.activeElement.tagName === 'TEXTAREA');
  const privateValue = 'motmot-hidden-editor-content';
  await page.keyboard.type(privateValue);
  await mirror(page).getByText('没有匹配的组件').waitFor();
  assert.ok(!(await mirror(page).textContent()).includes(privateValue));
  assert.ok(!JSON.stringify(await snapshot(page)).includes(privateValue));
  await page.keyboard.press('Escape');
  await field.click();
  await page.waitForFunction(() => document.activeElement.tagName === 'TEXTAREA');
});

test('Only visible virtual rows are projected, even at the end of the 100,000 row table', async (t) => {
  const page = await open(t, '/examples/table');
  const first = await snapshot(page);
  assert.ok(first.items.some((i) => i.role === 'listitem' && i.name.startsWith('序号 1 ·')));
  assert.ok(first.items.length < 80);
  await button(page, '末行').click();
  await page.getByRole('listitem', { name: /序号 100000 ·/ }).waitFor();
  const last = await snapshot(page);
  assert.ok(!last.items.some((i) => i.name.startsWith('序号 1 ·')));
  assert.ok(last.items.length < 80);
});

test('Moving Canvas artwork produces zero semantic DOM mutations and Canvas Lab hides page actions', async (t) => {
  const page = await open(t, '/2d', { motion: true });
  await button(page, '暂停').waitFor();
  const result = await mirror(page).evaluate(async (root) => {
    let changes = 0;
    const observer = new MutationObserver((records) => (changes += records.length));
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    const start = window.paints;
    const version = () => document.querySelector('#site').motmotSemantics.snapshot().version;
    const before = version();
    for (let i = 0; i < 18; i++) await new Promise(requestAnimationFrame);
    observer.disconnect();
    return { changes, paints: window.paints - start, stable: version() === before };
  });
  assert.ok(result.paints > 0);
  assert.equal(result.changes, 0);
  assert.equal(result.stable, true);
  await button(page, 'Canvas Lab').click();
  await button(page, '关闭实验室').waitFor();
  assert.equal(await button(page, '互动教程').count(), 0);
  await button(page, '关闭实验室').click();
  await button(page, '互动教程').waitFor();
});

test('the three-renderer comparison appears after the homepage hero on desktop and mobile', async (t) => {
  for (const mobile of [false, true]) {
    const page = await open(t, '', { mobile });
    const comparison = page.getByRole('heading', { name: /^(Benchmarks|性能对比)$/ });
    const height = page.viewportSize().height;
    assert.equal(await comparison.count(), 0);
    await page.evaluate((scroll) => window.scrollTo(0, scroll), height * 0.7);
    await comparison.waitFor();
    const bounds = await comparison.boundingBox();
    assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= height);
    await page.getByRole('listitem', { name: /Kinyo 2D .* · React DOM .* · R3F \+ UIKit/ }).first().waitFor();
    for (let i = 0; i < 3 && !await page.getByRole('listitem', { name: /Kinyo 3D .* · Three.js .* · React Three Fiber/ }).count(); i++) {
      await page.evaluate((scroll) => window.scrollBy(0, scroll), height * 0.45);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    await page.getByRole('listitem', { name: /Kinyo 3D .* · Three.js .* · React Three Fiber/ }).first().waitFor();
    assert.equal(new URL(page.url()).hash, '');
  }
});

test('the homepage shortcut and old bookmark reveal the same inline benchmark section', async (t) => {
  const page = await open(t);
  const heading = page.getByRole('heading', { name: '性能对比' });
  await button(page, '性能对比').click();
  await heading.waitFor();
  for (const path of ['/home/performance', '/experiments/benchmarks']) {
    const url = new URL(page.url());
    url.hash = path;
    await page.goto(url.href);
    await page.waitForURL(/#\/home\/performance$/);
    await heading.waitFor();
    await page.waitForFunction(() => window.scrollY > 0);
  }
  for (const metric of ['FCP', '首次挂载', '更新中位数', '更新 P95']) {
    await page.getByRole('listitem', { name: new RegExp('^' + metric + ' · Kinyo 2D .* ms · React DOM .* ms$') }).waitFor();
  }
  assert.equal(await page.getByRole('listitem', { name: /Kinyo 2D .* · React DOM .* · R3F \+ UIKit/ }).count(), 4);
  assert.equal(await page.getByRole('listitem', { name: /Kinyo 3D .* · Three.js .* · React Three Fiber/ }).count(), 4);
  const headings = await Promise.all(['2,400 格网格', '2D 界面', '3D 场景'].map(name =>
    page.getByRole('heading', { name, exact: true }).boundingBox(),
  ));
  assert.ok(headings.every(Boolean));
  assert.ok(headings.every((box, i) => box.y === headings[0].y && (i === 0 || box.x > headings[i - 1].x)));
});

test('API-only homepage supports replacement search and reversible transfers without a DOM mirror', async (t) => {
  const page = await open(t, '', { api: true });
  const read = () => page.evaluate(() => window.kinyoUI.snapshot());
  const act = (req) => page.evaluate((req) => window.kinyoUI.perform(req), req);
  const named = (name) =>
    page.waitForFunction((name) => window.kinyoUI.snapshot().items.some((n) => n.name === name), name);
  const send = async (name, action, text) => {
    await named(name);
    const { version, items } = await read();
    const target = items.find((n) => n.name === name && n.actions.includes(action));
    assert.ok(target, name);
    const request = { version, id: target.id, action, text };
    assert.deepEqual(await act(request), { ok: true });
    return request;
  };

  assert.match(await page.getByRole('note').textContent(), /kinyoUI\.snapshot.*kinyoUI\.perform/);
  assert.equal(await page.getByRole('button', { name: '组件库', exact: true }).count(), 0);
  await send('组件库', 'press');
  const search = '搜索组件名称…';
  const oldSearch = await send(search, 'fill', 'Switch');
  await named('开关');
  assert.deepEqual(await act(oldSearch), { ok: false, reason: 'stale' });
  assert.equal((await read()).items.find((n) => n.name === search).filled, true);
  assert.equal(await page.locator('textarea').count(), 0);
  assert.equal((await read()).items.find((n) => n.role === 'switch').checked, true);
  await send('开关', 'press');
  await page.waitForFunction(() =>
    window.kinyoUI.snapshot().items.some((n) => n.role === 'switch' && n.checked === false)
  );

  await send(search, 'fill', '穿梭框');
  await named('相机');
  const panes = async () => {
    const { items } = await read();
    return ['待选', '已选'].map((name) => {
      const group = items.find((n) => n.name === name && n.role === 'group');
      return items.filter((n) => n.parent === group.id).map((n) => n.name);
    });
  };
  const initial = [
    ['相机', '灯光', '材质', '纹理'],
    ['画布', '图层'],
  ];
  assert.deepEqual(await panes(), initial);
  const before = await read();
  assert.deepEqual(
    await act({
      version: before.version,
      id: before.items.find((n) => n.name === '移至右栏').id,
      action: 'press',
    }),
    { ok: false, reason: 'disabled' }
  );
  await send('相机', 'press');
  assert.equal((await read()).items.find((n) => n.name === '相机').checked, true);
  await send('移至右栏', 'press');
  const waitPane = (pane) =>
    page.waitForFunction((pane) => {
      const { items } = window.kinyoUI.snapshot();
      const group = items.find((n) => n.name === pane && n.role === 'group');
      return group && items.some((n) => n.name === '相机' && n.parent === group.id);
    }, pane);
  await waitPane('已选');
  assert.deepEqual(await panes(), [
    ['灯光', '材质', '纹理'],
    ['画布', '图层', '相机'],
  ]);
  await send('相机', 'press');
  await send('移至左栏', 'press');
  await waitPane('待选');
  assert.deepEqual(await panes(), initial);

  await send(search, 'fill', '');
  await page.waitForFunction(
    (name) => window.kinyoUI.snapshot().items.some((n) => n.name === name && n.filled === false),
    search
  );
  assert.equal(await page.locator('#kinyo-api-guide').count(), 1);
  assert.equal(await page.locator('[data-motmot-mirror], [data-motmot-id]').count(), 0);
});
